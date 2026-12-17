import { z } from "zod";
import {
  deduplicateDeadlineCandidates,
  isNonSubmissionMilestone,
  sanitizeDeadlineCandidate,
} from "./dates";
import type {
  BriefExtraction,
  DeadlineCandidate,
  SubmissionEmailEntry,
  SubmissionEmailsField,
} from "./types";
import {
  findPageForExcerpt,
  verifyExcerptAgainstSource,
} from "./verify-excerpt";

const nullableStringFieldSchema = {
  type: "object",
  properties: {
    value: {
      type: ["string", "null"],
      description: "Extracted value, or null if not stated in the brief.",
    },
    supportingText: {
      type: ["string", "null"],
      description:
        "Single contiguous verbatim substring from the brief supporting the extracted value, or null if value is null. Never stitch non-adjacent sentences or change wording.",
    },
  },
  required: ["value", "supportingText"],
  additionalProperties: false,
} as const;

export const BRIEF_EXTRACTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    projectName: {
      ...nullableStringFieldSchema,
      description:
        "The project or RFP title/name. Null if not stated in the brief.",
    },
    submissionMethod: {
      type: "object",
      properties: {
        value: {
          type: "string",
          enum: [
            "email",
            "portal",
            "physical",
            "email_and_physical",
            "not_stated",
          ],
          description:
            "How proposals/bids must be submitted. Use 'portal' if portal-only, 'physical' if hard-copy/mail/in-person only, 'email' if proposals are emailed, 'email_and_physical' if both are required, 'not_stated' if unmentioned.",
        },
        supportingText: {
          type: ["string", "null"],
          description:
            "Single contiguous verbatim substring from the brief describing the proposal submission method, or null if not stated.",
        },
      },
      required: ["value", "supportingText"],
      additionalProperties: false,
    },
    inquiriesEmails: {
      type: "array",
      items: { type: "string" },
      description:
        "Email addresses listed for questions, clarifications, complaints, or general inquiries (may overlap with submissionEmails only if proposals also explicitly go there).",
    },
    submissionEmails: {
      type: "object",
      properties: {
        value: {
          type: ["array", "null"],
          description:
            "Structured list of email destinations where proposals/tenders must be submitted (including co-recipients or separate technical/financial mailboxes). Null if portal-only, physical-only, or no submission email is stated.",
          items: {
            type: "object",
            properties: {
              email: {
                type: "string",
                description: "The proposal submission email address.",
              },
              purpose: {
                type: "string",
                enum: [
                  "all_proposals",
                  "technical_proposal",
                  "financial_proposal",
                  "co_recipient",
                  "other",
                ],
              },
              instruction: {
                type: "string",
                description:
                  "Concise routing instruction (e.g. 'Send technical proposal separately with no pricing', 'Send single PDF to both contacts').",
              },
              supportingText: {
                type: "string",
                description:
                  "Single contiguous verbatim substring from the brief directing proposals to this email.",
              },
            },
            required: ["email", "purpose", "instruction", "supportingText"],
            additionalProperties: false,
          },
        },
        supportingText: {
          type: ["string", "null"],
          description:
            "Primary single contiguous verbatim substring describing email submission routing, or null.",
        },
      },
      required: ["value", "supportingText"],
      additionalProperties: false,
    },
    deadline: {
      ...nullableStringFieldSchema,
      description:
        "Primary proposal submission deadline as stated in the brief, or null if not stated. Exclude publication, question, Q&A, and launch dates.",
    },
    deadlineCandidates: {
      type: "array",
      description:
        "ONLY dates explicitly tied to proposal/tender/bid submission (exclude publication/issue dates, question deadlines, Q&A/answers dates, interviews, and target launch dates). Keep exact source text and page number when available.",
      items: {
        type: "object",
        properties: {
          value: {
            type: "string",
            description: "Stated proposal submission deadline text.",
          },
          dateIso: {
            type: ["string", "null"],
            description:
              "Calendar date as YYYY-MM-DD if year, month, and day are stated or clear from the document's timetable; otherwise null.",
          },
          time24h: {
            type: ["string", "null"],
            description:
              "24-hour time HH:MM if a time of day is stated; otherwise null.",
          },
          timezone: {
            type: ["string", "null"],
            description:
              "Explicit timezone stated in the brief for this deadline (e.g. 'CET', 'EST', 'EAT', 'UTC', 'CT'). MUST be null if no timezone is explicitly stated — never guess.",
          },
          page: {
            type: ["integer", "null"],
            description:
              "1-based page number ONLY if explicit page markers/numbers exist in the text (never section numbers); otherwise null.",
          },
          supersededByAddendum: {
            type: "boolean",
            description:
              "True ONLY if an explicit official addendum/amendment/erratum in the brief explicitly replaces/supersedes this date with a newer date.",
          },
          addendumNote: {
            type: ["string", "null"],
            description:
              "Short note explaining which addendum superseded this candidate, or null.",
          },
          supportingText: {
            type: "string",
            description:
              "Single contiguous verbatim substring from the brief containing this submission deadline.",
          },
        },
        required: [
          "value",
          "dateIso",
          "time24h",
          "timezone",
          "page",
          "supersededByAddendum",
          "addendumNote",
          "supportingText",
        ],
        additionalProperties: false,
      },
    },
    questionDeadlines: {
      type: "array",
      description:
        "Deadlines for questions, clarifications, Q&A postings, or intent-to-bid (kept separate from proposal submission deadlines).",
      items: {
        type: "object",
        properties: {
          value: { type: "string" },
          page: { type: ["integer", "null"] },
          supportingText: { type: "string" },
        },
        required: ["value", "page", "supportingText"],
        additionalProperties: false,
      },
    },
    overseasEligibility: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["eligible", "ineligible", "not_stated"],
          description:
            "Whether overseas/international (non-US) firms like BRNND are eligible: 'eligible' if open worldwide or gives rules for firms registered outside the buyer's country; 'ineligible' ONLY if explicitly restricted to domestic/local/state firms; 'not_stated' if unmentioned (project location or 'submit in English' is NOT a restriction).",
        },
        supportingText: {
          type: ["string", "null"],
          description:
            "Single contiguous verbatim substring on ONE page supporting overseas eligibility status, or null if not stated.",
        },
      },
      required: ["status", "supportingText"],
      additionalProperties: false,
    },
    eligibilityRules: {
      type: "object",
      properties: {
        value: {
          type: ["array", "null"],
          description:
            "List of stated mandatory eligibility or qualification rules (and explicit waivers such as 'no certifications required'), or null if none are stated.",
          items: {
            type: "object",
            properties: {
              rule: {
                type: "string",
                description: "Concise statement of the requirement or waiver.",
              },
              category: {
                type: "string",
                enum: [
                  "geography",
                  "certification",
                  "reference",
                  "capability",
                  "registration",
                  "insurance",
                  "other",
                ],
              },
              isWaiver: {
                type: "boolean",
                description:
                  "True ONLY if the brief explicitly waives or says a qualification is NOT required. False for mandatory requirements.",
              },
              status: {
                type: "string",
                enum: ["verified", "ineligible", "unclear"],
                description:
                  "'verified' if satisfied by the BRNND profile or explicitly waived; 'ineligible' ONLY if the brief explicitly excludes BRNND or contradicts a verified BRNND fact; 'unclear' if unverified.",
              },
              reason: {
                type: "string",
                description:
                  "Short explanation referencing the BRNND profile without assuming certifications or references.",
              },
              supportingText: {
                type: ["string", "null"],
                description:
                  "Single contiguous verbatim substring from the brief for this rule, or null.",
              },
            },
            required: [
              "rule",
              "category",
              "isWaiver",
              "status",
              "reason",
              "supportingText",
            ],
            additionalProperties: false,
          },
        },
        supportingText: {
          type: ["string", "null"],
          description:
            "Single contiguous verbatim substring from the brief covering the primary eligibility rule, or null if none are stated.",
        },
      },
      required: ["value", "supportingText"],
      additionalProperties: false,
    },
  },
  required: [
    "projectName",
    "submissionMethod",
    "inquiriesEmails",
    "submissionEmails",
    "deadline",
    "deadlineCandidates",
    "questionDeadlines",
    "overseasEligibility",
    "eligibilityRules",
  ],
  additionalProperties: false,
} as const;

const nullableString = z.string().nullable();

const ExtractedStringFieldSchema = z.object({
  value: nullableString,
  supportingText: nullableString,
});

const SubmissionEmailEntrySchema = z.object({
  email: z.string(),
  purpose: z.enum([
    "all_proposals",
    "technical_proposal",
    "financial_proposal",
    "co_recipient",
    "other",
  ]),
  instruction: z.string(),
  supportingText: z.string(),
});

const DeadlineCandidateSchema = z.object({
  value: z.string(),
  dateIso: nullableString,
  time24h: nullableString,
  timezone: nullableString,
  page: z.number().int().nullable(),
  supersededByAddendum: z.boolean(),
  addendumNote: nullableString,
  supportingText: z.string(),
});

const QuestionDeadlineSchema = z.object({
  value: z.string(),
  page: z.number().int().nullable(),
  supportingText: z.string(),
});

const EligibilityRuleItemSchema = z.object({
  rule: z.string(),
  category: z.enum([
    "geography",
    "certification",
    "reference",
    "capability",
    "registration",
    "insurance",
    "other",
  ]),
  isWaiver: z.boolean(),
  status: z.enum(["verified", "ineligible", "unclear"]),
  reason: z.string(),
  supportingText: nullableString,
});

const BriefExtractionSchema = z.object({
  projectName: ExtractedStringFieldSchema,
  submissionMethod: z.object({
    value: z.enum([
      "email",
      "portal",
      "physical",
      "email_and_physical",
      "not_stated",
    ]),
    supportingText: nullableString,
  }),
  inquiriesEmails: z.array(z.string()),
  submissionEmails: z.object({
    value: z.array(SubmissionEmailEntrySchema).nullable(),
    supportingText: nullableString,
  }),
  deadline: ExtractedStringFieldSchema,
  deadlineCandidates: z.array(DeadlineCandidateSchema),
  questionDeadlines: z.array(QuestionDeadlineSchema),
  overseasEligibility: z.object({
    status: z.enum(["eligible", "ineligible", "not_stated"]),
    supportingText: nullableString,
  }),
  eligibilityRules: z.object({
    value: z.array(EligibilityRuleItemSchema).nullable(),
    supportingText: nullableString,
  }),
});

function normalizeString(input: string | null): string | null {
  if (input === null) return null;
  const trimmed = input.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") {
    return null;
  }
  return trimmed;
}

function normalizeEmail(input: string | null): string | null {
  const normalized = normalizeString(input);
  if (!normalized) return null;
  const emailMatch = normalized.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
  return emailMatch ? normalized : null;
}

const PROPOSAL_NOUN_PATTERN =
  /\b(proposal|proposals|technical proposal|financial proposal|tender|tenders|bid|bids|quotation|quotations|electronic copy|rfp response)\b/i;

const SEND_ACTION_PATTERN =
  /\b(submit|submitted|send|sent|email|e-mail|emailed|via email|by email|by e-mail|directed to|address(?:ed)? (?:all )?(?:correspondence|proposals))\b/i;

const EXPLICIT_BLOCK_PATTERN =
  /\b(do not send proposals|not send proposals|only reply to questions|questions? only|inquiries only|without attaching the proposal)\b/i;

const QUESTIONS_ONLY_PATTERN =
  /\b(questions?|inquir(?:y|ies)|clarifications?|additional information|complaints?|helpline|reply to questions|without attaching the proposal)\b/i;

function sentenceDirectsProposalsToEmail(sentence: string, email: string): boolean {
  const lower = sentence.toLowerCase();
  if (!lower.includes(email.toLowerCase())) return false;
  if (EXPLICIT_BLOCK_PATTERN.test(sentence)) return false;
  const hasProposalNoun =
    PROPOSAL_NOUN_PATTERN.test(sentence) ||
    /\bincluding your proposal\b/i.test(sentence);
  return hasProposalNoun && SEND_ACTION_PATTERN.test(sentence);
}

function getSentencesContainingEmail(
  sourceText: string,
  email: string
): string[] {
  const chunks = sourceText.split(/(?<=[.!?])\s+|\n{2,}/);
  return chunks.filter((c) => c.toLowerCase().includes(email.toLowerCase()));
}

function isValidSubmissionEmailEntry(
  entry: SubmissionEmailEntry,
  submissionMethod: BriefExtraction["submissionMethod"]["value"],
  sourceText?: string
): boolean {
  if (
    submissionMethod === "portal" ||
    submissionMethod === "physical" ||
    submissionMethod === "not_stated"
  ) {
    return false;
  }

  const email = entry.email;
  const support = entry.supportingText;

  if (
    sourceText &&
    !verifyExcerptAgainstSource(sourceText, email)
  ) {
    return false;
  }

  // If the entry's own supporting text explicitly says questions/clarifications without directing proposals, reject immediately
  if (
    QUESTIONS_ONLY_PATTERN.test(support) &&
    !PROPOSAL_NOUN_PATTERN.test(support)
  ) {
    return false;
  }

  if (sentenceDirectsProposalsToEmail(support, email)) {
    return true;
  }

  if (sourceText) {
    const joinedSource = sourceText.replace(
      /([A-Za-z0-9])-\r?\n[ \t]*([A-Za-z0-9])/g,
      "$1-$2"
    );
    const sentences = getSentencesContainingEmail(joinedSource, email);
    let sawOnlyNonProposalSentence = false;

    for (const sentence of sentences) {
      if (sentenceDirectsProposalsToEmail(sentence, email)) {
        return true;
      }
      if (
        QUESTIONS_ONLY_PATTERN.test(sentence) &&
        !PROPOSAL_NOUN_PATTERN.test(sentence)
      ) {
        sawOnlyNonProposalSentence = true;
      }
    }

    if (sentences.length > 0) {
      if (sawOnlyNonProposalSentence) {
        // Only allow if the immediate block above explicitly includes proposals alongside inquiries (e.g. IUCN Sec 2.1)
        const lowerSource = joinedSource.toLowerCase();
        const lowerEmail = email.toLowerCase();
        let idx = lowerSource.indexOf(lowerEmail);
        while (idx !== -1) {
          const blockStart = Math.max(0, idx - 260);
          const block = joinedSource.slice(blockStart, idx + lowerEmail.length);
          const lastDouble = block.lastIndexOf("\n\n");
          const immediateContext =
            lastDouble !== -1 ? block.slice(lastDouble) : block;
          if (
            /\bincluding your proposal\b/i.test(immediateContext) &&
            !EXPLICIT_BLOCK_PATTERN.test(immediateContext)
          ) {
            return true;
          }
          idx = lowerSource.indexOf(lowerEmail, idx + lowerEmail.length);
        }
        return false;
      }

      // Handle multi-line contact blocks preceded by a proposal-submission directive (e.g. Lund "to both contacts below", TEDCO address block)
      const lowerSource = joinedSource.toLowerCase();
      const lowerEmail = email.toLowerCase();
      let idx = lowerSource.indexOf(lowerEmail);
      while (idx !== -1) {
        const blockStart = Math.max(0, idx - 420);
        const block = joinedSource.slice(blockStart, idx + lowerEmail.length);
        const lastSectionBreak = block.lastIndexOf("\n\n");
        const recentBlock =
          lastSectionBreak !== -1 ? block.slice(lastSectionBreak) : block;
        if (
          !EXPLICIT_BLOCK_PATTERN.test(recentBlock) &&
          (PROPOSAL_NOUN_PATTERN.test(recentBlock) ||
            /\bincluding your proposal\b/i.test(recentBlock)) &&
          SEND_ACTION_PATTERN.test(recentBlock)
        ) {
          return true;
        }
        idx = lowerSource.indexOf(lowerEmail, idx + lowerEmail.length);
      }
      return false;
    }
  }

  return (
    sentenceDirectsProposalsToEmail(support, email) &&
    !QUESTIONS_ONLY_PATTERN.test(support)
  );
}

function sourceHasPageMarkers(sourceText?: string): boolean {
  if (!sourceText) return false;
  return (
    /---\s*PAGE\s+\d+\s*---/i.test(sourceText) ||
    /\bPage\s+\d+(?:\s+of\s+\d+)?\b/i.test(sourceText)
  );
}

export function parseBriefExtraction(
  raw: unknown,
  sourceText?: string
): BriefExtraction {
  const parsed = BriefExtractionSchema.parse(raw);
  const hasPages = sourceHasPageMarkers(sourceText);

  const projectNameValue = normalizeString(parsed.projectName.value);
  const projectNameSupport = projectNameValue
    ? normalizeString(parsed.projectName.supportingText)
    : null;

  const submissionMethodValue = parsed.submissionMethod.value;
  const submissionMethodSupport =
    submissionMethodValue === "not_stated"
      ? null
      : normalizeString(parsed.submissionMethod.supportingText);

  const inquiriesEmails = parsed.inquiriesEmails
    .map((e) => normalizeEmail(e))
    .filter((e): e is string => Boolean(e));

  const rawEmailEntries: SubmissionEmailEntry[] = (
    parsed.submissionEmails.value ?? []
  )
    .map((entry) => {
      const email = normalizeEmail(entry.email);
      const supportingText = normalizeString(entry.supportingText);
      const instruction = normalizeString(entry.instruction) ?? "";
      if (!email || !supportingText) return null;
      return {
        email,
        purpose: entry.purpose,
        instruction,
        supportingText,
      };
    })
    .filter((e): e is SubmissionEmailEntry => Boolean(e));

  // Validate and deduplicate submission email entries
  const validEmailsMap = new Map<string, SubmissionEmailEntry>();
  for (const entry of rawEmailEntries) {
    if (isValidSubmissionEmailEntry(entry, submissionMethodValue, sourceText)) {
      const key = entry.email.toLowerCase();
      if (!validEmailsMap.has(key)) {
        validEmailsMap.set(key, entry);
      }
    }
  }

  const validEmails = Array.from(validEmailsMap.values());
  let submissionEmails: SubmissionEmailsField;
  if (validEmails.length > 0) {
    submissionEmails = {
      status: "verified",
      value: validEmails,
      supportingText:
        normalizeString(parsed.submissionEmails.supportingText) ??
        validEmails[0].supportingText,
    };
  } else if (
    submissionMethodValue === "email" ||
    submissionMethodValue === "email_and_physical"
  ) {
    submissionEmails = {
      status: "needs_review",
      value: null,
      supportingText: submissionMethodSupport,
    };
  } else {
    submissionEmails = {
      status: "none",
      value: null,
      supportingText: null,
    };
  }

  const deadlineValue = normalizeString(parsed.deadline.value);
  const deadlineSupport = deadlineValue
    ? normalizeString(parsed.deadline.supportingText)
    : null;

  const extraQuestionDeadlines = [...parsed.questionDeadlines];

  const filteredCandidates: DeadlineCandidate[] = [];
  for (const c of parsed.deadlineCandidates) {
    if (!c.value.trim() || !c.supportingText.trim()) continue;
    const resolvedPage = hasPages
      ? (c.page ??
        (sourceText ? findPageForExcerpt(sourceText, c.supportingText) : null))
      : null;

    const sanitized = sanitizeDeadlineCandidate({
      value: c.value.trim(),
      dateIso: normalizeString(c.dateIso),
      time24h: normalizeString(c.time24h),
      timezone: normalizeString(c.timezone),
      page: resolvedPage,
      supersededByAddendum: c.supersededByAddendum,
      addendumNote: normalizeString(c.addendumNote),
      supportingText: c.supportingText.trim(),
    });

    if (isNonSubmissionMilestone(sanitized)) {
      if (
        /\b(questions?|quer(?:y|ies)|clarif\w*|q&a|answers?)\b/i.test(
          sanitized.supportingText
        )
      ) {
        extraQuestionDeadlines.push({
          value: sanitized.value,
          page: sanitized.page,
          supportingText: sanitized.supportingText,
        });
      }
      continue;
    }

    filteredCandidates.push(sanitized);
  }

  let deadlineCandidates = deduplicateDeadlineCandidates(
    filteredCandidates,
    sourceText
  );

  if (deadlineCandidates.length === 0 && deadlineValue && deadlineSupport) {
    const fallback = sanitizeDeadlineCandidate({
      value: deadlineValue,
      dateIso: null,
      time24h: null,
      timezone: null,
      page:
        hasPages && sourceText
          ? findPageForExcerpt(sourceText, deadlineSupport)
          : null,
      supersededByAddendum: false,
      addendumNote: null,
      supportingText: deadlineSupport,
    });
    if (!isNonSubmissionMilestone(fallback)) {
      deadlineCandidates = [fallback];
    }
  }

  const questionMap = new Map<
    string,
    { value: string; page: number | null; supportingText: string }
  >();
  for (const q of extraQuestionDeadlines) {
    if (!q.value.trim() || !q.supportingText.trim()) continue;
    const page = hasPages
      ? (q.page ??
        (sourceText ? findPageForExcerpt(sourceText, q.supportingText) : null))
      : null;
    const key = `${q.value.trim().toLowerCase()}|${page ?? ""}`;
    if (!questionMap.has(key)) {
      questionMap.set(key, {
        value: q.value.trim(),
        page,
        supportingText: q.supportingText.trim(),
      });
    }
  }

  const overseasSupport =
    parsed.overseasEligibility.status === "not_stated"
      ? null
      : normalizeString(parsed.overseasEligibility.supportingText);

  const normalizedRules =
    parsed.eligibilityRules.value && parsed.eligibilityRules.value.length > 0
      ? parsed.eligibilityRules.value.map((item) => ({
          ...item,
          rule: item.rule.trim(),
          reason: item.reason.trim(),
          supportingText: normalizeString(item.supportingText),
        }))
      : null;

  const rulesSupport = normalizedRules
    ? normalizeString(parsed.eligibilityRules.supportingText)
    : null;

  return {
    projectName: {
      value: projectNameValue,
      supportingText: projectNameSupport,
    },
    submissionMethod: {
      value: submissionMethodValue,
      supportingText: submissionMethodSupport,
    },
    inquiriesEmails,
    submissionEmails,
    deadline: {
      value: deadlineCandidates[0]?.value ?? deadlineValue,
      supportingText:
        deadlineCandidates[0]?.supportingText ?? deadlineSupport,
    },
    deadlineCandidates,
    questionDeadlines: Array.from(questionMap.values()),
    overseasEligibility: {
      status: parsed.overseasEligibility.status,
      supportingText: overseasSupport,
    },
    eligibilityRules: {
      value: normalizedRules,
      supportingText: rulesSupport,
    },
  };
}
