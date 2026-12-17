import { describe, expect, it, vi } from "vitest";
import type { QueryExecutor } from "../lib/briefs-db";
import {
  ANALYSIS_EVALUATION_VERSION,
  buildCompanyProfileContextFromBundle,
} from "../lib/company-context";
import type { CompanyWorkspaceBundle } from "../lib/company-dna-types";
import { runDurableAnalysisWorkflow } from "../lib/intelligence/analyzer-workflow";
import { extractDeadlineIntelligence } from "../lib/intelligence/deadline-intelligence";
import type { ProcurementDocumentRecord } from "../lib/intelligence/document-intelligence";
import { verifyAdvancedRequirementEvidence } from "../lib/intelligence/evidence-verifier";
import { verifyAndEvaluateRequirements } from "../lib/intelligence/requirement-extractor";
import { evaluateStandardOrCertificationRequirement } from "../lib/intelligence/standards-registry";
import type { DiscoveredOpportunityRecord } from "../lib/radar/types";

function makeBundle(overrides?: Partial<CompanyWorkspaceBundle>): CompanyWorkspaceBundle {
  return {
    company: {
      id: "comp_4d",
      ownerUserId: "user_4d",
      name: "Meridian Advisory Group LLC",
      slug: "meridian-advisory",
      logoObjectKey: null,
      logoFileName: null,
      logoMimeType: null,
      websiteUrl: "https://meridian.example.com",
      businessType: "Consulting Firm",
      legalStructure: "LLC",
      registrationCountry: "United States",
      hqCountry: "United States",
      hqRegion: "New York",
      registrationNumber: "NY-10482",
      foundedYear: 2012,
      employeeCount: "60",
      businessAddress: "100 Church St, New York, NY 10007",
      description: "International waterway, GIS, and enterprise digital systems consultancy.",
      contactName: "Dana Lee",
      contactEmail: "bids@meridian.example.com",
      contactPhone: null,
      languages: ["English", "French"],
      primaryServices: ["Website development", "Hydrographic GIS", "Environmental Safeguards"],
      secondaryServices: ["UX Design"],
      customServiceCategories: [],
      industriesServed: ["Government", "Multilateral Development Banks"],
      technicalSkills: ["Drupal", "PostGIS", "WCAG 2.1 AA", "IHO S-57"],
      deliveryCapacity: "5 teams",
      remoteAvailable: true,
      onsiteAvailable: true,
      geographicCoverage: ["Global"],
      preferredContractMin: 50_000,
      preferredContractMax: 5_000_000,
      preferredContractCurrency: "USD",
      supportedProjectTypes: ["RFP", "QCBS"],
      onboardingStatus: "completed",
      onboardingStep: 5,
      completedSteps: [1, 2, 3, 4, 5],
      skippedSteps: [],
      profileVersion: 10,
      onboardingCompletedAt: "2025-01-01T00:00:00Z",
      createdAt: "2025-01-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    },
    capabilities: [
      {
        id: "cap_reg",
        companyId: "comp_4d",
        name: "Certificate of Incorporation & Tax Clearance Certificate",
        category: "registration",
        serviceTier: null,
        customCategory: null,
        issuer: "NY DOS",
        issuedAt: "2012-01-01",
        expiresAt: null,
        evidenceNote: "Active",
        verified: true,
        createdAt: "2025-01-01",
        updatedAt: "2025-01-01",
      },
      {
        id: "cap_iso",
        companyId: "comp_4d",
        name: "ISO 27001",
        category: "certification",
        serviceTier: null,
        customCategory: null,
        issuer: "BSI",
        issuedAt: "2025-01-01",
        expiresAt: "2028-01-01",
        evidenceNote: "Current",
        verified: true,
        createdAt: "2025-01-01",
        updatedAt: "2025-01-01",
      },
    ],
    experience: [
      {
        id: "exp_4d_1",
        companyId: "comp_4d",
        projectTitle: "World Bank Hydrographic IENC & ESF Safeguards Advisory",
        clientName: "Regional Port Authority",
        sector: "Maritime",
        industry: "Multilateral Development Banks",
        location: "Global",
        contractValue: 1_500_000,
        contractCurrency: "USD",
        valueConfidential: false,
        startDate: "2021-01-01",
        completionDate: "2024-06-01",
        deliveryYear: 2024,
        summary: "Applied World Bank ESF safeguards and IHO hydrographic data standards.",
        technologies: ["PostGIS", "IENC", "Drupal"],
        servicesDelivered: ["Hydrographic GIS", "Environmental and Social Safeguards"],
        portfolioUrl: null,
        supportingDocumentId: null,
        referenceAvailable: true,
        referenceContactName: "C. Gomez",
        referenceContactEmail: "cgomez@port.example.org",
        referenceContactRole: "Director",
        createdAt: "2025-01-01",
        updatedAt: "2025-01-01",
      },
    ],
    documents: [],
    personnel: [],
    completeness: { percentage: 100, completedCount: 5, totalCount: 5, checks: [] },
    ...overrides,
  };
}

function makeDoc(overrides?: Partial<ProcurementDocumentRecord>): ProcurementDocumentRecord {
  const text = overrides?.extractedText ?? "--- PAGE 1 ---\nSample procurement text.";
  return {
    id: overrides?.id ?? "doc_4d",
    discoveredOpportunityId: "opp_4d",
    ownerUserId: "user_4d",
    sourceUrl: "https://buyer.example.org/rfp.pdf",
    sourceDomain: "buyer.example.org",
    title: "Notice",
    documentRole: "primary_notice",
    mimeType: "application/pdf",
    byteSize: text.length,
    documentHash: "h_4d",
    textHash: "th_4d",
    totalPages: overrides?.totalPages ?? 1,
    isScanned: false,
    ocrProvider: null,
    extractionStatus: "extracted",
    extractionError: null,
    extractedText: text,
    pages: overrides?.pages ?? [{ pageNumber: 1, text, nonWhitespaceChars: text.length }],
    securityFlags: [],
    retrievedAt: "2026-12-17T00:00:00Z",
    ...overrides,
  };
}

function makeOpp(overrides?: Partial<DiscoveredOpportunityRecord>): DiscoveredOpportunityRecord {
  return {
    id: "opp_4d",
    sourceId: "world_bank",
    externalId: "ext_4d",
    externalReference: null,
    title: "Hydrographic Portal & Framework Advisory",
    buyerOrganization: "Port Authority",
    description: "International tender.",
    serviceCategory: "Consultancy",
    normalizedServiceCategory: "Website development",
    procurementMethod: "QCBS",
    procurementScopeType: "website_and_cms",
    taxonomySignals: [],
    country: "Bangladesh",
    deliveryLocation: "Remote",
    language: "English",
    publishedAt: "2026-12-01T00:00:00Z",
    submissionDeadlineAt: "2027-02-01T15:00:00Z",
    deadlineTimezone: "UTC",
    deadlineDisplay: "2027-02-01 · 15:00 UTC",
    isExpired: false,
    contractValueMin: null,
    contractValueMax: null,
    contractCurrency: "USD",
    eligibilityRestrictions: [],
    internationalEligible: true,
    submissionRoute: "email",
    contactEmail: "bids@buyer.example.org",
    noticeUrl: "https://buyer.example.org/rfp.pdf",
    cpvCodes: [],
    documents: [],
    sourceMetadata: {},
    contentHash: "ch_4d",
    lastSyncedAt: "2026-12-17T00:00:00Z",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-17T00:00:00Z",
    ...overrides,
  };
}

describe("Phase 4D — Decision Intelligence, Standards Registry, Multilingual & Continuation", () => {
  it("separates 6 decision dimensions, supports multilingual canonical French clauses, and never confuses submission needs with bidder ineligibility", () => {
    const bundle = makeBundle();
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const frText = [
      "--- PAGE 1 ---",
      "Les manifestations d'intérêt doivent être rédigées en langue française et envoyées par e-mail à bids@buyer.example.org avant le 25 janvier 2027 à 16 heures (TU+1).",
      "Les experts clés ne seront pas évalués à l'étape de la liste restreinte.",
      "Les Consultants peuvent s'associer en groupement ; en cas d'association, préciser la justification.",
      "Fournir les brochures du cabinet et une copie de l'immatriculation RCCM / attestation fiscale.",
      "La mission est de 6 mois selon la méthode SFQC.",
    ].join("\n");
    const doc = makeDoc({
      extractedText: frText,
      pages: [{ pageNumber: 1, text: frText, nonWhitespaceChars: frText.length }],
    });

    const dl = extractDeadlineIntelligence({
      documents: [doc],
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(dl.confirmedSubmissionDeadline?.dateIso).toBe("2027-01-25");
    expect(dl.confirmedSubmissionDeadline?.time24h).toBe("16:00");
    expect(dl.confirmedSubmissionDeadline?.timezone).toBe("UTC+1");
    expect(dl.dateExtracted).toBe(true);
    expect(dl.timezoneConfirmed).toBe(true);

    const evaluated = verifyAndEvaluateRequirements({
      jobId: "job_4d_dims",
      documents: [doc],
      opportunity: makeOpp({ language: "French" }),
      profile,
      bundle,
      deadlineReport: dl,
      candidates: [
        {
          category: "language",
          mandatoryClassification: "mandatory",
          decisionDimension: "mandatory_eligibility",
          canonicalConcept: "language_proficiency",
          normalizedLanguages: ["French"],
          originalRequirementText: "EOI must be in French.",
          structuredCondition: { type: "language", operator: "in", expectedValue: "French", unit: null, currency: null },
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "en langue française",
          isWaiver: false,
        },
        {
          category: "other",
          mandatoryClassification: "informational",
          decisionDimension: "delivery_feasibility",
          canonicalConcept: "waiver_not_required",
          normalizedLanguages: null,
          originalRequirementText: "Key experts will not be evaluated at shortlisting.",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Les experts clés ne seront pas évalués à l'étape de la liste restreinte.",
          isWaiver: true,
        },
        {
          category: "eligibility",
          mandatoryClassification: "mandatory",
          decisionDimension: "mandatory_eligibility",
          canonicalConcept: "conditional_if_associating",
          normalizedLanguages: null,
          originalRequirementText: "State JV rationale if associating.",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "en cas d'association, préciser la justification.",
          isWaiver: false,
        },
        {
          category: "submission",
          mandatoryClassification: "mandatory",
          decisionDimension: "submission_readiness",
          canonicalConcept: "submission_formatting_enclosure",
          normalizedLanguages: null,
          originalRequirementText: "Provide firm brochures and registration/tax docs.",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Fournir les brochures du cabinet et une copie de l'immatriculation RCCM / attestation fiscale.",
          isWaiver: false,
        },
        {
          category: "other",
          mandatoryClassification: "informational",
          decisionDimension: "commercial_suitability",
          canonicalConcept: "procurement_method_info",
          normalizedLanguages: null,
          originalRequirementText: "Selected under QCBS (SFQC) method.",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "selon la méthode SFQC.",
          isWaiver: false,
        },
      ],
    });

    expect(evaluated.decisionRecommendation).toBe("Bid");
    expect(evaluated.dimensionAssessments?.mandatory_eligibility.status).toBe("passed");
    expect(evaluated.dimensionAssessments?.submission_readiness.status).toBe("passed");
    expect(evaluated.dimensionAssessments?.commercial_suitability.status).toBe("passed");
    expect(evaluated.dimensionAssessments?.delivery_feasibility.status).toBe("passed");
    expect(evaluated.dimensionAssessments?.evidence_completeness.status).toBe("passed");

    // Verify hard exclusion cannot be hidden by LLM dimension label
    const exclText = "--- PAGE 1 ---\nSelection is open to individual consultants only; corporate firms are ineligible.";
    const exclDoc = makeDoc({
      extractedText: exclText,
      pages: [{ pageNumber: 1, text: exclText, nonWhitespaceChars: exclText.length }],
    });
    const hardExclEval = verifyAndEvaluateRequirements({
      jobId: "job_4d_hard_excl",
      documents: [exclDoc],
      opportunity: makeOpp(),
      profile,
      bundle,
      deadlineReport: dl,
      candidates: [
        {
          category: "eligibility",
          mandatoryClassification: "mandatory",
          decisionDimension: "submission_readiness", // Mislabeled by model; safety override must escalate!
          canonicalConcept: "firm_eligibility_general",
          normalizedLanguages: null,
          originalRequirementText: "Individual consultants only.",
          structuredCondition: null,
          documentId: exclDoc.id,
          pageNumber: 1,
          supportingQuotation: "individual consultants only",
          isWaiver: false,
        },
      ],
    });
    expect(hardExclEval.overallEligibility).toBe("ineligible");
    expect(hardExclEval.decisionRecommendation).toBe("Skip");
  });

  it("distinguishes operational framework knowledge (ESF/IHO) from accredited third-party certificates (ISO 27001/SOC 2) via Standards Registry", () => {
    const richBundle = makeBundle();
    const richProfile = buildCompanyProfileContextFromBundle(richBundle);

    const esfMatch = evaluateStandardOrCertificationRequirement({
      combinedText:
        "Demonstrated knowledge of the World Bank Environmental and Social Framework (ESF) and IFC Performance Standards.",
      canonicalConcept: "framework_knowledge_experience",
      profile: richProfile,
      bundle: richBundle,
    });
    expect(esfMatch?.kind).toBe("operational_framework");
    expect(esfMatch?.status).toBe("matched");

    const ihoMatch = evaluateStandardOrCertificationRequirement({
      combinedText: "Familiarity with IHO standards for hydrographic surveying.",
      canonicalConcept: "framework_knowledge_experience",
      profile: richProfile,
      bundle: richBundle,
    });
    expect(ihoMatch?.kind).toBe("operational_framework");
    expect(ihoMatch?.status).toBe("matched");

    // Accredited certificate NOT held (SOC 2) MUST NEVER be assumed even for rich firms
    const missingSoc2 = evaluateStandardOrCertificationRequirement({
      combinedText: "Bidder must hold a current SOC 2 Type II accredited certificate.",
      canonicalConcept: "accredited_certification",
      profile: richProfile,
      bundle: richBundle,
    });
    expect(missingSoc2?.kind).toBe("accredited_certification");
    expect(missingSoc2?.status).toBe("missing_info");

    // Firm WITHOUT hydrographic/E&S experience gets missing_info on ESF & IHO
    const baseCo = makeBundle().company!;
    const plainWebStudio = makeBundle({
      company: {
        ...baseCo,
        primaryServices: ["Website design", "WordPress"],
        secondaryServices: [],
        industriesServed: ["Retail"],
        technicalSkills: ["WordPress", "Figma"],
      },
      capabilities: [],
      experience: [
        {
          id: "exp_web",
          companyId: "comp_4d",
          projectTitle: "Marketing Website Build",
          clientName: "Local Bakery",
          sector: "Retail",
          industry: "Retail",
          location: "US",
          contractValue: 20_000,
          contractCurrency: "USD",
          valueConfidential: false,
          startDate: "2024-01-01",
          completionDate: "2024-04-01",
          deliveryYear: 2024,
          summary: "Built a brochure site.",
          technologies: ["WordPress"],
          servicesDelivered: ["Website design"],
          portfolioUrl: null,
          supportingDocumentId: null,
          referenceAvailable: false,
          referenceContactName: null,
          referenceContactEmail: null,
          referenceContactRole: null,
          createdAt: "2025-01-01",
          updatedAt: "2025-01-01",
        },
      ],
    });
    const plainProfile = buildCompanyProfileContextFromBundle(plainWebStudio);
    const missingEsf = evaluateStandardOrCertificationRequirement({
      combinedText: "Demonstrated knowledge of World Bank ESF safeguards.",
      canonicalConcept: "framework_knowledge_experience",
      profile: plainProfile,
      bundle: plainWebStudio,
    });
    expect(missingEsf?.status).toBe("missing_info");
  });

  it("verifies contiguous cross-page PDF sentence wraps without allowing skipped-page stitching", () => {
    const doc = makeDoc({
      totalPages: 3,
      extractedText: [
        "--- PAGE 1 ---",
        "Proposals should include the following:",
        "--- PAGE 2 ---",
        "Company history overview. No prior events",
        "--- PAGE 3 ---",
        "will need to be migrated from legacy calendar plugins.",
      ].join("\n"),
      pages: [
        { pageNumber: 1, text: "Proposals should include the following:", nonWhitespaceChars: 35 },
        { pageNumber: 2, text: "Company history overview. No prior events", nonWhitespaceChars: 36 },
        { pageNumber: 3, text: "will need to be migrated from legacy calendar plugins.", nonWhitespaceChars: 48 },
      ],
    });

    const contiguous = verifyAdvancedRequirementEvidence(
      {
        category: "capability",
        mandatoryClassification: "informational",
        originalRequirementText: "No prior events will need to be migrated.",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 2,
        supportingQuotation: "No prior events will need to be migrated from legacy calendar plugins.",
        isWaiver: false,
      },
      [doc]
    );
    expect(contiguous.status).toBe("verified_verbatim");
    expect(contiguous.verifiedPageNumber).toBe(2);

    const skippedPage = verifyAdvancedRequirementEvidence(
      {
        category: "submission",
        mandatoryClassification: "mandatory",
        originalRequirementText: "Stitched across pages.",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 1,
        supportingQuotation: "Proposals should include the following: will need to be migrated",
        isWaiver: false,
      },
      [doc]
    );
    expect(skippedPage.status).toBe("unsupported_quote");
  });

  it("runs bounded adaptive continuation on truncated LLM responses and flags incomplete coverage if still truncated", async () => {
    const bundle = makeBundle();
    const opp = makeOpp({ noticeUrl: "https://buyer.example.org/rfp" });
    const jobRow = {
      id: "job_cont_4d",
      user_id: "user_4d",
      company_id: "comp_4d",
      discovered_opportunity_id: opp.id,
      brief_id: null,
      idempotency_key: "ik_cont_4d",
      inngest_event_id: null,
      profile_version: 10,
      evaluation_version: ANALYSIS_EVALUATION_VERSION,
      document_bundle_hash: null,
      stage: "queued",
      stage_label: "Queued",
      progress_percent: 5,
      attempt_count: 0,
      cancel_requested: false,
      cache_hit: false,
      total_documents: 0,
      processed_documents: 0,
      document_ids_json: "[]",
      extracted_requirements_json: null as string | null,
      analysis_summary_json: null as string | null,
      dimension_assessments_json: null as string | null,
      estimated_cost_usd: 0,
      provider_model: null as string | null,
      error_message: null as string | null,
      raw_candidates_json: null as string | null,
      started_at: null,
      completed_at: null,
      cancelled_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const mockQuery: QueryExecutor = async (rawSql, params = []) => {
      const s = rawSql.replace(/\s+/g, " ").trim();
      if (s.includes("FROM analysis_jobs") && s.includes("WHERE id = $1")) {
        return params[0] === jobRow.id && params[1] === "user_4d" ? [jobRow] : [];
      }
      if (s.includes("FROM analysis_jobs") && s.includes("evaluation_version = $7")) {
        return [];
      }
      if (s.includes("INSERT INTO ai_usage_logs") || s.includes("FROM ai_budget_policies")) {
        return [{ id: `ai_res_${Math.random()}` }];
      }
      if (s.includes("UPDATE analysis_jobs")) {
        jobRow.stage = String(params[2]);
        if (params[14]) jobRow.extracted_requirements_json = String(params[14]);
        if (params[24]) jobRow.dimension_assessments_json = String(params[24]);
        return [jobRow];
      }
      return [];
    };

    let calls = 0;
    const htmlBody = `<html><body><h1>Hydrographic Portal & Framework Advisory RFP</h1><p>Registered consulting firms are invited to submit proposals. The procuring entity seeks qualified firms to design, build, test, document, and deploy a modern public digital portal and GIS visualization platform for regional stakeholders. All interested firms must hold valid corporate registration and demonstrate capacity to execute deliverables remotely and asynchronously across timezones without barriers.</p><p>Proposals must be submitted in English or French no later than February 1, 2027 at 15:00 UTC via electronic email delivery to bids@buyer.example.org. Technical proposals shall include executive summary, proposed architecture, implementation methodology, milestone schedule, and team overview. Standard commercial contract terms apply upon award, and no prior proprietary certificates are required beyond stated criteria. Clarifications may be requested by email ahead of the closing date. This public solicitation notice contains complete submission instructions, eligibility guidelines, and delivery scope details across all required procurement sections for prospective bidders.</p></body></html>`;

    const res = await runDurableAnalysisWorkflow(
      { jobId: jobRow.id, userId: "user_4d", opportunityId: opp.id },
      {
        query: mockQuery,
        getOpportunity: async () => opp,
        getBundle: async () => bundle,
        fetchImpl: vi.fn(
          async () =>
            new Response(htmlBody, { status: 200, headers: { "content-type": "text/html" } })
        ) as unknown as typeof fetch,
        dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
        requirementExtractor: {
          modelId: "google/gemini-2.5-flash-lite",
          async extractRequirements(reqInput) {
            calls++;
            if (calls === 1) {
              return {
                candidates: [
                  {
                    category: "language",
                    mandatoryClassification: "mandatory",
                    decisionDimension: "mandatory_eligibility",
                    canonicalConcept: "language_proficiency",
                    normalizedLanguages: ["English", "French"],
                    originalRequirementText: "Submit in English or French.",
                    structuredCondition: null,
                    documentId: reqInput.documents[0].id,
                    pageNumber: 1,
                    supportingQuotation: "submitted in English or French",
                    isWaiver: false,
                  },
                ],
                model: "google/gemini-2.5-flash-lite",
                promptTokens: 500,
                completionTokens: 400,
                estimatedCostUsd: 0.0002,
                outputTruncated: true,
              };
            }
            expect(reqInput.alreadyExtractedTexts).toContain("Submit in English or French.");
            return {
              candidates: [
                {
                  category: "submission",
                  mandatoryClassification: "mandatory",
                  decisionDimension: "submission_readiness",
                  canonicalConcept: "submission_channel_digital",
                  normalizedLanguages: null,
                  originalRequirementText: "Email submission to bids@buyer.example.org.",
                  structuredCondition: null,
                  documentId: reqInput.documents[0].id,
                  pageNumber: 1,
                  supportingQuotation: "delivery to bids@buyer.example.org",
                  isWaiver: false,
                },
              ],
              model: "google/gemini-2.5-flash-lite",
              promptTokens: 400,
              completionTokens: 200,
              estimatedCostUsd: 0.00012,
              outputTruncated: false,
            };
          },
        },
        now: new Date("2026-12-17T18:00:00Z"),
        linkWorkspace: async () => undefined,
      }
    );

    expect(calls).toBe(2);
    expect(res.extractedRequirements?.coverageComplete).toBe(true);
    expect(res.extractedRequirements?.decisionRecommendation).toBe("Bid");
    expect(res.extractedRequirements?.dimensionAssessments?.evidence_completeness.status).toBe("passed");
  });

  it("5. Guardrails against false Skip on Key Experts / consulting firms, HTML entity quotes, synthetic WB EST echo vs TU+1, and schedule clauses under category=submission", async () => {
    const { verifyExcerptAgainstSource } = await import("../lib/verify-excerpt");
    const sourceEncoded =
      "--- PAGE 1 ---\nPays : R&amp;eacute;publique du Congo\nNorme : NES n&deg; 5 de la Banque mondiale&hellip;\nProposal Submission Deadline: 2027-01-12 · 16:00 · EST\nLes manifestations d'intérêt doivent être fournies par écrit, en langue française, par courrier physique ou électronique (e-mail) au plus tard le 12 janvier 2027 à 16 heures (heure locale, TU +1).";
    expect(verifyExcerptAgainstSource(sourceEncoded, "Pays : République du Congo")).toBe(true);
    expect(verifyExcerptAgainstSource(sourceEncoded, "NES n° 5 de la Banque mondiale...")).toBe(true);

    const doc = makeDoc({
      extractedText:
        "--- PAGE 1 ---\nPays : République du Congo\nProposal Submission Deadline: 2027-01-12 · 16:00 · EST\nKey Experts will not be evaluated at the shortlisting stage; detailed CVs should not be submitted.\nLes Consultants peuvent s'associer pour renforcer leurs compétences respectives.\nLes manifestations d'intérêt doivent être fournies par écrit, en langue française, par courrier physique ou électronique (e-mail) au plus tard le 12 janvier 2027 à 16 heures (heure locale, TU +1).\nJustifier d'une maîtrise du Cadre Environnemental et Social (CES) de la Banque mondiale et du RIS/maritime.",
      pages: [
        {
          pageNumber: 1,
          text: "Pays : République du Congo\nProposal Submission Deadline: 2027-01-12 · 16:00 · EST\nKey Experts will not be evaluated at the shortlisting stage; detailed CVs should not be submitted.\nLes Consultants peuvent s'associer pour renforcer leurs compétences respectives.\nLes manifestations d'intérêt doivent être fournies par écrit, en langue française, par courrier physique ou électronique (e-mail) au plus tard le 12 janvier 2027 à 16 heures (heure locale, TU +1).\nJustifier d'une maîtrise du Cadre Environnemental et Social (CES) de la Banque mondiale et du RIS/maritime.",
          nonWhitespaceChars: 500,
        },
      ],
    });

    const dl = extractDeadlineIntelligence({
      documents: [doc],
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(dl.status).toBe("open");
    expect(dl.confirmedSubmissionDeadline?.dateIso).toBe("2027-01-12");
    expect(dl.confirmedSubmissionDeadline?.timezone).toBe("UTC+1");

    const baseBundle = makeBundle();
    const bundle = makeBundle({
      company: {
        ...baseBundle.company!,
        foundedYear: 2016,
        languages: ["English", "French"],
      },
      experience: [
        {
          ...baseBundle.experience[0]!,
          projectTitle: "World Bank Environmental & Social Framework (ESF) Maritime Governance",
          servicesDelivered: ["Environmental & social safeguards", "Maritime telemetry"],
          technologies: ["GIS", "RIS"],
        },
      ],
    });
    const profile = buildCompanyProfileContextFromBundle(bundle);

    const evaluated = verifyAndEvaluateRequirements({
      jobId: "job_4d_regression",
      documents: [doc],
      opportunity: makeOpp({ language: "French" }),
      profile,
      bundle,
      deadlineReport: dl,
      candidates: [
        {
          category: "eligibility",
          mandatoryClassification: "mandatory",
          decisionDimension: "mandatory_eligibility",
          canonicalConcept: "individual_consultant_only",
          normalizedLanguages: null,
          originalRequirementText: "Key Experts will not be evaluated at the shortlisting stage; detailed CVs should not be submitted.",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Key Experts will not be evaluated at the shortlisting stage; detailed CVs should not be submitted.",
          isWaiver: false,
        },
        {
          category: "eligibility",
          mandatoryClassification: "mandatory",
          decisionDimension: "mandatory_eligibility",
          canonicalConcept: "geographic_restriction",
          normalizedLanguages: null,
          originalRequirementText: "Pays : République du Congo",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Pays : République du Congo",
          isWaiver: false,
        },
        {
          category: "submission",
          mandatoryClassification: "mandatory",
          decisionDimension: "submission_readiness",
          canonicalConcept: "submission_deadline",
          normalizedLanguages: null,
          originalRequirementText: "au plus tard le 12 janvier 2027 à 16 heures (heure locale, TU +1)",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "au plus tard le 12 janvier 2027 à 16 heures (heure locale, TU +1)",
          isWaiver: false,
        },
        {
          category: "submission",
          mandatoryClassification: "mandatory",
          decisionDimension: "submission_readiness",
          canonicalConcept: "submission_formatting_enclosure",
          normalizedLanguages: null,
          originalRequirementText: "par courrier physique ou électronique (e-mail)",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "par courrier physique ou électronique (e-mail)",
          isWaiver: false,
        },
        {
          category: "language",
          mandatoryClassification: "mandatory",
          decisionDimension: "mandatory_eligibility",
          canonicalConcept: "language_proficiency",
          normalizedLanguages: null,
          originalRequirementText: "en langue française",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "en langue française",
          isWaiver: false,
        },
        {
          category: "experience",
          mandatoryClassification: "mandatory",
          decisionDimension: "technical_compatibility",
          canonicalConcept: "accredited_certification",
          normalizedLanguages: null,
          originalRequirementText: "Justifier d'une maîtrise du Cadre Environnemental et Social (CES) de la Banque mondiale et du RIS/maritime.",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Justifier d'une maîtrise du Cadre Environnemental et Social (CES) de la Banque mondiale et du RIS/maritime.",
          isWaiver: false,
        },
      ],
    });

    expect(evaluated.decisionRecommendation).toBe("Bid");
  });

  it("handles legal registration in capability, dual electronic options, generic partner stops, and French safeguarding glosses without weakening cert gates", () => {
    const noticeText = [
      "The Consultant firm must be a legally established and registered entity.",
      "Have successfully completed at least 2 projects experiences in similar assignments with WB, ADB, EU, or other development partners in the last ten (10) years.",
      "Expressions of Interest must be delivered either in electronic and hard copy (1 electronic and 2 hard copies) or only in electronic (1 electronic) to procure@agency.org.",
      "Proposer un dispositif de sécurité du personnel et maîtriser l'outil KoBocolect.",
      "Deadline: January 20, 2027 at 16:00 UTC.",
    ].join("\n");

    const doc = makeDoc({
      id: "doc-reg-4d",
      extractedText: `--- PAGE 1 ---\n${noticeText}`,
      pages: [
        {
          pageNumber: 1,
          text: noticeText,
          nonWhitespaceChars: noticeText.length,
        },
      ],
    });

    const baseBundle = makeBundle();
    const bundle = makeBundle({
      company: {
        ...baseBundle.company!,
        name: "Apex Francophone Advice",
        foundedYear: 2010,
        registrationCountry: "France",
        languages: ["French", "English"],
        primaryServices: [
          "Resettlement Action Plan (PAR)",
          "Fragility and Safety Security Protocol",
          "Database & GIS Warning Systems",
        ],
        technicalSkills: ["GIS", "KoboToolbox"],
      },
      capabilities: [
        {
          ...baseBundle.capabilities[0]!,
          category: "registration",
          name: "France RCCM Registration",
        },
        {
          ...baseBundle.capabilities[0]!,
          id: "cap_sec_4d",
          category: "primary_service",
          name: "Fragility and Safety Security Protocol",
        },
        {
          ...baseBundle.capabilities[0]!,
          id: "cap_kobo_4d",
          category: "skill",
          name: "KoboToolbox Mobile Survey Data Collection",
        },
      ],
      experience: [
        {
          ...baseBundle.experience[0]!,
          projectTitle: "National Database and Resettlement Audit",
          sector: "Public Sector",
          industry: "Consultancy",
          servicesDelivered: ["Database", "PAR", "Safeguarding"],
          technologies: ["GIS", "KoboToolbox"],
        },
        {
          ...baseBundle.experience[0]!,
          id: "exp_4d_2",
          projectTitle: "Regional Environmental & Social Framework Assessment",
          sector: "Public Sector",
          industry: "Consultancy",
          servicesDelivered: ["ESF", "GIS"],
          technologies: ["PostgreSQL", "KoboToolbox"],
        },
      ],
    });
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const dl = extractDeadlineIntelligence({
      documents: [doc],
      now: new Date("2026-12-18T00:00:00Z"),
    });

    const evaluated = verifyAndEvaluateRequirements({
      jobId: "job_4d_reg_rules",
      documents: [doc],
      opportunity: makeOpp({
        title: "Database and Resettlement Safeguards Consultancy",
        language: "French",
        contactEmail: "procure@agency.org",
      }),
      profile,
      bundle,
      deadlineReport: dl,
      candidates: [
        {
          category: "capability",
          mandatoryClassification: "mandatory",
          decisionDimension: "mandatory_eligibility",
          canonicalConcept: "firm_eligibility_general",
          normalizedLanguages: null,
          originalRequirementText: "Must be legally established and registered entity",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "The Consultant firm must be a legally established and registered entity.",
          isWaiver: false,
        },
        {
          category: "experience",
          mandatoryClassification: "mandatory",
          decisionDimension: "mandatory_eligibility",
          canonicalConcept: "domain_experience_projects",
          normalizedLanguages: null,
          originalRequirementText: "At least 2 projects in similar assignments with development partners",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation:
            "Have successfully completed at least 2 projects experiences in similar assignments with WB, ADB, EU, or other development partners in the last ten (10) years.",
          isWaiver: false,
        },
        {
          category: "submission",
          mandatoryClassification: "mandatory",
          decisionDimension: "submission_readiness",
          canonicalConcept: "submission_channel_digital",
          normalizedLanguages: null,
          originalRequirementText: "Electronic submission option",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation:
            "Expressions of Interest must be delivered either in electronic and hard copy (1 electronic and 2 hard copies) or only in electronic (1 electronic) to procure@agency.org.",
          isWaiver: false,
        },
        {
          category: "capability",
          mandatoryClassification: "mandatory",
          decisionDimension: "technical_compatibility",
          canonicalConcept: "technical_scope_feature",
          normalizedLanguages: null,
          originalRequirementText: "Security protocol and KoBocolect",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation:
            "Proposer un dispositif de sécurité du personnel et maîtriser l'outil KoBocolect.",
          isWaiver: false,
        },
      ],
    });

    expect(evaluated.decisionRecommendation).toBe("Bid");
  });
});
