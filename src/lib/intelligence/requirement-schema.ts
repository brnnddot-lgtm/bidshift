import { z } from "zod";

export const STRUCTURED_REQUIREMENT_SCHEMA_VERSION = 1 as const;

export const RequirementCategorySchema = z.enum([
  "eligibility",
  "geography",
  "certification",
  "experience",
  "reference",
  "capability",
  "financial",
  "insurance",
  "registration",
  "language",
  "submission",
  "timeline",
  "security",
  "other",
]);

export type RequirementCategory = z.infer<typeof RequirementCategorySchema>;

export const MandatoryClassificationSchema = z.enum([
  "mandatory",
  "preferred",
  "informational",
]);

export type MandatoryClassification = z.infer<
  typeof MandatoryClassificationSchema
>;

export const StructuredConditionSchema = z
  .object({
    type: z.string().min(1),
    operator: z.enum([
      "equals",
      "in",
      "not_in",
      "contains",
      "gte",
      "lte",
      "has_verified",
      "waived",
      "unspecified",
    ]),
    expectedValue: z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.array(z.string()),
      z.null(),
    ]),
    unit: z.string().nullable().optional(),
    currency: z.string().nullable().optional(),
  })
  .nullable();

export type StructuredCondition = z.infer<typeof StructuredConditionSchema>;

export const EvidenceVerificationStatusSchema = z.enum([
  "verified_verbatim",
  "verified_dehyphenated",
  "unsupported_quote",
  "no_citation",
]);

export type EvidenceVerificationStatus = z.infer<
  typeof EvidenceVerificationStatusSchema
>;

export const CompanyMatchingStatusSchema = z.enum([
  "matched",
  "missing_info",
  "failed",
  "waived",
  "unknown",
]);

export type CompanyMatchingStatus = z.infer<typeof CompanyMatchingStatusSchema>;

export const DecisionDimensionSchema = z.enum([
  "mandatory_eligibility",
  "submission_readiness",
  "technical_compatibility",
  "commercial_suitability",
  "delivery_feasibility",
  "evidence_completeness",
]);

export type DecisionDimension = z.infer<typeof DecisionDimensionSchema>;

export const DimensionStatusSchema = z.enum([
  "passed",
  "needs_review",
  "failed",
]);

export type DimensionStatus = z.infer<typeof DimensionStatusSchema>;

export const DimensionAssessmentSchema = z.object({
  dimension: DecisionDimensionSchema,
  status: DimensionStatusSchema,
  summary: z.string(),
  blockingReasons: z.array(z.string()),
  advisoryNotes: z.array(z.string()),
  requirementCount: z.number().int().min(0),
});

export type DimensionAssessment = z.infer<typeof DimensionAssessmentSchema>;

export const CANONICAL_CONCEPT_VALUES = [
  "firm_eligibility_general",
  "individual_consultant_only",
  "geographic_restriction",
  "nationals_only",
  "conflict_of_interest",
  "business_registration_tax",
  "accredited_certification",
  "framework_knowledge_experience",
  "domain_experience_years",
  "domain_experience_projects",
  "client_references",
  "financial_turnover",
  "insurance_coverage",
  "language_proficiency",
  "joint_venture_option",
  "conditional_if_associating",
  "waiver_not_required",
  "post_award_obligation",
  "submission_channel_digital",
  "submission_channel_portal",
  "submission_physical_or_bond",
  "submission_formatting_enclosure",
  "submission_deadline",
  "contract_delivery_schedule",
  "procurement_method_info",
  "technical_scope_feature",
  "legal_compliance_form",
  "other_unspecified",
] as const;

export const CanonicalConceptSchema = z.enum(CANONICAL_CONCEPT_VALUES);
export type CanonicalConcept = z.infer<typeof CanonicalConceptSchema>;

export const ExtractionDimensionValues = [
  "mandatory_eligibility",
  "submission_readiness",
  "technical_compatibility",
  "commercial_suitability",
  "delivery_feasibility",
] as const;

export const StructuredRequirementSchemaV1 = z.object({
  id: z.string().min(1),
  schemaVersion: z.literal(STRUCTURED_REQUIREMENT_SCHEMA_VERSION),
  category: RequirementCategorySchema,
  mandatoryClassification: MandatoryClassificationSchema,
  decisionDimension: DecisionDimensionSchema.optional(),
  canonicalConcept: CanonicalConceptSchema.optional(),
  normalizedLanguages: z.array(z.string()).nullable().optional(),
  originalRequirementText: z.string().min(1),
  structuredCondition: StructuredConditionSchema,
  documentId: z.string().nullable(),
  pageNumber: z.number().int().min(1).nullable(),
  citedPageNumber: z.number().int().min(1).nullable().optional(),
  pageReferenceAccurate: z.boolean().optional(),
  supportingQuotation: z.string().nullable(),
  incompleteQuotation: z.boolean().optional(),
  semanticAligned: z.boolean().optional(),
  semanticIssues: z.array(z.string()).optional(),
  supersededByAmendment: z.boolean().optional(),
  logicalOperator: z.enum(["SINGLE", "AND", "OR", "CONDITIONAL", "JV_OPTION"]).optional(),
  evidenceVerificationStatus: EvidenceVerificationStatusSchema,
  companyMatchingStatus: CompanyMatchingStatusSchema,
  missingInformation: z.string().nullable(),
  recommendedAction: z.string().min(1),
});

export type StructuredRequirementV1 = z.infer<
  typeof StructuredRequirementSchemaV1
>;

export const StructuredRequirementsBundleSchemaV1 = z.object({
  schemaVersion: z.literal(STRUCTURED_REQUIREMENT_SCHEMA_VERSION),
  opportunityId: z.string().min(1),
  jobId: z.string().min(1),
  overallEligibility: z.enum(["eligible", "needs_verification", "ineligible"]),
  decisionRecommendation: z.enum(["Bid", "Ask", "Skip"]),
  summary: z.string().min(1),
  extractionMode: z.enum(["single_pass", "selective_multi_pass"]).optional(),
  coverageComplete: z.boolean().optional(),
  incompleteCoverageReasons: z.array(z.string()).optional(),
  deadlineStatus: z.string().optional(),
  confirmedSubmissionDeadline: z.string().nullable().optional(),
  hasCriticalEvidenceIssues: z.boolean().optional(),
  jointVenturePermitted: z.boolean().nullable().optional(),
  dimensionAssessments: z
    .record(DecisionDimensionSchema, DimensionAssessmentSchema)
    .optional(),
  requirements: z.array(StructuredRequirementSchemaV1),
});

export type StructuredRequirementsBundleV1 = z.infer<
  typeof StructuredRequirementsBundleSchemaV1
>;

/**
 * Raw LLM candidate schema before deterministic server-side evidence verification
 * and Company DNA matching.
 */
export const RawExtractedRequirementCandidateSchema = z.object({
  category: RequirementCategorySchema,
  mandatoryClassification: MandatoryClassificationSchema,
  decisionDimension: z.enum(ExtractionDimensionValues).optional(),
  canonicalConcept: CanonicalConceptSchema.optional(),
  normalizedLanguages: z.array(z.string()).nullable().optional(),
  originalRequirementText: z.string().min(1),
  structuredCondition: StructuredConditionSchema,
  documentId: z.string().nullable(),
  pageNumber: z.number().int().min(1).nullable(),
  supportingQuotation: z.string().nullable(),
  isWaiver: z.boolean().default(false),
});

export type RawExtractedRequirementCandidate = z.infer<
  typeof RawExtractedRequirementCandidateSchema
>;

export const RAW_REQUIREMENT_EXTRACTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    requirements: {
      type: "array",
      items: {
        type: "object",
        properties: {
          category: {
            type: "string",
            enum: [
              "eligibility",
              "geography",
              "certification",
              "experience",
              "reference",
              "capability",
              "financial",
              "insurance",
              "registration",
              "language",
              "submission",
              "timeline",
              "security",
              "other",
            ],
          },
          mandatoryClassification: {
            type: "string",
            enum: ["mandatory", "preferred", "informational"],
          },
          decisionDimension: {
            type: "string",
            enum: [...ExtractionDimensionValues],
          },
          canonicalConcept: {
            type: "string",
            enum: [...CANONICAL_CONCEPT_VALUES],
          },
          normalizedLanguages: {
            type: ["array", "null"],
            items: { type: "string" },
          },
          originalRequirementText: {
            type: "string",
          },
          structuredCondition: {
            type: ["object", "null"],
            properties: {
              type: { type: "string" },
              operator: {
                type: "string",
                enum: [
                  "equals",
                  "in",
                  "not_in",
                  "contains",
                  "gte",
                  "lte",
                  "has_verified",
                  "waived",
                  "unspecified",
                ],
              },
              expectedValue: {
                type: ["string", "number", "boolean", "null"],
              },
              unit: { type: ["string", "null"] },
              currency: { type: ["string", "null"] },
            },
            required: ["type", "operator", "expectedValue", "unit", "currency"],
            additionalProperties: false,
          },
          documentId: { type: ["string", "null"] },
          pageNumber: { type: ["integer", "null"] },
          supportingQuotation: { type: ["string", "null"] },
          isWaiver: { type: "boolean" },
        },
        required: [
          "category",
          "mandatoryClassification",
          "decisionDimension",
          "canonicalConcept",
          "normalizedLanguages",
          "originalRequirementText",
          "structuredCondition",
          "documentId",
          "pageNumber",
          "supportingQuotation",
          "isWaiver",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["requirements"],
  additionalProperties: false,
} as const;
