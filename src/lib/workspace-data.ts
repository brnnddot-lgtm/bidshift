import { neon } from "@neondatabase/serverless";
import {
  DatabaseConfigError,
  annotateOutdatedBriefEntries,
  listSavedBriefs,
  type QueryExecutor,
} from "./briefs-db";
import { findActiveCompanyForUser } from "./company-db";
import type { CompanyFoundationSummary, CompanyRecord, DerivedGapItem } from "./domain-types";
import type { WorkspaceBriefEntry } from "./workspace-helpers";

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

export interface OverviewMetrics {
  totalBriefs: number;
  bidCount: number;
  askCount: number;
  skipCount: number;
  flaggedExcerptsCount: number;
}

export function getOverviewMetrics(
  entries: readonly WorkspaceBriefEntry[]
): OverviewMetrics {
  let bidCount = 0;
  let askCount = 0;
  let skipCount = 0;
  let flaggedExcerptsCount = 0;

  for (const entry of entries) {
    if (entry.analysis.decision === "Bid") bidCount++;
    else if (entry.analysis.decision === "Ask") askCount++;
    else skipCount++;
    flaggedExcerptsCount += entry.analysis.unsupportedFields.length;
  }

  return {
    totalBriefs: entries.length,
    bidCount,
    askCount,
    skipCount,
    flaggedExcerptsCount,
  };
}

export function deriveGapItemsFromBriefs(
  entries: readonly WorkspaceBriefEntry[]
): DerivedGapItem[] {
  const gaps: DerivedGapItem[] = [];

  for (const entry of entries) {
    const rules = entry.analysis.eligibilityRules.value ?? [];
    for (const rule of rules) {
      if (rule.status === "unclear" || rule.status === "ineligible") {
        gaps.push({
          briefId: entry.id,
          projectName: entry.analysis.projectName.value ?? "Project name not stated",
          buyer: entry.buyer,
          decision: entry.analysis.decision,
          rule: rule.rule,
          category: rule.category,
          status: rule.status,
          reason: rule.reason,
          supportingText: rule.supportingText,
        });
      }
    }
  }

  return gaps;
}

/**
 * Queries relational Phase 1 counts scoped strictly to the signed-in userId.
 */
export async function getCompanyFoundationSummary(
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyFoundationSummary> {
  const ownerId = userId.trim();
  if (!ownerId) {
    throw new Error("A signed-in userId is required.");
  }

  const companyRows = await query(
    `SELECT id, owner_user_id, name, slug, hq_country, hq_region, languages, website_url, created_at, updated_at
     FROM companies
     WHERE owner_user_id = $1
        OR id IN (SELECT company_id FROM team_members WHERE clerk_user_id = $1)
     ORDER BY created_at ASC
     LIMIT 1`,
    [ownerId]
  );

  const rawCompany = companyRows[0];
  const primaryCompany: CompanyRecord | null = rawCompany
    ? {
        id: String(rawCompany.id),
        ownerUserId: String(rawCompany.owner_user_id),
        name: String(rawCompany.name),
        slug: rawCompany.slug ? String(rawCompany.slug) : null,
        hqCountry: rawCompany.hq_country ? String(rawCompany.hq_country) : null,
        hqRegion: rawCompany.hq_region ? String(rawCompany.hq_region) : null,
        languages: Array.isArray(rawCompany.languages)
          ? rawCompany.languages.map(String)
          : [],
        websiteUrl: rawCompany.website_url ? String(rawCompany.website_url) : null,
        createdAt: new Date(String(rawCompany.created_at)).toISOString(),
        updatedAt: new Date(String(rawCompany.updated_at)).toISOString(),
      }
    : null;

  const [countsRow] = await query(
    `SELECT
       (SELECT COUNT(*)::int FROM companies WHERE owner_user_id = $1 OR id IN (SELECT company_id FROM team_members WHERE clerk_user_id = $1)) AS company_count,
       (SELECT COUNT(*)::int FROM company_capabilities cc JOIN companies c ON c.id = cc.company_id WHERE c.owner_user_id = $1) AS capabilities_count,
       (SELECT COUNT(*)::int FROM company_experience ce JOIN companies c ON c.id = ce.company_id WHERE c.owner_user_id = $1) AS experience_count,
       (SELECT COUNT(*)::int FROM company_documents cd JOIN companies c ON c.id = cd.company_id WHERE c.owner_user_id = $1) AS documents_count,
       (SELECT COUNT(*)::int FROM team_members tm JOIN companies c ON c.id = tm.company_id WHERE c.owner_user_id = $1 OR tm.clerk_user_id = $1) AS team_members_count,
       (SELECT COUNT(*)::int FROM opportunities WHERE created_by_user_id = $1) AS opportunities_count,
       (SELECT COUNT(*)::int FROM bids WHERE owner_user_id = $1) AS bids_count`,
    [ownerId]
  );

  return {
    companyCount: Number(countsRow?.company_count ?? 0),
    capabilitiesCount: Number(countsRow?.capabilities_count ?? 0),
    experienceCount: Number(countsRow?.experience_count ?? 0),
    documentsCount: Number(countsRow?.documents_count ?? 0),
    teamMembersCount: Number(countsRow?.team_members_count ?? 0),
    opportunitiesCount: Number(countsRow?.opportunities_count ?? 0),
    bidsCount: Number(countsRow?.bids_count ?? 0),
    primaryCompany,
  };
}

export async function listAnnotatedBriefsForUser(
  userId: string
): Promise<WorkspaceBriefEntry[]> {
  const [entries, activeCompany] = await Promise.all([
    listSavedBriefs(userId),
    findActiveCompanyForUser(userId).catch(() => null),
  ]);
  return annotateOutdatedBriefEntries(
    entries,
    activeCompany
      ? { id: activeCompany.id, profileVersion: activeCompany.profileVersion }
      : null
  );
}
