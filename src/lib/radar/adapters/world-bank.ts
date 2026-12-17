import { classifyOpportunityTaxonomy } from "../../intelligence/taxonomy";
import { RateLimitedHttpClient } from "../http-client";
import {
  computeCanonicalGroupKey,
  detectEligibilitySignals,
  isDeadlineExpired,
  stripHtmlToCleanText,
} from "../normalize";
import type {
  NormalizedDiscoveredOpportunity,
  OpportunityDocumentLink,
  RadarAdapter,
  SourceFetchContext,
  SourceFetchPageResult,
} from "../types";
import { validateExternalHttpUrl } from "../url-safety";

const WORLD_BANK_ENDPOINT = "https://search.worldbank.org/api/v2/procnotices";
const ALLOWED_HOSTS = ["search.worldbank.org", "projects.worldbank.org"] as const;

export interface RawWorldBankNotice {
  id?: string;
  notice_type?: string;
  noticedate?: string;
  notice_lang_name?: string;
  notice_status?: string;
  submission_deadline_date?: string;
  submission_deadline_time?: string;
  project_ctry_name?: string;
  contact_ctry_name?: string;
  project_id?: string;
  project_name?: string;
  bid_reference_no?: string;
  bid_description?: string;
  procurement_group?: string;
  procurement_method_code?: string;
  procurement_method_name?: string;
  contact_address?: string;
  contact_email?: string;
  contact_name?: string;
  contact_organization?: string;
  contact_phone_no?: string;
  submission_date?: string;
  notice_text?: string;
}

interface RawWorldBankResponse {
  rows?: number;
  os?: string | number;
  page?: string | number;
  total?: string | number;
  procnotices?: RawWorldBankNotice[];
}

function parseWorldBankDate(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function extractUrlsFromText(text: string): OpportunityDocumentLink[] {
  const matches = text.match(/https?:\/\/[^\s<>"')]+/gi) ?? [];
  const seen = new Set<string>();
  const links: OpportunityDocumentLink[] = [];
  for (const raw of matches) {
    const clean = raw.replace(/[.,;]+$/, "");
    const safe = validateExternalHttpUrl(clean);
    if (!safe || seen.has(safe)) continue;
    try {
      const parsed = new URL(safe);
      // Skip bare organizational homepages (e.g. "Website: https://mf.rks-gov.net/")
      // and generic World Bank reference links that are not procurement attachments.
      if ((parsed.pathname === "/" || parsed.pathname === "") && !parsed.search) {
        continue;
      }
      if (parsed.hostname.endsWith("worldbank.org")) {
        continue;
      }
    } catch {
      continue;
    }
    seen.add(safe);
    links.push({
      id: `doc_${links.length + 1}`,
      title: safe.toLowerCase().includes(".pdf") ? "Tender PDF attachment" : "Referenced notice link",
      url: safe,
      documentType: safe.toLowerCase().includes(".pdf") ? "pdf" : "external_link",
      format: safe.toLowerCase().includes(".pdf") ? "application/pdf" : null,
      language: null,
    });
    if (links.length >= 6) break;
  }
  return links;
}

function combineWorldBankDeadline(
  dateIsoRaw: string | undefined,
  timeRaw: string | undefined,
  noticePlainText: string
): {
  deadlineAt: string | null;
  deadlineTimezone: string | null;
  deadlineDisplay: string | null;
} {
  if (!dateIsoRaw || !dateIsoRaw.trim()) {
    return { deadlineAt: null, deadlineTimezone: null, deadlineDisplay: null };
  }

  const parsedMs = Date.parse(dateIsoRaw.trim());
  if (Number.isNaN(parsedMs)) {
    return { deadlineAt: null, deadlineTimezone: null, deadlineDisplay: null };
  }

  const datePart = new Date(parsedMs).toISOString().slice(0, 10);
  const cleanTime = timeRaw?.trim() || null;

  // Check if the notice text explicitly names a standard timezone
  const tzMatch = noticePlainText.match(
    /\b(UTC|GMT|CET|CEST|EST|EDT|PST|PDT|EAT|WAT|CAT|IST|SGT|JST|local time)\b/i
  );
  const timezone = tzMatch
    ? tzMatch[1].toLowerCase() === "local time"
      ? "Buyer local time (timezone unspecified)"
      : tzMatch[1].toUpperCase()
    : null;

  let deadlineIso = new Date(parsedMs).toISOString();
  if (cleanTime && /^\d{1,2}:\d{2}/.test(cleanTime)) {
    const [hh, mm] = cleanTime.split(":");
    deadlineIso = `${datePart}T${hh.padStart(2, "0")}:${mm.slice(0, 2)}:00.000Z`;
  }

  const deadlineDisplay = [datePart, cleanTime, timezone ?? "Timezone not stated"]
    .filter(Boolean)
    .join(" · ");

  return {
    deadlineAt: deadlineIso,
    deadlineTimezone: timezone,
    deadlineDisplay,
  };
}

export function normalizeWorldBankNotice(
  raw: RawWorldBankNotice,
  now: Date = new Date()
): NormalizedDiscoveredOpportunity | null {
  const externalId = raw.id?.trim();
  if (!externalId) return null;

  const plainBody = stripHtmlToCleanText(raw.notice_text ?? "");
  const title =
    raw.bid_description?.trim() ||
    raw.project_name?.trim() ||
    `World Bank Notice ${externalId}`;

  const buyer =
    raw.contact_organization?.trim() ||
    raw.project_name?.trim() ||
    null;

  const descriptionParts = [
    raw.notice_type ? `Notice Type: ${raw.notice_type}` : null,
    raw.project_name ? `Project: ${raw.project_name} (${raw.project_id ?? "N/A"})` : null,
    raw.procurement_method_name
      ? `Procurement Method: ${raw.procurement_method_name}`
      : null,
    raw.bid_description ? `Scope: ${raw.bid_description}` : null,
    plainBody ? `\n${plainBody}` : null,
  ].filter(Boolean);

  const description = descriptionParts.join("\n").trim() || title;
  const country =
    raw.project_ctry_name?.trim() || raw.contact_ctry_name?.trim() || null;

  const { deadlineAt, deadlineTimezone, deadlineDisplay } = combineWorldBankDeadline(
    raw.submission_deadline_date,
    raw.submission_deadline_time,
    plainBody
  );

  const eligibility = detectEligibilitySignals(description, {
    procurementMethod: raw.procurement_method_name ?? null,
  });

  const noticeUrl =
    validateExternalHttpUrl(
      `https://projects.worldbank.org/en/projects-operations/procurement-detail/${encodeURIComponent(
        externalId
      )}`
    ) ?? `https://projects.worldbank.org/en/projects-operations/procurement-detail/${externalId}`;

  const docs = extractUrlsFromText(plainBody);
  const serviceCategory =
    [raw.notice_type?.trim(), raw.procurement_method_name?.trim()]
      .filter(Boolean)
      .join(" · ") || null;

  const sourceMetadata: Record<string, unknown> = {
    noticeType: raw.notice_type ?? null,
    noticeStatus: raw.notice_status ?? null,
    projectId: raw.project_id ?? null,
    projectName: raw.project_name ?? null,
    procurementGroup: raw.procurement_group ?? null,
    procurementMethodCode: raw.procurement_method_code ?? null,
    procurementMethodName: raw.procurement_method_name ?? null,
    contactName: raw.contact_name ?? null,
    contactPhone: raw.contact_phone_no ?? null,
    contactAddress: raw.contact_address ?? null,
  };

  const taxonomy = classifyOpportunityTaxonomy({
    sourceId: "world_bank",
    title,
    description,
    serviceCategory,
    cpvCodes: [],
    sourceMetadata,
  });

  return {
    sourceId: "world_bank",
    externalId,
    externalReference: raw.bid_reference_no?.trim() || raw.project_id?.trim() || null,
    title,
    buyerOrganization: buyer,
    description,
    serviceCategory,
    normalizedServiceCategory: taxonomy.normalizedServiceCategory,
    procurementScopeType: taxonomy.procurementScopeType,
    procurementMethod: taxonomy.procurementMethod,
    taxonomyConfidence: taxonomy.confidence,
    taxonomySignals: taxonomy.signals,
    canonicalGroupKey: computeCanonicalGroupKey({
      sourceId: "world_bank",
      buyerOrganization: buyer,
      title,
    }),
    cpvCodes: [],
    country,
    deliveryLocation: country,
    language: raw.notice_lang_name?.trim() || null,
    publishedAt:
      parseWorldBankDate(raw.noticedate) ?? parseWorldBankDate(raw.submission_date),
    submissionDeadlineAt: deadlineAt,
    deadlineTimezone,
    deadlineDisplay,
    isExpired: isDeadlineExpired(deadlineAt, now),
    contractValueMin: null,
    contractValueMax: null,
    contractCurrency: null,
    eligibilityRestrictions: eligibility.restrictions,
    internationalEligible: eligibility.internationalEligible,
    noticeUrl,
    documents: docs,
    contactEmail: raw.contact_email?.trim() || null,
    submissionRoute: plainBody.toLowerCase().includes("email")
      ? "Email / Written submission (verify notice details)"
      : "Direct to borrower / agency contact",
    sourceMetadata,
  };
}

export function createWorldBankAdapter(
  httpClient: RateLimitedHttpClient = new RateLimitedHttpClient({
    minIntervalMs: 350,
    allowedHosts: ALLOWED_HOSTS,
  })
): RadarAdapter {
  return {
    id: "world_bank",
    name: "World Bank Procurement Notices",
    adapterKind: "world_bank_v2",

    async fetchBatch(ctx: SourceFetchContext): Promise<SourceFetchPageResult> {
      const pageSize = Math.min(Math.max(ctx.pageSize ?? 25, 1), 50);
      const maxPages = Math.min(Math.max(ctx.maxPages, 1), 4);
      const rawOffset = ctx.cursorState.nextOffset;
      const startOffset =
        typeof rawOffset === "number" &&
        Number.isInteger(rawOffset) &&
        rawOffset >= 0 &&
        rawOffset < 150
          ? rawOffset
          : 0;

      const items: NormalizedDiscoveredOpportunity[] = [];
      let pagesFetched = 0;
      let offset = startOffset;

      for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
        if (pageIndex > 0 && ctx.onPageCheckpoint) {
          await ctx.onPageCheckpoint(pageIndex);
        }
        const params = new URLSearchParams({
          format: "json",
          rows: String(pageSize),
          os: String(offset),
          srt: "noticedate",
          order: "desc",
          apilang: "en",
          notice_type_exact:
            "Request for Expression of Interest^Invitation for Bids^General Procurement Notice",
        });

        const payload = await httpClient.getJson<RawWorldBankResponse>(
          `${WORLD_BANK_ENDPOINT}?${params.toString()}`
        );

        pagesFetched++;
        const rawList = Array.isArray(payload.procnotices)
          ? payload.procnotices
          : [];

        if (rawList.length === 0) {
          offset = 0;
          break;
        }

        for (const rawNotice of rawList) {
          const normalized = normalizeWorldBankNotice(rawNotice, ctx.now);
          if (normalized) {
            items.push(normalized);
          }
        }

        offset += rawList.length;
        const totalNum = Number(payload.total ?? "0");
        if (
          rawList.length < pageSize ||
          (Number.isFinite(totalNum) && offset >= totalNum) ||
          offset >= 150
        ) {
          // Wrap around cleanly after top 150 newest active notices so scheduled runs stay fresh
          offset = 0;
          break;
        }
      }

      return {
        items,
        nextCursorState: {
          nextOffset: offset >= 150 ? 0 : offset,
          lastFetchedAt: ctx.now.toISOString(),
        },
        pagesFetched,
      };
    },
  };
}
