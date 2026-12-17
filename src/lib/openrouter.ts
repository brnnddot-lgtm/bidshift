import { BRNND_PROFILE } from "./brnnd-profile";
import type { CompanyProfileContext } from "./company-context";
import { BRIEF_EXTRACTION_JSON_SCHEMA, parseBriefExtraction } from "./schema";
import type { BriefExtraction } from "./types";

export const OPENROUTER_API_URL =
  "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_MODEL = "google/gemini-2.5-flash-lite";

export interface CallOpenRouterOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  profile?: CompanyProfileContext;
}

function yesNoUnknown(value: boolean | null): string {
  if (value === true) return "Yes";
  if (value === false) return "No";
  return "Unknown / Not configured";
}

function buildSystemPrompt(profile: CompanyProfileContext): string {
  const unverifiedLine =
    profile.unverifiedCredentials.length > 0
      ? profile.unverifiedCredentials.join("; ")
      : "None";

  return [
    `You extract structured procurement/RFP brief fields and evaluate eligibility strictly against the active company profile (${profile.name}).`,
    "",
    "ACTIVE COMPANY PROFILE:",
    `- Name: ${profile.name}`,
    `- Onboarding status: ${profile.onboardingStatus} (${profile.completenessPercent}% complete)`,
    `- Registration country/location: ${profile.location ?? "Unknown / Not configured"}`,
    `- US-based firm: ${yesNoUnknown(profile.isUsBased)}`,
    `- Minnesota firm: ${yesNoUnknown(profile.isMinnesotaFirm)}`,
    `- Remote delivery: ${yesNoUnknown(profile.remoteAvailable)} | Onsite delivery: ${yesNoUnknown(profile.onsiteAvailable)}`,
    `- Geographic coverage: ${profile.geographicCoverage.length > 0 ? profile.geographicCoverage.join(", ") : "Not specified"}`,
    `- Verified working languages: ${profile.verifiedLanguages.length > 0 ? profile.verifiedLanguages.join(", ") : "None recorded"}`,
    `- Verified capabilities & services: ${profile.verifiedCapabilities.length > 0 ? profile.verifiedCapabilities.join("; ") : "None recorded"}`,
    `- Independently verified certifications: ${profile.verifiedCertifications.length > 0 ? profile.verifiedCertifications.join("; ") : "None verified"}`,
    `- Unverified uploaded/declared credentials (must NOT be treated as verified): ${unverifiedLine}`,
    `- Experience records with client reference available: ${profile.verifiedReferences.length > 0 ? `${profile.verifiedReferencesCount} (${profile.verifiedReferences.join("; ")})` : "None recorded"}`,
    `- Key personnel certifications: ${profile.personnelCertifications.length > 0 ? profile.personnelCertifications.join("; ") : "None recorded"}`,
    "",
    "STRICT EXTRACTION RULES:",
    "1. Use null when a detail is not explicitly stated in the brief. Never invent or guess values.",
    "2. VERBATIM CONTIGUOUS EXCERPTS ON ONE PAGE ONLY: Every supportingText MUST be a single contiguous verbatim substring from ONE page of the brief (never cross a '--- PAGE N ---' break, never skip interleaved PDF columns, never change words, and never stitch non-adjacent sentences). Prefer the cleanest single-column/single-page occurrence.",
    "3. SUBMISSION METHOD & STRUCTURED SUBMISSION EMAILS:",
    "   - Identify submissionMethod ('email', 'portal', 'physical', 'email_and_physical', 'not_stated').",
    "   - Put inquiry/question/clarification/complaint/confirmation emails into inquiriesEmails.",
    "   - Populate submissionEmails.value ONLY with emails where proposals/tenders must be sent. Preserve multiple co-recipients (e.g. 'send to both contacts', purpose='co_recipient') and separate technical/financial mailboxes (purpose='technical_proposal' / 'financial_proposal') with concise routing instructions.",
    "   - Prefer the cleanest unsplit email occurrence in the document (e.g. Appendix/Submission section without PDF kerning spaces) for supportingText.",
    "   - If submissions are portal-only or physical/hard-copy only, submissionEmails.value MUST be null.",
    "4. SUBMISSION DEADLINES ONLY:",
    "   - Put ONLY dates explicitly tied to proposal/tender/bid submission into deadlineCandidates.",
    "   - NEVER put publication/issue dates, question deadlines, Q&A/answers dates, interviews, or target launch dates into deadlineCandidates.",
    "   - Put question/clarification deadlines into questionDeadlines.",
    "   - Record page numbers ONLY when explicit page markers ('--- PAGE N ---') or page numbers exist in the text (never use section numbers as page numbers); otherwise null.",
    "   - Extract timezone ONLY if explicitly stated in the brief for that deadline (e.g. 'CET', 'EST', 'EAT', 'UTC', 'CT'). NEVER guess a missing timezone — set timezone to null.",
    "   - Set supersededByAddendum=true ONLY if an official addendum/amendment/erratum explicitly replaces an earlier date.",
    "5. OVERSEAS / GEOGRAPHIC ELIGIBILITY:",
    "   - 'eligible' if open worldwide, open to all interested parties/member countries, OR gives rules/equivalent document options for firms registered outside the buyer's country (check those document requirements separately in eligibilityRules).",
    "   - 'ineligible' ONLY if explicitly restricted to domestic, US-only, state-only (e.g. Minnesota firms only), or local firms. Project location (e.g. 'Project Location: Mansfield, Ohio') and 'submit in English' are NOT overseas restrictions.",
    "   - 'not_stated' if overseas eligibility is not explicitly stated either way.",
    "6. ELIGIBILITY RULES & WAIVERS:",
    "   - Keep extracted rules concise and distinct (extract at most the 10 most important mandatory requirements or waivers; omit generic formatting instructions).",
    "   - If the brief explicitly waives a qualification (e.g. 'No certifications or references are required', 'No bid security is required'), set isWaiver=true and status='verified'.",
    `   - Mark 'verified' ONLY if ${profile.name} explicitly satisfies it based on recorded profile evidence. Mark 'unclear' if missing, unknown, or based only on unverified documents/claims. NEVER fabricate or assume certifications or references.`,
  ].join("\n");
}

export async function extractBriefWithOpenRouter(
  briefText: string,
  options: CallOpenRouterOptions = {}
): Promise<BriefExtraction> {
  const apiKey = options.apiKey ?? process.env.OPENROUTER_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error(
      "Server configuration error: OPENROUTER_API_KEY is not set in .env.local."
    );
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const profile = options.profile ?? BRNND_PROFILE;

  const response = await fetchFn(OPENROUTER_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: OPENROUTER_MODEL,
      temperature: 0,
      max_tokens: 8192,
      messages: [
        { role: "system", content: buildSystemPrompt(profile) },
        {
          role: "user",
          content: `Analyze the following public project brief:\n\n${briefText}`,
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "bidsift_brief_extraction",
          strict: true,
          schema: BRIEF_EXTRACTION_JSON_SCHEMA,
        },
      },
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(
      `OpenRouter request failed (${response.status}): ${errorBody.slice(0, 300) || response.statusText}`
    );
  }

  const payload = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
      };
    }>;
  };

  const content = payload.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") {
    throw new Error("OpenRouter returned an empty response.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(content);
  } catch {
    throw new Error("OpenRouter returned invalid JSON.");
  }

  return parseBriefExtraction(parsedJson, briefText);
}
