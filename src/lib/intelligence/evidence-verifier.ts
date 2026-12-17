import {
  findPageForExcerpt,
  normalizeWhitespace,
  verifyExcerptAgainstSource,
} from "../verify-excerpt";
import type { ProcurementDocumentRecord } from "./document-intelligence";
import type {
  EvidenceVerificationStatus,
  RawExtractedRequirementCandidate,
  StructuredRequirementV1,
} from "./requirement-schema";

export interface AdvancedEvidenceCheck {
  documentId: string | null;
  citedPageNumber: number | null;
  verifiedPageNumber: number | null;
  pageReferenceAccurate: boolean;
  status: EvidenceVerificationStatus;
  incompleteQuotation: boolean;
  semanticAligned: boolean;
  semanticIssues: string[];
  supersededByAmendment: boolean;
}

export interface ContradictionFinding {
  category: string;
  description: string;
  requirementIds: string[];
}

export interface EvidenceAuditSummary {
  totalChecked: number;
  verifiedVerbatimCount: number;
  verifiedDehyphenatedCount: number;
  unsupportedCount: number;
  noCitationCount: number;
  incompleteQuotationCount: number;
  pageMismatchCount: number;
  semanticMismatchCount: number;
  supersededClauseCount: number;
  contradictions: ContradictionFinding[];
  hasCriticalEvidenceIssues: boolean;
}

const WORD_TO_NUM: Record<string, string> = {
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  twenty: "20",
};

function detectIncompleteQuotation(quote: string): boolean {
  const trimmed = quote.trim();
  if (trimmed.length < 8) return true;
  if (/\[\.{2,}\]|\.{3}$|^\.{3}|…$/.test(trimmed)) return true;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount < 2) return true;
  return false;
}

function extractCanonicalNumbers(text: string): string[] {
  const nums = new Set<string>();
  const normalized = text.toLowerCase().replace(/,/g, "");
  for (const m of normalized.matchAll(/\b(\d+(?:\.\d+)?)\b/g)) {
    // Skip year-like 202x numbers vs requirement thresholds? Keep all numbers cleanly
    nums.add(m[1]);
  }
  for (const [word, digit] of Object.entries(WORD_TO_NUM)) {
    if (new RegExp(`\\b${word}\\b`, "i").test(normalized)) {
      nums.add(digit);
    }
  }
  return Array.from(nums);
}

/**
 * Verifies meaning & fidelity between extracted requirement claim and cited quote
 * independently of string matching.
 */
export function verifyRequirementSemanticAlignment(input: {
  candidate: Pick<
    RawExtractedRequirementCandidate,
    "category" | "mandatoryClassification" | "originalRequirementText" | "supportingQuotation"
  >;
}): { aligned: boolean; issues: string[] } {
  const { originalRequirementText, supportingQuotation, mandatoryClassification, category } =
    input.candidate;
  const quote = supportingQuotation?.trim() ?? "";
  if (!quote) return { aligned: false, issues: ["missing_quotation"] };

  const issues: string[] = [];
  const claimLower = originalRequirementText.toLowerCase();
  const quoteLower = quote.toLowerCase();

  // 1. Modality / optionality check (mandatory claim backed only by optional/desirable wording)
  if (
    mandatoryClassification === "mandatory" &&
    /\b(is\s+an\s+advantage|desirable|optional|preferred\s+but\s+not\s+required|not\s+mandatory)\b/i.test(
      quoteLower
    ) &&
    !/(?<!not\s+)\b(?:mandatory|must|shall|required)\b/i.test(quoteLower)
  ) {
    issues.push("modality_overstated_as_mandatory");
  }

  // 2. Polarity / negation flip check
  const quoteHasStrongNegation =
    /\b(not\s+eligible|not\s+permitted|will\s+not\s+be\s+accepted|no\s+longer|not\s+a\s+substitute|prohibited|excluded|ineligible|not\s+required)\b/i.test(
      quoteLower
    );
  const claimHasNegation =
    /\b(not\s+eligible|not\s+permitted|no\s+electronic|not\s+a\s+substitute|prohibited|excluded|ineligible|not\s+required|waived|no\s+prior)\b/i.test(
      claimLower
    );
  if (quoteHasStrongNegation && !claimHasNegation) {
    issues.push("negation_polarity_mismatch");
  }

  // 3. Quantitative figure alignment (ensure claim numbers/years/thresholds appear in quote)
  if (
    category === "financial" ||
    category === "insurance" ||
    category === "experience" ||
    category === "reference" ||
    category === "timeline"
  ) {
    const claimNums = extractCanonicalNumbers(claimLower).filter((n) => Number(n) >= 2);
    const quoteNums = new Set(extractCanonicalNumbers(quoteLower));
    // Also allow "million" / "2m" equivalent matching
    for (const num of claimNums) {
      if (!quoteNums.has(num)) {
        const isYearPart = /^20\d{2}$/.test(num) && quoteLower.includes(num);
        if (!isYearPart) {
          issues.push(`numeric_mismatch(${num})`);
        }
      }
    }
  }

  // 4. Lexical topic anchor overlap (prevent unrelated valid quote attached to fabricated claim)
  const claimKeywords = claimLower
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 5 && !/^(shall|should|must|required|minimum|proposer|bidder|offers|proposal|document)$/.test(w));
  if (claimKeywords.length >= 3) {
    const hits = claimKeywords.filter((kw) => quoteLower.includes(kw.slice(0, 5))).length;
    if (hits === 0) {
      issues.push("low_semantic_overlap");
    }
  }

  return {
    aligned: issues.length === 0,
    issues,
  };
}

export function verifyAdvancedRequirementEvidence(
  candidate: RawExtractedRequirementCandidate,
  documents: readonly ProcurementDocumentRecord[]
): AdvancedEvidenceCheck {
  const quote = candidate.supportingQuotation?.trim() ?? "";
  if (!quote) {
    return {
      documentId: candidate.documentId,
      citedPageNumber: candidate.pageNumber,
      verifiedPageNumber: null,
      pageReferenceAccurate: false,
      status: "no_citation",
      incompleteQuotation: true,
      semanticAligned: false,
      semanticIssues: ["missing_quotation"],
      supersededByAmendment: false,
    };
  }

  const orderedDocs = candidate.documentId
    ? [
        ...documents.filter((d) => d.id === candidate.documentId),
        ...documents.filter((d) => d.id !== candidate.documentId),
      ]
    : [...documents];

  const normQuote = normalizeWhitespace(quote);
  const incompleteQuotation = detectIncompleteQuotation(quote);
  const semantic = verifyRequirementSemanticAlignment({ candidate });

  for (const doc of orderedDocs) {
    if (!doc.extractedText) continue;

    let status: EvidenceVerificationStatus | null = null;
    let detectedPage: number | null = null;
    if (normalizeWhitespace(doc.extractedText).includes(normQuote)) {
      status = "verified_verbatim";
    } else if (verifyExcerptAgainstSource(doc.extractedText, quote)) {
      status = "verified_dehyphenated";
    } else if (doc.pages.length >= 2) {
      // Allow contiguous cross-page sentence wraps across adjacent pages (p_i + p_{i+1}), never skipping pages
      for (let pi = 0; pi < doc.pages.length - 1; pi++) {
        const joinedAdjacent = `${doc.pages[pi].text}\n${doc.pages[pi + 1].text}`;
        if (normalizeWhitespace(joinedAdjacent).includes(normQuote)) {
          status = "verified_verbatim";
          detectedPage = doc.pages[pi].pageNumber;
          break;
        }
        if (verifyExcerptAgainstSource(joinedAdjacent, quote)) {
          status = "verified_dehyphenated";
          detectedPage = doc.pages[pi].pageNumber;
          break;
        }
      }
    }

    if (status) {
      detectedPage =
        detectedPage ??
        findPageForExcerpt(doc.extractedText, quote) ??
        doc.pages.find(
          (p) =>
            normalizeWhitespace(p.text).includes(normQuote) ||
            verifyExcerptAgainstSource(p.text, quote)
        )?.pageNumber ??
        null;

      const resolvedPage = detectedPage ?? candidate.pageNumber ?? 1;
      const pageReferenceAccurate =
        candidate.pageNumber === null ||
        detectedPage === null ||
        candidate.pageNumber === detectedPage;

      return {
        documentId: doc.id,
        citedPageNumber: candidate.pageNumber,
        verifiedPageNumber: resolvedPage,
        pageReferenceAccurate,
        status,
        incompleteQuotation,
        semanticAligned: semantic.aligned,
        semanticIssues: semantic.issues,
        supersededByAmendment: false,
      };
    }
  }

  return {
    documentId: candidate.documentId,
    citedPageNumber: candidate.pageNumber,
    verifiedPageNumber: null,
    pageReferenceAccurate: false,
    status: "unsupported_quote",
    incompleteQuotation,
    semanticAligned: semantic.aligned,
    semanticIssues: semantic.issues,
    supersededByAmendment: false,
  };
}

export function detectContradictionsAndSupersededClauses(input: {
  requirements: readonly StructuredRequirementV1[];
  documents: readonly ProcurementDocumentRecord[];
}): {
  supersededRequirementIds: Set<string>;
  contradictions: ContradictionFinding[];
} {
  const docRoleMap = new Map(input.documents.map((d) => [d.id, d.documentRole]));
  const addendumDocsExist = input.documents.some((d) => d.documentRole === "addendum");
  const supersededRequirementIds = new Set<string>();
  const contradictions: ContradictionFinding[] = [];

  // 1. Mark base timeline/submission clauses superseded when an official addendum exists with an explicit override
  if (addendumDocsExist) {
    const addendumTimelineReqs = input.requirements.filter(
      (r) =>
        r.documentId &&
        docRoleMap.get(r.documentId) === "addendum" &&
        (r.category === "timeline" || r.category === "submission") &&
        /\b(extend|amended|revised|supersed|new\s+(?:closing|deadline|submission))\b/i.test(
          `${r.originalRequirementText} ${r.supportingQuotation ?? ""}`
        )
    );
    if (addendumTimelineReqs.length > 0) {
      for (const req of input.requirements) {
        if (
          req.category === "timeline" &&
          req.documentId &&
          docRoleMap.get(req.documentId) !== "addendum" &&
          !addendumTimelineReqs.some((a) => a.id === req.id)
        ) {
          supersededRequirementIds.add(req.id);
        }
      }
    }
  }

  // 2. Detect contradictory experience years (e.g. 3 years vs 5 years on different pages without addendum)
  const expReqsWithYears = input.requirements
    .filter((r) => !supersededRequirementIds.has(r.id) && r.category === "experience")
    .map((r) => {
      const m = `${r.originalRequirementText} ${r.supportingQuotation ?? ""}`.match(
        /\b(\d+)\+?\s+years?\b/i
      );
      return m ? { req: r, years: Number(m[1]) } : null;
    })
    .filter((x): x is { req: StructuredRequirementV1; years: number } => Boolean(x));

  const distinctYears = new Set(expReqsWithYears.map((x) => x.years));
  if (distinctYears.size > 1 && expReqsWithYears.length >= 2) {
    const sameTopicPair =
      expReqsWithYears.some((x) => /website|drupal|general|agency|firm/i.test(x.req.originalRequirementText));
    if (sameTopicPair && Math.max(...distinctYears) - Math.min(...distinctYears) >= 2) {
      // Distinguish firm-level vs personnel-level before flagging contradiction
      const hasPersonnel = expReqsWithYears.some((x) =>
        /\b(lead|manager|specialist|individual|architect|developer)\b/i.test(x.req.originalRequirementText)
      );
      const allFirm = expReqsWithYears.every(
        (x) => !/\b(lead|manager|specialist|individual|architect|developer)\b/i.test(x.req.originalRequirementText)
      );
      if (allFirm || !hasPersonnel) {
        contradictions.push({
          category: "experience",
          description: `Conflicting firm experience tenure thresholds cited (${Array.from(distinctYears).join(" vs ")} years).`,
          requirementIds: expReqsWithYears.map((x) => x.req.id),
        });
      }
    }
  }

  // 3. Detect contradictory geography/eligibility rules (local-only vs open international)
  const activeEligGeo = input.requirements.filter(
    (r) =>
      !supersededRequirementIds.has(r.id) &&
      (r.category === "eligibility" || r.category === "geography")
  );
  const localOnlyReq = activeEligGeo.find((r) =>
    /\b(local\s+firms?\s+only|domestic\s+only|minnesota\s+firms?\s+only|must\s+be\s+registered\s+in\s+the\s+uk)\b/i.test(
      `${r.originalRequirementText} ${r.supportingQuotation ?? ""}`
    )
  );
  const openIntlReq = activeEligGeo.find((r) =>
    /\b(open\s+international|all\s+eligible\s+countries|worldwide|irrespective\s+of\s+country)\b/i.test(
      `${r.originalRequirementText} ${r.supportingQuotation ?? ""}`
    )
  );
  if (localOnlyReq && openIntlReq) {
    contradictions.push({
      category: "eligibility",
      description:
        "Contradictory geographic eligibility clauses detected (local restriction vs open international participation).",
      requirementIds: [localOnlyReq.id, openIntlReq.id],
    });
  }

  // 4. Detect contradictory submission mode rules (portal-only / no electronic bids vs mandatory email submission)
  const activeSub = input.requirements.filter(
    (r) => !supersededRequirementIds.has(r.id) && r.category === "submission"
  );
  const noEmailPhysicalOrPortalOnly = activeSub.find((r) =>
    /\b(electronic\s+(?:procurement|submission|bids?)\s+will\s+not\s+be\s+permitted|portal\s+only|no\s+email\s+submissions?)\b/i.test(
      `${r.originalRequirementText} ${r.supportingQuotation ?? ""}`
    )
  );
  const directEmailSub = activeSub.find(
    (r) =>
      /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(r.supportingQuotation ?? "") &&
      /\b(submit|email\s+proposals?|send\s+proposals?|proposals?\s+must\s+be\s+emailed)\b/i.test(
        `${r.originalRequirementText} ${r.supportingQuotation ?? ""}`
      )
  );
  if (noEmailPhysicalOrPortalOnly && directEmailSub) {
    contradictions.push({
      category: "submission",
      description:
        "Contradictory submission channel instructions (no-electronic/portal-only vs direct proposal email).",
      requirementIds: [noEmailPhysicalOrPortalOnly.id, directEmailSub.id],
    });
  }

  return { supersededRequirementIds, contradictions };
}

export function buildEvidenceAuditSummary(input: {
  checks: readonly AdvancedEvidenceCheck[];
  supersededRequirementIds: ReadonlySet<string>;
  contradictions: readonly ContradictionFinding[];
}): EvidenceAuditSummary {
  const verifiedVerbatimCount = input.checks.filter(
    (c) => c.status === "verified_verbatim"
  ).length;
  const verifiedDehyphenatedCount = input.checks.filter(
    (c) => c.status === "verified_dehyphenated"
  ).length;
  const unsupportedCount = input.checks.filter(
    (c) => c.status === "unsupported_quote"
  ).length;
  const noCitationCount = input.checks.filter(
    (c) => c.status === "no_citation"
  ).length;
  const incompleteQuotationCount = input.checks.filter(
    (c) => c.incompleteQuotation
  ).length;
  const pageMismatchCount = input.checks.filter(
    (c) => !c.pageReferenceAccurate && c.verifiedPageNumber !== null
  ).length;
  const semanticMismatchCount = input.checks.filter(
    (c) => !c.semanticAligned && c.status !== "no_citation"
  ).length;

  const hasCriticalEvidenceIssues =
    unsupportedCount > 0 ||
    noCitationCount > 0 ||
    semanticMismatchCount > 0 ||
    input.contradictions.length > 0;

  return {
    totalChecked: input.checks.length,
    verifiedVerbatimCount,
    verifiedDehyphenatedCount,
    unsupportedCount,
    noCitationCount,
    incompleteQuotationCount,
    pageMismatchCount,
    semanticMismatchCount,
    supersededClauseCount: input.supersededRequirementIds.size,
    contradictions: [...input.contradictions],
    hasCriticalEvidenceIssues,
  };
}
