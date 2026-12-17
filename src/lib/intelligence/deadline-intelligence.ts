import {
  deduplicateDeadlineCandidates,
  evaluateCandidateTiming,
  evaluateDeadlines,
  extractExplicitTimezone,
  parseDateIsoFromText,
  parseTime24hFromText,
} from "../dates";
import type { DeadlineCandidate, DeadlineStatus } from "../types";
import type { ProcurementDocumentRecord } from "./document-intelligence";
import type { CrossSectionResolution } from "./section-processor";

export type TimelineEventRole =
  | "publication"
  | "clarification"
  | "registration"
  | "submission"
  | "opening"
  | "contract_delivery"
  | "unspecified";

export interface TypedTimelineMilestone {
  role: TimelineEventRole;
  rawText: string;
  dateIso: string | null;
  time24h: string | null;
  timezone: string | null;
  documentId: string | null;
  pageNumber: number | null;
  sectionHint: string | null;
  supersededByAmendment: boolean;
  isCrossSectionReference: boolean;
  resolvedViaSection: string | null;
}

export interface DeadlineIntelligenceReport {
  status: DeadlineStatus;
  isExpired: boolean;
  dateExtracted: boolean;
  timezoneConfirmed: boolean;
  hasUnresolvedConflict: boolean;
  conflictDates: string[];
  confirmedSubmissionDeadline: TypedTimelineMilestone | null;
  submissionDeadlines: TypedTimelineMilestone[];
  clarificationDeadlines: TypedTimelineMilestone[];
  registrationDeadlines: TypedTimelineMilestone[];
  openingDates: TypedTimelineMilestone[];
  publicationDates: TypedTimelineMilestone[];
  contractDeliveryDates: TypedTimelineMilestone[];
  unresolvedCrossReferences: string[];
  conflictDescription: string | null;
}

const FRENCH_MONTHS: Record<string, number> = {
  janvier: 1,
  "janv": 1,
  février: 2,
  fevrier: 2,
  "févr": 2,
  mars: 3,
  avril: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  "juil": 7,
  août: 8,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  décembre: 12,
  decembre: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function parseExtendedDateIsoFromText(text: string): string | null {
  const std = parseDateIsoFromText(text);
  if (std) return std;

  // French written dates: "12 janvier 2027", "le 15 janvier 2027"
  const frMatch = text.match(
    /\b(\d{1,2})(?:er|e|ème)?\s+(janvier|janv\.?|f[ée]vrier|f[ée]vr\.?|mars|avril|mai|juin|juillet|juil\.?|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)\s+(20\d{2})\b/i
  );
  if (frMatch) {
    const day = Number(frMatch[1]);
    const monthKey = frMatch[2].replace(/\.$/, "").toLowerCase();
    const month = FRENCH_MONTHS[monthKey];
    const year = Number(frMatch[3]);
    if (month && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // Unambiguous European DD.MM.YYYY / DD/MM/YYYY when day >= 13
  const dmySlash = text.match(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/);
  if (dmySlash) {
    const first = Number(dmySlash[1]);
    const second = Number(dmySlash[2]);
    const year = Number(dmySlash[3]);
    if (first > 12 && first <= 31 && second >= 1 && second <= 12) {
      return `${year}-${pad2(second)}-${pad2(first)}`;
    }
    if (second > 12 && second <= 31 && first >= 1 && first <= 12) {
      return `${year}-${pad2(first)}-${pad2(second)}`;
    }
  }

  return null;
}

export function parseExtendedTime24hFromText(text: string): string | null {
  const std = parseTime24hFromText(text);
  if (std) return std;
  if (/\b12\s*noon\b|\bnoon\b/i.test(text)) return "12:00";
  if (/\bmidnight\b/i.test(text)) return "23:59";
  return null;
}

export function classifyTimelineRole(contextLine: string): TimelineEventRole {
  const s = contextLine.toLowerCase();

  // Check explicit non-submission roles first so "Q&A" or "Intent to Submit" never pollutes submission dates
  if (
    /\b(clarifications?|questions?\s+(?:due|must\s+be\s+received|deadline|cutoff|cut-off)|written\s+questions|inquir(?:y|ies)|queries|answers\s+to\s+questions|responses?\s+to\s+queries|q\s*&\s*a|pre-?bid\s+conference|written\s+comments)\b/i.test(
      s
    )
  ) {
    return "clarification";
  }

  if (
    /\b(intent\s+to\s+submit|intention\s+to\s+bid|confirm\s+participation|vendor\s+registration\s+deadline|registration\s+due|notice\s+of\s+intent|rsvp)\b/i.test(
      s
    )
  ) {
    return "registration";
  }

  if (
    /\b(bid\s+opening|public\s+opening|proposals?\s+(?:will\s+be\s+)?opened|tender\s+opening|opening\s+of\s+bids)\b/i.test(
      s
    )
  ) {
    return "opening";
  }

  if (
    /\b(issued\s+on|date\s+(?:of\s+)?issue|issue\s+date|rfp\s+(?:issued|released|posted|published)|published\s+(?:on|date)|publication\s+date|date\s+de\s+publication|notice\s+date|advertisement\s+date)\b/i.test(
      s
    )
  ) {
    return "publication";
  }

  if (
    /\b(target\s+(?:website\s+)?launch|project\s+launch|anticipated\s+(?:start|kick-?off|award|contract)|expected\s+to\s+commence|will\s+not\s+extend\s+beyond|contract\s+(?:signature|award|start|completion|end)|deliverable\s+due|go-?live|project\s+duration|end\s+date\s+of\s+contract|phase\s+\d+\s+completion)\b/i.test(
      s
    )
  ) {
    return "contract_delivery";
  }

  if (
    /\b(proposal\s+submission\s+deadline|proposal\s+due(?:\s+date)?|responses?\s+due(?:\s+date)?|deadline\s+for\s+(?:the\s+)?proposal\s+submission|(?:proposals?|expressions?(?:\s+of\s+interest)?(?:\s*\(?eoi\)?)?|eoi|applications?|responses?|submissions?|bids?|tenders?|submittals?)\s+(?:in\s+[a-z]+\s+)?(?:must\s+be\s+|are\s+|should\s+be\s+)?(?:due|received|submitted|delivered)|closing\s+date|date\s+de\s+cl[ôo]ture|submission\s+deadline|deadline\s+for\s+(?:submission|receipt|submitting|tenders|proposals|bids|eoi|expressions?\s+of\s+interest)|tender\s+deadline|bid\s+due|rfp\s+(?:due|closes?|closing)|offers?\s+(?:must\s+be\s+)?received|deadline\s+(?:is\s+)?(?:hereby\s+)?(?:extended|moved|postponed|revised)|extended\s+(?:from\s+[^.\n]{0,50}\s+)?(?:to|until)|due\s+(?:no\s+later\s+than|on\s+or\s+before|by)|date\s+limite\s+de\s+(?:d[ée]p[ôo]t|soumission|r[ée]ception)|(?:manifestations?\s+d['’]int[ée]r[êe]t|offres?|propositions?|candidatures?)[^.\n]{0,160}\b(?:d[ée]pos[ée]es|remises?|envoy[ée]es|au\s+plus\s+tard\s+le)|d[ée]pos[ée]es\s+au\s+plus\s+tard\s+le|remises?\s+(?:au\s+plus\s+tard|avant\s+le))\b/i.test(
      s
    )
  ) {
    return "submission";
  }

  return "unspecified";
}

function splitDocumentTextForDateScanning(
  doc: ProcurementDocumentRecord
): Array<{ pageNumber: number; line: string; prevLine: string }> {
  const rows: Array<{ pageNumber: number; line: string; prevLine: string }> = [];
  const pages =
    doc.pages.length > 0
      ? doc.pages.map((p) => ({ pageNumber: p.pageNumber, text: p.text }))
      : [{ pageNumber: 1, text: doc.extractedText ?? "" }];

  for (const p of pages) {
    // Rejoin month-day dates split across a PDF line wrap (e.g., "August\n21, 2026")
    const unwrapped = p.text
      .replace(/--- PAGE \d+ ---/g, "")
      .replace(
        /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)\r?\n[ \t]*(\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})/gi,
        "$1 $2"
      );
    const rawLines = unwrapped
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (let i = 0; i < rawLines.length; i++) {
      rows.push({
        pageNumber: p.pageNumber,
        line: rawLines[i],
        prevLine: i > 0 ? rawLines[i - 1] : "",
      });
    }
  }
  return rows;
}

const SECTION_REF_TIMELINE_PATTERN =
  /(?:date|time|deadline)[^.]{0,60}(?:(?:specified|stated|indicated|listed)\s+in|per|see)\s+(Section\s+\d+[^.;\n]*|Data\s*Sheet|Bid\s*Data\s*Sheet|above|cover\s*page)/i;

const AMENDMENT_EXTENDS_PATTERN =
  /\b(?:addendum|corrigendum|erratum|amendment)\b[^.\n]{0,120}\b(?:extend|extended|amend|amended|supersede|superseded|replaced|new\s+(?:closing|submission)\s+date|revised\s+(?:closing|submission|deadline))\b|\b(?:deadline|closing\s+date)\b[^.\n]{0,80}\b(?:is\s+hereby\s+extended|has\s+been\s+extended|extended\s+(?:from|to|until))\b/i;

export function extractDeadlineIntelligence(input: {
  documents: readonly ProcurementDocumentRecord[];
  crossSectionResolutions?: readonly CrossSectionResolution[];
  fallbackDeadlineIso?: string | null;
  fallbackDeadlineDisplay?: string | null;
  now?: Date;
}): DeadlineIntelligenceReport {
  const now = input.now ?? new Date();
  const rawMilestones: TypedTimelineMilestone[] = [];
  const unresolvedCrossReferences: string[] = [];
  let hasExplicitAmendmentExtension = false;

  for (const doc of input.documents) {
    if (
      !doc.extractedText ||
      (doc.extractionStatus !== "extracted" && doc.extractionStatus !== "ocr_completed")
    ) {
      continue;
    }

    const lines = splitDocumentTextForDateScanning(doc);
    for (let i = 0; i < lines.length; i++) {
      const { pageNumber, line, prevLine } = lines[i];

      const secRefMatch = line.match(SECTION_REF_TIMELINE_PATTERN);
      if (secRefMatch) {
        const refTarget = secRefMatch[1].trim();
        const resolved = (input.crossSectionResolutions ?? []).find(
          (r) =>
            r.targetSectionTitle.toLowerCase().includes(refTarget.toLowerCase()) ||
            r.referencePhrase.toLowerCase().includes(refTarget.toLowerCase())
        );
        if (!resolved && !/above/i.test(refTarget)) {
          unresolvedCrossReferences.push(
            `Timeline refers to '${refTarget}' (cited in ${doc.title} p.${pageNumber}).`
          );
        }
      }

      // Parse date on line (or table cell spanning current + next line)
      const lineDateIso = parseExtendedDateIsoFromText(line);
      if (!lineDateIso) continue;

      // Prepend preceding label lines (up to 3 dateless table-cell lines) ONLY when prev lines are header/label without their own date
      const isDateFieldRow = /^date\s*:/i.test(line);
      const prevHasDate = prevLine ? Boolean(parseExtendedDateIsoFromText(prevLine)) : false;
      const hasNonTimeLabelColon = /(?:[a-z]{2,}|\d{4}):/i.test(line) && !isDateFieldRow;
      const isMidSentenceLineWrap =
        Boolean(prevLine) && !prevHasDate && !/[.;:!?]$/.test(prevLine.trim());
      let contextWindow = line;
      if (
        prevLine &&
        !prevHasDate &&
        !hasNonTimeLabelColon &&
        (isDateFieldRow || prevLine.trim().endsWith(":") || line.length < 45 || isMidSentenceLineWrap)
      ) {
        const prefixLines: string[] = [];
        for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
          if (lines[k].pageNumber !== pageNumber) break;
          if (parseExtendedDateIsoFromText(lines[k].line)) break;
          if (/^time\s*(?:zone)?\s*:/i.test(lines[k].line)) break;
          prefixLines.unshift(lines[k].line);
          if (lines[k].line.trim().endsWith(":") && prefixLines.length >= 2) break;
        }
        if (prefixLines.length > 0) {
          contextWindow = `${prefixLines.join(" ")} | ${line}`;
        }
      }
      const role = classifyTimelineRole(contextWindow);
      if (role === "unspecified") continue;

      const followLines: string[] = [];
      for (let k = i + 1; k <= Math.min(lines.length - 1, i + 2); k++) {
        if (lines[k].pageNumber !== pageNumber) break;
        if (parseExtendedDateIsoFromText(lines[k].line)) break;
        if (lines[k].line.length < 36 || /^time\s*(?:zone)?\s*:/i.test(lines[k].line)) {
          followLines.push(lines[k].line);
        } else {
          break;
        }
      }
      const timeWindow = [line, ...followLines].join(" ");
      const time24h =
        parseExtendedTime24hFromText(line) ??
        parseExtendedTime24hFromText(timeWindow);
      const timezone =
        extractExplicitTimezone(line) ?? extractExplicitTimezone(timeWindow);

      const lineOrPrevAmended =
        AMENDMENT_EXTENDS_PATTERN.test(line) ||
        AMENDMENT_EXTENDS_PATTERN.test(prevLine) ||
        doc.documentRole === "addendum";
      if (role === "submission" && lineOrPrevAmended) {
        hasExplicitAmendmentExtension = true;
      }

      rawMilestones.push({
        role,
        rawText: contextWindow.slice(0, 260),
        dateIso: lineDateIso,
        time24h,
        timezone,
        documentId: doc.id,
        pageNumber,
        sectionHint: doc.title,
        supersededByAmendment: false,
        isCrossSectionReference: false,
        resolvedViaSection: null,
      });
    }
  }

  // Deduplicate within each role by normalized date+time+timezone
  const dedupedByRole = new Map<TimelineEventRole, TypedTimelineMilestone[]>();
  for (const m of rawMilestones) {
    const list = dedupedByRole.get(m.role) ?? [];
    const key = `${m.dateIso ?? ""}|${m.time24h ?? ""}|${m.timezone ?? ""}`;
    const existingIdx = list.findIndex(
      (x) => `${x.dateIso ?? ""}|${x.time24h ?? ""}|${x.timezone ?? ""}` === key
    );
    if (existingIdx === -1) {
      list.push(m);
    } else {
      // Prefer milestone that came from PDF / addendum or higher specificity (time + tz)
      const existing = list[existingIdx];
      const curScore =
        (m.time24h ? 2 : 0) + (m.timezone ? 1 : 0) + (m.pageNumber && m.pageNumber > 1 ? 1 : 0);
      const extScore =
        (existing.time24h ? 2 : 0) +
        (existing.timezone ? 1 : 0) +
        (existing.pageNumber && existing.pageNumber > 1 ? 1 : 0);
      if (curScore > extScore) {
        list[existingIdx] = m;
      }
    }
    dedupedByRole.set(m.role, list);
  }

  const rawSubmissionDeadlines = dedupedByRole.get("submission") ?? [];

  // Exclude synthetic API header echo ("Proposal Submission Deadline: YYYY-MM-DD · HH:MM · EST")
  // when borrower document text states the exact same date & hour with an explicit local timezone
  // (e.g., WB Washington EST metadata alongside borrower's "16 heures, TU+1"), while NEVER
  // suppressing real date conflicts such as IB-19 ("12 janvier" vs "13 janvier").
  const inDocSubs = rawSubmissionDeadlines.filter(
    (m) => !/^Proposal\s+Submission\s+Deadline\s*:/i.test(m.rawText.trim())
  );
  const submissionDeadlines =
    inDocSubs.length > 0
      ? rawSubmissionDeadlines.filter((m) => {
          if (!/^Proposal\s+Submission\s+Deadline\s*:/i.test(m.rawText.trim())) {
            return true;
          }
          // World Bank / OCDS summary headers convert date-only timestamps into EST/GMT midnight (00:00/05:00)
          // or stamp Washington server EST alongside an explicit in-document borrower closing time on the same date.
          const isSyntheticPlaceholderHeader =
            m.time24h === "00:00" ||
            m.time24h === "05:00" ||
            !m.time24h ||
            m.timezone === "EST";
          const overriddenByInDocSameDate = inDocSubs.some(
            (docSub) =>
              docSub.dateIso === m.dateIso &&
              (Boolean(docSub.time24h) || Boolean(docSub.timezone)) &&
              (isSyntheticPlaceholderHeader ||
                (Boolean(docSub.timezone) &&
                  docSub.timezone !== m.timezone &&
                  (!docSub.time24h || !m.time24h || docSub.time24h === m.time24h)))
          );
          return !overriddenByInDocSameDate;
        })
      : rawSubmissionDeadlines;

  // Handle explicit amendment superseding earlier submission date(s)
  if (hasExplicitAmendmentExtension && submissionDeadlines.length > 1) {
    const addendumTagged = submissionDeadlines.filter(
      (m) =>
        AMENDMENT_EXTENDS_PATTERN.test(m.rawText) ||
        (m.sectionHint && /addendum|corrigendum|erratum/i.test(m.sectionHint))
    );
    if (addendumTagged.length > 0) {
      const latestExtendedDate = addendumTagged
        .map((m) => m.dateIso ?? "")
        .sort()
        .at(-1);
      for (const m of submissionDeadlines) {
        if (m.dateIso && latestExtendedDate && m.dateIso < latestExtendedDate) {
          m.supersededByAmendment = true;
        }
      }
    }
  }

  // Feed active + superseded submission candidates into BidSift's canonical evaluateDeadlines
  const candidatesForEval: DeadlineCandidate[] = submissionDeadlines.map((m) => ({
    value: m.rawText,
    dateIso: m.dateIso,
    time24h: m.time24h,
    timezone: m.timezone,
    page: m.pageNumber,
    supportingText: m.rawText,
    supersededByAddendum: m.supersededByAmendment,
    addendumNote: m.supersededByAmendment ? "Superseded by addendum extension" : null,
  }));

  // If documents stated no explicit submission date inside extracted text, optionally inspect
  // already-ingested API metadata deadline WITHOUT inventing a missing timezone
  if (candidatesForEval.length === 0 && input.fallbackDeadlineIso) {
    const isoDate = input.fallbackDeadlineIso.slice(0, 10);
    const display = input.fallbackDeadlineDisplay ?? input.fallbackDeadlineIso;
    const tz = extractExplicitTimezone(display);
    const hhmm = parseExtendedTime24hFromText(display);
    const fallbackMilestone: TypedTimelineMilestone = {
      role: "submission",
      rawText: `Listing Metadata Deadline: ${display}`,
      dateIso: /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? isoDate : null,
      time24h: hhmm,
      timezone: tz,
      documentId: null,
      pageNumber: null,
      sectionHint: "Structured Portal Metadata",
      supersededByAmendment: false,
      isCrossSectionReference: false,
      resolvedViaSection: null,
    };
    submissionDeadlines.push(fallbackMilestone);
    candidatesForEval.push({
      value: fallbackMilestone.rawText,
      dateIso: fallbackMilestone.dateIso,
      time24h: fallbackMilestone.time24h,
      timezone: fallbackMilestone.timezone,
      page: null,
      supportingText: fallbackMilestone.rawText,
      supersededByAddendum: false,
      addendumNote: null,
    });
  }

  const dedupedCandidates = deduplicateDeadlineCandidates(candidatesForEval);
  const evaluation = evaluateDeadlines(dedupedCandidates, now);
  const activeSubs = submissionDeadlines.filter((m) => !m.supersededByAmendment);

  let confirmedSubmissionDeadline: TypedTimelineMilestone | null = null;
  if (evaluation.primaryCandidate && evaluation.status !== "conflicting") {
    const matchingPrimary = activeSubs.filter(
      (m) => m.dateIso === evaluation.primaryCandidate?.dateIso
    );
    confirmedSubmissionDeadline =
      matchingPrimary.find((m) => Boolean(m.timezone) && Boolean(m.time24h)) ??
      matchingPrimary.find((m) => Boolean(m.timezone)) ??
      matchingPrimary[0] ??
      activeSubs[0] ??
      null;
  }

  // Detect explicitly closed notices (e.g., "The RFP is now closed and we are no longer accepting proposals")
  // even when no past calendar closing date remains in the page banner.
  const explicitClosedNotice = input.documents.some(
    (d) =>
      d.extractedText &&
      /\b(?:the\s+)?(?:rfp|tender|solicitation|call)\s+is\s+(?:now\s+)?closed\b|\bno\s+longer\s+accepting\s+(?:proposals|bids|applications|submissions)\b/i.test(
        d.extractedText
      )
  );

  const isExpired =
    explicitClosedNotice ||
    evaluation.status === "expired" ||
    (activeSubs.length > 0 &&
      activeSubs.every((m) => {
        const timing = evaluateCandidateTiming(
          {
            value: m.rawText,
            dateIso: m.dateIso,
            time24h: m.time24h,
            timezone: m.timezone,
            page: m.pageNumber,
            supportingText: m.rawText,
            supersededByAddendum: false,
            addendumNote: null,
          },
          now
        );
        return timing === "expired";
      }));

  const conflictDates =
    evaluation.status === "conflicting"
      ? Array.from(
          new Set(
            activeSubs
              .map((m) => m.dateIso)
              .filter((d): d is string => Boolean(d))
          )
        ).sort()
      : [];

  return {
    status: explicitClosedNotice ? "expired" : evaluation.status,
    isExpired,
    dateExtracted: Boolean(confirmedSubmissionDeadline?.dateIso),
    timezoneConfirmed: Boolean(confirmedSubmissionDeadline?.timezone),
    hasUnresolvedConflict: evaluation.status === "conflicting",
    conflictDates,
    confirmedSubmissionDeadline,
    submissionDeadlines,
    clarificationDeadlines: dedupedByRole.get("clarification") ?? [],
    registrationDeadlines: dedupedByRole.get("registration") ?? [],
    openingDates: dedupedByRole.get("opening") ?? [],
    publicationDates: dedupedByRole.get("publication") ?? [],
    contractDeliveryDates: dedupedByRole.get("contract_delivery") ?? [],
    unresolvedCrossReferences,
    conflictDescription: evaluation.conflictDescription,
  };
}
