import type { AnalysisProfileSnapshot } from "./company-dna-types";
import type { BriefAnalysisResult, Decision, UnsupportedFieldFlag } from "./types";

export interface WorkspaceBriefEntry {
  id: string;
  isDemo: boolean;
  sourceUrl: string | null;
  buyer: string | null;
  addedAt: string;
  analysis: BriefAnalysisResult;
  companyId?: string | null;
  profileVersion?: number | null;
  evaluationVersion?: number | null;
  profileSnapshot?: AnalysisProfileSnapshot | null;
  isOutdated?: boolean;
  outdatedReason?: string | null;
}

export type DecisionFilter = "All" | Decision;

/**
 * Extracts a buyer/issuer name ONLY when explicitly labeled in the brief.
 * Returns null rather than guessing when no explicit label is present.
 */
export function extractExplicitBuyer(briefText: string): string | null {
  const match = briefText.match(
    /^[ \t]*(?:Issued\s+By|Issuing\s+Office|Organization|Client|Buyer|Contracting\s+Authority)\s*:\s*(.+)$/im
  );
  if (!match) return null;
  const candidate = match[1].trim();
  return candidate.length > 0 ? candidate : null;
}

/**
 * Returns "Needs review" if the email route status is needs_review or if
 * the specific email's supporting excerpt was flagged in unsupportedFields.
 */
export function getEmailEvidenceStatus(
  analysis: BriefAnalysisResult,
  emailIndex: number
): "Verified" | "Needs review" {
  if (analysis.submissionEmails.status === "needs_review") {
    return "Needs review";
  }
  const flagged = analysis.unsupportedFields.some(
    (flag) => flag.field === `submissionEmails[${emailIndex}]`
  );
  return flagged ? "Needs review" : "Verified";
}

export interface VerificationTodoItem {
  label: string;
  detail: string;
  excerpt: string | null;
}

export function getVerificationItems(
  analysis: BriefAnalysisResult
): VerificationTodoItem[] {
  const items: VerificationTodoItem[] = [];

  if (analysis.overseasEligibility.status === "not_stated") {
    items.push({
      label: "Confirm overseas agency eligibility with buyer",
      detail: "Overseas / non-US participation is not explicitly stated in the brief.",
      excerpt: null,
    });
  }

  if (analysis.submissionEmails.status === "needs_review") {
    items.push({
      label: "Confirm proposal submission email address",
      detail:
        "Brief specifies email submission, but no verified destination email was confirmed.",
      excerpt: analysis.submissionEmails.supportingText,
    });
  }

  if (analysis.deadlineStatus === "conflicting") {
    items.push({
      label: "Confirm official proposal submission deadline",
      detail:
        analysis.deadline.value ??
        "Multiple conflicting proposal submission dates appear in the brief.",
      excerpt: analysis.deadline.supportingText,
    });
  } else if (analysis.deadlineStatus === "ambiguous_timezone") {
    items.push({
      label: "Confirm deadline timezone",
      detail: "Deadline timezone is missing and cannot be assumed safely.",
      excerpt: analysis.deadline.supportingText,
    });
  }

  for (const rule of analysis.eligibilityRules.value ?? []) {
    if (rule.status === "unclear") {
      items.push({
        label: rule.rule,
        detail: rule.reason,
        excerpt: rule.supportingText,
      });
    }
  }

  for (const flag of analysis.unsupportedFields) {
    items.push({
      label: `Verify flagged excerpt (${flag.field}${flag.page !== null ? `, p.${flag.page}` : ""})`,
      detail: flag.reason,
      excerpt: flag.excerpt || null,
    });
  }

  return items;
}

export function getDeadlineTimezoneDisplay(
  analysis: BriefAnalysisResult
): string | null {
  const active = analysis.deadlineCandidates.filter(
    (c) => !c.supersededByAddendum
  );
  const candidates = active.length > 0 ? active : analysis.deadlineCandidates;
  const zones = Array.from(
    new Set(
      candidates
        .map((c) => c.timezone)
        .filter((tz): tz is string => Boolean(tz))
    )
  );
  if (zones.length > 0) return zones.join(", ");
  if (analysis.deadline.value) return "Timezone not stated";
  return null;
}

export function filterBriefEntries(
  entries: readonly WorkspaceBriefEntry[],
  filter: DecisionFilter
): WorkspaceBriefEntry[] {
  if (filter === "All") return [...entries];
  return entries.filter((entry) => entry.analysis.decision === filter);
}

export function formatRoleLabel(purpose: string): string {
  switch (purpose) {
    case "all_proposals":
      return "All proposals";
    case "technical_proposal":
      return "Technical proposal";
    case "financial_proposal":
      return "Financial proposal";
    case "co_recipient":
      return "Co-recipient (required)";
    default:
      return "Other";
  }
}

export function findUnsupportedForField(
  unsupportedFields: readonly UnsupportedFieldFlag[],
  fieldName: string
): UnsupportedFieldFlag | undefined {
  return unsupportedFields.find((f) => f.field === fieldName);
}
