import { getCompanyWorkspaceBundle } from "./company-db";
import type {
  AnalysisProfileSnapshot,
  CompanyWorkspaceBundle,
} from "./company-dna-types";
import type { QueryExecutor } from "./briefs-db";

export const ANALYSIS_EVALUATION_VERSION = 4;

export interface CompanyProfileContext {
  source: "database" | "fixture" | "unconfigured";
  companyId: string | null;
  profileVersion: number;
  evaluationVersion: number;
  isConfigured: boolean;
  onboardingStatus: "draft" | "completed" | "unconfigured";
  completenessPercent: number;
  name: string;
  location: string | null;
  registrationCountry: string | null;
  registrationRegion: string | null;
  isUsBased: boolean | null;
  isMinnesotaFirm: boolean | null;
  isOverseasToUs: boolean | null;
  remoteAvailable: boolean | null;
  onsiteAvailable: boolean | null;
  geographicCoverage: string[];
  industriesServed: string[];
  verifiedLanguages: string[];
  verifiedCapabilities: string[];
  verifiedCertifications: string[];
  verifiedInsurance?: string[];
  verifiedRegistrations?: string[];
  foundedYear?: number | null;
  yearsActive?: number | null;
  isSme?: boolean | null;
  verifiedTurnoverUsd?: number | null;
  verifiedLiquidityRatio?: number | null;
  unverifiedCredentials: string[];
  verifiedReferences: string[];
  verifiedReferencesCount: number;
  experienceCount: number;
  documentsCount: number;
  personnelCount: number;
  personnelCertifications: string[];
  notes: string[];
}

export function isUsCountryName(country: string | null | undefined): boolean | null {
  if (!country || !country.trim()) return null;
  const normalized = country.trim().toLowerCase();
  if (
    normalized === "us" ||
    normalized === "u.s." ||
    normalized === "usa" ||
    normalized === "u.s.a." ||
    normalized === "united states" ||
    normalized === "united states of america"
  ) {
    return true;
  }
  return false;
}

function isMinnesotaLocation(
  country: string | null | undefined,
  region: string | null | undefined,
  address: string | null | undefined
): boolean | null {
  const us = isUsCountryName(country);
  if (us === null) return null;
  if (!us) return false;
  const combined = `${region ?? ""} ${address ?? ""}`.trim().toLowerCase();
  if (!combined) return null;
  if (combined.includes("minnesota") || /(?:^|[\s,])mn(?:$|[\s,0-9])/i.test(combined)) {
    return true;
  }
  return false;
}

export function createUnconfiguredCompanyProfileContext(): CompanyProfileContext {
  return {
    source: "unconfigured",
    companyId: null,
    profileVersion: 0,
    evaluationVersion: ANALYSIS_EVALUATION_VERSION,
    isConfigured: false,
    onboardingStatus: "unconfigured",
    completenessPercent: 0,
    name: "Unconfigured Company",
    location: null,
    registrationCountry: null,
    registrationRegion: null,
    isUsBased: null,
    isMinnesotaFirm: null,
    isOverseasToUs: null,
    remoteAvailable: null,
    onsiteAvailable: null,
    geographicCoverage: [],
    industriesServed: [],
    verifiedLanguages: [],
    verifiedCapabilities: [],
    verifiedCertifications: [],
    unverifiedCredentials: [],
    verifiedReferences: [],
    verifiedReferencesCount: 0,
    experienceCount: 0,
    documentsCount: 0,
    personnelCount: 0,
    personnelCertifications: [],
    notes: [
      "Company profile onboarding has not been completed yet.",
      "Do not assume country of registration, working languages, capabilities, certifications, or references.",
    ],
  };
}

export function buildCompanyProfileContextFromBundle(
  bundle: CompanyWorkspaceBundle
): CompanyProfileContext {
  const { company, capabilities, experience, documents, personnel, completeness } =
    bundle;

  if (!company || !company.name.trim()) {
    return createUnconfiguredCompanyProfileContext();
  }

  const regCountry = company.registrationCountry ?? company.hqCountry ?? null;
  const regRegion = company.hqRegion ?? null;
  const isUsBased = isUsCountryName(regCountry);
  const isMinnesotaFirm = isMinnesotaLocation(
    regCountry,
    regRegion,
    company.businessAddress
  );
  const isOverseasToUs = isUsBased === null ? null : !isUsBased;

  const capStrings = capabilities
    .filter(
      (c) =>
        c.category !== "certification" &&
        c.category !== "registration" &&
        c.category !== "insurance"
    )
    .map((c) => c.name);

  const verifiedCapabilities = Array.from(
    new Set(
      [
        ...company.primaryServices,
        ...company.secondaryServices,
        ...company.customServiceCategories,
        ...company.technicalSkills,
        ...company.supportedProjectTypes,
        ...capStrings,
      ]
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );

  // Only explicitly verified capability records count as verifiedCertifications;
  // uploaded certification documents & unverified claims are kept separate as unverifiedCredentials.
  const verifiedCertifications = Array.from(
    new Set(
      capabilities
        .filter((c) => c.category === "certification" && c.verified)
        .map((c) => c.name.trim())
        .filter(Boolean)
    )
  );

  const verifiedInsurance = Array.from(
    new Set(
      capabilities
        .filter((c) => c.category === "insurance" && c.verified)
        .map((c) => c.name.trim())
        .filter(Boolean)
    )
  );

  const verifiedRegistrations = Array.from(
    new Set(
      capabilities
        .filter((c) => c.category === "registration" && c.verified)
        .map((c) => c.name.trim())
        .filter(Boolean)
    )
  );

  let verifiedTurnoverUsd: number | null = null;
  let verifiedLiquidityRatio: number | null = null;
  for (const cap of capabilities) {
    if (!cap.verified) continue;
    const text = `${cap.name} ${cap.evidenceNote ?? ""}`;
    const revMatch = text.match(
      /\b(?:turnover|revenue)\b[^0-9]{0,20}(?:usd|\$)?\s*([\d,]+(?:\.\d+)?)\s*(m|million|k)?\b/i
    );
    if (revMatch) {
      let val = Number(revMatch[1].replace(/,/g, ""));
      const unit = (revMatch[2] ?? "").toLowerCase();
      if (unit === "m" || unit === "million") val *= 1_000_000;
      else if (unit === "k") val *= 1_000;
      if (Number.isFinite(val) && val > 0) {
        verifiedTurnoverUsd = Math.max(verifiedTurnoverUsd ?? 0, val);
      }
    }
    const liqMatch = text.match(/\bliquidity(?:\s+ratio)?\s*(?:>=|:)?\s*(\d+(?:\.\d+)?)\b/i);
    if (liqMatch) {
      const ratio = Number(liqMatch[1]);
      if (Number.isFinite(ratio)) verifiedLiquidityRatio = ratio;
    }
  }

  let isSme: boolean | null = null;
  if (company.employeeCount) {
    const nums = Array.from(company.employeeCount.matchAll(/\d+/g)).map((m) => Number(m[0]));
    if (nums.length > 0) {
      const upper = Math.max(...nums);
      isSme = upper <= 250;
    }
  }
  const foundedYear = company.foundedYear ?? null;
  const yearsActive =
    foundedYear !== null ? Math.max(0, new Date().getUTCFullYear() - foundedYear) : null;

  const unverifiedDocCerts = documents
    .filter((d) => d.docType === "certification" || d.docType === "insurance" || d.docType === "trade_license" || d.docType === "company_registration")
    .map((d) => `${d.title} (${d.docType}, unverified upload)`);

  const unverifiedCapCerts = capabilities
    .filter(
      (c) =>
        (c.category === "certification" ||
          c.category === "registration" ||
          c.category === "insurance") &&
        !c.verified
    )
    .map((c) => `${c.name} (${c.category}, unverified)`);

  const unverifiedCredentials = Array.from(
    new Set([...unverifiedCapCerts, ...unverifiedDocCerts])
  );

  const verifiedReferences = experience
    .filter((e) => e.referenceAvailable)
    .map((e) =>
      e.clientName ? `${e.clientName} — ${e.projectTitle}` : e.projectTitle
    );

  const personnelLanguages = personnel.flatMap((m) => m.languages);
  const allLanguages = Array.from(
    new Set([...company.languages, ...personnelLanguages].map((l) => l.trim()).filter(Boolean))
  );

  const personnelCertifications = Array.from(
    new Set(personnel.flatMap((m) => m.certifications).map((c) => c.trim()).filter(Boolean))
  );

  const locationParts = [regRegion, regCountry].filter(
    (part): part is string => Boolean(part && part.trim())
  );
  const location = locationParts.length > 0 ? locationParts.join(", ") : null;

  const isConfigured =
    Boolean(company.name.trim()) &&
    Boolean(regCountry) &&
    (allLanguages.length > 0 || verifiedCapabilities.length > 0);

  const notes: string[] = [
    location
      ? `${company.name} is registered/located in ${location}.`
      : `${company.name} registration location is not stated.`,
    allLanguages.length > 0
      ? `Working languages: ${allLanguages.join(", ")}.`
      : "No supported working languages recorded.",
    verifiedCertifications.length > 0
      ? `Verified certifications: ${verifiedCertifications.join(", ")}.`
      : "No independently verified certifications recorded (never assume certifications).",
    verifiedReferences.length > 0
      ? `${verifiedReferences.length} project experience record(s) with client reference available.`
      : "No client references confirmed (never assume references).",
  ];

  return {
    source: "database",
    companyId: company.id,
    profileVersion: company.profileVersion,
    evaluationVersion: ANALYSIS_EVALUATION_VERSION,
    isConfigured,
    onboardingStatus: company.onboardingStatus,
    completenessPercent: completeness.percentage,
    name: company.name,
    location,
    registrationCountry: regCountry,
    registrationRegion: regRegion,
    isUsBased,
    isMinnesotaFirm,
    isOverseasToUs,
    remoteAvailable: company.remoteAvailable,
    onsiteAvailable: company.onsiteAvailable,
    geographicCoverage: company.geographicCoverage,
    industriesServed: company.industriesServed,
    verifiedLanguages: allLanguages,
    verifiedCapabilities,
    verifiedCertifications,
    verifiedInsurance,
    verifiedRegistrations,
    foundedYear,
    yearsActive,
    isSme,
    verifiedTurnoverUsd,
    verifiedLiquidityRatio,
    unverifiedCredentials,
    verifiedReferences,
    verifiedReferencesCount: verifiedReferences.length,
    experienceCount: experience.length,
    documentsCount: documents.length,
    personnelCount: personnel.length,
    personnelCertifications,
    notes,
  };
}

export async function loadCompanyProfileContext(
  userId: string,
  query?: QueryExecutor
): Promise<CompanyProfileContext> {
  const bundle = await getCompanyWorkspaceBundle(userId, query);
  return buildCompanyProfileContextFromBundle(bundle);
}

export function buildAnalysisProfileSnapshot(
  context: CompanyProfileContext
): AnalysisProfileSnapshot {
  return {
    companyId: context.companyId,
    companyName: context.name,
    registrationCountry: context.registrationCountry,
    hqRegion: context.registrationRegion,
    profileVersion: context.profileVersion,
    evaluationVersion: context.evaluationVersion,
    isConfigured: context.isConfigured,
    languages: [...context.verifiedLanguages],
    capabilitiesCount: context.verifiedCapabilities.length,
    experienceCount: context.experienceCount,
    verifiedReferencesCount: context.verifiedReferencesCount,
    documentsCount: context.documentsCount,
    personnelCount: context.personnelCount,
  };
}
