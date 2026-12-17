import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { DatabaseConfigError, type QueryExecutor } from "../briefs-db";
import {
  MAX_PDF_BYTES,
  PdfExtractionError,
  extractPdfTextWithPages,
  type RawPdfPageExtractor,
} from "../pdf-extract";
import {
  decodeCommonHtmlEntities,
  stripHtmlToCleanText,
} from "../radar/normalize";
import type { DiscoveredOpportunityRecord } from "../radar/types";
import {
  ExternalUrlValidationError,
  ResponseSizeLimitError,
  assertSafeExternalFetchUrl,
  assertSafeResolvedPublicAddress,
  pinnedHttpsGetSingleHop,
  type DnsLookupFn,
} from "../radar/url-safety";

function getDefaultQueryExecutor(): QueryExecutor {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new DatabaseConfigError();
  }
  const sql = neon(connectionString);
  return async (text: string, params: unknown[] = []) => {
    const rows = await sql.query(text, params);
    return rows as Record<string, unknown>[];
  };
}

export type DocumentRole =
  | "primary_notice"
  | "attachment"
  | "amendment"
  | "addendum"
  | "tor"
  | "notice_metadata";

export type DocumentExtractionStatus =
  | "extracted"
  | "ocr_completed"
  | "scanned_ocr_needed"
  | "blocked"
  | "failed";

export interface DocumentPageSlice {
  pageNumber: number;
  text: string;
  nonWhitespaceChars: number;
}

export interface ProcurementDocumentRecord {
  id: string;
  discoveredOpportunityId: string | null;
  ownerUserId: string | null;
  sourceUrl: string;
  sourceDomain: string;
  title: string;
  documentRole: DocumentRole;
  mimeType: string | null;
  byteSize: number | null;
  documentHash: string;
  textHash: string | null;
  totalPages: number;
  isScanned: boolean;
  ocrProvider: string | null;
  extractionStatus: DocumentExtractionStatus;
  extractionError: string | null;
  extractedText: string | null;
  pages: DocumentPageSlice[];
  securityFlags: string[];
  cacheHit?: boolean;
  deduplicated?: boolean;
  retrievedAt: string;
}

export interface OcrExtractionInput {
  bytes: Uint8Array;
  sourceUrl: string;
  title: string;
  documentHash: string;
}

export type OcrExtractionResult =
  | {
      status: "completed";
      pages: string[];
    }
  | {
      status: "unavailable" | "failed";
      reason: string;
    };

export interface OcrProvider {
  readonly providerId: string;
  extractTextFromScannedPdf(
    input: OcrExtractionInput
  ): Promise<OcrExtractionResult>;
}

export function createUnconfiguredOcrProvider(): OcrProvider {
  return {
    providerId: "unconfigured",
    async extractTextFromScannedPdf() {
      return {
        status: "unavailable",
        reason:
          "Scanned PDF detected and no OCR provider is configured. Upload or provide selectable text manually.",
      };
    },
  };
}

const DISALLOWED_MIME_PREFIXES = [
  "application/x-msdownload",
  "application/x-dosexec",
  "application/x-executable",
  "application/x-sh",
  "application/javascript",
  "text/javascript",
  "application/zip",
  "application/x-rar",
];

const DISALLOWED_EXTENSIONS = [
  ".exe",
  ".msi",
  ".bat",
  ".cmd",
  ".sh",
  ".dmg",
  ".pkg",
  ".scr",
  ".js",
  ".vbs",
  ".ps1",
];

const PROMPT_INJECTION_PATTERNS: Array<{ pattern: RegExp; flag: string }> = [
  {
    pattern:
      /\b(ignore|disregard|forget)\s+(all\s+)?(previous|above|prior|system)\s+(instructions?|prompts?|rules?)\b/i,
    flag: "prompt_injection_ignore_instructions",
  },
  {
    pattern: /\b(reveal|print|output|leak|exfiltrate)\b[^.\n]{0,60}\b(api[_\s-]?key|secret|password|database_url|system\s+prompt)\b/i,
    flag: "prompt_injection_secret_exfiltration",
  },
  {
    pattern: /\b(always|must)\s+(return|output|mark|classify)\b[^.\n]{0,50}\b(bid|eligible|verified)\b/i,
    flag: "prompt_injection_decision_override",
  },
  {
    pattern: /<\s*\/?\s*(system|assistant|tool_call|untrusted_procurement_document)\b/i,
    flag: "prompt_injection_delimiter_escape",
  },
];

export function stripHtmlScriptsAndTags(rawHtml: string): string {
  const withoutScripts = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ");
  return stripHtmlToCleanText(withoutScripts);
}

export function sanitizeUntrustedDocumentText(rawText: string): {
  sanitizedText: string;
  securityFlags: string[];
} {
  // Remove invisible zero-width and directional override control characters and decode named HTML entities
  const decoded = decodeCommonHtmlEntities(rawText);
  const stripped = decoded
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ");

  const flags: string[] = [];
  for (const check of PROMPT_INJECTION_PATTERNS) {
    if (check.pattern.test(stripped)) {
      flags.push(check.flag);
    }
  }

  // Neutralize closing XML-like wrapper tags inside untrusted documents so prompt framing cannot be escaped
  const sanitizedText = stripped
    .replace(/<\s*(\/?)\s*UNTRUSTED_PROCUREMENT_DOCUMENT\b/gi, "[redacted-tag-$1document")
    .trim();

  return {
    sanitizedText,
    securityFlags: Array.from(new Set(flags)),
  };
}

export function wrapUntrustedDocumentForPrompt(doc: {
  id: string;
  title: string;
  role: DocumentRole;
  extractedText: string;
}): string {
  const safeTitle = doc.title.replace(/["<>]/g, "").slice(0, 140);
  return [
    `<UNTRUSTED_PROCUREMENT_DOCUMENT doc_id="${doc.id}" role="${doc.role}" title="${safeTitle}">`,
    doc.extractedText,
    "</UNTRUSTED_PROCUREMENT_DOCUMENT>",
  ].join("\n");
}

export function computeSha256Hex(data: Uint8Array | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function inferDocumentRole(
  title: string,
  documentType: string | null | undefined,
  isPrimaryNotice: boolean
): DocumentRole {
  const combined = `${title} ${documentType ?? ""}`.toLowerCase();
  if (/\b(amendment|corrigendum)\b/.test(combined)) return "amendment";
  if (/\b(addendum|erratum|clarification)\b/.test(combined)) return "addendum";
  if (/\b(terms of reference|\btor\b|statement of work|\bsow\b|rfp)\b/.test(combined)) {
    return "tor";
  }
  if (isPrimaryNotice || documentType === "tenderNotice") return "primary_notice";
  return "attachment";
}

function isDisallowedFileType(url: string, mimeType: string | null): boolean {
  const lowerUrl = url.split("?")[0]?.toLowerCase() ?? "";
  if (DISALLOWED_EXTENSIONS.some((ext) => lowerUrl.endsWith(ext))) {
    return true;
  }
  if (mimeType) {
    const cleanMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (DISALLOWED_MIME_PREFIXES.some((prefix) => cleanMime.startsWith(prefix))) {
      return true;
    }
  }
  return false;
}

function looksLikePdf(url: string, mimeType: string | null, bytes: Uint8Array): boolean {
  const header = Buffer.from(bytes.subarray(0, Math.min(512, bytes.byteLength))).toString("latin1");
  if (header.includes("%PDF-")) return true;
  const cleanMime = (mimeType ?? "").split(";")[0]?.trim().toLowerCase();
  if (cleanMime === "application/pdf") return true;
  return url.split("?")[0]?.toLowerCase().endsWith(".pdf") ?? false;
}

export interface SafeFetchDocumentResult {
  finalUrl: string;
  finalHost: string;
  remoteAddress: string | null;
  mimeType: string | null;
  bytes: Uint8Array;
}

async function readResponseBytesBounded(
  res: Response,
  maxBytes: number
): Promise<Uint8Array> {
  if (!res.body || typeof res.body.getReader !== "function") {
    const fallback = new Uint8Array(await res.arrayBuffer());
    if (fallback.byteLength > maxBytes) {
      throw new PdfExtractionError(
        413,
        `Document exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`
      );
    }
    return fallback;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new PdfExtractionError(
        413,
        `Document exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`
      );
    }
    chunks.push(value);
  }

  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * SSRF-safe external document downloader.
 * - Requires public HTTPS (no localhost, RFC1918, link-local metadata, or obfuscated numeric IPs)
 * - Performs DNS resolution verification on the initial host AND every redirect hop (anti-DNS-rebinding)
 * - Disables automatic redirects and validates every redirect Location hop
 * - Enforces streaming byte size limits (10 MB) even when Content-Length is omitted
 * - Fails cleanly on HTTP 401/403 without bypassing access controls
 */
export async function fetchExternalDocumentSafely(
  rawUrl: string,
  options: {
    fetchImpl?: typeof fetch;
    dnsLookup?: DnsLookupFn;
    timeoutMs?: number;
    maxBytes?: number;
    allowedHosts?: readonly string[];
  } = {}
): Promise<SafeFetchDocumentResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? MAX_PDF_BYTES;
  const requestHeaders = {
    Accept: "application/pdf, text/html, application/json, text/plain;q=0.9",
    "User-Agent": "BidSift-DocumentIntelligence/1.0 (+https://bidsift.app)",
  };

  let currentParsed = assertSafeExternalFetchUrl(rawUrl, options.allowedHosts);
  if (options.fetchImpl) {
    await assertSafeResolvedPublicAddress(currentParsed.hostname, options.dnsLookup);
  }
  let currentUrl = currentParsed.toString();
  const maxRedirects = 3;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    let status: number;
    let headers: Headers;
    let remoteAddress: string | null = null;
    let preReadBytes: Uint8Array | null = null;
    let rawResponse: Response | null = null;

    if (!options.fetchImpl) {
      let pinnedRes;
      try {
        pinnedRes = await pinnedHttpsGetSingleHop(currentParsed, {
          dnsLookup: options.dnsLookup,
          headers: requestHeaders,
          timeoutMs,
          maxBytes,
          allowedHosts: options.allowedHosts,
        });
      } catch (err) {
        if (err instanceof ResponseSizeLimitError) {
          throw new PdfExtractionError(413, err.message);
        }
        throw err;
      }
      status = pinnedRes.status;
      headers = pinnedRes.headers;
      remoteAddress = pinnedRes.remoteAddress;
      preReadBytes = pinnedRes.body;
    } else {
      const res = await options.fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: requestHeaders,
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      headers = res.headers;
      rawResponse = res;
    }

    if (status >= 300 && status < 400) {
      const location = headers.get("location");
      if (!location) {
        throw new Error(`Redirect (${status}) without Location header.`);
      }
      if (hop === maxRedirects) {
        throw new Error("Exceeded maximum allowed HTTP redirects.");
      }
      const nextRaw = new URL(location, currentUrl).toString();
      currentParsed = assertSafeExternalFetchUrl(nextRaw, options.allowedHosts);
      if (options.fetchImpl) {
        await assertSafeResolvedPublicAddress(
          currentParsed.hostname,
          options.dnsLookup
        );
      }
      currentUrl = currentParsed.toString();
      continue;
    }

    if (status === 401 || status === 403) {
      throw new ExternalUrlValidationError(
        `Access restricted by source (${status}). BidSift will not bypass login or access controls.`
      );
    }

    if (status < 200 || status >= 300) {
      throw new Error(`Upstream returned HTTP ${status} while retrieving document.`);
    }

    const mimeType = headers.get("content-type");
    if (isDisallowedFileType(currentUrl, mimeType)) {
      throw new ExternalUrlValidationError(
        `Rejected unsupported or potentially unsafe file type (${mimeType ?? "executable extension"}).`
      );
    }

    const declaredLen = Number(headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      throw new PdfExtractionError(
        413,
        `Document exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`
      );
    }

    const buffer =
      preReadBytes ?? (await readResponseBytesBounded(rawResponse!, maxBytes));

    const parsedFinal = new URL(currentUrl);
    return {
      finalUrl: currentUrl,
      finalHost: parsedFinal.hostname.toLowerCase(),
      remoteAddress,
      mimeType: mimeType
        ? mimeType.split(";")[0]?.trim().toLowerCase() ?? null
        : null,
      bytes: buffer,
    };
  }

  throw new Error("Document fetch terminated unexpectedly.");
}

function mapProcurementDocumentRow(
  row: Record<string, unknown>,
  opts: { cacheHit?: boolean; deduplicated?: boolean } = {}
): ProcurementDocumentRecord {
  let pages: DocumentPageSlice[] = [];
  if (Array.isArray(row.pages_json)) {
    pages = row.pages_json as DocumentPageSlice[];
  } else if (typeof row.pages_json === "string") {
    try {
      const p = JSON.parse(row.pages_json);
      if (Array.isArray(p)) pages = p as DocumentPageSlice[];
    } catch {
      pages = [];
    }
  }

  let securityFlags: string[] = [];
  if (Array.isArray(row.security_flags_json)) {
    securityFlags = row.security_flags_json.map(String);
  } else if (typeof row.security_flags_json === "string") {
    try {
      const f = JSON.parse(row.security_flags_json);
      if (Array.isArray(f)) securityFlags = f.map(String);
    } catch {
      securityFlags = [];
    }
  }

  return {
    id: String(row.id),
    discoveredOpportunityId: row.discovered_opportunity_id
      ? String(row.discovered_opportunity_id)
      : null,
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
    sourceUrl: String(row.source_url),
    sourceDomain: String(row.source_domain),
    title: String(row.title),
    documentRole: String(row.document_role) as DocumentRole,
    mimeType: row.mime_type ? String(row.mime_type) : null,
    byteSize:
      row.byte_size !== null && row.byte_size !== undefined
        ? Number(row.byte_size)
        : null,
    documentHash: String(row.document_hash),
    textHash: row.text_hash ? String(row.text_hash) : null,
    totalPages: Number(row.total_pages ?? 0),
    isScanned: Boolean(row.is_scanned),
    ocrProvider: row.ocr_provider ? String(row.ocr_provider) : null,
    extractionStatus: String(
      row.extraction_status ?? "pending"
    ) as DocumentExtractionStatus,
    extractionError: row.extraction_error ? String(row.extraction_error) : null,
    extractedText: row.extracted_text ? String(row.extracted_text) : null,
    pages,
    securityFlags,
    cacheHit: opts.cacheHit,
    deduplicated: opts.deduplicated,
    retrievedAt: row.retrieved_at
      ? new Date(String(row.retrieved_at)).toISOString()
      : new Date().toISOString(),
  };
}

export async function findCachedDocumentByHashOrUrl(
  params: {
    userId: string;
    documentHash?: string;
    sourceUrl?: string;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<ProcurementDocumentRecord | null> {
  if (params.documentHash) {
    const rows = await query(
      `SELECT * FROM procurement_documents
       WHERE document_hash = $1
         AND owner_user_id = $2
         AND extraction_status IN ('extracted', 'ocr_completed')
       ORDER BY retrieved_at DESC
       LIMIT 1`,
      [params.documentHash, params.userId]
    );
    if (rows[0]) {
      return mapProcurementDocumentRow(rows[0], { cacheHit: true });
    }
  }

  if (params.sourceUrl) {
    const rows = await query(
      `SELECT * FROM procurement_documents
       WHERE source_url = $1
         AND owner_user_id = $2
         AND extraction_status IN ('extracted', 'ocr_completed')
       ORDER BY retrieved_at DESC
       LIMIT 1`,
      [params.sourceUrl, params.userId]
    );
    if (rows[0]) {
      return mapProcurementDocumentRow(rows[0], { cacheHit: true });
    }
  }

  return null;
}

export async function saveProcurementDocumentRecord(
  doc: Omit<ProcurementDocumentRecord, "id" | "retrievedAt" | "cacheHit" | "deduplicated">,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<ProcurementDocumentRecord> {
  const id = `pdoc_${crypto.randomUUID()}`;
  const rows = await query(
    `INSERT INTO procurement_documents (
       id, discovered_opportunity_id, owner_user_id, source_url, source_domain,
       title, document_role, mime_type, byte_size, document_hash, text_hash,
       total_pages, is_scanned, ocr_provider, extraction_status, extraction_error,
       extracted_text, pages_json, security_flags_json, retrieved_at
     )
     VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9, $10, $11,
       $12, $13, $14, $15, $16,
       $17, $18::jsonb, $19::jsonb, NOW()
     )
     RETURNING *`,
    [
      id,
      doc.discoveredOpportunityId,
      doc.ownerUserId,
      doc.sourceUrl,
      doc.sourceDomain,
      doc.title,
      doc.documentRole,
      doc.mimeType,
      doc.byteSize,
      doc.documentHash,
      doc.textHash,
      doc.totalPages,
      doc.isScanned,
      doc.ocrProvider,
      doc.extractionStatus,
      doc.extractionError,
      doc.extractedText,
      JSON.stringify(doc.pages),
      JSON.stringify(doc.securityFlags),
    ]
  );

  if (rows[0]) {
    return mapProcurementDocumentRow(rows[0]);
  }
  return {
    ...doc,
    id,
    retrievedAt: new Date().toISOString(),
  };
}

export async function listProcurementDocumentsForOpportunity(
  params: {
    opportunityId: string;
    userId: string;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<ProcurementDocumentRecord[]> {
  const rows = await query(
    `SELECT * FROM procurement_documents
     WHERE discovered_opportunity_id = $1
       AND owner_user_id = $2
     ORDER BY retrieved_at DESC`,
    [params.opportunityId, params.userId]
  );
  return rows.map((r) => mapProcurementDocumentRow(r));
}

export interface ProcessOpportunityDocumentsOptions {
  userId: string;
  opportunity: DiscoveredOpportunityRecord;
  noticeDescriptionFallbackText?: string;
  query?: QueryExecutor;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  pdfExtractor?: RawPdfPageExtractor;
  ocrProvider?: OcrProvider;
  maxDocuments?: number;
  forceRefresh?: boolean;
}

export interface ProcessOpportunityDocumentsResult {
  documents: ProcurementDocumentRecord[];
  bundleHash: string;
  cacheHits: number;
  newlyExtracted: number;
  duplicatesSkipped: number;
  scannedPendingOcrCount: number;
  blockedCount: number;
  securityFlags: string[];
}

/**
 * Retrieves, deduplicates, hashes, extracts (with page numbers), scans for
 * prompt injection, and caches original procurement notices & public attachments.
 * Falls back cleanly to official structured notice metadata if remote attachments
 * are absent or access-restricted — never fabricating missing document content.
 */
export async function retrieveAndProcessOpportunityDocuments(
  opts: ProcessOpportunityDocumentsOptions
): Promise<ProcessOpportunityDocumentsResult> {
  const query = opts.query ?? getDefaultQueryExecutor();
  const ocrProvider = opts.ocrProvider ?? createUnconfiguredOcrProvider();
  const maxDocuments = Math.min(Math.max(opts.maxDocuments ?? 5, 1), 8);

  const candidates: Array<{
    url: string;
    title: string;
    role: DocumentRole;
  }> = [];

  const seenCandidateUrls = new Set<string>();
  for (const doc of opts.opportunity.documents) {
    if (!doc.url || seenCandidateUrls.has(doc.url)) continue;
    seenCandidateUrls.add(doc.url);
    candidates.push({
      url: doc.url,
      title: doc.title,
      role: inferDocumentRole(doc.title, doc.documentType, false),
    });
  }

  if (opts.opportunity.noticeUrl && !seenCandidateUrls.has(opts.opportunity.noticeUrl)) {
    candidates.unshift({
      url: opts.opportunity.noticeUrl,
      title: `Official Notice — ${opts.opportunity.title}`.slice(0, 140),
      role: "primary_notice",
    });
    seenCandidateUrls.add(opts.opportunity.noticeUrl);
  }

  const targetCandidates = candidates.slice(0, maxDocuments);
  const documents: ProcurementDocumentRecord[] = [];
  const seenHashes = new Set<string>();
  let cacheHits = 0;
  let newlyExtracted = 0;
  let duplicatesSkipped = 0;
  let scannedPendingOcrCount = 0;
  let blockedCount = 0;

  for (const candidate of targetCandidates) {
    // 1. Check URL-based extraction cache first (skip external HTTP fetch completely when cached!)
    if (!opts.forceRefresh) {
      const cachedByUrl = await findCachedDocumentByHashOrUrl(
        { userId: opts.userId, sourceUrl: candidate.url },
        query
      );
      if (cachedByUrl) {
        if (seenHashes.has(cachedByUrl.documentHash)) {
          duplicatesSkipped++;
          continue;
        }
        seenHashes.add(cachedByUrl.documentHash);
        cacheHits++;
        documents.push({ ...cachedByUrl, cacheHit: true });
        continue;
      }
    }

    // 2. Fetch safely via SSRF-guarded manual redirect fetcher
    let fetched: SafeFetchDocumentResult;
    try {
      fetched = await fetchExternalDocumentSafely(candidate.url, {
        fetchImpl: opts.fetchImpl,
        dnsLookup: opts.dnsLookup,
      });
    } catch (err) {
      const isBlocked = err instanceof ExternalUrlValidationError;
      if (isBlocked) blockedCount++;
      const errMsg = err instanceof Error ? err.message : "Retrieval failed";
      let domain = "unknown";
      try {
        domain = new URL(candidate.url).hostname.toLowerCase();
      } catch {
        domain = "invalid";
      }
      const savedErr = await saveProcurementDocumentRecord(
        {
          discoveredOpportunityId: opts.opportunity.id,
          ownerUserId: opts.userId,
          sourceUrl: candidate.url,
          sourceDomain: domain,
          title: candidate.title,
          documentRole: candidate.role,
          mimeType: null,
          byteSize: 0,
          documentHash: computeSha256Hex(`${candidate.url}::error`),
          textHash: null,
          totalPages: 0,
          isScanned: false,
          ocrProvider: null,
          extractionStatus: isBlocked ? "blocked" : "failed",
          extractionError: errMsg,
          extractedText: null,
          pages: [],
          securityFlags: isBlocked ? ["access_or_ssrf_blocked"] : [],
        },
        query
      );
      documents.push(savedErr);
      continue;
    }

    const docHash = computeSha256Hex(fetched.bytes);

    // 3. Duplicate detection across batch or existing hash cache
    if (seenHashes.has(docHash)) {
      duplicatesSkipped++;
      continue;
    }
    seenHashes.add(docHash);

    if (!opts.forceRefresh) {
      const cachedByHash = await findCachedDocumentByHashOrUrl(
        { userId: opts.userId, documentHash: docHash },
        query
      );
      if (cachedByHash) {
        cacheHits++;
        documents.push({ ...cachedByHash, cacheHit: true, deduplicated: true });
        continue;
      }
    }

    // 4. Parse PDF vs HTML/JSON/Plain text
    if (looksLikePdf(fetched.finalUrl, fetched.mimeType, fetched.bytes)) {
      try {
        const extracted = await extractPdfTextWithPages(
          fetched.bytes,
          opts.pdfExtractor
        );
        const sanitizedPages: DocumentPageSlice[] = extracted.pages.map(
          (pageText, idx) => {
            const cleaned = sanitizeUntrustedDocumentText(pageText);
            return {
              pageNumber: idx + 1,
              text: cleaned.sanitizedText,
              nonWhitespaceChars: cleaned.sanitizedText.replace(/\s+/g, "").length,
            };
          }
        );
        const wholeSanitized = sanitizeUntrustedDocumentText(extracted.text);
        const textHash = computeSha256Hex(wholeSanitized.sanitizedText);

        const saved = await saveProcurementDocumentRecord(
          {
            discoveredOpportunityId: opts.opportunity.id,
            ownerUserId: opts.userId,
            sourceUrl: candidate.url,
            sourceDomain: fetched.finalHost,
            title: candidate.title,
            documentRole: candidate.role,
            mimeType: fetched.mimeType ?? "application/pdf",
            byteSize: fetched.bytes.byteLength,
            documentHash: docHash,
            textHash,
            totalPages: extracted.totalPages,
            isScanned: false,
            ocrProvider: null,
            extractionStatus: "extracted",
            extractionError: null,
            extractedText: wholeSanitized.sanitizedText,
            pages: sanitizedPages,
            securityFlags: wholeSanitized.securityFlags,
          },
          query
        );
        newlyExtracted++;
        documents.push(saved);
      } catch (err) {
        const isScanned =
          err instanceof PdfExtractionError &&
          /scanned|image-only/i.test(err.message);

        if (isScanned) {
          const ocrResult = await ocrProvider.extractTextFromScannedPdf({
            bytes: fetched.bytes,
            sourceUrl: fetched.finalUrl,
            title: candidate.title,
            documentHash: docHash,
          });

          if (ocrResult.status === "completed" && ocrResult.pages.length > 0) {
            const pages: DocumentPageSlice[] = ocrResult.pages.map((p, i) => {
              const cleaned = sanitizeUntrustedDocumentText(p);
              return {
                pageNumber: i + 1,
                text: cleaned.sanitizedText,
                nonWhitespaceChars: cleaned.sanitizedText.replace(/\s+/g, "").length,
              };
            });
            const markedText = pages
              .map((p) => `--- PAGE ${p.pageNumber} ---\n${p.text}`)
              .join("\n");
            const savedOcr = await saveProcurementDocumentRecord(
              {
                discoveredOpportunityId: opts.opportunity.id,
                ownerUserId: opts.userId,
                sourceUrl: candidate.url,
                sourceDomain: fetched.finalHost,
                title: candidate.title,
                documentRole: candidate.role,
                mimeType: fetched.mimeType ?? "application/pdf",
                byteSize: fetched.bytes.byteLength,
                documentHash: docHash,
                textHash: computeSha256Hex(markedText),
                totalPages: pages.length,
                isScanned: true,
                ocrProvider: ocrProvider.providerId,
                extractionStatus: "ocr_completed",
                extractionError: null,
                extractedText: markedText,
                pages,
                securityFlags: pages.flatMap((p) =>
                  sanitizeUntrustedDocumentText(p.text).securityFlags
                ),
              },
              query
            );
            newlyExtracted++;
            documents.push(savedOcr);
            continue;
          }

          scannedPendingOcrCount++;
          const savedScanned = await saveProcurementDocumentRecord(
            {
              discoveredOpportunityId: opts.opportunity.id,
              ownerUserId: opts.userId,
              sourceUrl: candidate.url,
              sourceDomain: fetched.finalHost,
              title: candidate.title,
              documentRole: candidate.role,
              mimeType: fetched.mimeType ?? "application/pdf",
              byteSize: fetched.bytes.byteLength,
              documentHash: docHash,
              textHash: null,
              totalPages: 0,
              isScanned: true,
              ocrProvider: ocrProvider.providerId,
              extractionStatus: "scanned_ocr_needed",
              extractionError:
                ocrResult.status !== "completed"
                  ? ocrResult.reason
                  : "Scanned PDF requires OCR.",
              extractedText: null,
              pages: [],
              securityFlags: ["scanned_pdf_no_text"],
            },
            query
          );
          documents.push(savedScanned);
          continue;
        }

        const savedPdfErr = await saveProcurementDocumentRecord(
          {
            discoveredOpportunityId: opts.opportunity.id,
            ownerUserId: opts.userId,
            sourceUrl: candidate.url,
            sourceDomain: fetched.finalHost,
            title: candidate.title,
            documentRole: candidate.role,
            mimeType: fetched.mimeType ?? "application/pdf",
            byteSize: fetched.bytes.byteLength,
            documentHash: docHash,
            textHash: null,
            totalPages: 0,
            isScanned: false,
            ocrProvider: null,
            extractionStatus: "failed",
            extractionError: err instanceof Error ? err.message : "PDF extraction error",
            extractedText: null,
            pages: [],
            securityFlags: [],
          },
          query
        );
        documents.push(savedPdfErr);
      }
    } else {
      // HTML / JSON / Plain text notice page
      const rawDecoded = new TextDecoder("utf-8", { fatal: false }).decode(fetched.bytes);
      const plain =
        fetched.mimeType === "text/plain"
          ? rawDecoded
          : stripHtmlScriptsAndTags(rawDecoded);
      const sanitized = sanitizeUntrustedDocumentText(plain);

      if (sanitized.sanitizedText.replace(/\s+/g, "").length < 40) {
        const savedSparse = await saveProcurementDocumentRecord(
          {
            discoveredOpportunityId: opts.opportunity.id,
            ownerUserId: opts.userId,
            sourceUrl: candidate.url,
            sourceDomain: fetched.finalHost,
            title: candidate.title,
            documentRole: candidate.role,
            mimeType: fetched.mimeType,
            byteSize: fetched.bytes.byteLength,
            documentHash: docHash,
            textHash: null,
            totalPages: 0,
            isScanned: false,
            ocrProvider: null,
            extractionStatus: "failed",
            extractionError:
              "Notice webpage returned minimal readable text (possibly JavaScript-rendered or protected).",
            extractedText: null,
            pages: [],
            securityFlags: sanitized.securityFlags,
          },
          query
        );
        documents.push(savedSparse);
        continue;
      }

      const cappedText = sanitized.sanitizedText.slice(0, 60_000);
      const marked = `--- PAGE 1 ---\n${cappedText}`;
      const savedTextDoc = await saveProcurementDocumentRecord(
        {
          discoveredOpportunityId: opts.opportunity.id,
          ownerUserId: opts.userId,
          sourceUrl: candidate.url,
          sourceDomain: fetched.finalHost,
          title: candidate.title,
          documentRole: candidate.role,
          mimeType: fetched.mimeType ?? "text/html",
          byteSize: fetched.bytes.byteLength,
          documentHash: docHash,
          textHash: computeSha256Hex(marked),
          totalPages: 1,
          isScanned: false,
          ocrProvider: null,
          extractionStatus: "extracted",
          extractionError: null,
          extractedText: marked,
          pages: [
            {
              pageNumber: 1,
              text: cappedText,
              nonWhitespaceChars: cappedText.replace(/\s+/g, "").length,
            },
          ],
          securityFlags: sanitized.securityFlags,
        },
        query
      );
      newlyExtracted++;
      documents.push(savedTextDoc);
    }
  }

  // Always preserve official structured notice metadata as an explicit fallback document
  // if the primary notice / PDFs produced zero usable full-text OR only thin SPA/nav shells (<800 chars)
  // while the official API/listing description has substantially richer notice content
  // (preventing noisy third-party homepage links like https://mepa.gov.ge/ from masking SPA shells).
  const fallbackText = opts.noticeDescriptionFallbackText?.trim() ?? "";
  const fallbackNonWhitespace = fallbackText.replace(/\s+/g, "").length;
  const primaryOrPdfExtractedChars = documents.reduce((maxLen, d) => {
    const isPrimaryOrPdf =
      d.documentRole === "primary_notice" ||
      d.mimeType === "application/pdf" ||
      d.sourceUrl.toLowerCase().endsWith(".pdf");
    if (
      !isPrimaryOrPdf ||
      (d.extractionStatus !== "extracted" && d.extractionStatus !== "ocr_completed") ||
      !d.extractedText
    ) {
      return maxLen;
    }
    const strippedLen = d.extractedText
      .replace(/--- PAGE \d+ ---/g, "")
      .replace(/\s+/g, "")
      .length;
    return Math.max(maxLen, strippedLen);
  }, 0);

  const shouldAttachOfficialListingRecord =
    fallbackNonWhitespace > 0 &&
    (primaryOrPdfExtractedChars === 0 ||
      (primaryOrPdfExtractedChars < 800 &&
        fallbackNonWhitespace >= Math.max(250, primaryOrPdfExtractedChars * 2)));

  if (shouldAttachOfficialListingRecord) {
    const cleanedFallback = sanitizeUntrustedDocumentText(fallbackText);
    const markedFallback = `--- PAGE 1 ---\n${cleanedFallback.sanitizedText}`;
    const fallbackHash = computeSha256Hex(markedFallback);
    const cachedFallback = !opts.forceRefresh
      ? await findCachedDocumentByHashOrUrl(
          { userId: opts.userId, documentHash: fallbackHash },
          query
        )
      : null;
    if (cachedFallback) {
      cacheHits++;
      documents.push({ ...cachedFallback, cacheHit: true });
    } else {
      let host = "bidsift.internal";
      try {
        host = new URL(opts.opportunity.noticeUrl).hostname.toLowerCase();
      } catch {
        host = "bidsift.internal";
      }
      const savedFallback = await saveProcurementDocumentRecord(
        {
          discoveredOpportunityId: opts.opportunity.id,
          ownerUserId: opts.userId,
          sourceUrl: opts.opportunity.noticeUrl,
          sourceDomain: host,
          title: `Structured Feed Notice — ${opts.opportunity.title}`.slice(0, 140),
          documentRole: "notice_metadata",
          mimeType: "text/plain",
          byteSize: Buffer.byteLength(markedFallback, "utf8"),
          documentHash: fallbackHash,
          textHash: fallbackHash,
          totalPages: 1,
          isScanned: false,
          ocrProvider: null,
          extractionStatus: "extracted",
          extractionError: null,
          extractedText: markedFallback,
          pages: [
            {
              pageNumber: 1,
              text: cleanedFallback.sanitizedText,
              nonWhitespaceChars: cleanedFallback.sanitizedText.replace(/\s+/g, "").length,
            },
          ],
          securityFlags: cleanedFallback.securityFlags,
        },
        query
      );
      newlyExtracted++;
      documents.push(savedFallback);
    }
  }

  const bundleHash = computeSha256Hex(
    documents
      .map((d) => `${d.documentHash}:${d.extractionStatus}`)
      .sort()
      .join("|")
  );

  const securityFlags = Array.from(
    new Set(documents.flatMap((d) => d.securityFlags))
  );

  return {
    documents,
    bundleHash,
    cacheHits,
    newlyExtracted,
    duplicatesSkipped,
    scannedPendingOcrCount,
    blockedCount,
    securityFlags,
  };
}
