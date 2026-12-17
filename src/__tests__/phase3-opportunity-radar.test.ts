import { describe, expect, it, vi } from "vitest";
import type { QueryExecutor } from "../lib/briefs-db";
import type { CompanyProfileContext } from "../lib/company-context";
import type { CompanyWorkspaceBundle } from "../lib/company-dna-types";
import { inngestFunctions } from "../lib/inngest/functions";
import { normalizeUkContractsFinderRelease } from "../lib/radar/adapters/uk-contracts-finder";
import { normalizeWorldBankNotice } from "../lib/radar/adapters/world-bank";
import { RateLimitedHttpClient } from "../lib/radar/http-client";
import { matchOpportunityToCompany } from "../lib/radar/matching";
import {
  handleCronRadarSync,
  handleGetRadarOpportunities,
  handlePostAnalyzeOpportunity,
  handlePostRadarSync,
  handlePostSaveOpportunity,
} from "../lib/radar/radar-api-handlers";
import { syncSingleRadarSource } from "../lib/radar/sync-service";
import type {
  DiscoveredOpportunityRecord,
  RadarSourceHealthRecord,
} from "../lib/radar/types";
import { assertSafeExternalFetchUrl } from "../lib/radar/url-safety";
import type { BriefAnalysisResult } from "../lib/types";

function makeProfile(overrides: Partial<CompanyProfileContext> = {}): CompanyProfileContext {
  return {
    source: "database",
    companyId: "comp_uk_web",
    profileVersion: 3,
    evaluationVersion: 2,
    isConfigured: true,
    onboardingStatus: "completed",
    completenessPercent: 100,
    name: "Albion Digital Studio Ltd",
    location: "London, United Kingdom",
    registrationCountry: "United Kingdom",
    registrationRegion: "London",
    isUsBased: false,
    isMinnesotaFirm: false,
    isOverseasToUs: true,
    remoteAvailable: true,
    onsiteAvailable: true,
    geographicCoverage: ["United Kingdom", "Global (Remote)"],
    industriesServed: ["Public Sector", "Health"],
    verifiedLanguages: ["English"],
    verifiedCapabilities: [
      "Web design & development",
      "UI/UX design",
      "Accessibility (WCAG 2.1)",
      "Next.js",
      "TypeScript",
    ],
    verifiedCertifications: [],
    unverifiedCredentials: [],
    verifiedReferences: ["Camden Council — Public Web Portal"],
    verifiedReferencesCount: 2,
    experienceCount: 2,
    documentsCount: 1,
    personnelCount: 3,
    personnelCertifications: [],
    notes: [],
    ...overrides,
  };
}

function makeBundle(
  profile: CompanyProfileContext,
  techs: string[] = ["Next.js", "TypeScript", "WordPress", "Drupal"]
): CompanyWorkspaceBundle {
  return {
    company: {
      id: profile.companyId ?? "comp_1",
      ownerUserId: "user_a",
      name: profile.name,
      slug: "albion-digital",
      websiteUrl: "https://albion.example.co.uk",
      businessType: "Digital Studio",
      legalStructure: "Ltd",
      registrationCountry: profile.registrationCountry,
      hqCountry: profile.registrationCountry,
      hqRegion: profile.registrationRegion,
      registrationNumber: "UK-99102",
      foundedYear: 2020,
      employeeCount: "11-50",
      businessAddress: "London, UK",
      description: "Digital engineering studio",
      contactName: "Sam",
      contactEmail: "bids@albion.example.co.uk",
      contactPhone: null,
      languages: profile.verifiedLanguages,
      logoObjectKey: null,
      logoFileName: null,
      logoMimeType: null,
      primaryServices: ["Web design & development", "UI/UX design"],
      secondaryServices: ["Accessibility (WCAG 2.1)"],
      customServiceCategories: [],
      industriesServed: ["Public Sector", "Health"],
      technicalSkills: techs,
      deliveryCapacity: "2 concurrent teams",
      remoteAvailable: true,
      onsiteAvailable: true,
      geographicCoverage: ["United Kingdom", "Global (Remote)"],
      preferredContractMin: 25000,
      preferredContractMax: 300000,
      preferredContractCurrency: "GBP",
      supportedProjectTypes: ["Website Redesign", "Web Application"],
      onboardingStatus: "completed",
      onboardingStep: 5,
      completedSteps: [1, 2, 3, 4, 5],
      skippedSteps: [],
      onboardingCompletedAt: "2026-01-02T00:00:00Z",
      profileVersion: profile.profileVersion ?? 3,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
    },
    capabilities: [],
    experience: [
      {
        id: "exp_1",
        companyId: profile.companyId ?? "comp_1",
        projectTitle: "Council Public Web Portal & WCAG 2.1 Redesign",
        clientName: "Camden Council",
        sector: "Public Sector",
        industry: "Public Sector",
        location: "London, UK",
        contractValue: 95000,
        contractCurrency: "GBP",
        valueConfidential: false,
        startDate: null,
        completionDate: "2025-10-01",
        deliveryYear: 2025,
        summary: "Built accessible council CMS platform",
        technologies: ["Next.js", "TypeScript"],
        servicesDelivered: ["Web design & development"],
        portfolioUrl: null,
        supportingDocumentId: null,
        referenceAvailable: true,
        referenceContactName: "J. Cole",
        referenceContactEmail: "j.cole@example.gov.uk",
        referenceContactRole: "Head of Digital",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ],
    documents: [
      {
        id: "doc_1",
        companyId: profile.companyId ?? "comp_1",
        uploadedByUserId: "user_a",
        title: "Companies House Certificate",
        docType: "company_registration",
        customCategory: null,
        fileName: "cert.pdf",
        mimeType: "application/pdf",
        fileSizeBytes: 1200,
        hasStoredFile: true,
        issueDate: null,
        expirationDate: null,
        verificationStatus: "unverified",
        notes: null,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ],
    personnel: [],
    completeness: {
      completedCount: 7,
      totalCount: 7,
      percentage: 100,
      checks: [],
    },
  };
}

describe("Phase 3 — Opportunity Radar", () => {
  it("blocks unsafe SSRF localhost and private IP external URLs while allowing official HTTPS portals", () => {
    expect(() =>
      assertSafeExternalFetchUrl("https://127.0.0.1/internal")
    ).toThrow();
    expect(() =>
      assertSafeExternalFetchUrl("http://169.254.169.254/latest/meta-data")
    ).toThrow();
    expect(() =>
      assertSafeExternalFetchUrl("https://localhost:3000/api/secret")
    ).toThrow();
    expect(
      assertSafeExternalFetchUrl(
        "https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search",
        ["www.contractsfinder.service.gov.uk"]
      ).hostname
    ).toBe("www.contractsfinder.service.gov.uk");
  });

  it("normalizes UK Contracts Finder OCDS releases preserving UTC timezone, budget, CPV, and docs", () => {
    const fixedNow = new Date("2026-12-17T12:00:00Z");
    const norm = normalizeUkContractsFinderRelease(
      {
        ocid: "ocds-b5fd17-web-portal-1",
        id: "uuid-1234-1",
        date: "2026-12-16T10:00:00Z",
        buyer: { id: "GB-1", name: "Department for Science Innovation" },
        tender: {
          id: "CF-WEB-1",
          title: "Public Website Redesign & WCAG 2.1 Portal Development",
          description: "Modern headless CMS website redesign using Next.js and TypeScript.",
          datePublished: "2026-12-16T10:00:00Z",
          classification: { scheme: "CPV", id: "72413000", description: "World wide web site design services" },
          value: { amount: 120000, currency: "GBP" },
          tenderPeriod: { endDate: "2027-01-20T17:00:00Z" },
          suitability: { sme: true },
          items: [{ id: "1", deliveryAddresses: [{ region: "London", countryName: "United Kingdom" }] }],
          documents: [
            {
              id: "d1",
              documentType: "tenderNotice",
              description: "Opportunity Notice",
              url: "https://www.contractsfinder.service.gov.uk/Notice/uuid-1234",
              format: "text/html",
              language: "en",
            },
          ],
        },
      },
      fixedNow
    );

    expect(norm).not.toBeNull();
    expect(norm?.sourceId).toBe("uk_contracts_finder");
    expect(norm?.externalId).toBe("ocds-b5fd17-web-portal-1");
    expect(norm?.deadlineTimezone).toBe("UTC");
    expect(norm?.isExpired).toBe(false);
    expect(norm?.contractCurrency).toBe("GBP");
    expect(norm?.contractValueMax).toBe(120000);
    expect(norm?.cpvCodes).toContain("72413000");
    expect(norm?.documents).toHaveLength(1);
  });

  it("normalizes World Bank notices cleanly without guessing missing timezones", () => {
    const fixedNow = new Date("2026-12-17T12:00:00Z");
    const norm = normalizeWorldBankNotice(
      {
        id: "OP00999001",
        notice_type: "Request for Expression of Interest",
        noticedate: "15-Dec-2026",
        notice_lang_name: "English",
        submission_deadline_date: "2027-02-05T00:00:00Z",
        submission_deadline_time: "15:00",
        project_ctry_name: "Kenya",
        project_id: "P188888",
        project_name: "Digital Public Infrastructure Modernization",
        bid_reference_no: "KE-ICT-991-CS-QCBS",
        bid_description: "Web Portal Redesign and Citizen Services Platform",
        procurement_method_name: "Quality And Cost-Based Selection (QCBS)",
        contact_organization: "Ministry of ICT Kenya",
        contact_email: "procurement@ict.example.go.ke",
        notice_text: "<p>Open to international consulting firms. Submit EOI by email.</p>",
      },
      fixedNow
    );

    expect(norm).not.toBeNull();
    expect(norm?.sourceId).toBe("world_bank");
    expect(norm?.internationalEligible).toBe(true);
    expect(norm?.deadlineTimezone).toBeNull();
    expect(norm?.deadlineDisplay).toContain("Timezone not stated");
    expect(norm?.isExpired).toBe(false);
    expect(norm?.description).not.toContain("<p>");
  });

  it("enforces rate limiting and retries transient HTTP 429/503 responses", async () => {
    let calls = 0;
    const sleepCalls: number[] = [];
    const client = new RateLimitedHttpClient({
      minIntervalMs: 50,
      maxRetries: 2,
      allowedHosts: ["search.worldbank.org"],
      sleepImpl: async (ms) => {
        sleepCalls.push(ms);
      },
      fetchImpl: async () => {
        calls++;
        if (calls === 1) {
          return new Response("Too Many Requests", {
            status: 429,
            headers: { "retry-after": "1" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    const data = await client.getJson<{ ok: boolean }>(
      "https://search.worldbank.org/api/v2/procnotices?format=json"
    );
    expect(data.ok).toBe(true);
    expect(calls).toBe(2);
    expect(sleepCalls).toContain(1000);
  });

  it("differentiates two companies deterministically on relevance, eligibility, and win fit without fabricated claims", () => {
    const ukWebNotice: DiscoveredOpportunityRecord = {
      id: "opp_uk_web",
      sourceId: "uk_contracts_finder",
      externalId: "ocds-b5fd17-web-1",
      externalReference: "CF-WEB-1",
      title: "Government Web Design & Next.js Portal Redesign",
      buyerOrganization: "London Borough Digital Team",
      description:
        "Redesign public website using Next.js, TypeScript, and WCAG 2.1 accessibility standards. Restricted to UK-registered suppliers.",
      serviceCategory: "World wide web site design services",
      cpvCodes: ["72413000"],
      country: "United Kingdom",
      deliveryLocation: "London, United Kingdom",
      language: "English",
      publishedAt: "2026-12-16T10:00:00Z",
      submissionDeadlineAt: "2027-02-01T17:00:00Z",
      deadlineTimezone: "UTC",
      deadlineDisplay: "2027-02-01 · 17:00 UTC",
      isExpired: false,
      contractValueMin: 90000,
      contractValueMax: 150000,
      contractCurrency: "GBP",
      eligibilityRestrictions: ["Restricted to UK-registered suppliers"],
      internationalEligible: false,
      noticeUrl: "https://www.contractsfinder.service.gov.uk/Notice/123",
      documents: [],
      contactEmail: null,
      submissionRoute: "Portal",
      sourceMetadata: {},
      contentHash: "hash1",
      lastSyncedAt: "2026-12-17T00:00:00Z",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };

    const ukProfile = makeProfile();
    const ukMatch = matchOpportunityToCompany(ukWebNotice, ukProfile, makeBundle(ukProfile));

    const usCivilProfile = makeProfile({
      companyId: "comp_us_civil",
      name: "Midwest Road Builders Inc",
      registrationCountry: "United States",
      registrationRegion: "Texas",
      isUsBased: true,
      verifiedCapabilities: ["Road paving & highway engineering"],
      verifiedReferencesCount: 0,
    });
    const usBundle = makeBundle(usCivilProfile, ["AutoCAD"]);
    usBundle.company!.primaryServices = ["Highway paving"];
    usBundle.company!.industriesServed = ["Construction"];
    usBundle.company!.geographicCoverage = ["United States"];
    usBundle.experience = [];
    const usMatch = matchOpportunityToCompany(ukWebNotice, usCivilProfile, usBundle);

    expect(ukMatch.relevanceScore).toBeGreaterThan(usMatch.relevanceScore);
    expect(ukMatch.eligibilityStatus).toBe("likely_eligible");
    expect(ukMatch.winProbabilityBand).toBe("strong");

    expect(usMatch.eligibilityStatus).toBe("likely_ineligible");
    expect(usMatch.winProbabilityBand).toBe("stretch");
  });

  it("synchronizes source notices with deduplication, updates on hash change, and expired marking", async () => {
    const store = new Map<string, { id: string; external_id: string; content_hash: string; is_expired: boolean }>();
    let runsUpdated: unknown[] = [];
    let lockOwner: string | null = null;
    let lockExpiresAt: string | null = null;
    let fenceToken = 0;
    let cursorState: Record<string, unknown> = {};

    const mockQuery: QueryExecutor = async (rawSql, params = []) => {
      const sql = rawSql.replace(/\s+/g, " ");
      if (sql.includes("UPDATE radar_sync_runs r SET status = 'failed'")) return [];
      if (sql.includes("UPDATE radar_sources SET sync_lock_owner = $2")) {
        const nowStr = String(params[3]);
        if (!lockExpiresAt || lockExpiresAt <= nowStr) {
          lockOwner = String(params[1]);
          lockExpiresAt = String(params[2]);
          fenceToken += 1;
          return [
            {
              id: "uk_contracts_finder",
              name: "UK Contracts Finder",
              adapter_kind: "uk_contracts_finder_ocds",
              base_url: "https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search",
              auth_mode: "none",
              enabled: true,
              sync_interval_minutes: 360,
              rate_limit_ms: 400,
              max_pages_per_run: 2,
              cursor_state: cursorState,
              sync_lock_owner: lockOwner,
              sync_lock_expires_at: lockExpiresAt,
              sync_fence_token: fenceToken,
            },
          ];
        }
        return [];
      }
      if (sql.includes("UPDATE radar_sources SET sync_lock_expires_at = $4")) {
        if (lockOwner === params[1] && fenceToken === Number(params[2])) {
          lockExpiresAt = String(params[3]);
          return [{ id: "uk_contracts_finder" }];
        }
        return [];
      }
      if (sql.includes("INSERT INTO radar_sync_runs")) return [];
      if (sql.includes("SELECT id, external_id, content_hash, is_expired FROM discovered_opportunities")) {
        const src = String(params[0]);
        const extIds = Array.isArray(params[1]) ? (params[1] as string[]) : [];
        return extIds
          .map((ext) => store.get(`${src}::${ext}`))
          .filter((r): r is NonNullable<typeof r> => Boolean(r));
      }
      if (sql.includes("UPDATE discovered_opportunities") && sql.includes("SET last_synced_at = NOW()")) {
        return [];
      }
      if (sql.includes("INSERT INTO discovered_opportunities")) {
        const key = `${params[1]}::${params[2]}`;
        store.set(key, {
          id: String(params[0]),
          external_id: String(params[2]),
          content_hash: String(params[31]),
          is_expired: Boolean(params[20]),
        });
        return [];
      }
      if (sql.includes("SET is_expired = TRUE")) {
        return [{ id: "opp_expired_1" }];
      }
      if (sql.includes("UPDATE radar_sources SET last_synced_at = $4")) {
        if (lockOwner === params[1] && fenceToken === Number(params[2])) {
          if (params[4]) cursorState = JSON.parse(String(params[4]));
          lockOwner = null;
          lockExpiresAt = null;
          return [{ id: "uk_contracts_finder" }];
        }
        return [];
      }
      if (sql.includes("UPDATE radar_sync_runs SET status = $2")) {
        runsUpdated = params;
        return [];
      }
      return [];
    };

    const source: RadarSourceHealthRecord = {
      id: "uk_contracts_finder",
      name: "UK Contracts Finder",
      adapterKind: "uk_contracts_finder_ocds",
      baseUrl: "https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search",
      authMode: "none",
      licenseNote: null,
      enabled: true,
      syncIntervalMinutes: 360,
      rateLimitMs: 400,
      maxPagesPerRun: 2,
      cursorState: {},
      lastSyncedAt: null,
      lastSuccessAt: null,
      lastStatus: "never_synced",
      lastError: null,
      consecutiveFailures: 0,
      totalSyncedCount: 0,
    };

    let deadlineToggle = "2027-02-01T17:00:00Z";
    const mockAdapter = {
      id: "uk_contracts_finder" as const,
      name: "UK CF",
      adapterKind: "uk_contracts_finder_ocds",
      async fetchBatch() {
        const norm = normalizeUkContractsFinderRelease({
          ocid: "ocds-dedup-1",
          id: "u1-1",
          buyer: { name: "Test Buyer" },
          tender: {
            id: "T1",
            title: "Website Redesign",
            description: "Build accessible portal",
            tenderPeriod: { endDate: deadlineToggle },
          },
        });
        return {
          items: norm ? [norm] : [],
          nextCursorState: { nextUrl: null },
          pagesFetched: 1,
        };
      },
    };

    // Pass 1: initial insert
    const res1 = await syncSingleRadarSource(
      source,
      { triggeredByUserId: "user_a", triggerType: "manual" },
      { query: mockQuery, getAdapter: () => mockAdapter }
    );
    expect(res1.insertedCount).toBe(1);
    expect(res1.duplicateCount).toBe(0);
    expect(res1.expiredCount).toBe(1);

    // Pass 2: identical fetch -> deduplicated (0 inserts/updates, 1 duplicate)
    const res2 = await syncSingleRadarSource(
      source,
      { triggeredByUserId: "user_a", triggerType: "manual" },
      { query: mockQuery, getAdapter: () => mockAdapter }
    );
    expect(res2.insertedCount).toBe(0);
    expect(res2.updatedCount).toBe(0);
    expect(res2.duplicateCount).toBe(1);

    // Pass 3: changed deadline -> updatedCount = 1
    deadlineToggle = "2027-03-01T17:00:00Z";
    const res3 = await syncSingleRadarSource(
      source,
      { triggeredByUserId: "user_a", triggerType: "manual" },
      { query: mockQuery, getAdapter: () => mockAdapter }
    );
    expect(res3.updatedCount).toBe(1);
    expect(runsUpdated[1]).toBe("completed");
  });

  it("enforces authentication on all Radar API routes and protects CRON_SECRET", async () => {
    const noAuth = async () => ({ userId: null });
    expect(
      (
        await handleGetRadarOpportunities(
          new Request("http://localhost/api/radar/opportunities"),
          { getAuth: noAuth }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await handlePostRadarSync(
          new Request("http://localhost/api/radar/sync", { method: "POST" }),
          { getAuth: noAuth }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await handlePostSaveOpportunity(
          new Request("http://localhost/api/radar/opportunities/opp_1/save", {
            method: "POST",
          }),
          "opp_1",
          { getAuth: noAuth }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await handlePostAnalyzeOpportunity(
          new Request("http://localhost/api/radar/opportunities/opp_1/analyze", {
            method: "POST",
          }),
          "opp_1",
          { getAuth: noAuth }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await handleCronRadarSync(
          new Request("http://localhost/api/radar/sync", { method: "GET" })
        )
      ).status
    ).toBe(401);
  });

  it("caches opportunity AI qualification by user + contentHash + profileVersion to prevent duplicate OpenRouter spend", async () => {
    const profile = makeProfile({ profileVersion: 5 });
    const bundle = makeBundle(profile);
    const mockAnalysis: BriefAnalysisResult = {
      decision: "Bid",
      decisionReason: "Matches verified profile",
      projectName: { value: "Website Redesign", supportingText: "Website Redesign" },
      submissionMethod: { value: "portal", supportingText: "Portal" },
      inquiriesEmails: [],
      submissionEmails: { status: "none", value: [], supportingText: null },
      deadline: { value: "2027-02-01", supportingText: "2027-02-01" },
      deadlineCandidates: [],
      questionDeadlines: [],
      deadlineStatus: "open",
      overseasEligibility: { status: "eligible", supportingText: "UK firm" },
      eligibilityRules: { value: [], supportingText: null },
      unsupportedFields: [],
    };
    const analyzeMock = vi.fn(async (): Promise<BriefAnalysisResult> => mockAnalysis);

    const opp: DiscoveredOpportunityRecord = {
      id: "opp_cache_1",
      sourceId: "uk_contracts_finder",
      externalId: "ocds-1",
      externalReference: "CF-1",
      title: "Website Redesign",
      buyerOrganization: "UK Buyer",
      description: "Website Redesign using Next.js",
      serviceCategory: "Web design",
      cpvCodes: [],
      country: "United Kingdom",
      deliveryLocation: "London",
      language: "English",
      publishedAt: "2026-12-16T00:00:00Z",
      submissionDeadlineAt: "2027-02-01T17:00:00Z",
      deadlineTimezone: "UTC",
      deadlineDisplay: "2027-02-01 · 17:00 UTC",
      isExpired: false,
      contractValueMin: 80000,
      contractValueMax: 80000,
      contractCurrency: "GBP",
      eligibilityRestrictions: [],
      internationalEligible: false,
      noticeUrl: "https://www.contractsfinder.service.gov.uk/Notice/1",
      documents: [],
      contactEmail: null,
      submissionRoute: "Portal",
      sourceMetadata: {},
      contentHash: "hash_abc",
      lastSyncedAt: "2026-12-17T00:00:00Z",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };

    let cachedBriefId: string | null = null;
    const usageEvents: Array<{ cacheHit: boolean }> = [];

    const sharedDeps = {
      getAuth: async () => ({ userId: "user_a" }),
      getBundle: async () => bundle,
      getOpportunity: async () => opp,
      findCached: async () => (cachedBriefId ? { briefId: cachedBriefId } : null),
      analyze: analyzeMock,
      saveBrief: async () => {
        cachedBriefId = "brief_saved_99";
        return {
          id: "brief_saved_99",
          buyer: "UK Buyer",
          sourceUrl: opp.noticeUrl,
          addedAt: "2026-12-17T00:00:00Z",
          analysis: await analyzeMock(),
          isDemo: false,
        };
      },
      getSavedBrief: async (_u: string, id: string) => ({
        entry: {
          id,
          buyer: "UK Buyer",
          sourceUrl: opp.noticeUrl,
          addedAt: "2026-12-17T00:00:00Z",
          analysis: mockAnalysis,
          isDemo: false,
        },
        pastedText: "",
      }),
      linkWorkspace: async () => {},
      recordUsage: async (ev: { cacheHit: boolean }) => {
        usageEvents.push({ cacheHit: ev.cacheHit });
      },
    };

    // Call 1: invokes AI once
    const r1 = await handlePostAnalyzeOpportunity(
      new Request("http://localhost/api/radar/opportunities/opp_cache_1/analyze", {
        method: "POST",
      }),
      "opp_cache_1",
      sharedDeps
    );
    const j1 = (await r1.json()) as { briefId: string; cacheHit: boolean };
    expect(r1.status).toBe(200);
    expect(j1.cacheHit).toBe(false);
    expect(j1.briefId).toBe("brief_saved_99");
    expect(analyzeMock).toHaveBeenCalledTimes(2); // 1 direct + 1 inside mock saveBrief above

    const callsAfterFirst = analyzeMock.mock.calls.length;

    // Call 2: hits cache — analyzeMock MUST NOT be invoked again!
    const r2 = await handlePostAnalyzeOpportunity(
      new Request("http://localhost/api/radar/opportunities/opp_cache_1/analyze", {
        method: "POST",
      }),
      "opp_cache_1",
      sharedDeps
    );
    const j2 = (await r2.json()) as { briefId: string; cacheHit: boolean };
    expect(r2.status).toBe(200);
    expect(j2.cacheHit).toBe(true);
    expect(j2.briefId).toBe("brief_saved_99");
    expect(analyzeMock).toHaveBeenCalledTimes(callsAfterFirst);
    expect(usageEvents).toEqual([{ cacheHit: false }, { cacheHit: true }]);
  });

  it("exports durable Inngest Radar sync functions cleanly", () => {
    expect(inngestFunctions).toHaveLength(3);
    expect(inngestFunctions.map((fn) => fn.id("bidsift"))).toEqual([
      "bidsift-radar-scheduled-sync",
      "bidsift-radar-sync-requested",
      "bidsift-radar-analysis-requested",
    ]);
  });
});
