import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { DatabaseConfigError, type QueryExecutor } from "../briefs-db";
import type { DeadlineIntelligenceReport } from "./deadline-intelligence";
import type {
  DecisionDimension,
  DimensionAssessment,
  RawExtractedRequirementCandidate,
  StructuredRequirementV1,
  StructuredRequirementsBundleV1,
} from "./requirement-schema";
import type { ExtractionCoverageReport } from "./section-processor";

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

export const ANALYSIS_WORKFLOW_STAGES = [
  "queued",
  "retrieving_documents",
  "extracting_text",
  "extracting_requirements",
  "verifying_evidence",
  "matching_company_profile",
  "evaluating_eligibility",
  "completed",
  "failed",
] as const;

export type AnalysisWorkflowStage = (typeof ANALYSIS_WORKFLOW_STAGES)[number];

export const STAGE_LABELS: Record<AnalysisWorkflowStage, string> = {
  queued: "Queued",
  retrieving_documents: "Retrieving documents",
  extracting_text: "Extracting text",
  extracting_requirements: "Extracting requirements",
  verifying_evidence: "Verifying evidence",
  matching_company_profile: "Matching company profile",
  evaluating_eligibility: "Evaluating eligibility",
  completed: "Completed",
  failed: "Failed",
};

export const STAGE_PROGRESS: Record<AnalysisWorkflowStage, number> = {
  queued: 5,
  retrieving_documents: 20,
  extracting_text: 35,
  extracting_requirements: 55,
  verifying_evidence: 70,
  matching_company_profile: 85,
  evaluating_eligibility: 95,
  completed: 100,
  failed: 100,
};

export interface AnalysisJobRecord {
  id: string;
  userId: string;
  companyId: string | null;
  discoveredOpportunityId: string;
  briefId: string | null;
  idempotencyKey: string;
  inngestEventId: string | null;
  profileVersion: number;
  documentBundleHash: string | null;
  stage: AnalysisWorkflowStage;
  stageLabel: string;
  progressPercent: number;
  attemptCount: number;
  cancelRequested: boolean;
  cacheHit: boolean;
  totalDocuments: number;
  processedDocuments: number;
  documentIds: string[];
  rawCandidates?: RawExtractedRequirementCandidate[] | null;
  extractedRequirements: StructuredRequirementsBundleV1 | null;
  evaluationVersion?: number;
  extractionMode?: "single_pass" | "selective_multi_pass";
  coverageReport?: ExtractionCoverageReport | null;
  deadlineReport?: DeadlineIntelligenceReport | null;
  dimensionAssessments?: Record<DecisionDimension, DimensionAssessment> | null;
  analysisSummary: {
    overallEligibility: string;
    decisionRecommendation: string;
    summary: string;
    taxonomyCategory?: string;
    procurementMethod?: string | null;
    securityFlags?: string[];
  } | null;
  estimatedCostUsd: number;
  providerModel: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function parseJsonOrNull<T>(val: unknown): T | null {
  if (!val) return null;
  if (typeof val === "object") return val as T;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return null;
    }
  }
  return null;
}

function parseStringArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function mapAnalysisJobRow(row: Record<string, unknown>): AnalysisJobRecord {
  const rawStage = String(row.stage ?? "queued") as AnalysisWorkflowStage;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    companyId: row.company_id ? String(row.company_id) : null,
    discoveredOpportunityId: String(row.discovered_opportunity_id),
    briefId: row.brief_id ? String(row.brief_id) : null,
    idempotencyKey: String(row.idempotency_key),
    inngestEventId: row.inngest_event_id ? String(row.inngest_event_id) : null,
    profileVersion: Number(row.profile_version ?? 0),
    documentBundleHash: row.document_bundle_hash
      ? String(row.document_bundle_hash)
      : null,
    stage: rawStage,
    stageLabel: row.stage_label ? String(row.stage_label) : STAGE_LABELS[rawStage],
    progressPercent: Number(row.progress_percent ?? 0),
    attemptCount: Number(row.attempt_count ?? 0),
    cancelRequested: Boolean(row.cancel_requested),
    cacheHit: Boolean(row.cache_hit),
    totalDocuments: Number(row.total_documents ?? 0),
    processedDocuments: Number(row.processed_documents ?? 0),
    documentIds: parseStringArray(row.document_ids_json),
    rawCandidates: parseJsonOrNull<RawExtractedRequirementCandidate[]>(
      row.raw_candidates_json
    ),
    extractedRequirements: parseJsonOrNull<StructuredRequirementsBundleV1>(
      row.extracted_requirements_json
    ),
    evaluationVersion: row.evaluation_version !== undefined && row.evaluation_version !== null
      ? Number(row.evaluation_version)
      : undefined,
    extractionMode: row.extraction_mode === "selective_multi_pass" ? "selective_multi_pass" : "single_pass",
    coverageReport: parseJsonOrNull<ExtractionCoverageReport>(row.coverage_report_json),
    deadlineReport: parseJsonOrNull<DeadlineIntelligenceReport>(row.deadline_report_json),
    dimensionAssessments: parseJsonOrNull<Record<DecisionDimension, DimensionAssessment>>(
      row.dimension_assessments_json
    ),
    analysisSummary: parseJsonOrNull<AnalysisJobRecord["analysisSummary"]>(
      row.analysis_summary_json
    ),
    estimatedCostUsd: Number(row.estimated_cost_usd ?? 0),
    providerModel: row.provider_model ? String(row.provider_model) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    startedAt: toIsoOrNull(row.started_at),
    completedAt: toIsoOrNull(row.completed_at),
    cancelledAt: toIsoOrNull(row.cancelled_at),
    createdAt: toIsoOrNull(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoOrNull(row.updated_at) ?? new Date().toISOString(),
  };
}

export function buildAnalysisIdempotencyKey(params: {
  userId: string;
  companyId: string | null;
  opportunityId: string;
  profileVersion: number;
  contentHash: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      `${params.userId}:${params.companyId ?? "none"}:${params.opportunityId}:${params.profileVersion}:${params.contentHash}`
    )
    .digest("hex")
    .slice(0, 32);
}

export async function findReusableOrActiveJob(
  params: {
    userId: string;
    idempotencyKey: string;
    includeCompleted?: boolean;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AnalysisJobRecord | null> {
  const rows = await query(
    `SELECT * FROM analysis_jobs
     WHERE user_id = $1
       AND idempotency_key = $2
       AND cancel_requested = FALSE
       AND stage != 'failed'
       ${params.includeCompleted === false ? "AND stage != 'completed'" : ""}
     ORDER BY created_at DESC
     LIMIT 1`,
    [params.userId, params.idempotencyKey]
  );
  return rows[0] ? mapAnalysisJobRow(rows[0]) : null;
}

export async function createAnalysisJob(
  input: {
    userId: string;
    companyId: string | null;
    discoveredOpportunityId: string;
    idempotencyKey: string;
    profileVersion: number;
    inngestEventId?: string | null;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AnalysisJobRecord> {
  const id = `job_${crypto.randomUUID()}`;
  const rows = await query(
    `INSERT INTO analysis_jobs (
       id, user_id, company_id, discovered_opportunity_id, idempotency_key,
       inngest_event_id, profile_version, stage, stage_label, progress_percent
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'queued', 'Queued', 5)
     RETURNING *`,
    [
      id,
      input.userId,
      input.companyId,
      input.discoveredOpportunityId,
      input.idempotencyKey,
      input.inngestEventId ?? null,
      input.profileVersion,
    ]
  );

  if (rows[0]) return mapAnalysisJobRow(rows[0]);
  return {
    id,
    userId: input.userId,
    companyId: input.companyId,
    discoveredOpportunityId: input.discoveredOpportunityId,
    briefId: null,
    idempotencyKey: input.idempotencyKey,
    inngestEventId: input.inngestEventId ?? null,
    profileVersion: input.profileVersion,
    documentBundleHash: null,
    stage: "queued",
    stageLabel: "Queued",
    progressPercent: 5,
    attemptCount: 0,
    cancelRequested: false,
    cacheHit: false,
    totalDocuments: 0,
    processedDocuments: 0,
    documentIds: [],
    extractedRequirements: null,
    analysisSummary: null,
    estimatedCostUsd: 0,
    providerModel: null,
    errorMessage: null,
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function getAnalysisJobForUser(
  jobId: string,
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AnalysisJobRecord | null> {
  const rows = await query(
    `SELECT * FROM analysis_jobs
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [jobId, userId]
  );
  return rows[0] ? mapAnalysisJobRow(rows[0]) : null;
}

export async function listAnalysisJobsForUser(
  params: {
    userId: string;
    opportunityId?: string;
    limit?: number;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AnalysisJobRecord[]> {
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  if (params.opportunityId) {
    const rows = await query(
      `SELECT * FROM analysis_jobs
       WHERE user_id = $1 AND discovered_opportunity_id = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [params.userId, params.opportunityId, limit]
    );
    return rows.map(mapAnalysisJobRow);
  }
  const rows = await query(
    `SELECT * FROM analysis_jobs
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [params.userId, limit]
  );
  return rows.map(mapAnalysisJobRow);
}

export async function updateAnalysisJobProgress(
  params: {
    jobId: string;
    userId: string;
    stage: AnalysisWorkflowStage;
    stageLabel?: string;
    progressPercent?: number;
    incrementAttempt?: boolean;
    documentIds?: string[];
    totalDocuments?: number;
    processedDocuments?: number;
    documentBundleHash?: string;
    briefId?: string | null;
    cacheHit?: boolean;
    rawCandidates?: RawExtractedRequirementCandidate[] | null;
    extractedRequirements?: StructuredRequirementsBundleV1 | null;
    evaluationVersion?: number;
    extractionMode?: "single_pass" | "selective_multi_pass";
    coverageReport?: ExtractionCoverageReport | null;
    deadlineReport?: DeadlineIntelligenceReport | null;
    dimensionAssessments?: Record<DecisionDimension, DimensionAssessment> | null;
    analysisSummary?: AnalysisJobRecord["analysisSummary"];
    estimatedCostUsd?: number;
    providerModel?: string | null;
    errorMessage?: string | null;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AnalysisJobRecord | null> {
  const stageLabel = params.stageLabel ?? STAGE_LABELS[params.stage];
  const progress = params.progressPercent ?? STAGE_PROGRESS[params.stage];
  const isStart = params.stage === "retrieving_documents";
  const isCompleted = params.stage === "completed";

  const rows = await query(
    `UPDATE analysis_jobs
     SET stage = $3,
         stage_label = $4,
         progress_percent = $5,
         attempt_count = attempt_count + $6,
         started_at = CASE WHEN $7::boolean AND started_at IS NULL THEN NOW() ELSE started_at END,
         completed_at = CASE WHEN $8::boolean THEN NOW() ELSE completed_at END,
         document_ids_json = COALESCE($9::jsonb, document_ids_json),
         total_documents = COALESCE($10, total_documents),
         processed_documents = COALESCE($11, processed_documents),
         document_bundle_hash = COALESCE($12, document_bundle_hash),
         brief_id = COALESCE($13, brief_id),
         cache_hit = COALESCE($14, cache_hit),
         extracted_requirements_json = COALESCE($15::jsonb, extracted_requirements_json),
         analysis_summary_json = COALESCE($16::jsonb, analysis_summary_json),
         estimated_cost_usd = COALESCE($17, estimated_cost_usd),
         provider_model = COALESCE($18, provider_model),
         error_message = $19,
         raw_candidates_json = COALESCE($20::jsonb, raw_candidates_json),
         evaluation_version = COALESCE($21, evaluation_version),
         extraction_mode = COALESCE($22, extraction_mode),
         coverage_report_json = COALESCE($23::jsonb, coverage_report_json),
         deadline_report_json = COALESCE($24::jsonb, deadline_report_json),
         dimension_assessments_json = COALESCE($25::jsonb, dimension_assessments_json),
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [
      params.jobId,
      params.userId,
      params.stage,
      stageLabel,
      progress,
      params.incrementAttempt ? 1 : 0,
      isStart,
      isCompleted,
      params.documentIds ? JSON.stringify(params.documentIds) : null,
      params.totalDocuments ?? null,
      params.processedDocuments ?? null,
      params.documentBundleHash ?? null,
      params.briefId ?? null,
      params.cacheHit ?? null,
      params.extractedRequirements
        ? JSON.stringify(params.extractedRequirements)
        : null,
      params.analysisSummary ? JSON.stringify(params.analysisSummary) : null,
      params.estimatedCostUsd ?? null,
      params.providerModel ?? null,
      params.errorMessage ?? null,
      params.rawCandidates ? JSON.stringify(params.rawCandidates) : null,
      params.evaluationVersion ?? null,
      params.extractionMode ?? null,
      params.coverageReport ? JSON.stringify(params.coverageReport) : null,
      params.deadlineReport ? JSON.stringify(params.deadlineReport) : null,
      params.dimensionAssessments ? JSON.stringify(params.dimensionAssessments) : null,
    ]
  );

  return rows[0] ? mapAnalysisJobRow(rows[0]) : null;
}

export async function requestCancelAnalysisJob(
  jobId: string,
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AnalysisJobRecord | null> {
  const rows = await query(
    `UPDATE analysis_jobs
     SET cancel_requested = TRUE,
         cancelled_at = COALESCE(cancelled_at, NOW()),
         stage = CASE WHEN stage IN ('completed', 'failed') THEN stage ELSE 'failed' END,
         stage_label = CASE WHEN stage = 'completed' THEN stage_label ELSE 'Cancelled' END,
         error_message = CASE WHEN stage = 'completed' THEN error_message ELSE 'Cancelled by user.' END,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [jobId, userId]
  );
  return rows[0] ? mapAnalysisJobRow(rows[0]) : null;
}

export async function saveStructuredRequirementsForJob(
  params: {
    jobId: string;
    userId: string;
    companyId: string | null;
    discoveredOpportunityId: string;
    requirements: readonly StructuredRequirementV1[];
  },
  query?: QueryExecutor
): Promise<void> {
  if (!query) {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new DatabaseConfigError();
    }
    const sql = neon(connectionString);
    if (params.requirements.length === 0) {
      await sql.query(
        `DELETE FROM structured_requirements WHERE job_id = $1 AND user_id = $2`,
        [params.jobId, params.userId]
      );
      return;
    }

    const tuples: string[] = [];
    const values: unknown[] = [];
    for (let i = 0; i < params.requirements.length; i++) {
      const req = params.requirements[i]!;
      const base = i * 18;
      tuples.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}::jsonb, $${base + 12}, $${base + 13}, $${base + 14}, $${base + 15}, $${base + 16}, $${base + 17}, $${base + 18})`
      );
      values.push(
        req.id,
        params.jobId,
        params.userId,
        params.companyId,
        params.discoveredOpportunityId,
        req.schemaVersion,
        i,
        req.category,
        req.mandatoryClassification,
        req.originalRequirementText,
        req.structuredCondition ? JSON.stringify(req.structuredCondition) : null,
        req.documentId,
        req.pageNumber,
        req.supportingQuotation,
        req.evidenceVerificationStatus,
        req.companyMatchingStatus,
        req.missingInformation,
        req.recommendedAction
      );
    }

    await sql.transaction([
      sql.query(
        `DELETE FROM structured_requirements WHERE job_id = $1 AND user_id = $2`,
        [params.jobId, params.userId]
      ),
      sql.query(
        `INSERT INTO structured_requirements (
           id, job_id, user_id, company_id, discovered_opportunity_id,
           schema_version, requirement_index, category, mandatory_classification,
           original_text, structured_condition_json, document_id, page_number,
           supporting_quotation, evidence_verification_status, company_matching_status,
           missing_information, recommended_action
         )
         VALUES ${tuples.join(", ")}`,
        values
      ),
    ]);
    return;
  }

  await query(
    `DELETE FROM structured_requirements
     WHERE job_id = $1 AND user_id = $2`,
    [params.jobId, params.userId]
  );

  for (let i = 0; i < params.requirements.length; i++) {
    const req = params.requirements[i];
    await query(
      `INSERT INTO structured_requirements (
         id, job_id, user_id, company_id, discovered_opportunity_id,
         schema_version, requirement_index, category, mandatory_classification,
         original_text, structured_condition_json, document_id, page_number,
         supporting_quotation, evidence_verification_status, company_matching_status,
         missing_information, recommended_action
       )
       VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9,
         $10, $11::jsonb, $12, $13,
         $14, $15, $16,
         $17, $18
       )`,
      [
        req.id,
        params.jobId,
        params.userId,
        params.companyId,
        params.discoveredOpportunityId,
        req.schemaVersion,
        i,
        req.category,
        req.mandatoryClassification,
        req.originalRequirementText,
        req.structuredCondition ? JSON.stringify(req.structuredCondition) : null,
        req.documentId,
        req.pageNumber,
        req.supportingQuotation,
        req.evidenceVerificationStatus,
        req.companyMatchingStatus,
        req.missingInformation,
        req.recommendedAction,
      ]
    );
  }
}

export async function listStructuredRequirementsForJob(
  jobId: string,
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<StructuredRequirementV1[]> {
  const rows = await query(
    `SELECT * FROM structured_requirements
     WHERE job_id = $1 AND user_id = $2
     ORDER BY requirement_index ASC`,
    [jobId, userId]
  );

  return rows.map((row) => ({
    id: String(row.id),
    schemaVersion: Number(row.schema_version ?? 1) as 1,
    category: String(row.category) as StructuredRequirementV1["category"],
    mandatoryClassification: String(
      row.mandatory_classification
    ) as StructuredRequirementV1["mandatoryClassification"],
    originalRequirementText: String(row.original_text),
    structuredCondition: parseJsonOrNull<
      StructuredRequirementV1["structuredCondition"]
    >(row.structured_condition_json),
    documentId: row.document_id ? String(row.document_id) : null,
    pageNumber:
      row.page_number !== null && row.page_number !== undefined
        ? Number(row.page_number)
        : null,
    supportingQuotation: row.supporting_quotation
      ? String(row.supporting_quotation)
      : null,
    evidenceVerificationStatus: String(
      row.evidence_verification_status
    ) as StructuredRequirementV1["evidenceVerificationStatus"],
    companyMatchingStatus: String(
      row.company_matching_status
    ) as StructuredRequirementV1["companyMatchingStatus"],
    missingInformation: row.missing_information
      ? String(row.missing_information)
      : null,
    recommendedAction: String(row.recommended_action),
  }));
}
