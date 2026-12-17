import { describe, expect, it, vi } from "vitest";
import type { QueryExecutor } from "../lib/briefs-db";
import {
  ANALYSIS_EVALUATION_VERSION,
  buildCompanyProfileContextFromBundle,
  type CompanyProfileContext,
} from "../lib/company-context";
import type { CompanyWorkspaceBundle } from "../lib/company-dna-types";
import { runDurableAnalysisWorkflow } from "../lib/intelligence/analyzer-workflow";
import {
  BudgetExceededError,
  GLOBAL_LIVE_TEST_MAX_USD,
  estimateModelCallCostUsd,
  getUserAiBudgetStatus,
  reserveAiBudgetSlot,
} from "../lib/intelligence/cost-protection";
import {
  fetchExternalDocumentSafely,
  retrieveAndProcessOpportunityDocuments,
  type ProcurementDocumentRecord,
} from "../lib/intelligence/document-intelligence";
import { verifyAndEvaluateRequirements } from "../lib/intelligence/requirement-extractor";
import { classifyOpportunityTaxonomy } from "../lib/intelligence/taxonomy";
import { normalizeUkContractsFinderRelease } from "../lib/radar/adapters/uk-contracts-finder";
import { normalizeWorldBankNotice } from "../lib/radar/adapters/world-bank";
import { matchOpportunityToCompany } from "../lib/radar/matching";
import {
  computeCanonicalGroupKey,
  extractAmendmentNote,
} from "../lib/radar/normalize";
import { reconcileCrossRevisionDuplicates } from "../lib/radar/radar-db";
import type { DiscoveredOpportunityRecord } from "../lib/radar/types";
import {
  ExternalUrlValidationError,
  resolveAndAssertSafePublicAddresses,
} from "../lib/radar/url-safety";

function makeNorthStarBundle(): {
  profile: CompanyProfileContext;
  bundle: CompanyWorkspaceBundle;
} {
  const bundle: CompanyWorkspaceBundle = {
    company: {
      id: "comp_northstar",
      ownerUserId: "user_ns",
      name: "North Star Web LLC",
      slug: "north-star-web-llc",
      websiteUrl: "https://northstarweb.example.com",
      businessType: "Agency",
      legalStructure: "LLC",
      registrationCountry: "United States",
      hqCountry: "United States",
      hqRegion: "Minnesota",
      registrationNumber: "MN-90812",
      foundedYear: 2023,
      employeeCount: "1-10",
      businessAddress: "400 Marquette Ave, Minneapolis, MN 55401",
      description: "Web design and Next.js digital agency",
      contactName: "Nadia Rahman",
      contactEmail: "bids@northstarweb.example.com",
      contactPhone: null,
      languages: ["English"],
      logoObjectKey: null,
      logoFileName: null,
      logoMimeType: null,
      primaryServices: ["Web design & development"],
      secondaryServices: [],
      customServiceCategories: [],
      industriesServed: ["Public Sector"],
      technicalSkills: ["Next.js"],
      deliveryCapacity: "1-2 concurrent web builds",
      remoteAvailable: true,
      onsiteAvailable: false,
      geographicCoverage: ["United States"],
      preferredContractMin: 25000,
      preferredContractMax: 150000,
      preferredContractCurrency: "USD",
      supportedProjectTypes: ["Public websites"],
      onboardingStatus: "completed",
      onboardingStep: 5,
      completedSteps: [1, 2, 3, 4, 5],
      skippedSteps: [],
      onboardingCompletedAt: "2026-12-17T02:00:00Z",
      profileVersion: 5,
      createdAt: "2026-12-17T02:00:00Z",
      updatedAt: "2026-12-17T02:00:00Z",
    },
    capabilities: [],
    experience: [
      {
        id: "exp_hennepin",
        companyId: "comp_northstar",
        projectTitle: "Hennepin Civic Accessibility Portal",
        clientName: "Hennepin County Civic Office",
        sector: null,
        industry: null,
        location: "Minnesota",
        contractValue: 95000,
        contractCurrency: "USD",
        valueConfidential: false,
        startDate: null,
        completionDate: null,
        deliveryYear: null,
        summary: null,
        technologies: [],
        servicesDelivered: [],
        portfolioUrl: null,
        supportingDocumentId: null,
        referenceAvailable: false,
        referenceContactName: null,
        referenceContactEmail: null,
        referenceContactRole: null,
        createdAt: "2026-12-17T02:05:31Z",
        updatedAt: "2026-12-17T02:05:31Z",
      },
    ],
    documents: [
      {
        id: "doc_reg",
        companyId: "comp_northstar",
        uploadedByUserId: "user_ns",
        title: "Minnesota Business Registration",
        docType: "company_registration",
        customCategory: null,
        fileName: "mn-reg.pdf",
        mimeType: "application/pdf",
        fileSizeBytes: 51200,
        hasStoredFile: true,
        issueDate: "2024-02-01",
        expirationDate: "2028-02-01",
        verificationStatus: "unverified",
        notes: null,
        createdAt: "2026-12-17T02:05:00Z",
        updatedAt: "2026-12-17T02:05:00Z",
      },
      {
        id: "doc_iso_unverified",
        companyId: "comp_northstar",
        uploadedByUserId: "user_ns",
        title: "ISO 27001 Certificate Upload",
        docType: "certification",
        customCategory: null,
        fileName: "iso27001.pdf",
        mimeType: "application/pdf",
        fileSizeBytes: 42000,
        hasStoredFile: true,
        issueDate: "2025-01-01",
        expirationDate: "2028-01-01",
        verificationStatus: "unverified",
        notes: null,
        createdAt: "2026-12-17T02:06:00Z",
        updatedAt: "2026-12-17T02:06:00Z",
      },
    ],
    personnel: [],
    completeness: {
      completedCount: 6,
      totalCount: 7,
      percentage: 86,
      checks: [],
    },
  };

  return {
    bundle,
    profile: buildCompanyProfileContextFromBundle(bundle),
  };
}

function makeOpp(
  overrides: Partial<DiscoveredOpportunityRecord> = {}
): DiscoveredOpportunityRecord {
  return {
    id: "opp_base",
    sourceId: "uk_contracts_finder",
    externalId: "ocds-base",
    externalReference: "REF-1",
    title: "Municipal Website Redesign",
    buyerOrganization: "Town of Del Norte",
    description: "Design and build accessible municipal website.",
    serviceCategory: "Website design",
    normalizedServiceCategory: "Website development",
    procurementScopeType: "website_and_cms",
    procurementMethod: "Open tender",
    taxonomyConfidence: "high",
    taxonomySignals: [],
    canonicalGroupKey: "uk_contracts_finder::town of del norte::municipal website redesign",
    supersededByOpportunityId: null,
    revisionHistory: [],
    cpvCodes: ["72413000"],
    country: "United States",
    deliveryLocation: "Colorado, United States",
    language: "English",
    publishedAt: "2026-11-23T10:00:00Z",
    submissionDeadlineAt: "2026-12-28T23:59:00Z",
    deadlineTimezone: "UTC",
    deadlineDisplay: "2026-12-28",
    isExpired: false,
    contractValueMin: 50000,
    contractValueMax: 90000,
    contractCurrency: "USD",
    eligibilityRestrictions: [],
    internationalEligible: true,
    noticeUrl: "https://www.delnortecolorado.com/rfp.pdf",
    documents: [],
    contactEmail: null,
    submissionRoute: "Email or mail",
    sourceMetadata: {},
    contentHash: "hash_opp",
    lastSyncedAt: "2026-12-17T12:00:00Z",
    createdAt: "2026-12-17T12:00:00Z",
    updatedAt: "2026-12-17T12:00:00Z",
    ...overrides,
  };
}

describe("Phase 4B — Live Validation Regression & Quality Suite", () => {
  it("distinguishes custom software development from software licenses, hardware purchases, and individual consultants", () => {
    const licenseNotice = normalizeUkContractsFinderRelease({
      ocid: "ocds-b5fd17-e0c028a0-17a9-4dc3-8da7-b8f095b56aca",
      id: "rev1",
      buyer: { name: "Food Standards Agency" },
      tender: {
        title: "Reprocurement - ServiceNow Licenses",
        description:
          "provision of ServiceNow reseller services, comprising ServiceNow software subscription licences and associated licence management services",
        classification: { id: "48000000", description: "Software package and information systems" },
        procurementMethod: "selective",
        tenderPeriod: { endDate: "2026-12-21T15:00:00Z" },
      },
    });
    expect(licenseNotice?.normalizedServiceCategory).toBe("Other industries");
    expect(licenseNotice?.procurementScopeType).toBe("software_license");

    const hardwareNotice = normalizeUkContractsFinderRelease({
      ocid: "ocds-b5fd17-822525df-48d1-4aa3-8fab-780dc15f22d4",
      id: "rev1",
      buyer: { name: "The Police and Crime Commissioner for Sussex" },
      tender: {
        title: "Physical Domain Controller Servers",
        description:
          "This is a purchase for new hardware for new Physical Domain Controller Servers - the old hardware support contract expired.",
        classification: { id: "48822000", description: "Computer servers" },
        procurementMethod: "selective",
        tenderPeriod: { endDate: "2026-12-17T13:30:00Z" },
      },
    });
    expect(hardwareNotice?.normalizedServiceCategory).toBe("Other industries");
    expect(hardwareNotice?.procurementScopeType).toBe("hardware_purchase");

    const individualNotice = normalizeWorldBankNotice({
      id: "OP00487613",
      notice_type: "Request for Expression of Interest",
      procurement_method_name: "Individual Consultant Selection",
      procurement_method_code: "INDV",
      bid_reference_no: "LB-MOF-574558-CS-INDV",
      bid_description:
        "Recruitment of an individual IT and digital learning technical advisor for IT assessment and LMS implementation.",
      notice_text:
        "This REOI is for an individual consultant. The qualifications and experience of the individual applicant will be evaluated; corporate experience of a consulting firm is not a substitute.",
      submission_deadline_date: "2027-01-05T15:00:00Z",
    });
    expect(individualNotice?.normalizedServiceCategory).toBe("IT consultancy");
    expect(individualNotice?.procurementScopeType).toBe("individual_consultant");

    const customBuild = classifyOpportunityTaxonomy({
      sourceId: "uk_contracts_finder",
      title: "NEET Model Design and Build: Python microsimulation web platform",
      description:
        "Seek an experienced partner for custom software development and bespoke Python model design and build with documentation.",
      cpvCodes: ["72212000"],
    });
    expect(customBuild.normalizedServiceCategory).toBe("Software development");
    expect(customBuild.procurementScopeType).toBe("custom_software_development");

    const crmSaas = classifyOpportunityTaxonomy({
      sourceId: "uk_contracts_finder",
      title: "CA18812 - Customer Relationship Management Platform (CRM)",
      description:
        "Appoint a software provider to deliver a modern configurable CRM solution providing software licences, implementation and ongoing support.",
      cpvCodes: ["48445000"],
    });
    expect(crmSaas.normalizedServiceCategory).toBe("Software development");
    expect(crmSaas.procurementScopeType).toBe("software_implementation");
  });

  it("resolves cross-revision duplicates (Teesside University) and preserves amendment history on latest record", async () => {
    const key1 = computeCanonicalGroupKey({
      sourceId: "uk_contracts_finder",
      buyerOrganization: "Teesside University",
      title: "GB-Middlesbrough: Curriculum Management System",
    });
    const key2 = computeCanonicalGroupKey({
      sourceId: "uk_contracts_finder",
      buyerOrganization: "Teesside University",
      title: "GB-Middlesbrough: Curriculum Management System",
    });
    expect(key1).toBe(key2);

    const rows = [
      {
        id: "opp_teesside_old",
        canonical_group_key: key1,
        external_id: "ocds-b5fd17-37bf07e8-baee-4859-a645-531ee61b17e7",
        external_reference: "BIP1092009759",
        description: "Teesside University requires a CMS cloud-based system...",
        published_at: "2026-12-03T14:50:03.000Z",
        submission_deadline_at: "2027-01-15T17:00:00.000Z",
        deadline_display: "2027-01-15 · 17:00 UTC",
        is_expired: false,
        notice_url: "https://www.contractsfinder.service.gov.uk/Notice/632a0d86",
        updated_at: "2026-12-03T14:50:03.000Z",
        superseded_by_opportunity_id: null as string | null,
        revision_history_json: "[]",
      },
      {
        id: "opp_teesside_new",
        canonical_group_key: key2,
        external_id: "ocds-b5fd17-d6c1e2d7-3c40-46df-a74d-c8894fafe219",
        external_reference: "BIP1092431475",
        description:
          "NOTE: This notice was updated on 07 December 2026 for the following reason: ACCESS CODE - A6944YXN62 (Teesside University requires a CMS cloud-based system...)",
        published_at: "2026-12-07T12:20:02.000Z",
        submission_deadline_at: "2027-01-22T17:00:00.000Z",
        deadline_display: "2027-01-22 · 17:00 UTC",
        is_expired: false,
        notice_url: "https://www.contractsfinder.service.gov.uk/Notice/1e581237",
        updated_at: "2026-12-07T12:20:02.000Z",
        superseded_by_opportunity_id: null as string | null,
        revision_history_json: "[]",
      },
    ];

    expect(extractAmendmentNote(rows[1]!.description)).toContain(
      "ACCESS CODE - A6944YXN62"
    );

    const mockQuery: QueryExecutor = async (rawSql, params = []) => {
      const sql = rawSql.replace(/\s+/g, " ").trim();
      if (sql.includes("SELECT canonical_group_key FROM discovered_opportunities")) {
        return [{ canonical_group_key: key1 }];
      }
      if (sql.includes("SELECT id, external_id, external_reference")) {
        return [rows[1]!, rows[0]!];
      }
      if (sql.includes("SET superseded_by_opportunity_id = NULL")) {
        const w = rows.find((r) => r.id === params[0])!;
        w.superseded_by_opportunity_id = null;
        w.revision_history_json = String(params[1]);
        return [];
      }
      if (sql.includes("SET superseded_by_opportunity_id = $1")) {
        const ids = params[2] as string[];
        for (const r of rows) {
          if (ids.includes(r.id)) {
            r.superseded_by_opportunity_id = String(params[0]);
            r.revision_history_json = String(params[1]);
          }
        }
        return [];
      }
      return [];
    };

    const res = await reconcileCrossRevisionDuplicates(mockQuery);
    expect(res.groupsResolved).toBe(1);
    expect(res.supersededMarked).toBe(1);
    expect(rows[1]!.superseded_by_opportunity_id).toBeNull();
    expect(rows[0]!.superseded_by_opportunity_id).toBe("opp_teesside_new");
    const parsedHistory = JSON.parse(rows[1]!.revision_history_json) as Array<{
      opportunityId: string;
      isLatest: boolean;
      updateNote: string | null;
    }>;
    expect(parsedHistory).toHaveLength(2);
    expect(parsedHistory[0]!.opportunityId).toBe("opp_teesside_new");
    expect(parsedHistory[0]!.isLatest).toBe(true);
    expect(parsedHistory[1]!.opportunityId).toBe("opp_teesside_old");
    expect(parsedHistory[1]!.isLatest).toBe(false);
  });

  it("enforces decision safety: expired blocks Bid, individual consultant warns firm, unverified upload is not verified cert, and incomplete experience tenure is not matched", () => {
    const { profile, bundle } = makeNorthStarBundle();

    // User-uploaded ISO 27001 PDF with verificationStatus: 'unverified' must NEVER be treated as verified
    expect(profile.verifiedCertifications).toEqual([]);
    expect(profile.unverifiedCredentials.some((c) => c.includes("ISO 27001"))).toBe(
      true
    );

    const doc: ProcurementDocumentRecord = {
      id: "doc_1",
      discoveredOpportunityId: "opp_base",
      ownerUserId: "user_ns",
      sourceUrl: "https://example.gov/rfp.pdf",
      sourceDomain: "example.gov",
      title: "RFP",
      documentRole: "tor",
      mimeType: "application/pdf",
      byteSize: 2048,
      documentHash: "h1",
      textHash: "th1",
      totalPages: 1,
      isScanned: false,
      ocrProvider: null,
      extractionStatus: "extracted",
      extractionError: null,
      extractedText:
        "--- PAGE 1 ---\nProposer must have minimum 5 years of experience and hold ISO 27001 certification. At least three references must be provided.",
      pages: [
        {
          pageNumber: 1,
          text: "Proposer must have minimum 5 years of experience and hold ISO 27001 certification. At least three references must be provided.",
          nonWhitespaceChars: 110,
        },
      ],
      securityFlags: [],
      retrievedAt: new Date().toISOString(),
    };

    // North Star was founded in 2023 (~3 yrs) -> 5+ years requirement MUST FAIL, unverified ISO upload MUST NOT verify ISO 27001!
    const evalResult = verifyAndEvaluateRequirements({
      opportunity: makeOpp({ isExpired: false }),
      jobId: "job_safe_1",
      documents: [doc],
      candidates: [
        {
          category: "experience",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Minimum 5 years of experience",
          structuredCondition: {
            type: "years_experience",
            operator: "gte",
            expectedValue: 5,
            unit: "years",
            currency: null,
          },
          documentId: "doc_1",
          pageNumber: 1,
          supportingQuotation: "Proposer must have minimum 5 years of experience",
          isWaiver: false,
        },
        {
          category: "certification",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Hold ISO 27001 certification",
          structuredCondition: null,
          documentId: "doc_1",
          pageNumber: 1,
          supportingQuotation: "hold ISO 27001 certification",
          isWaiver: false,
        },
      ],
      profile,
      bundle,
    });
    expect(evalResult.decisionRecommendation).toBe("Skip");
    expect(evalResult.requirements[0]!.companyMatchingStatus).toBe("failed");
    expect(evalResult.requirements[1]!.companyMatchingStatus).toBe("missing_info");

    // Expired opportunity ALWAYS returns Skip even if single language requirement matches
    const expiredEval = verifyAndEvaluateRequirements({
      opportunity: makeOpp({ isExpired: true }),
      jobId: "job_exp_1",
      documents: [doc],
      candidates: [
        {
          category: "language",
          mandatoryClassification: "mandatory",
          originalRequirementText: "English required",
          structuredCondition: null,
          documentId: "doc_1",
          pageNumber: 1,
          supportingQuotation: "Proposer must have minimum 5 years of experience",
          isWaiver: false,
        },
      ],
      profile,
      bundle,
    });
    expect(expiredEval.decisionRecommendation).toBe("Skip");
    expect(expiredEval.overallEligibility).toBe("ineligible");

    // Individual Consultant listing cannot mark a corporate company likely_eligible
    const indvMatch = matchOpportunityToCompany(
      makeOpp({
        procurementScopeType: "individual_consultant",
        normalizedServiceCategory: "IT consultancy",
        isExpired: false,
      }),
      profile,
      bundle
    );
    expect(indvMatch.eligibilityStatus).toBe("likely_ineligible");
  });

  it("blocks DNS rebinding & validates global $2 test budget cap isolation from customer budget", async () => {
    await expect(
      resolveAndAssertSafePublicAddresses("rebind.attacker.example", async () => [
        { address: "169.254.169.254", family: 4 },
      ])
    ).rejects.toBeInstanceOf(ExternalUrlValidationError);

    await expect(
      fetchExternalDocumentSafely("https://rebind.attacker.example/rfp.pdf", {
        dnsLookup: async () => [{ address: "127.0.0.1", family: 4 }],
        fetchImpl: vi.fn() as unknown as typeof fetch,
      })
    ).rejects.toBeInstanceOf(ExternalUrlValidationError);

    // Live test spending ($1.999 spent in test) must block further live test calls at $2.00 cap
    // while keeping normal customer daily budget status completely separate!
    const logs: Array<Record<string, unknown>> = [
      {
        id: "ai_prev_test",
        user_id: "test_user",
        is_live_test: true,
        cache_hit: false,
        status: "completed",
        estimated_cost_usd: 1.999,
      },
    ];
    const mockQuery: QueryExecutor = async (rawSql, params = []) => {
      const s = rawSql.replace(/\s+/g, " ").trim();
      if (s.startsWith("WITH locked AS")) {
        const isLiveTest = Boolean(params[10]);
        const reserveAmt = Number(params[9]);
        const testSpend = logs
          .filter((l) => l.is_live_test && !l.cache_hit && l.status === "completed")
          .reduce((a, b) => a + Number(b.estimated_cost_usd), 0);
        if (isLiveTest && testSpend + reserveAmt > GLOBAL_LIVE_TEST_MAX_USD) {
          return [];
        }
        return [{ id: String(params[3]) }];
      }
      if (s.includes("FROM ai_live_test_budget")) {
        return [{ max_total: GLOBAL_LIVE_TEST_MAX_USD }];
      }
      if (s.includes("FROM ai_budget_policies")) {
        return [];
      }
      if (s.includes("FROM ai_usage_logs")) {
        if (s.includes("WHERE is_live_test = TRUE")) {
          return [
            {
              spent: 1.999,
              reserved: 0,
              completed_calls: 1,
              cache_hits: 0,
            },
          ];
        }
        // Customer query filters COALESCE(is_live_test, FALSE) = FALSE
        return [
          {
            daily_spend: 0,
            monthly_spend: 0,
            active_reserved: 0,
            calls_today: 0,
            calls_30d: 0,
            cache_hits_30d: 0,
          },
        ];
      }
      return [];
    };

    const customerStatus = await getUserAiBudgetStatus("test_user", mockQuery);
    expect(customerStatus.dailySpendUsd).toBe(0);
    expect(customerStatus.platformMaxDailyUsd).toBe(1.0);
    expect(customerStatus.isExceeded).toBe(false);

    await expect(
      reserveAiBudgetSlot(
        {
          userId: "test_user",
          contentHash: "c1",
          profileVersion: 5,
          providerModel: "google/gemini-2.5-flash-lite",
          reserveAmountUsd: 0.002,
          isLiveTest: true,
        },
        mockQuery
      )
    ).rejects.toBeInstanceOf(BudgetExceededError);
  });

  it("prevents duplicate OpenRouter charges if Inngest retries after completed usage or checkpointed candidates", async () => {
    const { profile, bundle } = makeNorthStarBundle();
    const opp = makeOpp({
      id: "opp_retry_guard",
      noticeUrl: "https://example.gov/open-rfp",
    });

    let llmCalls = 0;
    const jobs = new Map<string, Record<string, unknown>>([
      [
        "job_retry_2",
        {
          id: "job_retry_2",
          user_id: bundle.company!.ownerUserId,
          company_id: bundle.company!.id,
          discovered_opportunity_id: opp.id,
          brief_id: null,
          idempotency_key: "k_retry",
          inngest_event_id: null,
          profile_version: profile.profileVersion,
          document_bundle_hash: null,
          stage: "extracting_requirements",
          stage_label: "Extracting requirements",
          progress_percent: 55,
          attempt_count: 1,
          cancel_requested: false,
          cache_hit: false,
          total_documents: 0,
          processed_documents: 0,
          document_ids_json: [],
          raw_candidates_json: null,
          extracted_requirements_json: null,
          analysis_summary_json: null,
          estimated_cost_usd: 0.0007,
          provider_model: "google/gemini-2.5-flash-lite",
          error_message: null,
          started_at: new Date().toISOString(),
          completed_at: null,
          cancelled_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    ]);

    const mockQuery: QueryExecutor = async (rawSql, params = []) => {
      const s = rawSql.replace(/\s+/g, " ").trim();
      if (s.includes("FROM analysis_jobs") && s.includes("WHERE id = $1")) {
        const j = jobs.get(String(params[0]));
        return j && j.user_id === params[1] ? [j] : [];
      }
      if (s.includes("FROM ai_usage_logs") && s.includes("AND status = 'completed'")) {
        // Usage was already finalized in ledger even if candidate JSON missed checkpoint
        return [
          {
            id: "ai_done_once",
            estimated_cost_usd: 0.0007,
            provider_model: "google/gemini-2.5-flash-lite",
            prompt_tokens: 1500,
            completion_tokens: 300,
          },
        ];
      }
      if (s.includes("UPDATE analysis_jobs")) {
        const j = jobs.get(String(params[0]))!;
        j.stage = params[2];
        j.stage_label = params[3];
        j.progress_percent = params[4];
        if (params[14]) j.extracted_requirements_json = JSON.parse(String(params[14]));
        if (params[15]) j.analysis_summary_json = JSON.parse(String(params[15]));
        return [j];
      }
      return [];
    };

    const res = await runDurableAnalysisWorkflow(
      {
        jobId: "job_retry_2",
        userId: bundle.company!.ownerUserId,
        opportunityId: opp.id,
      },
      {
        query: mockQuery,
        getOpportunity: async () => opp,
        getBundle: async () => bundle,
        fetchImpl: vi.fn(
          async () =>
            new Response("<html><body><p>English proposal required.</p></body></html>", {
              status: 200,
              headers: { "content-type": "text/html" },
            })
        ) as unknown as typeof fetch,
        dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
        requirementExtractor: {
          modelId: "google/gemini-2.5-flash-lite",
          async extractRequirements() {
            llmCalls++;
            return {
              candidates: [],
              model: "google/gemini-2.5-flash-lite",
              promptTokens: 100,
              completionTokens: 50,
              estimatedCostUsd: estimateModelCallCostUsd({ promptTokens: 100, completionTokens: 50 }),
            };
          },
        },
        linkWorkspace: async () => undefined,
      }
    );

    expect(llmCalls).toBe(0);
    expect(res.stage).toBe("completed");
    expect(ANALYSIS_EVALUATION_VERSION).toBeGreaterThanOrEqual(4);
  });

  it("attaches official source listing record when buyer portal returns a thin SPA shell (<800 chars)", async () => {
    const opp = makeOpp({
      id: "opp_wb_spa",
      sourceId: "world_bank",
      title: "Lebanon MoF Individual IT & LMS Technical Advisor",
      noticeUrl: "https://projects.worldbank.org/en/projects-operations/procurement-detail/OP00487613",
      documents: [],
      isExpired: false,
    });
    const spaChromeHtml =
      "<html><body><nav>Procurement Details What We Do Projects & Operations This page in: EN Français العربية Русский 中文 Português Español Share LinkedIn Email Print Feedback Survey</nav><app-root></app-root></body></html>";
    const noisyHomepageHtml =
      "<html><body><article>Ministry News: The Ilto Reservoir dam project will irrigate 30,000 hectares of agricultural land and build an 85-meter dam supported by international donors across regional irrigation systems.</article></body></html>".repeat(
        6
      );
    const fullOfficialNotice =
      "Notice Type: Request for Expression of Interest\n" +
      "Procurement Method: Individual Consultant Selection\n" +
      "This REOI is for an individual consultant. The qualifications and experience of the individual applicant will be evaluated; corporate experience of a consulting firm is not a substitute.\n" +
      "Mandatory Qualifications: Fluency in Arabic and English.\n".repeat(4);

    const insertedDocs: Record<string, unknown>[] = [];
    const mockQuery: QueryExecutor = async (rawSql, params = []) => {
      const s = rawSql.replace(/\s+/g, " ").trim();
      if (s.includes("INSERT INTO procurement_documents")) {
        insertedDocs.push({
          id: params[0],
          title: params[5],
          role: params[6],
          text: params[16],
        });
        return [
          {
            id: params[0],
            discovered_opportunity_id: params[1],
            owner_user_id: params[2],
            source_url: params[3],
            source_domain: params[4],
            title: params[5],
            document_role: params[6],
            mime_type: params[7],
            byte_size: params[8],
            document_hash: params[9],
            text_hash: params[10],
            total_pages: params[11],
            is_scanned: params[12],
            ocr_provider: params[13],
            extraction_status: params[14],
            extraction_error: params[15],
            extracted_text: params[16],
            pages_json: JSON.parse(String(params[17])),
            security_flags_json: JSON.parse(String(params[18])),
            retrieved_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ];
      }
      return [];
    };

    const result = await retrieveAndProcessOpportunityDocuments({
      userId: "user_ns",
      opportunity: {
        ...opp,
        documents: [
          {
            id: "doc_att_noise",
            title: "Referenced notice link",
            url: "https://ministry.example.gov/",
            documentType: "external_link",
            language: null,
            format: null,
          },
        ],
      },
      noticeDescriptionFallbackText: fullOfficialNotice,
      query: mockQuery,
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("ministry.example.gov")) {
          return new Response(noisyHomepageHtml, {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        return new Response(spaChromeHtml, {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }) as unknown as typeof fetch,
      dnsLookup: async () => [{ address: "104.18.42.231", family: 4 }],
    });

    expect(result.documents).toHaveLength(3);
    const officialListing = result.documents.find(
      (d) =>
        d.extractedText?.includes("corporate experience of a consulting firm is not a substitute")
    );
    expect(officialListing).toBeTruthy();
    expect(officialListing?.documentRole).toBe("notice_metadata");
  });

  it("blocks corporate bids on individual consultant notices and enforces written-out tenure requirements", () => {
    const { profile, bundle } = makeNorthStarBundle();
    // Override foundedYear to 2023 (3 years active in 2026)
    const youngBundle: CompanyWorkspaceBundle = {
      ...bundle,
      company: {
        ...bundle.company!,
        foundedYear: 2023,
      },
    };
    const youngProfile = buildCompanyProfileContextFromBundle(youngBundle)!;

    const doc: ProcurementDocumentRecord = {
      id: "doc_indv_1",
      discoveredOpportunityId: "opp_1",
      ownerUserId: "user_ns",
      sourceUrl: "https://projects.worldbank.org/en/projects-operations/procurement-detail/OP00487613",
      sourceDomain: "projects.worldbank.org",
      title: "Official Source Listing Record",
      documentRole: "primary_notice",
      mimeType: "text/plain",
      byteSize: 400,
      documentHash: "hash1",
      textHash: "thash1",
      totalPages: 1,
      isScanned: false,
      ocrProvider: null,
      extractionStatus: "extracted",
      extractionError: null,
      extractedText:
        "--- PAGE 1 ---\nRecruitment of an individual IT and digital learning technical advisor. Firms are not eligible.\nProposers must demonstrate five years of municipal website experience.",
      pages: [
        {
          pageNumber: 1,
          text: "Recruitment of an individual IT and digital learning technical advisor. Firms are not eligible.\nProposers must demonstrate five years of municipal website experience.",
          nonWhitespaceChars: 140,
        },
      ],
      securityFlags: [],
      retrievedAt: new Date().toISOString(),
    };

    const evaluated = verifyAndEvaluateRequirements({
      jobId: "job_test_indv",
      opportunity: makeOpp({ id: "opp_1", isExpired: false }),
      documents: [doc],
      candidates: [
        {
          category: "eligibility",
          mandatoryClassification: "informational",
          originalRequirementText:
            "Recruitment of an individual IT and digital learning technical advisor.",
          structuredCondition: null,
          documentId: "doc_indv_1",
          pageNumber: 1,
          supportingQuotation:
            "Recruitment of an individual IT and digital learning technical advisor.",
          isWaiver: false,
        },
        {
          category: "experience",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Proposers must demonstrate five years of municipal website experience.",
          structuredCondition: null,
          documentId: "doc_indv_1",
          pageNumber: 1,
          supportingQuotation: "Proposers must demonstrate five years of municipal website experience.",
          isWaiver: false,
        },
      ],
      profile: youngProfile,
      bundle: youngBundle,
    });

    expect(evaluated.requirements[0].companyMatchingStatus).toBe("failed");
    expect(evaluated.requirements[1].companyMatchingStatus).toBe("failed");
    expect(evaluated.decisionRecommendation).toBe("Skip");
    expect(profile.name).toBe("North Star Web LLC");
  });
});
