import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { DatabaseConfigError, type QueryExecutor } from "../briefs-db";
import type { CompanyProfileContext } from "../company-context";
import type { CompanyWorkspaceBundle } from "../company-dna-types";
import {
  classifyOpportunityTaxonomy,
  type NormalizedServiceCategory,
  type ProcurementScopeType,
  type TaxonomyConfidence,
} from "../intelligence/taxonomy";
import { matchOpportunityToCompany } from "./matching";
import {
  computeCanonicalGroupKey,
  computeOpportunityContentHash,
  extractAmendmentNote,
} from "./normalize";
import type {
  AiUsageSummary,
  DiscoveredOpportunityRecord,
  MatchedOpportunityItem,
  NormalizedDiscoveredOpportunity,
  OpportunityDocumentLink,
  OpportunityQueryFilters,
  OpportunityRevisionEntry,
  RadarSourceHealthRecord,
  RadarSourceId,
  RadarSourceStatus,
  RadarSyncRunRecord,
  RadarSyncTriggerType,
} from "./types";

function getDefaultQueryExecutor(): QueryExecutor {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new DatabaseConfigError();
  }
  const sql = neon(connectionString);
  return async (text: string, params: unknown[] = []) => {
    const rows = await sql.query(text, params);
    return rows as Record<string, unknown>[];
  };
}

function parseJsonArray<T = string>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObject(val: unknown): Record<string, unknown> {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function mapSourceRow(row: Record<string, unknown>): RadarSourceHealthRecord {
  return {
    id: String(row.id) as RadarSourceId,
    name: String(row.name),
    adapterKind: String(row.adapter_kind),
    baseUrl: String(row.base_url),
    authMode: String(row.auth_mode),
    licenseNote: row.license_note ? String(row.license_note) : null,
    enabled: Boolean(row.enabled),
    syncIntervalMinutes: Number(row.sync_interval_minutes ?? 360),
    rateLimitMs: Number(row.rate_limit_ms ?? 350),
    maxPagesPerRun: Number(row.max_pages_per_run ?? 3),
    cursorState: parseJsonObject(row.cursor_state),
    lastSyncedAt: toIsoOrNull(row.last_synced_at),
    lastSuccessAt: toIsoOrNull(row.last_success_at),
    lastStatus: String(row.last_status ?? "never_synced") as RadarSourceStatus,
    lastError: row.last_error ? String(row.last_error) : null,
    consecutiveFailures: Number(row.consecutive_failures ?? 0),
    totalSyncedCount: Number(row.total_synced_count ?? 0),
    syncLockOwner: row.sync_lock_owner ? String(row.sync_lock_owner) : null,
    syncLockExpiresAt: toIsoOrNull(row.sync_lock_expires_at),
    syncFenceToken:
      row.sync_fence_token !== undefined && row.sync_fence_token !== null
        ? Number(row.sync_fence_token)
        : 0,
  };
}

export function mapDiscoveredOpportunityRow(
  row: Record<string, unknown>
): DiscoveredOpportunityRecord {
  const sourceId = String(row.source_id) as RadarSourceId;
  const title = String(row.title);
  const description = String(row.description);
  const serviceCategory = row.service_category ? String(row.service_category) : null;
  const cpvCodes = parseJsonArray<string>(row.cpv_codes);
  const sourceMetadata = parseJsonObject(row.source_metadata_json);

  const fallbackTaxonomy =
    row.normalized_service_category
      ? null
      : classifyOpportunityTaxonomy({
          sourceId,
          title,
          description,
          serviceCategory,
          cpvCodes,
          sourceMetadata,
        });

  return {
    id: String(row.id),
    sourceId,
    externalId: String(row.external_id),
    externalReference: row.external_reference
      ? String(row.external_reference)
      : null,
    title,
    buyerOrganization: row.buyer_organization
      ? String(row.buyer_organization)
      : null,
    description,
    serviceCategory,
    normalizedServiceCategory: row.normalized_service_category
      ? (String(row.normalized_service_category) as NormalizedServiceCategory)
      : fallbackTaxonomy?.normalizedServiceCategory ?? "Other industries",
    procurementScopeType: row.procurement_scope_type
      ? (String(row.procurement_scope_type) as ProcurementScopeType)
      : fallbackTaxonomy?.procurementScopeType ?? "standard_procurement",
    procurementMethod: row.procurement_method
      ? String(row.procurement_method)
      : fallbackTaxonomy?.procurementMethod ?? null,
    taxonomyConfidence: row.taxonomy_confidence
      ? (String(row.taxonomy_confidence) as TaxonomyConfidence)
      : fallbackTaxonomy?.confidence ?? "low",
    taxonomySignals: row.taxonomy_signals_json
      ? parseJsonArray<string>(row.taxonomy_signals_json)
      : fallbackTaxonomy?.signals ?? [],
    canonicalGroupKey: row.canonical_group_key
      ? String(row.canonical_group_key)
      : computeCanonicalGroupKey({
          sourceId,
          buyerOrganization: row.buyer_organization
            ? String(row.buyer_organization)
            : null,
          title,
        }),
    supersededByOpportunityId: row.superseded_by_opportunity_id
      ? String(row.superseded_by_opportunity_id)
      : null,
    revisionHistory: parseJsonArray<OpportunityRevisionEntry>(
      row.revision_history_json
    ),
    cpvCodes,
    country: row.country ? String(row.country) : null,
    deliveryLocation: row.delivery_location
      ? String(row.delivery_location)
      : null,
    language: row.language ? String(row.language) : null,
    publishedAt: toIsoOrNull(row.published_at),
    submissionDeadlineAt: toIsoOrNull(row.submission_deadline_at),
    deadlineTimezone: row.deadline_timezone
      ? String(row.deadline_timezone)
      : null,
    deadlineDisplay: row.deadline_display ? String(row.deadline_display) : null,
    isExpired: Boolean(row.is_expired),
    contractValueMin:
      row.contract_value_min !== null && row.contract_value_min !== undefined
        ? Number(row.contract_value_min)
        : null,
    contractValueMax:
      row.contract_value_max !== null && row.contract_value_max !== undefined
        ? Number(row.contract_value_max)
        : null,
    contractCurrency: row.contract_currency
      ? String(row.contract_currency)
      : null,
    eligibilityRestrictions: parseJsonArray<string>(row.eligibility_restrictions),
    internationalEligible:
      row.international_eligible === null ||
      row.international_eligible === undefined
        ? null
        : Boolean(row.international_eligible),
    noticeUrl: String(row.notice_url),
    documents: parseJsonArray<OpportunityDocumentLink>(row.documents_json),
    contactEmail: row.contact_email ? String(row.contact_email) : null,
    submissionRoute: row.submission_route ? String(row.submission_route) : null,
    sourceMetadata: parseJsonObject(row.source_metadata_json),
    contentHash: String(row.content_hash),
    lastSyncedAt: toIsoOrNull(row.last_synced_at) ?? new Date().toISOString(),
    createdAt: toIsoOrNull(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoOrNull(row.updated_at) ?? new Date().toISOString(),
  };
}

export async function listRadarSources(
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<RadarSourceHealthRecord[]> {
  const rows = await query(`SELECT * FROM radar_sources ORDER BY id ASC`);
  return rows.map(mapSourceRow);
}

export async function listRecentSyncRuns(
  limit = 10,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<RadarSyncRunRecord[]> {
  const rows = await query(
    `SELECT * FROM radar_sync_runs ORDER BY started_at DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 50)]
  );
  return rows.map((row) => ({
    id: String(row.id),
    sourceId: String(row.source_id) as RadarSourceId,
    triggeredByUserId: row.triggered_by_user_id
      ? String(row.triggered_by_user_id)
      : null,
    triggerType: String(row.trigger_type) as RadarSyncTriggerType,
    status: String(row.status) as RadarSyncRunRecord["status"],
    fetchedCount: Number(row.fetched_count ?? 0),
    insertedCount: Number(row.inserted_count ?? 0),
    updatedCount: Number(row.updated_count ?? 0),
    expiredCount: Number(row.expired_count ?? 0),
    duplicateCount: Number(row.duplicate_count ?? 0),
    errorMessage: row.error_message ? String(row.error_message) : null,
    startedAt: toIsoOrNull(row.started_at) ?? new Date().toISOString(),
    finishedAt: toIsoOrNull(row.finished_at),
  }));
}

export async function upsertNormalizedOpportunities(
  items: readonly NormalizedDiscoveredOpportunity[],
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{
  insertedCount: number;
  updatedCount: number;
  duplicateCount: number;
}> {
  if (items.length === 0) {
    return { insertedCount: 0, updatedCount: 0, duplicateCount: 0 };
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let duplicateCount = 0;

  // Deduplicate within the incoming batch first
  const uniqueMap = new Map<string, NormalizedDiscoveredOpportunity>();
  for (const item of items) {
    const key = `${item.sourceId}::${item.externalId}`;
    if (uniqueMap.has(key)) {
      duplicateCount++;
    }
    uniqueMap.set(key, item);
  }
  const uniqueItems = Array.from(uniqueMap.values());

  // Load existing hashes in bulk per sourceId
  const existingMap = new Map<
    string,
    { id: string; contentHash: string; isExpired: boolean }
  >();
  const bySource = new Map<RadarSourceId, string[]>();
  for (const item of uniqueItems) {
    const arr = bySource.get(item.sourceId) ?? [];
    arr.push(item.externalId);
    bySource.set(item.sourceId, arr);
  }

  for (const [sourceId, externalIds] of bySource.entries()) {
    const rows = await query(
      `SELECT id, external_id, content_hash, is_expired
       FROM discovered_opportunities
       WHERE source_id = $1 AND external_id = ANY($2::text[])`,
      [sourceId, externalIds]
    );
    for (const row of rows) {
      existingMap.set(`${sourceId}::${String(row.external_id)}`, {
        id: String(row.id),
        contentHash: String(row.content_hash),
        isExpired: Boolean(row.is_expired),
      });
    }
  }

  const unchangedIds: string[] = [];
  const toUpsert: Array<{
    item: NormalizedDiscoveredOpportunity;
    existingId: string | null;
    contentHash: string;
  }> = [];

  for (const item of uniqueItems) {
    const contentHash = computeOpportunityContentHash(item);
    const existing = existingMap.get(`${item.sourceId}::${item.externalId}`);
    if (
      existing &&
      existing.contentHash === contentHash &&
      existing.isExpired === item.isExpired
    ) {
      unchangedIds.push(existing.id);
      duplicateCount++;
    } else {
      toUpsert.push({
        item,
        existingId: existing?.id ?? null,
        contentHash,
      });
    }
  }

  if (unchangedIds.length > 0) {
    await query(
      `UPDATE discovered_opportunities
       SET last_synced_at = NOW()
       WHERE id = ANY($1::text[])`,
      [unchangedIds]
    );
  }

  // Upsert new / changed records in bounded parallel chunks of 10
  for (let i = 0; i < toUpsert.length; i += 10) {
    const chunk = toUpsert.slice(i, i + 10);
    await Promise.all(
      chunk.map(async ({ item, existingId, contentHash }) => {
        const rowId = existingId ?? `opp_${crypto.randomUUID()}`;
        const canonicalKey =
          item.canonicalGroupKey ??
          computeCanonicalGroupKey({
            sourceId: item.sourceId,
            buyerOrganization: item.buyerOrganization,
            title: item.title,
          });
        await query(
          `INSERT INTO discovered_opportunities (
             id, source_id, external_id, external_reference, title, buyer_organization,
             description, service_category, normalized_service_category, procurement_scope_type,
             procurement_method, taxonomy_confidence, taxonomy_signals_json, canonical_group_key,
             cpv_codes, country, delivery_location, language,
             published_at, submission_deadline_at, deadline_timezone, deadline_display,
             is_expired, contract_value_min, contract_value_max, contract_currency,
             eligibility_restrictions, international_eligible, notice_url, documents_json,
             contact_email, submission_route, source_metadata_json, content_hash, last_synced_at
           )
           VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12, $13::jsonb, $14,
             $15::jsonb, $16, $17, $18,
             $19, $20, $21, $22,
             $23, $24, $25, $26,
             $27::jsonb, $28, $29, $30::jsonb,
             $31, $32, $33::jsonb, $34, NOW()
           )
           ON CONFLICT (source_id, external_id) DO UPDATE SET
             external_reference = EXCLUDED.external_reference,
             title = EXCLUDED.title,
             buyer_organization = EXCLUDED.buyer_organization,
             description = EXCLUDED.description,
             service_category = EXCLUDED.service_category,
             normalized_service_category = EXCLUDED.normalized_service_category,
             procurement_scope_type = EXCLUDED.procurement_scope_type,
             procurement_method = EXCLUDED.procurement_method,
             taxonomy_confidence = EXCLUDED.taxonomy_confidence,
             taxonomy_signals_json = EXCLUDED.taxonomy_signals_json,
             canonical_group_key = EXCLUDED.canonical_group_key,
             cpv_codes = EXCLUDED.cpv_codes,
             country = EXCLUDED.country,
             delivery_location = EXCLUDED.delivery_location,
             language = EXCLUDED.language,
             published_at = EXCLUDED.published_at,
             submission_deadline_at = EXCLUDED.submission_deadline_at,
             deadline_timezone = EXCLUDED.deadline_timezone,
             deadline_display = EXCLUDED.deadline_display,
             is_expired = EXCLUDED.is_expired,
             contract_value_min = EXCLUDED.contract_value_min,
             contract_value_max = EXCLUDED.contract_value_max,
             contract_currency = EXCLUDED.contract_currency,
             eligibility_restrictions = EXCLUDED.eligibility_restrictions,
             international_eligible = EXCLUDED.international_eligible,
             notice_url = EXCLUDED.notice_url,
             documents_json = EXCLUDED.documents_json,
             contact_email = EXCLUDED.contact_email,
             submission_route = EXCLUDED.submission_route,
             source_metadata_json = EXCLUDED.source_metadata_json,
             content_hash = EXCLUDED.content_hash,
             last_synced_at = NOW(),
             updated_at = NOW()`,
          [
            rowId,
            item.sourceId,
            item.externalId,
            item.externalReference,
            item.title,
            item.buyerOrganization,
            item.description,
            item.serviceCategory,
            item.normalizedServiceCategory ?? null,
            item.procurementScopeType ?? "standard_procurement",
            item.procurementMethod ?? null,
            item.taxonomyConfidence ?? null,
            JSON.stringify(item.taxonomySignals ?? []),
            canonicalKey,
            JSON.stringify(item.cpvCodes),
            item.country,
            item.deliveryLocation,
            item.language,
            item.publishedAt,
            item.submissionDeadlineAt,
            item.deadlineTimezone,
            item.deadlineDisplay,
            item.isExpired,
            item.contractValueMin,
            item.contractValueMax,
            item.contractCurrency,
            JSON.stringify(item.eligibilityRestrictions),
            item.internationalEligible,
            item.noticeUrl,
            JSON.stringify(item.documents),
            item.contactEmail,
            item.submissionRoute,
            JSON.stringify(item.sourceMetadata),
            contentHash,
          ]
        );
        if (existingId) updatedCount++;
        else insertedCount++;
      })
    );
  }

  return { insertedCount, updatedCount, duplicateCount };
}

export async function reconcileCrossRevisionDuplicates(
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{
  groupsResolved: number;
  supersededMarked: number;
}> {
  const dupGroups = await query(
    `SELECT canonical_group_key
     FROM discovered_opportunities
     WHERE canonical_group_key IS NOT NULL
     GROUP BY canonical_group_key
     HAVING COUNT(*) > 1`,
    []
  );

  if (dupGroups.length === 0) {
    return { groupsResolved: 0, supersededMarked: 0 };
  }

  let groupsResolved = 0;
  let supersededMarked = 0;

  for (const grp of dupGroups) {
    const groupKey = String(grp.canonical_group_key);
    const members = await query(
      `SELECT id, external_id, external_reference, description, published_at,
              submission_deadline_at, deadline_display, is_expired, notice_url, updated_at
       FROM discovered_opportunities
       WHERE canonical_group_key = $1
       ORDER BY is_expired ASC,
                published_at DESC NULLS LAST,
                submission_deadline_at DESC NULLS LAST,
                updated_at DESC NULLS LAST`,
      [groupKey]
    );
    if (members.length < 2) continue;

    const winner = members[0]!;
    const winnerId = String(winner.id);

    const history: OpportunityRevisionEntry[] = members.map((m, idx) => ({
      opportunityId: String(m.id),
      externalId: String(m.external_id),
      externalReference: m.external_reference ? String(m.external_reference) : null,
      publishedAt: toIsoOrNull(m.published_at),
      submissionDeadlineAt: toIsoOrNull(m.submission_deadline_at),
      deadlineDisplay: m.deadline_display ? String(m.deadline_display) : null,
      noticeUrl: String(m.notice_url),
      updateNote: extractAmendmentNote(String(m.description ?? "")),
      isLatest: idx === 0,
    }));

    await query(
      `UPDATE discovered_opportunities
       SET superseded_by_opportunity_id = NULL,
           revision_history_json = $2::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [winnerId, JSON.stringify(history)]
    );

    const supersededIds = members.slice(1).map((m) => String(m.id));
    if (supersededIds.length > 0) {
      await query(
        `UPDATE discovered_opportunities
         SET superseded_by_opportunity_id = $1,
             revision_history_json = $2::jsonb,
             updated_at = NOW()
         WHERE id = ANY($3::text[])`,
        [winnerId, JSON.stringify(history), supersededIds]
      );
      supersededMarked += supersededIds.length;
    }

    groupsResolved++;
  }

  return { groupsResolved, supersededMarked };
}

export async function markExpiredDiscoveredOpportunities(
  now: Date = new Date(),
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<number> {
  const rows = await query(
    `UPDATE discovered_opportunities
     SET is_expired = TRUE,
         updated_at = NOW()
     WHERE is_expired = FALSE
       AND submission_deadline_at IS NOT NULL
       AND submission_deadline_at < $1
     RETURNING id`,
    [now.toISOString()]
  );
  return rows.length;
}

export class FenceLeaseLostError extends Error {
  constructor(message = "Sync lock expired or was superseded by another worker.") {
    super(message);
    this.name = "FenceLeaseLostError";
  }
}

export interface AcquiredSourceLease {
  acquired: true;
  source: RadarSourceHealthRecord;
  lockOwner: string;
  fenceToken: number;
  expiresAt: string;
}

export interface ContendedSourceLease {
  acquired: false;
  heldByOwner: string | null;
  expiresAt: string | null;
}

export async function recoverStaleSyncRunsForSource(
  sourceId: RadarSourceId,
  now: Date = new Date(),
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<number> {
  const rows = await query(
    `UPDATE radar_sync_runs r
     SET status = 'failed',
         error_message = 'Recovered stale running sync after lease expiration or worker interruption',
         finished_at = $2
     FROM radar_sources s
     WHERE r.source_id = $1
       AND s.id = r.source_id
       AND r.status = 'running'
       AND (
         s.sync_lock_expires_at IS NULL
         OR s.sync_lock_expires_at <= $2
         OR (r.lock_owner IS NOT NULL AND s.sync_lock_owner IS DISTINCT FROM r.lock_owner)
       )
     RETURNING r.id`,
    [sourceId, now.toISOString()]
  );
  return rows.length;
}

export async function acquireSourceSyncLease(
  params: {
    sourceId: RadarSourceId;
    lockOwner: string;
    leaseTtlMs?: number;
    now?: Date;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AcquiredSourceLease | ContendedSourceLease> {
  const now = params.now ?? new Date();
  const leaseTtlMs = Math.max(5000, params.leaseTtlMs ?? 90_000);
  const expiresAt = new Date(now.getTime() + leaseTtlMs).toISOString();

  await recoverStaleSyncRunsForSource(params.sourceId, now, query);

  const acquiredRows = await query(
    `UPDATE radar_sources
     SET sync_lock_owner = $2,
         sync_lock_expires_at = $3,
         sync_fence_token = sync_fence_token + 1,
         updated_at = $4
     WHERE id = $1
       AND (sync_lock_expires_at IS NULL OR sync_lock_expires_at <= $4)
     RETURNING *`,
    [params.sourceId, params.lockOwner, expiresAt, now.toISOString()]
  );

  if (acquiredRows[0]) {
    const source = mapSourceRow(acquiredRows[0]);
    return {
      acquired: true,
      source,
      lockOwner: params.lockOwner,
      fenceToken: source.syncFenceToken ?? 1,
      expiresAt,
    };
  }

  const currentRows = await query(
    `SELECT sync_lock_owner, sync_lock_expires_at FROM radar_sources WHERE id = $1 LIMIT 1`,
    [params.sourceId]
  );
  return {
    acquired: false,
    heldByOwner: currentRows[0]?.sync_lock_owner
      ? String(currentRows[0].sync_lock_owner)
      : null,
    expiresAt: toIsoOrNull(currentRows[0]?.sync_lock_expires_at),
  };
}

export async function renewSourceSyncLease(
  params: {
    sourceId: RadarSourceId;
    lockOwner: string;
    fenceToken: number;
    leaseTtlMs?: number;
    now?: Date;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<boolean> {
  const now = params.now ?? new Date();
  const leaseTtlMs = Math.max(5000, params.leaseTtlMs ?? 90_000);
  const nextExpiresAt = new Date(now.getTime() + leaseTtlMs).toISOString();

  const rows = await query(
    `UPDATE radar_sources
     SET sync_lock_expires_at = $4,
         updated_at = $5
     WHERE id = $1
       AND sync_lock_owner = $2
       AND sync_fence_token = $3
       AND sync_lock_expires_at > $5
     RETURNING id`,
    [
      params.sourceId,
      params.lockOwner,
      params.fenceToken,
      nextExpiresAt,
      now.toISOString(),
    ]
  );
  return rows.length > 0;
}

export async function startSyncRunRecord(
  sourceId: RadarSourceId,
  triggeredByUserId: string | null,
  triggerType: RadarSyncTriggerType,
  query: QueryExecutor = getDefaultQueryExecutor(),
  lockInfo?: { lockOwner: string; fenceToken: number }
): Promise<string> {
  const id = `sync_${crypto.randomUUID()}`;
  await query(
    `INSERT INTO radar_sync_runs (
       id, source_id, triggered_by_user_id, trigger_type, status, lock_owner, fence_token
     )
     VALUES ($1, $2, $3, $4, 'running', $5, $6)`,
    [
      id,
      sourceId,
      triggeredByUserId,
      triggerType,
      lockInfo?.lockOwner ?? null,
      lockInfo?.fenceToken ?? null,
    ]
  );
  return id;
}

export async function finishSyncRunFenced(
  params: {
    runId: string;
    sourceId: RadarSourceId;
    lockOwner: string;
    fenceToken: number;
    status: "completed" | "partial" | "failed";
    fetchedCount: number;
    insertedCount: number;
    updatedCount: number;
    expiredCount: number;
    duplicateCount: number;
    cursorState?: Record<string, unknown>;
    errorMessage?: string | null;
    now?: Date;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{ committed: boolean }> {
  const nowIso = (params.now ?? new Date()).toISOString();
  let committed = false;

  if (params.status === "failed") {
    // Only release lock & mark error if we still hold (lockOwner, fenceToken); preserve committed cursor_state!
    const updatedSource = await query(
      `UPDATE radar_sources
       SET last_synced_at = $4,
           last_status = CASE WHEN consecutive_failures >= 1 THEN 'error' ELSE 'degraded' END,
           last_error = $5,
           consecutive_failures = consecutive_failures + 1,
           sync_lock_owner = NULL,
           sync_lock_expires_at = NULL,
           updated_at = $4
       WHERE id = $1
         AND sync_lock_owner = $2
         AND sync_fence_token = $3
       RETURNING id`,
      [
        params.sourceId,
        params.lockOwner,
        params.fenceToken,
        nowIso,
        params.errorMessage ?? "Sync failed",
      ]
    );
    committed = updatedSource.length > 0;
  } else {
    // Fenced cursor + health commit: ONLY advances cursor_state & clears lock when (lockOwner, fenceToken) match!
    const updatedSource = await query(
      `UPDATE radar_sources
       SET last_synced_at = $4,
           last_success_at = $4,
           last_status = 'healthy',
           last_error = NULL,
           consecutive_failures = 0,
           cursor_state = COALESCE($5::jsonb, cursor_state),
           total_synced_count = (
             SELECT COUNT(*)::int FROM discovered_opportunities WHERE source_id = $1
           ),
           sync_lock_owner = NULL,
           sync_lock_expires_at = NULL,
           updated_at = $4
       WHERE id = $1
         AND sync_lock_owner = $2
         AND sync_fence_token = $3
       RETURNING id`,
      [
        params.sourceId,
        params.lockOwner,
        params.fenceToken,
        nowIso,
        params.cursorState ? JSON.stringify(params.cursorState) : null,
      ]
    );
    committed = updatedSource.length > 0;
  }

  const finalStatus =
    params.status !== "failed" && !committed ? "failed" : params.status;
  const finalErr =
    params.status !== "failed" && !committed
      ? "Fence token rejected: lease expired before cursor commit"
      : (params.errorMessage ?? null);

  await query(
    `UPDATE radar_sync_runs
     SET status = $2,
         fetched_count = $3,
         inserted_count = $4,
         updated_count = $5,
         expired_count = $6,
         duplicate_count = $7,
         error_message = $8,
         finished_at = NOW()
     WHERE id = $1`,
    [
      params.runId,
      finalStatus,
      params.fetchedCount,
      params.insertedCount,
      params.updatedCount,
      params.expiredCount,
      params.duplicateCount,
      finalErr,
    ]
  );

  return { committed };
}

export async function getDiscoveredOpportunityById(
  id: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<DiscoveredOpportunityRecord | null> {
  const rows = await query(
    `SELECT * FROM discovered_opportunities WHERE id = $1 LIMIT 1`,
    [id]
  );
  return rows[0] ? mapDiscoveredOpportunityRow(rows[0]) : null;
}

export async function queryMatchedOpportunitiesForUser(
  params: {
    userId: string;
    filters: OpportunityQueryFilters;
    profile: CompanyProfileContext;
    bundle?: CompanyWorkspaceBundle | null;
    now?: Date;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{
  items: MatchedOpportunityItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  facets: {
    countries: string[];
    services: string[];
    normalizedCategories?: string[];
  };
}> {
  const now = params.now ?? new Date();
  const { filters } = params;

  const whereClauses: string[] = [];
  const values: unknown[] = [params.userId];
  let idx = 2;

  if (filters.tab !== "saved") {
    whereClauses.push(`d.superseded_by_opportunity_id IS NULL`);
  }

  if (filters.sourceId && filters.sourceId !== "all") {
    whereClauses.push(`d.source_id = $${idx++}`);
    values.push(filters.sourceId);
  }

  if (filters.excludeExpired) {
    whereClauses.push(`d.is_expired = FALSE`);
  }

  if (filters.internationalOnly) {
    whereClauses.push(`d.international_eligible = TRUE`);
  }

  if (filters.country?.trim()) {
    whereClauses.push(`LOWER(COALESCE(d.country, '')) LIKE $${idx++}`);
    values.push(`%${filters.country.trim().toLowerCase()}%`);
  }

  if (filters.service?.trim()) {
    const svc = filters.service.trim().toLowerCase();
    whereClauses.push(
      `(LOWER(COALESCE(d.normalized_service_category, '')) = $${idx} OR LOWER(COALESCE(d.service_category, '')) LIKE $${idx + 1})`
    );
    values.push(svc, `%${svc}%`);
    idx += 2;
  }

  if (filters.search?.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    whereClauses.push(
      `(LOWER(d.title) LIKE $${idx} OR LOWER(COALESCE(d.buyer_organization, '')) LIKE $${idx} OR LOWER(d.description) LIKE $${idx})`
    );
    values.push(q);
    idx++;
  }

  if (filters.tab === "saved") {
    whereClauses.push(`s.opportunity_id IS NOT NULL`);
  } else if (filters.tab === "closing_soon") {
    const soonIso = new Date(now.getTime() + 14 * 86400_000).toISOString();
    whereClauses.push(
      `d.is_expired = FALSE AND d.submission_deadline_at IS NOT NULL AND d.submission_deadline_at >= $${idx} AND d.submission_deadline_at <= $${idx + 1}`
    );
    values.push(now.toISOString(), soonIso);
    idx += 2;
  } else if (filters.tab === "recently_published") {
    const recentIso = new Date(now.getTime() - 14 * 86400_000).toISOString();
    whereClauses.push(`d.published_at IS NOT NULL AND d.published_at >= $${idx}`);
    values.push(recentIso);
    idx++;
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const rows = await query(
    `SELECT d.*,
            s.saved_at AS user_saved_at,
            s.linked_brief_id AS user_linked_brief_id,
            s.bid_workspace_status AS user_bid_status,
            b.analysis_json->>'decision' AS user_linked_decision
     FROM discovered_opportunities d
     LEFT JOIN saved_opportunities s
       ON s.opportunity_id = d.id AND s.user_id = $1
     LEFT JOIN briefs b
       ON b.id = s.linked_brief_id AND b.user_id = $1
     ${whereSql}
     ORDER BY d.published_at DESC NULLS LAST, d.last_synced_at DESC
     LIMIT 120`,
    values
  );

  let matched: MatchedOpportunityItem[] = rows.map((row) => {
    const opp = mapDiscoveredOpportunityRow(row);
    const match = matchOpportunityToCompany(opp, params.profile, params.bundle);
    const decisionRaw = row.user_linked_decision
      ? String(row.user_linked_decision)
      : null;
    const bidStatusRaw = row.user_bid_status ? String(row.user_bid_status) : null;

    return {
      opportunity: opp,
      match,
      userState: {
        isSaved: Boolean(row.user_saved_at),
        savedAt: toIsoOrNull(row.user_saved_at),
        linkedBriefId: row.user_linked_brief_id
          ? String(row.user_linked_brief_id)
          : null,
        linkedDecision:
          decisionRaw === "Bid" || decisionRaw === "Ask" || decisionRaw === "Skip"
            ? decisionRaw
            : null,
        bidWorkspaceStatus:
          bidStatusRaw === "shortlisted" || bidStatusRaw === "in_bid"
            ? bidStatusRaw
            : null,
      },
    };
  });

  if (filters.eligibility && filters.eligibility !== "all") {
    matched = matched.filter(
      (item) => item.match.eligibilityStatus === filters.eligibility
    );
  }

  if (typeof filters.minScore === "number" && filters.minScore > 0) {
    matched = matched.filter(
      (item) => item.match.relevanceScore >= (filters.minScore ?? 0)
    );
  }

  // Filter out expired records by default for "for_you" unless requested
  if (filters.tab === "for_you" && filters.excludeExpired === undefined) {
    matched = matched.filter((item) => !item.opportunity.isExpired);
  }

  const sortMode =
    filters.sort ??
    (filters.tab === "for_you"
      ? "best_match"
      : filters.tab === "closing_soon"
        ? "closing_soonest"
        : "newest");

  matched.sort((a, b) => {
    if (sortMode === "best_match") {
      if (b.match.relevanceScore !== a.match.relevanceScore) {
        return b.match.relevanceScore - a.match.relevanceScore;
      }
      return (b.opportunity.publishedAt ?? "").localeCompare(
        a.opportunity.publishedAt ?? ""
      );
    }
    if (sortMode === "closing_soonest") {
      const aTime = a.opportunity.submissionDeadlineAt
        ? Date.parse(a.opportunity.submissionDeadlineAt)
        : Number.MAX_SAFE_INTEGER;
      const bTime = b.opportunity.submissionDeadlineAt
        ? Date.parse(b.opportunity.submissionDeadlineAt)
        : Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    }
    if (sortMode === "highest_value") {
      const aVal =
        a.opportunity.contractValueMax ?? a.opportunity.contractValueMin ?? -1;
      const bVal =
        b.opportunity.contractValueMax ?? b.opportunity.contractValueMin ?? -1;
      return bVal - aVal;
    }
    return (b.opportunity.publishedAt ?? b.opportunity.lastSyncedAt).localeCompare(
      a.opportunity.publishedAt ?? a.opportunity.lastSyncedAt
    );
  });

  const countriesSet = new Set<string>();
  const servicesSet = new Set<string>();
  const normalizedCategoriesSet = new Set<string>();
  for (const item of matched) {
    if (item.opportunity.country) countriesSet.add(item.opportunity.country);
    if (item.opportunity.serviceCategory) {
      servicesSet.add(item.opportunity.serviceCategory);
    }
    if (item.opportunity.normalizedServiceCategory) {
      normalizedCategoriesSet.add(item.opportunity.normalizedServiceCategory);
    }
  }

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(Math.max(filters.pageSize ?? 20, 5), 50);
  const totalCount = matched.length;
  const start = (page - 1) * pageSize;
  const paged = matched.slice(start, start + pageSize);

  return {
    items: paged,
    totalCount,
    page,
    pageSize,
    facets: {
      countries: Array.from(countriesSet).sort().slice(0, 30),
      services: Array.from(servicesSet).sort().slice(0, 30),
      normalizedCategories: Array.from(normalizedCategoriesSet).sort(),
    },
  };
}

export async function toggleSavedOpportunityForUser(
  params: {
    userId: string;
    companyId: string | null;
    opportunityId: string;
    save: boolean;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<void> {
  if (params.save) {
    await query(
      `INSERT INTO saved_opportunities (id, user_id, company_id, opportunity_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, opportunity_id) DO UPDATE SET
         company_id = COALESCE(EXCLUDED.company_id, saved_opportunities.company_id),
         updated_at = NOW()`,
      [`sav_${crypto.randomUUID()}`, params.userId, params.companyId, params.opportunityId]
    );
  } else {
    await query(
      `DELETE FROM saved_opportunities
       WHERE user_id = $1 AND opportunity_id = $2`,
      [params.userId, params.opportunityId]
    );
  }
}

export async function linkOpportunityToWorkspaceForUser(
  params: {
    userId: string;
    companyId: string | null;
    opportunityId: string;
    linkedBriefId?: string | null;
    bidWorkspaceStatus?: "shortlisted" | "in_bid" | null;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<void> {
  await query(
    `INSERT INTO saved_opportunities (
       id, user_id, company_id, opportunity_id, linked_brief_id, bid_workspace_status
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, opportunity_id) DO UPDATE SET
       company_id = COALESCE(EXCLUDED.company_id, saved_opportunities.company_id),
       linked_brief_id = COALESCE(EXCLUDED.linked_brief_id, saved_opportunities.linked_brief_id),
       bid_workspace_status = COALESCE(EXCLUDED.bid_workspace_status, saved_opportunities.bid_workspace_status),
       updated_at = NOW()`,
    [
      `sav_${crypto.randomUUID()}`,
      params.userId,
      params.companyId,
      params.opportunityId,
      params.linkedBriefId ?? null,
      params.bidWorkspaceStatus ?? null,
    ]
  );
}

export async function findCachedAnalysisForOpportunity(
  params: {
    userId: string;
    opportunityId: string;
    contentHash: string;
    profileVersion: number | null;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{ briefId: string } | null> {
  const rows = await query(
    `SELECT id, profile_version
     FROM briefs
     WHERE user_id = $1
       AND discovered_opportunity_id = $2
       AND content_hash = $3
     ORDER BY created_at DESC
     LIMIT 1`,
    [params.userId, params.opportunityId, params.contentHash]
  );
  const row = rows[0];
  if (!row) return null;
  const cachedProfileVersion =
    row.profile_version === null || row.profile_version === undefined
      ? null
      : Number(row.profile_version);
  if (cachedProfileVersion !== params.profileVersion) {
    return null;
  }
  return { briefId: String(row.id) };
}

export async function recordAiUsageEvent(
  params: {
    userId: string;
    opportunityId?: string | null;
    briefId?: string | null;
    contentHash: string;
    profileVersion: number | null;
    providerModel: string;
    cacheHit: boolean;
    estimatedCostUsd: number;
    status: string;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<void> {
  await query(
    `INSERT INTO ai_usage_logs (
       id, user_id, opportunity_id, brief_id, content_hash,
       profile_version, provider_model, cache_hit, estimated_cost_usd, status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      `ai_${crypto.randomUUID()}`,
      params.userId,
      params.opportunityId ?? null,
      params.briefId ?? null,
      params.contentHash,
      params.profileVersion,
      params.providerModel,
      params.cacheHit,
      params.estimatedCostUsd,
      params.status,
    ]
  );
}

export async function getAiUsageSummaryForUser(
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AiUsageSummary> {
  const rows = await query(
    `SELECT
       COUNT(*) FILTER (WHERE cache_hit = FALSE AND created_at >= NOW() - INTERVAL '30 days')::int AS calls_count,
       COUNT(*) FILTER (WHERE cache_hit = TRUE AND created_at >= NOW() - INTERVAL '30 days')::int AS cache_hits,
       COALESCE(SUM(estimated_cost_usd) FILTER (WHERE cache_hit = FALSE AND created_at >= NOW() - INTERVAL '30 days'), 0)::float8 AS total_cost
     FROM ai_usage_logs
     WHERE user_id = $1`,
    [userId]
  );
  const row = rows[0] ?? {};
  return {
    callsLast30Days: Number(row.calls_count ?? 0),
    cacheHitsLast30Days: Number(row.cache_hits ?? 0),
    estimatedCostLast30DaysUsd: Number(row.total_cost ?? 0),
  };
}
