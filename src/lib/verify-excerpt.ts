import type { BriefExtraction, UnsupportedFieldFlag } from "./types";
import { decodeCommonHtmlEntities } from "./radar/normalize";

export function normalizeWhitespace(text: string): string {
  return decodeCommonHtmlEntities(text)
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/[\u00a0\u202f\u2009]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type SourceSegment =
  | { kind: "text"; text: string }
  | { kind: "linewrap"; left: string; right: string };

function tokenizeSourceForLineWraps(sourceText: string): SourceSegment[] {
  const segments: SourceSegment[] = [];
  const lineWrapRegex = /([A-Za-z0-9]+)-\r?\n[ \t]*([A-Za-z0-9]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = lineWrapRegex.exec(sourceText)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        kind: "text",
        text: sourceText.slice(lastIndex, match.index),
      });
    }
    segments.push({
      kind: "linewrap",
      left: match[1],
      right: match[2],
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < sourceText.length) {
    segments.push({
      kind: "text",
      text: sourceText.slice(lastIndex),
    });
  }

  return segments;
}

function buildNormalizedSourceWithMarkers(sourceText: string): {
  flat: string;
  wraps: Map<number, string[]>;
} {
  const segments = tokenizeSourceForLineWraps(sourceText);
  let rawMarked = "";
  const wrapChoices: Array<{ token: string; choices: string[] }> = [];

  segments.forEach((seg, idx) => {
    if (seg.kind === "text") {
      rawMarked += seg.text;
    } else {
      const token = `\u0000W${idx}\u0000`;
      rawMarked += token;
      wrapChoices.push({
        token,
        choices: [
          `${seg.left}-${seg.right}`,
          `${seg.left}${seg.right}`,
          `${seg.left}- ${seg.right}`,
        ],
      });
    }
  });

  const normalized = normalizeWhitespace(rawMarked);
  const wraps = new Map<number, string[]>();
  // Replace each marker in normalized string with sentinel '\u0001' of length 1
  // while storing its allowed expanded strings keyed by flat index.
  let flat = "";
  let i = 0;
  let wrapCursor = 0;
  while (i < normalized.length) {
    if (normalized[i] === "\u0000") {
      const end = normalized.indexOf("\u0000", i + 1);
      if (end !== -1 && wrapCursor < wrapChoices.length) {
        const flatIdx = flat.length;
        flat += "\u0001";
        wraps.set(flatIdx, wrapChoices[wrapCursor].choices);
        wrapCursor++;
        i = end + 1;
        continue;
      }
    }
    flat += normalized[i];
    i++;
  }

  return { flat, wraps };
}

function matchFromPosition(
  flat: string,
  wraps: Map<number, string[]>,
  startFlatIdx: number,
  target: string
): boolean {
  let fi = startFlatIdx;
  let ti = 0;

  while (ti < target.length && fi < flat.length) {
    if (flat[fi] === "\u0001") {
      const choices = wraps.get(fi) ?? [];
      let matchedChoice = false;
      for (const choice of choices) {
        // Allow matching at start of target (e.g. excerpt starts inside/at line-wrap) or mid-excerpt
        if (target.startsWith(choice, ti)) {
          ti += choice.length;
          fi += 1;
          matchedChoice = true;
          break;
        }
      }
      if (!matchedChoice) return false;
    } else {
      if (flat[fi] !== target[ti]) return false;
      fi += 1;
      ti += 1;
    }
  }

  return ti === target.length;
}

/**
 * Verifies an excerpt against the source text, allowing whitespace normalization
 * and verified PDF line-wrap dehyphenation (`word-\npart` -> `word-part` / `wordpart`),
 * while rejecting changed wording, kerning rewrites, or stitched quotes.
 */
export function verifyExcerptAgainstSource(
  sourceText: string,
  excerpt: string | null | undefined
): boolean {
  if (!excerpt) return false;
  const normExcerpt = normalizeWhitespace(excerpt);
  if (!normExcerpt) return false;

  if (normalizeWhitespace(sourceText).includes(normExcerpt)) {
    return true;
  }

  const { flat, wraps } = buildNormalizedSourceWithMarkers(sourceText);
  if (wraps.size === 0) return false;

  const firstChar = normExcerpt[0];
  for (let i = 0; i < flat.length; i++) {
    if (flat[i] === "\u0001") {
      const choices = wraps.get(i) ?? [];
      if (choices.some((c) => c[0] === firstChar)) {
        if (matchFromPosition(flat, wraps, i, normExcerpt)) return true;
      }
    } else if (flat[i] === firstChar) {
      if (matchFromPosition(flat, wraps, i, normExcerpt)) return true;
    }
  }

  return false;
}

/**
 * Resolves a 1-based page number from explicit `--- PAGE N ---` markers if present.
 */
export function findPageForExcerpt(
  sourceText: string,
  excerpt: string | null | undefined
): number | null {
  if (!excerpt) return null;
  const normalizedExcerpt = normalizeWhitespace(excerpt);
  if (!normalizedExcerpt) return null;

  const pageRegex = /---\s*PAGE\s+(\d+)\s*---/gi;
  const markers: Array<{ page: number; index: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = pageRegex.exec(sourceText)) !== null) {
    markers.push({ page: Number(match[1]), index: match.index });
  }
  if (markers.length === 0) return null;

  for (let i = 0; i < markers.length; i++) {
    const start = markers[i].index;
    const end = i + 1 < markers.length ? markers[i + 1].index : sourceText.length;
    const slice = sourceText.slice(start, end);
    if (verifyExcerptAgainstSource(slice, normalizedExcerpt)) {
      return markers[i].page;
    }
  }

  // Fallback: locate the first distinctive 25-char anchor to attribute page for flagged excerpts
  const anchor = normalizedExcerpt.slice(0, Math.min(28, normalizedExcerpt.length));
  if (anchor.length >= 10) {
    for (let i = 0; i < markers.length; i++) {
      const start = markers[i].index;
      const end = i + 1 < markers.length ? markers[i + 1].index : sourceText.length;
      const slice = sourceText.slice(start, end);
      if (verifyExcerptAgainstSource(slice, anchor)) {
        return markers[i].page;
      }
    }
  }

  return null;
}

function isLikelyAmbiguousPdfLayout(
  sourceText: string,
  excerpt: string
): boolean {
  const words = normalizeWhitespace(excerpt)
    .split(" ")
    .filter((w) => w.length >= 4);
  if (words.length < 4) return false;

  const first = words[0];
  const last = words[words.length - 1];
  const normSource = normalizeWhitespace(sourceText);
  let pos = normSource.indexOf(first);
  while (pos !== -1) {
    const windowSlice = normSource.slice(pos, pos + excerpt.length * 2 + 250);
    if (
      windowSlice.includes(last) &&
      (/---\s*PAGE\s+\d+\s*---/i.test(windowSlice) ||
        words.slice(1, -1).every((w) => windowSlice.includes(w)))
    ) {
      return true;
    }
    pos = normSource.indexOf(first, pos + first.length);
  }
  return false;
}

export function findUnsupportedFields(
  sourceText: string,
  extraction: BriefExtraction
): UnsupportedFieldFlag[] {
  const flags: UnsupportedFieldFlag[] = [];

  function checkField(
    field: string,
    excerpt: string | null | undefined,
    explicitPage: number | null = null
  ) {
    if (!excerpt || !excerpt.trim()) {
      flags.push({
        field,
        page: explicitPage,
        excerpt: "",
        reason: "Missing supporting excerpt for extracted field.",
      });
      return;
    }
    if (!verifyExcerptAgainstSource(sourceText, excerpt)) {
      const page = explicitPage ?? findPageForExcerpt(sourceText, excerpt);
      const ambiguous = isLikelyAmbiguousPdfLayout(sourceText, excerpt);
      flags.push({
        field,
        page,
        excerpt,
        reason: ambiguous
          ? "Ambiguous PDF layout (interleaved columns, kerning split, or page break) across supporting excerpt — flagged for review rather than stitching."
          : "Supporting excerpt does not match source text (changed wording or stitched quote).",
      });
    }
  }

  if (extraction.projectName.value !== null) {
    checkField("projectName", extraction.projectName.supportingText);
  }
  if (extraction.submissionEmails.value) {
    extraction.submissionEmails.value.forEach((entry, idx) => {
      checkField(`submissionEmails[${idx}]`, entry.supportingText);
    });
  }
  if (extraction.deadline.value !== null) {
    checkField("deadline", extraction.deadline.supportingText);
  }

  extraction.deadlineCandidates.forEach((cand, idx) => {
    checkField(`deadlineCandidates[${idx}]`, cand.supportingText, cand.page);
  });

  if (extraction.overseasEligibility.status !== "not_stated") {
    checkField(
      "overseasEligibility",
      extraction.overseasEligibility.supportingText
    );
  }

  if (extraction.eligibilityRules.value) {
    extraction.eligibilityRules.value.forEach((rule, idx) => {
      checkField(`eligibilityRules[${idx}]`, rule.supportingText);
    });
  }

  return flags;
}
