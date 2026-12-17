import { NextResponse } from "next/server";
import { analyzeBrief } from "../analyze-brief";
import {
  getSavedBriefForUser,
  sanitizeDatabaseErrorMessage,
  saveAnalyzedBrief,
} from "../briefs-db";
import { buildCompanyProfileContextFromBundle } from "../company-context";
import { getCompanyWorkspaceBundle } from "../company-db";
import { inngest } from "../inngest/client";
import {
  BudgetExceededError,
  assertWithinAiSpendingLimit,
  finalizeReservedAiUsage,
  reserveAiBudgetSlot,
} from "../intelligence/cost-protection";
import { UnauthorizedError, requireUserId } from "../server-auth";
import { SOURCE_FEASIBILITY_CATALOG } from "./adapters";
import {
  findCachedAnalysisForOpportunity,
  getAiUsageSummaryForUser,
  getDiscoveredOpportunityById,
  linkOpportunityToWorkspaceForUser,
  listRadarSources,
  listRecentSyncRuns,
  queryMatchedOpportunitiesForUser,
  recordAiUsageEvent,
  toggleSavedOpportunityForUser,
} from "./radar-db";
import { syncAllEnabledRadarSources } from "./sync-service";
import type {
  DiscoveredOpportunityRecord,
  EligibilityMatchStatus,
  OpportunityFeedTab,
  OpportunityQueryFilters,
  OpportunitySortOption,
  RadarSourceId,
} from "./types";

const IN_FLIGHT_ANALYSES = new Set<string>();
const ESTIMATED_GEMINI_FLASH_LITE_CALL_USD = 0.0008;

export interface RadarHandlerDeps {
  getAuth?: () => Promise<{ userId: string | null }>;
  getBundle?: typeof getCompanyWorkspaceBundle;
  analyze?: typeof analyzeBrief;
  syncAll?: typeof syncAllEnabledRadarSources;
  getOpportunity?: typeof getDiscoveredOpportunityById;
  findCached?: typeof findCachedAnalysisForOpportunity;
  saveBrief?: typeof saveAnalyzedBrief;
  getSavedBrief?: typeof getSavedBriefForUser;
  recordUsage?: typeof recordAiUsageEvent;
  checkBudget?: typeof assertWithinAiSpendingLimit;
  linkWorkspace?: typeof linkOpportunityToWorkspaceForUser;
  sendInngestEvent?: (payload: {
    name: string;
    data: Record<string, unknown>;
  }) => Promise<{ ids: string[] }>;
  now?: Date;
}

function handleError(err: unknown, context: string) {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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

export function buildBriefTextFromDiscoveredOpportunity(
  opp: DiscoveredOpportunityRecord
): string {
  const sections = [
    `Project Title: ${opp.title}`,
    opp.buyerOrganization ? `Buyer Organization: ${opp.buyerOrganization}` : null,
    opp.externalReference ? `Reference Number: ${opp.externalReference}` : null,
    `Source Portal: ${opp.sourceId} (${opp.externalId})`,
    `Original Notice URL: ${opp.noticeUrl}`,
    opp.country ? `Country: ${opp.country}` : null,
    opp.deliveryLocation ? `Delivery Location: ${opp.deliveryLocation}` : null,
    opp.serviceCategory ? `Category / Method: ${opp.serviceCategory}` : null,
    opp.language ? `Language: ${opp.language}` : null,
    opp.publishedAt ? `Published Date: ${opp.publishedAt}` : null,
    opp.deadlineDisplay
      ? `Proposal Submission Deadline: ${opp.deadlineDisplay}`
      : opp.submissionDeadlineAt
        ? `Proposal Submission Deadline: ${opp.submissionDeadlineAt}`
        : null,
    opp.contractValueMax !== null || opp.contractValueMin !== null
      ? `Estimated Value: ${opp.contractCurrency ?? ""} ${opp.contractValueMin ?? ""}${
          opp.contractValueMax !== null && opp.contractValueMax !== opp.contractValueMin
            ? ` - ${opp.contractValueMax}`
            : ""
        }`.trim()
      : null,
    opp.submissionRoute ? `Submission Instructions: ${opp.submissionRoute}` : null,
    opp.contactEmail ? `Contact Email: ${opp.contactEmail}` : null,
    opp.eligibilityRestrictions.length > 0
      ? `Eligibility Notes:\n- ${opp.eligibilityRestrictions.join("\n- ")}`
      : null,
    opp.documents.length > 0
      ? `Procurement Documents:\n- ${opp.documents
          .map((d) => `${d.title}: ${d.url}`)
          .join("\n- ")}`
      : null,
    `\nFull Notice Description:\n${opp.description}`,
  ].filter(Boolean);

  return sections.join("\n");
}

function parseFiltersFromUrl(urlStr: string): OpportunityQueryFilters {
  const { searchParams } = new URL(urlStr);
  const rawTab = searchParams.get("tab") ?? "for_you";
  const tab: OpportunityFeedTab = (
    [
      "for_you",
      "all",
      "saved",
      "closing_soon",
      "recently_published",
      "analyzed",
    ].includes(rawTab)
      ? rawTab
      : "for_you"
  ) as OpportunityFeedTab;

  const rawSource = searchParams.get("sourceId") ?? "all";
  const sourceId: RadarSourceId | "all" =
    rawSource === "world_bank" || rawSource === "uk_contracts_finder"
      ? rawSource
      : "all";

  const rawElig = searchParams.get("eligibility") ?? "all";
  const eligibility: EligibilityMatchStatus | "all" = (
    [
      "likely_eligible",
      "needs_verification",
      "likely_ineligible",
    ].includes(rawElig)
      ? rawElig
      : "all"
  ) as EligibilityMatchStatus | "all";

  const rawSort = searchParams.get("sort");
  const sort: OpportunitySortOption | undefined =
    rawSort === "best_match" ||
    rawSort === "closing_soonest" ||
    rawSort === "newest" ||
    rawSort === "highest_value"
      ? rawSort
      : undefined;

  const page = Number(searchParams.get("page") ?? "1");
  const pageSize = Number(searchParams.get("pageSize") ?? "20");
  const minScore = Number(searchParams.get("minScore") ?? "0");
  const excludeExpiredParam = searchParams.get("excludeExpired");

  return {
    tab,
    search: searchParams.get("search") ?? undefined,
    sourceId,
    eligibility,
    country: searchParams.get("country") ?? undefined,
    service: searchParams.get("service") ?? undefined,
    internationalOnly: searchParams.get("internationalOnly") === "true",
    excludeExpired:
      excludeExpiredParam === "true"
        ? true
        : excludeExpiredParam === "false"
          ? false
          : undefined,
    minScore: Number.isFinite(minScore) && minScore > 0 ? minScore : undefined,
    sort,
    page: Number.isFinite(page) && page >= 1 ? Math.trunc(page) : 1,
    pageSize: Number.isFinite(pageSize) && pageSize >= 5 ? Math.trunc(pageSize) : 20,
  };
}

export async function handleGetRadarOpportunities(
  request: Request,
  deps: RadarHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const getBundle = deps.getBundle ?? getCompanyWorkspaceBundle;
    const bundle = await getBundle(userId);
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const filters = parseFiltersFromUrl(request.url);

    const [feed, sources, recentRuns, aiUsage] = await Promise.all([
      queryMatchedOpportunitiesForUser({
        userId,
        filters,
        profile,
        bundle,
        now: deps.now,
      }),
      listRadarSources(),
      listRecentSyncRuns(8),
      getAiUsageSummaryForUser(userId),
    ]);

    return NextResponse.json({
      ...feed,
      sources,
      recentRuns,
      aiUsage,
      profileConfigured: profile.isConfigured,
      companyName: bundle.company?.name ?? null,
      feasibilityCatalog: SOURCE_FEASIBILITY_CATALOG,
    });
  } catch (err) {
    return handleError(err, "Failed to load discovered opportunities");
  }
}

export async function handlePostRadarSync(
  request: Request,
  deps: RadarHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const body = (await request.json().catch(() => ({}))) as {
      sourceId?: string;
      mode?: "direct" | "event";
      maxPages?: number;
      pageSize?: number;
    };

    const sourceId =
      body.sourceId === "world_bank" || body.sourceId === "uk_contracts_finder"
        ? body.sourceId
        : undefined;

    const maxPages =
      typeof body.maxPages === "number" && body.maxPages >= 1 && body.maxPages <= 3
        ? Math.trunc(body.maxPages)
        : 2;
    const pageSize =
      typeof body.pageSize === "number" && body.pageSize >= 5 && body.pageSize <= 50
        ? Math.trunc(body.pageSize)
        : 25;

    if (body.mode === "event") {
      const sendFn =
        deps.sendInngestEvent ??
        ((payload: { name: string; data: Record<string, unknown> }) =>
          inngest.send(payload));
      const dispatched = await sendFn({
        name: "radar/sync.requested",
        data: {
          sourceId: sourceId ?? null,
          triggeredByUserId: userId,
          maxPages,
          pageSize,
        },
      });
      return NextResponse.json({
        ok: true,
        dispatchedVia: "inngest_event",
        eventIds: dispatched.ids,
      });
    }

    const syncFn = deps.syncAll ?? syncAllEnabledRadarSources;
    const outcomes = await syncFn(
      {
        triggeredByUserId: userId,
        triggerType: "manual",
        sourceId,
        maxPages,
        pageSize,
      },
      { now: deps.now }
    );

    const sources = await listRadarSources();
    const recentRuns = await listRecentSyncRuns(8);
    return NextResponse.json({ outcomes, sources, recentRuns });
  } catch (err) {
    return handleError(err, "Failed to synchronize procurement sources");
  }
}

export async function handleCronRadarSync(
  request: Request,
  deps: RadarHandlerDeps = {}
) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
  }

  try {
    const syncFn = deps.syncAll ?? syncAllEnabledRadarSources;
    const outcomes = await syncFn(
      {
        triggeredByUserId: null,
        triggerType: "cron",
        maxPages: 2,
        pageSize: 25,
      },
      { now: deps.now }
    );
    return NextResponse.json({ ok: true, outcomes });
  } catch (err) {
    return handleError(err, "Scheduled radar sync failed");
  }
}

export async function handlePostSaveOpportunity(
  request: Request,
  opportunityId: string,
  deps: RadarHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const getOpp = deps.getOpportunity ?? getDiscoveredOpportunityById;
    const opp = await getOpp(opportunityId);
    if (!opp) {
      return NextResponse.json(
        { error: "Opportunity not found." },
        { status: 404 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      save?: boolean;
      bidWorkspaceStatus?: "shortlisted" | "in_bid" | null;
    };

    const getBundle = deps.getBundle ?? getCompanyWorkspaceBundle;
    const bundle = await getBundle(userId);
    const companyId = bundle.company?.id ?? null;

    if (typeof body.save === "boolean") {
      await toggleSavedOpportunityForUser({
        userId,
        companyId,
        opportunityId: opp.id,
        save: body.save,
      });
    }

    if (
      body.bidWorkspaceStatus === "shortlisted" ||
      body.bidWorkspaceStatus === "in_bid"
    ) {
      await (deps.linkWorkspace ?? linkOpportunityToWorkspaceForUser)({
        userId,
        companyId,
        opportunityId: opp.id,
        bidWorkspaceStatus: body.bidWorkspaceStatus,
      });
    }

    return NextResponse.json({ ok: true, opportunityId: opp.id });
  } catch (err) {
    return handleError(err, "Failed to update saved opportunity");
  }
}

export async function handlePostAnalyzeOpportunity(
  _request: Request,
  opportunityId: string,
  deps: RadarHandlerDeps = {}
) {
  let lockKey = "";
  try {
    const userId = await requireUserId(deps.getAuth);
    const getOpp = deps.getOpportunity ?? getDiscoveredOpportunityById;
    const opp = await getOpp(opportunityId);
    if (!opp) {
      return NextResponse.json(
        { error: "Opportunity not found." },
        { status: 404 }
      );
    }

    const getBundle = deps.getBundle ?? getCompanyWorkspaceBundle;
    const bundle = await getBundle(userId);
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const profileVersion = profile.profileVersion ?? null;

    const findCachedFn = deps.findCached ?? findCachedAnalysisForOpportunity;
    const cached = await findCachedFn({
      userId,
      opportunityId: opp.id,
      contentHash: opp.contentHash,
      profileVersion,
    });

    const recordUsageFn = deps.recordUsage ?? recordAiUsageEvent;
    const linkWorkspaceFn = deps.linkWorkspace ?? linkOpportunityToWorkspaceForUser;

    if (cached) {
      await recordUsageFn({
        userId,
        opportunityId: opp.id,
        briefId: cached.briefId,
        contentHash: opp.contentHash,
        profileVersion,
        providerModel: "google/gemini-2.5-flash-lite",
        cacheHit: true,
        estimatedCostUsd: 0,
        status: "cache_hit",
      });
      await linkWorkspaceFn({
        userId,
        companyId: bundle.company?.id ?? null,
        opportunityId: opp.id,
        linkedBriefId: cached.briefId,
      });

      const getSaved = deps.getSavedBrief ?? getSavedBriefForUser;
      const savedBrief = await getSaved(userId, cached.briefId);

      return NextResponse.json({
        briefId: cached.briefId,
        brief: savedBrief?.entry ?? null,
        cacheHit: true,
      });
    }

    const useAtomicReserve = !deps.recordUsage && !deps.checkBudget;
    let reservationId: string | null = null;
    if (useAtomicReserve) {
      const res = await reserveAiBudgetSlot({
        userId,
        opportunityId: opp.id,
        contentHash: opp.contentHash,
        profileVersion,
        providerModel: "google/gemini-2.5-flash-lite",
        reserveAmountUsd: ESTIMATED_GEMINI_FLASH_LITE_CALL_USD,
      });
      reservationId = res.reservationId;
    } else if (deps.checkBudget) {
      await deps.checkBudget(userId, ESTIMATED_GEMINI_FLASH_LITE_CALL_USD);
    }

    lockKey = `${userId}:${opp.id}:${opp.contentHash}:${profileVersion ?? 0}`;
    if (IN_FLIGHT_ANALYSES.has(lockKey)) {
      if (reservationId) {
        await finalizeReservedAiUsage({
          reservationId,
          userId,
          status: "released",
          estimatedCostUsd: 0,
        }).catch(() => undefined);
      }
      return NextResponse.json(
        {
          error:
            "An AI qualification analysis for this notice is already running. Please wait a moment.",
        },
        { status: 409 }
      );
    }
    IN_FLIGHT_ANALYSES.add(lockKey);

    try {
      const briefText = buildBriefTextFromDiscoveredOpportunity(opp);
      const analyzeFn = deps.analyze ?? analyzeBrief;
      const analysis = await analyzeFn(briefText, { profile });

      const saveBriefFn = deps.saveBrief ?? saveAnalyzedBrief;
      const saved = await saveBriefFn({
        userId,
        pastedText: briefText,
        sourceUrl: opp.noticeUrl,
        buyer: opp.buyerOrganization,
        analysis,
        companyId: bundle.company?.id ?? null,
        profileVersion,
        evaluationVersion: analysis.evaluationMeta?.evaluationVersion ?? 2,
        profileSnapshot: analysis.evaluationMeta?.profileSnapshot ?? null,
        discoveredOpportunityId: opp.id,
        contentHash: opp.contentHash,
      });

      await linkWorkspaceFn({
        userId,
        companyId: bundle.company?.id ?? null,
        opportunityId: opp.id,
        linkedBriefId: saved.id,
        bidWorkspaceStatus: analysis.decision === "Bid" ? "in_bid" : "shortlisted",
      });

      if (reservationId) {
        await finalizeReservedAiUsage({
          reservationId,
          userId,
          briefId: saved.id,
          estimatedCostUsd: ESTIMATED_GEMINI_FLASH_LITE_CALL_USD,
          status: "completed",
        });
      } else {
        await recordUsageFn({
          userId,
          opportunityId: opp.id,
          briefId: saved.id,
          contentHash: opp.contentHash,
          profileVersion,
          providerModel: "google/gemini-2.5-flash-lite",
          cacheHit: false,
          estimatedCostUsd: ESTIMATED_GEMINI_FLASH_LITE_CALL_USD,
          status: "completed",
        });
      }

      return NextResponse.json({
        briefId: saved.id,
        brief: saved,
        cacheHit: false,
      });
    } catch (innerErr) {
      if (reservationId) {
        await finalizeReservedAiUsage({
          reservationId,
          userId,
          status: "released",
          estimatedCostUsd: 0,
        }).catch(() => undefined);
      }
      throw innerErr;
    }
  } catch (err) {
    return handleError(err, "Failed to analyze discovered opportunity");
  } finally {
    if (lockKey) {
      IN_FLIGHT_ANALYSES.delete(lockKey);
    }
  }
}
