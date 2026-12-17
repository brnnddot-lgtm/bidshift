import { classifyOpportunityTaxonomy } from "../../intelligence/taxonomy";
import { RateLimitedHttpClient } from "../http-client";
import {
  computeCanonicalGroupKey,
  detectEligibilitySignals,
  extractIsoTimezoneLabel,
  isDeadlineExpired,
} from "../normalize";
import type {
  NormalizedDiscoveredOpportunity,
  OpportunityDocumentLink,
  RadarAdapter,
  SourceFetchContext,
  SourceFetchPageResult,
} from "../types";
import { validateExternalHttpUrl } from "../url-safety";

const UK_CF_OCDS_ENDPOINT =
  "https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search";
const ALLOWED_HOSTS = ["www.contractsfinder.service.gov.uk"] as const;

export interface RawUkOcdsRelease {
  ocid?: string;
  id?: string;
  date?: string;
  tag?: string[];
  buyer?: {
    id?: string;
    name?: string;
  };
  tender?: {
    id?: string;
    title?: string;
    description?: string;
    datePublished?: string;
    status?: string;
    classification?: {
      scheme?: string;
      id?: string;
      description?: string;
    };
    additionalClassifications?: Array<{
      scheme?: string;
      id?: string;
      description?: string;
    }>;
    items?: Array<{
      id?: string;
      deliveryAddresses?: Array<{
        postalCode?: string;
        region?: string;
        countryName?: string;
        locality?: string;
      }>;
    }>;
    value?: {
      amount?: number;
      currency?: string;
    };
    minValue?: {
      amount?: number;
      currency?: string;
    };
    maxValue?: {
      amount?: number;
      currency?: string;
    };
    procurementMethod?: string;
    procurementMethodDetails?: string;
    tenderPeriod?: {
      startDate?: string;
      endDate?: string;
    };
    suitability?: {
      sme?: boolean;
      vcse?: boolean;
    };
    mainProcurementCategory?: string;
    documents?: Array<{
      id?: string;
      documentType?: string;
      description?: string;
      url?: string;
      format?: string;
      language?: string;
    }>;
  };
}

interface RawUkOcdsPackageResponse {
  releases?: RawUkOcdsRelease[];
  links?: {
    next?: string;
  };
}

function buildDeliveryLocation(release: RawUkOcdsRelease): {
  country: string;
  location: string;
} {
  const parts: string[] = [];
  let country = "United Kingdom";

  for (const item of release.tender?.items ?? []) {
    for (const addr of item.deliveryAddresses ?? []) {
      if (addr.countryName?.trim()) {
        country = addr.countryName.trim();
      }
      if (addr.region?.trim()) {
        parts.push(addr.region.trim());
      } else if (addr.locality?.trim()) {
        parts.push(addr.locality.trim());
      }
    }
  }

  const uniqueParts = Array.from(new Set(parts));
  const location =
    uniqueParts.length > 0 ? `${uniqueParts.join(", ")}, ${country}` : country;
  return { country, location };
}

function formatDeadlineDisplay(isoDate: string | null, tz: string | null): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const datePart = parsed.toISOString().slice(0, 10);
  const timePart = parsed.toISOString().slice(11, 16);
  return `${datePart} · ${timePart} ${tz ?? "UTC"}`;
}

export function normalizeUkContractsFinderRelease(
  raw: RawUkOcdsRelease,
  now: Date = new Date()
): NormalizedDiscoveredOpportunity | null {
  const ocid = raw.ocid?.trim();
  const tender = raw.tender;
  if (!ocid || !tender) return null;

  const title = tender.title?.trim() || `UK Contracts Finder ${ocid}`;
  const description = tender.description?.trim() || title;

  const docs: OpportunityDocumentLink[] = [];
  let primaryNoticeUrl: string | null = null;

  for (const doc of tender.documents ?? []) {
    const safeUrl = doc.url ? validateExternalHttpUrl(doc.url) : null;
    if (!safeUrl) continue;
    if (doc.documentType === "tenderNotice" && !primaryNoticeUrl) {
      primaryNoticeUrl = safeUrl;
    }
    docs.push({
      id: doc.id?.trim() || `doc_${docs.length + 1}`,
      title: doc.description?.trim() || doc.documentType?.trim() || "Notice document",
      url: safeUrl,
      documentType: doc.documentType?.trim() || null,
      format: doc.format?.trim() || null,
      language: doc.language?.trim() || "en",
    });
  }

  if (!primaryNoticeUrl && raw.id) {
    // Strip the trailing release revision suffix if UUID-rev pattern applies
    const noticeGuid = raw.id.replace(/-\d+$/, "");
    primaryNoticeUrl =
      validateExternalHttpUrl(
        `https://www.contractsfinder.service.gov.uk/Notice/${encodeURIComponent(
          noticeGuid
        )}`
      ) ?? null;
  }

  if (!primaryNoticeUrl) {
    primaryNoticeUrl = `https://www.contractsfinder.service.gov.uk/Published/OCDS/Record/${encodeURIComponent(
      ocid
    )}`;
  }

  const cpvSet = new Set<string>();
  const categories: string[] = [];
  if (tender.classification?.id) cpvSet.add(tender.classification.id);
  if (tender.classification?.description) {
    categories.push(tender.classification.description);
  }
  for (const add of tender.additionalClassifications ?? []) {
    if (add.id) cpvSet.add(add.id);
  }
  if (tender.mainProcurementCategory) {
    categories.push(tender.mainProcurementCategory);
  }

  const endDate = tender.tenderPeriod?.endDate?.trim() || null;
  const tz = extractIsoTimezoneLabel(endDate);
  const deadlineDisplay = formatDeadlineDisplay(endDate, tz);

  const minVal =
    typeof tender.minValue?.amount === "number"
      ? tender.minValue.amount
      : typeof tender.value?.amount === "number"
        ? tender.value.amount
        : null;
  const maxVal =
    typeof tender.maxValue?.amount === "number"
      ? tender.maxValue.amount
      : typeof tender.value?.amount === "number"
        ? tender.value.amount
        : null;
  const currency =
    tender.value?.currency?.trim() ||
    tender.maxValue?.currency?.trim() ||
    tender.minValue?.currency?.trim() ||
    null;

  const { country, location } = buildDeliveryLocation(raw);
  const eligibility = detectEligibilitySignals(`${title}\n${description}`, {
    sme: Boolean(tender.suitability?.sme),
    vcse: Boolean(tender.suitability?.vcse),
  });

  const publishedAt =
    tender.datePublished?.trim() || raw.date?.trim() || null;

  const serviceCategory = Array.from(new Set(categories)).join(" · ") || null;
  const cpvCodes = Array.from(cpvSet);
  const sourceMetadata: Record<string, unknown> = {
    ocid,
    releaseId: raw.id ?? null,
    tenderStatus: tender.status ?? null,
    procurementMethod: tender.procurementMethod ?? null,
    rawProcurementMethod: tender.procurementMethod ?? null,
    procurementMethodDetails: tender.procurementMethodDetails ?? null,
    smeSuitable: tender.suitability?.sme ?? null,
    vcseSuitable: tender.suitability?.vcse ?? null,
  };
  const taxonomy = classifyOpportunityTaxonomy({
    sourceId: "uk_contracts_finder",
    title,
    description,
    serviceCategory,
    cpvCodes,
    sourceMetadata,
  });

  return {
    sourceId: "uk_contracts_finder",
    externalId: ocid,
    externalReference: tender.id?.trim() || raw.id?.trim() || null,
    title,
    buyerOrganization: raw.buyer?.name?.trim() || null,
    description,
    serviceCategory,
    normalizedServiceCategory: taxonomy.normalizedServiceCategory,
    procurementScopeType: taxonomy.procurementScopeType,
    procurementMethod: taxonomy.procurementMethod,
    taxonomyConfidence: taxonomy.confidence,
    taxonomySignals: taxonomy.signals,
    canonicalGroupKey: computeCanonicalGroupKey({
      sourceId: "uk_contracts_finder",
      buyerOrganization: raw.buyer?.name?.trim() || null,
      title,
    }),
    cpvCodes,
    country,
    deliveryLocation: location,
    language: "English",
    publishedAt,
    submissionDeadlineAt: endDate,
    deadlineTimezone: tz,
    deadlineDisplay,
    isExpired: isDeadlineExpired(endDate, now),
    contractValueMin: minVal,
    contractValueMax: maxVal,
    contractCurrency: currency,
    eligibilityRestrictions: eligibility.restrictions,
    internationalEligible: eligibility.internationalEligible,
    noticeUrl: primaryNoticeUrl,
    documents: docs,
    contactEmail: null,
    submissionRoute:
      tender.procurementMethodDetails?.trim() ||
      "Buyer portal / Contracts Finder notice instructions",
    sourceMetadata,
  };
}

export function createUkContractsFinderAdapter(
  httpClient: RateLimitedHttpClient = new RateLimitedHttpClient({
    minIntervalMs: 400,
    allowedHosts: ALLOWED_HOSTS,
  })
): RadarAdapter {
  return {
    id: "uk_contracts_finder",
    name: "UK Contracts Finder (OCDS)",
    adapterKind: "uk_contracts_finder_ocds",

    async fetchBatch(ctx: SourceFetchContext): Promise<SourceFetchPageResult> {
      const limit = Math.min(Math.max(ctx.pageSize ?? 25, 1), 100);
      const maxPages = Math.min(Math.max(ctx.maxPages, 1), 4);

      const items: NormalizedDiscoveredOpportunity[] = [];
      let pagesFetched = 0;

      // Incremental lookback from lastSuccessAt minus 1 hour, else 14 days
      const lookbackMs = ctx.lastSuccessAt
        ? Math.max(Date.parse(ctx.lastSuccessAt) - 3600_000, ctx.now.getTime() - 14 * 86400_000)
        : ctx.now.getTime() - 14 * 86400_000;
      const publishedFrom = new Date(lookbackMs).toISOString().slice(0, 19);

      const fallbackUrl = `${UK_CF_OCDS_ENDPOINT}?stages=tender&publishedFrom=${encodeURIComponent(
        publishedFrom
      )}&limit=${limit}`;

      const rawCursorUrl =
        typeof ctx.cursorState.nextUrl === "string"
          ? validateExternalHttpUrl(ctx.cursorState.nextUrl)
          : null;
      const usingStoredCursor = Boolean(
        rawCursorUrl && new URL(rawCursorUrl).hostname === "www.contractsfinder.service.gov.uk"
      );

      let nextUrl = usingStoredCursor && rawCursorUrl ? rawCursorUrl : fallbackUrl;

      for (let i = 0; i < maxPages; i++) {
        if (i > 0 && ctx.onPageCheckpoint) {
          await ctx.onPageCheckpoint(i);
        }
        let pkg: RawUkOcdsPackageResponse;
        try {
          pkg = await httpClient.getJson<RawUkOcdsPackageResponse>(nextUrl);
        } catch (err) {
          if (i === 0 && usingStoredCursor && nextUrl !== fallbackUrl) {
            // Reset cleanly if upstream cursor token expired rather than failing permanently
            nextUrl = fallbackUrl;
            pkg = await httpClient.getJson<RawUkOcdsPackageResponse>(nextUrl);
          } else {
            throw err;
          }
        }
        pagesFetched++;

        const releases = Array.isArray(pkg.releases) ? pkg.releases : [];
        for (const release of releases) {
          const normalized = normalizeUkContractsFinderRelease(release, ctx.now);
          if (normalized) {
            items.push(normalized);
          }
        }

        const candidateNext = pkg.links?.next
          ? validateExternalHttpUrl(pkg.links.next)
          : null;
        if (!candidateNext || releases.length === 0) {
          nextUrl = "";
          break;
        }
        nextUrl = candidateNext;
      }

      return {
        items,
        nextCursorState: {
          nextUrl: nextUrl || null,
          lastFetchedAt: ctx.now.toISOString(),
        },
        pagesFetched,
      };
    },
  };
}
