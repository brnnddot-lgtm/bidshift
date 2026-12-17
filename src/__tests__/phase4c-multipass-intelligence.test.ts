import { describe, expect, it, vi } from "vitest";
import type { QueryExecutor } from "../lib/briefs-db";
import {
  ANALYSIS_EVALUATION_VERSION,
  buildCompanyProfileContextFromBundle,
} from "../lib/company-context";
import type { CompanyWorkspaceBundle } from "../lib/company-dna-types";
import { runDurableAnalysisWorkflow } from "../lib/intelligence/analyzer-workflow";
import {
  extractDeadlineIntelligence,
  classifyTimelineRole,
} from "../lib/intelligence/deadline-intelligence";
import type { ProcurementDocumentRecord } from "../lib/intelligence/document-intelligence";
import {
  detectContradictionsAndSupersededClauses,
  verifyAdvancedRequirementEvidence,
  verifyRequirementSemanticAlignment,
} from "../lib/intelligence/evidence-verifier";
import { verifyAndEvaluateRequirements } from "../lib/intelligence/requirement-extractor";
import {
  buildExtractionPlan,
  mergeAndDeduplicateCandidates,
  parseDocumentSections,
} from "../lib/intelligence/section-processor";
import type { DiscoveredOpportunityRecord } from "../lib/radar/types";

function makeApexGovBundle(overrides?: Partial<CompanyWorkspaceBundle>): CompanyWorkspaceBundle {
  const base: CompanyWorkspaceBundle = {
    company: {
      id: "comp_apex",
      ownerUserId: "user_apex",
      name: "Apex Digital Gov LLC",
      slug: "apex-digital-gov",
      logoObjectKey: null,
      logoFileName: null,
      logoMimeType: null,
      websiteUrl: "https://apexgov.example.com",
      businessType: "Agency",
      legalStructure: "LLC",
      registrationCountry: "United States",
      hqCountry: "United States",
      hqRegion: "Minnesota",
      registrationNumber: "MN-994120",
      foundedYear: 2012,
      employeeCount: "45",
      businessAddress: "400 Marquette Ave S, Minneapolis, MN 55401",
      description: "Full-stack civic & enterprise software engineering agency.",
      contactName: "Samira Patel",
      contactEmail: "bids@apexgov.example.com",
      contactPhone: null,
      languages: ["English", "French", "Spanish"],
      primaryServices: [
        "Website development",
        "Custom software development",
        "CMS migration and hosting",
        "Cybersecurity assessment",
      ],
      secondaryServices: ["UI/UX design", "Accessibility WCAG 2.1 AA", "Staff training"],
      customServiceCategories: [],
      industriesServed: ["Government", "Nonprofit", "Education"],
      technicalSkills: [
        "Next.js",
        "Drupal",
        "WordPress",
        "Python",
        "AWS",
        "SSL",
        "SEO",
      ],
      deliveryCapacity: "6 concurrent teams",
      remoteAvailable: true,
      onsiteAvailable: true,
      geographicCoverage: ["United States", "Global"],
      preferredContractMin: 25000,
      preferredContractMax: 2000000,
      preferredContractCurrency: "USD",
      supportedProjectTypes: ["Fixed-price", "T&M"],
      onboardingStatus: "completed",
      onboardingStep: 5,
      completedSteps: [1, 2, 3, 4, 5],
      skippedSteps: [],
      profileVersion: 4,
      onboardingCompletedAt: "2026-10-01T00:00:00Z",
      createdAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
    },
    capabilities: [
      {
        id: "cap_iso",
        companyId: "comp_apex",
        name: "ISO 27001",
        category: "certification",
        serviceTier: null,
        customCategory: null,
        issuer: "BSI",
        issuedAt: "2025-01-01",
        expiresAt: "2028-01-01",
        evidenceNote: null,
        verified: true,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      {
        id: "cap_ins",
        companyId: "comp_apex",
        name: "Professional Liability Insurance ($2,000,000)",
        category: "insurance",
        serviceTier: null,
        customCategory: null,
        issuer: "Travelers",
        issuedAt: "2026-01-01",
        expiresAt: "2027-06-01",
        evidenceNote: "Policy #TL-88412",
        verified: true,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      {
        id: "cap_w9",
        companyId: "comp_apex",
        name: "W-9 / EIN & SAM.gov UEI Active",
        category: "registration",
        serviceTier: null,
        customCategory: null,
        issuer: "IRS / GSA",
        issuedAt: "2025-01-01",
        expiresAt: null,
        evidenceNote: "Annual Turnover USD 8,500,000; Liquidity Ratio 1.8",
        verified: true,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      {
        id: "cap_fin",
        companyId: "comp_apex",
        name: "Audited Financial Capacity (Annual Turnover $8,500,000, Liquidity 1.8)",
        category: "capability",
        serviceTier: null,
        customCategory: null,
        issuer: null,
        issuedAt: null,
        expiresAt: null,
        evidenceNote: null,
        verified: true,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
    ],
    experience: [
      {
        id: "exp_1",
        companyId: "comp_apex",
        projectTitle: "State Municipal Drupal & Accessibility Portal",
        clientName: "City of Duluth",
        sector: "Public Sector",
        industry: "Government",
        location: "MN, USA",
        contractValue: 185000,
        contractCurrency: "USD",
        valueConfidential: false,
        startDate: "2024-01-01",
        completionDate: "2024-11-01",
        deliveryYear: 2024,
        summary: "Drupal migration, hosting, SSL, WCAG 2.1 AA, Python ETL",
        technologies: ["Drupal", "Python", "AWS"],
        servicesDelivered: ["Website redesign", "CMS", "Hosting", "Training"],
        portfolioUrl: null,
        supportingDocumentId: null,
        referenceAvailable: true,
        referenceContactName: "J. Rivera",
        referenceContactEmail: "j.rivera@duluth.example.gov",
        referenceContactRole: "IT Director",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      {
        id: "exp_2",
        companyId: "comp_apex",
        projectTitle: "Nonprofit Web Platform & CRM",
        clientName: "Great Lakes Trust",
        sector: "Nonprofit",
        industry: "Environment",
        location: "USA",
        contractValue: 120000,
        contractCurrency: "USD",
        valueConfidential: false,
        startDate: "2023-03-01",
        completionDate: "2023-12-01",
        deliveryYear: 2023,
        summary: "WordPress CMS redesign, SEO, analytics, staff training",
        technologies: ["WordPress", "Next.js"],
        servicesDelivered: ["Website redesign", "Training"],
        portfolioUrl: null,
        supportingDocumentId: null,
        referenceAvailable: true,
        referenceContactName: "M. Chen",
        referenceContactEmail: "mchen@glt.example.org",
        referenceContactRole: "Director",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      {
        id: "exp_3",
        companyId: "comp_apex",
        projectTitle: "County Website Hosting & Security Modernization",
        clientName: "Hennepin County",
        sector: "Public Sector",
        industry: "Government",
        location: "MN, USA",
        contractValue: 210000,
        contractCurrency: "USD",
        valueConfidential: false,
        startDate: "2022-02-01",
        completionDate: "2022-12-01",
        deliveryYear: 2022,
        summary: "Municipal CMS administration, SSL, security monitoring, WCAG",
        technologies: ["Drupal", "AWS"],
        servicesDelivered: ["Website development", "Hosting"],
        portfolioUrl: null,
        supportingDocumentId: null,
        referenceAvailable: true,
        referenceContactName: "K. Olson",
        referenceContactEmail: "kolson@hennepin.example.gov",
        referenceContactRole: "CIO",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
    ],
    documents: [],
    personnel: [],
    completeness: {
      percentage: 95,
      completedCount: 5,
      totalCount: 5,
      checks: [],
    },
    ...overrides,
  };
  return base;
}

function makeDoc(overrides: Partial<ProcurementDocumentRecord>): ProcurementDocumentRecord {
  const text = overrides.extractedText ?? "--- PAGE 1 ---\nSample procurement text.";
  return {
    id: overrides.id ?? "doc_1",
    discoveredOpportunityId: overrides.discoveredOpportunityId ?? "opp_1",
    ownerUserId: overrides.ownerUserId ?? "user_apex",
    sourceUrl: overrides.sourceUrl ?? "https://buyer.example.gov/rfp.pdf",
    sourceDomain: overrides.sourceDomain ?? "buyer.example.gov",
    title: overrides.title ?? "Main RFP Document",
    documentRole: overrides.documentRole ?? "primary_notice",
    mimeType: overrides.mimeType ?? "application/pdf",
    byteSize: text.length,
    documentHash: "h1",
    textHash: "th1",
    totalPages: overrides.totalPages ?? 1,
    isScanned: false,
    ocrProvider: null,
    extractionStatus: "extracted",
    extractionError: null,
    extractedText: text,
    pages: overrides.pages ?? [{ pageNumber: 1, text, nonWhitespaceChars: text.length }],
    securityFlags: [],
    retrievedAt: "2026-12-17T00:00:00Z",
    ...overrides,
  };
}

function makeOpp(overrides?: Partial<DiscoveredOpportunityRecord>): DiscoveredOpportunityRecord {
  return {
    id: "opp_4c_1",
    sourceId: "uk_contracts_finder",
    externalId: "ext_4c_1",
    externalReference: null,
    title: "Enterprise CMS & Website Modernization RFP",
    buyerOrganization: "Civic Digital Authority",
    description: "Design, build and host a modern accessible CMS platform.",
    serviceCategory: "Software development",
    normalizedServiceCategory: "Website development",
    procurementMethod: "Request for Proposals (RFP)",
    procurementScopeType: "website_and_cms",
    taxonomySignals: ["cms"],
    country: "United States",
    deliveryLocation: "Remote",
    language: "English",
    publishedAt: "2026-12-01T00:00:00Z",
    submissionDeadlineAt: "2027-02-15T17:00:00Z",
    deadlineTimezone: "UTC",
    deadlineDisplay: "2027-02-15 · 17:00 UTC",
    isExpired: false,
    contractValueMin: 250000,
    contractValueMax: 250000,
    contractCurrency: "USD",
    eligibilityRestrictions: [],
    internationalEligible: true,
    submissionRoute: "email",
    contactEmail: "rfp@civic.example.gov",
    noticeUrl: "https://buyer.example.gov/rfp",
    cpvCodes: ["72413000"],
    documents: [],
    sourceMetadata: {},
    contentHash: "ch_4c_1",
    lastSyncedAt: "2026-12-17T00:00:00Z",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-17T00:00:00Z",
    ...overrides,
  };
}

describe("Phase 4C — Advanced Multi-Pass Intelligence Suite", () => {
  it("routes short docs to single-pass and complex multi-section docs to selective multi-pass with cross-section resolution & >15 merged requirements", () => {
    const shortDoc = makeDoc({
      extractedText: "--- PAGE 1 ---\n1. Overview\nSubmit proposal in English by February 15, 2027 at 17:00 UTC to rfp@civic.example.gov.",
      pages: [
        {
          pageNumber: 1,
          text: "1. Overview\nSubmit proposal in English by February 15, 2027 at 17:00 UTC to rfp@civic.example.gov.",
          nonWhitespaceChars: 80,
        },
      ],
    });
    const shortPlan = buildExtractionPlan([shortDoc]);
    expect(shortPlan.mode).toBe("single_pass");
    expect(shortPlan.chunks).toHaveLength(1);
    expect(shortPlan.coverage.coverageComplete).toBe(true);

    // Complex multi-page PDF > 9.5k tokens with Section 2 cross-referencing Section 3: Data Sheet on p.18
    const longFiller = "Technical interface specification details regarding workflow audit logging, role permissions, API webhooks, accessibility testing, backup schedules and governance compliance. ".repeat(
      260
    );
    const pages = [
      {
        pageNumber: 1,
        text: "SECTION 1: INVITATION TO PROPOSERS\nSubmission Deadline: Refer to Section 3: Data Sheet for final closing date and portal instructions.",
        nonWhitespaceChars: 130,
      },
      {
        pageNumber: 2,
        text: `SECTION 2: GENERAL TECHNICAL SCOPE\n${longFiller}`,
        nonWhitespaceChars: longFiller.length,
      },
      {
        pageNumber: 3,
        text: `SECTION 3: DATA SHEET\nClosing Date | February 15, 2027 | 17:00 CET\nMinimum Turnover: USD 2,000,000\nCertified ISO 27001 or SOC 2 Type 2 required.`,
        nonWhitespaceChars: 140,
      },
    ];
    const complexDoc = makeDoc({
      totalPages: 3,
      pages,
      extractedText: pages.map((p) => `--- PAGE ${p.pageNumber} ---\n${p.text}`).join("\n"),
    });

    const parsedSections = parseDocumentSections([complexDoc]);
    const sec1 = parsedSections.find((s) => s.title.includes("INVITATION"));
    expect(sec1?.resolvedTargets.some((r) => r.targetSectionTitle.includes("DATA SHEET"))).toBe(true);

    const complexPlan = buildExtractionPlan([complexDoc]);
    expect(complexPlan.mode).toBe("selective_multi_pass");
    expect(complexPlan.chunks.length).toBeGreaterThanOrEqual(2);
    expect(
      complexPlan.chunks.some((c) => c.sections.some((s) => s.title.includes("DATA SHEET")))
    ).toBe(true);

    // Merging > 15 unique candidates preserves all distinct requirements without truncating at 15
    const pass1 = Array.from({ length: 12 }, (_, idx) => ({
      category: "capability" as const,
      mandatoryClassification: "mandatory" as const,
      originalRequirementText: `Pass 1 technical requirement item ${idx + 1} with distinct integration target ${idx + 1}`,
      structuredCondition: null,
      documentId: "doc_1",
      pageNumber: 1,
      supportingQuotation: `Pass 1 technical requirement item ${idx + 1} with distinct integration target ${idx + 1}`,
      isWaiver: false,
    }));
    const pass2 = Array.from({ length: 10 }, (_, idx) => ({
      category: "security" as const,
      mandatoryClassification: "mandatory" as const,
      originalRequirementText: `Pass 2 security requirement item ${idx + 1} enforcing control ID-${idx + 100}`,
      structuredCondition: null,
      documentId: "doc_1",
      pageNumber: 3,
      supportingQuotation: `Pass 2 security requirement item ${idx + 1} enforcing control ID-${idx + 100}`,
      isWaiver: false,
    }));
    const merged = mergeAndDeduplicateCandidates([pass1, pass2, [pass1[0]]]);
    expect(merged).toHaveLength(22);
  });

  it("extracts typed deadline roles, cover tables, written dates, and addendum extensions while rejecting unconfirmed deadline inference", () => {
    expect(classifyTimelineRole("RFP Issued: November 20, 2026")).toBe("publication");
    expect(classifyTimelineRole("Clarification questions due December 12, 2026")).toBe("clarification");
    expect(classifyTimelineRole("Confirmation of Intent to Submit: January 5, 2027")).toBe("registration");
    expect(classifyTimelineRole("Public Bid Opening: February 16, 2027")).toBe("opening");
    expect(classifyTimelineRole("Target Website Launch: June 30, 2027")).toBe("contract_delivery");
    expect(classifyTimelineRole("Proposal Submission Deadline: February 15, 2027 17:00 CET")).toBe("submission");

    const mainDoc = makeDoc({
      id: "doc_main",
      documentRole: "primary_notice",
      pages: [
        {
          pageNumber: 1,
          text: [
            "SOLICITATION TIMELINE",
            "RFP Issued: November 10, 2026",
            "Written Questions Due: December 18, 2026 at 5:00 PM EST",
            "Intent to Submit Deadline: January 4, 2027 at 5:00 PM EST",
            "Closing Date: January 15, 2027 23:59 CET",
            "Bid Opening: January 16, 2027 at 10:00 CET",
            "Target Website Launch: May 1, 2027",
          ].join("\n"),
          nonWhitespaceChars: 300,
        },
        {
          pageNumber: 2,
          text: "Note: Offers must remain valid. Delivery date per Section 3: Data Sheet.",
          nonWhitespaceChars: 60,
        },
      ],
      extractedText: [
        "--- PAGE 1 ---",
        "SOLICITATION TIMELINE",
        "RFP Issued: November 10, 2026",
        "Written Questions Due: December 18, 2026 at 5:00 PM EST",
        "Intent to Submit Deadline: January 4, 2027 at 5:00 PM EST",
        "Closing Date: January 15, 2027 23:59 CET",
        "Bid Opening: January 16, 2027 at 10:00 CET",
        "Target Website Launch: May 1, 2027",
        "--- PAGE 2 ---",
        "Note: Offers must remain valid. Delivery date per Section 3: Data Sheet.",
      ].join("\n"),
    });

    const addendumDoc = makeDoc({
      id: "doc_addendum_2",
      title: "Addendum 2",
      documentRole: "addendum",
      pages: [
        {
          pageNumber: 1,
          text: "Addendum 2: Deadline is hereby extended from January 15, 2027 to the fourteenth day of February, 2027 at 18:00 CET.",
          nonWhitespaceChars: 110,
        },
      ],
      extractedText:
        "--- PAGE 1 ---\nAddendum 2: Deadline is hereby extended from January 15, 2027 to the fourteenth day of February, 2027 at 18:00 CET.",
    });

    const report = extractDeadlineIntelligence({
      documents: [mainDoc, addendumDoc],
      now: new Date("2026-12-17T12:00:00Z"),
    });

    expect(report.publicationDates[0]?.dateIso).toBe("2026-11-10");
    expect(report.clarificationDeadlines[0]?.dateIso).toBe("2026-12-18");
    expect(report.registrationDeadlines[0]?.dateIso).toBe("2027-01-04");
    expect(report.openingDates[0]?.dateIso).toBe("2027-01-16");
    expect(report.contractDeliveryDates[0]?.dateIso).toBe("2027-05-01");
    expect(report.status).toBe("open");
    expect(report.confirmedSubmissionDeadline?.dateIso).toBe("2027-02-14");
    expect(report.confirmedSubmissionDeadline?.time24h).toBe("18:00");
    expect(report.confirmedSubmissionDeadline?.timezone).toBe("CET");
    expect(report.submissionDeadlines.find((d) => d.dateIso === "2027-01-15")?.supersededByAmendment).toBe(true);
    expect(report.unresolvedCrossReferences.length).toBeGreaterThanOrEqual(1);

    // Non-submission dates must never be inferred as confirmed submission deadline
    const questionsOnlyDoc = makeDoc({
      extractedText: "--- PAGE 1 ---\nQuestions due January 10, 2027. Target launch June 2027.",
      pages: [
        {
          pageNumber: 1,
          text: "Questions due January 10, 2027. Target launch June 2027.",
          nonWhitespaceChars: 55,
        },
      ],
    });
    const noSub = extractDeadlineIntelligence({
      documents: [questionsOnlyDoc],
      now: new Date("2026-12-17T12:00:00Z"),
    });
    expect(noSub.status).toBe("not_stated");
    expect(noSub.confirmedSubmissionDeadline).toBeNull();
  });

  it("detects wrong page citations, incomplete ellipsis quotes, semantic number/polarity mismatches, and contradictions", () => {
    const pages = [
      { pageNumber: 1, text: "Introduction and overview.", nonWhitespaceChars: 24 },
      {
        pageNumber: 2,
        text: "Certified ISO 27001 is preferred but not required. Minimum turnover is USD 500,000.",
        nonWhitespaceChars: 75,
      },
    ];
    const doc = makeDoc({
      totalPages: 2,
      pages,
      extractedText: pages.map((p) => `--- PAGE ${p.pageNumber} ---\n${p.text}`).join("\n"),
    });

    // Wrong page number (cited 1, actually page 2) + incomplete ellipsis check
    const wrongPageCheck = verifyAdvancedRequirementEvidence(
      {
        category: "financial",
        mandatoryClassification: "mandatory",
        originalRequirementText: "Minimum turnover is USD 500,000.",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 1,
        supportingQuotation: "Minimum turnover is USD 500,000.",
        isWaiver: false,
      },
      [doc]
    );
    expect(wrongPageCheck.status).toBe("verified_verbatim");
    expect(wrongPageCheck.pageReferenceAccurate).toBe(false);
    expect(wrongPageCheck.verifiedPageNumber).toBe(2);

    const incompleteCheck = verifyAdvancedRequirementEvidence(
      {
        category: "financial",
        mandatoryClassification: "mandatory",
        originalRequirementText: "Minimum turnover",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 2,
        supportingQuotation: "Minimum turnover is USD...",
        isWaiver: false,
      },
      [doc]
    );
    expect(incompleteCheck.incompleteQuotation).toBe(true);

    // Separate meaning alignment check catches inflated $2,000,000 claim vs $500,000 quote & preferred-as-mandatory
    const semanticNumMismatch = verifyRequirementSemanticAlignment({
      candidate: {
        category: "financial",
        mandatoryClassification: "mandatory",
        originalRequirementText: "Proposers must have annual turnover of USD 2,000,000.",
        supportingQuotation: "Minimum turnover is USD 500,000.",
      },
    });
    expect(semanticNumMismatch.aligned).toBe(false);
    expect(semanticNumMismatch.issues[0]).toContain("numeric_mismatch");

    const semanticModality = verifyRequirementSemanticAlignment({
      candidate: {
        category: "certification",
        mandatoryClassification: "mandatory",
        originalRequirementText: "ISO 27001 certification required.",
        supportingQuotation: "Certified ISO 27001 is preferred but not required.",
      },
    });
    expect(semanticModality.aligned).toBe(false);
    expect(semanticModality.issues).toContain("modality_overstated_as_mandatory");

    // Contradiction check detects conflicting experience tenure (3 years vs 5 years)
    const { contradictions } = detectContradictionsAndSupersededClauses({
      documents: [doc],
      requirements: [
        {
          id: "r1",
          schemaVersion: 1,
          category: "experience",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Minimum 3 years firm website experience.",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Minimum 3 years firm website experience.",
          evidenceVerificationStatus: "verified_verbatim",
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "ok",
        },
        {
          id: "r2",
          schemaVersion: 1,
          category: "experience",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Firm must have at least 5 years agency website experience.",
          structuredCondition: null,
          documentId: doc.id,
          pageNumber: 2,
          supportingQuotation: "Firm must have at least 5 years agency website experience.",
          evidenceVerificationStatus: "verified_verbatim",
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "ok",
        },
      ],
    });
    expect(contradictions.length).toBeGreaterThanOrEqual(1);
    expect(contradictions[0].category).toBe("experience");
  });

  it("handles OR alternatives, JV partnering, SME conditional exemptions, financial checks, and incomplete coverage gates in decision engine", () => {
    const bundle = makeApexGovBundle();
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const text = [
      "Closing Date: February 15, 2027 17:00 UTC.",
      "Submit proposals via email in English or French to rfp@civic.example.gov.",
      "Offerors must hold ISO 27001 or SOC 2 Type 2 certification.",
      "Minimum annual turnover USD 2,000,000 with liquidity ratio >= 1.2.",
      "Professional Liability Insurance required.",
      "Performance Bond not required at proposal stage (due prior to contract award).",
      "Joint Venture or consortium arrangements are permitted.",
    ].join("\n");
    const doc = makeDoc({
      extractedText: `--- PAGE 1 ---\n${text}`,
      pages: [{ pageNumber: 1, text, nonWhitespaceChars: text.length }],
    });

    const candidates = [
      {
        category: "timeline" as const,
        mandatoryClassification: "mandatory" as const,
        originalRequirementText: "Closing Date: February 15, 2027 17:00 UTC.",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 1,
        supportingQuotation: "Closing Date: February 15, 2027 17:00 UTC.",
        isWaiver: false,
      },
      {
        category: "certification" as const,
        mandatoryClassification: "mandatory" as const,
        originalRequirementText: "Offerors must hold ISO 27001 or SOC 2 Type 2 certification.",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 1,
        supportingQuotation: "Offerors must hold ISO 27001 or SOC 2 Type 2 certification.",
        isWaiver: false,
      },
      {
        category: "financial" as const,
        mandatoryClassification: "mandatory" as const,
        originalRequirementText: "Minimum annual turnover USD 2,000,000 with liquidity ratio >= 1.2.",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 1,
        supportingQuotation: "Minimum annual turnover USD 2,000,000 with liquidity ratio >= 1.2.",
        isWaiver: false,
      },
      {
        category: "insurance" as const,
        mandatoryClassification: "mandatory" as const,
        originalRequirementText: "Professional Liability Insurance required.",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 1,
        supportingQuotation: "Professional Liability Insurance required.",
        isWaiver: false,
      },
      {
        category: "financial" as const,
        mandatoryClassification: "mandatory" as const,
        originalRequirementText:
          "Performance Bond not required at proposal stage (due prior to contract award).",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 1,
        supportingQuotation:
          "Performance Bond not required at proposal stage (due prior to contract award).",
        isWaiver: false,
      },
      {
        category: "eligibility" as const,
        mandatoryClassification: "informational" as const,
        originalRequirementText: "Joint Venture or consortium arrangements are permitted.",
        structuredCondition: null,
        documentId: doc.id,
        pageNumber: 1,
        supportingQuotation: "Joint Venture or consortium arrangements are permitted.",
        isWaiver: false,
      },
    ];

    // Complete coverage -> verified Bid for Apex Digital Gov LLC
    const bidEval = verifyAndEvaluateRequirements({
      opportunity: makeOpp({ isExpired: false }),
      jobId: "job_4c_bid",
      documents: [doc],
      candidates,
      profile,
      bundle,
      now: new Date("2026-12-17T12:00:00Z"),
    });
    expect(bidEval.decisionRecommendation).toBe("Bid");
    expect(bidEval.jointVenturePermitted).toBe(true);
    expect(bidEval.requirements[1].logicalOperator).toBe("OR");
    expect(bidEval.requirements[1].companyMatchingStatus).toBe("matched");
    expect(bidEval.requirements[2].companyMatchingStatus).toBe("matched");
    expect(bidEval.requirements[4].companyMatchingStatus).toBe("waived");

    // Incomplete coverage blocks Bid even when every extracted requirement matched!
    const incompleteCovEval = verifyAndEvaluateRequirements({
      opportunity: makeOpp({ isExpired: false }),
      jobId: "job_4c_incomplete",
      documents: [doc],
      candidates,
      profile,
      bundle,
      coverage: {
        mode: "selective_multi_pass",
        totalSections: 6,
        processedSections: 5,
        skippedBoilerplateSections: 0,
        omittedRelevantSections: [
          { documentId: doc.id, title: "Annex C Pricing", pageRange: "p.19", estimatedTokens: 4500 },
        ],
        totalChunksPlanned: 2,
        chunksExecuted: 2,
        crossReferencesResolved: [],
        coverageComplete: false,
        incompleteReasons: ["1 non-boilerplate section(s) omitted due to multi-pass token budget."],
      },
      now: new Date("2026-12-17T12:00:00Z"),
    });
    expect(incompleteCovEval.decisionRecommendation).toBe("Ask");
    expect(incompleteCovEval.coverageComplete).toBe(false);
  });

  it("enforces versioned cache isolation and marks provider timeouts as uncertain_timeout instead of $0 released", async () => {
    const bundle = makeApexGovBundle();
    const opp = makeOpp();
    const usageUpdates: Array<{ status: string; cost: number | null }> = [];
    const jobRow = {
      id: "job_timeout_1",
      user_id: "user_apex",
      company_id: "comp_apex",
      discovered_opportunity_id: opp.id,
      brief_id: null,
      idempotency_key: "ik_timeout",
      inngest_event_id: null,
      profile_version: 4,
      evaluation_version: 2, // Old Phase 4B evaluation version -> MUST NOT satisfy Phase 4C cache!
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
      extracted_requirements_json: null,
      analysis_summary_json: null,
      estimated_cost_usd: 0,
      provider_model: null as string | null,
      error_message: null as string | null,
      raw_candidates_json: null,
      started_at: null,
      completed_at: null,
      cancelled_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const mockQuery: QueryExecutor = async (rawSql, params = []) => {
      const s = rawSql.replace(/\s+/g, " ").trim();
      if (s.includes("FROM analysis_jobs") && s.includes("WHERE id = $1")) {
        return params[0] === jobRow.id && params[1] === "user_apex" ? [jobRow] : [];
      }
      if (s.includes("FROM analysis_jobs") && s.includes("AND evaluation_version = $7")) {
        // Stale v2 completed row does not match v3
        expect(params[6]).toBe(ANALYSIS_EVALUATION_VERSION);
        return [];
      }
      if (s.includes("INSERT INTO ai_usage_logs") || s.includes("FROM ai_budget_policies")) {
        return [{ id: "ai_res_timeout_1" }];
      }
      if (s.includes("UPDATE ai_usage_logs")) {
        usageUpdates.push({
          status: String(params[2]),
          cost: params[6] !== undefined ? Number(params[6]) : null,
        });
        return [];
      }
      if (s.includes("UPDATE analysis_jobs")) {
        jobRow.stage = String(params[2]);
        jobRow.error_message = params[18] ? String(params[18]) : null;
        return [jobRow];
      }
      return [];
    };

    await expect(
      runDurableAnalysisWorkflow(
        { jobId: jobRow.id, userId: "user_apex", opportunityId: opp.id },
        {
          query: mockQuery,
          getOpportunity: async () => opp,
          getBundle: async () => bundle,
          fetchImpl: vi.fn(
            async () =>
              new Response("<html><body><p>English RFP notice due Feb 15, 2027.</p></body></html>", {
                status: 200,
                headers: { "content-type": "text/html" },
              })
          ) as unknown as typeof fetch,
          dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
          requirementExtractor: {
            modelId: "google/gemini-2.5-flash-lite",
            async extractRequirements() {
              const timeoutErr = new Error("The operation timed out after 45000ms.");
              timeoutErr.name = "TimeoutError";
              throw timeoutErr;
            },
          },
          linkWorkspace: async () => undefined,
        }
      )
    ).rejects.toThrow(/timed out/i);

    expect(usageUpdates.some((u) => u.status === "uncertain_timeout")).toBe(true);
    const uncertainUpdate = usageUpdates.find((u) => u.status === "uncertain_timeout")!;
    expect(uncertainUpdate.cost).toBeGreaterThan(0);
  });

  it("extracts stacked 'Submittal Due on or Before:' labels without misclassifying colon schedules, and prioritizes GMT+6:00 over BST", () => {
    const doc = makeDoc({
      extractedText: [
        "--- PAGE 1 ---",
        "RFP Schedule",
        "Submittal Due on or Before:",
        "3:00:00 PM PST on Friday, January 11, 2027",
        "Dec 18, 2026: Written questions due by email",
        "January 22, 2027 at 2:00 PM BST/GMT+6:00: Final evaluation briefing",
      ].join("\n"),
      pages: [
        {
          pageNumber: 1,
          text: [
            "RFP Schedule",
            "Submittal Due on or Before:",
            "3:00:00 PM PST on Friday, January 11, 2027",
            "Dec 18, 2026: Written questions due by email",
            "January 22, 2027 at 2:00 PM BST/GMT+6:00: Final evaluation briefing",
          ].join("\n"),
          nonWhitespaceChars: 220,
        },
      ],
    });

    const intel = extractDeadlineIntelligence({
      documents: [doc],
      now: new Date("2026-12-17T18:00:00Z"),
    });

    expect(intel.confirmedSubmissionDeadline?.dateIso).toBe("2027-01-11");
    expect(intel.confirmedSubmissionDeadline?.time24h).toBe("15:00");
    expect(intel.confirmedSubmissionDeadline?.timezone).toBe("PST");
    expect(intel.clarificationDeadlines.length).toBeGreaterThanOrEqual(1);

    const friendsDoc = makeDoc({
      extractedText: "--- PAGE 1 ---\nDec 18, 2026: Answers posted\nJan 18, 2027 at 5:00 PM CST: Proposals due to buyer",
      pages: [
        {
          pageNumber: 1,
          text: "Dec 18, 2026: Answers posted\nJan 18, 2027 at 5:00 PM CST: Proposals due to buyer",
          nonWhitespaceChars: 80,
        },
      ],
    });
    const friendsIntel = extractDeadlineIntelligence({
      documents: [friendsDoc],
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(friendsIntel.confirmedSubmissionDeadline?.dateIso).toBe("2027-01-18");
    expect(friendsIntel.confirmedSubmissionDeadline?.time24h).toBe("17:00");
    expect(friendsIntel.confirmedSubmissionDeadline?.timezone).toBe("CST");

    const bangladeshDoc = makeDoc({
      extractedText: "--- PAGE 1 ---\nBid submission deadline: January 20, 2027 at 2:00 PM BST/GMT+6:00",
      pages: [
        {
          pageNumber: 1,
          text: "Bid submission deadline: January 20, 2027 at 2:00 PM BST/GMT+6:00",
          nonWhitespaceChars: 65,
        },
      ],
    });
    const bdIntel = extractDeadlineIntelligence({
      documents: [bangladeshDoc],
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(bdIntel.confirmedSubmissionDeadline?.timezone).toBe("UTC+6:00");
    expect(bdIntel.confirmedSubmissionDeadline?.dateIso).toBe("2027-01-20");
    expect(bdIntel.confirmedSubmissionDeadline?.time24h).toBe("14:00");
  });

  it("matches verified registration/compliance certs & dual-mode email PDF submissions while keeping unseen forms unknown", () => {
    const bundle = makeApexGovBundle({
      capabilities: [
        {
          id: "cap_reg_inc",
          companyId: "comp_apex",
          category: "registration",
          name: "Certificate of Incorporation & Tax Compliance Certificate",
          serviceTier: null,
          customCategory: null,
          issuer: "MN SOS",
          issuedAt: "2020-01-01",
          expiresAt: null,
          evidenceNote: "Active MN entity",
          verified: true,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
        },
        {
          id: "cap_iso",
          companyId: "comp_apex",
          category: "certification",
          name: "ISO 27001",
          serviceTier: null,
          customCategory: null,
          issuer: "BSI",
          issuedAt: "2025-01-01",
          expiresAt: "2028-01-01",
          evidenceNote: "Current certificate",
          verified: true,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
        },
      ],
    });
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const doc = makeDoc({
      extractedText: [
        "--- PAGE 1 ---",
        "Bidders must provide valid Business Registration and Tax Compliance Certificate.",
        "Platform must comply with ISO 27001 security standards.",
        "Proposers must submit signed Non-Collusion Affidavit form attached in Annex B.",
        "Proposals may be submitted in sealed envelopes or by e-mail in PDF to bids@buyer.example.org.",
      ].join("\n"),
      pages: [
        {
          pageNumber: 1,
          text: [
            "Bidders must provide valid Business Registration and Tax Compliance Certificate.",
            "Platform must comply with ISO 27001 security standards.",
            "Proposers must submit signed Non-Collusion Affidavit form attached in Annex B.",
            "Proposals may be submitted in sealed envelopes or by e-mail in PDF to bids@buyer.example.org.",
          ].join("\n"),
          nonWhitespaceChars: 300,
        },
      ],
    });

    const evaluated = verifyAndEvaluateRequirements({
      jobId: "job_reg_compliance_1",
      candidates: [
        {
          category: "registration",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Valid Business Registration and Tax Compliance Certificate required.",
          structuredCondition: { type: "registration", operator: "has_verified", expectedValue: "Business Registration" },
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Bidders must provide valid Business Registration and Tax Compliance Certificate.",
          isWaiver: false,
        },
        {
          category: "security",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Platform must comply with ISO 27001 security standards.",
          structuredCondition: { type: "certification", operator: "has_verified", expectedValue: "ISO 27001" },
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Platform must comply with ISO 27001 security standards.",
          isWaiver: false,
        },
        {
          category: "other",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Submit signed Non-Collusion Affidavit form attached in Annex B.",
          structuredCondition: { type: "compliance_form", operator: "has_verified", expectedValue: "Non-Collusion Affidavit" },
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Proposers must submit signed Non-Collusion Affidavit form attached in Annex B.",
          isWaiver: false,
        },
        {
          category: "submission",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Submit sealed envelope or e-mail in PDF to bids@buyer.example.org.",
          structuredCondition: { type: "submission", operator: "equals", expectedValue: "email or sealed" },
          documentId: doc.id,
          pageNumber: 1,
          supportingQuotation: "Proposals may be submitted in sealed envelopes or by e-mail in PDF to bids@buyer.example.org.",
          isWaiver: false,
        },
      ],
      documents: [doc],
      opportunity: makeOpp({ contactEmail: "bids@buyer.example.org", submissionRoute: "email" }),
      profile,
      bundle,
      deadlineReport: extractDeadlineIntelligence({
        documents: [doc],
        fallbackDeadlineIso: "2027-02-15T17:00:00Z",
        now: new Date("2026-12-17T18:00:00Z"),
      }),
    });

    const byText = (sub: string) =>
      evaluated.requirements.find((r) => r.originalRequirementText.includes(sub))!;
    expect(byText("Business Registration").companyMatchingStatus).toBe("matched");
    expect(byText("ISO 27001").companyMatchingStatus).toBe("matched");
    expect(byText("Non-Collusion Affidavit").companyMatchingStatus).toBe("unknown");
    expect(byText("e-mail in PDF").companyMatchingStatus).toBe("matched");
  });

  it("normalizes typographic curly apostrophes in verbatim evidence checks and prefers timezone-qualified submission deadlines", () => {
    const frenchDoc = makeDoc({
      extractedText: [
        "--- PAGE 1 ---",
        "Proposal Submission Deadline: 2027-01-15 · 14:30 · Buyer local time (timezone unspecified)",
        "Country: Bangladesh",
        "Les manifestations d'intérêt doivent démontrer l'innovation financière avant le 15 janvier 2027.",
        "Expressions must be delivered by 15 January 2027 at 14:30 hours local time (BST/GMT+6:00).",
      ].join("\n"),
      pages: [
        {
          pageNumber: 1,
          text: [
            "Proposal Submission Deadline: 2027-01-15 · 14:30 · Buyer local time (timezone unspecified)",
            "Country: Bangladesh",
            "Les manifestations d'intérêt doivent démontrer l'innovation financière avant le 15 janvier 2027.",
            "Expressions must be delivered by 15 January 2027 at 14:30 hours local time (BST/GMT+6:00).",
          ].join("\n"),
          nonWhitespaceChars: 240,
        },
      ],
    });

    const dl = extractDeadlineIntelligence({
      documents: [frenchDoc],
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(dl.confirmedSubmissionDeadline?.dateIso).toBe("2027-01-15");
    expect(dl.confirmedSubmissionDeadline?.timezone).toBe("UTC+6:00");

    const bundle = makeApexGovBundle();
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const ev = verifyAndEvaluateRequirements({
      jobId: "job_fr_curly",
      documents: [frenchDoc],
      opportunity: makeOpp({ internationalEligible: true }),
      profile,
      bundle,
      deadlineReport: dl,
      candidates: [
        {
          category: "capability",
          mandatoryClassification: "preferred",
          originalRequirementText: "Démontrer l'innovation financière.",
          structuredCondition: null,
          documentId: frenchDoc.id,
          pageNumber: 1,
          supportingQuotation: "démontrer l’innovation financière",
          isWaiver: false,
        },
        {
          category: "geography",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Country: Bangladesh",
          structuredCondition: null,
          documentId: frenchDoc.id,
          pageNumber: 1,
          supportingQuotation: "Country: Bangladesh",
          isWaiver: false,
        },
      ],
    });

    expect(ev.requirements[0].evidenceVerificationStatus).toBe("verified_verbatim");
    expect(ev.requirements[1].companyMatchingStatus).toBe("matched");
  });

  it("handles plural clarifications, multi-line Data Sheet labels, wrapped month-day dates, HTML inline punctuation, and nationals-only individual services", async () => {
    const wrappedAndStacked = makeDoc({
      extractedText: [
        "--- PAGE 8 ---",
        "Deadline for submitting requests for clarifications / questions:",
        "31 August 2026 before 18:00 CET.",
        "--- PAGE 9 ---",
        "14. Deadline for",
        "proposal",
        "submission",
        "Date: 14 September 2026",
        "Time: 18:00",
        "Time zone: CET",
      ].join("\n"),
      pages: [
        {
          pageNumber: 8,
          text: [
            "Deadline for submitting requests for clarifications / questions:",
            "31 August 2026 before 18:00 CET.",
          ].join("\n"),
          nonWhitespaceChars: 95,
        },
        {
          pageNumber: 9,
          text: [
            "14. Deadline for",
            "proposal",
            "submission",
            "Date: 14 September 2026",
            "Time: 18:00",
            "Time zone: CET",
          ].join("\n"),
          nonWhitespaceChars: 90,
        },
      ],
    });
    const dlBm02 = extractDeadlineIntelligence({
      documents: [wrappedAndStacked],
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(dlBm02.clarificationDeadlines.some((c) => c.dateIso === "2026-08-31")).toBe(true);
    expect(dlBm02.confirmedSubmissionDeadline?.dateIso).toBe("2026-09-14");
    expect(dlBm02.confirmedSubmissionDeadline?.time24h).toBe("18:00");
    expect(dlBm02.confirmedSubmissionDeadline?.timezone).toBe("CET");
    expect(dlBm02.isExpired).toBe(true);

    const wrappedMonthDay = makeDoc({
      extractedText: [
        "--- PAGE 9 ---",
        "5.4 Submission Instructions/Proposal Closing Date:",
        "Offerors must email proposals to cparker@cbtrust.org by no later than 4:00 p.m. EDT/EST on August",
        "21, 2026 (the \"Closing Date\").",
      ].join("\n"),
      pages: [
        {
          pageNumber: 9,
          text: [
            "5.4 Submission Instructions/Proposal Closing Date:",
            "Offerors must email proposals to cparker@cbtrust.org by no later than 4:00 p.m. EDT/EST on August",
            "21, 2026 (the \"Closing Date\").",
          ].join("\n"),
          nonWhitespaceChars: 170,
        },
      ],
    });
    const dlBm03 = extractDeadlineIntelligence({
      documents: [wrappedMonthDay],
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(dlBm03.confirmedSubmissionDeadline?.dateIso).toBe("2026-08-21");
    expect(dlBm03.confirmedSubmissionDeadline?.time24h).toBe("16:00");
    expect(dlBm03.isExpired).toBe(true);

    const frenchConflictDoc = makeDoc({
      extractedText: [
        "--- PAGE 1 ---",
        "Date limite de dépôt des candidatures: 12 janvier 2027",
        "Date de clôture: 13 janvier 2027",
      ].join("\n"),
      pages: [
        {
          pageNumber: 1,
          text: "Date limite de dépôt des candidatures: 12 janvier 2027\nClosing date: 13 janvier 2027",
          nonWhitespaceChars: 80,
        },
      ],
    });
    const dlFrConflict = extractDeadlineIntelligence({
      documents: [frenchConflictDoc],
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(dlFrConflict.status).toBe("conflicting");

    const { stripHtmlScriptsAndTags, sanitizeUntrustedDocumentText } = await import(
      "../lib/intelligence/document-intelligence"
    );
    const cleanedHtml = stripHtmlScriptsAndTags(
      `<p><span style="text-decoration: underline;">Only firms located in Minnesota will be considered</span>. Next text.</p>`
    );
    expect(cleanedHtml).toContain("Only firms located in Minnesota will be considered.");
    const decodedFr = sanitizeUntrustedDocumentText("charg&eacute; d'assister");
    expect(decodedFr.sanitizedText).toBe("chargé d'assister");

    const bundle = makeApexGovBundle();
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const natDoc = makeDoc({
      extractedText: "--- PAGE 1 ---\nRequest for Expressions of Interest for Individual Consulting Services for Nationals Only.",
      pages: [
        {
          pageNumber: 1,
          text: "Request for Expressions of Interest for Individual Consulting Services for Nationals Only.",
          nonWhitespaceChars: 85,
        },
      ],
    });
    const natEval = verifyAndEvaluateRequirements({
      jobId: "job_nat_indv",
      documents: [natDoc],
      opportunity: makeOpp({ country: "The Gambia" }),
      profile,
      bundle,
      candidates: [
        {
          category: "eligibility",
          mandatoryClassification: "mandatory",
          originalRequirementText: "Individual Consulting Services for Nationals Only.",
          structuredCondition: null,
          documentId: natDoc.id,
          pageNumber: 1,
          supportingQuotation:
            "Request for Expressions of Interest for Individual Consulting Services for Nationals Only.",
          isWaiver: false,
        },
      ],
    });
    expect(natEval.decisionRecommendation).toBe("Skip");
  });
});
