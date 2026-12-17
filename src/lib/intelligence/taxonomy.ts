import { z } from "zod";

export const NORMALIZED_SERVICE_CATEGORIES = [
  "Software development",
  "Website development",
  "UI/UX design",
  "Branding",
  "Digital marketing",
  "IT consultancy",
  "Cybersecurity",
  "Cloud infrastructure",
  "Data and analytics",
  "Research and consulting",
  "Other industries",
] as const;

export type NormalizedServiceCategory =
  (typeof NORMALIZED_SERVICE_CATEGORIES)[number];

export const NormalizedServiceCategorySchema = z.enum(
  NORMALIZED_SERVICE_CATEGORIES
);

export type TaxonomyConfidence = "high" | "medium" | "low";

export interface TaxonomyClassificationInput {
  sourceId?: string;
  title: string;
  description?: string | null;
  serviceCategory?: string | null;
  cpvCodes?: readonly string[] | null;
  sourceMetadata?: Record<string, unknown> | null;
}

export interface TaxonomyClassificationResult {
  normalizedServiceCategory: NormalizedServiceCategory;
  procurementMethod: string | null;
  confidence: TaxonomyConfidence;
  signals: string[];
}

interface CategoryRule {
  category: NormalizedServiceCategory;
  cpvPrefixes: string[];
  strongTerms: RegExp[];
  supportingTerms: RegExp[];
}

const OTHER_INDUSTRY_STRONG_PATTERNS: RegExp[] = [
  /\b(road|highway|bridge|asphalt|paving|drainage|sewerage|culvert|irrigation|dam|reservoir|wastewater|water supply network|substation|transmission line|switchgear|transformer)\b/i,
  /\b(civil works|building construction|refurbishment work|roofing|plumbing|hvac|district[- ]heating|construction of|rehabilitation of|rail infrastructure|topographical surveyor|engineering surveyor|gnss equipment|total stations)\b/i,
  /\b(medical consumables|pharmaceutical|hospital equipment|ambulance|laboratory reagents|surgical|dental)\b/i,
  /\b(motor vehicles|flatbed trucks|vans|armoured|weapon carriers|tractors|excavator|fuel supply|diesel|lubricants)\b/i,
  /\b(catering services|school meals|cleaning services|grounds maintenance|horticultural|janitorial|waste collection|office furniture|uniforms)\b/i,
];

const OTHER_INDUSTRY_CPV_PREFIXES = [
  "03", "09", "14", "15", "16", "18", "19", "22", "24", "31", "33", "34",
  "35", "37", "38", "39", "42", "43", "44", "45", "50", "51", "55", "60",
  "63", "65", "70", "71", "77", "80", "85", "90", "92", "98",
];

const CATEGORY_RULES: CategoryRule[] = [
  {
    category: "Website development",
    cpvPrefixes: ["72413", "7242", "7221224", "722124", "7241"],
    strongTerms: [
      /\b(website redesign|web redesign|new website|corporate website|public website|website development|web portal|content management system|web cms|headless cms|cms website|drupal|wordpress|joomla|webflow|landing page|microsite)\b/i,
    ],
    supportingTerms: [
      /\b(website|web-based platform|web design|wcag|responsive web|web accessibility|seo-ready site)\b/i,
    ],
  },
  {
    category: "UI/UX design",
    cpvPrefixes: ["7221298", "798225"],
    strongTerms: [
      /\b(ui\/ux|ux\/ui|user experience|user interface|interaction design|wireframe|prototype|design system|usability testing|user research|figma)\b/i,
    ],
    supportingTerms: [
      /\b(human-centered design|customer journey|accessibility audit|wcag 2\.[12]|prototyping)\b/i,
    ],
  },
  {
    category: "Branding",
    cpvPrefixes: ["79341", "79822"],
    strongTerms: [
      /\b(brand identity|visual identity|rebranding|brand guidelines|brand strategy|logo design|corporate identity|brand refresh|brand book|style guide)\b/i,
    ],
    supportingTerms: [
      /\b(branding|graphic design|creative identity|naming and identity|brand positioning)\b/i,
    ],
  },
  {
    category: "Cybersecurity",
    cpvPrefixes: ["7221273", "728", "7971", "4873"],
    strongTerms: [
      /\b(cybersecurity|cyber security|penetration testing|pen test|vulnerability assessment|siem|soc operations|zero trust|iso 27001|information security|infosec|threat intelligence|ransomware|firewall management)\b/i,
    ],
    supportingTerms: [
      /\b(security audit|iam|identity and access|data protection|gdpr compliance|encryption)\b/i,
    ],
  },
  {
    category: "Cloud infrastructure",
    cpvPrefixes: ["72317", "72514", "4882", "72318"],
    strongTerms: [
      /\b(cloud migration|cloud infrastructure|cloud hosting|aws|amazon web services|microsoft azure|google cloud|gcp|kubernetes|terraform|devops|ci\/cd|saas hosting|iaas|paas|managed hosting|cloud architecture)\b/i,
    ],
    supportingTerms: [
      /\b(cloud|virtualization|server infrastructure|data center|backup and disaster recovery)\b/i,
    ],
  },
  {
    category: "Data and analytics",
    cpvPrefixes: ["7231", "7232", "486", "722126", "7933"],
    strongTerms: [
      /\b(data warehouse|business intelligence|power bi|tableau|data pipeline|etl|data analytics|data platform|machine learning|artificial intelligence|llm|predictive analytics|big data|dashboarding)\b/i,
    ],
    supportingTerms: [
      /\b(data science|data governance|statistical database|open data portal|analytics|kpi dashboard)\b/i,
    ],
  },
  {
    category: "Digital marketing",
    cpvPrefixes: ["7934", "79342", "79343"],
    strongTerms: [
      /\b(digital marketing|seo|search engine optimization|sem|ppc|paid media|social media marketing|social media management|digital campaign|email marketing|media buying|public relations campaign|communications campaign)\b/i,
    ],
    supportingTerms: [
      /\b(marketing services|public relations|audience growth|analytics attribution|advertising campaign)\b/i,
    ],
  },
  {
    category: "Software development",
    cpvPrefixes: ["7221", "7223", "7226", "480", "482", "483", "484", "485", "489"],
    strongTerms: [
      /\b(software development|application development|custom software|mobile app|ios and android|web application|full-stack|api integration|microservices|erp system|crm implementation|software engineering|next\.js|react|node\.js|python|saas platform)\b/i,
    ],
    supportingTerms: [
      /\b(software package|information system|digital platform|portal development|agile delivery|system integration|testing and qa)\b/i,
    ],
  },
  {
    category: "IT consultancy",
    cpvPrefixes: ["720", "721", "7222", "7224", "7225", "725", "726", "729"],
    strongTerms: [
      /\b(it consultancy|it consulting|information technology consultancy|digital transformation|enterprise architecture|it strategy|ict advisory|systems architecture|technical advisory|technical advisor|technical oversight|it assessment|cio advisory|it service management|itsm)\b/i,
    ],
    supportingTerms: [
      /\b(information systems|ict|computer-related|digitalization|technology roadmap|it support|managed it)\b/i,
    ],
  },
  {
    category: "Research and consulting",
    cpvPrefixes: ["731", "732", "733", "7931", "7941", "7942"],
    strongTerms: [
      /\b(feasibility study|research study|baseline survey|monitoring and evaluation|impact evaluation|policy research|management consultancy|strategic advisory|market research|economic analysis|technical assistance)\b/i,
    ],
    supportingTerms: [
      /\b(consultancy services|consultant selection|advisory services|evaluation|study|institutional strengthening|capacity building)\b/i,
    ],
  },
];

function extractProcurementMethod(input: TaxonomyClassificationInput): string | null {
  const meta = input.sourceMetadata ?? {};
  const wbMethod =
    typeof meta.procurementMethodName === "string" && meta.procurementMethodName.trim()
      ? meta.procurementMethodName.trim()
      : null;
  const wbCode =
    typeof meta.procurementMethodCode === "string" && meta.procurementMethodCode.trim()
      ? meta.procurementMethodCode.trim()
      : null;
  const ukMethodRaw =
    typeof meta.rawProcurementMethod === "string" && meta.rawProcurementMethod.trim()
      ? meta.rawProcurementMethod.trim()
      : typeof meta.procurementMethod === "string" && meta.procurementMethod.trim()
        ? meta.procurementMethod.trim()
        : null;
  const ukMethod = ukMethodRaw;
  const noticeType =
    typeof meta.noticeType === "string" && meta.noticeType.trim()
      ? meta.noticeType.trim()
      : null;

  if (wbMethod) {
    const withCode = wbCode && !wbMethod.toLowerCase().includes(wbCode.toLowerCase())
      ? `${wbMethod} (${wbCode})`
      : wbMethod;
    return noticeType ? `${noticeType} · ${withCode}` : withCode;
  }

  if (ukMethod) {
    const normalized = ukMethod.charAt(0).toUpperCase() + ukMethod.slice(1);
    return `${normalized} tender`;
  }

  // Extract World Bank procurement method from legacy serviceCategory strings if sourceMetadata lacks it
  if (input.sourceId === "world_bank" && input.serviceCategory) {
    const raw = input.serviceCategory.trim();
    if (
      /Request for Bids|Request for Quotations|Individual Consultant|Quality And Cost|Least Cost|Direct Selection|Request for Proposals|General Procurement Notice|Consultant Qualification/i.test(
        raw
      )
    ) {
      return raw;
    }
  }

  return null;
}

export function classifyOpportunityTaxonomy(
  input: TaxonomyClassificationInput
): TaxonomyClassificationResult {
  const procurementMethod = extractProcurementMethod(input);
  const titleText = input.title ?? "";
  const descriptionText = input.description ?? "";
  const cpvs = (input.cpvCodes ?? []).map((c) => c.trim()).filter(Boolean);

  // Strip out World Bank notice/procurement-method noise before scoring sector keywords
  const filteredCategoryHint =
    input.sourceId === "world_bank" ? "" : (input.serviceCategory ?? "");

  const weightedTitle = titleText.toLowerCase();
  const fullText = `${titleText}\n${filteredCategoryHint}\n${descriptionText}`.toLowerCase();

  const signals: string[] = [];
  if (procurementMethod) {
    signals.push(`Procurement method separated: ${procurementMethod}`);
  }

  const scores = new Map<NormalizedServiceCategory, number>();
  for (const cat of NORMALIZED_SERVICE_CATEGORIES) {
    scores.set(cat, 0);
  }

  // Check strong "Other industries" CPV & text indicators first
  let otherPenalty = 0;
  for (const cpv of cpvs) {
    if (OTHER_INDUSTRY_CPV_PREFIXES.some((prefix) => cpv.startsWith(prefix))) {
      otherPenalty += 5;
      signals.push(`CPV ${cpv} maps to physical/non-digital sector`);
    }
  }
  for (const pattern of OTHER_INDUSTRY_STRONG_PATTERNS) {
    const mTitle = weightedTitle.match(pattern);
    if (mTitle) {
      otherPenalty += 6;
      signals.push(`Title non-digital sector signal: "${mTitle[0]}"`);
    } else {
      const mFull = fullText.match(pattern);
      if (mFull) {
        otherPenalty += 3;
      }
    }
  }

  for (const rule of CATEGORY_RULES) {
    let score = 0;

    for (const cpv of cpvs) {
      if (rule.cpvPrefixes.some((prefix) => cpv.startsWith(prefix))) {
        score += 7;
        signals.push(`CPV ${cpv} matched ${rule.category}`);
      }
    }

    for (const term of rule.strongTerms) {
      const tm = weightedTitle.match(term);
      if (tm) {
        score += 8;
        signals.push(`Title keyword "${tm[0]}" -> ${rule.category}`);
      } else {
        const fm = fullText.match(term);
        if (fm) {
          score += 5;
          signals.push(`Notice keyword "${fm[0]}" -> ${rule.category}`);
        }
      }
    }

    for (const term of rule.supportingTerms) {
      const tm = weightedTitle.match(term);
      if (tm) {
        score += 4;
      } else if (term.test(fullText)) {
        score += 2;
      }
    }

    scores.set(rule.category, score);
  }

  // Pick highest scoring digital / consulting category
  let bestCategory: NormalizedServiceCategory = "Other industries";
  let bestScore = 0;
  for (const rule of CATEGORY_RULES) {
    const s = scores.get(rule.category) ?? 0;
    if (s > bestScore) {
      bestScore = s;
      bestCategory = rule.category;
    }
  }

  // Prevent physical/surveying/engineering works from being misclassified via secondary software CPVs
  if (
    bestCategory === "Research and consulting" &&
    otherPenalty >= 6 &&
    bestScore < 10
  ) {
    bestCategory = "Other industries";
    signals.push("Physical engineering/works signals outweigh generic consultancy terms");
  } else if (otherPenalty >= 20 && otherPenalty >= bestScore * 2) {
    bestCategory = "Other industries";
    signals.push("Physical/engineering sector indicators strongly outweigh incidental software/IT tags");
  } else if (otherPenalty >= 10 && bestScore < 8) {
    bestCategory = "Other industries";
    signals.push("Classified as Other industries due to dominant physical/non-digital scope");
  } else if (bestScore < 3) {
    bestCategory = "Other industries";
    signals.push("No clear digital, IT, branding, or research-consulting indicators found");
  }

  let confidence: TaxonomyConfidence = "low";
  if (bestCategory === "Other industries") {
    confidence = otherPenalty >= 6 ? "high" : "medium";
  } else if (bestScore >= 8) {
    confidence = "high";
  } else if (bestScore >= 5) {
    confidence = "medium";
  }

  return {
    normalizedServiceCategory: bestCategory,
    procurementMethod,
    confidence,
    signals: Array.from(new Set(signals)).slice(0, 6),
  };
}
