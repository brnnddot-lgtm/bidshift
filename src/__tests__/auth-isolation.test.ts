import { describe, expect, it, vi } from "vitest";
import {
  handleAnalyzePdfPost,
  handleAnalyzePost,
  handleGetBriefs,
  handlePostBriefs,
} from "../lib/api-handlers";
import { listSavedBriefs, saveAnalyzedBrief } from "../lib/briefs-db";
import { DEMO_ENTRIES } from "../lib/demo-entries";

describe("Private beta Clerk auth & per-user brief isolation", () => {
  it("blocks signed-out requests on all brief, analysis, and PDF upload handlers without touching DB or Gemini", async () => {
    const signedOutAuth = async () => ({ userId: null });
    const listBriefs = vi.fn();
    const saveBrief = vi.fn();
    const analyze = vi.fn();
    const extractPdf = vi.fn();

    const getRes = await handleGetBriefs({ getAuth: signedOutAuth, listBriefs });
    expect(getRes.status).toBe(401);
    expect(listBriefs).not.toHaveBeenCalled();

    const postBriefRes = await handlePostBriefs(
      new Request("http://localhost/api/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pastedText: "Brief",
          analysis: DEMO_ENTRIES[0].analysis,
        }),
      }),
      { getAuth: signedOutAuth, saveBrief }
    );
    expect(postBriefRes.status).toBe(401);
    expect(saveBrief).not.toHaveBeenCalled();

    const analyzeRes = await handleAnalyzePost(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief: "Some RFP text" }),
      }),
      { getAuth: signedOutAuth, analyze }
    );
    expect(analyzeRes.status).toBe(401);
    expect(analyze).not.toHaveBeenCalled();

    const pdfForm = new FormData();
    pdfForm.append(
      "file",
      new Blob([Buffer.from("%PDF-1.4\ntest", "utf8")], { type: "application/pdf" }),
      "test.pdf"
    );
    const pdfRes = await handleAnalyzePdfPost(
      new Request("http://localhost/api/analyze-pdf", {
        method: "POST",
        body: pdfForm,
      }),
      { getAuth: signedOutAuth, extractPdf, analyze, saveBrief }
    );
    expect(pdfRes.status).toBe(401);
    expect(extractPdf).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();
    expect(saveBrief).not.toHaveBeenCalled();
  });

  it("ignores any browser-supplied userId and enforces server session userId isolation across Account A, Account B, and legacy BRNND rows", async () => {
    const inMemoryRows: Array<{
      id: string;
      user_id: string | null;
      pasted_text: string;
      source_url: string | null;
      buyer: string | null;
      analysis_json: unknown;
      created_at: string;
      updated_at: string;
    }> = [
      {
        id: "legacy-brnnd-1",
        user_id: null,
        pasted_text: "Legacy UPU brief",
        source_url: "https://www.upu.int",
        buyer: null,
        analysis_json: DEMO_ENTRIES[1].analysis,
        created_at: "2026-12-16T20:00:00.000Z",
        updated_at: "2026-12-16T20:00:00.000Z",
      },
    ];

    const fakeQuery = async (sql: string, params: unknown[] = []) => {
      if (sql.includes("INSERT INTO briefs")) {
        const row = {
          id: String(params[0]),
          user_id: String(params[1]),
          pasted_text: String(params[2]),
          source_url: (params[3] as string | null) ?? null,
          buyer: (params[4] as string | null) ?? null,
          analysis_json: JSON.parse(String(params[5])),
          created_at: "2026-12-16T22:00:00.000Z",
          updated_at: "2026-12-16T22:00:00.000Z",
        };
        inMemoryRows.push(row);
        return [row];
      }
      if (sql.includes("WHERE user_id = $1")) {
        const owner = params[0];
        return inMemoryRows.filter((r) => r.user_id === owner);
      }
      throw new Error(`Unexpected SQL query: ${sql}`);
    };

    // Account A saves a brief while trying to spoof userId = "user_B" in the body
    const saveRes = await handlePostBriefs(
      new Request("http://localhost/api/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: "user_B",
          pastedText: "Account A private RFP",
          sourceUrl: "https://example.org/a",
          buyer: "Account A Buyer",
          analysis: DEMO_ENTRIES[0].analysis,
        }),
      }),
      {
        getAuth: async () => ({ userId: "user_A" }),
        saveBrief: (input) => saveAnalyzedBrief(input, fakeQuery),
      }
    );
    expect(saveRes.status).toBe(201);

    // Account A sees only their saved brief (NOT legacy BRNND brief)
    const listARes = await handleGetBriefs({
      getAuth: async () => ({ userId: "user_A" }),
      listBriefs: (uid) => listSavedBriefs(uid, fakeQuery),
    });
    const listAJson = (await listARes.json()) as { briefs: Array<{ buyer: string | null }> };
    expect(listAJson.briefs).toHaveLength(1);
    expect(listAJson.briefs[0]?.buyer).toBe("Account A Buyer");

    // Account B sees ZERO briefs (neither Account A's brief nor legacy BRNND rows)
    const listBRes = await handleGetBriefs({
      getAuth: async () => ({ userId: "user_B" }),
      listBriefs: (uid) => listSavedBriefs(uid, fakeQuery),
    });
    const listBJson = (await listBRes.json()) as { briefs: unknown[] };
    expect(listBJson.briefs).toHaveLength(0);

    // PDF upload path also uses server session userId (ignoring any forged form field)
    const pdfForm = new FormData();
    pdfForm.append("userId", "user_B");
    pdfForm.append(
      "file",
      new Blob([Buffer.from("%PDF-1.4\nvalid", "utf8")], { type: "application/pdf" }),
      "rfp.pdf"
    );
    const pdfUploadRes = await handleAnalyzePdfPost(
      new Request("http://localhost/api/analyze-pdf", {
        method: "POST",
        body: pdfForm,
      }),
      {
        getAuth: async () => ({ userId: "user_B" }),
        extractPdf: async () => ({
          totalPages: 1,
          pages: ["Issued By: Account B Buyer\nWebsite RFP"],
          text: "--- PAGE 1 ---\nIssued By: Account B Buyer\nWebsite RFP",
          nonWhitespaceChars: 90,
        }),
        analyze: async () => DEMO_ENTRIES[0].analysis,
        saveBrief: (input) => saveAnalyzedBrief(input, fakeQuery),
      }
    );
    expect(pdfUploadRes.status).toBe(201);

    const listB2 = await handleGetBriefs({
      getAuth: async () => ({ userId: "user_B" }),
      listBriefs: (uid) => listSavedBriefs(uid, fakeQuery),
    });
    const listB2Json = (await listB2.json()) as { briefs: Array<{ buyer: string | null }> };
    expect(listB2Json.briefs).toHaveLength(1);
    expect(listB2Json.briefs[0]?.buyer).toBe("Account B Buyer");

    // Legacy BRNND row in Neon stays untouched with user_id = null
    expect(inMemoryRows.find((r) => r.id === "legacy-brnnd-1")?.user_id).toBeNull();
  });
});
