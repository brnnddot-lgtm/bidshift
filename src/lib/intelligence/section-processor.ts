import type { ProcurementDocumentRecord } from "./document-intelligence";
import type { RawExtractedRequirementCandidate } from "./requirement-schema";
import { normalizeWhitespace } from "../verify-excerpt";

export interface CrossSectionResolution {
  referencePhrase: string;
  fromSectionId: string;
  fromSectionTitle: string;
  targetSectionId: string;
  targetSectionTitle: string;
  targetPageRange: string;
  targetPreview: string;
}

export interface DocumentSection {
  id: string;
  documentId: string;
  documentTitle: string;
  documentRole: ProcurementDocumentRecord["documentRole"];
  isPdfOrMetadata: boolean;
  index: number;
  sectionNumber: string | null;
  title: string;
  startPage: number;
  endPage: number;
  text: string;
  estimatedTokens: number;
  priorityScore: number;
  isBoilerplate: boolean;
  hasTable: boolean;
  crossReferences: string[];
  resolvedTargets: CrossSectionResolution[];
}

export interface ExtractionChunk {
  chunkIndex: number;
  sectionScope: string;
  sections: DocumentSection[];
  estimatedTokens: number;
}

export interface ExtractionCoverageReport {
  mode: "single_pass" | "selective_multi_pass";
  totalSections: number;
  processedSections: number;
  skippedBoilerplateSections: number;
  omittedRelevantSections: Array<{
    documentId: string;
    title: string;
    pageRange: string;
    estimatedTokens: number;
  }>;
  totalChunksPlanned: number;
  chunksExecuted: number;
  crossReferencesResolved: CrossSectionResolution[];
  coverageComplete: boolean;
  incompleteReasons: string[];
}

export interface ExtractionPlan {
  mode: "single_pass" | "selective_multi_pass";
  sections: DocumentSection[];
  chunks: ExtractionChunk[];
  coverage: ExtractionCoverageReport;
}

const SINGLE_PASS_TOKEN_THRESHOLD = 9_500;
const CHUNK_TOKEN_TARGET = 9_500;
const MAX_CHUNKS_PER_JOB = 4;

const SECTION_HEADING_PATTERNS: RegExp[] = [
  /^(?:SECTION|PART|ARTICLE|CHAPTER|ANNEX|APPENDIX|SCHEDULE|ADDENDUM)\s+([0-9A-Z]+(?:[.\-][0-9A-Z]+)*)\s*[:.\-–—]?\s*(.*)$/i,
  /^(\d+(?:\.\d+){0,2})[.)]\s+([A-Z][^\n]{2,90})$/,
  /^([A-Z][A-Z0-9\s,&/\-–]{4,75})$/,
  /^(Data Sheet|Bid Data Sheet|Schedule of Events|Submission Instructions|Eligibility Criteria|Qualification Criteria|Minimum Qualifications?|Evaluation Criteria|Terms of Reference|Scope of Work|Background & Objectives|Financial Requirements|Insurance Requirements|Instructions to Proposers?|Cover Sheet|Solicitation Overview)\s*[:\-–]?$/i,
];

const HIGH_SIGNAL_KEYWORDS =
  /\b(deadline|closing\s*date|due\s*date|data\s*sheet|submission|portal|email|eligib|ineligib|disqualif|restrict|geograph|local|overseas|individual\s*consultant|joint\s*venture|consortium|mandatory|minimum|years?\s+(?:of\s+)?experience|turnover|revenue|liquidity|insurance|liability|indemnity|iso\s*27001|soc\s*2|wcag|ada|reference|w-?9|ein|tax|registration|license|licence|language|english|french|arabic|cost\s+proposal|pricing|addendum|erratum|corrigendum)\b/gi;

const BOILERPLATE_HEADING_PATTERN =
  /^(table of contents|list of acronyms|definitions|general conditions of contract|standard contract clauses|appendix\s+\d+:\s*standard\s+form|cookie policy|navigation|sitemap)$/i;

const CROSS_REF_PATTERN =
  /\b(?:(?:see|refer\s+to|specified\s+in|described\s+in|listed\s+in|per|under|as\s+detailed\s+in)\s+)?((?:Section|Part|Annex|Appendix|Schedule|Article|Attachment|Table)\s+[0-9A-Z]+(?:\.[0-9]+)?(?:\s*[:\-–]\s*[A-Za-z][A-Za-z\s]{2,35})?|Data\s*Sheet|Bid\s*Data\s*Sheet)\b/gi;

export function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function detectTablePresence(text: string): boolean {
  const lines = text.split(/\r?\n/);
  let tabularLines = 0;
  for (const line of lines) {
    if (
      /\|.*\|/.test(line) ||
      /\t/.test(line) ||
      /\S+\s{3,}\S+/.test(line) ||
      /^(?:Closing Date|Deadline|Submission|Issue Date|Project|Method|Buyer|Purchaser)\s*:/i.test(
        line.trim()
      )
    ) {
      tabularLines++;
    }
  }
  return tabularLines >= 2;
}

function matchHeading(line: string): { sectionNumber: string | null; title: string } | null {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 100) return null;
  // Reject lines ending in normal sentence punctuation (period/comma inside prose) unless numbered section
  if (/[;,]$/.test(trimmed)) return null;

  for (let i = 0; i < SECTION_HEADING_PATTERNS.length; i++) {
    const match = trimmed.match(SECTION_HEADING_PATTERNS[i]);
    if (!match) continue;
    if (i === 0) {
      const secNum = match[1]?.trim() ?? null;
      const tail = match[2]?.trim() ?? "";
      return {
        sectionNumber: secNum,
        title: tail ? `${trimmed.split(/[:.\-–—]/)[0].trim()}: ${tail}` : trimmed,
      };
    }
    if (i === 1) {
      // Avoid matching dates or currency numbers like "2026. Something"
      const num = match[1];
      if (/^\d{4}$/.test(num) && Number(num) > 1900) return null;
      return {
        sectionNumber: num,
        title: `${num}. ${match[2].trim()}`,
      };
    }
    if (i === 2) {
      // All-caps heading check: require >=2 alphabetic chars and avoid pure codes
      if (!/[A-Z]{3}/.test(trimmed) || /^\d/.test(trimmed)) return null;
      return { sectionNumber: null, title: trimmed };
    }
    return { sectionNumber: null, title: trimmed.replace(/[:\-–]$/, "") };
  }
  return null;
}

function computeSectionPriority(input: {
  title: string;
  text: string;
  documentRole: ProcurementDocumentRecord["documentRole"];
  isPdfOrMetadata: boolean;
  startPage: number;
  hasTable: boolean;
  isBoilerplate: boolean;
}): number {
  if (input.isBoilerplate) return 5;
  let score = 20;
  if (input.documentRole === "notice_metadata") score += 25;
  else if (input.isPdfOrMetadata) score += 15;
  else if (input.documentRole === "attachment") score -= 10;

  if (input.startPage <= 2) score += 12;
  if (input.hasTable) score += 10;

  const combined = `${input.title}\n${input.text}`;
  const keywordHits = combined.match(HIGH_SIGNAL_KEYWORDS)?.length ?? 0;
  score += Math.min(45, keywordHits * 4);

  if (/(data\s*sheet|deadline|closing|submission|eligib|qualif|addendum|financial|insurance)/i.test(input.title)) {
    score += 22;
  }
  return Math.max(10, score);
}

function splitPagesIntoLinesWithPageNumbers(
  doc: ProcurementDocumentRecord
): Array<{ pageNumber: number; line: string }> {
  const out: Array<{ pageNumber: number; line: string }> = [];
  if (doc.pages.length > 0) {
    for (const p of doc.pages) {
      for (const line of p.text.split(/\r?\n/)) {
        out.push({ pageNumber: p.pageNumber, line });
      }
    }
    return out;
  }

  let currentPage = 1;
  for (const line of (doc.extractedText ?? "").split(/\r?\n/)) {
    const marker = line.match(/^---\s*PAGE\s+(\d+)\s*---$/i);
    if (marker) {
      currentPage = Number(marker[1]);
      continue;
    }
    out.push({ pageNumber: currentPage, line });
  }
  return out;
}

export function parseDocumentSections(
  documents: readonly ProcurementDocumentRecord[]
): DocumentSection[] {
  const allSections: DocumentSection[] = [];

  for (const doc of documents) {
    if (
      !doc.extractedText ||
      (doc.extractionStatus !== "extracted" && doc.extractionStatus !== "ocr_completed")
    ) {
      continue;
    }
    const isPdfOrMetadata =
      doc.documentRole === "notice_metadata" ||
      doc.mimeType === "application/pdf" ||
      doc.sourceUrl.toLowerCase().endsWith(".pdf");

    const lines = splitPagesIntoLinesWithPageNumbers(doc);
    if (lines.length === 0) continue;

    interface RawBlock {
      sectionNumber: string | null;
      title: string;
      startPage: number;
      endPage: number;
      pageChunks: Map<number, string[]>;
    }

    const blocks: RawBlock[] = [];
    let current: RawBlock = {
      sectionNumber: null,
      title: doc.pages.length > 1 ? "Cover & Overview" : doc.title,
      startPage: lines[0].pageNumber,
      endPage: lines[0].pageNumber,
      pageChunks: new Map(),
    };

    const pushLine = (block: RawBlock, pageNumber: number, line: string) => {
      if (!block.pageChunks.has(pageNumber)) {
        block.pageChunks.set(pageNumber, []);
      }
      block.pageChunks.get(pageNumber)!.push(line);
      block.endPage = Math.max(block.endPage, pageNumber);
    };

    for (const item of lines) {
      const heading = matchHeading(item.line);
      const currentLineCount = Array.from(current.pageChunks.values()).reduce(
        (sum, arr) => sum + arr.length,
        0
      );
      if (heading && currentLineCount >= 2) {
        blocks.push(current);
        current = {
          sectionNumber: heading.sectionNumber,
          title: heading.title,
          startPage: item.pageNumber,
          endPage: item.pageNumber,
          pageChunks: new Map([[item.pageNumber, [item.line]]]),
        };
        continue;
      }
      if (heading && currentLineCount === 0) {
        current.sectionNumber = heading.sectionNumber;
        current.title = heading.title;
      }
      pushLine(current, item.pageNumber, item.line);
    }
    blocks.push(current);

    // Subdivide oversized single blocks along page boundaries (~6,000 tokens max per section)
    const normalizedBlocks: RawBlock[] = [];
    for (const block of blocks) {
      const fullBlockText = Array.from(block.pageChunks.entries())
        .map(([pg, pgLines]) => `--- PAGE ${pg} ---\n${pgLines.join("\n")}`)
        .join("\n");
      if (estimateTokenCount(fullBlockText) <= 6_000 || block.pageChunks.size <= 1) {
        normalizedBlocks.push(block);
        continue;
      }

      let subIdx = 1;
      let subBlock: RawBlock | null = null;
      let subTokens = 0;
      for (const [pg, pgLines] of block.pageChunks.entries()) {
        const pgTokens = estimateTokenCount(pgLines.join("\n"));
        if (subBlock && subTokens + pgTokens > 5_000) {
          normalizedBlocks.push(subBlock);
          subBlock = null;
          subTokens = 0;
          subIdx++;
        }
        if (!subBlock) {
          subBlock = {
            sectionNumber: block.sectionNumber,
            title: `${block.title} (Part ${subIdx})`,
            startPage: pg,
            endPage: pg,
            pageChunks: new Map(),
          };
        }
        subBlock.pageChunks.set(pg, pgLines);
        subBlock.endPage = Math.max(subBlock.endPage, pg);
        subTokens += pgTokens;
      }
      if (subBlock) normalizedBlocks.push(subBlock);
    }

    normalizedBlocks.forEach((b, idx) => {
      const pageSections = Array.from(b.pageChunks.entries())
        .map(([pg, pgLines]) => `--- PAGE ${pg} ---\n${pgLines.join("\n")}`)
        .join("\n")
        .trim();
      if (!pageSections) return;

      const isBoilerplate =
        BOILERPLATE_HEADING_PATTERN.test(b.title.trim()) ||
        (estimateTokenCount(pageSections) < 40 &&
          !HIGH_SIGNAL_KEYWORDS.test(pageSections));
      const hasTable = detectTablePresence(pageSections);
      const crossReferences = Array.from(
        new Set(
          Array.from(pageSections.matchAll(CROSS_REF_PATTERN)).map((m) =>
            m[1].replace(/\s+/g, " ").trim()
          )
        )
      );

      allSections.push({
        id: `${doc.id}::sec_${idx + 1}`,
        documentId: doc.id,
        documentTitle: doc.title,
        documentRole: doc.documentRole,
        isPdfOrMetadata,
        index: idx,
        sectionNumber: b.sectionNumber,
        title: b.title,
        startPage: b.startPage,
        endPage: b.endPage,
        text: pageSections,
        estimatedTokens: estimateTokenCount(pageSections),
        priorityScore: computeSectionPriority({
          title: b.title,
          text: pageSections,
          documentRole: doc.documentRole,
          isPdfOrMetadata,
          startPage: b.startPage,
          hasTable,
          isBoilerplate,
        }),
        isBoilerplate,
        hasTable,
        crossReferences,
        resolvedTargets: [],
      });
    });
  }

  return resolveCrossSectionReferences(allSections);
}

export function resolveCrossSectionReferences(
  sections: DocumentSection[]
): DocumentSection[] {
  const byDoc = new Map<string, DocumentSection[]>();
  for (const sec of sections) {
    const arr = byDoc.get(sec.documentId) ?? [];
    arr.push(sec);
    byDoc.set(sec.documentId, arr);
  }

  for (const sec of sections) {
    if (sec.crossReferences.length === 0) continue;
    const sameDoc = byDoc.get(sec.documentId) ?? [];
    const seenTargets = new Set<string>();

    for (const refPhrase of sec.crossReferences) {
      const refNumMatch = refPhrase.match(/\b([0-9A-Z]+(?:\.[0-9]+)?)\b/);
      const isDataSheet = /data\s*sheet/i.test(refPhrase);

      const target =
        sameDoc.find((cand) => {
          if (cand.id === sec.id) return false;
          if (isDataSheet && /data\s*sheet/i.test(cand.title)) return true;
          if (refNumMatch && cand.sectionNumber) {
            return (
              cand.sectionNumber.toLowerCase() === refNumMatch[1].toLowerCase()
            );
          }
          return normalizeWhitespace(cand.title)
            .toLowerCase()
            .includes(normalizeWhitespace(refPhrase).toLowerCase());
        }) ??
        sections.find(
          (cand) =>
            cand.id !== sec.id &&
            isDataSheet &&
            /data\s*sheet/i.test(cand.title)
        );

      if (target && !seenTargets.has(target.id)) {
        seenTargets.add(target.id);
        target.priorityScore += 25;
        target.isBoilerplate = false;
        const resolution: CrossSectionResolution = {
          referencePhrase: refPhrase,
          fromSectionId: sec.id,
          fromSectionTitle: sec.title,
          targetSectionId: target.id,
          targetSectionTitle: target.title,
          targetPageRange:
            target.startPage === target.endPage
              ? `p.${target.startPage}`
              : `pp.${target.startPage}-${target.endPage}`,
          targetPreview: normalizeWhitespace(
            target.text.replace(/--- PAGE \d+ ---/g, " ")
          ).slice(0, 220),
        };
        sec.resolvedTargets.push(resolution);
      }
    }
  }

  return sections;
}

export function buildExtractionPlan(
  documents: readonly ProcurementDocumentRecord[],
  options: { maxPasses?: number; chunkTokenTarget?: number } = {}
): ExtractionPlan {
  const sections = parseDocumentSections(documents);
  const maxPasses = Math.max(1, Math.min(options.maxPasses ?? MAX_CHUNKS_PER_JOB, 6));
  const chunkTokenTarget = options.chunkTokenTarget ?? CHUNK_TOKEN_TARGET;

  const docFailureReasons: string[] = [];
  for (const doc of documents) {
    if (doc.extractionStatus === "scanned_ocr_needed") {
      docFailureReasons.push(`Scanned document requires OCR (${doc.title}).`);
    } else if (doc.extractionStatus === "blocked") {
      docFailureReasons.push(`Access/security blocked attachment (${doc.title}).`);
    } else if (doc.extractionStatus === "failed") {
      docFailureReasons.push(`Failed document extraction (${doc.title}).`);
    }
  }

  const relevantSections = sections.filter((s) => !s.isBoilerplate);
  const skippedBoilerplateCount = sections.length - relevantSections.length;
  const totalRelevantTokens = relevantSections.reduce(
    (sum, s) => sum + s.estimatedTokens,
    0
  );
  const hasUnresolvedOrLateDataSheet = relevantSections.some(
    (s) => s.resolvedTargets.length > 0 && totalRelevantTokens > 6_000
  );

  // Use single-pass extraction when the entire relevant corpus comfortably fits one pass
  if (
    totalRelevantTokens <= SINGLE_PASS_TOKEN_THRESHOLD &&
    !hasUnresolvedOrLateDataSheet
  ) {
    const chunk: ExtractionChunk = {
      chunkIndex: 1,
      sectionScope: "full_document_single_pass",
      sections: relevantSections,
      estimatedTokens: totalRelevantTokens,
    };
    const crossRefs = relevantSections.flatMap((s) => s.resolvedTargets);
    return {
      mode: "single_pass",
      sections,
      chunks: relevantSections.length > 0 ? [chunk] : [],
      coverage: {
        mode: "single_pass",
        totalSections: sections.length,
        processedSections: relevantSections.length,
        skippedBoilerplateSections: skippedBoilerplateCount,
        omittedRelevantSections: [],
        totalChunksPlanned: relevantSections.length > 0 ? 1 : 0,
        chunksExecuted: relevantSections.length > 0 ? 1 : 0,
        crossReferencesResolved: crossRefs,
        coverageComplete:
          docFailureReasons.length === 0 && relevantSections.length > 0,
        incompleteReasons:
          relevantSections.length === 0
            ? [...docFailureReasons, "No extractable procurement sections found."]
            : docFailureReasons,
      },
    };
  }

  // Selective multi-pass: sort relevant sections by priorityScore desc (breaking ties by doc role & order)
  const prioritized = [...relevantSections].sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    if (a.documentId !== b.documentId) return a.isPdfOrMetadata ? -1 : 1;
    return a.index - b.index;
  });

  const chunks: ExtractionChunk[] = [];
  const includedIds = new Set<string>();
  let cursor = 0;

  while (cursor < prioritized.length && chunks.length < maxPasses) {
    const chunkSections: DocumentSection[] = [];
    let chunkTokens = 0;

    while (cursor < prioritized.length) {
      const sec = prioritized[cursor];
      if (chunkSections.length > 0 && chunkTokens + sec.estimatedTokens > chunkTokenTarget) {
        break;
      }
      chunkSections.push(sec);
      includedIds.add(sec.id);
      chunkTokens += sec.estimatedTokens;
      cursor++;
    }

    // Reorder sections inside chunk by natural document order for coherent LLM reading
    chunkSections.sort((a, b) =>
      a.documentId === b.documentId ? a.index - b.index : a.isPdfOrMetadata ? -1 : 1
    );

    const scopeLabel = chunkSections
      .slice(0, 3)
      .map((s) => `${s.title.slice(0, 32)} (p.${s.startPage})`)
      .join(" | ");

    chunks.push({
      chunkIndex: chunks.length + 1,
      sectionScope: scopeLabel || `pass_${chunks.length + 1}`,
      sections: chunkSections,
      estimatedTokens: chunkTokens,
    });
  }

  const omitted = prioritized
    .filter((s) => !includedIds.has(s.id))
    .map((s) => ({
      documentId: s.documentId,
      title: s.title,
      pageRange:
        s.startPage === s.endPage ? `p.${s.startPage}` : `pp.${s.startPage}-${s.endPage}`,
      estimatedTokens: s.estimatedTokens,
    }));

  const incompleteReasons = [...docFailureReasons];
  if (omitted.length > 0) {
    incompleteReasons.push(
      `${omitted.length} non-boilerplate section(s) omitted due to multi-pass token budget (${omitted
        .slice(0, 3)
        .map((o) => `${o.title} ${o.pageRange}`)
        .join(", ")}).`
    );
  }

  return {
    mode: "selective_multi_pass",
    sections,
    chunks,
    coverage: {
      mode: "selective_multi_pass",
      totalSections: sections.length,
      processedSections: includedIds.size,
      skippedBoilerplateSections: skippedBoilerplateCount,
      omittedRelevantSections: omitted,
      totalChunksPlanned: chunks.length,
      chunksExecuted: chunks.length,
      crossReferencesResolved: relevantSections
        .filter((s) => includedIds.has(s.id))
        .flatMap((s) => s.resolvedTargets),
      coverageComplete: docFailureReasons.length === 0 && omitted.length === 0,
      incompleteReasons,
    },
  };
}

function candidateSpecificityScore(c: RawExtractedRequirementCandidate): number {
  let score = 0;
  if (c.supportingQuotation && c.supportingQuotation.trim().length >= 12) score += 4;
  if (c.pageNumber !== null) score += 2;
  if (c.structuredCondition && c.structuredCondition.operator !== "unspecified") score += 2;
  if (c.mandatoryClassification === "mandatory") score += 2;
  if (/\b\d{4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(c.originalRequirementText)) {
    score += 3;
  }
  return score;
}

function semanticDedupeKey(c: RawExtractedRequirementCandidate): string {
  const quoteNorm = c.supportingQuotation
    ? normalizeWhitespace(c.supportingQuotation).toLowerCase().slice(0, 120)
    : "";
  if (quoteNorm.length >= 24) {
    return `${c.category}|q:${quoteNorm}`;
  }
  const textTokens = c.originalRequirementText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .slice(0, 8)
    .sort()
    .join("_");
  return `${c.category}|t:${textTokens}`;
}

export function mergeAndDeduplicateCandidates(
  passes: ReadonlyArray<readonly RawExtractedRequirementCandidate[]>
): RawExtractedRequirementCandidate[] {
  const byKey = new Map<string, RawExtractedRequirementCandidate>();

  for (const passCandidates of passes) {
    for (const cand of passCandidates) {
      const key = semanticDedupeKey(cand);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, cand);
        continue;
      }

      // Preserve the stronger classification and higher-specificity quotation/condition
      const chosen =
        candidateSpecificityScore(cand) > candidateSpecificityScore(existing)
          ? { ...cand }
          : { ...existing };

      if (
        existing.mandatoryClassification === "mandatory" ||
        cand.mandatoryClassification === "mandatory"
      ) {
        chosen.mandatoryClassification = "mandatory";
      }
      if (!chosen.supportingQuotation && (existing.supportingQuotation || cand.supportingQuotation)) {
        chosen.supportingQuotation = existing.supportingQuotation ?? cand.supportingQuotation;
      }
      if (chosen.pageNumber === null && (existing.pageNumber ?? cand.pageNumber) !== null) {
        chosen.pageNumber = existing.pageNumber ?? cand.pageNumber;
      }
      byKey.set(key, chosen);
    }
  }

  return Array.from(byKey.values());
}
