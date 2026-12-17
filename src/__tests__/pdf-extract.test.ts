import { describe, expect, it } from "vitest";
import {
  MAX_PDF_BYTES,
  PdfExtractionError,
  extractPdfTextWithPages,
} from "../lib/pdf-extract";

function buildMinimalPdf(text: string): Uint8Array {
  const safeText = text.replace(/[()\\]/g, "\\$&");
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${safeText}) Tj\nET`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, "utf8"));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, "utf8");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body + xref + trailer, "utf8"));
}

const VALID_HEADER_BYTES = new Uint8Array(Buffer.from("%PDF-1.4\n%sample", "utf8"));

describe("extractPdfTextWithPages", () => {
  it("extracts real PDF bytes with explicit page markers via unpdf", async () => {
    const pdfBytes = buildMinimalPdf(
      "Request for Proposals Website Redesign submit proposals by March 10 2027 17:00 UTC to bids@example.org"
    );
    const result = await extractPdfTextWithPages(pdfBytes);
    expect(result.totalPages).toBe(1);
    expect(result.text).toContain("--- PAGE 1 ---");
    expect(result.text).toContain("Request for Proposals Website Redesign");
    expect(result.nonWhitespaceChars).toBeGreaterThanOrEqual(80);
  });

  it("formats multi-page extractions cleanly with 1-based page numbers", async () => {
    const result = await extractPdfTextWithPages(VALID_HEADER_BYTES, async () => ({
      totalPages: 2,
      pages: [
        "Call for tenders: Content Management System redesign.",
        "Submit proposals by 2 February 2027 at 18.00 CET to RFP-2026-023@upu.int.",
      ],
    }));

    expect(result.totalPages).toBe(2);
    expect(result.text).toBe(
      [
        "--- PAGE 1 ---",
        "Call for tenders: Content Management System redesign.",
        "--- PAGE 2 ---",
        "Submit proposals by 2 February 2027 at 18.00 CET to RFP-2026-023@upu.int.",
      ].join("\n")
    );
  });

  it("rejects empty files, invalid PDF headers, and files over 10 MB", async () => {
    await expect(extractPdfTextWithPages(new Uint8Array(0))).rejects.toMatchObject({
      name: "PdfExtractionError",
      statusCode: 400,
    });

    await expect(
      extractPdfTextWithPages(new Uint8Array(Buffer.from("not a pdf", "utf8")))
    ).rejects.toMatchObject({
      name: "PdfExtractionError",
      statusCode: 400,
    });

    const oversized = new Uint8Array(MAX_PDF_BYTES + 1);
    oversized.set(Buffer.from("%PDF-1.4\n", "utf8"));
    await expect(extractPdfTextWithPages(oversized)).rejects.toMatchObject({
      name: "PdfExtractionError",
      statusCode: 413,
    });
  });

  it("rejects scanned/image-only PDFs and multi-page sparse scans", async () => {
    await expect(
      extractPdfTextWithPages(VALID_HEADER_BYTES, async () => ({
        totalPages: 2,
        pages: ["   ", "\n"],
      }))
    ).rejects.toThrow(/no selectable text could be extracted/i);

    await expect(
      extractPdfTextWithPages(VALID_HEADER_BYTES, async () => ({
        totalPages: 4,
        pages: [
          "RFP Document Title",
          "Page 2",
          "Page 3",
          "Only brief text across one page of four scanned pages total.",
        ],
      }))
    ).rejects.toThrow(/scanned|incomplete/i);
  });

  it("rejects incomplete page counts, corrupted files, and encrypted PDFs", async () => {
    await expect(
      extractPdfTextWithPages(VALID_HEADER_BYTES, async () => ({
        totalPages: 3,
        pages: ["Only one page returned"],
      }))
    ).rejects.toMatchObject({
      name: "PdfExtractionError",
      statusCode: 422,
    });

    await expect(
      extractPdfTextWithPages(VALID_HEADER_BYTES, async () => {
        const err = new Error("No password given");
        err.name = "PasswordException";
        throw err;
      })
    ).rejects.toThrow(/password-protected/i);

    await expect(
      extractPdfTextWithPages(new Uint8Array(Buffer.from("%PDF-1.4\ncorrupted-garbage", "utf8")))
    ).rejects.toBeInstanceOf(PdfExtractionError);
  });
});
