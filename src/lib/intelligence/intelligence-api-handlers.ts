import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { sanitizeDatabaseErrorMessage, type QueryExecutor } from "../briefs-db";
import { buildCompanyProfileContextFromBundle } from "../company-context";
import { getCompanyWorkspaceBundle } from "../company-db";
import { inngest } from "../inngest/client";
import { getDiscoveredOpportunityById } from "../radar/radar-db";
import type { DiscoveredOpportunityRecord } from "../radar/types";
import { UnauthorizedError, requireUserId } from "../server-auth";
import {
  buildAnalysisIdempotencyKey,
  createAnalysisJob,
  findReusableOrActiveJob,
  getAnalysisJobForUser,
  listAnalysisJobsForUser,
  listStructuredRequirementsForJob,
  requestCancelAnalysisJob,
} from "./analysis-jobs-db";
import { runDurableAnalysisWorkflow, type RunAnalysisWorkflowDeps } from "./analyzer-workflow";
import {
  BudgetCapForbiddenError,
  BudgetExceededError,
  DEFAULT_GEMINI_FLASH_LITE_CALL_USD,
  assertWithinAiSpendingLimit,
  getUserAiBudgetStatus,
  upsertUserAiBudgetPolicy,
} from "./cost-protection";
import { listProcurementDocumentsForOpportunity } from "./document-intelligence";

export interface IntelligenceHandlerDeps {
  getAuth?: () => Promise<{ userId: string | null }>;
  query?: QueryExecutor;
  getOpportunity?: (id: string) => Promise<DiscoveredOpportunityRecord | null>;
  getBundle?: typeof getCompanyWorkspaceBundle;
  checkBudget?: typeof assertWithinAiSpendingLimit;
  getBudgetStatus?: typeof getUserAiBudgetStatus;
  upsertBudgetPolicy?: typeof upsertUserAiBudgetPolicy;
  sendInngestEvent?: (payload: {
    name: string;
    data: Record<string, unknown>;
  }) => Promise<{ ids: string[] }>;
  workflowDeps?: RunAnalysisWorkflowDeps;
}

function handleError(err: unknown, context: string) {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (err instanceof BudgetCapForbiddenError) {
    return NextResponse.json(
      {
        error: err.message,
        code: "AI_BUDGET_CAP_FORBIDDEN",
      },
      { status: 403 }
    );
  }
  if (err instanceof BudgetExceededError) {
    return NextResponse.json(
      {
        error: err.message,
        code: "AI_BUDGET_EXCEEDED",
        budgetStatus: err.budgetStatus,
      },
      { status: 429 }
    );
  }
  return NextResponse.json(
    { error: `${context}: ${sanitizeDatabaseErrorMessage(err)}` },
    { status: 500 }
  );
}

const StartJobSchema = z.object({
  opportunityId: z.string().min(1),
  forceRefresh: z.boolean().optional(),
  executionMode: z.enum(["inngest", "inline"]).optional(),
});

export async function handlePostStartAnalysisJob(
  request: Request,
  deps: IntelligenceHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const rawBody = await request.json().catch(() => null);
    const parsed = StartJobSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload. Provide opportunityId." },
        { status: 400 }
      );
    }

    const { opportunityId, forceRefresh, executionMode } = parsed.data;
    const getOpp =
      deps.getOpportunity ??
      ((id: string) => getDiscoveredOpportunityById(id, deps.query));
    const opp = await getOpp(opportunityId);
    if (!opp) {
      return NextResponse.json(
        { error: "Opportunity not found." },
        { status: 404 }
      );
    }

    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const companyId = profile.companyId ?? null;
    const profileVersion = profile.profileVersion ?? 0;

    const baseKey = buildAnalysisIdempotencyKey({
      userId,
      companyId,
      opportunityId: opp.id,
      profileVersion,
      contentHash: opp.contentHash,
    });
    const idempotencyKey = forceRefresh
      ? `${baseKey}_${crypto.randomUUID().slice(0, 8)}`
      : baseKey;

    if (!forceRefresh) {
      const existing = await findReusableOrActiveJob(
        { userId, idempotencyKey, includeCompleted: true },
        deps.query
      );
      if (existing) {
        const [requirements, documents] = await Promise.all([
          listStructuredRequirementsForJob(existing.id, userId, deps.query),
          listProcurementDocumentsForOpportunity(
            { opportunityId: opp.id, userId },
            deps.query
          ),
        ]);
        return NextResponse.json({
          ok: true,
          deduplicated: true,
          job: existing,
          requirements,
          documents,
        });
      }
    }

    const checkBudget =
      deps.checkBudget ??
      ((uid: string, est?: number) =>
        assertWithinAiSpendingLimit(uid, est, deps.query));
    await checkBudget(userId, DEFAULT_GEMINI_FLASH_LITE_CALL_USD);

    const job = await createAnalysisJob(
      {
        userId,
        companyId,
        discoveredOpportunityId: opp.id,
        idempotencyKey,
        profileVersion,
      },
      deps.query
    );

    if (executionMode === "inline") {
      const finished = await runDurableAnalysisWorkflow(
        {
          jobId: job.id,
          userId,
          opportunityId: opp.id,
          forceRefresh,
        },
        {
          query: deps.query,
          getOpportunity: deps.getOpportunity,
          getBundle: deps.getBundle,
          checkBudget: deps.checkBudget,
          ...deps.workflowDeps,
        }
      );
      const [requirements, documents] = await Promise.all([
        listStructuredRequirementsForJob(finished.id, userId, deps.query),
        listProcurementDocumentsForOpportunity(
          { opportunityId: opp.id, userId },
          deps.query
        ),
      ]);
      return NextResponse.json({
        ok: true,
        deduplicated: false,
        dispatchedVia: "inline",
        job: finished,
        requirements,
        documents,
      });
    }

    const sendFn =
      deps.sendInngestEvent ??
      ((payload: { name: string; data: Record<string, unknown> }) =>
        inngest.send(payload));

    const eventRes = await sendFn({
      name: "radar/analysis.requested",
      data: {
        jobId: job.id,
        userId,
        companyId,
        opportunityId: opp.id,
        idempotencyKey,
        forceRefresh: Boolean(forceRefresh),
      },
    });

    return NextResponse.json(
      {
        ok: true,
        deduplicated: false,
        dispatchedVia: "inngest_event",
        eventIds: eventRes.ids,
        job: {
          ...job,
          inngestEventId: eventRes.ids[0] ?? null,
        },
      },
      { status: 202 }
    );
  } catch (err) {
    return handleError(err, "Failed to start opportunity intelligence job");
  }
}

export async function handleGetAnalysisJobs(
  request: Request,
  deps: IntelligenceHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const { searchParams } = new URL(request.url);
    const opportunityId = searchParams.get("opportunityId") ?? undefined;
    const jobs = await listAnalysisJobsForUser(
      { userId, opportunityId, limit: 20 },
      deps.query
    );
    return NextResponse.json({ jobs });
  } catch (err) {
    return handleError(err, "Failed to list analysis jobs");
  }
}

export async function handleGetAnalysisJobDetail(
  _request: Request,
  jobId: string,
  deps: IntelligenceHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const job = await getAnalysisJobForUser(jobId, userId, deps.query);
    if (!job) {
      return NextResponse.json(
        { error: "Analysis job not found." },
        { status: 404 }
      );
    }

    const [requirements, documents, budgetStatus] = await Promise.all([
      listStructuredRequirementsForJob(job.id, userId, deps.query),
      listProcurementDocumentsForOpportunity(
        { opportunityId: job.discoveredOpportunityId, userId },
        deps.query
      ),
      (deps.getBudgetStatus ?? getUserAiBudgetStatus)(userId, deps.query),
    ]);

    return NextResponse.json({
      job,
      requirements,
      documents: documents.map((d) => ({
        ...d,
        // Avoid sending full megabytes of extracted text on polling responses;
        // pages preview + metadata suffice while keeping full text cached in Neon.
        extractedText: d.extractedText ? d.extractedText.slice(0, 2000) : null,
        pages: d.pages.map((p) => ({
          pageNumber: p.pageNumber,
          nonWhitespaceChars: p.nonWhitespaceChars,
          text: p.text.slice(0, 350),
        })),
      })),
      budgetStatus,
    });
  } catch (err) {
    return handleError(err, "Failed to load analysis job");
  }
}

export async function handlePostCancelAnalysisJob(
  _request: Request,
  jobId: string,
  deps: IntelligenceHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const cancelled = await requestCancelAnalysisJob(jobId, userId, deps.query);
    if (!cancelled) {
      return NextResponse.json(
        { error: "Analysis job not found." },
        { status: 404 }
      );
    }

    const sendFn =
      deps.sendInngestEvent ??
      ((payload: { name: string; data: Record<string, unknown> }) =>
        inngest.send(payload));

    await sendFn({
      name: "radar/analysis.cancel",
      data: {
        jobId: cancelled.id,
        userId,
      },
    }).catch(() => ({ ids: [] }));

    return NextResponse.json({
      ok: true,
      job: cancelled,
    });
  } catch (err) {
    return handleError(err, "Failed to cancel analysis job");
  }
}

export async function handleGetBudgetPolicy(
  _request: Request,
  deps: IntelligenceHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const status = await (deps.getBudgetStatus ?? getUserAiBudgetStatus)(
      userId,
      deps.query
    );
    return NextResponse.json({ budgetStatus: status });
  } catch (err) {
    return handleError(err, "Failed to load AI budget status");
  }
}

const BudgetPolicySchema = z.object({
  dailyLimitUsd: z.number().min(0).max(500),
  monthlyLimitUsd: z.number().min(0).max(2000),
  hardStop: z.boolean().optional(),
});

export async function handlePutBudgetPolicy(
  request: Request,
  deps: IntelligenceHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const body = await request.json().catch(() => null);
    const parsed = BudgetPolicySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid budget values." },
        { status: 400 }
      );
    }

    await (deps.upsertBudgetPolicy ?? upsertUserAiBudgetPolicy)(
      {
        userId,
        dailyLimitUsd: parsed.data.dailyLimitUsd,
        monthlyLimitUsd: parsed.data.monthlyLimitUsd,
        hardStop: parsed.data.hardStop ?? true,
      },
      deps.query
    );

    const status = await (deps.getBudgetStatus ?? getUserAiBudgetStatus)(
      userId,
      deps.query
    );
    return NextResponse.json({ ok: true, budgetStatus: status });
  } catch (err) {
    return handleError(err, "Failed to update AI budget policy");
  }
}
