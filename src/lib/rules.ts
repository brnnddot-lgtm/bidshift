import { BRNND_PROFILE } from "./brnnd-profile";
import {
  buildAnalysisProfileSnapshot,
  type CompanyProfileContext,
} from "./company-context";
import { evaluateDeadlines } from "./dates";
import type {
  BriefAnalysisResult,
  BriefExtraction,
  Decision,
  EligibilityRuleItem,
} from "./types";
import { findUnsupportedFields } from "./verify-excerpt";

const MINNESOTA_ONLY_PATTERN =
  /\b(?:only\s+firms?\s+(?:located|based|headquartered|registered)\s+in\s+minnesota|minnesota\b[^.]*\b(?:only|exclusively|headquartered|located|based|registered)\b|\b(?:only|exclusively)\b[^.]*\bminnesota)\b/i;

const US_ONLY_PATTERN =
  /\b(?:(?:u\.?s\.?|united states)\s+(?:firms?|companies|vendors?|agencies|contractors?|entities)?\s*only|must be (?:located|based|incorporated|registered) in the (?:u\.?s\.?|united states)|qualified to do business in the state of [a-z]+)\b/i;

const EXPLICIT_LOCAL_EXCLUSION_PATTERN =
  /\b(?:only\s+firms?|restricted\s+to|exclusively\s+(?:for|to)|must\s+be\s+(?:located|based|headquartered|registered|incorporated|established|licensed|qualified\s+to\s+do\s+business)\s+in\b|(?:local|domestic|in-state|in-country|us-only|u\.s\.\s*only)\s+(?:firms?|vendors?|agencies|bidders?|companies)|no\s+(?:overseas|foreign|international|non-u\.?s\.?)\s+(?:firms?|vendors?|bidders?|contractors?)|not\s+eligible.*(?:overseas|foreign|outside))\b/i;

const PROJECT_LOCATION_ONLY_PATTERN = /^\s*project\s+location\s*:/i;

const ENGLISH_SUBMISSION_PATTERN =
  /\b(?:submit|submitted|prepared|written)\b[^.]*\bin\s+english\b|\blanguage(?:\s+of\s+quotation)?\s*:?\s*english\b/i;

const SPECIFIC_LANGUAGE_REQUIREMENT_PATTERN =
  /\b(?:submit|submitted|prepared|written|fluency|proficient|language(?:\s+of\s+quotation)?)\b[^.]*\bin\s+(english|french|spanish|german|portuguese|arabic|italian|dutch)\b|\b(english|french|spanish|german|portuguese|arabic)\s+language\s+(?:only|required|proficiency)\b/i;

const FOREIGN_REGISTRATION_ALLOWED_PATTERN =
  /\b(?:firms?\s+registered\s+outside\s+[a-z]+|equivalent\s+document\s+(?:issued\s+under\s+the\s+laws\s+of|from)\s+(?:their|the)\s+country\s+of\s+registration|irrespective\s+of.*country\s+of\s+incorporation)\b/i;

const EXPLICIT_WAIVER_PATTERN =
  /\b(?:no\s+(?:prior\s+|special\s+)?(?:certifications?|references?|clearances?|licenses?|bid\s+security)\b[^.]*\brequired|not\s+required(?:\s+at\s+(?:the\s+)?proposal\s+stage)?|preferred\s+but\s+not\s+required)\b/i;

const REFERENCE_COUNT_MAP: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
};

function isWaiverRule(item: EligibilityRuleItem): boolean {
  if (item.isWaiver) return true;
  const combined = `${item.rule} ${item.supportingText ?? ""}`;
  return EXPLICIT_WAIVER_PATTERN.test(combined);
}

function extractRequiredReferenceCount(text: string): number {
  const digitMatch = text.match(/\b(\d+)\s+(?:prior\s+|public[- ]sector\s+|client\s+)?references?\b/i);
  if (digitMatch) {
    return Math.max(1, Number(digitMatch[1]));
  }
  const wordMatch = text.match(
    /\b(one|two|three|four|five)\s+(?:prior\s+|public[- ]sector\s+|client\s+)?references?\b/i
  );
  if (wordMatch) {
    return REFERENCE_COUNT_MAP[wordMatch[1].toLowerCase()] ?? 1;
  }
  return 1;
}

function profileHasMatchingCertification(
  combinedRuleText: string,
  profile: CompanyProfileContext
): boolean {
  const normalizedRule = combinedRuleText.toLowerCase();
  return profile.verifiedCertifications.some((cert) => {
    const clean = cert.trim().toLowerCase();
    return clean.length > 0 && normalizedRule.includes(clean);
  });
}

function profileHasUnverifiedCertificationHint(
  combinedRuleText: string,
  profile: CompanyProfileContext
): boolean {
  const normalizedRule = combinedRuleText.toLowerCase();
  return (
    profile.unverifiedCredentials.some((cred) => {
      const tokens = cred
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3 && t !== "unverified" && t !== "certification");
      return tokens.some((tok) => normalizedRule.includes(tok));
    }) ||
    profile.personnelCertifications.some((cert) =>
      normalizedRule.includes(cert.trim().toLowerCase())
    )
  );
}

function normalizeRuleAgainstProfile(
  item: EligibilityRuleItem,
  profile: CompanyProfileContext
): EligibilityRuleItem {
  if (isWaiverRule(item)) {
    return {
      ...item,
      isWaiver: true,
      status: "verified",
      reason: "Explicitly waived / not required by the brief.",
    };
  }

  const combinedText = `${item.rule} ${item.supportingText ?? ""}`;

  // Language requirement check against active company's verifiedLanguages
  const langMatch = combinedText.match(SPECIFIC_LANGUAGE_REQUIREMENT_PATTERN);
  if (langMatch || ENGLISH_SUBMISSION_PATTERN.test(combinedText)) {
    const requiredLang = (langMatch?.[1] || langMatch?.[2] || "English").toLowerCase();
    if (profile.verifiedLanguages.length === 0) {
      return {
        ...item,
        status: "unclear",
        reason: `Working languages are not configured on ${profile.name}'s profile (requires ${requiredLang}).`,
      };
    }
    const supportsLang = profile.verifiedLanguages.some(
      (l) => l.trim().toLowerCase() === requiredLang
    );
    if (supportsLang) {
      return {
        ...item,
        status: "verified",
        reason: `${profile.name} lists ${requiredLang} as a supported working language.`,
      };
    }
    return {
      ...item,
      status: "ineligible",
      reason: `${profile.name} lists ${profile.verifiedLanguages.join(", ")} — does not include required language (${requiredLang}).`,
    };
  }

  // Minnesota residency rule compared against active company registration state/country
  if (MINNESOTA_ONLY_PATTERN.test(combinedText)) {
    if (profile.isMinnesotaFirm === true) {
      return {
        ...item,
        status: "verified",
        reason: `${profile.name} is registered in Minnesota, United States.`,
      };
    }
    if (profile.isMinnesotaFirm === false) {
      return {
        ...item,
        status: "ineligible",
        reason: `${profile.name} (${profile.location ?? "non-Minnesota"}) is not a Minnesota firm.`,
      };
    }
    return {
      ...item,
      status: "unclear",
      reason: `${profile.name}'s registration state/country is missing — cannot verify Minnesota requirement.`,
    };
  }

  // US-only rule compared against active company registration country
  if (US_ONLY_PATTERN.test(combinedText)) {
    if (profile.isUsBased === true) {
      return {
        ...item,
        status: "verified",
        reason: `${profile.name} is registered in the United States.`,
      };
    }
    if (profile.isUsBased === false) {
      return {
        ...item,
        status: "ineligible",
        reason: `${profile.name} (${profile.registrationCountry ?? "non-US"}) is not a US-based firm.`,
      };
    }
    return {
      ...item,
      status: "unclear",
      reason: `${profile.name}'s registration country is missing — cannot verify US-based requirement.`,
    };
  }

  // Guardrail: Only allow status="ineligible" when source explicitly excludes the company or fails a known profile fact.
  if (
    item.status === "ineligible" &&
    !EXPLICIT_LOCAL_EXCLUSION_PATTERN.test(combinedText)
  ) {
    return {
      ...item,
      status: "unclear",
      reason: `Requirement cannot be verified automatically against ${profile.name}'s profile (not an explicit exclusion).`,
    };
  }

  // Guardrail: certifications — verify only against explicitly verified credentials on active profile.
  if (item.category === "certification") {
    if (profileHasMatchingCertification(combinedText, profile)) {
      return {
        ...item,
        status: "verified",
        reason: `Verified certification recorded on ${profile.name}'s profile.`,
      };
    }
    if (profileHasUnverifiedCertificationHint(combinedText, profile)) {
      return {
        ...item,
        status: "unclear",
        reason: `Credential uploaded/declared on ${profile.name}'s profile is unverified — confirm independent verification or buyer acceptance.`,
      };
    }
    return {
      ...item,
      status: "unclear",
      reason: `Required certification is missing from ${profile.name}'s verified profile (never assumed).`,
    };
  }

  // Guardrail: client references — check actual experience records flagged referenceAvailable.
  if (item.category === "reference") {
    const neededCount = extractRequiredReferenceCount(combinedText);
    if (profile.verifiedReferencesCount >= neededCount) {
      return {
        ...item,
        status: "verified",
        reason: `${profile.name} has ${profile.verifiedReferencesCount} project experience record(s) with available client references (meets ${neededCount}).`,
      };
    }
    if (profile.verifiedReferencesCount > 0) {
      return {
        ...item,
        status: "unclear",
        reason: `${profile.name} lists ${profile.verifiedReferencesCount} available client reference(s), but ${neededCount} required.`,
      };
    }
    return {
      ...item,
      status: "unclear",
      reason: `Required client references are not verified on ${profile.name}'s profile (references are never assumed).`,
    };
  }

  // Guardrail: if profile is completely unconfigured, do not allow LLM claims of "verified" unless explicitly waived
  if (!profile.isConfigured && item.status === "verified") {
    return {
      ...item,
      status: "unclear",
      reason: `${profile.name} has not completed onboarding — confirm requirement against real company records.`,
    };
  }

  return item;
}

export interface EvaluateRulesOptions {
  sourceText?: string;
  now?: Date;
}

export function evaluateBriefRules(
  extraction: BriefExtraction,
  profile: CompanyProfileContext = BRNND_PROFILE,
  options: EvaluateRulesOptions = {}
): BriefAnalysisResult {
  const now = options.now ?? new Date();
  const normalizedRules = extraction.eligibilityRules.value
    ? extraction.eligibilityRules.value.map((rule) =>
        normalizeRuleAgainstProfile(rule, profile)
      )
    : null;

  let overseasStatus = extraction.overseasEligibility.status;
  let overseasSupport = extraction.overseasEligibility.supportingText;

  // Reject bogus "ineligible" inferred only from project location or English-language requirement.
  if (overseasStatus === "ineligible") {
    const support = overseasSupport ?? "";
    const hasExplicitExclusion =
      EXPLICIT_LOCAL_EXCLUSION_PATTERN.test(support) ||
      MINNESOTA_ONLY_PATTERN.test(support) ||
      US_ONLY_PATTERN.test(support);

    if (
      !hasExplicitExclusion ||
      PROJECT_LOCATION_ONLY_PATTERN.test(support) ||
      ENGLISH_SUBMISSION_PATTERN.test(support)
    ) {
      overseasStatus = "not_stated";
      overseasSupport = null;
    }
  }

  // Promote to "eligible" if brief specifies equivalent rules for firms registered outside buyer's country.
  if (overseasStatus === "not_stated") {
    const foreignRule = (normalizedRules ?? []).find((r) =>
      FOREIGN_REGISTRATION_ALLOWED_PATTERN.test(
        `${r.rule} ${r.supportingText ?? ""}`
      )
    );
    if (foreignRule && foreignRule.supportingText) {
      overseasStatus = "eligible";
      overseasSupport = foreignRule.supportingText;
    } else if (options.sourceText) {
      const match = options.sourceText.match(
        /[^\n.]*(?:firms?\s+registered\s+outside\s+[a-z]+|equivalent\s+document\s+(?:issued\s+under\s+the\s+laws\s+of|from)\s+(?:their|the)\s+country\s+of\s+registration)[^\n.]*\.?/i
      );
      if (match) {
        overseasStatus = "eligible";
        overseasSupport = match[0].trim();
      }
    }
  }

  // If the active company IS a verified domestic firm matching the restriction (e.g., Minnesota or US firm on a US/MN-only RFP),
  // clear any false overseas exclusion when all normalized geography rules passed!
  const anyGeographyIneligible = (normalizedRules ?? []).some(
    (r) =>
      (r.category === "geography" || r.category === "registration") &&
      r.status === "ineligible"
  );
  const anyGeographyUnclear = (normalizedRules ?? []).some(
    (r) =>
      (r.category === "geography" || r.category === "registration") &&
      r.status === "unclear"
  );
  const domesticSatisfiesRestriction =
    overseasStatus === "ineligible" &&
    !anyGeographyIneligible &&
    !anyGeographyUnclear &&
    ((MINNESOTA_ONLY_PATTERN.test(overseasSupport ?? "") &&
      profile.isMinnesotaFirm === true) ||
      (US_ONLY_PATTERN.test(overseasSupport ?? "") &&
        !MINNESOTA_ONLY_PATTERN.test(overseasSupport ?? "") &&
        profile.isUsBased === true));

  const overseasLocationMissing =
    overseasStatus === "ineligible" && profile.isUsBased === null;

  if (
    overseasStatus === "not_stated" &&
    anyGeographyIneligible
  ) {
    overseasStatus = "ineligible";
    overseasSupport =
      overseasSupport ??
      (normalizedRules ?? []).find(
        (r) =>
          (r.category === "geography" || r.category === "registration") &&
          r.status === "ineligible"
      )?.supportingText ??
      null;
  }

  const deadlineEval = evaluateDeadlines(extraction.deadlineCandidates, now);
  const resolvedDeadlineValue =
    deadlineEval.status === "conflicting" && deadlineEval.conflictDescription
      ? deadlineEval.conflictDescription
      : (deadlineEval.primaryCandidate?.value ?? extraction.deadline.value);
  const resolvedDeadlineSupport =
    deadlineEval.primaryCandidate?.supportingText ??
    extraction.deadline.supportingText;

  const updatedExtraction: BriefExtraction = {
    ...extraction,
    deadline: {
      value: resolvedDeadlineValue,
      supportingText: resolvedDeadlineSupport,
    },
    overseasEligibility: {
      status: domesticSatisfiesRestriction ? "eligible" : overseasStatus,
      supportingText: overseasSupport,
    },
    eligibilityRules: {
      value: normalizedRules,
      supportingText: extraction.eligibilityRules.supportingText,
    },
  };

  const unsupportedFields = options.sourceText
    ? findUnsupportedFields(options.sourceText, updatedExtraction)
    : [];
  const unsupportedSet = new Set(unsupportedFields.map((f) => f.field));

  const ineligibleRules = (normalizedRules ?? []).filter(
    (r) => r.status === "ineligible"
  );

  const verifiedIneligibleRules = ineligibleRules.filter((_, idx) => {
    const ruleIndex = (normalizedRules ?? []).findIndex(
      (r) => r === ineligibleRules[idx]
    );
    return !unsupportedSet.has(`eligibilityRules[${ruleIndex}]`);
  });

  const overseasIneligibleVerified =
    updatedExtraction.overseasEligibility.status === "ineligible" &&
    !domesticSatisfiesRestriction &&
    !overseasLocationMissing &&
    !unsupportedSet.has("overseasEligibility");

  const deadlineUnsupported =
    unsupportedSet.has("deadline") ||
    extraction.deadlineCandidates.some((_, idx) =>
      unsupportedSet.has(`deadlineCandidates[${idx}]`)
    );

  const verifiedExpired =
    deadlineEval.status === "expired" && !deadlineUnsupported;

  const unclearRules = (normalizedRules ?? []).filter(
    (r) => r.status === "unclear"
  );

  const emailNeedsReview =
    extraction.submissionEmails.status === "needs_review";

  let decision: Decision;
  let decisionReason: string;

  if (
    overseasIneligibleVerified ||
    verifiedIneligibleRules.length > 0 ||
    verifiedExpired
  ) {
    decision = "Skip";
    const skipReasons: string[] = [];
    if (verifiedExpired) {
      skipReasons.push(
        `Verified submission deadline has passed (${resolvedDeadlineValue ?? "expired"}).`
      );
    }
    if (verifiedIneligibleRules.length > 0) {
      skipReasons.push(
        ...verifiedIneligibleRules.map((r) => `${r.rule}: ${r.reason}`)
      );
    } else if (overseasIneligibleVerified) {
      skipReasons.push(
        `${profile.name} does not meet the buyer's domestic/geographic eligibility requirement.`
      );
    }
    decisionReason = `Ineligible / closed — ${skipReasons.join(" ")}`;
  } else if (
    !profile.isConfigured ||
    overseasLocationMissing ||
    deadlineEval.status === "conflicting" ||
    deadlineEval.status === "ambiguous_timezone" ||
    updatedExtraction.overseasEligibility.status === "not_stated" ||
    unclearRules.length > 0 ||
    emailNeedsReview ||
    unsupportedFields.length > 0
  ) {
    decision = "Ask";
    const askParts: string[] = [];
    if (!profile.isConfigured) {
      askParts.push(
        "company profile is incomplete — finish Company Profile onboarding to verify eligibility"
      );
    } else if (overseasLocationMissing) {
      askParts.push(
        `${profile.name}'s registration country/location is missing — cannot confirm domestic eligibility`
      );
    }
    if (deadlineEval.status === "conflicting" && deadlineEval.conflictDescription) {
      askParts.push(deadlineEval.conflictDescription);
    } else if (deadlineEval.status === "ambiguous_timezone") {
      askParts.push(
        "submission deadline timezone is missing or ambiguous near the current time"
      );
    }
    if (updatedExtraction.overseasEligibility.status === "not_stated") {
      askParts.push("overseas/geographic eligibility is not stated");
    }
    if (emailNeedsReview) {
      askParts.push(
        "submission method is email, but no verified submission email destination could be confirmed (Needs review)"
      );
    }
    if (unclearRules.length > 0) {
      askParts.push(
        `unverified requirement(s): ${unclearRules.map((r) => r.rule).join("; ")}`
      );
    }
    if (unsupportedFields.length > 0) {
      askParts.push(
        `unsupported excerpt(s) need review: ${unsupportedFields.map((f) => f.field).join(", ")}`
      );
    }
    decisionReason = `Needs review — ${askParts.join("; ")}.`;
  } else {
    decision = "Bid";
    decisionReason = `Eligible — geographic participation is satisfied, deadline is open, and all stated mandatory requirements are verified against ${profile.name}'s profile.`;
  }

  return {
    ...updatedExtraction,
    decision,
    decisionReason,
    deadlineStatus: deadlineEval.status,
    unsupportedFields,
    evaluationMeta: {
      evaluationVersion: profile.evaluationVersion,
      profileVersion: profile.profileVersion,
      profileSource: profile.source,
      profileSnapshot: buildAnalysisProfileSnapshot(profile),
    },
  };
}
