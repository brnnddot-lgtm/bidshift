import { neon } from "@neondatabase/serverless";
import { DatabaseConfigError, type QueryExecutor } from "./briefs-db";
import type {
  CapabilityCategory,
  CompanyCapabilityItem,
  CompanyDocumentCategory,
  CompanyDocumentItem,
  CompanyExperienceItem,
  CompanyProfileData,
  CompanyTeamMemberItem,
  CompanyWorkspaceBundle,
  OnboardingStepNumber,
  ProfileCompletenessCheck,
  ProfileCompletenessReport,
} from "./company-dna-types";

export class CompanyAccessError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "CompanyAccessError";
    this.statusCode = statusCode;
  }
}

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

function parseJsonArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function parseStepsArray(val: unknown): OnboardingStepNumber[] {
  const nums = parseJsonArray(val)
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5) as OnboardingStepNumber[];
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

function toIsoDate(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const str = String(val).trim();
  if (!str) return null;
  return str.slice(0, 10);
}

function mapCompanyRow(row: Record<string, unknown>): CompanyProfileData {
  const stepRaw = Number(row.onboarding_step ?? 1);
  const step = (
    stepRaw >= 1 && stepRaw <= 5 ? Math.trunc(stepRaw) : 1
  ) as OnboardingStepNumber;

  return {
    id: String(row.id),
    ownerUserId: String(row.owner_user_id),
    name: String(row.name ?? ""),
    slug: row.slug ? String(row.slug) : null,
    logoObjectKey: row.logo_object_key ? String(row.logo_object_key) : null,
    logoFileName: row.logo_file_name ? String(row.logo_file_name) : null,
    logoMimeType: row.logo_mime_type ? String(row.logo_mime_type) : null,
    websiteUrl: row.website_url ? String(row.website_url) : null,
    businessType: row.business_type ? String(row.business_type) : null,
    legalStructure: row.legal_structure ? String(row.legal_structure) : null,
    registrationCountry: row.registration_country
      ? String(row.registration_country)
      : row.hq_country
        ? String(row.hq_country)
        : null,
    hqCountry: row.hq_country ? String(row.hq_country) : null,
    hqRegion: row.hq_region ? String(row.hq_region) : null,
    registrationNumber: row.registration_number
      ? String(row.registration_number)
      : null,
    foundedYear:
      row.founded_year !== null && row.founded_year !== undefined
        ? Number(row.founded_year)
        : null,
    employeeCount: row.employee_count ? String(row.employee_count) : null,
    businessAddress: row.business_address ? String(row.business_address) : null,
    description: row.description ? String(row.description) : null,
    contactName: row.contact_name ? String(row.contact_name) : null,
    contactEmail: row.contact_email ? String(row.contact_email) : null,
    contactPhone: row.contact_phone ? String(row.contact_phone) : null,
    languages: parseJsonArray(row.languages),
    primaryServices: parseJsonArray(row.primary_services),
    secondaryServices: parseJsonArray(row.secondary_services),
    customServiceCategories: parseJsonArray(row.custom_service_categories),
    industriesServed: parseJsonArray(row.industries_served),
    technicalSkills: parseJsonArray(row.technical_skills),
    deliveryCapacity: row.delivery_capacity ? String(row.delivery_capacity) : null,
    remoteAvailable: row.remote_available === undefined ? true : Boolean(row.remote_available),
    onsiteAvailable: Boolean(row.onsite_available),
    geographicCoverage: parseJsonArray(row.geographic_coverage),
    preferredContractMin:
      row.preferred_contract_min !== null && row.preferred_contract_min !== undefined
        ? Number(row.preferred_contract_min)
        : null,
    preferredContractMax:
      row.preferred_contract_max !== null && row.preferred_contract_max !== undefined
        ? Number(row.preferred_contract_max)
        : null,
    preferredContractCurrency: row.preferred_contract_currency
      ? String(row.preferred_contract_currency)
      : "USD",
    supportedProjectTypes: parseJsonArray(row.supported_project_types),
    onboardingStatus:
      row.onboarding_status === "completed" ? "completed" : "draft",
    onboardingStep: step,
    completedSteps: parseStepsArray(row.completed_steps),
    skippedSteps: parseStepsArray(row.skipped_steps),
    profileVersion: Number(row.profile_version ?? 1),
    onboardingCompletedAt: row.onboarding_completed_at
      ? new Date(String(row.onboarding_completed_at)).toISOString()
      : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

function mapCapabilityRow(row: Record<string, unknown>): CompanyCapabilityItem {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    name: String(row.name),
    category: (row.category ? String(row.category) : "capability") as CapabilityCategory,
    serviceTier: row.service_tier ? String(row.service_tier) : null,
    customCategory: row.custom_category ? String(row.custom_category) : null,
    issuer: row.issuer ? String(row.issuer) : null,
    issuedAt: toIsoDate(row.issued_at),
    expiresAt: toIsoDate(row.expires_at),
    evidenceNote: row.evidence_note ? String(row.evidence_note) : null,
    verified: Boolean(row.verified),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: row.updated_at
      ? new Date(String(row.updated_at)).toISOString()
      : new Date(String(row.created_at)).toISOString(),
  };
}

function mapExperienceRow(row: Record<string, unknown>): CompanyExperienceItem {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    projectTitle: String(row.project_title),
    clientName: row.client_name ? String(row.client_name) : null,
    sector: row.sector ? String(row.sector) : null,
    industry: row.industry ? String(row.industry) : null,
    location: row.location ? String(row.location) : null,
    contractValue:
      row.contract_value !== null && row.contract_value !== undefined
        ? Number(row.contract_value)
        : null,
    contractCurrency: row.contract_currency ? String(row.contract_currency) : "USD",
    valueConfidential: Boolean(row.value_confidential),
    startDate: toIsoDate(row.start_date),
    completionDate: toIsoDate(row.completion_date),
    deliveryYear:
      row.delivery_year !== null && row.delivery_year !== undefined
        ? Number(row.delivery_year)
        : null,
    summary: row.summary ? String(row.summary) : null,
    technologies: parseJsonArray(row.technologies),
    servicesDelivered: parseJsonArray(row.services_delivered),
    portfolioUrl: row.portfolio_url ? String(row.portfolio_url) : null,
    supportingDocumentId: row.supporting_document_id
      ? String(row.supporting_document_id)
      : null,
    referenceAvailable: Boolean(row.reference_available),
    referenceContactName: row.reference_contact_name
      ? String(row.reference_contact_name)
      : null,
    referenceContactEmail: row.reference_contact_email
      ? String(row.reference_contact_email)
      : null,
    referenceContactRole: row.reference_contact_role
      ? String(row.reference_contact_role)
      : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: row.updated_at
      ? new Date(String(row.updated_at)).toISOString()
      : new Date(String(row.created_at)).toISOString(),
  };
}

function mapDocumentRow(row: Record<string, unknown>): CompanyDocumentItem {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    uploadedByUserId: String(row.uploaded_by_user_id),
    title: String(row.title),
    docType: (row.doc_type ? String(row.doc_type) : "custom") as CompanyDocumentCategory,
    customCategory: row.custom_category ? String(row.custom_category) : null,
    fileName: row.file_name ? String(row.file_name) : null,
    mimeType: row.mime_type ? String(row.mime_type) : null,
    fileSizeBytes:
      row.file_size_bytes !== null && row.file_size_bytes !== undefined
        ? Number(row.file_size_bytes)
        : null,
    hasStoredFile: Boolean(row.object_key),
    issueDate: toIsoDate(row.issue_date),
    expirationDate: toIsoDate(row.expiration_date),
    // Never mark independently verified unless an actual verification pipeline exists
    verificationStatus: "unverified",
    notes: row.notes ? String(row.notes) : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: row.updated_at
      ? new Date(String(row.updated_at)).toISOString()
      : new Date(String(row.created_at)).toISOString(),
  };
}

function mapPersonnelRow(row: Record<string, unknown>): CompanyTeamMemberItem {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    recordKind:
      row.record_kind === "workspace_member" ? "workspace_member" : "personnel",
    hasWorkspaceAccess: Boolean(row.has_workspace_access),
    fullName: row.full_name ? String(row.full_name) : String(row.email ?? "Team member"),
    professionalRole: row.professional_role
      ? String(row.professional_role)
      : String(row.role ?? "Specialist"),
    email: row.email ? String(row.email) : null,
    expertise: parseJsonArray(row.expertise),
    yearsExperience:
      row.years_experience !== null && row.years_experience !== undefined
        ? Number(row.years_experience)
        : null,
    qualifications: parseJsonArray(row.qualifications),
    certifications: parseJsonArray(row.certifications),
    languages: parseJsonArray(row.languages),
    bio: row.bio ? String(row.bio) : null,
    portfolioUrl: row.portfolio_url ? String(row.portfolio_url) : null,
    cvDocumentId: row.cv_document_id ? String(row.cv_document_id) : null,
    cvFileName: row.cv_file_name ? String(row.cv_file_name) : null,
    cvMimeType: row.cv_mime_type ? String(row.cv_mime_type) : null,
    hasCvFile: Boolean(row.cv_object_key),
    photoFileName: row.photo_file_name ? String(row.photo_file_name) : null,
    photoMimeType: row.photo_mime_type ? String(row.photo_mime_type) : null,
    hasPhotoFile: Boolean(row.photo_object_key),
    role: String(row.role ?? "personnel"),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: row.updated_at
      ? new Date(String(row.updated_at)).toISOString()
      : new Date(String(row.created_at)).toISOString(),
  };
}

export function calculateProfileCompleteness(
  company: CompanyProfileData | null,
  experienceCount: number,
  documentsCount: number,
  personnelCount: number
): ProfileCompletenessReport {
  const checks: ProfileCompletenessCheck[] = [
    {
      id: "company-basics",
      step: 1,
      label: "Legal identity & registration",
      completed: Boolean(
        company?.name.trim() && (company.registrationCountry || company.hqCountry)
      ),
      detail: company?.name.trim()
        ? `${company.name}${company.registrationCountry ? ` · ${company.registrationCountry}` : ""}`
        : "Add company name and registration country",
    },
    {
      id: "company-contact-languages",
      step: 1,
      label: "Contact & working languages",
      completed: Boolean(
        company?.contactEmail && (company.languages?.length ?? 0) > 0
      ),
      detail:
        company?.contactEmail && (company.languages?.length ?? 0) > 0
          ? `${company.languages.join(", ")} · ${company.contactEmail}`
          : "Add primary email and supported languages",
    },
    {
      id: "capabilities-services",
      step: 2,
      label: "Services & technical capabilities",
      completed: Boolean(
        (company?.primaryServices.length ?? 0) > 0 ||
          (company?.technicalSkills.length ?? 0) > 0
      ),
      detail:
        (company?.primaryServices.length ?? 0) > 0
          ? `${company!.primaryServices.length} primary service(s)`
          : "Define core services and technical skills",
    },
    {
      id: "capabilities-delivery",
      step: 2,
      label: "Delivery mode & geographic coverage",
      completed: Boolean(
        company &&
          (company.geographicCoverage.length > 0 ||
            Boolean(company.deliveryCapacity)) &&
          (company.remoteAvailable || company.onsiteAvailable)
      ),
      detail:
        company && company.geographicCoverage.length > 0
          ? `${company.geographicCoverage.slice(0, 3).join(", ")}`
          : "Set delivery regions and capacity",
    },
    {
      id: "experience-records",
      step: 3,
      label: "Past project experience",
      completed: experienceCount > 0,
      detail:
        experienceCount > 0
          ? `${experienceCount} project record(s) saved`
          : "Add prior client projects and optional references",
    },
    {
      id: "documents-uploaded",
      step: 4,
      label: "Supporting compliance documents",
      completed: documentsCount > 0,
      detail:
        documentsCount > 0
          ? `${documentsCount} document(s) stored privately (unverified)`
          : "Upload registration, license, or tax files",
    },
    {
      id: "team-personnel",
      step: 5,
      label: "Key personnel & specialists",
      completed: personnelCount > 0,
      detail:
        personnelCount > 0
          ? `${personnelCount} team profile(s) recorded`
          : "Add specialists, qualifications, and CVs",
    },
  ];

  const completedCount = checks.filter((c) => c.completed).length;
  const totalCount = checks.length;
  const percentage = Math.round((completedCount / totalCount) * 100);

  return {
    percentage,
    completedCount,
    totalCount,
    checks,
  };
}

export async function findActiveCompanyForUser(
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyProfileData | null> {
  const ownerId = userId.trim();
  if (!ownerId) {
    throw new CompanyAccessError(401, "Signed-in userId is required.");
  }

  const rows = await query(
    `SELECT *
     FROM companies
     WHERE owner_user_id = $1
        OR id IN (
          SELECT company_id FROM team_members
          WHERE clerk_user_id = $1 AND has_workspace_access = TRUE
        )
     ORDER BY created_at ASC
     LIMIT 1`,
    [ownerId]
  );

  return rows[0] ? mapCompanyRow(rows[0]) : null;
}

export async function requireAuthorizedCompanyForUser(
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyProfileData> {
  const company = await findActiveCompanyForUser(userId, query);
  if (!company) {
    throw new CompanyAccessError(
      404,
      "No company profile found for your account. Complete Step 1 of onboarding first."
    );
  }
  return company;
}

export async function bumpCompanyProfileVersion(
  companyId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<number> {
  const rows = await query(
    `UPDATE companies
     SET profile_version = profile_version + 1,
         updated_at = NOW()
     WHERE id = $1
     RETURNING profile_version`,
    [companyId]
  );
  return Number(rows[0]?.profile_version ?? 1);
}

export async function getCompanyWorkspaceBundle(
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyWorkspaceBundle> {
  const company = await findActiveCompanyForUser(userId, query);
  if (!company) {
    return {
      company: null,
      capabilities: [],
      experience: [],
      documents: [],
      personnel: [],
      completeness: calculateProfileCompleteness(null, 0, 0, 0),
    };
  }

  const [capRows, expRows, docRows, teamRows] = await Promise.all([
    query(
      `SELECT * FROM company_capabilities WHERE company_id = $1 ORDER BY created_at ASC`,
      [company.id]
    ),
    query(
      `SELECT * FROM company_experience WHERE company_id = $1 ORDER BY created_at DESC`,
      [company.id]
    ),
    query(
      `SELECT * FROM company_documents WHERE company_id = $1 ORDER BY created_at DESC`,
      [company.id]
    ),
    query(
      `SELECT * FROM team_members
       WHERE company_id = $1 AND record_kind = 'personnel'
       ORDER BY created_at ASC`,
      [company.id]
    ),
  ]);

  const capabilities = capRows.map(mapCapabilityRow);
  const experience = expRows.map(mapExperienceRow);
  const documents = docRows.map(mapDocumentRow);
  const personnel = teamRows.map(mapPersonnelRow);

  return {
    company,
    capabilities,
    experience,
    documents,
    personnel,
    completeness: calculateProfileCompleteness(
      company,
      experience.length,
      documents.length,
      personnel.length
    ),
  };
}

function mergeStepArrays(
  completed: OnboardingStepNumber[],
  skipped: OnboardingStepNumber[],
  targetStep: OnboardingStepNumber,
  outcome: "complete" | "skip" | "keep"
): {
  completedSteps: OnboardingStepNumber[];
  skippedSteps: OnboardingStepNumber[];
} {
  const compSet = new Set(completed);
  const skipSet = new Set(skipped);
  if (outcome === "complete") {
    compSet.add(targetStep);
    skipSet.delete(targetStep);
  } else if (outcome === "skip") {
    skipSet.add(targetStep);
  }
  return {
    completedSteps: Array.from(compSet).sort((a, b) => a - b),
    skippedSteps: Array.from(skipSet).sort((a, b) => a - b),
  };
}

export async function saveCompanyStep1(
  userId: string,
  input: {
    name?: string | null;
    websiteUrl?: string | null;
    businessType?: string | null;
    legalStructure?: string | null;
    registrationCountry?: string | null;
    hqRegion?: string | null;
    registrationNumber?: string | null;
    foundedYear?: number | null;
    employeeCount?: string | null;
    businessAddress?: string | null;
    description?: string | null;
    contactName?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    languages?: string[];
  },
  mode: "draft" | "complete",
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyProfileData> {
  const existing = await findActiveCompanyForUser(userId, query);
  const nextName = input.name?.trim() || existing?.name || "Untitled Company";
  const languages = input.languages ?? existing?.languages ?? [];

  if (!existing) {
    const id = `comp_${crypto.randomUUID()}`;
    const completedSteps = mode === "complete" ? [1] : [];
    const nextOnboardingStep = mode === "complete" ? 2 : 1;

    const rows = await query(
      `INSERT INTO companies (
        id, owner_user_id, name, website_url, business_type, legal_structure,
        registration_country, hq_country, hq_region, registration_number,
        founded_year, employee_count, business_address, description,
        contact_name, contact_email, contact_phone, languages,
        onboarding_status, onboarding_step, completed_steps, profile_version
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $7, $8, $9,
        $10, $11, $12, $13,
        $14, $15, $16, $17::jsonb,
        'draft', $18, $19::jsonb, 1
      )
      RETURNING *`,
      [
        id,
        userId,
        nextName,
        input.websiteUrl ?? null,
        input.businessType ?? null,
        input.legalStructure ?? null,
        input.registrationCountry ?? null,
        input.hqRegion ?? null,
        input.registrationNumber ?? null,
        input.foundedYear ?? null,
        input.employeeCount ?? null,
        input.businessAddress ?? null,
        input.description ?? null,
        input.contactName ?? null,
        input.contactEmail ?? null,
        input.contactPhone ?? null,
        JSON.stringify(languages),
        nextOnboardingStep,
        JSON.stringify(completedSteps),
      ]
    );

    return mapCompanyRow(rows[0]);
  }

  const { completedSteps, skippedSteps } = mergeStepArrays(
    existing.completedSteps,
    existing.skippedSteps,
    1,
    mode === "complete" ? "complete" : "keep"
  );
  const nextStep =
    mode === "complete" && existing.onboardingStep < 2
      ? 2
      : existing.onboardingStep;

  const rows = await query(
    `UPDATE companies
     SET name = $2,
         website_url = $3,
         business_type = $4,
         legal_structure = $5,
         registration_country = $6,
         hq_country = $6,
         hq_region = $7,
         registration_number = $8,
         founded_year = $9,
         employee_count = $10,
         business_address = $11,
         description = $12,
         contact_name = $13,
         contact_email = $14,
         contact_phone = $15,
         languages = $16::jsonb,
         completed_steps = $17::jsonb,
         skipped_steps = $18::jsonb,
         onboarding_step = $19,
         profile_version = profile_version + 1,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      existing.id,
      nextName,
      input.websiteUrl ?? null,
      input.businessType ?? null,
      input.legalStructure ?? null,
      input.registrationCountry ?? null,
      input.hqRegion ?? null,
      input.registrationNumber ?? null,
      input.foundedYear ?? null,
      input.employeeCount ?? null,
      input.businessAddress ?? null,
      input.description ?? null,
      input.contactName ?? null,
      input.contactEmail ?? null,
      input.contactPhone ?? null,
      JSON.stringify(languages),
      JSON.stringify(completedSteps),
      JSON.stringify(skippedSteps),
      nextStep,
    ]
  );

  return mapCompanyRow(rows[0]);
}

export async function updateCompanyLogo(
  userId: string,
  logo: {
    objectKey: string | null;
    fileName: string | null;
    mimeType: string | null;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{ company: CompanyProfileData; previousLogoKey: string | null }> {
  const existing = await findActiveCompanyForUser(userId, query);
  const company =
    existing ??
    (await saveCompanyStep1(
      userId,
      { name: "Untitled Company" },
      "draft",
      query
    ));

  const rows = await query(
    `UPDATE companies
     SET logo_object_key = $2,
         logo_file_name = $3,
         logo_mime_type = $4,
         profile_version = profile_version + 1,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [company.id, logo.objectKey, logo.fileName, logo.mimeType]
  );

  return {
    company: mapCompanyRow(rows[0]),
    previousLogoKey: company.logoObjectKey,
  };
}

export async function saveCompanyCapabilitiesStep(
  userId: string,
  input: {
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
  },
  mode: "draft" | "complete",
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyProfileData> {
  const existing = await requireAuthorizedCompanyForUser(userId, query);
  const { completedSteps, skippedSteps } = mergeStepArrays(
    existing.completedSteps,
    existing.skippedSteps,
    2,
    mode === "complete" ? "complete" : "keep"
  );
  const nextStep =
    mode === "complete" && existing.onboardingStep < 3
      ? 3
      : existing.onboardingStep;

  const rows = await query(
    `UPDATE companies
     SET primary_services = $2::jsonb,
         secondary_services = $3::jsonb,
         custom_service_categories = $4::jsonb,
         industries_served = $5::jsonb,
         technical_skills = $6::jsonb,
         delivery_capacity = $7,
         remote_available = $8,
         onsite_available = $9,
         geographic_coverage = $10::jsonb,
         preferred_contract_min = $11,
         preferred_contract_max = $12,
         preferred_contract_currency = $13,
         supported_project_types = $14::jsonb,
         completed_steps = $15::jsonb,
         skipped_steps = $16::jsonb,
         onboarding_step = $17,
         profile_version = profile_version + 1,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      existing.id,
      JSON.stringify(input.primaryServices),
      JSON.stringify(input.secondaryServices),
      JSON.stringify(input.customServiceCategories),
      JSON.stringify(input.industriesServed),
      JSON.stringify(input.technicalSkills),
      input.deliveryCapacity,
      input.remoteAvailable,
      input.onsiteAvailable,
      JSON.stringify(input.geographicCoverage),
      input.preferredContractMin,
      input.preferredContractMax,
      input.preferredContractCurrency,
      JSON.stringify(input.supportedProjectTypes),
      JSON.stringify(completedSteps),
      JSON.stringify(skippedSteps),
      nextStep,
    ]
  );

  return mapCompanyRow(rows[0]);
}

export async function updateOnboardingState(
  userId: string,
  opts: {
    action:
      | "skip_step"
      | "complete_step"
      | "set_step"
      | "complete_onboarding"
      | "reopen_onboarding";
    step: OnboardingStepNumber;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyProfileData> {
  const existing = await requireAuthorizedCompanyForUser(userId, query);
  const nextOutcome =
    opts.action === "skip_step"
      ? "skip"
      : opts.action === "complete_step"
        ? "complete"
        : "keep";

  const { completedSteps, skippedSteps } = mergeStepArrays(
    existing.completedSteps,
    existing.skippedSteps,
    opts.step,
    nextOutcome
  );

  const nextStatus =
    opts.action === "complete_onboarding"
      ? "completed"
      : opts.action === "reopen_onboarding"
        ? "draft"
        : existing.onboardingStatus;

  const targetStep =
    opts.action === "skip_step" || opts.action === "complete_step"
      ? (Math.min(5, opts.step + 1) as OnboardingStepNumber)
      : opts.step;

  const rows = await query(
    `UPDATE companies
     SET onboarding_status = $2,
         onboarding_step = $3,
         completed_steps = $4::jsonb,
         skipped_steps = $5::jsonb,
         onboarding_completed_at = CASE WHEN $2 = 'completed' AND onboarding_completed_at IS NULL THEN NOW() ELSE onboarding_completed_at END,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      existing.id,
      nextStatus,
      targetStep,
      JSON.stringify(completedSteps),
      JSON.stringify(skippedSteps),
    ]
  );

  return mapCompanyRow(rows[0]);
}

export async function createCapabilityItem(
  userId: string,
  input: {
    name: string;
    category: CapabilityCategory;
    serviceTier?: string | null;
    customCategory?: string | null;
    issuer?: string | null;
    issuedAt?: string | null;
    expiresAt?: string | null;
    evidenceNote?: string | null;
    verified?: boolean;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyCapabilityItem> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const id = `cap_${crypto.randomUUID()}`;
  // Guardrail: never allow unverified user-supplied claims on credentials to self-verify
  const verifiedValue =
    input.category === "certification" ||
    input.category === "registration" ||
    input.category === "insurance"
      ? false
      : Boolean(input.verified);

  const rows = await query(
    `INSERT INTO company_capabilities (
      id, company_id, name, category, service_tier, custom_category,
      issuer, issued_at, expires_at, evidence_note, verified
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    RETURNING *`,
    [
      id,
      company.id,
      input.name,
      input.category,
      input.serviceTier ?? null,
      input.customCategory ?? null,
      input.issuer ?? null,
      input.issuedAt ?? null,
      input.expiresAt ?? null,
      input.evidenceNote ?? null,
      verifiedValue,
    ]
  );

  await bumpCompanyProfileVersion(company.id, query);
  return mapCapabilityRow(rows[0]);
}

export async function deleteCapabilityItem(
  userId: string,
  capabilityId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<void> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const rows = await query(
    `DELETE FROM company_capabilities
     WHERE id = $1 AND company_id = $2
     RETURNING id`,
    [capabilityId, company.id]
  );
  if (!rows[0]) {
    throw new CompanyAccessError(404, "Capability record not found.");
  }
  await bumpCompanyProfileVersion(company.id, query);
}

export async function createExperienceItem(
  userId: string,
  input: {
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
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyExperienceItem> {
  const company = await requireAuthorizedCompanyForUser(userId, query);

  if (input.supportingDocumentId) {
    const docCheck = await query(
      `SELECT id FROM company_documents WHERE id = $1 AND company_id = $2`,
      [input.supportingDocumentId, company.id]
    );
    if (!docCheck[0]) {
      throw new CompanyAccessError(
        403,
        "Referenced supporting document does not belong to your company."
      );
    }
  }

  const derivedYear =
    input.deliveryYear ??
    (input.completionDate ? Number(input.completionDate.slice(0, 4)) : null);

  const id = `exp_${crypto.randomUUID()}`;
  const rows = await query(
    `INSERT INTO company_experience (
      id, company_id, project_title, client_name, sector, industry, location,
      contract_value, contract_currency, value_confidential,
      start_date, completion_date, delivery_year, summary,
      technologies, services_delivered, portfolio_url, supporting_document_id,
      reference_available, reference_contact_name, reference_contact_email, reference_contact_role
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10,
      $11, $12, $13, $14,
      $15::jsonb, $16::jsonb, $17, $18,
      $19, $20, $21, $22
    )
    RETURNING *`,
    [
      id,
      company.id,
      input.projectTitle,
      input.clientName,
      input.sector,
      input.industry,
      input.location,
      input.contractValue,
      input.contractCurrency,
      input.valueConfidential,
      input.startDate,
      input.completionDate,
      derivedYear,
      input.summary,
      JSON.stringify(input.technologies),
      JSON.stringify(input.servicesDelivered),
      input.portfolioUrl,
      input.supportingDocumentId,
      input.referenceAvailable,
      input.referenceContactName,
      input.referenceContactEmail,
      input.referenceContactRole,
    ]
  );

  const { completedSteps, skippedSteps } = mergeStepArrays(
    company.completedSteps,
    company.skippedSteps,
    3,
    "complete"
  );
  await query(
    `UPDATE companies
     SET completed_steps = $2::jsonb,
         skipped_steps = $3::jsonb,
         profile_version = profile_version + 1,
         updated_at = NOW()
     WHERE id = $1`,
    [company.id, JSON.stringify(completedSteps), JSON.stringify(skippedSteps)]
  );

  return mapExperienceRow(rows[0]);
}

export async function updateExperienceItem(
  userId: string,
  experienceId: string,
  input: Parameters<typeof createExperienceItem>[1],
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyExperienceItem> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const derivedYear =
    input.deliveryYear ??
    (input.completionDate ? Number(input.completionDate.slice(0, 4)) : null);

  if (input.supportingDocumentId) {
    const docCheck = await query(
      `SELECT id FROM company_documents WHERE id = $1 AND company_id = $2`,
      [input.supportingDocumentId, company.id]
    );
    if (!docCheck[0]) {
      throw new CompanyAccessError(
        403,
        "Referenced supporting document does not belong to your company."
      );
    }
  }

  const rows = await query(
    `UPDATE company_experience
     SET project_title = $3,
         client_name = $4,
         sector = $5,
         industry = $6,
         location = $7,
         contract_value = $8,
         contract_currency = $9,
         value_confidential = $10,
         start_date = $11,
         completion_date = $12,
         delivery_year = $13,
         summary = $14,
         technologies = $15::jsonb,
         services_delivered = $16::jsonb,
         portfolio_url = $17,
         supporting_document_id = $18,
         reference_available = $19,
         reference_contact_name = $20,
         reference_contact_email = $21,
         reference_contact_role = $22,
         updated_at = NOW()
     WHERE id = $1 AND company_id = $2
     RETURNING *`,
    [
      experienceId,
      company.id,
      input.projectTitle,
      input.clientName,
      input.sector,
      input.industry,
      input.location,
      input.contractValue,
      input.contractCurrency,
      input.valueConfidential,
      input.startDate,
      input.completionDate,
      derivedYear,
      input.summary,
      JSON.stringify(input.technologies),
      JSON.stringify(input.servicesDelivered),
      input.portfolioUrl,
      input.supportingDocumentId,
      input.referenceAvailable,
      input.referenceContactName,
      input.referenceContactEmail,
      input.referenceContactRole,
    ]
  );

  if (!rows[0]) {
    throw new CompanyAccessError(404, "Experience record not found.");
  }

  await bumpCompanyProfileVersion(company.id, query);
  return mapExperienceRow(rows[0]);
}

export async function deleteExperienceItem(
  userId: string,
  experienceId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<void> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const rows = await query(
    `DELETE FROM company_experience
     WHERE id = $1 AND company_id = $2
     RETURNING id`,
    [experienceId, company.id]
  );
  if (!rows[0]) {
    throw new CompanyAccessError(404, "Experience record not found.");
  }
  await bumpCompanyProfileVersion(company.id, query);
}

export async function createDocumentRecord(
  userId: string,
  input: {
    title: string;
    docType: CompanyDocumentCategory;
    customCategory: string | null;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    storageBucket: string;
    objectKey: string;
    issueDate: string | null;
    expirationDate: string | null;
    notes: string | null;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyDocumentItem> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const id = `doc_${crypto.randomUUID()}`;

  const rows = await query(
    `INSERT INTO company_documents (
      id, company_id, uploaded_by_user_id, title, doc_type, custom_category,
      file_name, mime_type, file_size_bytes, storage_bucket, object_key,
      issue_date, expiration_date, verification_status, notes
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10, $11,
      $12, $13, 'unverified', $14
    )
    RETURNING *`,
    [
      id,
      company.id,
      userId,
      input.title,
      input.docType,
      input.customCategory,
      input.fileName,
      input.mimeType,
      input.fileSizeBytes,
      input.storageBucket,
      input.objectKey,
      input.issueDate,
      input.expirationDate,
      input.notes,
    ]
  );

  const { completedSteps, skippedSteps } = mergeStepArrays(
    company.completedSteps,
    company.skippedSteps,
    4,
    "complete"
  );
  await query(
    `UPDATE companies
     SET completed_steps = $2::jsonb,
         skipped_steps = $3::jsonb,
         profile_version = profile_version + 1,
         updated_at = NOW()
     WHERE id = $1`,
    [company.id, JSON.stringify(completedSteps), JSON.stringify(skippedSteps)]
  );

  return mapDocumentRow(rows[0]);
}

export async function getDocumentWithStorageForUser(
  userId: string,
  documentId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{
  document: CompanyDocumentItem;
  companyId: string;
  objectKey: string | null;
  storageBucket: string | null;
}> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const rows = await query(
    `SELECT * FROM company_documents WHERE id = $1 AND company_id = $2`,
    [documentId, company.id]
  );
  if (!rows[0]) {
    throw new CompanyAccessError(404, "Company document not found.");
  }
  return {
    document: mapDocumentRow(rows[0]),
    companyId: company.id,
    objectKey: rows[0].object_key ? String(rows[0].object_key) : null,
    storageBucket: rows[0].storage_bucket ? String(rows[0].storage_bucket) : null,
  };
}

export async function updateDocumentRecord(
  userId: string,
  documentId: string,
  input: {
    title?: string;
    docType?: CompanyDocumentCategory;
    customCategory?: string | null;
    issueDate?: string | null;
    expirationDate?: string | null;
    notes?: string | null;
    fileName?: string;
    mimeType?: string;
    fileSizeBytes?: number;
    storageBucket?: string;
    objectKey?: string;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{ document: CompanyDocumentItem; previousObjectKey: string | null }> {
  const existing = await getDocumentWithStorageForUser(userId, documentId, query);
  const rows = await query(
    `UPDATE company_documents
     SET title = COALESCE($3, title),
         doc_type = COALESCE($4, doc_type),
         custom_category = $5,
         issue_date = $6,
         expiration_date = $7,
         notes = $8,
         file_name = COALESCE($9, file_name),
         mime_type = COALESCE($10, mime_type),
         file_size_bytes = COALESCE($11, file_size_bytes),
         storage_bucket = COALESCE($12, storage_bucket),
         object_key = COALESCE($13, object_key),
         verification_status = 'unverified',
         updated_at = NOW()
     WHERE id = $1 AND company_id = $2
     RETURNING *`,
    [
      documentId,
      existing.companyId,
      input.title ?? null,
      input.docType ?? null,
      input.customCategory === undefined
        ? existing.document.customCategory
        : input.customCategory,
      input.issueDate === undefined
        ? existing.document.issueDate
        : input.issueDate,
      input.expirationDate === undefined
        ? existing.document.expirationDate
        : input.expirationDate,
      input.notes === undefined ? existing.document.notes : input.notes,
      input.fileName ?? null,
      input.mimeType ?? null,
      input.fileSizeBytes ?? null,
      input.storageBucket ?? null,
      input.objectKey ?? null,
    ]
  );

  await bumpCompanyProfileVersion(existing.companyId, query);
  return {
    document: mapDocumentRow(rows[0]),
    previousObjectKey:
      input.objectKey && existing.objectKey && input.objectKey !== existing.objectKey
        ? existing.objectKey
        : null,
  };
}

export async function deleteDocumentRecord(
  userId: string,
  documentId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{ deletedObjectKey: string | null }> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const rows = await query(
    `DELETE FROM company_documents
     WHERE id = $1 AND company_id = $2
     RETURNING object_key`,
    [documentId, company.id]
  );
  if (!rows[0]) {
    throw new CompanyAccessError(404, "Company document not found.");
  }
  await bumpCompanyProfileVersion(company.id, query);
  return {
    deletedObjectKey: rows[0].object_key ? String(rows[0].object_key) : null,
  };
}

export async function createPersonnelMember(
  userId: string,
  input: {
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
    cvObjectKey?: string | null;
    cvFileName?: string | null;
    cvMimeType?: string | null;
    photoObjectKey?: string | null;
    photoFileName?: string | null;
    photoMimeType?: string | null;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<CompanyTeamMemberItem> {
  const company = await requireAuthorizedCompanyForUser(userId, query);

  if (input.cvDocumentId) {
    const docCheck = await query(
      `SELECT id FROM company_documents WHERE id = $1 AND company_id = $2`,
      [input.cvDocumentId, company.id]
    );
    if (!docCheck[0]) {
      throw new CompanyAccessError(
        403,
        "Referenced CV document does not belong to your company."
      );
    }
  }

  const id = `tm_${crypto.randomUUID()}`;
  // Security guardrail: personnel records NEVER grant authenticated workspace access (clerk_user_id = NULL, has_workspace_access = FALSE)
  const rows = await query(
    `INSERT INTO team_members (
      id, company_id, clerk_user_id, record_kind, has_workspace_access,
      full_name, professional_role, email, role,
      expertise, years_experience, qualifications, certifications, languages,
      bio, portfolio_url, cv_document_id,
      cv_object_key, cv_file_name, cv_mime_type,
      photo_object_key, photo_file_name, photo_mime_type
    ) VALUES (
      $1, $2, NULL, 'personnel', FALSE,
      $3, $4, $5, 'personnel',
      $6::jsonb, $7, $8::jsonb, $9::jsonb, $10::jsonb,
      $11, $12, $13,
      $14, $15, $16,
      $17, $18, $19
    )
    RETURNING *`,
    [
      id,
      company.id,
      input.fullName,
      input.professionalRole,
      input.email,
      JSON.stringify(input.expertise),
      input.yearsExperience,
      JSON.stringify(input.qualifications),
      JSON.stringify(input.certifications),
      JSON.stringify(input.languages),
      input.bio,
      input.portfolioUrl,
      input.cvDocumentId,
      input.cvObjectKey ?? null,
      input.cvFileName ?? null,
      input.cvMimeType ?? null,
      input.photoObjectKey ?? null,
      input.photoFileName ?? null,
      input.photoMimeType ?? null,
    ]
  );

  const { completedSteps, skippedSteps } = mergeStepArrays(
    company.completedSteps,
    company.skippedSteps,
    5,
    "complete"
  );
  await query(
    `UPDATE companies
     SET completed_steps = $2::jsonb,
         skipped_steps = $3::jsonb,
         profile_version = profile_version + 1,
         updated_at = NOW()
     WHERE id = $1`,
    [company.id, JSON.stringify(completedSteps), JSON.stringify(skippedSteps)]
  );

  return mapPersonnelRow(rows[0]);
}

export async function updatePersonnelMember(
  userId: string,
  memberId: string,
  input: Parameters<typeof createPersonnelMember>[1],
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{
  member: CompanyTeamMemberItem;
  replacedKeys: string[];
}> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const existingRows = await query(
    `SELECT * FROM team_members
     WHERE id = $1 AND company_id = $2 AND record_kind = 'personnel'`,
    [memberId, company.id]
  );
  if (!existingRows[0]) {
    throw new CompanyAccessError(404, "Team member record not found.");
  }

  const rows = await query(
    `UPDATE team_members
     SET full_name = $3,
         professional_role = $4,
         email = $5,
         expertise = $6::jsonb,
         years_experience = $7,
         qualifications = $8::jsonb,
         certifications = $9::jsonb,
         languages = $10::jsonb,
         bio = $11,
         portfolio_url = $12,
         cv_document_id = $13,
         cv_object_key = COALESCE($14, cv_object_key),
         cv_file_name = COALESCE($15, cv_file_name),
         cv_mime_type = COALESCE($16, cv_mime_type),
         photo_object_key = COALESCE($17, photo_object_key),
         photo_file_name = COALESCE($18, photo_file_name),
         photo_mime_type = COALESCE($19, photo_mime_type),
         has_workspace_access = FALSE,
         clerk_user_id = NULL,
         updated_at = NOW()
     WHERE id = $1 AND company_id = $2 AND record_kind = 'personnel'
     RETURNING *`,
    [
      memberId,
      company.id,
      input.fullName,
      input.professionalRole,
      input.email,
      JSON.stringify(input.expertise),
      input.yearsExperience,
      JSON.stringify(input.qualifications),
      JSON.stringify(input.certifications),
      JSON.stringify(input.languages),
      input.bio,
      input.portfolioUrl,
      input.cvDocumentId,
      input.cvObjectKey ?? null,
      input.cvFileName ?? null,
      input.cvMimeType ?? null,
      input.photoObjectKey ?? null,
      input.photoFileName ?? null,
      input.photoMimeType ?? null,
    ]
  );

  const replacedKeys: string[] = [];
  if (input.cvObjectKey && existingRows[0].cv_object_key) {
    replacedKeys.push(String(existingRows[0].cv_object_key));
  }
  if (input.photoObjectKey && existingRows[0].photo_object_key) {
    replacedKeys.push(String(existingRows[0].photo_object_key));
  }

  await bumpCompanyProfileVersion(company.id, query);
  return { member: mapPersonnelRow(rows[0]), replacedKeys };
}

export async function deletePersonnelMember(
  userId: string,
  memberId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{ deletedObjectKeys: string[] }> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const rows = await query(
    `DELETE FROM team_members
     WHERE id = $1 AND company_id = $2 AND record_kind = 'personnel'
     RETURNING cv_object_key, photo_object_key`,
    [memberId, company.id]
  );
  if (!rows[0]) {
    throw new CompanyAccessError(404, "Team member record not found.");
  }
  await bumpCompanyProfileVersion(company.id, query);

  const deletedObjectKeys: string[] = [];
  if (rows[0].cv_object_key) deletedObjectKeys.push(String(rows[0].cv_object_key));
  if (rows[0].photo_object_key) deletedObjectKeys.push(String(rows[0].photo_object_key));
  return { deletedObjectKeys };
}

export async function getPersonnelAssetForUser(
  userId: string,
  memberId: string,
  assetKind: "cv" | "photo",
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{
  companyId: string;
  objectKey: string;
  fileName: string;
  mimeType: string;
}> {
  const company = await requireAuthorizedCompanyForUser(userId, query);
  const rows = await query(
    `SELECT cv_object_key, cv_file_name, cv_mime_type,
            photo_object_key, photo_file_name, photo_mime_type
     FROM team_members
     WHERE id = $1 AND company_id = $2 AND record_kind = 'personnel'`,
    [memberId, company.id]
  );
  if (!rows[0]) {
    throw new CompanyAccessError(404, "Team member record not found.");
  }

  const objectKey =
    assetKind === "cv" ? rows[0].cv_object_key : rows[0].photo_object_key;
  const fileName =
    assetKind === "cv" ? rows[0].cv_file_name : rows[0].photo_file_name;
  const mimeType =
    assetKind === "cv" ? rows[0].cv_mime_type : rows[0].photo_mime_type;

  if (!objectKey) {
    throw new CompanyAccessError(404, `No ${assetKind} file attached.`);
  }

  return {
    companyId: company.id,
    objectKey: String(objectKey),
    fileName: fileName ? String(fileName) : `${assetKind}.bin`,
    mimeType: mimeType ? String(mimeType) : "application/octet-stream",
  };
}
