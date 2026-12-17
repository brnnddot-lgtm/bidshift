import type { CompanyProfileContext } from "../company-context";
import type { CompanyWorkspaceBundle } from "../company-dna-types";
import type { DiscoveredOpportunityRecord } from "../radar/types";
import {
  classifyTimelineRole,
  parseExtendedDateIsoFromText,
  type DeadlineIntelligenceReport,
} from "./deadline-intelligence";
import type {
  AdvancedEvidenceCheck,
  EvidenceAuditSummary,
} from "./evidence-verifier";
import {
  STRUCTURED_REQUIREMENT_SCHEMA_VERSION,
  type CompanyMatchingStatus,
  type DecisionDimension,
  type DimensionAssessment,
  type RawExtractedRequirementCandidate,
  type StructuredRequirementV1,
  type StructuredRequirementsBundleV1,
} from "./requirement-schema";
import type { ExtractionCoverageReport } from "./section-processor";
import { evaluateStandardOrCertificationRequirement } from "./standards-registry";

export interface DecisionEvaluationInput {
  opportunity: DiscoveredOpportunityRecord;
  jobId: string;
  requirements: readonly StructuredRequirementV1[];
  evidenceAudit?: EvidenceAuditSummary;
  coverage?: ExtractionCoverageReport;
  deadlineReport?: DeadlineIntelligenceReport;
  hasIncompleteDocuments: boolean;
  hasScannedDocs?: boolean;
  hasBlockedDocs?: boolean;
  hasFailedDocs?: boolean;
  profile: CompanyProfileContext;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  douze: 12,
  quinze: 15,
  vingt: 20,
};

export function extractRequiredYearsFromText(text: string): number | null {
  const parenOrDigit = text.match(
    /\b(?:[a-z]+\s*\(\s*(\d+)\s*\)|(\d+)\+?)\s+(?:years?|ans?|ann[ée]es?)\b/i
  );
  if (parenOrDigit) {
    return Number(parenOrDigit[1] ?? parenOrDigit[2]);
  }
  const wordMatch = text.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|un|une|deux|trois|quatre|cinq|sept|huit|neuf|dix|douze|quinze|vingt)\s+(?:years?|ans?|ann[ée]es?)\b/i
  );
  if (wordMatch) {
    return WORD_NUMBERS[wordMatch[1].toLowerCase()] ?? null;
  }
  return null;
}

const FRENCH_ENGLISH_CONCEPT_PAIRS: Array<[RegExp, string]> = [
  [/\b(?:[ée]tudes?\s+diagnostiques?|diagnostiques?)\b/gi, "diagnostic studies"],
  [/\b(?:[ée]valuations?\s+institutionnelles?)\b/gi, "institutional assessments"],
  [/\b(?:renforcement\s+des\s+capacit[ée]s)\b/gi, "capacity building"],
  [/\b(?:consultations?\s+multipartites)\b/gi, "stakeholder consultations"],
  [/\b(?:ateliers?(?:\s+de\s+(?:haut\s+niveau|validation))?)\b/gi, "workshops stakeholder"],
  [/\b(?:plans?\s+d['’]action\s+de\s+r[ée]installation|r[ée]installation|\bpar\b)\b/gi, "resettlement action plan par"],
  [/\b(?:d[ée]placements?\s+involontaires?)\b/gi, "involuntary resettlement social"],
  [/\b(?:d[ée]veloppement\s+social)\b/gi, "social safeguards governance"],
  [/\b(?:syst[èe]mes?\s+d['’]information\s+g[ée]ographique|\bsig\b)\b/gi, "gis geographic information"],
  [/\b(?:site\s+web|portail\s+web)\b/gi, "website web portal"],
  [/\b(?:g[ée]nie\s+civil|infrastructures?)\b/gi, "civil infrastructure engineering"],
  [/\b(?:environnemental[es]?|socio-?environnemental[es]?)\b/gi, "environmental social"],
  [/\b(?:[ée]tudes?\s+environnementales?\s+et\s+sociales?)\b/gi, "environmental social esf studies"],
  [/\b(?:afrique\s+de\s+l['’]ouest)\b/gi, "west africa"],
  [/\b(?:multisites?|plusieurs\s+r[ée]gions)\b/gi, "multisite multi-region nationwide"],
  [/\b(?:soci[ée]t[ée]\s+de\s+conseil)\b/gi, "consulting firm"],
  [/\b(?:dispositif\s+de\s+s[ée]curit[ée]|s[ée]curit[ée]\s+du\s+personnel)\b/gi, "security safety protocol fragility safeguarding"],
  [/\b(?:[ée]quipe\s+transversale|bilingue)\b/gi, "bilingual multidisciplinary team"],
  [/\bkobocol?lect\b/gi, "kobotoolbox survey mobile data collection"],
];

function expandBilingualDomainTokens(text: string): string {
  let enriched = text;
  for (const [pattern, gloss] of FRENCH_ENGLISH_CONCEPT_PAIRS) {
    if (pattern.test(text)) {
      enriched += ` ${gloss}`;
    }
  }
  return enriched;
}

export function extractRequiredReferenceCountFromText(text: string): number {
  const digit = text.match(
    /\b(\d+)\s+(?:prior\s+|client\s+|similar\s+|completed\s+|comparable\s+)?(?:references?|projects?|migrations?|examples?|contracts?)\b/i
  );
  if (digit) return Math.max(1, Number(digit[1]));
  if (/\b(?:two|minimum\s+of\s+2)\b/i.test(text)) return 2;
  if (/\b(?:three|minimum\s+of\s+3|at\s+least\s+3)\b/i.test(text)) return 3;
  return 1;
}

function extractMoneyThresholdUsd(text: string): number | null {
  const m = text.match(
    /(?:\b(?:usd|us\$)\s*|\$)([\d,]+(?:\.\d+)?)\s*(million|m|k)?\b|\b([\d,]+(?:\.\d+)?)\s*(million|m)\s*(?:usd|dollars)\b/i
  );
  if (!m) return null;
  const raw = m[1] ?? m[3];
  const unit = (m[2] ?? m[4] ?? "").toLowerCase();
  let val = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(val) || val <= 0) return null;
  if (unit === "million" || unit === "m") val *= 1_000_000;
  else if (unit === "k") val *= 1_000;
  return val;
}

const EXPERIENCE_GENERIC_STOPWORDS = new Set([
  "experience",
  "experienced",
  "minimum",
  "proven",
  "similar",
  "relevant",
  "comparable",
  "completed",
  "projects",
  "project",
  "services",
  "service",
  "years",
  "business",
  "existence",
  "domaine",
  "domain",
  "general",
  "provide",
  "provided",
  "including",
  "required",
  "requirements",
  "client",
  "clients",
  "within",
  "prior",
  "demonstrated",
  "documented",
  "track",
  "record",
  "work",
  "works",
  "must",
  "should",
  "at",
  "least",
  "offeror",
  "proposer",
  "vendor",
  "bidders",
  "bidder",
  "organizations",
  "organization",
  "preferably",
  "demonstrate",
  "municipal",
  "government",
  "successfully",
  "experiences",
  "assignments",
  "assignment",
  "development",
  "partners",
  "partner",
  "other",
  "nature",
  "complexity",
  "environment",
  "missions",
  "similaires",
  "pertinente",
  "pertinent",
  "autres",
  "derni",
  "annees",
]);

function splitOrAlternatives(text: string): string[] {
  // Split explicit "X or Y" / "X, or Y" options while avoiding splitting inside normal prose lists without OR
  if (!/\bor\b/i.test(text) && !/\bequivalent\b/i.test(text)) {
    return [text];
  }
  const parts = text
    .split(/\s*(?:,\s*)?\bor\b\s+/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  return parts.length > 1 ? parts : [text];
}

function detectJointVentureSignal(text: string): {
  jvPermitted: boolean;
  jvProhibited: boolean;
} {
  const jvProhibited =
    /\b(joint\s+ventures?\s+(?:are|is)\s+not\s+(?:permitted|allowed|eligible)|no\s+joint\s+ventures?|subcontracting\s+(?:is\s+)?not\s+(?:permitted|allowed)|groupements?\s+(?:ne\s+sont\s+pas|interdits?))\b/i.test(
      text
    );
  const jvPermitted =
    !jvProhibited &&
    /\b(joint\s+venture|consortium|consortia|teaming\s+partner|implementation\s+partner|subcontract(?:or|ing)\s+(?:allowed|permitted|welcome)|associate\s+with\s+other\s+firms|peuvent\s+s['’]associer|s['’]associer\s+(?:pour|avec)|groupement(?:\s+d['’]entreprises|\s+de\s+bureaux|\s+conjoint|\s+solidaire)?|co-?traitance)\b/i.test(
      text
    );
  return { jvPermitted, jvProhibited };
}

function checkConditionalExemption(
  combined: string,
  profile: CompanyProfileContext
): { status: CompanyMatchingStatus; action: string; missing: string | null } | null {
  // Stage-deferred / shortlisting-waived requirement (e.g., "prior to contract award", "Key Experts will not be evaluated at shortlisting stage")
  if (
    /\b(prior\s+to\s+contract\s+(?:award|signing)|upon\s+(?:contract\s+)?award|not\s+required\s+(?:at\s+)?(?:proposal|submission|bidding|shortlisting)\s+stage|only\s+required\s+from\s+(?:the\s+)?successful\s+(?:bidder|vendor|proposer)|key\s+experts?\s+will\s+not\s+be\s+evaluated(?:\s+at\s+(?:the\s+)?shortlisting\s+stage)?|detailed\s+cvs?\s+should\s+not\s+be\s+submitted|experts?\s+cl[ée]s?\s+ne\s+seront\s+pas\s+[ée]valu[ée]s?)\b/i.test(
      combined
    )
  ) {
    return {
      status: "waived",
      missing: null,
      action:
        "Deferred until contract award / selection — not a proposal-stage blocker.",
    };
  }

  // SME exemption clause
  if (
    /\b(exempt\s+for\s+(?:smes?|small\s+business(?:es)?)|waived\s+for\s+(?:smes?|micro|small\s+firms?)|not\s+applicable\s+to\s+smes?)\b/i.test(
      combined
    )
  ) {
    if (profile.isSme === true) {
      return {
        status: "waived",
        missing: null,
        action: "SME conditional exemption applies based on recorded company headcount.",
      };
    }
    return {
      status: "unknown",
      missing: "Confirm SME eligibility status to verify conditional exemption.",
      action: "Record employee count in Company Profile -> Overview to confirm SME exemption.",
    };
  }

  // Conditional "only if subcontracting"
  if (/\bonly\s+if\s+subcontracting\b/i.test(combined)) {
    return {
      status: "unknown",
      missing: "Confirm whether subcontractors will be proposed for this bid.",
      action: "Verify conditional requirement applies only if proposing subcontractors.",
    };
  }

  return null;
}

function inferDecisionDimension(
  candidate: RawExtractedRequirementCandidate,
  combined: string
): DecisionDimension {
  // Deterministic safety escalation: never let LLM label demote a hard exclusion or accredited cert
  if (
    candidate.canonicalConcept === "individual_consultant_only" ||
    candidate.canonicalConcept === "nationals_only" ||
    candidate.canonicalConcept === "accredited_certification" ||
    /\b(individual\s+consult(?:ants?|ing)|consultants?\s+individuels?|nationals?\s+only|minnesota\s+firms?\s+only|u\.?s\.?\s+firms?\s+only|uk[- ]based\s+suppliers?\s+only|iso(?:\/iec)?\s*27001|soc\s*2|fedramp|pci[\s-]*dss|hipaa)\b/i.test(
      combined
    )
  ) {
    return "mandatory_eligibility";
  }

  if (candidate.decisionDimension) {
    return candidate.decisionDimension;
  }

  const cc = candidate.canonicalConcept;
  if (
    cc === "submission_channel_digital" ||
    cc === "submission_channel_portal" ||
    cc === "submission_physical_or_bond" ||
    cc === "submission_formatting_enclosure" ||
    cc === "submission_deadline"
  ) {
    return "submission_readiness";
  }
  if (cc === "framework_knowledge_experience" || cc === "technical_scope_feature") {
    return "technical_compatibility";
  }
  if (cc === "procurement_method_info") {
    return "commercial_suitability";
  }
  if (cc === "contract_delivery_schedule" || cc === "post_award_obligation") {
    return "delivery_feasibility";
  }
  if (candidate.category === "submission") return "submission_readiness";
  if (candidate.category === "capability") return "technical_compatibility";
  if (
    candidate.category === "timeline" &&
    /\b(commence|will\s+not\s+extend|duration|months?|hommes?-jours|staff-months|deliverable)\b/i.test(
      combined
    )
  ) {
    return "delivery_feasibility";
  }
  if (candidate.category === "timeline") return "submission_readiness";
  if (
    candidate.category === "financial" &&
    /\b(cost\s+proposal|price\s+schedule|budget\s+guide|estimated\s+value|rates)\b/i.test(combined) &&
    !/\b(turnover|annual\s+revenue|gross\s+revenue|liquidity)\b/i.test(combined)
  ) {
    return "commercial_suitability";
  }
  return "mandatory_eligibility";
}

export function evaluateRequirementWithPhase4C(input: {
  candidate: RawExtractedRequirementCandidate;
  evidence: AdvancedEvidenceCheck;
  profile: CompanyProfileContext;
  bundle?: CompanyWorkspaceBundle | null;
  opportunity: DiscoveredOpportunityRecord;
  deadlineReport?: DeadlineIntelligenceReport;
  dossierAllowsJv?: boolean;
}): Omit<StructuredRequirementV1, "id" | "schemaVersion"> {
  const { candidate, evidence, profile, bundle, opportunity, deadlineReport } = input;
  const combined = `${candidate.originalRequirementText} ${candidate.supportingQuotation ?? ""}`;
  const decisionDimension = inferDecisionDimension(candidate, combined);
  const canonicalConcept = candidate.canonicalConcept;
  const baseFields = {
    category: candidate.category,
    mandatoryClassification: candidate.mandatoryClassification,
    decisionDimension,
    canonicalConcept,
    normalizedLanguages: candidate.normalizedLanguages ?? null,
    originalRequirementText: candidate.originalRequirementText,
    structuredCondition: candidate.structuredCondition,
    documentId: evidence.documentId,
    pageNumber: evidence.verifiedPageNumber ?? evidence.citedPageNumber,
    citedPageNumber: evidence.citedPageNumber,
    pageReferenceAccurate: evidence.pageReferenceAccurate,
    supportingQuotation: candidate.supportingQuotation,
    incompleteQuotation: evidence.incompleteQuotation,
    semanticAligned: evidence.semanticAligned,
    semanticIssues: evidence.semanticIssues,
    supersededByAmendment: evidence.supersededByAmendment,
    evidenceVerificationStatus: evidence.status,
  };

  if (evidence.status === "unsupported_quote" || evidence.status === "no_citation") {
    return {
      ...baseFields,
      companyMatchingStatus: "unknown",
      missingInformation:
        evidence.status === "no_citation"
          ? "No supporting quotation was cited from procurement documents."
          : "Cited quotation could not be verified verbatim against extracted procurement documents.",
      recommendedAction:
        "Open the original procurement notice/PDF and verify this clause manually.",
    };
  }

  if (evidence.incompleteQuotation) {
    return {
      ...baseFields,
      companyMatchingStatus: "unknown",
      missingInformation:
        "Supporting quotation appears truncated or incomplete (contains ellipsis or fragment cutoff).",
      recommendedAction:
        "Inspect the complete clause in the source document before relying on it for bidding.",
    };
  }

  if (!evidence.semanticAligned) {
    return {
      ...baseFields,
      companyMatchingStatus: "unknown",
      missingInformation: `Requirement claim diverged from cited quotation (${evidence.semanticIssues.join(", ")}).`,
      recommendedAction:
        "Review the quoted sentence directly; automated meaning verification flagged a discrepancy.",
    };
  }

  const hasHardExclusionSignal =
    canonicalConcept === "individual_consultant_only" ||
    canonicalConcept === "nationals_only" ||
    /\b(corporate\s+experience\s+of\s+(?:a\s+)?(?:consulting\s+)?firm\s+(?:is\s+not|will\s+not\s+be)\s+(?:a\s+substitute|considered)|(?:reoi|procurement\s+method|selection)\s*(?::|is\s+(?:for\s+an?\s+)?)?\s*individual\s+consult(?:ant|ing)\b|individual\s+consult(?:ants?|ing\s+services?)\s+(?:only|for\s+nationals\s+only)|consultants?\s+individuels?|for\s+(?:an?\s+)?individual\s+consult(?:ant|ing\s+services?)\b|(?:for\s+)?nationals?\s+only\b|minnesota\s+firms?\s+only|u\.?s\.?\s+firms?\s+only|uk[- ]based\s+suppliers?\s+only)\b/i.test(
      combined
    );

  if (
    !hasHardExclusionSignal &&
    (candidate.isWaiver ||
      canonicalConcept === "waiver_not_required" ||
      canonicalConcept === "post_award_obligation" ||
      /\b(no\s+(?:prior\s+)?(?:certifications?|references?|bid\s+security)\b[^.]*\brequired|waived|not\s+required(?:\s+at\s+proposal)?|will\s+not\s+be\s+evaluated\s+at\s+(?:the\s+)?shortlisting|should\s+not\s+be\s+submitted|may\s+be\s+downloaded\s+free\s+of\s+charge|further\s+information\s+is\s+available|shortlist\s+of\s+[^.]{1,35}\bwill\s+be\s+prepared|ne\s+seront\s+pas\s+[ée]valu[ée]s?\s+[àa]\s+l['’][ée]tape|ne\s+pas\s+soumettre\s+de\s+cv)\b/i.test(
        combined
      ))
  ) {
    return {
      ...baseFields,
      companyMatchingStatus: "waived",
      missingInformation: null,
      recommendedAction: "No proposal proof needed — explicitly waived, omitted at shortlisting, or deferred post-award.",
    };
  }

  if (!profile.isConfigured) {
    return {
      ...baseFields,
      companyMatchingStatus: "missing_info",
      missingInformation: "Active Company Profile is not yet configured.",
      recommendedAction:
        "Complete Company Profile onboarding (Overview, Capabilities, Experience, Documents) to evaluate fit.",
    };
  }

  const conditional = checkConditionalExemption(combined, profile);
  if (conditional) {
    return {
      ...baseFields,
      logicalOperator: "CONDITIONAL",
      companyMatchingStatus: conditional.status,
      missingInformation: conditional.missing,
      recommendedAction: conditional.action,
    };
  }

  const jvSignal = detectJointVentureSignal(combined);
  if (
    !hasHardExclusionSignal &&
    !jvSignal.jvProhibited &&
    (canonicalConcept === "joint_venture_option" ||
      canonicalConcept === "conditional_if_associating")
  ) {
    return {
      ...baseFields,
      logicalOperator: "JV_OPTION",
      companyMatchingStatus: "matched",
      missingInformation: null,
      recommendedAction:
        "Joint Venture / consortium pathway & association rule noted (conditional only if associating).",
    };
  }

  if (
    !hasHardExclusionSignal &&
    (canonicalConcept === "procurement_method_info" ||
      canonicalConcept === "contract_delivery_schedule" ||
      /\b(not\s+for\s+grant\s+funding|procurement\s+of\s+(?:research|consulting)\s+and\s+related\s+services)\b/i.test(
        combined
      )) &&
    candidate.category !== "timeline"
  ) {
    return {
      ...baseFields,
      companyMatchingStatus: "matched",
      missingInformation: null,
      recommendedAction:
        canonicalConcept === "procurement_method_info"
          ? "Procurement selection method disclosed for commercial context."
          : "Contract duration / delivery schedule noted for delivery feasibility planning.",
    };
  }

  // Timeline gate using dedicated deterministic deadline report when available
  // Also handles deadline/schedule items emitted under category="submission" when they contain dates
  // without physical-only/portal/bond logistics words.
  const isPureScheduleClause =
    candidate.category === "submission" &&
    Boolean(parseExtendedDateIsoFromText(combined)) &&
    !/\b(sealed|hard\s*copy|courier|in\s+person|physical|en\s+personne|portal|e-?tendering|bid\s+security|proposal-securing|notarized|wet\s+signature)\b/i.test(
      combined
    ) &&
    !/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(combined);

  if (candidate.category === "timeline" || isPureScheduleClause) {
    if (deadlineReport?.isExpired || opportunity.isExpired) {
      return {
        ...baseFields,
        companyMatchingStatus: "failed",
        missingInformation: null,
        recommendedAction:
          "Opportunity submission deadline has passed — skip unless an official addendum extends the closing date.",
      };
    }
    if (deadlineReport?.status === "conflicting") {
      return {
        ...baseFields,
        companyMatchingStatus: "unknown",
        missingInformation:
          deadlineReport.conflictDescription ?? "Conflicting submission deadlines detected.",
        recommendedAction: "Resolve conflicting closing dates or check buyer addenda.",
      };
    }

    const timelineRole = classifyTimelineRole(combined);
    const hasConfirmedOpenDeadline =
      deadlineReport?.status === "open" &&
      Boolean(deadlineReport.confirmedSubmissionDeadline?.dateIso);

    // Non-submission milestones (project start, contract end, Q&A, publication) should not trigger "Confirm submission date" when a confirmed open submission deadline already exists
    if (
      hasConfirmedOpenDeadline &&
      (timelineRole === "contract_delivery" ||
        timelineRole === "clarification" ||
        timelineRole === "publication" ||
        timelineRole === "opening" ||
        timelineRole === "registration")
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: `Schedule milestone (${timelineRole}) noted; confirmed submission deadline is ${deadlineReport!.confirmedSubmissionDeadline!.dateIso}${deadlineReport!.confirmedSubmissionDeadline!.time24h ? ` ${deadlineReport!.confirmedSubmissionDeadline!.time24h}` : ""}${deadlineReport!.confirmedSubmissionDeadline!.timezone ? ` ${deadlineReport!.confirmedSubmissionDeadline!.timezone}` : " (confirm local cutoff time/timezone on buyer notice)"}.`,
      };
    }

    if (
      deadlineReport?.status === "ambiguous_timezone" ||
      (/timezone\s+unspecified/i.test(combined) && !hasConfirmedOpenDeadline)
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "unknown",
        missingInformation: "Submission deadline timezone is unspecified or near cutoff.",
        recommendedAction: "Confirm exact closing timezone with the buyer portal.",
      };
    }
    if (hasConfirmedOpenDeadline) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: `Confirmed open deadline (${deadlineReport!.confirmedSubmissionDeadline!.dateIso}${deadlineReport!.confirmedSubmissionDeadline!.time24h ? ` ${deadlineReport!.confirmedSubmissionDeadline!.time24h}` : ""}${deadlineReport!.confirmedSubmissionDeadline!.timezone ? ` ${deadlineReport!.confirmedSubmissionDeadline!.timezone}` : " — timezone not specified; verify cutoff hour locally"}).`,
      };
    }
    return {
      ...baseFields,
      companyMatchingStatus: "unknown",
      missingInformation: "Confirm exact submission closing date and timezone.",
      recommendedAction: "Verify closing schedule against official Data Sheet / notice.",
    };
  }

  // Individual consultant corporate exclusion gate
  // Never blindly mark failed from LLM tag alone; verify text explicitly restricts to individuals / excludes firms
  // and does not falsely fire on "Key Experts will not be evaluated" or "invite les firmes..."
  const textConfirmsIndividualExclusion =
    !/\b(key\s+experts?\s+will\s+not\s+be\s+evaluated|detailed\s+cvs?\s+should\s+not\s+be\s+submitted|invite\s+les\s+firmes|consulting\s+firms?\s+are\s+invited)\b/i.test(
      combined
    ) &&
    /\b(corporate\s+experience\s+of\s+(?:a\s+)?(?:consulting\s+)?firm\s+(?:is\s+not|will\s+not\s+be)\s+(?:a\s+substitute|considered)|(?:reoi|procurement\s+method|selection)\s*(?::|is\s+(?:for\s+an?\s+)?)?\s*individual\s+consult(?:ant|ing)\b|individual\s+consult(?:ants?|ing\s+services?)\s+(?:only|for\s+nationals\s+only)|consultants?\s+individuels?|for\s+(?:an?\s+)?individual\s+consult(?:ant|ing\s+services?)\b|recruitment\s+of\s+an\s+individual\b[^.]{0,80}\b(?:consultant|advisor|expert|specialist)|recrutement\s+d['’]un\s+consultant\s+individuel|(?:consulting\s+)?firms?\s+(?:are|is|will)\s+not\s+(?:be\s+)?eligible)\b/i.test(
      combined
    );
  if (
    textConfirmsIndividualExclusion &&
    (canonicalConcept === "individual_consultant_only" ||
      candidate.category === "eligibility" ||
      candidate.category === "registration" ||
      candidate.category === "experience" ||
      candidate.category === "other")
  ) {
    return {
      ...baseFields,
      companyMatchingStatus: "failed",
      missingInformation: null,
      recommendedAction:
        "This tender restricts eligibility to individual consultants rather than corporate firms.",
    };
  }

  // Project / delivery location metadata labels (e.g., "Pays : Madagascar", "Delivery Location: ...")
  // without restriction keywords are NOT overseas restrictions, even when emitted under category="eligibility".
  if (
    (candidate.category === "geography" ||
      candidate.category === "registration" ||
      candidate.category === "eligibility") &&
    (/^(?:country|pays|delivery\s+location|location|lieu)\s*:/i.test(
      candidate.originalRequirementText.trim()
    ) ||
      (/^\s*(?:country|pays|delivery\s+location)\s*:/i.test(
        candidate.supportingQuotation ?? ""
      ) &&
        !/\b(only|uniquement|exclusivement|restricted|r[ée]serv[ée]|must\s+be\s+(?:registered|based|located)|nationals?|ressortissants?)\b/i.test(
          combined
        )))
  ) {
    return {
      ...baseFields,
      companyMatchingStatus: "matched",
      missingInformation: null,
      recommendedAction:
        "Project/delivery location noted; does not restrict international participation.",
    };
  }

  // Geographic & registration gate (supports OR alternatives like "United States or Canada")
  if (candidate.category === "geography" || candidate.category === "registration") {
    if (!profile.registrationCountry) {
      return {
        ...baseFields,
        companyMatchingStatus: "missing_info",
        missingInformation: "Company registration country is missing from Company Profile.",
        recommendedAction: "Add registration country in Company Profile -> Overview.",
      };
    }

    const branches = splitOrAlternatives(combined);
    if (branches.length > 1 && /\b(us|u\.s\.|united states|uk|canada|eu|minnesota)\b/i.test(combined)) {
      let anyMatched = false;
      let anyMissing = false;
      for (const b of branches) {
        if (/\bminnesota\b/i.test(b) && profile.isMinnesotaFirm) anyMatched = true;
        else if (/\b(?:u\.?s\.?|united states)\b/i.test(b) && profile.isUsBased) anyMatched = true;
        else if (/\b(?:uk|united kingdom)\b/i.test(b) && /united kingdom|\buk\b/i.test(profile.registrationCountry)) anyMatched = true;
        else if (/\b(?:eu|european union|denmark)\b/i.test(b) && /denmark|germany|france|eu|europe/i.test(profile.registrationCountry)) anyMatched = true;
        else if (/\b(?:overseas|international|any country)\b/i.test(b)) anyMatched = true;
        else anyMissing = true;
      }
      if (anyMatched) {
        return {
          ...baseFields,
          logicalOperator: "OR",
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: `Registered entity (${profile.registrationCountry}) satisfies alternative geographic branch.`,
        };
      }
      if (!anyMissing || /\bonly\b/i.test(combined)) {
        return {
          ...baseFields,
          logicalOperator: "OR",
          companyMatchingStatus: "failed",
          missingInformation: null,
          recommendedAction: `Registered in ${profile.registrationCountry}; does not satisfy allowed geographic/registration branches.`,
        };
      }
    }

    const minnesotaOnly = /\b(minnesota\s+firms?\s+only|only\s+firms?\s+(?:located|registered)\s+in\s+minnesota)\b/i.test(
      combined
    );
    const usOnly = /\b(u\.?s\.?\s+firms?\s+only|united\s+states\s+only|must\s+be\s+(?:registered|based|incorporated)\s+in\s+the\s+united\s+states)\b/i.test(
      combined
    );
    const ukOnly = /\b(uk[- ]based\s+suppliers?\s+only|must\s+be\s+registered\s+in\s+the\s+uk)\b/i.test(
      combined
    );

    if (minnesotaOnly) {
      if (profile.isMinnesotaFirm === true) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Verified Minnesota location satisfies geographic restriction.",
        };
      }
      if (profile.isMinnesotaFirm === false) {
        return {
          ...baseFields,
          companyMatchingStatus: "failed",
          missingInformation: null,
          recommendedAction: `Registered in ${profile.registrationCountry}; restricted to Minnesota firms only.`,
        };
      }
    }

    if (usOnly) {
      if (profile.isUsBased === true) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "US registration verified.",
        };
      }
      if (profile.isUsBased === false) {
        return {
          ...baseFields,
          companyMatchingStatus: "failed",
          missingInformation: null,
          recommendedAction: `Registered in ${profile.registrationCountry}; buyer restricts participation to US entities.`,
        };
      }
    }

    if (ukOnly) {
      const isUk = /united kingdom|\buk\b|great britain|england|scotland|wales/i.test(
        profile.registrationCountry
      );
      return isUk
        ? {
            ...baseFields,
            companyMatchingStatus: "matched",
            missingInformation: null,
            recommendedAction: "UK registration verified.",
          }
        : {
            ...baseFields,
            companyMatchingStatus: "failed",
            missingInformation: null,
            recommendedAction: `Registered in ${profile.registrationCountry}; buyer requires UK supplier registration.`,
          };
    }

    if (
      /\b(?:for\s+)?nationals?\s+only\b|\brestricted\s+to\s+(?:local\s+)?nationals\b|\blocal\s+citizens?\s+only\b/i.test(
        combined
      ) &&
      opportunity.country &&
      profile.registrationCountry &&
      profile.registrationCountry.toLowerCase() !== opportunity.country.toLowerCase()
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "failed",
        missingInformation: null,
        recommendedAction: `Buyer restricts eligibility to ${opportunity.country} nationals only (firm registered in ${profile.registrationCountry}).`,
      };
    }

    // Specific tax/vendor registration checks (W-9/EIN, SAM UEI, verified business reg)
    if (/\b(w-?9|ein|sam\.?gov|uei)\b/i.test(combined)) {
      const regs = (profile.verifiedRegistrations ?? []).map((r) => r.toLowerCase());
      const hasMatch =
        (/\bw-?9\b|\bein\b/i.test(combined) &&
          regs.some((r) => r.includes("w-9") || r.includes("w9") || r.includes("ein"))) ||
        (/\bsam\b|\buei\b/i.test(combined) &&
          regs.some((r) => r.includes("sam") || r.includes("uei")));
      if (hasMatch) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Verified tax/vendor registration satisfies requirement.",
        };
      }
      return {
        ...baseFields,
        companyMatchingStatus: "missing_info",
        missingInformation: "Required tax/vendor registration record (W-9/EIN/SAM) is not verified.",
        recommendedAction:
          "Upload and verify W-9/EIN or entity registration in Company Profile -> Capabilities/Documents.",
      };
    }

    if (/\b(international|worldwide|eligible source countries|all eligible)\b/i.test(combined)) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction:
          "Open international participation confirmed; prepare standard registration equivalents.",
      };
    }

    if (
      canonicalConcept === "business_registration_tax" ||
      /\b(business\s+registration|company\s+registration|certificate\s+of\s+incorporation|incorporation,?\s+trade,?\s+or\s+registration|registration\s+documents?|trade\s+licen[cs]e|tax\s+(?:compliance|clearance|certificate)|vat\s+registration|rccm|legal(?:ly)?\s+constituted|registered\s+entity|legal\s+status)\b/i.test(
        combined
      )
    ) {
      const regs = (profile.verifiedRegistrations ?? []).map((r) => r.toLowerCase());
      const hasDocReg = regs.some((r) =>
        /(incorporation|registration|trade|tax|vat|rccm|w-?9|sam|entity)/i.test(r)
      );
      if (hasDocReg) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Verified company registration/tax status satisfies requirement.",
        };
      }
      return {
        ...baseFields,
        companyMatchingStatus: "missing_info",
        missingInformation:
          "Required business registration or tax compliance documentation is not verified in Company Profile.",
        recommendedAction: "Upload incorporation/registration or tax compliance documents in Company Profile -> Documents.",
      };
    }

    // Project location / buyer country metadata labels without restriction keywords are NOT overseas restrictions
    if (
      /^(?:country|delivery\s+location|location)\s*:/i.test(candidate.originalRequirementText.trim()) ||
      (/^\s*(?:country|delivery\s+location)\s*:/i.test(candidate.supportingQuotation ?? "") &&
        !/\b(only|restricted|must\s+be\s+(?:registered|based|located)|nationals?)\b/i.test(combined))
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Project/delivery location noted; does not restrict international participation.",
      };
    }

    return {
      ...baseFields,
      companyMatchingStatus: "unknown",
      missingInformation:
        "Confirm exact jurisdiction/onsite eligibility against buyer registration rules.",
      recommendedAction:
        "Review buyer country registration and tax/legal equivalence instructions before bidding.",
    };
  }

  // Language checks (uses language-independent canonical normalizedLanguages PLUS bilingual text matching)
  if (candidate.category === "language" || canonicalConcept === "language_proficiency") {
    const languagePatterns: Record<string, RegExp> = {
      english: /\b(english|anglais[e]?)\b/i,
      french: /\b(french|fran[çc]ais[e]?)\b/i,
      spanish: /\b(spanish|espagnol[e]?|espa[ñn]ol)\b/i,
      german: /\b(german|allemand[e]?|deutsch)\b/i,
      portuguese: /\b(portuguese|portugais[e]?)\b/i,
      arabic: /\b(arabic|arabe)\b/i,
      italian: /\b(italian|italien(?:ne)?)\b/i,
      dutch: /\b(dutch|n[ée]erlandais[e]?)\b/i,
      danish: /\b(danish|danois[e]?)\b/i,
    };
    const knownLangs = Object.keys(languagePatterns);
    const fromNormalized = (candidate.normalizedLanguages ?? [])
      .map((l) => l.trim().toLowerCase())
      .map((l) => (l.startsWith("fran") ? "french" : l.startsWith("angl") ? "english" : l))
      .filter((l) => knownLangs.includes(l));
    const fromText = knownLangs.filter((l) => languagePatterns[l].test(combined));
    const mentioned = Array.from(new Set([...fromNormalized, ...fromText]));
    if (profile.verifiedLanguages.length === 0) {
      return {
        ...baseFields,
        companyMatchingStatus: "missing_info",
        missingInformation: `Working languages not listed on Company Profile${mentioned.length ? ` (requires ${mentioned.join("/")})` : ""}.`,
        recommendedAction: "Update supported languages in Company Profile -> Overview.",
      };
    }

    const companyLangSet = new Set(profile.verifiedLanguages.map((l) => l.trim().toLowerCase()));
    const isOrLanguage =
      mentioned.length > 1 &&
      (new RegExp(`${mentioned[0]}\\s+(?:or|ou)\\s+${mentioned[1]}`, "i").test(combined) ||
        /\b(?:or|ou)\b/i.test(combined));

    if (mentioned.length > 0) {
      const satisfied = isOrLanguage
        ? mentioned.some((l) => companyLangSet.has(l))
        : mentioned.every((l) => companyLangSet.has(l));
      if (satisfied) {
        return {
          ...baseFields,
          logicalOperator: isOrLanguage ? "OR" : mentioned.length > 1 ? "AND" : "SINGLE",
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: `Verified company language(s) (${mentioned.join(isOrLanguage ? " or " : " & ")}) meet requirement.`,
        };
      }
      const missingLangs = mentioned.filter((l) => !companyLangSet.has(l));
      return {
        ...baseFields,
        logicalOperator: isOrLanguage ? "OR" : "AND",
        companyMatchingStatus: "missing_info",
        missingInformation: `Required language proficiency (${missingLangs.join(", ")}) not recorded in Company Profile.`,
        recommendedAction:
          "Add verified language support or confirm certified translation capacity before submission.",
      };
    }
  }

  // Certification, Operational Framework Knowledge & Security checks via Standards Registry
  const hasExplicitCertificationText =
    /\b(certif(?:ied|ication|icate|icat)|iso(?:\/iec)?[\s-]?\d+|soc\s*2|fedramp|pci[\s-]*dss|hipaa|cyber\s+essentials|accredit(?:ed|ation))\b/i.test(
      combined
    );
  if (
    candidate.category === "certification" ||
    candidate.category === "security" ||
    canonicalConcept === "accredited_certification" ||
    canonicalConcept === "framework_knowledge_experience"
  ) {
    const standardOutcome = evaluateStandardOrCertificationRequirement({
      combinedText: combined,
      canonicalConcept,
      profile,
      bundle,
    });
    if (standardOutcome) {
      return {
        ...baseFields,
        logicalOperator: standardOutcome.logicalOperator,
        companyMatchingStatus: standardOutcome.status,
        missingInformation: standardOutcome.missingInformation,
        recommendedAction: standardOutcome.recommendedAction,
      };
    }
    if (
      candidate.category === "certification" ||
      candidate.category === "security" ||
      hasExplicitCertificationText
    ) {
      return {
        ...baseFields,
        logicalOperator: "SINGLE",
        companyMatchingStatus: "missing_info",
        missingInformation:
          "No matching independently verified certification found in Company Profile.",
        recommendedAction:
          input.dossierAllowsJv || jvSignal.jvPermitted
            ? "Upload verified certificate or confirm accredited Joint Venture / subcontractor coverage."
            : "Upload current certificate in Company Profile -> Documents and mark verified once confirmed.",
      };
    }
    // If Gemini emitted canonicalConcept="accredited_certification" on an experience/capability item
    // that mentions no accredited certification, fall through cleanly to experience/capability evaluation.
  }

  // Insurance & Financial thresholds
  if (candidate.category === "insurance") {
    const insuranceList = (profile.verifiedInsurance ?? []).map((i) => i.toLowerCase());
    const requiredAmount = extractMoneyThresholdUsd(combined);
    if (insuranceList.length > 0) {
      const hasLiability = insuranceList.some((i) => i.includes("liability") || i.includes("insurance"));
      if (hasLiability && requiredAmount === null) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Verified insurance policy meets buyer coverage requirement.",
        };
      }
      const policyAmount = insuranceList
        .map((i) => extractMoneyThresholdUsd(i))
        .find((a): a is number => a !== null);
      if (requiredAmount !== null && policyAmount !== undefined) {
        if (policyAmount >= requiredAmount) {
          return {
            ...baseFields,
            companyMatchingStatus: "matched",
            missingInformation: null,
            recommendedAction: `Verified insurance coverage ($${policyAmount.toLocaleString()}) meets required $${requiredAmount.toLocaleString()}.`,
          };
        }
        return {
          ...baseFields,
          companyMatchingStatus: "missing_info",
          missingInformation: `Recorded insurance ($${policyAmount.toLocaleString()}) is below required $${requiredAmount.toLocaleString()}.`,
          recommendedAction: "Verify umbrella/excess liability endorsement or update insurance certificate.",
        };
      }
    }
    return {
      ...baseFields,
      companyMatchingStatus: "missing_info",
      missingInformation: "Required insurance policy/coverage limit is not verified in Company Profile.",
      recommendedAction: "Record active insurance coverage in Company Profile -> Capabilities/Documents.",
    };
  }

  if (candidate.category === "financial") {
    const reqTurnover = extractMoneyThresholdUsd(combined);
    const hasTurnoverClause = /\b(turnover|annual\s+revenue|gross\s+revenue)\b/i.test(combined);
    const liqMatch = combined.match(/\bliquidity(?:\s+ratio)?\s*(?:>=|of\s+at\s+least|minimum)?\s*(\d+(?:\.\d+)?)\b/i);
    if (hasTurnoverClause && reqTurnover !== null) {
      if (profile.verifiedTurnoverUsd !== null && profile.verifiedTurnoverUsd !== undefined) {
        if (profile.verifiedTurnoverUsd < reqTurnover) {
          return {
            ...baseFields,
            companyMatchingStatus: "failed",
            missingInformation: null,
            recommendedAction: `Verified annual turnover ($${profile.verifiedTurnoverUsd.toLocaleString()}) is below buyer minimum ($${reqTurnover.toLocaleString()}).`,
          };
        }
        if (liqMatch) {
          const reqLiq = Number(liqMatch[1]);
          if (profile.verifiedLiquidityRatio === null || profile.verifiedLiquidityRatio === undefined) {
            return {
              ...baseFields,
              companyMatchingStatus: "missing_info",
              missingInformation: `Turnover meets threshold, but liquidity ratio (>= ${reqLiq}) is unverified.`,
              recommendedAction: "Verify balance-sheet liquidity ratio in Company Profile.",
            };
          }
          if (profile.verifiedLiquidityRatio < reqLiq) {
            return {
              ...baseFields,
              companyMatchingStatus: "failed",
              missingInformation: null,
              recommendedAction: `Verified liquidity ratio (${profile.verifiedLiquidityRatio}) is below minimum (${reqLiq}).`,
            };
          }
        }
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: `Verified annual turnover ($${profile.verifiedTurnoverUsd.toLocaleString()}) satisfies threshold.`,
        };
      }
      return {
        ...baseFields,
        companyMatchingStatus: "missing_info",
        missingInformation: `Minimum turnover ($${reqTurnover.toLocaleString()}) is not verified in Company Profile.`,
        recommendedAction: "Upload audited financial statements and verify annual turnover threshold.",
      };
    }

    // Pure pricing schedule / budget informational disclosure
    if (
      candidate.mandatoryClassification === "informational" ||
      /\b(cost\s+proposal|price\s+schedule|budget\s+guide|estimated\s+value|rates)\b/i.test(combined)
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Pricing/budget parameters noted; prepare compliant fee schedule.",
      };
    }
  }

  // Experience & Reference checks (also catches experience/tenure clauses emitted under category="eligibility")
  const isExperienceEligibilityClause =
    candidate.category === "eligibility" &&
    (canonicalConcept === "domain_experience_years" ||
      canonicalConcept === "domain_experience_projects" ||
      /\b(?:general\s+experience|specific\s+experience|years\s+in\s+business|core\s+business|ann[ée]es?\s+d['’]exp[ée]rience|exp[ée]rience\s+(?:g[ée]n[ée]rale|sp[ée]cifique|pertinente)|missions?\s+similaires?)\b/i.test(
        combined
      ));
  if (
    candidate.category === "reference" ||
    candidate.category === "experience" ||
    isExperienceEligibilityClause
  ) {
    if (
      (canonicalConcept === "firm_eligibility_general" ||
        /\b(?:interested\s+consultants?\s+(?:should|must)\s+provide\s+information\s+demonstrating|fournir\s+des\s+informations\s+d[ée]montrant\s+qu['’]ils?\s+poss[èe]dent\s+les\s+qualifications\s+requises)\b/i.test(
          combined
        )) &&
      !hasHardExclusionSignal &&
      Boolean(profile.registrationCountry)
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Standard EOI qualification demonstration requirement acknowledged.",
      };
    }

    const requiredRefs = extractRequiredReferenceCountFromText(combined);
    const requiredYears = extractRequiredYearsFromText(combined);

    if (
      requiredYears !== null &&
      bundle?.company?.foundedYear !== null &&
      bundle?.company?.foundedYear !== undefined
    ) {
      const yearsActive = new Date().getUTCFullYear() - bundle.company.foundedYear;
      if (yearsActive < requiredYears) {
        return {
          ...baseFields,
          companyMatchingStatus: "failed",
          missingInformation: null,
          recommendedAction: `Founded in ${bundle.company.foundedYear} (~${yearsActive} yrs); buyer requires ${requiredYears}+ years of experience.`,
        };
      }
    }

    if (
      (candidate.category === "reference" ||
        /\b(?:clearly\s+presented\s+in\s+a\s+table|table,?\s+with\s+project\s+name|contact\s+reference)\b/i.test(
          combined
        )) &&
      profile.verifiedReferencesCount >= requiredRefs
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: `${profile.verifiedReferencesCount} client reference(s) available in Company Experience.`,
      };
    }

    if (
      (candidate.category === "experience" || isExperienceEligibilityClause) &&
      profile.experienceCount >= requiredRefs &&
      (requiredYears === null ||
        (bundle?.company?.foundedYear !== null &&
          bundle?.company?.foundedYear !== undefined))
    ) {
      const expText = (bundle?.experience ?? [])
        .map(
          (e) =>
            `${e.projectTitle} ${e.sector ?? ""} ${e.industry ?? ""} ${e.servicesDelivered.join(" ")} ${e.technologies.join(" ")}`
        )
        .concat(profile.verifiedCapabilities)
        .join(" ")
        .toLowerCase();

      // Guard specific platform requirements (e.g. Drupal, Python, React) so generic 'website' never falsely matches Drupal
      const specificPlatformTokens = ["drupal", "python", "wordpress", "servicenow", "salesforce", "dynamics"];
      const requiredPlatform = specificPlatformTokens.find((p) =>
        combined.toLowerCase().includes(p)
      );
      if (requiredPlatform && !expText.includes(requiredPlatform)) {
        return {
          ...baseFields,
          companyMatchingStatus: "missing_info",
          missingInformation: `No verified ${requiredPlatform} project history found in Company Experience/Capabilities.`,
          recommendedAction: `Add verified ${requiredPlatform} project history or form a specialist JV partner.`,
        };
      }

      const domainKeywords = expandBilingualDomainTokens(combined)
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 5 && !EXPERIENCE_GENERIC_STOPWORDS.has(w));
      const hitCount = domainKeywords.filter((kw) => expText.includes(kw)).length;
      if (hitCount > 0) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Comparable past project record exists in Company Profile -> Experience.",
        };
      }
      if (domainKeywords.length === 0) {
        if (requiredYears !== null && bundle?.company?.foundedYear) {
          return {
            ...baseFields,
            companyMatchingStatus: "matched",
            missingInformation: null,
            recommendedAction: `Verified firm tenure (${new Date().getUTCFullYear() - bundle.company.foundedYear} years active, founded ${bundle.company.foundedYear}) satisfies ${requiredYears}+ year threshold.`,
          };
        }
        const oppTokens = `${opportunity.title} ${opportunity.serviceCategory ?? ""}`
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 4 && !EXPERIENCE_GENERIC_STOPWORDS.has(w));
        if (oppTokens.some((tok) => expText.includes(tok))) {
          return {
            ...baseFields,
            companyMatchingStatus: "matched",
            missingInformation: null,
            recommendedAction: "Recorded project count/tenure and domain experience satisfy threshold.",
          };
        }
      }
    }

    const detailParts: string[] = [];
    if (candidate.category === "reference" || /\breference/i.test(combined)) {
      detailParts.push(
        `need ${requiredRefs} reference(s) (currently ${profile.verifiedReferencesCount} reference-enabled)`
      );
    } else if (profile.experienceCount < requiredRefs) {
      detailParts.push(
        `need ${requiredRefs} comparable project(s) (currently ${profile.experienceCount} recorded)`
      );
    }
    if (requiredYears !== null && !bundle?.company?.foundedYear) {
      detailParts.push(
        `buyer requires ${requiredYears}+ years and founded year/tenure is unverified`
      );
    }

    return {
      ...baseFields,
      companyMatchingStatus: "missing_info",
      missingInformation:
        detailParts.length > 0
          ? `Unverified experience/references: ${detailParts.join("; ")}.`
          : "Comparable domain track record and client references are not yet verified in Company Profile.",
      recommendedAction:
        "Add comparable past project(s) with specific technologies and client contact references in Company Profile -> Experience.",
    };
  }

  // Capability checks (also catches capability clauses emitted under category="eligibility")
  const isCapabilityEligibilityClause =
    candidate.category === "eligibility" &&
    /\b(?:technical\s+and\s+managerial\s+capability|capacit[ée]s?\s+techniques?|capacit[ée]\s+d[ée]montr[ée]e)\b/i.test(
      combined
    );
  if (candidate.category === "capability" || isCapabilityEligibilityClause) {
    if (
      /\b(?:legally\s+established(?:\s+and\s+registered)?\s+entity|l[ée]galement\s+constitu[ée]e?(?:\s+ou\s+enregistr[ée]e?)?)\b/i.test(
        combined
      ) &&
      !hasHardExclusionSignal &&
      Boolean(profile.registrationCountry) &&
      (profile.verifiedRegistrations ?? []).length > 0
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: `Legal registration confirmed (${profile.registrationCountry}).`,
      };
    }
    const lowerCombined = expandBilingualDomainTokens(combined).toLowerCase();
    const capHit = profile.verifiedCapabilities.find((cap) => {
      const tokens = cap
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 4);
      return (
        lowerCombined.includes(cap.toLowerCase()) ||
        tokens.some((tok) => lowerCombined.includes(tok))
      );
    });
    if (capHit) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: `Matched recorded capability (${capHit}). Include tailored case study evidence.`,
      };
    }
    return {
      ...baseFields,
      logicalOperator: jvSignal.jvPermitted || input.dossierAllowsJv ? "JV_OPTION" : "SINGLE",
      companyMatchingStatus: "missing_info",
      missingInformation:
        "Required technical capability or domain skill is not confirmed in Company Profile.",
      recommendedAction:
        jvSignal.jvPermitted || input.dossierAllowsJv
          ? "Partnering/consortium option detected: verify Joint Venture or implementation partner."
          : "Update Company Profile -> Capabilities or verify team delivery capacity.",
    };
  }

  // General Eligibility clauses (Joint Venture, SME, Open International, Eligible Firms, COI)
  if (candidate.category === "eligibility") {
    if (
      (canonicalConcept === "firm_eligibility_general" ||
        /\b(?:invites?\s+eligible\s+(?:consulting\s+)?firms?|eligible\s+firms?\s+to\s+indicate\s+their\s+interest|consulting\s+firms?\s+are\s+invited|assignments?\s+cited\s+may\s+be\s+supported)\b/i.test(
          combined
        )) &&
      !hasHardExclusionSignal &&
      Boolean(profile.registrationCountry)
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Registered consulting firm eligibility confirmed.",
      };
    }
    if (canonicalConcept === "conflict_of_interest" && profile.registrationCountry) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Entity eligible to confirm standard buyer conflict-of-interest & downstream independence rules.",
      };
    }
    if (
      jvSignal.jvPermitted ||
      /\b(in\s+(?:the\s+)?case\s+of\s+(?:an?\s+)?(?:association|joint\s+venture|consortium)|if\s+submitting\s+as\s+(?:an?\s+)?(?:association|joint\s+venture|consortium))\b/i.test(
        combined
      )
    ) {
      return {
        ...baseFields,
        logicalOperator: "JV_OPTION",
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction:
          "Joint Venture / teaming pathway is explicitly permitted by the buyer.",
      };
    }
    if (/\b(sme|small\s+and\s+medium|suitable\s+for\s+smes?)\b/i.test(combined)) {
      if (profile.isSme === true) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Company size satisfies SME suitability criterion.",
        };
      }
      if (profile.isSme === false) {
        return {
          ...baseFields,
          companyMatchingStatus: "missing_info",
          missingInformation: "Firm size exceeds typical SME headcount; verify SME threshold.",
          recommendedAction: "Check buyer SME eligibility definition.",
        };
      }
    }
    if (
      /\b(open\s+to\s+all|all\s+eligible|international\s+competitive|worldwide|open\s+tender(?:ing)?(?:\s+procedure|\s+exercise)?)\b/i.test(
        combined
      )
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Open competitive eligibility confirmed.",
      };
    }
    if (
      /\b(registered\s+firm|legal(?:ly)?\s+(?:entity|constituted|incorporated)|legal\s+capacity|no\s+conflict\s+of\s+interest|conflict\s+of\s+interest|good\s+standing|procurement\s+regulations)\b/i.test(
        combined
      )
    ) {
      if (profile.registrationCountry) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Active corporate entity status available for legal/conflict-of-interest declaration.",
        };
      }
    }
  }

  // Verified technical/privacy/COI compliance in 'other' (keep external buyer forms/clearances safely 'unknown')
  if (candidate.category === "other") {
    const requiresUnseenFormOrClearance =
      /\b(declaration|affidavit|notarized|non-collusion|debarment|drug[- ]free|beneficial\s+ownership|disclosure\s+form|background\s+check|security\s+clearance|signature|fill\s+in)\b/i.test(
        combined
      );
    if (!requiresUnseenFormOrClearance) {
      const certs = profile.verifiedCertifications.map((c) => c.trim().toLowerCase());
      const matchedStandard = certs.find((cert) => combined.toLowerCase().includes(cert));
      if (matchedStandard) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: `Verified credential (${matchedStandard}) satisfies compliance standard.`,
        };
      }
      if (
        /\b(no\s+conflict\s+of\s+interest|conflict\s+of\s+interest|procurement\s+regulations|ineligible\s+to\s+bid\s+for[^.]{0,60}\bsubsequent\s+procurement|private\s+party\s+selected\s+through\s+that\s+transaction|after\s+the\s+financial\s+close)\b/i.test(
          combined
        ) &&
        profile.registrationCountry
      ) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Entity eligible to certify World Bank / buyer conflict-of-interest & downstream independence rules.",
        };
      }
      if (jvSignal.jvPermitted && candidate.category === "other") {
        return {
          ...baseFields,
          logicalOperator: "JV_OPTION",
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Joint Venture / teaming option noted.",
        };
      }
    }
  }

  // Actionable Submission channel clauses (separating channel/bond blockers from routine formatting/enclosures)
  if (candidate.category === "submission" || decisionDimension === "submission_readiness") {
    if (jvSignal.jvPermitted && !/\b(sealed|hard\s*copy|courier|in\s+person|physical)\b/i.test(combined)) {
      return {
        ...baseFields,
        logicalOperator: "JV_OPTION",
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Joint Venture / consortium submission guidance noted.",
      };
    }
    if (
      canonicalConcept === "procurement_method_info" ||
      /\b(will\s+be\s+selected\s+in\s+accordance\s+with|quality[- ]?and\s+cost[- ]?based\s+selection|consultant(?:'s)?\s+qualifications?\s*\(?cqs\)?|least[- ]?cost\s+selection)\b/i.test(
        combined
      )
    ) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Buyer selection method disclosed (informational).",
      };
    }
    const oppDescHasEmailAlt =
      (Boolean(opportunity.contactEmail) ||
        /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(opportunity.description ?? "")) &&
      /\b(?:or\s+(?:only\s+(?:in|via|by)\s+)?(?:electronic|e-?mail)|either\s+(?:through\s+|by\s+)?e-?mail|ou\s+(?:(?:envoy[ée]e?s?|transmises?|soumises?)\s+)?par\s+(?:e-?mail|courriel|courrier\s+[ée]lectronique|voie\s+[ée]lectronique)|d[ée]pos[ée]e?s?\s+physiquement\s+ou\s+envoy[ée]e?s?\s+par\s+courriel)\b/i.test(
        opportunity.description ?? ""
      );
    const electronicAlternativeAllowed =
      (/\b(or\s+(?:only\s+(?:in|via|by)\s+)?electronic|or\s+(?:via\s+|by\s+)?e-?mail|either\s+(?:through\s+|by\s+)?e-?mail|e-?mail\s+(?:is\s+)?permitted|electronically\s+(?:to|via)|ou\s+(?:envoy[ée]es?\s+)?par\s+(?:e-?mail|courriel|courrier\s+[ée]lectronique|voie\s+[ée]lectronique)|par\s+(?:voie\s+[ée]lectronique|courrier\s+physique\s+ou\s+[ée]lectronique)|d[ée]pos[ée]es?\s+physiquement\s+ou\s+envoy[ée]e?s?\s+par\s+courriel)\b/i.test(
        combined
      ) ||
        oppDescHasEmailAlt ||
        (/\bin\s+case\s+of\s+discrepancy,\s*the\s+original\s+hard\s+copy\s+will\s+prevail\b/i.test(combined) &&
          Boolean(opportunity.contactEmail)) ||
        (/submission\s+instructions:\s*email\b/i.test(combined) && Boolean(opportunity.contactEmail))) &&
      !/\belectronic\s+(?:procurement|submission)\s+(?:will|is)\s+not\s+(?:be\s+)?permitted\b/i.test(
        combined
      );
    const requiresSpecialFormOrPhysical =
      canonicalConcept === "submission_physical_or_bond" ||
      canonicalConcept === "submission_channel_portal" ||
      /\b(proposal-securing\s+declaration|bid\s+security|beneficial\s+ownership|notarized|wet\s+signature)\b/i.test(
        combined
      ) ||
      (/verify\s+notice\s+details/i.test(combined) && !opportunity.contactEmail) ||
      (!electronicAlternativeAllowed &&
        /\b(sealed|hard\s*copy|courier|in\s+person|physical|en\s+personne)\b/i.test(combined));
    if (requiresSpecialFormOrPhysical && canonicalConcept !== "submission_formatting_enclosure") {
      return {
        ...baseFields,
        companyMatchingStatus: "unknown",
        missingInformation:
          "Submission involves physical-only delivery, external portal access, or specialized legal declarations.",
        recommendedAction:
          "Confirm submission logistics, portal access, and required declaration templates before bid preparation.",
      };
    }
    const metadataDirectContact =
      /submission\s+instructions:\s*(?:direct\s+to\s+borrower|email)\b/i.test(
        combined
      ) && Boolean(opportunity.contactEmail);
    const clearDigitalSubmission =
      canonicalConcept === "submission_channel_digital" ||
      canonicalConcept === "submission_formatting_enclosure" ||
      electronicAlternativeAllowed ||
      metadataDirectContact ||
      /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(combined) ||
      /\b(?:clearly\s+presented\s+in\s+a\s+table|table,?\s+with\s+project\s+name)\b/i.test(
        combined
      ) ||
      /\b(submit(?:ted)?\s+(?:via|through|to)|technical\s+and\s+financial|pdf|word|marked\s+"|subject\s+line|valid(?:ity)?\s+(?:for|of)\s+\d+\s+days|elements?\s+in\s+this\s+order|porter\s+(?:clairement\s+)?la\s+mention)\b/i.test(
        combined
      );
    if (clearDigitalSubmission) {
      return {
        ...baseFields,
        companyMatchingStatus: "matched",
        missingInformation: null,
        recommendedAction: "Standard digital/email submission and formatting instructions noted.",
      };
    }
    if (
      /\b(incorporation|registration|trade\s+licen[cs]e|similar\s+consultancy\s+contracts|brochures?)\b/i.test(
        combined
      )
    ) {
      const hasReg = (profile.verifiedRegistrations ?? []).length > 0;
      const hasExp = profile.experienceCount >= 1;
      if (hasReg && hasExp) {
        return {
          ...baseFields,
          companyMatchingStatus: "matched",
          missingInformation: null,
          recommendedAction: "Supporting registration & experience dossier items available in Company Profile.",
        };
      }
      return {
        ...baseFields,
        companyMatchingStatus: "missing_info",
        missingInformation: "Confirm required incorporation, registration, or past contract attachments in Company Profile.",
        recommendedAction: "Upload registration/experience evidence before packaging submission.",
      };
    }
  }

  return {
    ...baseFields,
    companyMatchingStatus: "unknown",
    missingInformation:
      "Requirement requires manual review against company legal/financial/compliance documentation.",
    recommendedAction:
      "Inspect clause directly in buyer documents and confirm eligibility before bid commitment.",
  };
}

export function evaluateDecisionBundlePhase4C(
  input: DecisionEvaluationInput
): StructuredRequirementsBundleV1 {
  const activeReqs = input.requirements.filter((r) => !r.supersededByAmendment);
  const mandatoryReqs = activeReqs.filter(
    (r) => r.mandatoryClassification === "mandatory"
  );

  const dimOf = (r: StructuredRequirementV1): DecisionDimension =>
    r.decisionDimension ?? "mandatory_eligibility";

  // Hard disqualifications fail closed ONLY for bidder eligibility, hard commercial thresholds, or closed timelines (never for missing submission docs)
  const hardFailures = activeReqs.filter(
    (r) =>
      r.companyMatchingStatus === "failed" &&
      dimOf(r) !== "submission_readiness" &&
      (r.mandatoryClassification === "mandatory" ||
        r.category === "eligibility" ||
        r.category === "geography" ||
        r.category === "registration" ||
        r.category === "timeline") &&
      (r.evidenceVerificationStatus === "verified_verbatim" ||
        r.evidenceVerificationStatus === "verified_dehyphenated" ||
        (r.category === "timeline" &&
          (input.opportunity.isExpired || input.deadlineReport?.isExpired)))
  );

  const isCriticalEvidenceReq = (r: StructuredRequirementV1) =>
    r.mandatoryClassification === "mandatory" ||
    dimOf(r) === "mandatory_eligibility" ||
    dimOf(r) === "submission_readiness";

  const criticalUnverifiedReqs = activeReqs.filter(
    (r) =>
      isCriticalEvidenceReq(r) &&
      ((r.evidenceVerificationStatus !== "verified_verbatim" &&
        r.evidenceVerificationStatus !== "verified_dehyphenated") ||
        r.incompleteQuotation ||
        r.semanticAligned === false)
  );

  const hasCoverageGap =
    input.coverage !== undefined ? !input.coverage.coverageComplete : false;
  const hasCriticalEvidenceIssues =
    criticalUnverifiedReqs.length > 0 ||
    (input.evidenceAudit !== undefined && input.evidenceAudit.contradictions.length > 0);

  const hasConflictingDeadlines =
    input.deadlineReport?.status === "conflicting" ||
    input.deadlineReport?.status === "ambiguous_timezone";

  const isExpired =
    Boolean(input.opportunity.isExpired) || Boolean(input.deadlineReport?.isExpired);

  const buildDimAssessment = (
    dimension: DecisionDimension
  ): DimensionAssessment => {
    const dimReqs = activeReqs.filter((r) => dimOf(r) === dimension);
    const blocking: string[] = [];
    const advisory: string[] = [];

    if (dimension === "evidence_completeness") {
      if (activeReqs.length === 0) blocking.push("No structured requirements verified.");
      if (hasCoverageGap && input.coverage?.incompleteReasons.length) {
        blocking.push(input.coverage.incompleteReasons[0]);
      } else if (hasCoverageGap) {
        blocking.push("Incomplete document section coverage.");
      }
      if (input.hasScannedDocs) blocking.push("Scanned PDF requires OCR.");
      if (input.hasBlockedDocs) blocking.push("One or more buyer links are access-restricted (HTTP blocked).");
      if (input.hasFailedDocs) {
        blocking.push("One or more procurement documents failed retrieval (incomplete dossier)");
      }
      if (criticalUnverifiedReqs.length > 0) {
        blocking.push(
          `${criticalUnverifiedReqs.length} critical requirement(s) lack verified verbatim quotes or semantic alignment.`
        );
      }
      if (input.evidenceAudit && input.evidenceAudit.contradictions.length > 0) {
        blocking.push(input.evidenceAudit.contradictions[0].description);
      }
      const infoUnverified = activeReqs.length - criticalUnverifiedReqs.length;
      if (input.evidenceAudit && input.evidenceAudit.unsupportedCount > criticalUnverifiedReqs.length && infoUnverified >= 0) {
        advisory.push("Minor informational metadata note flagged for manual quote check.");
      }
      return {
        dimension,
        status: blocking.length > 0 ? "needs_review" : "passed",
        summary:
          blocking.length > 0
            ? blocking[0]
            : `Complete section coverage with ${activeReqs.length - criticalUnverifiedReqs.length}/${activeReqs.length} critical citations verified.`,
        blockingReasons: blocking,
        advisoryNotes: advisory,
        requirementCount: activeReqs.length,
      };
    }

    if (dimension === "mandatory_eligibility" && !input.profile.isConfigured) {
      blocking.push("Company profile onboarding is incomplete.");
    }
    if (dimension === "submission_readiness" && isExpired) {
      blocking.push("Submission deadline has passed.");
    }
    if (dimension === "submission_readiness" && hasConflictingDeadlines) {
      blocking.push(
        input.deadlineReport?.conflictDescription ??
          "Conflicting or ambiguous submission deadline/timezone detected."
      );
    }

    let dimFailed = dimension === "submission_readiness" && isExpired;
    for (const r of dimReqs) {
      if (
        r.companyMatchingStatus === "failed" &&
        (dimension === "mandatory_eligibility" || dimension === "commercial_suitability")
      ) {
        dimFailed = true;
        blocking.push(r.originalRequirementText);
      } else if (
        r.mandatoryClassification === "mandatory" &&
        (r.companyMatchingStatus === "missing_info" || r.companyMatchingStatus === "unknown")
      ) {
        blocking.push(r.missingInformation ?? r.originalRequirementText);
      } else if (r.companyMatchingStatus === "missing_info" || r.companyMatchingStatus === "unknown") {
        advisory.push(r.originalRequirementText);
      }
    }

    const status = dimFailed ? "failed" : blocking.length > 0 ? "needs_review" : "passed";
    const summary =
      blocking[0] ??
      advisory[0] ??
      (dimReqs.length > 0
        ? `All ${dimReqs.length} item(s) verified.`
        : "No blockers in this dimension.");

    return {
      dimension,
      status,
      summary,
      blockingReasons: blocking.slice(0, 5),
      advisoryNotes: advisory.slice(0, 5),
      requirementCount: dimReqs.length,
    };
  };

  const dimensionAssessments: Record<DecisionDimension, DimensionAssessment> = {
    mandatory_eligibility: buildDimAssessment("mandatory_eligibility"),
    submission_readiness: buildDimAssessment("submission_readiness"),
    technical_compatibility: buildDimAssessment("technical_compatibility"),
    commercial_suitability: buildDimAssessment("commercial_suitability"),
    delivery_feasibility: buildDimAssessment("delivery_feasibility"),
    evidence_completeness: buildDimAssessment("evidence_completeness"),
  };

  const jointVenturePermitted = activeReqs.some(
    (r) =>
      r.logicalOperator === "JV_OPTION" ||
      detectJointVentureSignal(
        `${r.originalRequirementText} ${r.supportingQuotation ?? ""}`
      ).jvPermitted
  );

  let overallEligibility: StructuredRequirementsBundleV1["overallEligibility"] =
    "needs_verification";
  let decisionRecommendation: StructuredRequirementsBundleV1["decisionRecommendation"] =
    "Ask";
  let summary = "";

  if (
    hardFailures.length > 0 ||
    dimensionAssessments.mandatory_eligibility.status === "failed" ||
    dimensionAssessments.commercial_suitability.status === "failed" ||
    isExpired
  ) {
    overallEligibility = "ineligible";
    decisionRecommendation = "Skip";
    summary =
      hardFailures.length > 0
        ? `Failed mandatory requirement(s): ${hardFailures
            .map((r) => r.originalRequirementText)
            .slice(0, 2)
            .join("; ")}`
        : "Submission deadline has passed.";
  } else if (
    input.profile.isConfigured &&
    activeReqs.length > 0 &&
    dimensionAssessments.mandatory_eligibility.status === "passed" &&
    dimensionAssessments.submission_readiness.status === "passed" &&
    dimensionAssessments.technical_compatibility.status === "passed" &&
    dimensionAssessments.commercial_suitability.status === "passed" &&
    dimensionAssessments.delivery_feasibility.status === "passed" &&
    dimensionAssessments.evidence_completeness.status === "passed"
  ) {
    overallEligibility = "eligible";
    decisionRecommendation = "Bid";
    summary = `All ${mandatoryReqs.length} mandatory requirement(s) across eligibility, submission readiness, technical compatibility, and evidence completeness match ${input.profile.name}'s profile.`;
  } else {
    overallEligibility = "needs_verification";
    decisionRecommendation = "Ask";
    const reasons = [
      ...dimensionAssessments.mandatory_eligibility.blockingReasons,
      ...dimensionAssessments.submission_readiness.blockingReasons,
      ...dimensionAssessments.technical_compatibility.blockingReasons,
      ...dimensionAssessments.commercial_suitability.blockingReasons,
      ...dimensionAssessments.delivery_feasibility.blockingReasons,
      ...dimensionAssessments.evidence_completeness.blockingReasons,
    ];
    summary =
      reasons.length > 0
        ? `Needs verification — ${Array.from(new Set(reasons)).slice(0, 4).join("; ").replace(/\.+$/, "")}.`
        : "Needs manual review before committing bid resources.";
  }

  return {
    schemaVersion: STRUCTURED_REQUIREMENT_SCHEMA_VERSION,
    opportunityId: input.opportunity.id,
    jobId: input.jobId,
    overallEligibility,
    decisionRecommendation,
    summary,
    extractionMode: input.coverage?.mode,
    coverageComplete: input.coverage?.coverageComplete,
    incompleteCoverageReasons: input.coverage?.incompleteReasons,
    deadlineStatus: input.deadlineReport?.status,
    confirmedSubmissionDeadline: input.deadlineReport?.confirmedSubmissionDeadline
      ? `${input.deadlineReport.confirmedSubmissionDeadline.dateIso ?? ""}${input.deadlineReport.confirmedSubmissionDeadline.time24h ? ` ${input.deadlineReport.confirmedSubmissionDeadline.time24h}` : ""}${input.deadlineReport.confirmedSubmissionDeadline.timezone ? ` ${input.deadlineReport.confirmedSubmissionDeadline.timezone}` : ""}`.trim()
      : null,
    hasCriticalEvidenceIssues,
    jointVenturePermitted,
    dimensionAssessments,
    requirements: [...input.requirements],
  };
}

export function buildVerifiedRequirementRecord(
  matched: Omit<StructuredRequirementV1, "id" | "schemaVersion">
): StructuredRequirementV1 {
  return {
    id: `req_${crypto.randomUUID()}`,
    schemaVersion: STRUCTURED_REQUIREMENT_SCHEMA_VERSION,
    ...matched,
  };
}
