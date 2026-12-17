import crypto from "node:crypto";
import type { QueryExecutor } from "../briefs-db";
import { getRadarAdapter } from "./adapters";
import {
  acquireSourceSyncLease,
  FenceLeaseLostError,
  finishSyncRunFenced,
  listRadarSources,
  markExpiredDiscoveredOpportunities,
  reconcileCrossRevisionDuplicates,
  renewSourceSyncLease,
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
  runId: string | null;
  status: "completed" | "failed" | "skipped_locked";
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  duplicateCount: number;
  expiredCount: number;
  fenceToken: number | null;
  errorMessage: string | null;
}

export interface SyncDeps {
  query?: QueryExecutor;
  getAdapter?: (sourceId: RadarSourceId) => RadarAdapter;
  now?: Date;
  leaseTtlMs?: number;
  lockOwner?: string;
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
  const leaseTtlMs = Math.max(5000, deps.leaseTtlMs ?? 90_000);
  const lockOwner = deps.lockOwner ?? `wrk_${crypto.randomUUID()}`;

  const lease = await acquireSourceSyncLease(
    {
      sourceId: source.id,
      lockOwner,
      leaseTtlMs,
      now,
    },
    deps.query
  );

  if (!lease.acquired) {
    return {
      sourceId: source.id,
      runId: null,
      status: "skipped_locked",
      fetchedCount: 0,
      insertedCount: 0,
      updatedCount: 0,
      duplicateCount: 0,
      expiredCount: 0,
      fenceToken: null,
      errorMessage: lease.expiresAt
        ? `Sync already in progress by another worker (lease active until ${lease.expiresAt})`
        : "Sync already in progress by another worker",
    };
  }

  // Always read cursorState and lastSuccessAt from the authoritative locked row
  const activeSource = lease.source;
  const runId = await startSyncRunRecord(
    activeSource.id,
    opts.triggeredByUserId,
    opts.triggerType,
    deps.query,
    { lockOwner: lease.lockOwner, fenceToken: lease.fenceToken }
  );

  const resolveAdapter = deps.getAdapter ?? getRadarAdapter;

  try {
    const adapter = resolveAdapter(activeSource.id);
    const batch = await adapter.fetchBatch({
      cursorState: activeSource.cursorState,
      lastSuccessAt: activeSource.lastSuccessAt,
      maxPages: opts.maxPages ?? activeSource.maxPagesPerRun ?? 2,
      pageSize: opts.pageSize ?? 25,
      now,
      onPageCheckpoint: async () => {
        const renewed = await renewSourceSyncLease(
          {
            sourceId: activeSource.id,
            lockOwner: lease.lockOwner,
            fenceToken: lease.fenceToken,
            leaseTtlMs,
            now: new Date(),
          },
          deps.query
        );
        if (!renewed) {
          throw new FenceLeaseLostError(
            `Sync lease (${lease.lockOwner} / fence=${lease.fenceToken}) lost before next page fetch`
          );
        }
      },
    });

    // Renew lease once more right before committing DB batch
    const renewedBeforeCommit = await renewSourceSyncLease(
      {
        sourceId: activeSource.id,
        lockOwner: lease.lockOwner,
        fenceToken: lease.fenceToken,
        leaseTtlMs,
        now: new Date(),
      },
      deps.query
    );
    if (!renewedBeforeCommit) {
      throw new FenceLeaseLostError(
        `Sync lease (${lease.lockOwner} / fence=${lease.fenceToken}) expired before DB upsert`
      );
    }

    const upsertRes = await upsertNormalizedOpportunities(
      batch.items,
      deps.query
    );
    const expiredCount = await markExpiredDiscoveredOpportunities(
      now,
      deps.query
    );
    await reconcileCrossRevisionDuplicates(deps.query);

    const { committed } = await finishSyncRunFenced(
      {
        runId,
        sourceId: activeSource.id,
        lockOwner: lease.lockOwner,
        fenceToken: lease.fenceToken,
        status: "completed",
        fetchedCount: batch.items.length,
        insertedCount: upsertRes.insertedCount,
        updatedCount: upsertRes.updatedCount,
        expiredCount,
        duplicateCount: upsertRes.duplicateCount,
        cursorState: batch.nextCursorState,
        now,
      },
      deps.query
    );

    if (!committed) {
      return {
        sourceId: activeSource.id,
        runId,
        status: "failed",
        fetchedCount: batch.items.length,
        insertedCount: 0,
        updatedCount: 0,
        duplicateCount: 0,
        expiredCount: 0,
        fenceToken: lease.fenceToken,
        errorMessage: "Fence token rejected: lease expired before cursor commit",
      };
    }

    return {
      sourceId: activeSource.id,
      runId,
      status: "completed",
      fetchedCount: batch.items.length,
      insertedCount: upsertRes.insertedCount,
      updatedCount: upsertRes.updatedCount,
      duplicateCount: upsertRes.duplicateCount,
      expiredCount,
      fenceToken: lease.fenceToken,
      errorMessage: null,
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Unknown source synchronization error";
    await finishSyncRunFenced(
      {
        runId,
        sourceId: activeSource.id,
        lockOwner: lease.lockOwner,
        fenceToken: lease.fenceToken,
        status: "failed",
        fetchedCount: 0,
        insertedCount: 0,
        updatedCount: 0,
        expiredCount: 0,
        duplicateCount: 0,
        errorMessage,
        now,
      },
      deps.query
    );

    return {
      sourceId: activeSource.id,
      runId,
      status: "failed",
      fetchedCount: 0,
      insertedCount: 0,
      updatedCount: 0,
      duplicateCount: 0,
      expiredCount: 0,
      fenceToken: lease.fenceToken,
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
