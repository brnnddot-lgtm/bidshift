import { neon } from "@neondatabase/serverless";
import type { AnalysisProfileSnapshot } from "./company-dna-types";
import type { BriefAnalysisResult } from "./types";
import type { WorkspaceBriefEntry } from "./workspace-helpers";

export class DatabaseConfigError extends Error {
  constructor(message = "DATABASE_URL is not configured in the server environment.") {
    super(message);
    this.name = "DatabaseConfigError";
  }
}

export type QueryExecutor = (
  text: string,
  params?: unknown[]
) => Promise<Record<string, unknown>[]>;

export interface BriefRow {
  id: string;
  user_id: string | null;
  pasted_text: string;
  source_url: string | null;
  buyer: string | null;
  analysis_json: BriefAnalysisResult | string;
  company_id?: string | null;
  profile_version?: number | null;
  evaluation_version?: number | null;
  profile_snapshot?: AnalysisProfileSnapshot | string | null;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface SaveBriefInput {
  id?: string;
  userId: string;
  pastedText: string;
  sourceUrl: string | null;
  buyer: string | null;
  analysis: BriefAnalysisResult;
  companyId?: string | null;
  profileVersion?: number | null;
  evaluationVersion?: number | null;
  profileSnapshot?: AnalysisProfileSnapshot | null;
  discoveredOpportunityId?: string | null;
  contentHash?: string | null;
}

export interface SavedBriefDetailRecord {
  entry: WorkspaceBriefEntry;
  pastedText: string;
}

export function sanitizeDatabaseErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[redacted-database-url]");
}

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

function parseSnapshot(
  raw: AnalysisProfileSnapshot | string | null | undefined
): AnalysisProfileSnapshot | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as AnalysisProfileSnapshot;
    } catch {
      return null;
    }
  }
  return raw;
}

export function mapRowToWorkspaceEntry(row: BriefRow): WorkspaceBriefEntry {
  const analysis =
    typeof row.analysis_json === "string"
      ? (JSON.parse(row.analysis_json) as BriefAnalysisResult)
      : row.analysis_json;

  const profileSnapshot =
    parseSnapshot(row.profile_snapshot) ??
    analysis.evaluationMeta?.profileSnapshot ??
    null;

  const profileVersion =
    row.profile_version ??
    analysis.evaluationMeta?.profileVersion ??
    null;

  const evaluationVersion =
    row.evaluation_version ??
    analysis.evaluationMeta?.evaluationVersion ??
    1;

  return {
    id: String(row.id),
    isDemo: false,
    sourceUrl: row.source_url ?? null,
    buyer: row.buyer ?? null,
    addedAt: new Date(row.created_at).toISOString(),
    analysis,
    companyId: row.company_id ?? analysis.evaluationMeta?.profileSnapshot?.companyId ?? null,
    profileVersion:
      profileVersion !== null && profileVersion !== undefined
        ? Number(profileVersion)
        : null,
    evaluationVersion: Number(evaluationVersion),
    profileSnapshot,
  };
}

export function annotateOutdatedBriefEntries(
  entries: WorkspaceBriefEntry[],
  activeCompany: { id: string; profileVersion: number } | null
): WorkspaceBriefEntry[] {
  if (!activeCompany) return entries;
  return entries.map((entry) => {
    if (entry.isDemo) return entry;
    const evalCompanyId = entry.companyId ?? entry.profileSnapshot?.companyId ?? null;
    const evalVersion = entry.profileVersion ?? entry.profileSnapshot?.profileVersion ?? null;

    let isOutdated = false;
    let outdatedReason: string | null = null;

    if (evalCompanyId && evalCompanyId !== activeCompany.id) {
      isOutdated = true;
      outdatedReason = "Evaluated under a different company profile.";
    } else if (!evalCompanyId) {
      isOutdated = true;
      outdatedReason =
        "Evaluated before Company Profile was configured — re-evaluate explicitly to apply current company credentials.";
    } else if (
      evalVersion !== null &&
      evalVersion < activeCompany.profileVersion
    ) {
      isOutdated = true;
      outdatedReason = `Company profile updated since evaluation (evaluated at profile v${evalVersion}, active v${activeCompany.profileVersion}).`;
    }

    return {
      ...entry,
      isOutdated,
      outdatedReason,
    };
  });
}

/**
 * Loads saved briefs belonging exclusively to the given signed-in userId,
 * ordered newest first. Legacy rows with user_id = NULL remain untouched and hidden.
 */
export async function listSavedBriefs(
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<WorkspaceBriefEntry[]> {
  const ownerId = userId.trim();
  if (!ownerId) {
    throw new Error("A signed-in userId is required to load briefs.");
  }

  const rows = await query(
    `SELECT id, user_id, pasted_text, source_url, buyer, analysis_json,
            company_id, profile_version, evaluation_version, profile_snapshot,
            created_at, updated_at
     FROM briefs
     WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [ownerId]
  );
  return rows.map((row) => mapRowToWorkspaceEntry(row as unknown as BriefRow));
}

export async function getSavedBriefForUser(
  userId: string,
  briefId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<SavedBriefDetailRecord | null> {
  const ownerId = userId.trim();
  if (!ownerId) {
    throw new Error("A signed-in userId is required.");
  }

  const rows = await query(
    `SELECT id, user_id, pasted_text, source_url, buyer, analysis_json,
            company_id, profile_version, evaluation_version, profile_snapshot,
            created_at, updated_at
     FROM briefs
     WHERE id = $1 AND user_id = $2`,
    [briefId, ownerId]
  );

  if (!rows[0]) return null;
  const row = rows[0] as unknown as BriefRow;
  return {
    entry: mapRowToWorkspaceEntry(row),
    pastedText: String(row.pasted_text),
  };
}

export async function saveAnalyzedBrief(
  input: SaveBriefInput,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<WorkspaceBriefEntry> {
  const ownerId = input.userId.trim();
  if (!ownerId) {
    throw new Error("A signed-in userId is required to save a brief.");
  }

  const pastedText = input.pastedText.trim();
  if (!pastedText) {
    throw new Error("Cannot save a brief without pasted text.");
  }

  const id = input.id?.trim() || crypto.randomUUID();
  const meta = input.analysis.evaluationMeta;
  const companyId = input.companyId ?? meta?.profileSnapshot?.companyId ?? null;
  const profileVersion =
    input.profileVersion ?? meta?.profileVersion ?? meta?.profileSnapshot?.profileVersion ?? null;
  const evaluationVersion =
    input.evaluationVersion ?? meta?.evaluationVersion ?? 1;
  const profileSnapshot =
    input.profileSnapshot ?? meta?.profileSnapshot ?? null;

  const rows = await query(
    `INSERT INTO briefs (
       id, user_id, pasted_text, source_url, buyer, analysis_json,
       company_id, profile_version, evaluation_version, profile_snapshot,
       discovered_opportunity_id, content_hash
     )
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10::jsonb, $11, $12)
     RETURNING id, user_id, pasted_text, source_url, buyer, analysis_json,
               company_id, profile_version, evaluation_version, profile_snapshot,
               created_at, updated_at`,
    [
      id,
      ownerId,
      pastedText,
      input.sourceUrl ?? null,
      input.buyer ?? null,
      JSON.stringify(input.analysis),
      companyId,
      profileVersion,
      evaluationVersion,
      profileSnapshot ? JSON.stringify(profileSnapshot) : null,
      input.discoveredOpportunityId ?? null,
      input.contentHash ?? null,
    ]
  );

  if (!rows[0]) {
    throw new Error("Database insert did not return the saved brief row.");
  }

  return mapRowToWorkspaceEntry(rows[0] as unknown as BriefRow);
}

export async function updateSavedBriefAnalysis(
  input: {
    userId: string;
    briefId: string;
    analysis: BriefAnalysisResult;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<WorkspaceBriefEntry | null> {
  const ownerId = input.userId.trim();
  if (!ownerId) {
    throw new Error("A signed-in userId is required.");
  }

  const meta = input.analysis.evaluationMeta;
  const companyId = meta?.profileSnapshot?.companyId ?? null;
  const profileVersion = meta?.profileVersion ?? null;
  const evaluationVersion = meta?.evaluationVersion ?? 2;
  const profileSnapshot = meta?.profileSnapshot ?? null;

  const rows = await query(
    `UPDATE briefs
     SET analysis_json = $3::jsonb,
         company_id = $4,
         profile_version = $5,
         evaluation_version = $6,
         profile_snapshot = $7::jsonb,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING id, user_id, pasted_text, source_url, buyer, analysis_json,
               company_id, profile_version, evaluation_version, profile_snapshot,
               created_at, updated_at`,
    [
      input.briefId,
      ownerId,
      JSON.stringify(input.analysis),
      companyId,
      profileVersion,
      evaluationVersion,
      profileSnapshot ? JSON.stringify(profileSnapshot) : null,
    ]
  );

  if (!rows[0]) return null;
  return mapRowToWorkspaceEntry(rows[0] as unknown as BriefRow);
}
