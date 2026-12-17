import {
  ANALYSIS_EVALUATION_VERSION,
  type CompanyProfileContext,
} from "./company-context";

export type BrnndProfile = CompanyProfileContext;

/**
 * Explicit development/test fixture ONLY.
 * Production code loads active company DNA dynamically via loadCompanyProfileContext(userId).
 */
export const BRNND_PROFILE: CompanyProfileContext = {
  source: "fixture",
  companyId: null,
  profileVersion: 1,
  evaluationVersion: ANALYSIS_EVALUATION_VERSION,
  isConfigured: true,
  onboardingStatus: "completed",
  completenessPercent: 60,
  name: "BRNND (Dev Fixture)",
  location: "International / Overseas (outside the United States)",
  registrationCountry: "International",
  registrationRegion: "Outside the United States",
  isUsBased: false,
  isMinnesotaFirm: false,
  isOverseasToUs: true,
  remoteAvailable: true,
  onsiteAvailable: false,
  geographicCoverage: ["Global (Remote)"],
  industriesServed: ["Technology", "Public Sector", "Nonprofit"],
  verifiedLanguages: ["English"],
  verifiedCapabilities: [
    "Brand strategy and visual identity",
    "UI/UX design",
    "Web design and software/web development",
    "Remote digital project delivery",
  ],
  // Never assume certifications or references unless explicitly present here.
  verifiedCertifications: [],
  unverifiedCredentials: [],
  verifiedReferences: [],
  verifiedReferencesCount: 0,
  experienceCount: 0,
  documentsCount: 0,
  personnelCount: 0,
  personnelCertifications: [],
  notes: [
    "BRNND is an overseas studio and is NOT a US-based or Minnesota-registered firm.",
    "BRNND conducts business and submits proposals in English.",
    "Do not assume BRNND holds any certifications (e.g., ISO, SOC 2, MBE/WBE/DBE, SBE, FedRAMP, state vendor certifications).",
    "Do not assume BRNND can supply specific client or government references unless explicitly verified.",
  ],
};
