export type Decision = "Bid" | "Ask" | "Skip";

export interface ExtractedField<T> {
  value: T | null;
  supportingText: string | null;
}

export type EligibilityRuleStatus = "verified" | "ineligible" | "unclear";

export type EligibilityRuleCategory =
  | "geography"
  | "certification"
  | "reference"
  | "capability"
  | "registration"
  | "insurance"
  | "other";

export interface EligibilityRuleItem {
  rule: string;
  category: EligibilityRuleCategory;
  isWaiver: boolean;
  status: EligibilityRuleStatus;
  reason: string;
  supportingText: string | null;
}

export interface OverseasEligibility {
  status: "eligible" | "ineligible" | "not_stated";
  supportingText: string | null;
}

export interface DeadlineCandidate {
  value: string;
  dateIso: string | null;
  time24h: string | null;
  timezone: string | null;
  page: number | null;
  supersededByAddendum: boolean;
  addendumNote: string | null;
  supportingText: string;
}

export interface QuestionDeadline {
  value: string;
  page: number | null;
  supportingText: string;
}

export type SubmissionMethod =
  | "email"
  | "portal"
  | "physical"
  | "email_and_physical"
  | "not_stated";

export type SubmissionEmailPurpose =
  | "all_proposals"
  | "technical_proposal"
  | "financial_proposal"
  | "co_recipient"
  | "other";

export interface SubmissionEmailEntry {
  email: string;
  purpose: SubmissionEmailPurpose;
  instruction: string;
  supportingText: string;
}

export type SubmissionEmailsStatus = "verified" | "none" | "needs_review";

export interface SubmissionEmailsField {
  status: SubmissionEmailsStatus;
  value: SubmissionEmailEntry[] | null;
  supportingText: string | null;
}

export interface BriefExtraction {
  projectName: ExtractedField<string>;
  submissionMethod: {
    value: SubmissionMethod;
    supportingText: string | null;
  };
  inquiriesEmails: string[];
  submissionEmails: SubmissionEmailsField;
  deadline: ExtractedField<string>;
  deadlineCandidates: DeadlineCandidate[];
  questionDeadlines: QuestionDeadline[];
  overseasEligibility: OverseasEligibility;
  eligibilityRules: {
    value: EligibilityRuleItem[] | null;
    supportingText: string | null;
  };
}

export type DeadlineStatus =
  | "open"
  | "expired"
  | "conflicting"
  | "ambiguous_timezone"
  | "not_stated";

export interface UnsupportedFieldFlag {
  field: string;
  page: number | null;
  excerpt: string;
  reason: string;
}

import type { AnalysisProfileSnapshot } from "./company-dna-types";

export interface BriefAnalysisResult extends BriefExtraction {
  decision: Decision;
  decisionReason: string;
  deadlineStatus: DeadlineStatus;
  unsupportedFields: UnsupportedFieldFlag[];
  evaluationMeta?: {
    evaluationVersion: number;
    profileVersion: number;
    profileSource: "database" | "fixture" | "unconfigured";
    profileSnapshot: AnalysisProfileSnapshot;
  };
}
