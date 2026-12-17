import type { QueryExecutor } from "../briefs-db";
import { getRadarAdapter } from "./adapters";
import {
  finishSyncRunRecord,
  listRadarSources,
  markExpiredDiscoveredOpportunities,
  startSyncRunRecord,
  upsertNormalizedOpportunities,
} from "./radar-db";
import type {
  RadarAdapter,
  RadarSourceHealthRecord,
  RadarSourceId,
  RadarSyncTriggerType,
} from "./types";

export interface SyncSourceOutcome {
  sourceId: RadarSourceId;
  runId: string;
  status: "completed" | "failed";
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  duplicateCount: number;
  expiredCount: number;
  errorMessage: string | null;
}

export interface SyncDeps {
  query?: QueryExecutor;
  getAdapter?: (sourceId: RadarSourceId) => RadarAdapter;
  now?: Date;
}

export async function syncSingleRadarSource(
  source: RadarSourceHealthRecord,
  opts: {
    triggeredByUserId: string | null;
    triggerType: RadarSyncTriggerType;
    maxPages?: number;
    pageSize?: number;
  },
  deps: SyncDeps = {}
): Promise<SyncSourceOutcome> {
  const now = deps.now ?? new Date();
  const resolveAdapter = deps.getAdapter ?? getRadarAdapter;
  const runId = await startSyncRunRecord(
    source.id,
    opts.triggeredByUserId,
    opts.triggerType,
    deps.query
  );

  try {
    const adapter = resolveAdapter(source.id);
    const batch = await adapter.fetchBatch({
      cursorState: source.cursorState,
      lastSuccessAt: source.lastSuccessAt,
      maxPages: opts.maxPages ?? source.maxPagesPerRun ?? 2,
      pageSize: opts.pageSize ?? 25,
      now,
    });

    const upsertRes = await upsertNormalizedOpportunities(
      batch.items,
      deps.query
    );
    const expiredCount = await markExpiredDiscoveredOpportunities(
      now,
      deps.query
    );

    await finishSyncRunRecord(
      {
        runId,
        sourceId: source.id,
        status: "completed",
        fetchedCount: batch.items.length,
        insertedCount: upsertRes.insertedCount,
        updatedCount: upsertRes.updatedCount,
        expiredCount,
        duplicateCount: upsertRes.duplicateCount,
        cursorState: batch.nextCursorState,
      },
      deps.query
    );

    return {
      sourceId: source.id,
      runId,
      status: "completed",
      fetchedCount: batch.items.length,
      insertedCount: upsertRes.insertedCount,
      updatedCount: upsertRes.updatedCount,
      duplicateCount: upsertRes.duplicateCount,
      expiredCount,
      errorMessage: null,
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Unknown source synchronization error";
    await finishSyncRunRecord(
      {
        runId,
        sourceId: source.id,
        status: "failed",
        fetchedCount: 0,
        insertedCount: 0,
        updatedCount: 0,
        expiredCount: 0,
        duplicateCount: 0,
        errorMessage,
      },
      deps.query
    );

    return {
      sourceId: source.id,
      runId,
      status: "failed",
      fetchedCount: 0,
      insertedCount: 0,
      updatedCount: 0,
      duplicateCount: 0,
      expiredCount: 0,
      errorMessage,
    };
  }
}

export async function syncAllEnabledRadarSources(
  opts: {
    triggeredByUserId: string | null;
    triggerType: RadarSyncTriggerType;
    sourceId?: RadarSourceId;
    maxPages?: number;
    pageSize?: number;
  },
  deps: SyncDeps = {}
): Promise<SyncSourceOutcome[]> {
  const sources = await listRadarSources(deps.query);
  const targets = sources.filter(
    (s) => s.enabled && (!opts.sourceId || s.id === opts.sourceId)
  );

  const outcomes: SyncSourceOutcome[] = [];
  for (const source of targets) {
    const res = await syncSingleRadarSource(source, opts, deps);
    outcomes.push(res);
  }
  return outcomes;
}
