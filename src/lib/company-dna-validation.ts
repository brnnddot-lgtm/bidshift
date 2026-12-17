import { z } from "zod";
import type { OnboardingStepNumber } from "./company-dna-types";

function optionalHttpUrl() {
  return z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine(
      (val) => {
        if (!val) return true;
        try {
          const parsed = new URL(val);
          return parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
          return false;
        }
      },
      { message: "URL must start with http:// or https://." }
    );
}

function optionalTrimmedString(max = 5000) {
  return z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null));
}

function optionalEmail() {
  return z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine(
      (val) => !val || z.string().email().safeParse(val).success,
      { message: "Please provide a valid email address." }
    );
}

function optionalIsoDate() {
  return z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine((val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val), {
      message: "Date must use YYYY-MM-DD format.",
    });
}

function stringList(maxItems = 50) {
  return z
    .array(z.string().trim().min(1).max(120))
    .max(maxItems)
    .optional()
    .default([])
    .transform((arr) => Array.from(new Set(arr.map((v) => v.trim()).filter(Boolean))));
}

export const step1CompanyInfoSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Company name is required.")
    .max(160, "Company name cannot exceed 160 characters."),
  websiteUrl: optionalHttpUrl(),
  businessType: optionalTrimmedString(120),
  legalStructure: optionalTrimmedString(120),
  registrationCountry: z
    .string()
    .trim()
    .min(1, "Registration country is required.")
    .max(120),
  hqRegion: optionalTrimmedString(120),
  registrationNumber: optionalTrimmedString(120),
  foundedYear: z
    .union([z.number().int(), z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined || val === "") return null;
      const num = typeof val === "number" ? val : Number(val);
      return Number.isFinite(num) ? Math.trunc(num) : NaN;
    })
    .refine(
      (val) =>
        val === null ||
        (!Number.isNaN(val) && val >= 1800 && val <= new Date().getUTCFullYear() + 1),
      { message: "Founded year must be a valid four-digit year." }
    ),
  employeeCount: optionalTrimmedString(60),
  businessAddress: optionalTrimmedString(500),
  description: optionalTrimmedString(4000),
  contactName: optionalTrimmedString(120),
  contactEmail: z
    .string()
    .trim()
    .min(1, "Primary contact email is required.")
    .email("Please enter a valid contact email."),
  contactPhone: optionalTrimmedString(60),
  languages: stringList(30).refine((arr) => arr.length >= 1, {
    message: "Select or enter at least one supported working language.",
  }),
});

export const step1DraftSchema = z.object({
  name: optionalTrimmedString(160),
  websiteUrl: optionalHttpUrl(),
  businessType: optionalTrimmedString(120),
  legalStructure: optionalTrimmedString(120),
  registrationCountry: optionalTrimmedString(120),
  hqRegion: optionalTrimmedString(120),
  registrationNumber: optionalTrimmedString(120),
  foundedYear: z
    .union([z.number().int(), z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined || val === "") return null;
      const num = typeof val === "number" ? val : Number(val);
      return Number.isFinite(num) ? Math.trunc(num) : null;
    }),
  employeeCount: optionalTrimmedString(60),
  businessAddress: optionalTrimmedString(500),
  description: optionalTrimmedString(4000),
  contactName: optionalTrimmedString(120),
  contactEmail: optionalEmail(),
  contactPhone: optionalTrimmedString(60),
  languages: stringList(30).optional().default([]),
});

export const step2CapabilitiesSchema = z
  .object({
    primaryServices: stringList(40),
    secondaryServices: stringList(40),
    customServiceCategories: stringList(40),
    industriesServed: stringList(40),
    technicalSkills: stringList(60),
    deliveryCapacity: optionalTrimmedString(500),
    remoteAvailable: z.boolean().default(true),
    onsiteAvailable: z.boolean().default(false),
    geographicCoverage: stringList(50),
    preferredContractMin: z
      .union([z.number().int(), z.string(), z.null(), z.undefined()])
      .optional()
      .transform((val) => {
        if (val === null || val === undefined || val === "") return null;
        const n = Number(val);
        return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : NaN;
      }),
    preferredContractMax: z
      .union([z.number().int(), z.string(), z.null(), z.undefined()])
      .optional()
      .transform((val) => {
        if (val === null || val === undefined || val === "") return null;
        const n = Number(val);
        return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : NaN;
      }),
    preferredContractCurrency: z.string().trim().min(3).max(8).default("USD"),
    supportedProjectTypes: stringList(40),
  })
  .refine(
    (data) =>
      data.preferredContractMin === null ||
      !Number.isNaN(data.preferredContractMin),
    { message: "Minimum contract value must be zero or greater." }
  )
  .refine(
    (data) =>
      data.preferredContractMax === null ||
      !Number.isNaN(data.preferredContractMax),
    { message: "Maximum contract value must be zero or greater." }
  )
  .refine(
    (data) =>
      data.preferredContractMin === null ||
      data.preferredContractMax === null ||
      data.preferredContractMax >= data.preferredContractMin,
    { message: "Maximum contract value must be >= minimum contract value." }
  );

export const step2CompletedCapabilitiesSchema = step2CapabilitiesSchema.refine(
  (data) =>
    data.primaryServices.length > 0 || data.technicalSkills.length > 0,
  {
    message:
      "Add at least one primary service or technical skill, or skip this section for now.",
  }
);

export const capabilityRecordInputSchema = z.object({
  name: z.string().trim().min(1, "Capability name is required.").max(160),
  category: z.enum([
    "capability",
    "primary_service",
    "secondary_service",
    "custom_category",
    "skill",
    "certification",
    "registration",
    "insurance",
    "other",
  ]),
  serviceTier: optionalTrimmedString(80),
  customCategory: optionalTrimmedString(120),
  issuer: optionalTrimmedString(160),
  issuedAt: optionalIsoDate(),
  expiresAt: optionalIsoDate(),
  evidenceNote: optionalTrimmedString(1000),
  // Never allow client requests to unilaterally set verified=true on certifications/registrations/insurance
  verified: z.boolean().optional().default(false),
});

export const experienceInputSchema = z.object({
  projectTitle: z
    .string()
    .trim()
    .min(1, "Project title is required.")
    .max(200),
  clientName: optionalTrimmedString(160),
  sector: optionalTrimmedString(120),
  industry: optionalTrimmedString(120),
  location: optionalTrimmedString(160),
  contractValue: z
    .union([z.number().int(), z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined || val === "") return null;
      const num = Number(val);
      return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : NaN;
    })
    .refine((val) => val === null || !Number.isNaN(val), {
      message: "Contract value must be zero or greater.",
    }),
  contractCurrency: z.string().trim().min(3).max(8).optional().default("USD"),
  valueConfidential: z.boolean().optional().default(false),
  startDate: optionalIsoDate(),
  completionDate: optionalIsoDate(),
  deliveryYear: z
    .union([z.number().int(), z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined || val === "") return null;
      const n = Number(val);
      return Number.isFinite(n) ? Math.trunc(n) : null;
    }),
  summary: optionalTrimmedString(3000),
  technologies: stringList(40),
  servicesDelivered: stringList(40),
  portfolioUrl: optionalHttpUrl(),
  supportingDocumentId: optionalTrimmedString(120),
  referenceAvailable: z.boolean().optional().default(false),
  referenceContactName: optionalTrimmedString(120),
  referenceContactEmail: optionalEmail(),
  referenceContactRole: optionalTrimmedString(120),
});

export const documentMetadataSchema = z.object({
  title: z.string().trim().min(1, "Document title is required.").max(200),
  docType: z.enum([
    "company_registration",
    "trade_license",
    "tax_documentation",
    "certification",
    "financial_statement",
    "insurance",
    "client_reference_letter",
    "custom",
  ]),
  customCategory: optionalTrimmedString(120),
  issueDate: optionalIsoDate(),
  expirationDate: optionalIsoDate(),
  notes: optionalTrimmedString(1000),
});

export const teamMemberInputSchema = z.object({
  fullName: z.string().trim().min(1, "Team member name is required.").max(160),
  professionalRole: z
    .string()
    .trim()
    .min(1, "Professional role is required.")
    .max(160),
  email: optionalEmail(),
  expertise: stringList(30),
  yearsExperience: z
    .union([z.number().int(), z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined || val === "") return null;
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 && n <= 80 ? Math.trunc(n) : NaN;
    })
    .refine((val) => val === null || !Number.isNaN(val), {
      message: "Years of experience must be between 0 and 80.",
    }),
  qualifications: stringList(30),
  certifications: stringList(30),
  languages: stringList(20),
  bio: optionalTrimmedString(3000),
  portfolioUrl: optionalHttpUrl(),
  cvDocumentId: optionalTrimmedString(120),
});

export const onboardingActionSchema = z.object({
  action: z.enum(["save_draft", "complete_step", "skip_step", "complete_onboarding", "reopen_onboarding"]),
  step: z
    .number()
    .int()
    .min(1)
    .max(5)
    .transform((n) => n as OnboardingStepNumber),
  data: z.record(z.string(), z.unknown()).optional(),
});
