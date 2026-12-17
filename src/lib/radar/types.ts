import type {
  NormalizedServiceCategory,
  ProcurementScopeType,
  TaxonomyConfidence,
} from "../intelligence/taxonomy";

export type RadarSourceId = "world_bank" | "uk_contracts_finder";

export type RadarSourceStatus = "healthy" | "degraded" | "error" | "never_synced";

export type RadarSyncTriggerType = "manual" | "cron" | "event" | "seed";

export type EligibilityMatchStatus =
  | "likely_eligible"
  | "needs_verification"
  | "likely_ineligible";

export type WinProbabilityBand = "strong" | "moderate" | "stretch" | "unknown";

export type OpportunityFeedTab =
  | "for_you"
  | "all"
  | "saved"
  | "closing_soon"
  | "recently_published"
  | "analyzed";

export type OpportunitySortOption =
  | "best_match"
  | "closing_soonest"
  | "newest"
  | "highest_value";

export interface OpportunityDocumentLink {
  id: string;
  title: string;
  url: string;
  documentType: string | null;
  format: string | null;
  language: string | null;
}

export interface OpportunityRevisionEntry {
  opportunityId: string;
  externalId: string;
  externalReference: string | null;
  publishedAt: string | null;
  submissionDeadlineAt: string | null;
  deadlineDisplay: string | null;
  noticeUrl: string;
  updateNote: string | null;
  isLatest: boolean;
}

export interface NormalizedDiscoveredOpportunity {
  sourceId: RadarSourceId;
  externalId: string;
  externalReference: string | null;
  title: string;
  buyerOrganization: string | null;
  description: string;
  serviceCategory: string | null;
  normalizedServiceCategory?: NormalizedServiceCategory | null;
  procurementScopeType?: ProcurementScopeType | null;
  procurementMethod?: string | null;
  taxonomyConfidence?: TaxonomyConfidence | null;
  taxonomySignals?: string[];
  canonicalGroupKey?: string | null;
  supersededByOpportunityId?: string | null;
  revisionHistory?: OpportunityRevisionEntry[];
  cpvCodes: string[];
  country: string | null;
  deliveryLocation: string | null;
  language: string | null;
  publishedAt: string | null;
  submissionDeadlineAt: string | null;
  deadlineTimezone: string | null;
  deadlineDisplay: string | null;
  isExpired: boolean;
  contractValueMin: number | null;
  contractValueMax: number | null;
  contractCurrency: string | null;
  eligibilityRestrictions: string[];
  internationalEligible: boolean | null;
  noticeUrl: string;
  documents: OpportunityDocumentLink[];
  contactEmail: string | null;
  submissionRoute: string | null;
  sourceMetadata: Record<string, unknown>;
}

export interface DiscoveredOpportunityRecord extends NormalizedDiscoveredOpportunity {
  id: string;
  contentHash: string;
  lastSyncedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpportunityMatchBreakdown {
  relevanceScore: number;
  relevanceTier: "high" | "moderate" | "low";
  eligibilityStatus: EligibilityMatchStatus;
  eligibilitySummary: string;
  winProbabilityBand: WinProbabilityBand;
  winProbabilityRationale: string;
  matchedSignals: string[];
  gapSignals: string[];
  profileConfigured: boolean;
}

export interface UserOpportunityState {
  isSaved: boolean;
  savedAt: string | null;
  linkedBriefId: string | null;
  linkedDecision: "Bid" | "Ask" | "Skip" | null;
  bidWorkspaceStatus: "shortlisted" | "in_bid" | null;
}

export interface MatchedOpportunityItem {
  opportunity: DiscoveredOpportunityRecord;
  match: OpportunityMatchBreakdown;
  userState: UserOpportunityState;
}

export interface RadarSourceHealthRecord {
  id: RadarSourceId;
  name: string;
  adapterKind: string;
  baseUrl: string;
  authMode: string;
  licenseNote: string | null;
  enabled: boolean;
  syncIntervalMinutes: number;
  rateLimitMs: number;
  maxPagesPerRun: number;
  cursorState: Record<string, unknown>;
  lastSyncedAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: RadarSourceStatus;
  lastError: string | null;
  consecutiveFailures: number;
  totalSyncedCount: number;
  syncLockOwner?: string | null;
  syncLockExpiresAt?: string | null;
  syncFenceToken?: number;
}

export interface RadarSyncRunRecord {
  id: string;
  sourceId: RadarSourceId;
  triggeredByUserId: string | null;
  triggerType: RadarSyncTriggerType;
  status: "running" | "completed" | "partial" | "failed" | "skipped_locked";
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  expiredCount: number;
  duplicateCount: number;
  errorMessage: string | null;
  lockOwner?: string | null;
  fenceToken?: number | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface SourceFetchContext {
  cursorState: Record<string, unknown>;
  lastSuccessAt: string | null;
  maxPages: number;
  pageSize?: number;
  now: Date;
  onPageCheckpoint?: (pageIndex: number) => Promise<void>;
}

export interface SourceFetchPageResult {
  items: NormalizedDiscoveredOpportunity[];
  nextCursorState: Record<string, unknown>;
  pagesFetched: number;
}

export interface RadarAdapter {
  readonly id: RadarSourceId;
  readonly name: string;
  readonly adapterKind: string;
  fetchBatch(ctx: SourceFetchContext): Promise<SourceFetchPageResult>;
}

export interface SourceFeasibilityEntry {
  id: string;
  name: string;
  apiAvailable: "Yes (Public REST)" | "Yes (Registered Key Required)" | "No Public Notice API";
  authRequirement: string;
  rateLimitNote: string;
  paginationNote: string;
  documentsAccessibility: string;
  internationalEligibility: string;
  selectedForV1: boolean;
  rationale: string;
}

export interface OpportunityQueryFilters {
  tab: OpportunityFeedTab;
  search?: string;
  sourceId?: RadarSourceId | "all";
  eligibility?: EligibilityMatchStatus | "all";
  country?: string;
  service?: string;
  internationalOnly?: boolean;
  excludeExpired?: boolean;
  minScore?: number;
  sort?: OpportunitySortOption;
  page?: number;
  pageSize?: number;
}

export interface AiUsageSummary {
  callsLast30Days: number;
  cacheHitsLast30Days: number;
  estimatedCostLast30DaysUsd: number;
}
