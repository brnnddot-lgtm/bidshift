export interface CompanyDocumentTypeOption {
  value: CompanyDocumentCategory;
  label: string;
}

export type CompanyDocumentCategory =
  | "company_registration"
  | "trade_license"
  | "tax_documentation"
  | "certification"
  | "financial_statement"
  | "insurance"
  | "client_reference_letter"
  | "custom";

export const COMPANY_DOCUMENT_CATEGORIES: readonly CompanyDocumentTypeOption[] = [
  { value: "company_registration", label: "Company registration" },
  { value: "trade_license", label: "Trade license" },
  { value: "tax_documentation", label: "Tax documentation" },
  { value: "certification", label: "Certification" },
  { value: "financial_statement", label: "Financial statement" },
  { value: "insurance", label: "Insurance" },
  { value: "client_reference_letter", label: "Client reference letter" },
  { value: "custom", label: "Custom category" },
] as const;

export type OnboardingStepNumber = 1 | 2 | 3 | 4 | 5;

export interface CompanyProfileData {
  id: string;
  ownerUserId: string;
  name: string;
  slug: string | null;
  logoObjectKey: string | null;
  logoFileName: string | null;
  logoMimeType: string | null;
  websiteUrl: string | null;
  businessType: string | null;
  legalStructure: string | null;
  registrationCountry: string | null;
  hqCountry: string | null;
  hqRegion: string | null;
  registrationNumber: string | null;
  foundedYear: number | null;
  employeeCount: string | null;
  businessAddress: string | null;
  description: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  languages: string[];
  primaryServices: string[];
  secondaryServices: string[];
  customServiceCategories: string[];
  industriesServed: string[];
  technicalSkills: string[];
  deliveryCapacity: string | null;
  remoteAvailable: boolean;
  onsiteAvailable: boolean;
  geographicCoverage: string[];
  preferredContractMin: number | null;
  preferredContractMax: number | null;
  preferredContractCurrency: string;
  supportedProjectTypes: string[];
  onboardingStatus: "draft" | "completed";
  onboardingStep: OnboardingStepNumber;
  completedSteps: OnboardingStepNumber[];
  skippedSteps: OnboardingStepNumber[];
  profileVersion: number;
  onboardingCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CapabilityCategory =
  | "capability"
  | "primary_service"
  | "secondary_service"
  | "custom_category"
  | "skill"
  | "certification"
  | "registration"
  | "insurance"
  | "other";

export interface CompanyCapabilityItem {
  id: string;
  companyId: string;
  name: string;
  category: CapabilityCategory;
  serviceTier: string | null;
  customCategory: string | null;
  issuer: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  evidenceNote: string | null;
  verified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyExperienceItem {
  id: string;
  companyId: string;
  projectTitle: string;
  clientName: string | null;
  sector: string | null;
  industry: string | null;
  location: string | null;
  contractValue: number | null;
  contractCurrency: string;
  valueConfidential: boolean;
  startDate: string | null;
  completionDate: string | null;
  deliveryYear: number | null;
  summary: string | null;
  technologies: string[];
  servicesDelivered: string[];
  portfolioUrl: string | null;
  supportingDocumentId: string | null;
  referenceAvailable: boolean;
  referenceContactName: string | null;
  referenceContactEmail: string | null;
  referenceContactRole: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyDocumentItem {
  id: string;
  companyId: string;
  uploadedByUserId: string;
  title: string;
  docType: CompanyDocumentCategory;
  customCategory: string | null;
  fileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  hasStoredFile: boolean;
  issueDate: string | null;
  expirationDate: string | null;
  verificationStatus: "unverified";
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyTeamMemberItem {
  id: string;
  companyId: string;
  recordKind: "personnel" | "workspace_member";
  hasWorkspaceAccess: boolean;
  fullName: string;
  professionalRole: string;
  email: string | null;
  expertise: string[];
  yearsExperience: number | null;
  qualifications: string[];
  certifications: string[];
  languages: string[];
  bio: string | null;
  portfolioUrl: string | null;
  cvDocumentId: string | null;
  cvFileName: string | null;
  cvMimeType: string | null;
  hasCvFile: boolean;
  photoFileName: string | null;
  photoMimeType: string | null;
  hasPhotoFile: boolean;
  role: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileCompletenessCheck {
  id: string;
  step: OnboardingStepNumber;
  label: string;
  completed: boolean;
  detail: string;
}

export interface ProfileCompletenessReport {
  percentage: number;
  completedCount: number;
  totalCount: number;
  checks: ProfileCompletenessCheck[];
}

export interface CompanyWorkspaceBundle {
  company: CompanyProfileData | null;
  capabilities: CompanyCapabilityItem[];
  experience: CompanyExperienceItem[];
  documents: CompanyDocumentItem[];
  personnel: CompanyTeamMemberItem[];
  completeness: ProfileCompletenessReport;
}

export interface AnalysisProfileSnapshot {
  companyId: string | null;
  companyName: string;
  registrationCountry: string | null;
  hqRegion: string | null;
  profileVersion: number;
  evaluationVersion: number;
  isConfigured: boolean;
  languages: string[];
  capabilitiesCount: number;
  experienceCount: number;
  verifiedReferencesCount: number;
  documentsCount: number;
  personnelCount: number;
}
