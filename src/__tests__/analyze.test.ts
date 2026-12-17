import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn().mockResolvedValue({ userId: "user_test_clerk" }),
}));

import { analyzeBrief } from "@/lib/analyze-brief";
import { evaluateDeadlines, sanitizeDeadlineCandidate } from "@/lib/dates";
import { OPENROUTER_API_URL, OPENROUTER_MODEL } from "@/lib/openrouter";
import { evaluateBriefRules } from "@/lib/rules";
import { parseBriefExtraction } from "@/lib/schema";
import { verifyExcerptAgainstSource } from "@/lib/verify-excerpt";
import { POST } from "@/app/api/analyze/route";
import {
  FIXTURE_CERTIFICATION_AND_REFERENCE_REQUIRED,
  FIXTURE_FULLY_VERIFIED_BID,
  FIXTURE_MINNESOTA_ONLY,
  FIXTURE_NO_SUBMISSION_EMAIL,
  FIXTURE_OVERSEAS_NOT_STATED,
} from "./fixtures";

const FIXED_NOW = new Date("2026-12-17T00:00:00Z");

function mockOpenRouterFetch(extractionPayload: unknown) {
  return vi.fn<typeof fetch>(async (input, init) => {
    expect(String(input)).toBe(OPENROUTER_API_URL);
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      model: string;
      response_format: { type: string; json_schema: { strict: boolean } };
    };
    expect(body.model).toBe(OPENROUTER_MODEL);
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify(extractionPayload),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });
}

describe("BRNND brief analyzer fixtures", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.OPENROUTER_API_KEY;
  });

  it("Fixture 1: overseas eligibility not stated -> Ask", async () => {
    const fetchImpl = mockOpenRouterFetch({
      projectName: {
        value: "Civic Arts Portal Redesign",
        supportingText: "REQUEST FOR PROPOSALS: Civic Arts Portal Redesign",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "Please email final proposal packages to rfp@portlandarts.example.org.",
      },
      inquiriesEmails: [],
      submissionEmails: {
        value: [
          {
            email: "rfp@portlandarts.example.org",
            purpose: "all_proposals",
            instruction: "Email final proposal packages",
            supportingText:
              "Please email final proposal packages to rfp@portlandarts.example.org.",
          },
        ],
        supportingText:
          "Please email final proposal packages to rfp@portlandarts.example.org.",
      },
      deadline: {
        value: "March 15, 2027 at 5:00 PM PST",
        supportingText:
          "Proposals must be submitted by March 15, 2027 at 5:00 PM PST.",
      },
      deadlineCandidates: [
        {
          value: "March 15, 2027 at 5:00 PM PST",
          dateIso: "2027-03-15",
          time24h: "17:00",
          timezone: "PST",
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "Proposals must be submitted by March 15, 2027 at 5:00 PM PST.",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        status: "not_stated",
        supportingText: null,
      },
      eligibilityRules: {
        value: null,
        supportingText: null,
      },
    });

    const result = await analyzeBrief(FIXTURE_OVERSEAS_NOT_STATED, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.decision).toBe("Ask");
    expect(result.overseasEligibility.status).toBe("not_stated");
    expect(result.projectName.value).toBe("Civic Arts Portal Redesign");
    expect(result.submissionEmails.status).toBe("verified");
    expect(result.submissionEmails.value?.[0]?.email).toBe(
      "rfp@portlandarts.example.org"
    );
    expect(result.deadline.value).toBe("March 15, 2027 at 5:00 PM PST");
    expect(result.eligibilityRules.value).toBeNull();
    expect(result.unsupportedFields).toEqual([]);
  });

  it("Fixture 2: Minnesota firms only -> Skip", async () => {
    const fetchImpl = mockOpenRouterFetch({
      projectName: {
        value: "North Star Transit Microsite",
        supportingText: "REQUEST FOR PROPOSALS: North Star Transit Microsite",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "Submit proposals by email to bids@northstartransit.example.org.",
      },
      inquiriesEmails: [],
      submissionEmails: {
        value: [
          {
            email: "bids@northstartransit.example.org",
            purpose: "all_proposals",
            instruction: "Submit proposals by email",
            supportingText:
              "Submit proposals by email to bids@northstartransit.example.org.",
          },
        ],
        supportingText:
          "Submit proposals by email to bids@northstartransit.example.org.",
      },
      deadline: {
        value: "April 10, 2027",
        supportingText: "Submission deadline: April 10, 2027.",
      },
      deadlineCandidates: [
        {
          value: "April 10, 2027",
          dateIso: "2027-04-10",
          time24h: null,
          timezone: null,
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText: "Submission deadline: April 10, 2027.",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        status: "ineligible",
        supportingText:
          "Eligibility: Participation is restricted to Minnesota firms only.",
      },
      eligibilityRules: {
        value: [
          {
            rule: "Restricted to Minnesota firms only",
            category: "geography",
            isWaiver: false,
            status: "ineligible",
            reason: "BRNND is an overseas studio, not a Minnesota firm.",
            supportingText:
              "Eligibility: Participation is restricted to Minnesota firms only. Vendors must be headquartered and registered in the State of Minnesota.",
          },
        ],
        supportingText:
          "Eligibility: Participation is restricted to Minnesota firms only.",
      },
    });

    const result = await analyzeBrief(FIXTURE_MINNESOTA_ONLY, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.decision).toBe("Skip");
    expect(result.overseasEligibility.status).toBe("ineligible");
    expect(result.eligibilityRules.value?.[0]?.status).toBe("ineligible");
    expect(result.unsupportedFields).toEqual([]);
  });

  it("Fixture 3: no submission email (inquiry email + portal only) -> submissionEmails null", async () => {
    const fetchImpl = mockOpenRouterFetch({
      projectName: {
        value: "Riverfront Wayfinding & Brand System",
        supportingText:
          "REQUEST FOR PROPOSALS: Riverfront Wayfinding & Brand System",
      },
      submissionMethod: {
        value: "portal",
        supportingText:
          "All proposals must be uploaded through the vendor portal at https://portal.riverfront.example.org by May 20, 2027.",
      },
      inquiriesEmails: ["procurement@riverfront.example.org"],
      submissionEmails: {
        value: null,
        supportingText: null,
      },
      deadline: {
        value: "May 20, 2027",
        supportingText:
          "All proposals must be uploaded through the vendor portal at https://portal.riverfront.example.org by May 20, 2027.",
      },
      deadlineCandidates: [
        {
          value: "May 20, 2027",
          dateIso: "2027-05-20",
          time24h: null,
          timezone: null,
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "All proposals must be uploaded through the vendor portal at https://portal.riverfront.example.org by May 20, 2027.",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        status: "eligible",
        supportingText:
          "International and overseas agencies are welcome to apply.",
      },
      eligibilityRules: {
        value: [
          {
            rule: "International and overseas agencies permitted",
            category: "geography",
            isWaiver: false,
            status: "verified",
            reason: "BRNND is an international/overseas agency.",
            supportingText:
              "International and overseas agencies are welcome to apply.",
          },
        ],
        supportingText:
          "International and overseas agencies are welcome to apply.",
      },
    });

    const result = await analyzeBrief(FIXTURE_NO_SUBMISSION_EMAIL, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.submissionEmails.status).toBe("none");
    expect(result.submissionEmails.value).toBeNull();
    expect(result.decision).toBe("Bid");
    expect(result.unsupportedFields).toEqual([]);
  });

  it("Bid only when overseas eligibility is permitted and all mandatory requirements match BRNND profile", async () => {
    const fetchImpl = mockOpenRouterFetch({
      projectName: {
        value: "Global Climate Observatory Website",
        supportingText:
          "REQUEST FOR PROPOSALS: Global Climate Observatory Website",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "Send proposals directly to tenders@climateobs.example.org.",
      },
      inquiriesEmails: [],
      submissionEmails: {
        value: [
          {
            email: "tenders@climateobs.example.org",
            purpose: "all_proposals",
            instruction: "Send proposals directly",
            supportingText:
              "Send proposals directly to tenders@climateobs.example.org.",
          },
        ],
        supportingText:
          "Send proposals directly to tenders@climateobs.example.org.",
      },
      deadline: {
        value: "June 1, 2027",
        supportingText: "Deadline: June 1, 2027.",
      },
      deadlineCandidates: [
        {
          value: "June 1, 2027",
          dateIso: "2027-06-01",
          time24h: null,
          timezone: null,
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText: "Deadline: June 1, 2027.",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        status: "eligible",
        supportingText:
          "Open to US and overseas/international agencies worldwide.",
      },
      eligibilityRules: {
        value: [
          {
            rule: "Remote brand identity, UI/UX design, and web development",
            category: "capability",
            isWaiver: false,
            status: "verified",
            reason: "Matches BRNND verified capabilities.",
            supportingText:
              "Global Climate Observatory seeks a creative agency for brand visual identity, UI/UX design, and web development delivered remotely.",
          },
        ],
        supportingText:
          "Open to US and overseas/international agencies worldwide.",
      },
    });

    const result = await analyzeBrief(FIXTURE_FULLY_VERIFIED_BID, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.decision).toBe("Bid");
  });

  it("Never assumes mandatory certifications or references even if model marks them verified", async () => {
    const fetchImpl = mockOpenRouterFetch({
      projectName: {
        value: "Health Data Dashboard Branding",
        supportingText:
          "REQUEST FOR PROPOSALS: Health Data Dashboard Branding",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "Submit proposals to bids@healthdata.example.org by July 1, 2027.",
      },
      inquiriesEmails: [],
      submissionEmails: {
        value: [
          {
            email: "bids@healthdata.example.org",
            purpose: "all_proposals",
            instruction: "Submit proposals",
            supportingText:
              "Submit proposals to bids@healthdata.example.org by July 1, 2027.",
          },
        ],
        supportingText:
          "Submit proposals to bids@healthdata.example.org by July 1, 2027.",
      },
      deadline: {
        value: "July 1, 2027",
        supportingText: "by July 1, 2027.",
      },
      deadlineCandidates: [
        {
          value: "July 1, 2027",
          dateIso: "2027-07-01",
          time24h: null,
          timezone: null,
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText: "by July 1, 2027.",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        status: "eligible",
        supportingText: "Open to international and overseas agencies.",
      },
      eligibilityRules: {
        value: [
          {
            rule: "Must hold ISO 27001 certification",
            category: "certification",
            isWaiver: false,
            status: "verified",
            reason: "Assumed certified",
            supportingText: "Vendors must hold ISO 27001 certification",
          },
          {
            rule: "Provide three public-sector client references",
            category: "reference",
            isWaiver: false,
            status: "verified",
            reason: "Assumed references",
            supportingText: "provide three public-sector client references.",
          },
        ],
        supportingText:
          "Vendors must hold ISO 27001 certification and provide three public-sector client references.",
      },
    });

    const result = await analyzeBrief(
      FIXTURE_CERTIFICATION_AND_REFERENCE_REQUIRED,
      {
        apiKey: "test-key",
        fetchImpl,
        now: FIXED_NOW,
      }
    );

    expect(result.decision).toBe("Ask");
    expect(result.eligibilityRules.value?.[0]?.status).toBe("unclear");
    expect(result.eligibilityRules.value?.[1]?.status).toBe("unclear");
  });

  it("Normalizes missing details and non-email submission values to null", () => {
    const parsed = parseBriefExtraction({
      projectName: { value: "   ", supportingText: "   " },
      submissionMethod: { value: "portal", supportingText: "Submit via portal" },
      inquiriesEmails: [],
      submissionEmails: {
        value: [
          {
            email: "Submit via portal",
            purpose: "all_proposals",
            instruction: "Submit via portal",
            supportingText: "Submit via portal",
          },
        ],
        supportingText: "Submit via portal",
      },
      deadline: { value: "null", supportingText: "null" },
      deadlineCandidates: [],
      questionDeadlines: [],
      overseasEligibility: { status: "not_stated", supportingText: "N/A" },
      eligibilityRules: { value: [], supportingText: "" },
    });

    expect(parsed.projectName).toEqual({ value: null, supportingText: null });
    expect(parsed.submissionEmails).toEqual({
      status: "none",
      value: null,
      supportingText: null,
    });
    expect(parsed.deadline).toEqual({ value: null, supportingText: null });
    expect(parsed.overseasEligibility).toEqual({
      status: "not_stated",
      supportingText: null,
    });
    expect(parsed.eligibilityRules).toEqual({
      value: null,
      supportingText: null,
    });

    const evaluated = evaluateBriefRules(parsed, undefined, { now: FIXED_NOW });
    expect(evaluated.decision).toBe("Ask");
  });
});

describe("Regression tests for Round 2 & Round 3 errors", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Regression 1a: preserves conflicting proposal deadline candidates with pages and returns Ask", async () => {
    const brief = `
--- PAGE 1 ---
REQUEST FOR PROPOSALS: Alpine Brand & Web
Open to overseas agencies worldwide.
Proposals due: January 20, 2027 at 5:00 PM CET.

--- PAGE 4 ---
Questions due: January 10, 2027.

--- PAGE 5 ---
All proposals must be emailed to tenders@alpine.example.org no later than February 3, 2027 at 12:00 PM CET.
    `.trim();

    const fetchImpl = mockOpenRouterFetch({
      projectName: {
        value: "Alpine Brand & Web",
        supportingText: "REQUEST FOR PROPOSALS: Alpine Brand & Web",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "All proposals must be emailed to tenders@alpine.example.org no later than February 3, 2027 at 12:00 PM CET.",
      },
      inquiriesEmails: [],
      submissionEmails: {
        value: [
          {
            email: "tenders@alpine.example.org",
            purpose: "all_proposals",
            instruction: "Email proposals",
            supportingText:
              "All proposals must be emailed to tenders@alpine.example.org no later than February 3, 2027 at 12:00 PM CET.",
          },
        ],
        supportingText:
          "All proposals must be emailed to tenders@alpine.example.org no later than February 3, 2027 at 12:00 PM CET.",
      },
      deadline: {
        value: "January 20, 2027 at 5:00 PM CET",
        supportingText: "Proposals due: January 20, 2027 at 5:00 PM CET.",
      },
      deadlineCandidates: [
        {
          value: "January 20, 2027 at 5:00 PM CET",
          dateIso: "2027-01-20",
          time24h: "17:00",
          timezone: "CET",
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText: "Proposals due: January 20, 2027 at 5:00 PM CET.",
        },
        {
          value: "February 3, 2027 at 12:00 PM CET",
          dateIso: "2027-02-03",
          time24h: "12:00",
          timezone: "CET",
          page: null,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "All proposals must be emailed to tenders@alpine.example.org no later than February 3, 2027 at 12:00 PM CET.",
        },
      ],
      questionDeadlines: [
        {
          value: "January 10, 2027",
          page: null,
          supportingText: "Questions due: January 10, 2027.",
        },
      ],
      overseasEligibility: {
        status: "eligible",
        supportingText: "Open to overseas agencies worldwide.",
      },
      eligibilityRules: { value: null, supportingText: null },
    });

    const result = await analyzeBrief(brief, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.decision).toBe("Ask");
    expect(result.deadlineStatus).toBe("conflicting");
    expect(result.deadlineCandidates).toHaveLength(2);
    expect(result.deadlineCandidates[0].page).toBe(1);
    expect(result.deadlineCandidates[1].page).toBe(5);
    expect(result.questionDeadlines[0].page).toBe(4);
  });

  it("Regression 1b: official addendum superseding an earlier deadline resolves conflict cleanly", () => {
    const evalResult = evaluateDeadlines(
      [
        {
          value: "January 20, 2027 at 5:00 PM CET",
          dateIso: "2027-01-20",
          time24h: "17:00",
          timezone: "CET",
          page: 1,
          supersededByAddendum: true,
          addendumNote: "Extended by Addendum #1",
          supportingText: "Proposals due: January 20, 2027 at 5:00 PM CET.",
        },
        {
          value: "February 3, 2027 at 12:00 PM CET",
          dateIso: "2027-02-03",
          time24h: "12:00",
          timezone: "CET",
          page: 2,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "Addendum #1: Submission deadline extended to February 3, 2027 at 12:00 PM CET.",
        },
      ],
      FIXED_NOW
    );

    expect(evalResult.status).toBe("open");
    expect(evalResult.primaryCandidate?.value).toBe(
      "February 3, 2027 at 12:00 PM CET"
    );
  });

  it("Regression 1c: verified expired deadline -> Skip, and missing timezone is never guessed", () => {
    const sanitized = sanitizeDeadlineCandidate({
      value: "December 17, 2026 at 12:00 PM",
      dateIso: "2026-12-17",
      time24h: "12:00",
      timezone: "EST",
      page: null,
      supersededByAddendum: false,
      addendumNote: null,
      supportingText: "Proposals due December 17, 2026 at 12:00 PM.",
    });
    expect(sanitized.timezone).toBeNull();

    const boundaryEval = evaluateDeadlines(
      [sanitized],
      new Date("2026-12-17T18:00:00Z")
    );
    expect(boundaryEval.status).toBe("ambiguous_timezone");
  });

  it("Regression 2 (UPU case): 'submit in English' is not ineligible, non-submission dates are excluded, and line-wrap dehyphenation verifies", async () => {
    const upuBrief = `
--- PAGE 1 ---
Call for tenders
New CMS for UPU website
11 December 2026

--- PAGE 7 ---
expressly certify their legal and operational willingness and ability to provide the services on a non-
discriminatory basis for the benefit of all eligible entities established and/or situated in the territory of any UPU
member country, irrespective of the existence of diplomatic relations between a Bidder’s country of incorpora-
tion and/or operation and any UPU member country.
Bidders must submit all tender documents entirely in English.
Bidders must send any questions by 8 January 2027.
All tenders must be submitted to the UPU by e-mail only at RFP-2026-023@upu.int.
The deadline for the submission of tenders is 2 February 2027 at 18.00 CET.

--- PAGE 8 ---
Publication of call for tenders 11 December 2026
Deadline for submission of queries 8 January 2027
Deadline for provision of responses to queries 15 January 2027
Deadline for submission of tenders to the UPU 2 February 2027 at 18.00 CET

--- PAGE 12 ---
At least three comparable projects delivered in the last five years, with references the UPU can contact.
    `.trim();

    const fetchImpl = mockOpenRouterFetch({
      projectName: {
        value: "New CMS for UPU website",
        supportingText: "New CMS for UPU website",
      },
      submissionMethod: {
        value: "email",
        supportingText:
          "All tenders must be submitted to the UPU by e-mail only at RFP-2026-023@upu.int.",
      },
      inquiriesEmails: [],
      submissionEmails: {
        value: [
          {
            email: "RFP-2026-023@upu.int",
            purpose: "all_proposals",
            instruction: "Submit tenders by e-mail only",
            supportingText:
              "All tenders must be submitted to the UPU by e-mail only at RFP-2026-023@upu.int.",
          },
        ],
        supportingText:
          "All tenders must be submitted to the UPU by e-mail only at RFP-2026-023@upu.int.",
      },
      deadline: {
        value: "2 February 2027 at 18.00 CET",
        supportingText:
          "The deadline for the submission of tenders is 2 February 2027 at 18.00 CET.",
      },
      // Simulate model leaking publication/query/answers dates + repeating 2 Feb 2027
      deadlineCandidates: [
        {
          value: "11 December 2026",
          dateIso: "2026-12-11",
          time24h: null,
          timezone: null,
          page: 8,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText: "Publication of call for tenders 11 December 2026",
        },
        {
          value: "8 January 2027",
          dateIso: "2027-01-08",
          time24h: null,
          timezone: null,
          page: 8,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText: "Deadline for submission of queries 8 January 2027",
        },
        {
          value: "15 January 2027",
          dateIso: "2027-01-15",
          time24h: null,
          timezone: null,
          page: 8,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "Deadline for provision of responses to queries 15 January 2027",
        },
        {
          value: "2 February 2027 at 18.00 CET",
          dateIso: "2027-02-02",
          time24h: "18:00",
          timezone: "CET",
          page: 7,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "The deadline for the submission of tenders is 2 February 2027 at 18.00 CET.",
        },
        {
          value: "2 February 2027 at 18.00 CET",
          dateIso: "2027-02-02",
          time24h: "18:00",
          timezone: "CET",
          page: 8,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "Deadline for submission of tenders to the UPU 2 February 2027 at 18.00 CET",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        status: "eligible",
        // Dehyphenated PDF line-wraps: non-discriminatory + incorporation
        supportingText:
          "expressly certify their legal and operational willingness and ability to provide the services on a non-discriminatory basis for the benefit of all eligible entities established and/or situated in the territory of any UPU member country, irrespective of the existence of diplomatic relations between a Bidder’s country of incorporation and/or operation and any UPU member country.",
      },
      eligibilityRules: {
        value: [
          {
            rule: "Bidders must submit all tender documents entirely in English.",
            category: "other",
            isWaiver: false,
            // Simulate LLM wrongly returning ineligible for English
            status: "ineligible",
            reason: "Language not listed.",
            supportingText:
              "Bidders must submit all tender documents entirely in English.",
          },
          {
            rule: "At least three comparable projects with contactable references.",
            category: "reference",
            isWaiver: false,
            status: "unclear",
            reason: "References unverified.",
            supportingText:
              "At least three comparable projects delivered in the last five years, with references the UPU can contact.",
          },
        ],
        supportingText:
          "Bidders must submit all tender documents entirely in English.",
      },
    });

    const result = await analyzeBrief(upuBrief, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.decision).toBe("Ask");
    expect(result.deadlineStatus).toBe("open");
    expect(result.deadlineCandidates).toHaveLength(1);
    expect(result.deadlineCandidates[0].value).toBe(
      "2 February 2027 at 18.00 CET"
    );
    expect(result.questionDeadlines.length).toBeGreaterThanOrEqual(2);
    expect(result.eligibilityRules.value?.[0]?.status).toBe("verified");
    expect(result.unsupportedFields).toEqual([]);
  });

  it("Regression 3 (ILRI case): foreign-firm registration clauses mark overseas eligible, split technical/financial emails preserved, and ambiguous 2-column PDF layouts flagged", async () => {
    const ilriBrief = `
--- PAGE 5 ---
Deadline for
The deadline for submission of proposals is Friday, 15 January 2027, 17:00 East Africa Time (EAT,
the Su bm ission
GMT+3). Proposals received after the deadline will not be accepted.
of Qu otation
Requests for clarification must be sent in writing to ilriprocurementkenya@cgiar.org.

--- PAGE 21 ---
1. Technical proposal (send to ILRI-
TechnicalWebsiteDevTender@cgiar.org)
2. Financial proposal (send to ILRI-
FinancialWebsiteDevTender@cgiar.org)

--- PAGE 23 ---
Firms registered outside Kenya may submit the equivalent document issued under the laws of their country of registration.
At least three (3) relevant reference projects completed in the last five (5) years.
    `.trim();

    const fetchImpl = mockOpenRouterFetch({
      projectName: { value: null, supportingText: null },
      submissionMethod: {
        value: "email",
        supportingText:
          "1. Technical proposal (send to ILRI-TechnicalWebsiteDevTender@cgiar.org)",
      },
      inquiriesEmails: ["ilriprocurementkenya@cgiar.org"],
      submissionEmails: {
        value: [
          {
            email: "ILRI-TechnicalWebsiteDevTender@cgiar.org",
            purpose: "technical_proposal",
            instruction: "Send technical proposal separately",
            supportingText:
              "1. Technical proposal (send to ILRI-TechnicalWebsiteDevTender@cgiar.org)",
          },
          {
            email: "ILRI-FinancialWebsiteDevTender@cgiar.org",
            purpose: "financial_proposal",
            instruction: "Send financial proposal separately",
            supportingText:
              "2. Financial proposal (send to ILRI-FinancialWebsiteDevTender@cgiar.org)",
          },
          {
            // Should be filtered out as inquiry-only
            email: "ilriprocurementkenya@cgiar.org",
            purpose: "other",
            instruction: "Clarifications",
            supportingText:
              "Requests for clarification must be sent in writing to ilriprocurementkenya@cgiar.org.",
          },
        ],
        supportingText:
          "1. Technical proposal (send to ILRI-TechnicalWebsiteDevTender@cgiar.org)",
      },
      deadline: {
        value: "Friday, 15 January 2027, 17:00 EAT",
        supportingText:
          // Stitched across interleaved two-column PDF text on page 5 -> should be flagged!
          "The deadline for submission of proposals is Friday, 15 January 2027, 17:00 East Africa Time (EAT, GMT+3).",
      },
      deadlineCandidates: [
        {
          value: "Friday, 15 January 2027, 17:00 EAT",
          dateIso: "2027-01-15",
          time24h: "17:00",
          timezone: "EAT",
          page: 5,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "The deadline for submission of proposals is Friday, 15 January 2027, 17:00 East Africa Time (EAT, GMT+3).",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        // Simulate model wrongly saying not_stated despite foreign-firm clause
        status: "not_stated",
        supportingText: null,
      },
      eligibilityRules: {
        value: [
          {
            rule: "Firms registered outside Kenya may submit equivalent registration documents.",
            category: "registration",
            isWaiver: false,
            status: "unclear",
            reason: "Incorporation certificate not verified in profile.",
            supportingText:
              "Firms registered outside Kenya may submit the equivalent document issued under the laws of their country of registration.",
          },
        ],
        supportingText:
          "Firms registered outside Kenya may submit the equivalent document issued under the laws of their country of registration.",
      },
    });

    const result = await analyzeBrief(ilriBrief, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.decision).toBe("Ask");
    expect(result.overseasEligibility.status).toBe("eligible");
    expect(result.submissionEmails.status).toBe("verified");
    expect(result.submissionEmails.value?.map((e) => e.email)).toEqual([
      "ILRI-TechnicalWebsiteDevTender@cgiar.org",
      "ILRI-FinancialWebsiteDevTender@cgiar.org",
    ]);
    // Ambiguous 2-column layout on Page 5 flagged rather than stitched
    expect(
      result.unsupportedFields.some(
        (f) =>
          f.field === "deadlineCandidates[0]" &&
          f.page === 5 &&
          f.reason.includes("Ambiguous PDF layout")
      )
    ).toBe(true);
  });

  it("Regression 4 (Richland case): Project Location is not an overseas restriction; physical mail returns null email", async () => {
    const richlandBrief = `
--- PAGE 1 ---
Request for Proposal (RFP): ADA Website Compliance
Proposal Due Date: December 30, 2026, by 4:00 p.m. EST
Project Location: Mansfield, Ohio
Contact: Gregory.Kahl@jfs.ohio.gov

--- PAGE 9 ---
Proposals may be mailed or delivered to:
Richland County Youth and Family Council
171 Park Avenue East, Mansfield, Ohio 44902
    `.trim();

    const fetchImpl = mockOpenRouterFetch({
      projectName: {
        value: "ADA Website Compliance",
        supportingText: "Request for Proposal (RFP): ADA Website Compliance",
      },
      submissionMethod: {
        value: "physical",
        supportingText: "Proposals may be mailed or delivered to:",
      },
      inquiriesEmails: [],
      submissionEmails: { value: null, supportingText: null },
      deadline: {
        value: "December 30, 2026, by 4:00 p.m. EST",
        supportingText:
          "Proposal Due Date: December 30, 2026, by 4:00 p.m. EST",
      },
      deadlineCandidates: [
        {
          value: "December 30, 2026, by 4:00 p.m. EST",
          dateIso: "2026-12-30",
          time24h: "16:00",
          timezone: "EST",
          page: 1,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "Proposal Due Date: December 30, 2026, by 4:00 p.m. EST",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: {
        // Simulate model falsely marking Project Location as ineligible
        status: "ineligible",
        supportingText: "Project Location: Mansfield, Ohio",
      },
      eligibilityRules: { value: null, supportingText: null },
    });

    const result = await analyzeBrief(richlandBrief, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.overseasEligibility.status).toBe("not_stated");
    expect(result.decision).toBe("Ask");
    expect(result.submissionEmails.status).toBe("none");
    expect(result.submissionEmails.value).toBeNull();
  });

  it("Regression 5 (Lund VT case): preserves co-recipient email routing to both contacts", async () => {
    const lundBrief = `
--- PAGE 8 ---
11. Submission Instructions and Contact
• Submit proposals by email as a single PDF to both contacts below by January 4, 2027 10:00 a.m. Eastern Time.
RFP contacts:
Eric Bronson, Manager of IT & Cybersecurity, ericb@lundvt.org
Yvonne Lockerby, Chief Operations & Compliance Officer, yvonnel@lundvt.org
    `.trim();

    const fetchImpl = mockOpenRouterFetch({
      projectName: { value: null, supportingText: null },
      submissionMethod: {
        value: "email",
        supportingText:
          "Submit proposals by email as a single PDF to both contacts below by January 4, 2027 10:00 a.m. Eastern Time.",
      },
      inquiriesEmails: [],
      submissionEmails: {
        value: [
          {
            email: "ericb@lundvt.org",
            purpose: "co_recipient",
            instruction: "Send single PDF to both contacts",
            supportingText:
              "Eric Bronson, Manager of IT & Cybersecurity, ericb@lundvt.org",
          },
          {
            email: "yvonnel@lundvt.org",
            purpose: "co_recipient",
            instruction: "Send single PDF to both contacts",
            supportingText:
              "Yvonne Lockerby, Chief Operations & Compliance Officer, yvonnel@lundvt.org",
          },
        ],
        supportingText:
          "Submit proposals by email as a single PDF to both contacts below by January 4, 2027 10:00 a.m. Eastern Time.",
      },
      deadline: {
        value: "January 4, 2027 10:00 a.m. Eastern Time",
        supportingText:
          "Submit proposals by email as a single PDF to both contacts below by January 4, 2027 10:00 a.m. Eastern Time.",
      },
      deadlineCandidates: [
        {
          value: "January 4, 2027 10:00 a.m. Eastern Time",
          dateIso: "2027-01-04",
          time24h: "10:00",
          timezone: "EASTERN TIME",
          page: 8,
          supersededByAddendum: false,
          addendumNote: null,
          supportingText:
            "Submit proposals by email as a single PDF to both contacts below by January 4, 2027 10:00 a.m. Eastern Time.",
        },
      ],
      questionDeadlines: [],
      overseasEligibility: { status: "not_stated", supportingText: null },
      eligibilityRules: { value: null, supportingText: null },
    });

    const result = await analyzeBrief(lundBrief, {
      apiKey: "test-key",
      fetchImpl,
      now: FIXED_NOW,
    });

    expect(result.decision).toBe("Ask");
    expect(result.submissionEmails.status).toBe("verified");
    expect(result.submissionEmails.value?.map((e) => e.email)).toEqual([
      "ericb@lundvt.org",
      "yvonnel@lundvt.org",
    ]);
    expect(result.unsupportedFields).toEqual([]);
  });

  it("Regression 6 (The Friends SPPL case & Needs review route): strips launch/Q&A dates from deadlineCandidates and flags Needs review when email method has no verified destination", () => {
    const friendsText = `
Ideally, have the new site up and running June 2027.
Only firms located in Minnesota will be considered.
December 11, 2026: Deadline to submit questions
December 18: Answers to questions posted on Friends’ website
January 18, 2027: Proposals due
Please submit all questions and proposal materials electronically to info@thefriends.org.
    `.trim();

    const parsedFriends = parseBriefExtraction(
      {
        projectName: { value: null, supportingText: null },
        submissionMethod: {
          value: "email",
          supportingText:
            "Please submit all questions and proposal materials electronically to info@thefriends.org.",
        },
        inquiriesEmails: [],
        submissionEmails: {
          value: [
            {
              email: "info@thefriends.org",
              purpose: "all_proposals",
              instruction: "Submit electronically",
              supportingText:
                "Please submit all questions and proposal materials electronically to info@thefriends.org.",
            },
          ],
          supportingText:
            "Please submit all questions and proposal materials electronically to info@thefriends.org.",
        },
        deadline: {
          value: "January 18, 2027",
          supportingText: "January 18, 2027: Proposals due",
        },
        deadlineCandidates: [
          {
            value: "December 11, 2026",
            dateIso: "2026-12-11",
            time24h: null,
            timezone: null,
            page: null,
            supersededByAddendum: false,
            addendumNote: null,
            supportingText: "December 11, 2026: Deadline to submit questions",
          },
          {
            value: "December 18",
            dateIso: null,
            time24h: null,
            timezone: null,
            page: null,
            supersededByAddendum: false,
            addendumNote: null,
            supportingText:
              "December 18: Answers to questions posted on Friends’ website",
          },
          {
            value: "June 2027",
            dateIso: "2027-06-01",
            time24h: null,
            timezone: null,
            page: null,
            supersededByAddendum: false,
            addendumNote: null,
            supportingText:
              "Ideally, have the new site up and running June 2027.",
          },
          {
            value: "January 18, 2027",
            dateIso: "2027-01-18",
            time24h: null,
            timezone: null,
            page: null,
            supersededByAddendum: false,
            addendumNote: null,
            supportingText: "January 18, 2027: Proposals due",
          },
        ],
        questionDeadlines: [],
        overseasEligibility: {
          status: "ineligible",
          supportingText: "Only firms located in Minnesota will be considered.",
        },
        eligibilityRules: {
          value: [
            {
              rule: "Only firms located in Minnesota will be considered.",
              category: "geography",
              isWaiver: false,
              status: "ineligible",
              reason: "BRNND is not in Minnesota.",
              supportingText:
                "Only firms located in Minnesota will be considered.",
            },
          ],
          supportingText: "Only firms located in Minnesota will be considered.",
        },
      },
      friendsText
    );

    const evaluatedFriends = evaluateBriefRules(parsedFriends, undefined, {
      sourceText: friendsText,
      now: FIXED_NOW,
    });
    expect(evaluatedFriends.decision).toBe("Skip");
    expect(evaluatedFriends.deadlineStatus).toBe("open");
    expect(evaluatedFriends.deadlineCandidates).toHaveLength(1);
    expect(evaluatedFriends.deadlineCandidates[0].value).toBe("January 18, 2027");

    // Email method with no verified destination -> "needs_review" -> Ask
    const emailNoDestSource = `
Open to overseas agencies worldwide.
Submit proposals by email by March 1, 2027, 17:00 UTC.
For questions, contact info@example.org.
    `.trim();
    const parsedNoDest = parseBriefExtraction(
      {
        projectName: { value: null, supportingText: null },
        submissionMethod: {
          value: "email",
          supportingText:
            "Submit proposals by email by March 1, 2027, 17:00 UTC.",
        },
        inquiriesEmails: ["info@example.org"],
        submissionEmails: {
          value: [
            {
              email: "info@example.org",
              purpose: "other",
              instruction: "Questions",
              supportingText: "For questions, contact info@example.org.",
            },
          ],
          supportingText: null,
        },
        deadline: {
          value: "March 1, 2027, 17:00 UTC",
          supportingText:
            "Submit proposals by email by March 1, 2027, 17:00 UTC.",
        },
        deadlineCandidates: [
          {
            value: "March 1, 2027, 17:00 UTC",
            dateIso: "2027-03-01",
            time24h: "17:00",
            timezone: "UTC",
            page: null,
            supersededByAddendum: false,
            addendumNote: null,
            supportingText:
              "Submit proposals by email by March 1, 2027, 17:00 UTC.",
          },
        ],
        questionDeadlines: [],
        overseasEligibility: {
          status: "eligible",
          supportingText: "Open to overseas agencies worldwide.",
        },
        eligibilityRules: { value: null, supportingText: null },
      },
      emailNoDestSource
    );

    expect(parsedNoDest.submissionEmails.status).toBe("needs_review");
    expect(parsedNoDest.submissionEmails.value).toBeNull();
    const evaluatedNoDest = evaluateBriefRules(parsedNoDest, undefined, {
      sourceText: emailNoDestSource,
      now: FIXED_NOW,
    });
    expect(evaluatedNoDest.decision).toBe("Ask");
  });

  it("Regression 7: excerpt verification rejects non-linewrap changes, accepts verified line-wrap dehyphenation", () => {
    const pdfSource =
      "We require non-\ndiscriminatory service and country of incorpora-\ntion details. Standard dash email-only remains.";

    expect(
      verifyExcerptAgainstSource(
        pdfSource,
        "We require non-discriminatory service and country of incorporation details."
      )
    ).toBe(true);

    // Must NOT remove hyphens that were NOT line-wraps
    expect(
      verifyExcerptAgainstSource(pdfSource, "Standard dash emailonly remains.")
    ).toBe(false);
  });
});

describe("POST /api/analyze route", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.OPENROUTER_API_KEY;
  });

  it("returns 400 when brief is empty", async () => {
    const req = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brief: "   " }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 500 without leaking secrets when OPENROUTER_API_KEY is missing", async () => {
    delete process.env.OPENROUTER_API_KEY;
    const req = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brief: FIXTURE_OVERSEAS_NOT_STATED }),
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("OPENROUTER_API_KEY");
  });

  it("returns structured analysis result using server-side OPENROUTER_API_KEY", async () => {
    process.env.OPENROUTER_API_KEY = "sk-or-secret-test-value";
    vi.stubGlobal(
      "fetch",
      mockOpenRouterFetch({
        projectName: {
          value: "North Star Transit Microsite",
          supportingText: "REQUEST FOR PROPOSALS: North Star Transit Microsite",
        },
        submissionMethod: {
          value: "email",
          supportingText:
            "Submit proposals by email to bids@northstartransit.example.org.",
        },
        inquiriesEmails: [],
        submissionEmails: {
          value: [
            {
              email: "bids@northstartransit.example.org",
              purpose: "all_proposals",
              instruction: "Submit proposals by email",
              supportingText:
                "Submit proposals by email to bids@northstartransit.example.org.",
            },
          ],
          supportingText:
            "Submit proposals by email to bids@northstartransit.example.org.",
        },
        deadline: {
          value: "April 10, 2027",
          supportingText: "Submission deadline: April 10, 2027.",
        },
        deadlineCandidates: [
          {
            value: "April 10, 2027",
            dateIso: "2027-04-10",
            time24h: null,
            timezone: null,
            page: null,
            supersededByAddendum: false,
            addendumNote: null,
            supportingText: "Submission deadline: April 10, 2027.",
          },
        ],
        questionDeadlines: [],
        overseasEligibility: {
          status: "ineligible",
          supportingText:
            "Eligibility: Participation is restricted to Minnesota firms only.",
        },
        eligibilityRules: {
          value: [
            {
              rule: "Minnesota firms only",
              category: "geography",
              isWaiver: false,
              status: "ineligible",
              reason: "BRNND is not a Minnesota firm.",
              supportingText:
                "Eligibility: Participation is restricted to Minnesota firms only.",
            },
          ],
          supportingText:
            "Eligibility: Participation is restricted to Minnesota firms only.",
        },
      })
    );

    const req = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brief: FIXTURE_MINNESOTA_ONLY }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const bodyText = await res.text();
    expect(bodyText).not.toContain("sk-or-secret-test-value");
    const json = JSON.parse(bodyText) as { decision: string };
    expect(json.decision).toBe("Skip");
  });
});
