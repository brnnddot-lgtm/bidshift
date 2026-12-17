import type { BriefAnalysisResult, Decision, EligibilityRuleStatus } from "./types";

export interface CompanyRecord {
  id: string;
  ownerUserId: string;
  name: string;
  slug: string | null;
  hqCountry: string | null;
  hqRegion: string | null;
  languages: string[];
  websiteUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyCapabilityRecord {
  id: string;
  companyId: string;
  name: string;
  category: "capability" | "certification" | "registration" | "insurance";
  evidenceNote: string | null;
  verified: boolean;
  createdAt: string;
}

export interface CompanyExperienceRecord {
  id: string;
  companyId: string;
  projectTitle: string;
  clientName: string | null;
  sector: string | null;
  deliveryYear: number | null;
  summary: string | null;
  referenceAvailable: boolean;
  createdAt: string;
}

export interface CompanyDocumentRecord {
  id: string;
  companyId: string;
  uploadedByUserId: string;
  title: string;
  docType: "capability_deck" | "certificate" | "registration" | "template" | "other";
  sourceUrl: string | null;
  extractedText: string | null;
  createdAt: string;
}

export interface TeamMemberRecord {
  id: string;
  companyId: string;
  clerkUserId: string;
  email: string | null;
  role: "owner" | "admin" | "member";
  createdAt: string;
}

export interface OpportunityRecord {
  id: string;
  companyId: string | null;
  createdByUserId: string;
  legacyBriefId: string | null;
  title: string;
  buyerName: string | null;
  sourceUrl: string | null;
  sourceType: "manual_text" | "pdf_upload" | "discovery";
  deadlineDisplay: string | null;
  deadlineAt: string | null;
  submissionMethod: string | null;
  status: "new" | "analyzed" | "in_bid" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface OpportunityRequirementRecord {
  id: string;
  opportunityId: string;
  ruleText: string;
  category: string;
  isWaiver: boolean;
  status: EligibilityRuleStatus;
  reason: string | null;
  supportingText: string | null;
  pageNumber: number | null;
  createdAt: string;
}

export interface OpportunityAnalysisRecord {
  id: string;
  opportunityId: string;
  companyId: string | null;
  createdByUserId: string;
  decision: Decision;
  decisionReason: string;
  deadlineStatus: string;
  analysisJson: BriefAnalysisResult;
  createdAt: string;
}

export interface BidRecord {
  id: string;
  opportunityId: string;
  companyId: string | null;
  ownerUserId: string;
  status: "draft" | "in_review" | "ready" | "submitted" | "withdrawn";
  notes: string | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyFoundationSummary {
  companyCount: number;
  capabilitiesCount: number;
  experienceCount: number;
  documentsCount: number;
  teamMembersCount: number;
  opportunitiesCount: number;
  bidsCount: number;
  primaryCompany: CompanyRecord | null;
}

export interface DerivedGapItem {
  briefId: string;
  projectName: string;
  buyer: string | null;
  decision: Decision;
  rule: string;
  category: string;
  status: "unclear" | "ineligible";
  reason: string;
  supportingText: string | null;
}
