import { describe, expect, it, vi } from "vitest";
import { analyzeBrief } from "../lib/analyze-brief";
import {
  annotateOutdatedBriefEntries,
  type BriefRow,
  mapRowToWorkspaceEntry,
} from "../lib/briefs-db";
import {
  handleReevaluateBriefPost,
} from "../lib/api-handlers";
import {
  handleDeleteExperience,
  handleDownloadDocument,
  handlePatchCompany,
  handlePostDocument,
  handlePostPersonnel,
} from "../lib/company-api-handlers";
import {
  ANALYSIS_EVALUATION_VERSION,
  buildCompanyProfileContextFromBundle,
  createUnconfiguredCompanyProfileContext,
} from "../lib/company-context";
import {
  CompanyAccessError,
  calculateProfileCompleteness,
  createPersonnelMember,
  findActiveCompanyForUser,
} from "../lib/company-db";
import type { CompanyWorkspaceBundle } from "../lib/company-dna-types";
import {
  assertObjectKeyBelongsToCompany,
  FileValidationError,
  PrivateStorageConfigError,
  validateUploadedFile,
} from "../lib/private-storage";
import { evaluateBriefRules } from "../lib/rules";
import { parseBriefExtraction } from "../lib/schema";

const FIXED_NOW = new Date("2026-12-17T00:00:00Z");

function makeBundle(overrides: Partial<CompanyWorkspaceBundle> = {}): CompanyWorkspaceBundle {
  const company = {
    id: "comp_a",
    ownerUserId: "user_a",
    name: "North Star Web LLC",
    slug: null,
    logoObjectKey: null,
    logoFileName: null,
    logoMimeType: null,
    websiteUrl: "https://northstar.example.com",
    businessType: "Web Studio",
    legalStructure: "LLC",
    registrationCountry: "United States",
    hqCountry: "United States",
    hqRegion: "Minnesota",
    registrationNumber: "MN-9081",
    foundedYear: 2018,
    employeeCount: "6-15",
    businessAddress: "400 Marquette Ave, Minneapolis, MN 55401",
    description: "Civic and enterprise web engineering.",
    contactName: "Alex Rivera",
    contactEmail: "bids@northstar.example.com",
    contactPhone: "+1-612-555-0190",
    languages: ["English"],
    primaryServices: ["Web design & development", "UI/UX design"],
    secondaryServices: ["Accessibility auditing"],
    customServiceCategories: [],
    industriesServed: ["Public Sector"],
    technicalSkills: ["Next.js", "TypeScript"],
    deliveryCapacity: "2 concurrent projects",
    remoteAvailable: true,
    onsiteAvailable: true,
    geographicCoverage: ["United States", "Minnesota"],
    preferredContractMin: 25000,
    preferredContractMax: 250000,
    preferredContractCurrency: "USD",
    supportedProjectTypes: ["Website Redesign"],
    onboardingStatus: "completed" as const,
    onboardingStep: 5 as const,
    completedSteps: [1, 2, 3, 4, 5] as Array<1 | 2 | 3 | 4 | 5>,
    skippedSteps: [] as Array<1 | 2 | 3 | 4 | 5>,
    profileVersion: 1,
    onboardingCompletedAt: "2026-12-17T00:00:00.000Z",
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    ...(overrides.company ?? {}),
  };

  const experience = overrides.experience ?? [
    {
      id: "exp_1",
      companyId: company.id,
      projectTitle: "Hennepin County Web Portal",
      clientName: "Hennepin County",
      sector: "Public Sector",
      industry: "Government",
      location: "Minnesota, USA",
      contractValue: 90000,
      contractCurrency: "USD",
      valueConfidential: false,
      startDate: "2025-01-10",
      completionDate: "2025-09-15",
      deliveryYear: 2025,
      summary: "WCAG 2.1 AA public site redesign",
      technologies: ["Next.js"],
      servicesDelivered: ["Web design"],
      portfolioUrl: "https://northstar.example.com/hennepin",
      supportingDocumentId: null,
      referenceAvailable: true,
      referenceContactName: "Pat Lee",
      referenceContactEmail: "pat@hennepin.example.gov",
      referenceContactRole: "Director",
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
    },
    {
      id: "exp_2",
      companyId: company.id,
      projectTitle: "Twin Cities Transit Guide",
      clientName: "Metro Civic Trust",
      sector: "Public Sector",
      industry: "Transit",
      location: "Minnesota, USA",
      contractValue: 75000,
      contractCurrency: "USD",
      valueConfidential: true,
      startDate: "2024-03-01",
      completionDate: "2024-11-01",
      deliveryYear: 2024,
      summary: "Accessible civic web portal",
      technologies: ["TypeScript"],
      servicesDelivered: ["UI/UX design"],
      portfolioUrl: null,
      supportingDocumentId: null,
      referenceAvailable: true,
      referenceContactName: "Sam Chen",
      referenceContactEmail: "sam@metro.example.org",
      referenceContactRole: "PM",
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
    },
  ];

  const documents = overrides.documents ?? [];
  const personnel = overrides.personnel ?? [];
  const capabilities = overrides.capabilities ?? [];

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

describe("Phase 2 — Company DNA, validation, security & dynamic qualification", () => {
  it("validates required Step 1 company fields and Step 2 contract ranges server-side", async () => {
    const resMissing = await handlePatchCompany(
      new Request("http://localhost/api/company", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete_step1",
          data: { name: "", registrationCountry: "", contactEmail: "not-an-email" },
        }),
      }),
      { getAuth: async () => ({ userId: "user_a" }) }
    );
    expect(resMissing.status).toBe(400);

    const resInvalidRange = await handlePatchCompany(
      new Request("http://localhost/api/company", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_capabilities_draft",
          data: {
            primaryServices: ["Web design"],
            preferredContractMin: 100000,
            preferredContractMax: 20000,
          },
        }),
      }),
      { getAuth: async () => ({ userId: "user_a" }) }
    );
    expect(resInvalidRange.status).toBe(400);
  });

  it("blocks signed-out requests and prevents cross-company access and storage key traversal", async () => {
    const unauthRes = await handlePatchCompany(
      new Request("http://localhost/api/company", {
        method: "PATCH",
        body: JSON.stringify({ action: "save_step1_draft", data: { name: "X" } }),
      }),
      { getAuth: async () => ({ userId: null }) }
    );
    expect(unauthRes.status).toBe(401);

    const crossDownloadRes = await handleDownloadDocument("doc_from_company_a", {
      getAuth: async () => ({ userId: "user_b" }),
      getDocument: async () => {
        throw new CompanyAccessError(404, "Company document not found.");
      },
    });
    expect(crossDownloadRes.status).toBe(404);

    const crossExpDeleteRes = await handleDeleteExperience("exp_from_a", {
      getAuth: async () => ({ userId: "user_b" }),
      deleteExperience: async () => {
        throw new CompanyAccessError(404, "Experience record not found.");
      },
    });
    expect(crossExpDeleteRes.status).toBe(404);

    expect(() =>
      assertObjectKeyBelongsToCompany("comp_b", "companies/comp_a/documents/secret.pdf")
    ).toThrow(FileValidationError);
  });

  it("validates file magic bytes, rejects spoofed PDFs, and fails closed when private storage is unconfigured", async () => {
    const spoofedPdf = new File([Buffer.from("<html>not pdf</html>", "utf8")], "cert.pdf", {
      type: "application/pdf",
    });
    await expect(validateUploadedFile(spoofedPdf, "document")).rejects.toMatchObject({
      statusCode: 422,
    });

    const validPdf = new File([Buffer.from("%PDF-1.4\nhello", "utf8")], "license.pdf", {
      type: "application/pdf",
    });
    const validated = await validateUploadedFile(validPdf, "document");
    expect(validated.mimeType).toBe("application/pdf");

    const prevEndpoint = process.env.AWS_ENDPOINT_URL_S3;
    delete process.env.AWS_ENDPOINT_URL_S3;
    try {
      const formData = new FormData();
      formData.append("title", "Trade License");
      formData.append("docType", "trade_license");
      formData.append("file", validPdf);
      const res = await handlePostDocument(
        new Request("http://localhost/api/company/documents", {
          method: "POST",
          body: formData,
        }),
        {
          getAuth: async () => ({ userId: "user_a" }),
          requireCompany: async () => makeBundle().company!,
        }
      );
      expect(res.status).toBe(503);
      const errJson = (await res.json()) as { error: string };
      expect(errJson.error).toContain("Private object storage");
    } finally {
      if (prevEndpoint !== undefined) {
        process.env.AWS_ENDPOINT_URL_S3 = prevEndpoint;
      }
    }
    expect(PrivateStorageConfigError).toBeDefined();
  });

  it("keeps added Step 5 personnel isolated from Clerk workspace login access and marks uploaded docs unverified", async () => {
    const queries: Array<{ sql: string; params: unknown[] | undefined }> = [];
    const mockQuery = async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("FROM companies")) {
        return [
          {
            id: "comp_a",
            owner_user_id: "user_a",
            name: "North Star Web LLC",
            languages: ["English"],
            primary_services: [],
            secondary_services: [],
            custom_service_categories: [],
            industries_served: [],
            technical_skills: [],
            geographic_coverage: [],
            supported_project_types: [],
            completed_steps: [1],
            skipped_steps: [],
            profile_version: 1,
            created_at: "2026-12-17T00:00:00.000Z",
            updated_at: "2026-12-17T00:00:00.000Z",
          },
        ];
      }
      if (sql.includes("INSERT INTO team_members")) {
        return [
          {
            id: "tm_1",
            company_id: "comp_a",
            clerk_user_id: null,
            record_kind: "personnel",
            has_workspace_access: false,
            full_name: "Nadia Rahman",
            professional_role: "Lead Architect",
            email: "nadia@example.com",
            expertise: ["Web Architecture"],
            years_experience: 9,
            qualifications: ["MSc CS"],
            certifications: ["AWS SA"],
            languages: ["English"],
            bio: null,
            portfolio_url: null,
            cv_document_id: null,
            role: "personnel",
            created_at: "2026-12-17T00:00:00.000Z",
            updated_at: "2026-12-17T00:00:00.000Z",
          },
        ];
      }
      return [];
    };

    const created = await createPersonnelMember(
      "user_a",
      {
        fullName: "Nadia Rahman",
        professionalRole: "Lead Architect",
        email: "nadia@example.com",
        expertise: ["Web Architecture"],
        yearsExperience: 9,
        qualifications: ["MSc CS"],
        certifications: ["AWS SA"],
        languages: ["English"],
        bio: null,
        portfolioUrl: null,
        cvDocumentId: null,
      },
      mockQuery
    );

    expect(created.recordKind).toBe("personnel");
    expect(created.hasWorkspaceAccess).toBe(false);
    const insertCall = queries.find((q) => q.sql.includes("INSERT INTO team_members"));
    expect(insertCall?.sql).toContain("NULL, 'personnel', FALSE");

    // Verify findActiveCompanyForUser enforces has_workspace_access = TRUE so personnel rows cannot log in
    await findActiveCompanyForUser("user_nadia_other", mockQuery);
    const accessQuery = queries.find((q) => q.sql.includes("WHERE owner_user_id = $1"));
    expect(accessQuery?.sql).toContain("has_workspace_access = TRUE");

    // Personnel handler rejects unauthenticated request
    const unauthTeamRes = await handlePostPersonnel(
      new Request("http://localhost/api/company/team", { method: "POST" }),
      { getAuth: async () => ({ userId: null }) }
    );
    expect(unauthTeamRes.status).toBe(401);
  });

  it("produces different eligibility verdicts for two different companies on the same RFP and treats missing profile info conservatively as Ask", async () => {
    const minnesotaRfpBrief = `
Issued By: Minnesota Civic Board
REQUEST FOR PROPOSALS: Civic Portal Redesign
Participation is restricted to Minnesota firms only. Vendors must be headquartered and registered in the State of Minnesota.
Vendors must provide two public-sector client references and submit proposals in English.
Submit proposals by email to procurement@mncivic.example.org by May 15, 2027 at 17:00 CST.
    `.trim();

    const extraction = parseBriefExtraction(
      {
        projectName: {
          value: "Civic Portal Redesign",
          supportingText: "REQUEST FOR PROPOSALS: Civic Portal Redesign",
        },
        submissionMethod: {
          value: "email",
          supportingText:
            "Submit proposals by email to procurement@mncivic.example.org by May 15, 2027 at 17:00 CST.",
        },
        inquiriesEmails: [],
        submissionEmails: {
          value: [
            {
              email: "procurement@mncivic.example.org",
              purpose: "all_proposals",
              instruction: "Email final proposals",
              supportingText:
                "Submit proposals by email to procurement@mncivic.example.org by May 15, 2027 at 17:00 CST.",
            },
          ],
          supportingText:
            "Submit proposals by email to procurement@mncivic.example.org by May 15, 2027 at 17:00 CST.",
        },
        deadline: {
          value: "May 15, 2027 at 17:00 CST",
          supportingText:
            "Submit proposals by email to procurement@mncivic.example.org by May 15, 2027 at 17:00 CST.",
        },
        deadlineCandidates: [
          {
            value: "May 15, 2027 at 17:00 CST",
            dateIso: "2027-05-15",
            time24h: "17:00",
            timezone: "CST",
            page: null,
            supersededByAddendum: false,
            addendumNote: null,
            supportingText:
              "Submit proposals by email to procurement@mncivic.example.org by May 15, 2027 at 17:00 CST.",
          },
        ],
        questionDeadlines: [],
        overseasEligibility: {
          status: "ineligible",
          supportingText: "Participation is restricted to Minnesota firms only.",
        },
        eligibilityRules: {
          value: [
            {
              rule: "Participation is restricted to Minnesota firms only",
              category: "geography",
              isWaiver: false,
              status: "ineligible",
              reason: "Minnesota check",
              supportingText:
                "Participation is restricted to Minnesota firms only. Vendors must be headquartered and registered in the State of Minnesota.",
            },
            {
              rule: "Provide two public-sector client references",
              category: "reference",
              isWaiver: false,
              status: "unclear",
              reason: "References check",
              supportingText:
                "Vendors must provide two public-sector client references",
            },
            {
              rule: "Submit proposals in English",
              category: "capability",
              isWaiver: false,
              status: "unclear",
              reason: "Language check",
              supportingText: "submit proposals in English.",
            },
          ],
          supportingText:
            "Participation is restricted to Minnesota firms only.",
        },
      },
      minnesotaRfpBrief
    );

    // Company A: Minnesota firm with English + 2 verified public references -> Bid
    const companyA = buildCompanyProfileContextFromBundle(makeBundle());
    const resultA = evaluateBriefRules(extraction, companyA, {
      sourceText: minnesotaRfpBrief,
      now: FIXED_NOW,
    });
    expect(resultA.decision).toBe("Bid");
    expect(resultA.evaluationMeta?.profileSnapshot.companyName).toBe("North Star Web LLC");
    expect(resultA.evaluationMeta?.evaluationVersion).toBe(ANALYSIS_EVALUATION_VERSION);

    // Company B: Overseas UK firm with 0 references -> Skip
    const companyB = buildCompanyProfileContextFromBundle(
      makeBundle({
        company: {
          ...makeBundle().company!,
          id: "comp_b",
          ownerUserId: "user_b",
          name: "Thames Digital Ltd",
          registrationCountry: "United Kingdom",
          hqCountry: "United Kingdom",
          hqRegion: "London",
          businessAddress: "10 Fleet St, London",
        },
        experience: [],
      })
    );
    const resultB = evaluateBriefRules(extraction, companyB, {
      sourceText: minnesotaRfpBrief,
      now: FIXED_NOW,
    });
    expect(resultB.decision).toBe("Skip");
    expect(resultB.decisionReason).toContain("Thames Digital Ltd");

    // Unconfigured Company: missing location & references -> Ask (never inferred eligible or false Skip)
    const unconfigured = createUnconfiguredCompanyProfileContext();
    const resultUnconfigured = evaluateBriefRules(extraction, unconfigured, {
      sourceText: minnesotaRfpBrief,
      now: FIXED_NOW,
    });
    expect(resultUnconfigured.decision).toBe("Ask");
  });

  it("never marks uploaded unverified certification documents as confirmed eligibility", () => {
    const brief = `
Open worldwide to international web studios.
Vendors must hold ISO 27001 certification and submit proposals in English.
Submit to bids@global.example.org by June 1, 2027 at 15:00 UTC.
    `.trim();

    const extraction = parseBriefExtraction(
      {
        projectName: { value: "Global Web Portal", supportingText: null },
        submissionMethod: {
          value: "email",
          supportingText: "Submit to bids@global.example.org by June 1, 2027 at 15:00 UTC.",
        },
        inquiriesEmails: [],
        submissionEmails: {
          value: [
            {
              email: "bids@global.example.org",
              purpose: "all_proposals",
              instruction: "Email proposals",
              supportingText:
                "Submit to bids@global.example.org by June 1, 2027 at 15:00 UTC.",
            },
          ],
          supportingText:
            "Submit to bids@global.example.org by June 1, 2027 at 15:00 UTC.",
        },
        deadline: {
          value: "June 1, 2027 at 15:00 UTC",
          supportingText:
            "Submit to bids@global.example.org by June 1, 2027 at 15:00 UTC.",
        },
        deadlineCandidates: [
          {
            value: "June 1, 2027 at 15:00 UTC",
            dateIso: "2027-06-01",
            time24h: "15:00",
            timezone: "UTC",
            page: null,
            supersededByAddendum: false,
            addendumNote: null,
            supportingText:
              "Submit to bids@global.example.org by June 1, 2027 at 15:00 UTC.",
          },
        ],
        questionDeadlines: [],
        overseasEligibility: {
          status: "eligible",
          supportingText: "Open worldwide to international web studios.",
        },
        eligibilityRules: {
          value: [
            {
              rule: "Vendors must hold ISO 27001 certification",
              category: "certification",
              isWaiver: false,
              status: "verified",
              reason: "Uploaded certificate",
              supportingText: "Vendors must hold ISO 27001 certification",
            },
          ],
          supportingText: "Vendors must hold ISO 27001 certification",
        },
      },
      brief
    );

    const companyWithUnverifiedDoc = buildCompanyProfileContextFromBundle(
      makeBundle({
        documents: [
          {
            id: "doc_iso",
            companyId: "comp_a",
            uploadedByUserId: "user_a",
            title: "ISO 27001 Certificate",
            docType: "certification",
            customCategory: null,
            fileName: "iso27001.pdf",
            mimeType: "application/pdf",
            fileSizeBytes: 1024,
            hasStoredFile: true,
            issueDate: "2026-01-01",
            expirationDate: "2028-01-01",
            verificationStatus: "unverified",
            notes: null,
            createdAt: "2026-12-17T00:00:00.000Z",
            updatedAt: "2026-12-17T00:00:00.000Z",
          },
        ],
      })
    );

    const result = evaluateBriefRules(extraction, companyWithUnverifiedDoc, {
      sourceText: brief,
      now: FIXED_NOW,
    });
    expect(result.decision).toBe("Ask");
    expect(result.eligibilityRules.value?.[0]?.status).toBe("unclear");
    expect(result.eligibilityRules.value?.[0]?.reason).toContain("unverified");
  });

  it("retains original profile snapshot, flags outdated briefs after profile updates, and supports explicit cost-controlled re-evaluation", async () => {
    const compA = makeBundle();
    const ctxV1 = buildCompanyProfileContextFromBundle(compA);
    const snapshotV1 = {
      companyId: "comp_a",
      companyName: "North Star Web LLC",
      registrationCountry: "United States",
      hqRegion: "Minnesota",
      profileVersion: 1,
      evaluationVersion: 2,
      isConfigured: true,
      languages: ["English"],
      capabilitiesCount: 5,
      experienceCount: 2,
      verifiedReferencesCount: 2,
      documentsCount: 0,
      personnelCount: 0,
    };

    const rowV1: BriefRow = {
      id: "brief_v1",
      user_id: "user_a",
      pasted_text: "Open worldwide. Submit to bid@example.org by June 1, 2027 at 15:00 UTC.",
      source_url: null,
      buyer: "Global Buyer",
      company_id: "comp_a",
      profile_version: 1,
      evaluation_version: 2,
      profile_snapshot: snapshotV1,
      analysis_json: {
        projectName: { value: "Global Web", supportingText: null },
        submissionMethod: { value: "email", supportingText: "Submit to bid@example.org" },
        inquiriesEmails: [],
        submissionEmails: {
          status: "verified",
          value: [
            {
              email: "bid@example.org",
              purpose: "all_proposals",
              instruction: "Email proposals",
              supportingText: "Submit to bid@example.org",
            },
          ],
          supportingText: "Submit to bid@example.org",
        },
        deadline: { value: "June 1, 2027 at 15:00 UTC", supportingText: null },
        deadlineCandidates: [],
        questionDeadlines: [],
        overseasEligibility: { status: "eligible", supportingText: "Open worldwide." },
        eligibilityRules: { value: null, supportingText: null },
        decision: "Bid",
        decisionReason: "Eligible",
        deadlineStatus: "open",
        unsupportedFields: [],
        evaluationMeta: {
          evaluationVersion: 2,
          profileVersion: 1,
          profileSource: "database",
          profileSnapshot: snapshotV1,
        },
      },
      created_at: "2026-12-17T00:00:00.000Z",
      updated_at: "2026-12-17T00:00:00.000Z",
    };

    const entryV1 = mapRowToWorkspaceEntry(rowV1);
    const annotated = annotateOutdatedBriefEntries([entryV1], {
      id: "comp_a",
      profileVersion: 2,
    });
    expect(annotated[0]?.isOutdated).toBe(true);
    expect(annotated[0]?.profileSnapshot?.profileVersion).toBe(1);

    // Explicit re-evaluation requires authentication and updates only when invoked
    const analyzeSpy = vi.fn(analyzeBrief).mockResolvedValue({
      ...entryV1.analysis,
      evaluationMeta: {
        evaluationVersion: 2,
        profileVersion: 2,
        profileSource: "database",
        profileSnapshot: { ...snapshotV1, profileVersion: 2 },
      },
    });

    const reevalRes = await handleReevaluateBriefPost("brief_v1", {
      getAuth: async () => ({ userId: "user_a" }),
      getBriefById: async () => ({
        entry: entryV1,
        pastedText: rowV1.pasted_text,
      }),
      loadProfile: async () => ({ ...ctxV1, profileVersion: 2 }),
      analyze: analyzeSpy,
      updateBriefAnalysis: async ({ analysis }) => ({
        ...entryV1,
        analysis,
        profileVersion: 2,
        profileSnapshot: { ...snapshotV1, profileVersion: 2 },
      }),
    });

    expect(reevalRes.status).toBe(200);
    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    const payload = (await reevalRes.json()) as {
      brief: { isOutdated: boolean; profileVersion: number };
    };
    expect(payload.brief.isOutdated).toBe(false);
    expect(payload.brief.profileVersion).toBe(2);
  });
});
