import crypto from "node:crypto";
import { buildCompanyProfileContextFromBundle } from "../company-context";
import { getCompanyWorkspaceBundle } from "../company-db";
import type { RawPdfPageExtractor } from "../pdf-extract";
import { buildBriefTextFromDiscoveredOpportunity } from "../radar/radar-api-handlers";
import {
  getDiscoveredOpportunityById,
  linkOpportunityToWorkspaceForUser,
} from "../radar/radar-db";
import type { DiscoveredOpportunityRecord } from "../radar/types";
import {
  getAnalysisJobForUser,
  saveStructuredRequirementsForJob,
  updateAnalysisJobProgress,
  type AnalysisJobRecord,
} from "./analysis-jobs-db";
import {
  BudgetExceededError,
  DEFAULT_GEMINI_FLASH_LITE_CALL_USD,
  assertWithinAiSpendingLimit,
  finalizeReservedAiUsage,
  recordDetailedAiUsage,
  reserveAiBudgetSlot,
} from "./cost-protection";
import type { DnsLookupFn } from "../radar/url-safety";
import {
  createUnconfiguredOcrProvider,
  retrieveAndProcessOpportunityDocuments,
  type OcrProvider,
  type ProcessOpportunityDocumentsResult,
} from "./document-intelligence";
import {
  createOpenRouterRequirementExtractor,
  verifyAndEvaluateRequirements,
  type RequirementExtractionOutput,
  type RequirementExtractor,
} from "./requirement-extractor";
import type { RawExtractedRequirementCandidate } from "./requirement-schema";
import { classifyOpportunityTaxonomy } from "./taxonomy";
import type { QueryExecutor } from "../briefs-db";

export class JobCancelledError extends Error {
  constructor(message = "Analysis job was cancelled.") {
    super(message);
    this.name = "JobCancelledError";
  }
}

export type WorkflowStepRunner = <T>(id: string, fn: () => Promise<T>) => Promise<T>;

const defaultStepRunner: WorkflowStepRunner = async (_id, fn) => fn();

export interface RunAnalysisWorkflowInput {
  jobId: string;
  userId: string;
  opportunityId: string;
  forceRefresh?: boolean;
}

export interface RunAnalysisWorkflowDeps {
  runStep?: WorkflowStepRunner;
  query?: QueryExecutor;
  getOpportunity?: (id: string) => Promise<DiscoveredOpportunityRecord | null>;
  getBundle?: typeof getCompanyWorkspaceBundle;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  pdfExtractor?: RawPdfPageExtractor;
  ocrProvider?: OcrProvider;
  requirementExtractor?: RequirementExtractor;
  findReusableBundleForHash?: (params: {
    userId: string;
    companyId: string | null;
    opportunityId: string;
    profileVersion: number;
    bundleHash: string;
    excludeJobId: string;
  }) => Promise<AnalysisJobRecord | null>;
  checkBudget?: typeof assertWithinAiSpendingLimit;
  reserveBudget?: typeof reserveAiBudgetSlot;
  finalizeReservation?: typeof finalizeReservedAiUsage;
  recordUsage?: typeof recordDetailedAiUsage;
  linkWorkspace?: typeof linkOpportunityToWorkspaceForUser;
}

async function ensureNotCancelled(
  jobId: string,
  userId: string,
  query?: QueryExecutor
): Promise<AnalysisJobRecord> {
  const current = await getAnalysisJobForUser(jobId, userId, query);
  if (!current) {
    throw new Error("Analysis job not found or does not belong to this user.");
  }
  if (current.cancelRequested || current.cancelledAt) {
    throw new JobCancelledError("Cancelled by user before stage execution.");
  }
  return current;
}

async function defaultFindReusableJobByBundleHash(
  params: {
    userId: string;
    companyId: string | null;
    opportunityId: string;
    profileVersion: number;
    bundleHash: string;
    excludeJobId: string;
  },
  query?: QueryExecutor
): Promise<AnalysisJobRecord | null> {
  if (!query) {
    const { listAnalysisJobsForUser } = await import("./analysis-jobs-db");
    const jobs = await listAnalysisJobsForUser({
      userId: params.userId,
      opportunityId: params.opportunityId,
      limit: 15,
    });
    return (
      jobs.find(
        (j) =>
          j.id !== params.excludeJobId &&
          j.stage === "completed" &&
          !j.cancelRequested &&
          (j.companyId ?? null) === (params.companyId ?? null) &&
          j.profileVersion === params.profileVersion &&
          j.documentBundleHash === params.bundleHash &&
          Boolean(j.extractedRequirements)
      ) ?? null
    );
  }
  const rows = await query(
    `SELECT * FROM analysis_jobs
     WHERE user_id = $1
       AND discovered_opportunity_id = $2
       AND profile_version = $3
       AND document_bundle_hash = $4
       AND company_id IS NOT DISTINCT FROM $6
       AND stage = 'completed'
       AND cancel_requested = FALSE
       AND id != $5
       AND extracted_requirements_json IS NOT NULL
     ORDER BY completed_at DESC NULLS LAST
     LIMIT 1`,
    [
      params.userId,
      params.opportunityId,
      params.profileVersion,
      params.bundleHash,
      params.excludeJobId,
      params.companyId,
    ]
  );
  if (!rows[0]) return null;
  const { mapAnalysisJobRow } = await import("./analysis-jobs-db");
  return mapAnalysisJobRow(rows[0]);
}

export async function runDurableAnalysisWorkflow(
  input: RunAnalysisWorkflowInput,
  deps: RunAnalysisWorkflowDeps = {}
): Promise<AnalysisJobRecord> {
  const runStep = deps.runStep ?? defaultStepRunner;
  const query = deps.query;
  const getOpp =
    deps.getOpportunity ??
    ((id: string) => getDiscoveredOpportunityById(id, query));
  const getBundle = deps.getBundle ?? getCompanyWorkspaceBundle;
  const extractor =
    deps.requirementExtractor ?? createOpenRouterRequirementExtractor();
  const checkBudget =
    deps.checkBudget ??
    ((uid: string, est?: number) => assertWithinAiSpendingLimit(uid, est, query));
  const reserveBudget =
    deps.reserveBudget ??
    (deps.checkBudget
      ? null
      : (p: Parameters<typeof reserveAiBudgetSlot>[0]) =>
          reserveAiBudgetSlot(p, query));
  const finalizeReservation =
    deps.finalizeReservation ??
    ((p: Parameters<typeof finalizeReservedAiUsage>[0]) =>
      finalizeReservedAiUsage(p, query));
  const recordUsage =
    deps.recordUsage ??
    ((p: Parameters<typeof recordDetailedAiUsage>[0]) =>
      recordDetailedAiUsage(p, query));
  const linkWorkspace =
    deps.linkWorkspace ??
    ((p: Parameters<typeof linkOpportunityToWorkspaceForUser>[0]) =>
      linkOpportunityToWorkspaceForUser(p, query));

  try {
    // Stage 1: Load target opportunity & active company DNA
    const context = await runStep("load-context-and-taxonomy", async () => {
      await ensureNotCancelled(input.jobId, input.userId, query);
      const [opp, bundle] = await Promise.all([
        getOpp(input.opportunityId),
        getBundle(input.userId),
      ]);
      if (!opp) {
        throw new Error(`Opportunity '${input.opportunityId}' not found.`);
      }
      const taxonomy = classifyOpportunityTaxonomy({
        sourceId: opp.sourceId,
        title: opp.title,
        description: opp.description,
        serviceCategory: opp.serviceCategory,
        cpvCodes: opp.cpvCodes,
        sourceMetadata: opp.sourceMetadata,
      });
      await updateAnalysisJobProgress(
        {
          jobId: input.jobId,
          userId: input.userId,
          stage: "retrieving_documents",
          incrementAttempt: true,
        },
        query
      );
      return { opp, bundle, taxonomy };
    });

    const profile = buildCompanyProfileContextFromBundle(context.bundle);

    // Stage 2 & 3: Retrieve & Extract Documents (SSRF-safe, cached, hashed, OCR-aware)
    const docResult: ProcessOpportunityDocumentsResult = await runStep(
      "retrieve-and-extract-documents",
      async () => {
        await ensureNotCancelled(input.jobId, input.userId, query);
        const processed = await retrieveAndProcessOpportunityDocuments({
          userId: input.userId,
          opportunity: context.opp,
          noticeDescriptionFallbackText: buildBriefTextFromDiscoveredOpportunity(
            context.opp
          ),
          query,
          fetchImpl: deps.fetchImpl,
          dnsLookup: deps.dnsLookup,
          pdfExtractor: deps.pdfExtractor,
          ocrProvider: deps.ocrProvider ?? createUnconfiguredOcrProvider(),
          forceRefresh: input.forceRefresh,
        });

        await updateAnalysisJobProgress(
          {
            jobId: input.jobId,
            userId: input.userId,
            stage: "extracting_text",
            documentIds: processed.documents.map((d) => d.id),
            totalDocuments: processed.documents.length,
            processedDocuments: processed.documents.filter(
              (d) =>
                d.extractionStatus === "extracted" ||
                d.extractionStatus === "ocr_completed"
            ).length,
            documentBundleHash: processed.bundleHash,
          },
          query
        );
        return processed;
      }
    );

    // Check reusable document bundle cache BEFORE any paid AI call (even on forceRefresh
    // if upstream documents hashed identically for the same profileVersion).
    const cachedJob = await runStep("check-analysis-bundle-cache", async () => {
      await ensureNotCancelled(input.jobId, input.userId, query);
      return deps.findReusableBundleForHash
        ? deps.findReusableBundleForHash({
            userId: input.userId,
            companyId: profile.companyId,
            opportunityId: context.opp.id,
            profileVersion: profile.profileVersion,
            bundleHash: docResult.bundleHash,
            excludeJobId: input.jobId,
          })
        : defaultFindReusableJobByBundleHash(
            {
              userId: input.userId,
              companyId: profile.companyId,
              opportunityId: context.opp.id,
              profileVersion: profile.profileVersion,
              bundleHash: docResult.bundleHash,
              excludeJobId: input.jobId,
            },
            query
          );
    });

    if (cachedJob?.extractedRequirements) {
      return await runStep("complete-from-cache", async () => {
        const reusedBundle = {
          ...cachedJob.extractedRequirements!,
          jobId: input.jobId,
          requirements: cachedJob.extractedRequirements!.requirements.map((r) => ({
            ...r,
            id: `req_${crypto.randomUUID()}`,
          })),
        };
        await saveStructuredRequirementsForJob(
          {
            jobId: input.jobId,
            userId: input.userId,
            companyId: profile.companyId,
            discoveredOpportunityId: context.opp.id,
            requirements: reusedBundle.requirements,
          },
          query
        );
        await recordUsage({
          userId: input.userId,
          jobId: input.jobId,
          opportunityId: context.opp.id,
          contentHash: docResult.bundleHash,
          profileVersion: profile.profileVersion,
          providerModel: cachedJob.providerModel ?? extractor.modelId,
          cacheHit: true,
          estimatedCostUsd: 0,
          status: "cache_hit",
        });

        const completed = await updateAnalysisJobProgress(
          {
            jobId: input.jobId,
            userId: input.userId,
            stage: "completed",
            cacheHit: true,
            estimatedCostUsd: 0,
            providerModel: cachedJob.providerModel ?? extractor.modelId,
            extractedRequirements: reusedBundle,
            analysisSummary: {
              overallEligibility: reusedBundle.overallEligibility,
              decisionRecommendation: reusedBundle.decisionRecommendation,
              summary: reusedBundle.summary,
              taxonomyCategory: context.taxonomy.normalizedServiceCategory,
              procurementMethod: context.taxonomy.procurementMethod,
              securityFlags: docResult.securityFlags,
            },
          },
          query
        );
        return completed ?? cachedJob;
      });
    }

    // Stage 4: Retry-safe requirement extraction with atomic budget reservation
    const extractionOutput: RequirementExtractionOutput = await runStep(
      "extract-structured-requirements",
      async () => {
        const currentJob = await ensureNotCancelled(input.jobId, input.userId, query);

        // If an earlier attempt already persisted rawCandidates before Inngest
        // checkpointed this step, reuse them to guarantee at-most-once provider billing.
        if (currentJob.rawCandidates && currentJob.rawCandidates.length > 0) {
          return {
            candidates: currentJob.rawCandidates,
            model: currentJob.providerModel ?? extractor.modelId,
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: currentJob.estimatedCostUsd,
          };
        }

        await updateAnalysisJobProgress(
          {
            jobId: input.jobId,
            userId: input.userId,
            stage: "extracting_requirements",
            providerModel: extractor.modelId,
          },
          query
        );

        let reservationId: string | null = null;
        if (reserveBudget) {
          const res = await reserveBudget({
            userId: input.userId,
            jobId: input.jobId,
            opportunityId: context.opp.id,
            contentHash: docResult.bundleHash,
            profileVersion: profile.profileVersion,
            providerModel: extractor.modelId,
          });
          reservationId = res.reservationId;
        } else {
          await checkBudget(input.userId, DEFAULT_GEMINI_FLASH_LITE_CALL_USD);
        }

        try {
          const extracted = await extractor.extractRequirements({
            opportunity: context.opp,
            documents: docResult.documents,
          });

          // Persist raw candidates immediately so any subsequent retry avoids re-calling the LLM
          await updateAnalysisJobProgress(
            {
              jobId: input.jobId,
              userId: input.userId,
              stage: "extracting_requirements",
              providerModel: extracted.model,
              estimatedCostUsd: extracted.estimatedCostUsd,
              rawCandidates: extracted.candidates,
            },
            query
          );

          if (reservationId) {
            await finalizeReservation({
              reservationId,
              userId: input.userId,
              promptTokens: extracted.promptTokens,
              completionTokens: extracted.completionTokens,
              estimatedCostUsd: extracted.estimatedCostUsd,
              status: "completed",
            });
          } else {
            await recordUsage({
              userId: input.userId,
              jobId: input.jobId,
              opportunityId: context.opp.id,
              contentHash: docResult.bundleHash,
              profileVersion: profile.profileVersion,
              providerModel: extracted.model,
              cacheHit: false,
              promptTokens: extracted.promptTokens,
              completionTokens: extracted.completionTokens,
              estimatedCostUsd: extracted.estimatedCostUsd,
              status: "completed",
            });
          }

          return extracted;
        } catch (err) {
          if (reservationId) {
            await finalizeReservation({
              reservationId,
              userId: input.userId,
              status: "released",
              estimatedCostUsd: 0,
            }).catch(() => undefined);
          }
          throw err;
        }
      }
    );

    // Stage 5, 6, 7: Verify Evidence -> Match Company Profile -> Evaluate Eligibility
    const evaluatedBundle = await runStep(
      "verify-match-and-evaluate",
      async () => {
        await ensureNotCancelled(input.jobId, input.userId, query);
        await updateAnalysisJobProgress(
          {
            jobId: input.jobId,
            userId: input.userId,
            stage: "verifying_evidence",
          },
          query
        );

        await updateAnalysisJobProgress(
          {
            jobId: input.jobId,
            userId: input.userId,
            stage: "matching_company_profile",
          },
          query
        );

        const bundleResult = verifyAndEvaluateRequirements({
          opportunity: context.opp,
          jobId: input.jobId,
          documents: docResult.documents,
          candidates:
            extractionOutput.candidates as RawExtractedRequirementCandidate[],
          profile,
          bundle: context.bundle,
        });

        await updateAnalysisJobProgress(
          {
            jobId: input.jobId,
            userId: input.userId,
            stage: "evaluating_eligibility",
          },
          query
        );

        await saveStructuredRequirementsForJob(
          {
            jobId: input.jobId,
            userId: input.userId,
            companyId: profile.companyId,
            discoveredOpportunityId: context.opp.id,
            requirements: bundleResult.requirements,
          },
          query
        );

        await linkWorkspace({
          userId: input.userId,
          companyId: profile.companyId,
          opportunityId: context.opp.id,
          bidWorkspaceStatus:
            bundleResult.decisionRecommendation === "Bid"
              ? "in_bid"
              : "shortlisted",
        });

        return bundleResult;
      }
    );

    // Stage 8: Completed
    const finalJob = await runStep("finalize-analysis-job", async () => {
      await ensureNotCancelled(input.jobId, input.userId, query);
      const completed = await updateAnalysisJobProgress(
        {
          jobId: input.jobId,
          userId: input.userId,
          stage: "completed",
          cacheHit: false,
          estimatedCostUsd: extractionOutput.estimatedCostUsd,
          providerModel: extractionOutput.model,
          extractedRequirements: evaluatedBundle,
          analysisSummary: {
            overallEligibility: evaluatedBundle.overallEligibility,
            decisionRecommendation: evaluatedBundle.decisionRecommendation,
            summary: evaluatedBundle.summary,
            taxonomyCategory: context.taxonomy.normalizedServiceCategory,
            procurementMethod: context.taxonomy.procurementMethod,
            securityFlags: docResult.securityFlags,
          },
        },
        query
      );
      if (!completed) {
        throw new Error("Failed to persist completed analysis job.");
      }
      return completed;
    });

    return finalJob;
  } catch (err) {
    if (err instanceof JobCancelledError) {
      const cancelled = await getAnalysisJobForUser(input.jobId, input.userId, query);
      if (cancelled) return cancelled;
    }

    const message =
      err instanceof BudgetExceededError
        ? err.message
        : err instanceof Error
          ? err.message
          : "Analysis workflow failed.";

    const failed = await updateAnalysisJobProgress(
      {
        jobId: input.jobId,
        userId: input.userId,
        stage: "failed",
        errorMessage: message,
      },
      query
    ).catch(() => null);

    if (err instanceof BudgetExceededError && failed) {
      return failed;
    }
    throw err;
  }
}
