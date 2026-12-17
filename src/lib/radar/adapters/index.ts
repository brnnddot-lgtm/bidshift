import type {
  RadarAdapter,
  RadarSourceId,
  SourceFeasibilityEntry,
} from "../types";
import { createUkContractsFinderAdapter } from "./uk-contracts-finder";
import { createWorldBankAdapter } from "./world-bank";

export const SOURCE_FEASIBILITY_CATALOG: readonly SourceFeasibilityEntry[] = [
  {
    id: "world_bank",
    name: "World Bank Procurement Notices",
    apiAvailable: "Yes (Public REST)",
    authRequirement: "None required for public Search API v2 (https://search.worldbank.org/api/v2/procnotices).",
    rateLimitNote: "Unrestricted public JSON API; adapter enforces >=350ms request spacing and retries.",
    paginationNote: "Offset pagination via rows + os, sortable by noticedate descending.",
    documentsAccessibility: "Full notice HTML in notice_text, borrower contact info, and embedded PDF/portal links.",
    internationalEligibility: "Explicitly international (ICB, RFB, REOI, QCBS across member borrower countries).",
    selectedForV1: true,
    rationale: "Selected (#1): Zero-auth JSON API returning rich international consulting, IT, and digital notices with open deadlines and buyer contacts.",
  },
  {
    id: "uk_contracts_finder",
    name: "UK Contracts Finder (OCDS)",
    apiAvailable: "Yes (Public REST)",
    authRequirement: "None required for OCDS Search endpoint (/Published/Notices/OCDS/Search); Open Government Licence v3.0.",
    rateLimitNote: "Public OCDS feed; adapter enforces >=400ms request spacing and incremental publishedFrom windows.",
    paginationNote: "Native cursor pagination via links.next and publishedFrom/publishedTo filters (limit up to 100).",
    documentsAccessibility: "Public OCDS tender.documents[] URLs plus direct notice HTML URLs.",
    internationalEligibility: "Mostly UK buyers with explicit SME/VCSE flags; international participation varies by tender and requires review unless stated.",
    selectedForV1: true,
    rationale: "Selected (#2): Structured OCDS English tenders with CPV classifications, GBP budgets, ISO UTC deadlines, and 96% active tender ratio in live probe.",
  },
  {
    id: "ted_europe",
    name: "TED Europa (API v3)",
    apiAvailable: "Yes (Public REST)",
    authRequirement: "None required for anonymous POST https://api.ted.europa.eu/v3/notices/search.",
    rateLimitNote: "Public search endpoint with field selection and active scope filters.",
    paginationNote: "PAGE_NUMBER and cursor pagination supported.",
    documentsAccessibility: "Multilingual PDF & eForms XML links across 24 EU languages.",
    internationalEligibility: "EU/EEA and GPA member opportunities; full descriptions frequently require parsing XML across multiple EU languages.",
    selectedForV1: false,
    rationale: "Deferred to Phase 3B: eForms field fragmentation across languages requires dedicated eForms XML parsing per notice.",
  },
  {
    id: "sam_gov",
    name: "SAM.gov Contract Opportunities",
    apiAvailable: "Yes (Registered Key Required)",
    authRequirement: "Mandatory api_key query param (returns HTTP 404 without key); entity role required for higher quota.",
    rateLimitNote: "10 requests/day for basic non-entity accounts; 1,000 requests/day for entity-registered accounts.",
    paginationNote: "limit up to 1,000 with postedFrom/postedTo MM/DD/YYYY windows <= 1 year.",
    documentsAccessibility: "Public descriptions/links available via API key; some attachments require SAM login.",
    internationalEligibility: "US Federal procurement; frequently requires SAM UEI/CAGE registration or US domestic set-asides.",
    selectedForV1: false,
    rationale: "Deferred: Strict 10/day unprivileged quota and mandatory SAM API key provisioning.",
  },
  {
    id: "ungm",
    name: "UN Global Marketplace (UNGM)",
    apiAvailable: "No Public Notice API",
    authRequirement: "Developer Center Notice API requires institutional partner/agency roles; Public/Notice is HTML-rendered.",
    rateLimitNote: "HTML portal only without formal UN agency API agreement.",
    paginationNote: "Browser UI pagination; only taxonomy lookup lists (/API/Countries, /API/UNSPSCs) are open.",
    documentsAccessibility: "Many agency tender dossiers require UNGM vendor login or agency e-tendering portals.",
    internationalEligibility: "International UN agency tenders worldwide.",
    selectedForV1: false,
    rationale: "Not selected: No open anonymous JSON notices API for external third-party platforms.",
  },
  {
    id: "adb",
    name: "Asian Development Bank (ADB)",
    apiAvailable: "No Public Notice API",
    authRequirement: "No public JSON REST API; /rss/procurement-notices.xml returned HTTP 404 and adb.org/node/28551 exposed no machine feed.",
    rateLimitNote: "Web portal search index is internal HTML/JS only.",
    paginationNote: "Web UI filtering on adb.org/projects/tenders.",
    documentsAccessibility: "Consultancy CMS/portal notices often require CMS registration.",
    internationalEligibility: "ADB member countries.",
    selectedForV1: false,
    rationale: "Not selected: No supported public REST/JSON tender API without fragile HTML scraping.",
  },
];

export function createRadarAdapters(): Record<RadarSourceId, RadarAdapter> {
  return {
    world_bank: createWorldBankAdapter(),
    uk_contracts_finder: createUkContractsFinderAdapter(),
  };
}

export function getRadarAdapter(sourceId: RadarSourceId): RadarAdapter {
  const all = createRadarAdapters();
  return all[sourceId];
}
