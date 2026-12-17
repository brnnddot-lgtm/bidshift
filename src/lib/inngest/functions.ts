import { runDurableAnalysisWorkflow } from "../intelligence/analyzer-workflow";
import { listRadarSources } from "../radar/radar-db";
import { syncSingleRadarSource } from "../radar/sync-service";
import type { RadarSourceId } from "../radar/types";
import { inngest } from "./client";

/**
 * Durable 6-hour scheduled synchronization for all enabled Opportunity Radar
 * adapters. Serialized with `concurrency: 1` and guarded inside `syncSingleRadarSource`
 * by an atomic per-source PostgreSQL lease lock + fencing token.
 */
export const radarScheduledSync = inngest.createFunction(
  {
    id: "radar-scheduled-sync",
    retries: 2,
    concurrency: [{ limit: 1 }],
    triggers: [{ cron: "0 */6 * * *" }],
  },
  async ({ step }) => {
    const sources = await step.run("list-enabled-sources", async () => {
      const all = await listRadarSources();
      return all.filter((s) => s.enabled);
    });

    const outcomes = [];
    for (const source of sources) {
      const outcome = await step.run(`sync-source-${source.id}`, async () =>
        syncSingleRadarSource(source, {
          triggeredByUserId: null,
          triggerType: "cron",
          maxPages: 2,
          pageSize: 25,
        })
      );
      outcomes.push(outcome);
    }

    return {
      syncedSources: outcomes.length,
      outcomes,
    };
  }
);

/**
 * Event-triggered durable Radar sync (`radar/sync.requested`).
 * Uses per-source CEL concurrency key so same-source events serialize at the
 * Inngest queue layer in addition to atomic PostgreSQL lease locking.
 */
export const radarSyncRequested = inngest.createFunction(
  {
    id: "radar-sync-requested",
    retries: 2,
    concurrency: [
      {
        limit: 1,
        key: 'has(event.data.sourceId) ? event.data.sourceId : "all"',
      },
      { limit: 1 },
    ],
    triggers: [{ event: "radar/sync.requested" }],
  },
  async ({ event, step }) => {
    const payload = (event.data ?? {}) as {
      sourceId?: string;
      triggeredByUserId?: string | null;
      maxPages?: number;
      pageSize?: number;
    };

    const requestedSourceId =
      payload.sourceId === "world_bank" || payload.sourceId === "uk_contracts_finder"
        ? (payload.sourceId as RadarSourceId)
        : undefined;

    const sources = await step.run("list-target-sources", async () => {
      const all = await listRadarSources();
      return all.filter(
        (s) => s.enabled && (!requestedSourceId || s.id === requestedSourceId)
      );
    });

    const outcomes = [];
    for (const source of sources) {
      const outcome = await step.run(`sync-source-${source.id}`, async () =>
        syncSingleRadarSource(source, {
          triggeredByUserId: payload.triggeredByUserId ?? null,
          triggerType: "event",
          maxPages: payload.maxPages ?? 1,
          pageSize: payload.pageSize ?? 25,
        })
      );
      outcomes.push(outcome);
    }

    return {
      syncedSources: outcomes.length,
      outcomes,
    };
  }
);

/**
 * Durable multi-stage opportunity intelligence workflow (`radar/analysis.requested`).
 * Handles document retrieval, native PDF/HTML extraction, OCR fallback hooks,
 * prompt-injection-safe requirement extraction, verbatim evidence verification,
 * Company DNA matching, budget caps, idempotency, retries, and user cancellation.
 */
export const radarAnalysisRequested = inngest.createFunction(
  {
    id: "radar-analysis-requested",
    retries: 2,
    idempotency: "event.data.idempotencyKey",
    concurrency: [
      { limit: 2, key: "event.data.userId" },
      { limit: 1, key: "event.data.jobId" },
    ],
    cancelOn: [
      {
        event: "radar/analysis.cancel",
        if: "async.data.jobId == event.data.jobId && async.data.userId == event.data.userId",
      },
    ],
    triggers: [{ event: "radar/analysis.requested" }],
  },
  async ({ event, step }) => {
    const data = (event.data ?? {}) as {
      jobId?: string;
      userId?: string;
      opportunityId?: string;
      forceRefresh?: boolean;
    };

    if (!data.jobId || !data.userId || !data.opportunityId) {
      throw new Error(
        "Missing required analysis workflow payload (jobId, userId, opportunityId)."
      );
    }

    const completed = await runDurableAnalysisWorkflow(
      {
        jobId: data.jobId,
        userId: data.userId,
        opportunityId: data.opportunityId,
        forceRefresh: Boolean(data.forceRefresh),
      },
      {
        runStep: <T>(id: string, fn: () => Promise<T>) =>
          step.run(id, fn) as Promise<T>,
      }
    );

    return {
      jobId: completed.id,
      stage: completed.stage,
      decisionRecommendation:
        completed.analysisSummary?.decisionRecommendation ?? null,
      cacheHit: completed.cacheHit,
      estimatedCostUsd: completed.estimatedCostUsd,
    };
  }
);

export const inngestFunctions = [
  radarScheduledSync,
  radarSyncRequested,
  radarAnalysisRequested,
];
