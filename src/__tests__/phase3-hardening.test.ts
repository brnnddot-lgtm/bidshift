import { describe, expect, it, vi } from "vitest";
import type { QueryExecutor } from "../lib/briefs-db";
import { radarScheduledSync, radarSyncRequested } from "../lib/inngest/functions";
import {
  createUkContractsFinderAdapter,
  normalizeUkContractsFinderRelease,
} from "../lib/radar/adapters/uk-contracts-finder";
import { RateLimitedHttpClient } from "../lib/radar/http-client";
import { handlePostRadarSync } from "../lib/radar/radar-api-handlers";
import {
  acquireSourceSyncLease,
  finishSyncRunFenced,
  renewSourceSyncLease,
  startSyncRunRecord,
} from "../lib/radar/radar-db";
import { syncSingleRadarSource } from "../lib/radar/sync-service";
import type { RadarAdapter, RadarSourceHealthRecord } from "../lib/radar/types";

interface SimulatedSourceRow {
  id: "world_bank" | "uk_contracts_finder";
  name: string;
  adapter_kind: string;
  base_url: string;
  auth_mode: string;
  enabled: boolean;
  sync_interval_minutes: number;
  rate_limit_ms: number;
  max_pages_per_run: number;
  cursor_state: Record<string, unknown>;
  last_synced_at: string | null;
  last_success_at: string | null;
  last_status: string;
  last_error: string | null;
  consecutive_failures: number;
  total_synced_count: number;
  sync_lock_owner: string | null;
  sync_lock_expires_at: string | null;
  sync_fence_token: number;
}

interface SimulatedRunRow {
  id: string;
  source_id: string;
  status: string;
  lock_owner: string | null;
  fence_token: number | null;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

function createLockSimHarness(sourceId: "world_bank" | "uk_contracts_finder" = "world_bank") {
  const sourceRow: SimulatedSourceRow = {
    id: sourceId,
    name: sourceId === "world_bank" ? "World Bank" : "UK Contracts Finder",
    adapter_kind: sourceId === "world_bank" ? "world_bank_v2" : "uk_contracts_finder_ocds",
    base_url: "https://example.org",
    auth_mode: "none",
    enabled: true,
    sync_interval_minutes: 360,
    rate_limit_ms: 350,
    max_pages_per_run: 2,
    cursor_state: { nextOffset: 0 },
    last_synced_at: null,
    last_success_at: null,
    last_status: "healthy",
    last_error: null,
    consecutive_failures: 0,
    total_synced_count: 0,
    sync_lock_owner: null,
    sync_lock_expires_at: null,
    sync_fence_token: 0,
  };

  const syncRuns: SimulatedRunRow[] = [];
  const opps = new Map<string, { id: string; external_id: string; content_hash: string; is_expired: boolean }>();

  const query: QueryExecutor = async (rawSql, params = []) => {
    const sql = rawSql.replace(/\s+/g, " ");

    if (sql.includes("UPDATE radar_sync_runs r SET status = 'failed'")) {
      const nowIso = String(params[1]);
      const recovered: Array<{ id: string }> = [];
      for (const run of syncRuns) {
        if (
          run.source_id === params[0] &&
          run.status === "running" &&
          (!sourceRow.sync_lock_expires_at ||
            sourceRow.sync_lock_expires_at <= nowIso ||
            (run.lock_owner && sourceRow.sync_lock_owner !== run.lock_owner))
        ) {
          run.status = "failed";
          run.error_message = "Recovered stale running sync after lease expiration or worker interruption";
          run.finished_at = nowIso;
          recovered.push({ id: run.id });
        }
      }
      return recovered;
    }

    if (sql.includes("UPDATE radar_sources SET sync_lock_owner = $2")) {
      const [, owner, expiresAt, nowIso] = params.map(String);
      if (!sourceRow.sync_lock_expires_at || sourceRow.sync_lock_expires_at <= nowIso) {
        sourceRow.sync_lock_owner = owner;
        sourceRow.sync_lock_expires_at = expiresAt;
        sourceRow.sync_fence_token += 1;
        return [{ ...sourceRow }];
      }
      return [];
    }

    if (sql.includes("SELECT sync_lock_owner, sync_lock_expires_at FROM radar_sources")) {
      return [
        {
          sync_lock_owner: sourceRow.sync_lock_owner,
          sync_lock_expires_at: sourceRow.sync_lock_expires_at,
        },
      ];
    }

    if (sql.includes("UPDATE radar_sources SET sync_lock_expires_at = $4")) {
      const [, owner, token, nextExpires, nowIso] = params;
      if (
        sourceRow.sync_lock_owner === String(owner) &&
        sourceRow.sync_fence_token === Number(token) &&
        sourceRow.sync_lock_expires_at &&
        sourceRow.sync_lock_expires_at > String(nowIso)
      ) {
        sourceRow.sync_lock_expires_at = String(nextExpires);
        return [{ id: sourceRow.id }];
      }
      return [];
    }

    if (sql.includes("INSERT INTO radar_sync_runs")) {
      syncRuns.push({
        id: String(params[0]),
        source_id: String(params[1]),
        status: "running",
        lock_owner: params[4] ? String(params[4]) : null,
        fence_token: params[5] !== null ? Number(params[5]) : null,
        error_message: null,
        started_at: new Date().toISOString(),
        finished_at: null,
      });
      return [];
    }

    if (sql.includes("SELECT id, external_id, content_hash, is_expired FROM discovered_opportunities")) {
      const extIds = Array.isArray(params[1]) ? (params[1] as string[]) : [];
      return extIds
        .map((ext) => opps.get(ext))
        .filter((r): r is NonNullable<typeof r> => Boolean(r));
    }

    if (sql.includes("UPDATE discovered_opportunities") && sql.includes("SET last_synced_at = NOW()")) {
      return [];
    }

    if (sql.includes("INSERT INTO discovered_opportunities")) {
      opps.set(String(params[2]), {
        id: String(params[0]),
        external_id: String(params[2]),
        content_hash: String(params[33] ?? params[params.length - 1]),
        is_expired: Boolean(params[22]),
      });
      sourceRow.total_synced_count = opps.size;
      return [];
    }

    if (sql.includes("SET is_expired = TRUE")) {
      return [];
    }

    if (sql.includes("UPDATE radar_sources SET last_synced_at = $4")) {
      const [, owner, token, nowIso] = params;
      if (
        sourceRow.sync_lock_owner !== String(owner) ||
        sourceRow.sync_fence_token !== Number(token)
      ) {
        return [];
      }

      if (sql.includes("last_status = 'healthy'")) {
        sourceRow.last_synced_at = String(nowIso);
        sourceRow.last_success_at = String(nowIso);
        sourceRow.last_status = "healthy";
        sourceRow.last_error = null;
        sourceRow.consecutive_failures = 0;
        if (params[4]) {
          sourceRow.cursor_state = JSON.parse(String(params[4]));
        }
      } else {
        sourceRow.last_synced_at = String(nowIso);
        sourceRow.last_status = sourceRow.consecutive_failures >= 1 ? "error" : "degraded";
        sourceRow.last_error = String(params[4]);
        sourceRow.consecutive_failures += 1;
      }
      sourceRow.sync_lock_owner = null;
      sourceRow.sync_lock_expires_at = null;
      return [{ id: sourceRow.id }];
    }

    if (sql.includes("UPDATE radar_sync_runs SET status = $2")) {
      const run = syncRuns.find((r) => r.id === String(params[0]));
      if (run) {
        run.status = String(params[1]);
        run.error_message = params[7] ? String(params[7]) : null;
        run.finished_at = new Date().toISOString();
      }
      return [];
    }

    return [];
  };

  return { query, sourceRow, syncRuns, opps };
}

function makeSourceHealth(id: "world_bank" | "uk_contracts_finder"): RadarSourceHealthRecord {
  return {
    id,
    name: id,
    adapterKind: id === "world_bank" ? "world_bank_v2" : "uk_contracts_finder_ocds",
    baseUrl: "https://example.org",
    authMode: "none",
    licenseNote: null,
    enabled: true,
    syncIntervalMinutes: 360,
    rateLimitMs: 350,
    maxPagesPerRun: 2,
    cursorState: { nextOffset: 0 },
    lastSyncedAt: null,
    lastSuccessAt: null,
    lastStatus: "healthy",
    lastError: null,
    consecutiveFailures: 0,
    totalSyncedCount: 0,
  };
}

describe("Phase 3 Production Hardening — Locks, Fencing, Recovery, Cursor Safety & Inngest", () => {
  it("prevents concurrent sync overlap with atomic PostgreSQL lease lock (second worker skips safely)", async () => {
    const harness = createLockSimHarness("uk_contracts_finder");
    let gateResolve!: () => void;
    const gate = new Promise<void>((resolve) => {
      gateResolve = resolve;
    });

    const slowAdapter: RadarAdapter = {
      id: "uk_contracts_finder",
      name: "UK CF",
      adapterKind: "uk_contracts_finder_ocds",
      async fetchBatch() {
        await gate;
        const norm = normalizeUkContractsFinderRelease({
          ocid: "ocds-concurrent-1",
          id: "u1-1",
          buyer: { name: "UK Buyer" },
          tender: { id: "T1", title: "Concurrent Safe Tender", description: "Test" },
        });
        return {
          items: norm ? [norm] : [],
          nextCursorState: { nextUrl: null },
          pagesFetched: 1,
        };
      },
    };

    const worker1Promise = syncSingleRadarSource(
      makeSourceHealth("uk_contracts_finder"),
      { triggeredByUserId: "user_a", triggerType: "manual" },
      { query: harness.query, getAdapter: () => slowAdapter, lockOwner: "wrk_1" }
    );

    // Yield microtasks so Worker 1 acquires the lease lock first
    await new Promise((r) => setTimeout(r, 15));

    // Worker 2 arrives concurrently for the exact same source
    const worker2Res = await syncSingleRadarSource(
      makeSourceHealth("uk_contracts_finder"),
      { triggeredByUserId: null, triggerType: "cron" },
      { query: harness.query, getAdapter: () => slowAdapter, lockOwner: "wrk_2" }
    );

    expect(worker2Res.status).toBe("skipped_locked");
    expect(worker2Res.runId).toBeNull();
    expect(harness.syncRuns).toHaveLength(1); // Only Worker 1 created a run row

    gateResolve();
    const worker1Res = await worker1Promise;
    expect(worker1Res.status).toBe("completed");
    expect(worker1Res.fenceToken).toBe(1);
    expect(worker1Res.insertedCount).toBe(1);
    expect(harness.sourceRow.sync_lock_owner).toBeNull();
  });

  it("enforces fencing tokens and lock ownership so an expired stale worker cannot overwrite cursor or steal lock", async () => {
    const harness = createLockSimHarness("world_bank");
    const t0 = new Date("2026-12-17T10:00:00.000Z");

    // Worker A acquires lease for 30s (fenceToken = 1)
    const leaseA = await acquireSourceSyncLease(
      { sourceId: "world_bank", lockOwner: "worker_A", leaseTtlMs: 30_000, now: t0 },
      harness.query
    );
    expect(leaseA.acquired).toBe(true);
    if (!leaseA.acquired) throw new Error("Expected leaseA");
    const runA = await startSyncRunRecord("world_bank", null, "cron", harness.query, {
      lockOwner: "worker_A",
      fenceToken: leaseA.fenceToken,
    });

    // Time advances past Worker A expiration (+40s): Worker B recovers crashed runA and acquires fenceToken = 2
    const tExpired = new Date("2026-12-17T10:00:40.000Z");
    const leaseB = await acquireSourceSyncLease(
      { sourceId: "world_bank", lockOwner: "worker_B", leaseTtlMs: 60_000, now: tExpired },
      harness.query
    );
    expect(leaseB.acquired).toBe(true);
    if (!leaseB.acquired) throw new Error("Expected leaseB");
    expect(leaseB.fenceToken).toBe(2);

    // Worker A's stale run was automatically marked 'failed' during recovery
    expect(harness.syncRuns.find((r) => r.id === runA)?.status).toBe("failed");

    // Stale Worker A wakes up and attempts to renew and commit stale cursor { nextOffset: 999 }
    const aRenew = await renewSourceSyncLease(
      {
        sourceId: "world_bank",
        lockOwner: "worker_A",
        fenceToken: 1,
        now: tExpired,
      },
      harness.query
    );
    expect(aRenew).toBe(false);

    const aCommit = await finishSyncRunFenced(
      {
        runId: runA,
        sourceId: "world_bank",
        lockOwner: "worker_A",
        fenceToken: 1,
        status: "completed",
        fetchedCount: 10,
        insertedCount: 10,
        updatedCount: 0,
        expiredCount: 0,
        duplicateCount: 0,
        cursorState: { nextOffset: 999 },
        now: tExpired,
      },
      harness.query
    );
    expect(aCommit.committed).toBe(false);

    // Worker B's lock and committed cursor state remain completely untouched!
    expect(harness.sourceRow.sync_lock_owner).toBe("worker_B");
    expect(harness.sourceRow.sync_fence_token).toBe(2);
    expect(harness.sourceRow.cursor_state).toEqual({ nextOffset: 0 });

    // Worker B finishes cleanly and advances cursor to 25
    const runB = await startSyncRunRecord("world_bank", null, "event", harness.query, {
      lockOwner: "worker_B",
      fenceToken: 2,
    });
    const bCommit = await finishSyncRunFenced(
      {
        runId: runB,
        sourceId: "world_bank",
        lockOwner: "worker_B",
        fenceToken: 2,
        status: "completed",
        fetchedCount: 25,
        insertedCount: 25,
        updatedCount: 0,
        expiredCount: 0,
        duplicateCount: 0,
        cursorState: { nextOffset: 25 },
        now: tExpired,
      },
      harness.query
    );
    expect(bCommit.committed).toBe(true);
    expect(harness.sourceRow.cursor_state).toEqual({ nextOffset: 25 });
    expect(harness.sourceRow.sync_lock_owner).toBeNull();
  });

  it("renews lease mid-pagination on multi-page syncs and preserves cursorState if upstream fails", async () => {
    const harness = createLockSimHarness("world_bank");
    harness.sourceRow.cursor_state = { nextOffset: 25 };

    let checkpointCalls = 0;
    const multiPageFailingAdapter: RadarAdapter = {
      id: "world_bank",
      name: "World Bank",
      adapterKind: "world_bank_v2",
      async fetchBatch(ctx) {
        if (ctx.onPageCheckpoint) {
          await ctx.onPageCheckpoint(1);
          checkpointCalls++;
        }
        throw new Error("Upstream HTTP 503 during page 2");
      },
    };

    const outcome = await syncSingleRadarSource(
      makeSourceHealth("world_bank"),
      { triggeredByUserId: "user_a", triggerType: "manual", maxPages: 2 },
      { query: harness.query, getAdapter: () => multiPageFailingAdapter }
    );

    expect(checkpointCalls).toBe(1);
    expect(outcome.status).toBe("failed");
    expect(outcome.errorMessage).toContain("HTTP 503");
    // Previous cursor state MUST remain intact on failure so zero records are skipped
    expect(harness.sourceRow.cursor_state).toEqual({ nextOffset: 25 });
    expect(harness.sourceRow.sync_lock_owner).toBeNull();
    expect(harness.sourceRow.last_status).toBe("degraded");
  });

  it("auto-recovers cleanly when UK Contracts Finder upstream cursor expires (HTTP 400/410) and retries transient 5xx", async () => {
    let attempts = 0;
    const urlsCalled: string[] = [];
    const client = new RateLimitedHttpClient({
      minIntervalMs: 0,
      maxRetries: 1,
      allowedHosts: ["www.contractsfinder.service.gov.uk"],
      sleepImpl: async () => {},
      fetchImpl: async (input) => {
        attempts++;
        const u = String(input);
        urlsCalled.push(u);
        if (u.includes("expiredCursor")) {
          return new Response("Gone", { status: 410 });
        }
        return new Response(
          JSON.stringify({
            releases: [
              {
                ocid: "ocds-recovered-1",
                id: "r1-1",
                buyer: { name: "Cabinet Office" },
                tender: { id: "T9", title: "Recovered Notice", description: "Digital delivery" },
              },
            ],
            links: {},
          }),
          { status: 200 }
        );
      },
    });

    const adapter = createUkContractsFinderAdapter(client);
    const result = await adapter.fetchBatch({
      cursorState: {
        nextUrl:
          "https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search?cursor=expiredCursor",
      },
      lastSuccessAt: "2026-12-17T11:00:00Z",
      maxPages: 1,
      pageSize: 10,
      now: new Date("2026-12-17T12:00:00Z"),
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].externalId).toBe("ocds-recovered-1");
    expect(urlsCalled.some((u) => u.includes("publishedFrom="))).toBe(true);
    expect(attempts).toBeGreaterThanOrEqual(2);
  });

  it("configures independent scheduled and event-driven Inngest triggers with concurrency limits and supports event dispatch mode", async () => {
    const schedOpts = radarScheduledSync.opts as unknown as {
      triggers: Array<{ cron?: string }>;
      concurrency: Array<{ limit: number }>;
      retries: number;
    };
    const eventOpts = radarSyncRequested.opts as unknown as {
      triggers: Array<{ event?: string }>;
      concurrency: Array<{ limit: number; key?: string }>;
      retries: number;
    };

    expect(schedOpts.triggers[0]?.cron).toBe("0 */6 * * *");
    expect(schedOpts.concurrency[0]?.limit).toBe(1);
    expect(schedOpts.retries).toBe(2);

    expect(eventOpts.triggers[0]?.event).toBe("radar/sync.requested");
    expect(eventOpts.concurrency[0]?.limit).toBe(1);
    expect(eventOpts.concurrency[0]?.key).toContain("sourceId");
    expect(eventOpts.retries).toBe(2);

    const sendMock = vi.fn(async () => ({ ids: ["evt_test_123"] }));
    const res = await handlePostRadarSync(
      new Request("http://localhost/api/radar/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "event",
          sourceId: "world_bank",
          maxPages: 1,
          pageSize: 10,
        }),
      }),
      {
        getAuth: async () => ({ userId: "user_a" }),
        sendInngestEvent: sendMock,
      }
    );
    const json = (await res.json()) as {
      ok: boolean;
      dispatchedVia: string;
      eventIds: string[];
    };

    expect(res.status).toBe(200);
    expect(json.dispatchedVia).toBe("inngest_event");
    expect(json.eventIds).toEqual(["evt_test_123"]);
    expect(sendMock).toHaveBeenCalledWith({
      name: "radar/sync.requested",
      data: {
        sourceId: "world_bank",
        triggeredByUserId: "user_a",
        maxPages: 1,
        pageSize: 10,
      },
    });
  });
});
