import { listRadarSources } from "../radar/radar-db";
import { syncSingleRadarSource } from "../radar/sync-service";
import type { RadarSourceId } from "../radar/types";
import { inngest } from "./client";

/**
 * Durable 6-hour scheduled synchronization for all enabled Opportunity Radar
 * adapters. Each source executes in its own isolated retriable Inngest step.
 */
export const radarScheduledSync = inngest.createFunction(
  {
    id: "radar-scheduled-sync",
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
 */
export const radarSyncRequested = inngest.createFunction(
  {
    id: "radar-sync-requested",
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
          triggerType: "manual",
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

export const inngestFunctions = [radarScheduledSync, radarSyncRequested];
