import type { CompanyProfileContext } from "../company-context";
import type { CompanyWorkspaceBundle } from "../company-dna-types";

export type StandardKind =
  | "accredited_certification"
  | "operational_framework"
  | "technical_compliance_practice";

export interface StandardRegistryEntry {
  id: string;
  label: string;
  kind: StandardKind;
  matchPattern: RegExp;
  frameworkEvidencePattern?: RegExp;
}

export interface StandardMatchOutcome {
  entryId: string;
  label: string;
  kind: StandardKind;
  status: "matched" | "missing_info";
  logicalOperator?: "SINGLE" | "OR";
  missingInformation: string | null;
  recommendedAction: string;
}

const STANDARDS_REGISTRY: StandardRegistryEntry[] = [
  {
    id: "iso_27001",
    label: "ISO 27001",
    kind: "accredited_certification",
    matchPattern: /\biso(?:\/iec)?\s*27001\b/i,
  },
  {
    id: "iso_9001",
    label: "ISO 9001",
    kind: "accredited_certification",
    matchPattern: /\biso\s*9001\b/i,
  },
  {
    id: "soc2",
    label: "SOC 2",
    kind: "accredited_certification",
    matchPattern: /\bsoc\s*2(?:\s+type\s*(?:1|2|i|ii))?\b/i,
  },
  {
    id: "fedramp",
    label: "FedRAMP",
    kind: "accredited_certification",
    matchPattern: /\bfedramp\b/i,
  },
  {
    id: "pci_dss",
    label: "PCI DSS",
    kind: "accredited_certification",
    matchPattern: /\bpci[\s-]*dss\b/i,
  },
  {
    id: "hipaa",
    label: "HIPAA",
    kind: "accredited_certification",
    matchPattern: /\bhipaa\b/i,
  },
  {
    id: "cyber_essentials",
    label: "Cyber Essentials",
    kind: "accredited_certification",
    matchPattern: /\bcyber\s+essentials(?:\s+plus)?\b/i,
  },
  {
    id: "sec_ops_personal",
    label: "Security Practitioner Cert (CISSP/CISM/CEH/OSCP/Security+)",
    kind: "accredited_certification",
    matchPattern: /\b(cissp|cism|ceh|oscp|comptia\s+security\+|microsoft\s+365\s+certified|google\s+workspace\s+administrator)\b/i,
  },
  {
    id: "wb_esf_ifc",
    label: "World Bank ESF / IFC Performance Standards",
    kind: "operational_framework",
    matchPattern:
      /\b(world\s+bank\s+(?:environmental\s+and\s+social\s+framework|esf|procurement\s+regulations)|environmental\s+and\s+social\s+framework\s*\(?esf\)?|cadre\s+environnemental\s+et\s+social(?:\s*\(?ces\)?)?|standards?\s+internationaux\s*\(?banque\s+mondiale|ifc\s+performance\s+standards|\bess\s*[1-9]\b|\bnes\s*(?:n\s*°?\s*)?[1-9]\b|\bnorme\s+environnementale\s+et\s+sociale\b|\bpges(?:-e)?\b|\bsst\b|\bvbg\b)/i,
    frameworkEvidencePattern:
      /\b(environmental|social|safeguard|resettlement|par\b|esf|ces|nes|pges|sst|multilateral|world\s+bank|banque\s+mondiale|ifc|ppp|feasibility|supervision|waterway|infrastructure|governance)\b/i,
  },
  {
    id: "iho_standards",
    label: "IHO Hydrographic Standards",
    kind: "operational_framework",
    matchPattern: /\biho\s+(?:standards?|s-?\d+)\b|\biho\b[^.\n]{0,40}\bstandards?\b/i,
    frameworkEvidencePattern: /\b(hydrographic|ienc|bathymetric|waterway|ais|vtms|ris|maritime|gis)\b/i,
  },
  {
    id: "wcag_ada",
    label: "WCAG / ADA Digital Accessibility",
    kind: "technical_compliance_practice",
    matchPattern: /\b(wcag(?:\s*2\.[012])?(?:\s*a{1,3})?|ada\s+compliance|accessible\s+design|compliant\s+with\s+ada|section\s*508|aoda)\b/i,
    frameworkEvidencePattern: /\b(wcag|accessib|ada|section\s*508|aoda)\b/i,
  },
  {
    id: "gdpr_nist",
    label: "GDPR / NIST CSF Practice",
    kind: "technical_compliance_practice",
    matchPattern: /\b(gdpr|nist\s*csf)\b/i,
    frameworkEvidencePattern: /\b(gdpr|nist|iso\s*27001|cybersecurity|security|data\s+protection)\b/i,
  },
];

const STRICT_CERTIFICATE_MANDATE_PATTERN =
  /\b(hold\s+(?:a\s+)?(?:valid|current)\s+(?:certificate|certification|accreditation)|certified\s+(?:to|under|by)\b|independently\s+(?:audited|certified)|attach\s+(?:a\s+)?(?:copy\s+of\s+)?(?:certificate|accreditation)|must\s+(?:be|hold)\s+(?:iso|soc\s*2|fedramp|pci|cyber\s+essentials)|certificat(?:ion)?\s+(?:exig[ée]e?|requise?|obligatoire))\b/i;

const KNOWLEDGE_OR_APPLICATION_PATTERN =
  /\b(knowledge\s+of|familiarity\s+with|experience\s+(?:working\s+)?(?:under|with|in\s+applying)|applying|in\s+accordance\s+with|compliant\s+with|aligned\s+with|connaissance|ma[îi]trise|conform[ée]ment\s+[àa]|en\s+application\s+de)\b/i;

function splitOrAlternativesForStandards(text: string): string[] {
  const parts = text
    .split(/\s+\bor\b\s+|\s+\bou\b\s+|\s*\/\s*(?=[A-Z0-9])/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 3);
  return parts.length > 1 ? parts : [text];
}

function buildCapabilityCorpus(
  profile: CompanyProfileContext,
  bundle?: CompanyWorkspaceBundle | null
): string {
  const expParts = (bundle?.experience ?? []).flatMap((e) => [
    e.projectTitle,
    e.sector ?? "",
    e.industry ?? "",
    e.summary ?? "",
    ...e.servicesDelivered,
    ...e.technologies,
  ]);
  return [
    ...profile.verifiedCertifications,
    ...profile.verifiedCapabilities,
    ...(profile.industriesServed ?? []),
    ...expParts,
  ]
    .join(" ")
    .toLowerCase();
}

function matchesAccreditedCert(
  branchText: string,
  verifiedCertifications: readonly string[]
): string | null {
  const bLower = branchText.toLowerCase();
  const verifiedLower = verifiedCertifications.map((c) => c.trim().toLowerCase()).filter(Boolean);
  for (const cert of verifiedLower) {
    if (bLower.includes(cert)) return cert;
  }
  for (const entry of STANDARDS_REGISTRY) {
    if (entry.matchPattern.test(branchText)) {
      const hit = verifiedLower.find((cert) => entry.matchPattern.test(cert));
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Evaluates a certification, framework knowledge, or technical compliance clause
 * against the structured Standards & Capability Registry.
 * Strictly preserves accredited certification gates without assuming unverified credentials.
 */
export function evaluateStandardOrCertificationRequirement(input: {
  combinedText: string;
  canonicalConcept?: string | null;
  profile: CompanyProfileContext;
  bundle?: CompanyWorkspaceBundle | null;
}): StandardMatchOutcome | null {
  const { combinedText, canonicalConcept, profile, bundle } = input;
  const branches = splitOrAlternativesForStandards(combinedText);
  const isOr = branches.length > 1;
  const strictCertMandate = STRICT_CERTIFICATE_MANDATE_PATTERN.test(combinedText);
  const isKnowledgeOnly =
    canonicalConcept === "framework_knowledge_experience" ||
    (KNOWLEDGE_OR_APPLICATION_PATTERN.test(combinedText) && !strictCertMandate);

  // 1. Check OR branches cleanly (e.g. "ISO 27001 or SOC 2 Type 2 or NIST CSF")
  if (isOr) {
    for (const branch of branches) {
      const certHit = matchesAccreditedCert(branch, profile.verifiedCertifications);
      if (certHit) {
        return {
          entryId: "or_branch_cert",
          label: certHit,
          kind: "accredited_certification",
          status: "matched",
          logicalOperator: "OR",
          missingInformation: null,
          recommendedAction: `Verified certification (${certHit}) satisfies OR alternative branch.`,
        };
      }
    }
  } else {
    const certHit = matchesAccreditedCert(combinedText, profile.verifiedCertifications);
    if (certHit) {
      return {
        entryId: "direct_cert",
        label: certHit,
        kind: "accredited_certification",
        status: "matched",
        logicalOperator: "SINGLE",
        missingInformation: null,
        recommendedAction: `Verified certification (${certHit}) satisfies requirement.`,
      };
    }
  }

  // 2. Match against Registry entries distinguishing accredited vs operational frameworks
  const capCorpus = buildCapabilityCorpus(profile, bundle);
  const matchedEntries = STANDARDS_REGISTRY.filter((entry) =>
    branches.some((b) => entry.matchPattern.test(b))
  );

  for (const entry of matchedEntries) {
    if (
      entry.kind === "operational_framework" ||
      (entry.kind === "technical_compliance_practice" && !strictCertMandate)
    ) {
      // Operational frameworks (WB ESF, IHO, WCAG design practice, GDPR) match ONLY when:
      // (a) NOT demanding an accredited third-party certificate, AND
      // (b) Firm holds real verified project experience / capability evidence for that framework domain.
      const allowExperienceMatch =
        entry.kind === "operational_framework"
          ? isKnowledgeOnly || !strictCertMandate
          : !strictCertMandate;

      if (
        allowExperienceMatch &&
        entry.frameworkEvidencePattern &&
        entry.frameworkEvidencePattern.test(capCorpus) &&
        profile.experienceCount >= 1
      ) {
        return {
          entryId: entry.id,
          label: entry.label,
          kind: entry.kind,
          status: "matched",
          logicalOperator: isOr ? "OR" : "SINGLE",
          missingInformation: null,
          recommendedAction: `Verified domain capability/experience supports ${entry.label} methodology (distinct from accredited third-party audit certificate).`,
        };
      }
    }
  }

  // 3. No verified certificate or domain evidence matched -> fail safely to missing_info
  if (matchedEntries.length > 0 || canonicalConcept === "accredited_certification") {
    const targetLabel = matchedEntries[0]?.label ?? "certification";
    return {
      entryId: matchedEntries[0]?.id ?? "unverified_certification",
      label: targetLabel,
      kind: matchedEntries[0]?.kind ?? "accredited_certification",
      status: "missing_info",
      logicalOperator: isOr ? "OR" : "SINGLE",
      missingInformation: `No matching independently verified ${targetLabel} credential or framework record found in Company Profile.`,
      recommendedAction:
        "Upload verified certificate or document relevant framework experience in Company Profile before bidding.",
    };
  }

  return null;
}
