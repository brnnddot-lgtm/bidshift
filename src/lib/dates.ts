import type { DeadlineCandidate, DeadlineStatus } from "./types";
import { verifyExcerptAgainstSource } from "./verify-excerpt";

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

// Maps explicit timezone abbreviations to [minOffsetMinutes, maxOffsetMinutes] relative to UTC.
const TIMEZONE_OFFSETS: Record<string, [number, number]> = {
  UTC: [0, 0],
  GMT: [0, 0],
  TU: [0, 0],
  Z: [0, 0],
  CET: [60, 60],
  CEST: [120, 120],
  EET: [120, 120],
  EEST: [180, 180],
  EAT: [180, 180],
  WET: [0, 0],
  WEST: [60, 60],
  BST: [60, 60],
  IST: [330, 330],
  ECT: [-240, -240],
  "EASTERN CARIBBEAN TIME": [-240, -240],
  EST: [-300, -300],
  EDT: [-240, -240],
  ET: [-300, -240],
  "EASTERN TIME": [-300, -240],
  CST: [-360, -360],
  CDT: [-300, -300],
  CT: [-360, -300],
  "CENTRAL TIME": [-360, -300],
  MST: [-420, -420],
  MDT: [-360, -360],
  MT: [-420, -360],
  PST: [-480, -480],
  PDT: [-420, -420],
  PT: [-480, -420],
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function extractExplicitTimezone(text: string): string | null {
  const namedTzMatch = text.match(
    /\b(Eastern Caribbean Time|Bangladesh Standard Time|South Sudan Time|Eastern Time|Central Time|Pacific Time|Mountain Time)\b/i
  );
  if (namedTzMatch) {
    const upper = namedTzMatch[1].toUpperCase();
    if (upper === "EASTERN CARIBBEAN TIME") return "ECT";
    if (upper === "BANGLADESH STANDARD TIME") return "UTC+6";
    if (upper === "SOUTH SUDAN TIME") return "CAT";
    if (upper === "EASTERN TIME") return "EASTERN TIME";
    if (upper === "CENTRAL TIME") return "CENTRAL TIME";
    if (upper === "PACIFIC TIME") return "PT";
    if (upper === "MOUNTAIN TIME") return "MT";
  }

  const offsetMatch = text.match(/\b(?:UTC|GMT|TU)\s*([+-]\s*\d{1,2}(?::?\d{2})?)\b/i);
  if (offsetMatch) {
    return `UTC${offsetMatch[1].replace(/\s+/g, "")}`;
  }

  const abbrMatch = text.match(
    /\b(UTC|GMT|TU|CET|CEST|EET|EEST|EAT|WET|WEST|BST|IST|ECT|EST|EDT|ET|CST|CDT|CT|MST|MDT|MT|PST|PDT|PT)\b(?!\s*[+-])/i
  );
  if (abbrMatch) {
    return abbrMatch[1].toUpperCase();
  }

  // 4. Written ordinal form: "fourteenth day of September, 2026"
  const writtenMatch = text.match(
    /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty-first|twenty-second|twenty-third|twenty-fourth|twenty-fifth|twenty-sixth|twenty-seventh|twenty-eighth|twenty-ninth|thirtieth|thirty-first)\s+day\s+of\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?),?\s+(\d{4})\b/i
  );
  if (writtenMatch) {
    const day = WRITTEN_DAY_WORDS[writtenMatch[1].toLowerCase()];
    const month = MONTHS[writtenMatch[2].toLowerCase()];
    const year = Number(writtenMatch[3]);
    if (day && month) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return null;
}

const WRITTEN_DAY_WORDS: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
  thirteenth: 13,
  fourteenth: 14,
  fifteenth: 15,
  sixteenth: 16,
  seventeenth: 17,
  eighteenth: 18,
  nineteenth: 19,
  twentieth: 20,
  "twenty-first": 21,
  "twenty-second": 22,
  "twenty-third": 23,
  "twenty-fourth": 24,
  "twenty-fifth": 25,
  "twenty-sixth": 26,
  "twenty-seventh": 27,
  "twenty-eighth": 28,
  "twenty-ninth": 29,
  thirtieth: 30,
  "thirty-first": 31,
};

export function parseDateIsoFromText(text: string): string | null {
  // 0. For "extended from <old date> to/until <new date>" clauses, prefer the extended target date
  const extendedTarget = text.match(
    /\b(?:extended|postponed|moved|revised|amended)\b[^.\n]{0,60}\b(?:to|until)\s+(?:the\s+)?(.+)/i
  );
  if (extendedTarget) {
    const targetIso = parseDateIsoFromText(extendedTarget[1]);
    if (targetIso) return targetIso;
  }

  // 1. YYYY-MM-DD
  const isoMatch = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // 2. DD Month YYYY (e.g., "15 January 2027", "28 August 2022")
  const dmyMatch = text.match(
    /\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?,?\s+(\d{4})\b/i
  );
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = MONTHS[dmyMatch[2].toLowerCase()];
    const year = Number(dmyMatch[3]);
    if (month && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // 3. Month DD, YYYY (e.g., "Oct. 10, 2025", "Friday, June 6, 2025")
  const mdyMatch = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i
  );
  if (mdyMatch) {
    const month = MONTHS[mdyMatch[1].toLowerCase()];
    const day = Number(mdyMatch[2]);
    const year = Number(mdyMatch[3]);
    if (month && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // 4. Written ordinal form: "fourteenth day of September, 2026"
  const writtenMatch = text.match(
    /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty-first|twenty-second|twenty-third|twenty-fourth|twenty-fifth|twenty-sixth|twenty-seventh|twenty-eighth|twenty-ninth|thirtieth|thirty-first)\s+day\s+of\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?),?\s+(\d{4})\b/i
  );
  if (writtenMatch) {
    const day = WRITTEN_DAY_WORDS[writtenMatch[1].toLowerCase()];
    const month = MONTHS[writtenMatch[2].toLowerCase()];
    const year = Number(writtenMatch[3]);
    if (day && month) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return null;
}

export function parseTime24hFromText(text: string): string | null {
  // 12-hour format with am/pm (e.g., "4:00 p.m.", "5.00 P.M", "3:00:00 PM", "12 p.m.", "5:00 PM")
  const ampmMatch = text.match(
    /\b(\d{1,2})(?:[:.](\d{2})(?:[:.]\d{2})?)?\s*(a\.?m\.?|p\.?m\.?)\b/i
  );
  if (ampmMatch) {
    let hour = Number(ampmMatch[1]);
    const minute = Number(ampmMatch[2] ?? "0");
    const meridiem = ampmMatch[3].replace(/\./g, "").toLowerCase();
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute <= 59) {
      if (meridiem === "am") {
        if (hour === 12) hour = 0;
      } else if (meridiem === "pm") {
        if (hour < 12) hour += 12;
      }
      return `${pad2(hour)}:${pad2(minute)}`;
    }
  }

  // 24-hour format HH:MM, HH :MM (French spacing), or HH.MM (e.g., "18.00 CET", "23:59 CET", "16 :00")
  const h24Match = text.match(/\b([01]?\d|2[0-3])(?:\s*:\s*|\.)([0-5]\d)\b/);
  if (h24Match) {
    return `${pad2(Number(h24Match[1]))}:${h24Match[2]}`;
  }

  // French / European "16 heures", "16 heures 30", "16h00", "16h"
  const frTimeMatch = text.match(/\b([01]?\d|2[0-3])\s*(?:heures?|h)(?:\s*([0-5]\d))?\b/i);
  if (frTimeMatch) {
    return `${pad2(Number(frTimeMatch[1]))}:${frTimeMatch[2] ?? "00"}`;
  }

  // 4. Written ordinal form: "fourteenth day of September, 2026"
  const writtenMatch = text.match(
    /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty-first|twenty-second|twenty-third|twenty-fourth|twenty-fifth|twenty-sixth|twenty-seventh|twenty-eighth|twenty-ninth|thirtieth|thirty-first)\s+day\s+of\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?),?\s+(\d{4})\b/i
  );
  if (writtenMatch) {
    const day = WRITTEN_DAY_WORDS[writtenMatch[1].toLowerCase()];
    const month = MONTHS[writtenMatch[2].toLowerCase()];
    const year = Number(writtenMatch[3]);
    if (day && month) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return null;
}

const NON_SUBMISSION_MILESTONE_PATTERN =
  /\b(?:publication of|published|rfp issued|issue date|rfp released|rfp posted|advertisement|questions?|queries|clarifications?|inquiries|answers to questions|responses to queries|q&a|pre-bid conference|confirmation of intention|intent to bid|intention to bid|up and running|preferred launch|target(?: website)? launch|project launch|anticipated project start|kick-off|kickoff|contract signature|contract award|planned date for contract|shortlist|finalist|interviews?|presentations?|demos?)\b/i;

const QUERY_OR_QA_EXCLUSION_PATTERN =
  /\b(?:submission of queries|submit questions|deadline to submit questions|clarification questions|intention to bid|intent to bid|answers to questions|responses to queries|q&a|publication of call for tenders)\b/i;

const PROPOSAL_SUBMISSION_PATTERN =
  /\b(?:proposal|proposals|tender|tenders|bid|bids|quotation|quotations|rfp response|submission of (?:proposals|tenders|bids))\b/i;

export function isNonSubmissionMilestone(cand: DeadlineCandidate): boolean {
  const support = cand.supportingText;
  if (QUERY_OR_QA_EXCLUSION_PATTERN.test(support)) {
    return true;
  }
  const hasNonSubmissionKeyword = NON_SUBMISSION_MILESTONE_PATTERN.test(support);
  const hasProposalSubmissionPhrase =
    PROPOSAL_SUBMISSION_PATTERN.test(support) &&
    /\b(?:due|deadline|submit|submitted|submission|received|emailed|uploaded)\b/i.test(
      support
    );

  if (hasNonSubmissionKeyword && !hasProposalSubmissionPhrase) {
    return true;
  }

  // Month-year-only targets (e.g. "June 2027") are project milestones unless explicitly marked as proposals due
  if (
    /^(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}$/i.test(
      cand.value.trim()
    ) &&
    !hasProposalSubmissionPhrase
  ) {
    return true;
  }

  return false;
}

function getOffsetRange(timezone: string | null): [number, number] {
  if (!timezone) {
    // Full Earth range: UTC-12:00 (-720m) to UTC+14:00 (+840m) — never guess a missing timezone.
    return [-720, 840];
  }
  const upper = timezone.trim().toUpperCase();
  if (TIMEZONE_OFFSETS[upper]) {
    return TIMEZONE_OFFSETS[upper];
  }
  const offsetMatch = upper.match(/^(?:UTC|GMT)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/);
  if (offsetMatch) {
    const sign = offsetMatch[1] === "-" ? -1 : 1;
    const hours = Number(offsetMatch[2]);
    const mins = Number(offsetMatch[3] ?? "0");
    const total = sign * (hours * 60 + mins);
    return [total, total];
  }
  return [-720, 840];
}

export function sanitizeDeadlineCandidate(
  cand: DeadlineCandidate
): DeadlineCandidate {
  const combinedSource = `${cand.value} ${cand.supportingText}`;
  const dateIso =
    parseDateIsoFromText(cand.value) ??
    parseDateIsoFromText(cand.supportingText) ??
    (cand.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(cand.dateIso)
      ? cand.dateIso
      : null);

  const time24h =
    parseTime24hFromText(cand.value) ??
    parseTime24hFromText(cand.supportingText) ??
    (cand.time24h && /^\d{2}:\d{2}$/.test(cand.time24h) ? cand.time24h : null);

  // Never allow a guessed timezone that isn't explicitly present in the deadline text.
  const explicitFromText = extractExplicitTimezone(combinedSource);
  let timezone: string | null = explicitFromText;
  if (!timezone && cand.timezone) {
    const escaped = cand.timezone.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`\\b${escaped}\\b`, "i");
    if (pattern.test(combinedSource)) {
      timezone = cand.timezone.trim().toUpperCase();
    }
  }

  return {
    ...cand,
    dateIso,
    time24h,
    timezone,
  };
}

export function deduplicateDeadlineCandidates(
  candidates: DeadlineCandidate[],
  sourceText?: string
): DeadlineCandidate[] {
  const byKey = new Map<string, DeadlineCandidate>();

  for (const cand of candidates) {
    const key = cand.dateIso
      ? `${cand.dateIso}|${cand.time24h ?? ""}|${cand.timezone ?? ""}|${cand.supersededByAddendum ? "sup" : "act"}`
      : `${cand.value.replace(/\s+/g, " ").trim().toLowerCase()}|${cand.supersededByAddendum ? "sup" : "act"}`;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, cand);
      continue;
    }

    // Prefer a candidate whose supportingText verifies against sourceText, then higher specificity
    const candVerified = sourceText
      ? verifyExcerptAgainstSource(sourceText, cand.supportingText)
      : true;
    const existingVerified = sourceText
      ? verifyExcerptAgainstSource(sourceText, existing.supportingText)
      : true;

    if (candVerified && !existingVerified) {
      byKey.set(key, cand);
    } else if (candVerified === existingVerified) {
      if (scoreSpecificity(cand) > scoreSpecificity(existing)) {
        byKey.set(key, cand);
      }
    }
  }

  return Array.from(byKey.values());
}

export type CandidateTiming =
  | "expired"
  | "open"
  | "ambiguous_timezone"
  | "unparsed";

export function evaluateCandidateTiming(
  cand: DeadlineCandidate,
  now: Date
): CandidateTiming {
  if (!cand.dateIso) return "unparsed";
  const parts = cand.dateIso.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "unparsed";
  const [year, month, day] = parts;

  let startHour = 0;
  let startMin = 0;
  let endHour = 23;
  let endMin = 59;
  let endSec = 59;
  let endMs = 999;

  if (cand.time24h) {
    const [h, m] = cand.time24h.split(":").map(Number);
    if (!Number.isNaN(h) && !Number.isNaN(m)) {
      startHour = h;
      startMin = m;
      endHour = h;
      endMin = m;
      endSec = 0;
      endMs = 0;
    }
  }

  const startLocalMs = Date.UTC(year, month - 1, day, startHour, startMin, 0, 0);
  const endLocalMs = Date.UTC(year, month - 1, day, endHour, endMin, endSec, endMs);

  const [minOffset, maxOffset] = getOffsetRange(cand.timezone);
  const earliestUtcMs = startLocalMs - maxOffset * 60_000;
  const latestUtcMs = endLocalMs - minOffset * 60_000;
  const nowMs = now.getTime();

  if (nowMs > latestUtcMs) return "expired";
  if (nowMs < earliestUtcMs) return "open";
  return "ambiguous_timezone";
}

function candidatesConflict(a: DeadlineCandidate, b: DeadlineCandidate): boolean {
  if (a.dateIso && b.dateIso && a.dateIso !== b.dateIso) {
    return true;
  }
  if (
    a.dateIso &&
    b.dateIso &&
    a.dateIso === b.dateIso &&
    a.time24h &&
    b.time24h &&
    a.time24h !== b.time24h
  ) {
    return true;
  }
  if (
    a.dateIso &&
    b.dateIso &&
    a.dateIso === b.dateIso &&
    a.timezone &&
    b.timezone &&
    a.timezone !== b.timezone
  ) {
    const [aMin, aMax] = getOffsetRange(a.timezone);
    const [bMin, bMax] = getOffsetRange(b.timezone);
    if (aMax < bMin || bMax < aMin) {
      return true;
    }
  }
  if (!a.dateIso && !b.dateIso) {
    return (
      a.value.replace(/\s+/g, " ").trim().toLowerCase() !==
      b.value.replace(/\s+/g, " ").trim().toLowerCase()
    );
  }
  return false;
}

function scoreSpecificity(c: DeadlineCandidate): number {
  let score = 0;
  if (c.dateIso) score += 4;
  if (c.time24h) score += 2;
  if (c.timezone) score += 1;
  return score;
}

export interface DeadlineEvaluation {
  status: DeadlineStatus;
  primaryCandidate: DeadlineCandidate | null;
  activeCandidates: DeadlineCandidate[];
  conflictDescription: string | null;
}

export function evaluateDeadlines(
  rawCandidates: DeadlineCandidate[],
  now: Date
): DeadlineEvaluation {
  const sanitized = deduplicateDeadlineCandidates(
    rawCandidates.map(sanitizeDeadlineCandidate)
  );
  if (sanitized.length === 0) {
    return {
      status: "not_stated",
      primaryCandidate: null,
      activeCandidates: [],
      conflictDescription: null,
    };
  }

  const nonSuperseded = sanitized.filter((c) => !c.supersededByAddendum);
  const activeCandidates =
    nonSuperseded.length > 0 ? nonSuperseded : sanitized;

  let hasConflict = false;
  for (let i = 0; i < activeCandidates.length; i++) {
    for (let j = i + 1; j < activeCandidates.length; j++) {
      if (candidatesConflict(activeCandidates[i], activeCandidates[j])) {
        hasConflict = true;
        break;
      }
    }
    if (hasConflict) break;
  }

  const timings = activeCandidates.map((c) => evaluateCandidateTiming(c, now));
  const allExpired = timings.every((t) => t === "expired");
  const anyAmbiguousTz = timings.some((t) => t === "ambiguous_timezone");
  const anyUnparsed = timings.some((t) => t === "unparsed");

  const sortedBySpecificity = [...activeCandidates].sort(
    (a, b) => scoreSpecificity(b) - scoreSpecificity(a)
  );
  const primaryCandidate = sortedBySpecificity[0] ?? null;

  const uniqueCandidateLabels = Array.from(
    new Set(
      activeCandidates.map((c) =>
        c.page ? `${c.value} (p.${c.page})` : c.value
      )
    )
  );

  if (allExpired) {
    return {
      status: "expired",
      primaryCandidate,
      activeCandidates,
      conflictDescription: hasConflict
        ? `Conflicting expired deadlines: ${uniqueCandidateLabels.join(" vs ")}`
        : null,
    };
  }

  if (hasConflict) {
    return {
      status: "conflicting",
      primaryCandidate,
      activeCandidates,
      conflictDescription: `Conflicting submission deadlines found: ${uniqueCandidateLabels.join(" vs ")}`,
    };
  }

  if (anyAmbiguousTz || anyUnparsed) {
    return {
      status: "ambiguous_timezone",
      primaryCandidate,
      activeCandidates,
      conflictDescription: null,
    };
  }

  return {
    status: "open",
    primaryCandidate,
    activeCandidates,
    conflictDescription: null,
  };
}
