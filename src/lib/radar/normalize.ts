import crypto from "node:crypto";
import type { NormalizedDiscoveredOpportunity } from "./types";

const ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&ldquo;": '"',
  "&rdquo;": '"',
  "&rsquo;": "'",
  "&lsquo;": "'",
  "&laquo;": "«",
  "&raquo;": "»",
  "&ndash;": "-",
  "&mdash;": "—",
  "&deg;": "°",
  "&hellip;": "...",
  "&euro;": "€",
  "&Ecirc;": "Ê",
  "&Acirc;": "Â",
  "&Ocirc;": "Ô",
  "&Ugrave;": "Ù",
  "&eacute;": "é",
  "&egrave;": "è",
  "&ecirc;": "ê",
  "&euml;": "ë",
  "&agrave;": "à",
  "&acirc;": "â",
  "&aacute;": "á",
  "&icirc;": "î",
  "&iuml;": "ï",
  "&iacute;": "í",
  "&ocirc;": "ô",
  "&oacute;": "ó",
  "&oelig;": "œ",
  "&ugrave;": "ù",
  "&ucirc;": "û",
  "&uuml;": "ü",
  "&uacute;": "ú",
  "&ccedil;": "ç",
  "&ntilde;": "ñ",
  "&Eacute;": "É",
  "&Egrave;": "È",
  "&Agrave;": "À",
  "&Ccedil;": "Ç",
};

export function decodeCommonHtmlEntities(input: string): string {
  if (!input || !input.includes("&")) return input;
  let text = input;
  for (let pass = 0; pass < 2 && text.includes("&"); pass++) {
    const next = text
      .replace(
        /&(nbsp|amp|lt|gt|quot|apos|ldquo|rdquo|rsquo|lsquo|laquo|raquo|ndash|mdash|deg|hellip|euro|eacute|egrave|ecirc|euml|agrave|acirc|aacute|icirc|iuml|iacute|ocirc|oacute|oelig|ugrave|ucirc|uuml|uacute|ccedil|ntilde|#39);/gi,
        (match) => ENTITY_MAP[match] ?? ENTITY_MAP[match.toLowerCase()] ?? match
      )
      .replace(/&#(\d+);/g, (_, code) => {
        const num = Number(code);
        return Number.isFinite(num) && num >= 32 && num <= 255
          ? String.fromCharCode(num)
          : " ";
      });
    if (next === text) break;
    text = next;
  }
  return text;
}

export function stripHtmlToCleanText(raw: string): string {
  if (!raw) return "";
  let text = raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<\/?(?:span|strong|b|em|i|u|s|a|small|sub|sup|code)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ");

  text = decodeCommonHtmlEntities(text);

  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

export function extractIsoTimezoneLabel(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (/Z$/i.test(trimmed)) return "UTC";
  const offsetMatch = trimmed.match(/([+-]\d{2}:\d{2})$/);
  return offsetMatch ? `UTC${offsetMatch[1]}` : null;
}

export function computeCanonicalGroupKey(params: {
  sourceId: string;
  buyerOrganization: string | null | undefined;
  title: string;
}): string | null {
  const buyerNorm = (params.buyerOrganization ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  if (!buyerNorm) return null;

  const titleNorm = params.title
    .toLowerCase()
    .replace(/\(\s*(?:updated|amended|corrigendum|revision)\s*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!titleNorm) return null;

  return `${params.sourceId}::${buyerNorm}::${titleNorm}`;
}

export function extractAmendmentNote(description: string): string | null {
  if (!description) return null;
  const noteMatch = description.match(
    /(?:^|\n)(NOTE:\s*This notice was updated on [^\n]{10,220})/i
  );
  if (noteMatch?.[1]) {
    return noteMatch[1].trim().slice(0, 220);
  }
  const amendMatch = description.match(
    /(?:^|\n)((?:Amendment|Corrigendum|Addendum|Extension notice)\s*[:\-–][^\n]{6,200})/i
  );
  if (amendMatch?.[1]) {
    return amendMatch[1].trim().slice(0, 220);
  }
  return null;
}

export function computeOpportunityContentHash(
  opp: Omit<NormalizedDiscoveredOpportunity, "isExpired">
): string {
  const canonical = JSON.stringify({
    sourceId: opp.sourceId,
    externalId: opp.externalId,
    title: opp.title,
    buyerOrganization: opp.buyerOrganization,
    description: opp.description.slice(0, 8000),
    submissionDeadlineAt: opp.submissionDeadlineAt,
    deadlineTimezone: opp.deadlineTimezone,
    deadlineDisplay: opp.deadlineDisplay,
    contractValueMin: opp.contractValueMin,
    contractValueMax: opp.contractValueMax,
    contractCurrency: opp.contractCurrency,
    eligibilityRestrictions: opp.eligibilityRestrictions,
    internationalEligible: opp.internationalEligible,
    documents: opp.documents.map((d) => ({ title: d.title, url: d.url })),
  });

  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function isDeadlineExpired(
  deadlineAt: string | null,
  now: Date = new Date()
): boolean {
  if (!deadlineAt) return false;
  const ms = Date.parse(deadlineAt);
  if (Number.isNaN(ms)) return false;
  return ms < now.getTime();
}

const RESTRICTIVE_PATTERNS: Array<{ pattern: RegExp; label: string; international: boolean | null }> = [
  {
    pattern: /\b(national competitive bidding|open to national bidders only|domestic bidders only|must be registered in (the )?[a-z]+)\b/i,
    label: "Restricted to domestic / locally registered suppliers",
    international: false,
  },
  {
    pattern: /\b(uk registered|based in the uk only|uk-based suppliers only)\b/i,
    label: "Restricted to UK-registered suppliers",
    international: false,
  },
  {
    pattern: /\b(international competitive bidding|open to international|eligible source countries|worldwide suppliers|bidders from all eligible)\b/i,
    label: "Open to international / eligible member-country bidders",
    international: true,
  },
];

export function detectEligibilitySignals(
  text: string,
  extraFlags: { sme?: boolean; vcse?: boolean; procurementMethod?: string | null } = {}
): {
  restrictions: string[];
  internationalEligible: boolean | null;
} {
  const restrictions: string[] = [];
  let internationalEligible: boolean | null = null;

  for (const item of RESTRICTIVE_PATTERNS) {
    if (item.pattern.test(text)) {
      restrictions.push(item.label);
      if (item.international === false) {
        internationalEligible = false;
      } else if (item.international === true && internationalEligible === null) {
        internationalEligible = true;
      }
    }
  }

  if (extraFlags.procurementMethod) {
    const pm = extraFlags.procurementMethod.toLowerCase();
    if (pm.includes("international competitive") || pm.includes("qcbs") || pm.includes("ics")) {
      if (internationalEligible === null) internationalEligible = true;
      restrictions.push(`World Bank procurement method: ${extraFlags.procurementMethod}`);
    } else if (pm.includes("national competitive")) {
      if (internationalEligible === null) internationalEligible = false;
      restrictions.push(`National competitive procedure: ${extraFlags.procurementMethod}`);
    }
  }

  if (extraFlags.sme) {
    restrictions.push("Suitable for SMEs (flagged by buyer)");
  }
  if (extraFlags.vcse) {
    restrictions.push("Suitable for VCSEs (flagged by buyer)");
  }

  return {
    restrictions: Array.from(new Set(restrictions)),
    internationalEligible,
  };
}
