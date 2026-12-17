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

export const StructuredRequirementSchemaV1 = z.object({
  id: z.string().min(1),
  schemaVersion: z.literal(STRUCTURED_REQUIREMENT_SCHEMA_VERSION),
  category: RequirementCategorySchema,
  mandatoryClassification: MandatoryClassificationSchema,
  originalRequirementText: z.string().min(1),
  structuredCondition: StructuredConditionSchema,
  documentId: z.string().nullable(),
  pageNumber: z.number().int().min(1).nullable(),
  supportingQuotation: z.string().nullable(),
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
