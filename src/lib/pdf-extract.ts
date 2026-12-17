import { extractText } from "unpdf";

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MIN_TOTAL_NON_WHITESPACE_CHARS = 80;

export class PdfExtractionError extends Error {
  readonly statusCode: 400 | 413 | 422;

  constructor(statusCode: 400 | 413 | 422, message: string) {
    super(message);
    this.name = "PdfExtractionError";
    this.statusCode = statusCode;
  }
}

export interface ExtractedPdfResult {
  totalPages: number;
  pages: string[];
  text: string;
  nonWhitespaceChars: number;
}

export type RawPdfPageExtractor = (
  bytes: Uint8Array
) => Promise<{ totalPages: number; pages: string[] }>;

async function defaultRawPdfPageExtractor(
  bytes: Uint8Array
): Promise<{ totalPages: number; pages: string[] }> {
  const { totalPages, text } = await extractText(bytes, { mergePages: false });
  const pages = Array.isArray(text) ? text : [String(text ?? "")];
  return { totalPages, pages };
}

function hasPdfSignature(bytes: Uint8Array): boolean {
  const headerSlice = Buffer.from(bytes.subarray(0, Math.min(1024, bytes.byteLength))).toString(
    "latin1"
  );
  return headerSlice.includes("%PDF-");
}

function classifyPdfReadError(err: unknown): PdfExtractionError {
  if (err instanceof PdfExtractionError) {
    return err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : "";
  if (name === "PasswordException" || /password|encrypted/i.test(msg)) {
    return new PdfExtractionError(
      422,
      "This PDF is password-protected or encrypted. Unlock it or paste the brief text instead."
    );
  }
  return new PdfExtractionError(
    422,
    "Could not read this PDF. The file may be corrupted or in an unsupported format."
  );
}

/**
 * Extracts text from every page of a PDF buffer with explicit `--- PAGE N ---`
 * markers matching BidSift's verifier, rejecting oversized, unreadable, scanned,
 * or incomplete documents before analysis or persistence.
 */
export async function extractPdfTextWithPages(
  bytes: Uint8Array,
  rawExtractor: RawPdfPageExtractor = defaultRawPdfPageExtractor
): Promise<ExtractedPdfResult> {
  if (bytes.byteLength === 0) {
    throw new PdfExtractionError(400, "Uploaded PDF file is empty.");
  }

  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new PdfExtractionError(
      413,
      "PDF exceeds the 10 MB size limit. Upload a smaller PDF or paste the brief text instead."
    );
  }

  if (!hasPdfSignature(bytes)) {
    throw new PdfExtractionError(
      400,
      "Uploaded file is not a valid PDF document."
    );
  }

  let parsed: { totalPages: number; pages: string[] };
  try {
    parsed = await rawExtractor(bytes);
  } catch (err) {
    throw classifyPdfReadError(err);
  }

  const { totalPages, pages } = parsed;
  if (!Number.isInteger(totalPages) || totalPages < 1 || pages.length !== totalPages) {
    throw new PdfExtractionError(
      422,
      "PDF extraction returned incomplete pages. Refusing to analyze or save partial text."
    );
  }

  const nonWsPerPage = pages.map((p) => p.replace(/\s+/g, "").length);
  const totalNonWs = nonWsPerPage.reduce((sum, count) => sum + count, 0);
  const meaningfulPages = nonWsPerPage.filter((count) => count >= 30).length;

  if (totalNonWs < MIN_TOTAL_NON_WHITESPACE_CHARS) {
    throw new PdfExtractionError(
      422,
      "No selectable text could be extracted from this PDF (it may be scanned or image-only). Paste the brief text manually instead."
    );
  }

  if (totalPages >= 3 && meaningfulPages < 2 && totalNonWs < 200) {
    throw new PdfExtractionError(
      422,
      "This PDF appears to be mostly scanned pages with incomplete extractable text. Refusing to analyze incomplete text."
    );
  }

  const markedPages = pages.map(
    (pageText, index) => `--- PAGE ${index + 1} ---\n${pageText.trim()}`
  );

  return {
    totalPages,
    pages,
    text: markedPages.join("\n"),
    nonWhitespaceChars: totalNonWs,
  };
}
