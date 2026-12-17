import type { CompanyProfileContext } from "../company-context";
import type { CompanyWorkspaceBundle } from "../company-dna-types";
import { classifyOpportunityTaxonomy } from "../intelligence/taxonomy";
import type {
  DiscoveredOpportunityRecord,
  EligibilityMatchStatus,
  OpportunityMatchBreakdown,
  WinProbabilityBand,
} from "./types";

function normalizeTokens(values: readonly string[]): string[] {
  const out = new Set<string>();
  for (const val of values) {
    const cleaned = val.toLowerCase().trim();
    if (!cleaned) continue;
    out.add(cleaned);
    for (const part of cleaned.split(/[^a-z0-9.+#]+/)) {
      if (part.length >= 3) {
        out.add(part);
      }
    }
  }
  return Array.from(out);
}

function findMatchedTerms(haystack: string, candidates: readonly string[]): string[] {
  const matched: string[] = [];
  const lower = haystack.toLowerCase();
  for (const item of candidates) {
    const clean = item.trim();
    if (!clean) continue;
    const itemLower = clean.toLowerCase();
    if (lower.includes(itemLower)) {
      matched.push(clean);
      continue;
    }
    const tokens = itemLower.split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
    if (tokens.some((t) => lower.includes(t))) {
      matched.push(clean);
    }
  }
  return Array.from(new Set(matched));
}

function countriesMatch(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const la = a.trim().toLowerCase();
  const lb = b.trim().toLowerCase();
  if (la === lb) return true;
  const ukAliases = new Set(["uk", "united kingdom", "great britain", "england", "scotland", "wales"]);
  const usAliases = new Set(["us", "usa", "united states", "united states of america"]);
  if (ukAliases.has(la) && ukAliases.has(lb)) return true;
  if (usAliases.has(la) && usAliases.has(lb)) return true;
  return la.includes(lb) || lb.includes(la);
}

/**
 * Deterministic Company DNA matcher separating:
 * 1) relevanceScore (0-100 topical/commercial fit)
 * 2) eligibilityStatus (likely_eligible | needs_verification | likely_ineligible)
 * 3) winProbabilityBand (strong | moderate | stretch | unknown)
 * Zero paid AI calls; never invents missing credentials.
 */
export function matchOpportunityToCompany(
  opportunity: DiscoveredOpportunityRecord,
  profile: CompanyProfileContext,
  bundle?: CompanyWorkspaceBundle | null
): OpportunityMatchBreakdown {
  const company = bundle?.company ?? null;

  if (!profile.isConfigured || !company) {
    return {
      relevanceScore: 25,
      relevanceTier: "low",
      eligibilityStatus: opportunity.isExpired ? "likely_ineligible" : "needs_verification",
      eligibilitySummary: opportunity.isExpired
        ? "Submission deadline has passed."
        : "Complete your Company Profile to verify geographic, capability, and credential eligibility.",
      winProbabilityBand: "unknown",
      winProbabilityRationale:
        "Company Profile is not yet configured; delivery track record and references cannot be evaluated.",
      matchedSignals: [],
      gapSignals: ["Company Profile setup incomplete"],
      profileConfigured: false,
    };
  }

  const taxonomy =
    opportunity.normalizedServiceCategory ??
    classifyOpportunityTaxonomy({
      sourceId: opportunity.sourceId,
      title: opportunity.title,
      description: opportunity.description,
      serviceCategory: opportunity.serviceCategory,
      cpvCodes: opportunity.cpvCodes,
      sourceMetadata: opportunity.sourceMetadata,
    }).normalizedServiceCategory;

  const oppCorpus = [
    opportunity.title,
    opportunity.description,
    taxonomy,
    opportunity.serviceCategory ?? "",
    opportunity.country ?? "",
    opportunity.deliveryLocation ?? "",
  ]
    .join("\n")
    .toLowerCase();

  const serviceCandidates = [
    ...company.primaryServices,
    ...company.secondaryServices,
    ...company.customServiceCategories,
    ...company.supportedProjectTypes,
    ...profile.verifiedCapabilities,
  ];
  const skillCandidates = [...company.technicalSkills];
  const industryCandidates = company.industriesServed;

  const matchedServices = findMatchedTerms(oppCorpus, serviceCandidates);
  const matchedSkills = findMatchedTerms(oppCorpus, skillCandidates);
  const matchedIndustries = findMatchedTerms(oppCorpus, industryCandidates);

  const matchedSignals: string[] = [];
  const gapSignals: string[] = [];

  // 1. Taxonomy, Services & Skills (up to 45 pts)
  let score = 10; // Base baseline for active company presence
  const companyTaxonomyMatch = classifyOpportunityTaxonomy({
    title: serviceCandidates.concat(skillCandidates).join(" "),
    description: company.description ?? "",
  }).normalizedServiceCategory;

  if (taxonomy !== "Other industries" && taxonomy === companyTaxonomyMatch) {
    score += 10;
    matchedSignals.push(`Taxonomy alignment: ${taxonomy}`);
  } else if (
    taxonomy === "Other industries" &&
    companyTaxonomyMatch !== "Other industries" &&
    matchedServices.length === 0
  ) {
    score = Math.max(0, score - 8);
    gapSignals.push("Classified as Other industries (outside core company taxonomy)");
  }

  const servicePts = Math.min(28, matchedServices.length * 10);
  const skillPts = Math.min(17, matchedSkills.length * 6);
  score += servicePts + skillPts;

  if (matchedServices.length > 0) {
    matchedSignals.push(`Services: ${matchedServices.slice(0, 3).join(", ")}`);
  } else {
    gapSignals.push("No direct primary/secondary service keyword match found in notice summary");
  }

  if (matchedSkills.length > 0) {
    matchedSignals.push(`Tech: ${matchedSkills.slice(0, 3).join(", ")}`);
  }

  // 2. Industry & Sector (up to 15 pts)
  if (matchedIndustries.length > 0) {
    score += Math.min(15, matchedIndustries.length * 8);
    matchedSignals.push(`Sector: ${matchedIndustries.slice(0, 2).join(", ")}`);
  } else if (company.industriesServed.length > 0) {
    score += 3;
  }

  // 3. Past Experience & Client References (up to 15 pts)
  const expTerms = (bundle?.experience ?? []).flatMap((e) => [
    e.projectTitle,
    e.sector ?? "",
    e.industry ?? "",
    ...e.servicesDelivered,
    ...e.technologies,
  ]);
  const matchedExp = findMatchedTerms(oppCorpus, normalizeTokens(expTerms)).slice(0, 3);
  if ((bundle?.experience.length ?? 0) > 0 && matchedExp.length > 0) {
    score += 15;
    matchedSignals.push(`Past delivery match (${matchedExp.join(", ")})`);
  } else if ((bundle?.experience.length ?? 0) > 0) {
    score += 6;
  } else {
    gapSignals.push("No saved past project experience on profile");
  }

  // 4. Contract Value Alignment (up to 12 pts)
  const oppVal = opportunity.contractValueMax ?? opportunity.contractValueMin;
  let valueAligned = false;
  let valueTooSmallOrLarge = false;
  if (
    oppVal !== null &&
    (company.preferredContractMin !== null || company.preferredContractMax !== null) &&
    (!opportunity.contractCurrency ||
      opportunity.contractCurrency.toUpperCase() ===
        company.preferredContractCurrency.toUpperCase())
  ) {
    const minOk =
      company.preferredContractMin === null || oppVal >= company.preferredContractMin * 0.5;
    const maxOk =
      company.preferredContractMax === null || oppVal <= company.preferredContractMax * 2;
    if (minOk && maxOk) {
      score += 12;
      valueAligned = true;
      matchedSignals.push(
        `Budget fit (${opportunity.contractCurrency ?? ""} ${oppVal.toLocaleString()})`
      );
    } else {
      valueTooSmallOrLarge = true;
      gapSignals.push(
        `Contract value (${opportunity.contractCurrency ?? ""} ${oppVal.toLocaleString()}) sits outside preferred target range`
      );
    }
  } else {
    score += 5; // Neutral when budget not disclosed or cross-currency
  }

  // 5. Geographic & Language & Capacity Alignment (up to 13 pts)
  const companyCountry = company.registrationCountry ?? company.hqCountry;
  const sameCountry = countriesMatch(companyCountry, opportunity.country);
  const inGeoCoverage = company.geographicCoverage.some(
    (geo) =>
      countriesMatch(geo, opportunity.country) ||
      /global|international|worldwide|remote/i.test(geo)
  );
  const languageOk =
    !opportunity.language ||
    profile.verifiedLanguages.some(
      (l) => l.toLowerCase() === opportunity.language?.toLowerCase()
    );

  if (sameCountry || opportunity.internationalEligible === true || inGeoCoverage) {
    score += 8;
    if (sameCountry) {
      matchedSignals.push(`Domestic country match (${opportunity.country})`);
    } else if (opportunity.internationalEligible === true) {
      matchedSignals.push("Open to international bidders");
    }
  }

  if (languageOk) {
    score += 5;
  } else if (opportunity.language) {
    gapSignals.push(
      `Notice language (${opportunity.language}) not listed in verified company languages`
    );
  }

  if (!company.deliveryCapacity) {
    gapSignals.push("Delivery capacity not specified on Company Profile");
  }

  const scopeType =
    opportunity.procurementScopeType ??
    classifyOpportunityTaxonomy({
      sourceId: opportunity.sourceId,
      title: opportunity.title,
      description: opportunity.description,
      serviceCategory: opportunity.serviceCategory,
      cpvCodes: opportunity.cpvCodes,
      sourceMetadata: opportunity.sourceMetadata,
    }).procurementScopeType;

  if (scopeType === "individual_consultant") {
    score = Math.max(0, score - 15);
    gapSignals.push(
      "Individual Consultant Selection (INDV): buyer evaluates an individual specialist rather than a company"
    );
  } else if (scopeType === "software_license" || scopeType === "hardware_purchase") {
    score = Math.max(0, score - 12);
    gapSignals.push(
      scopeType === "software_license"
        ? "Software license/reseller procurement (outside custom software engineering)"
        : "Physical hardware/equipment purchase (outside digital/software services)"
    );
  }

  const relevanceScore = Math.max(0, Math.min(100, Math.round(score)));
  const relevanceTier: "high" | "moderate" | "low" =
    relevanceScore >= 65 ? "high" : relevanceScore >= 40 ? "moderate" : "low";

  // Separate Eligibility Evaluation (conservative & truthful)
  let eligibilityStatus: EligibilityMatchStatus = "needs_verification";
  let eligibilitySummary =
    "Eligibility restrictions require manual verification against full buyer tender documents.";

  if (opportunity.isExpired) {
    eligibilityStatus = "likely_ineligible";
    eligibilitySummary = "Submission deadline has already passed.";
    gapSignals.unshift("Deadline expired");
  } else if (scopeType === "individual_consultant") {
    eligibilityStatus = "likely_ineligible";
    eligibilitySummary =
      "Restricted to an Individual Consultant (INDV); corporate firms are typically ineligible to substitute firm track record.";
  } else if (opportunity.internationalEligible === false && !sameCountry) {
    eligibilityStatus = "likely_ineligible";
    eligibilitySummary = `Restricted to domestic/local bidders (${opportunity.country ?? "buyer jurisdiction"}), while company registration is ${companyCountry ?? "outside buyer country"}.`;
    gapSignals.unshift(`Local registration restriction (${opportunity.country ?? "domestic only"})`);
  } else if (!languageOk && opportunity.language) {
    eligibilityStatus = "needs_verification";
    eligibilitySummary = `Notice published in ${opportunity.language}; verify tender submission language requirements.`;
  } else if (
    opportunity.internationalEligible === true ||
    sameCountry ||
    (opportunity.sourceId === "uk_contracts_finder" && sameCountry)
  ) {
    if ((bundle?.documents.length ?? 0) > 0 && profile.verifiedLanguages.length > 0) {
      eligibilityStatus = "likely_eligible";
      eligibilitySummary = sameCountry
        ? `Matches registered country (${companyCountry}) and ${profile.verifiedLanguages.join(", ")} language profile; confirm notice-specific mandatory rules before submitting.`
        : "Source allows international participation and matches verified working languages; verify specific buyer mandatory docs.";
    } else {
      eligibilityStatus = "needs_verification";
      eligibilitySummary =
        "Geographic posture appears compatible, but supporting compliance documents remain unverified/missing.";
    }
  }

  // Separate Win Probability Band (grounded ONLY in real Company DNA evidence)
  let winProbabilityBand: WinProbabilityBand = "unknown";
  let winProbabilityRationale =
    "Insufficient capability or experience alignment to project competitive strength.";

  if (eligibilityStatus === "likely_ineligible") {
    winProbabilityBand = "stretch";
    winProbabilityRationale =
      "Eligibility barriers or an expired deadline block pursuit unless buyer rules permit a waiver.";
  } else if (
    relevanceScore >= 68 &&
    (bundle?.experience.length ?? 0) > 0 &&
    profile.verifiedReferencesCount > 0 &&
    !valueTooSmallOrLarge
  ) {
    winProbabilityBand = "strong";
    winProbabilityRationale = `Strong capability overlap (${matchedSignals.length} verified signals), saved prior delivery experience, and client reference readiness.`;
  } else if (relevanceScore >= 45 && (matchedServices.length > 0 || matchedSkills.length > 0)) {
    winProbabilityBand = "moderate";
    winProbabilityRationale = valueAligned
      ? "Relevant service/tech alignment and compatible contract budget; strengthen competitiveness by adding domain-specific case studies."
      : "Core service or technical skill overlap detected; confirm sector credentials and pricing fit in full notice documents.";
  } else {
    winProbabilityBand = "stretch";
    winProbabilityRationale =
      "Limited direct service, technology, or past-experience overlap in Company DNA.";
  }

  return {
    relevanceScore,
    relevanceTier,
    eligibilityStatus,
    eligibilitySummary,
    winProbabilityBand,
    winProbabilityRationale,
    matchedSignals: Array.from(new Set(matchedSignals)),
    gapSignals: Array.from(new Set(gapSignals)),
    profileConfigured: true,
  };
}
