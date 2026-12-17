import { describe, expect, it, vi } from "vitest";
import { DEMO_ENTRIES } from "../lib/demo-entries";
import {
  DatabaseConfigError,
  listSavedBriefs,
  sanitizeDatabaseErrorMessage,
  saveAnalyzedBrief,
} from "../lib/briefs-db";

describe("briefs-db repository", () => {
  it("loads saved briefs for the given userId newest first without adding demo entries", async () => {
    const query = vi.fn().mockResolvedValue([
      {
        id: "brief-2",
        user_id: "user_alpha",
        pasted_text: "Second brief",
        source_url: "https://example.org/2",
        buyer: "Buyer Two",
        analysis_json: DEMO_ENTRIES[1].analysis,
        created_at: "2026-12-16T22:00:00.000Z",
        updated_at: "2026-12-16T22:00:00.000Z",
      },
      {
        id: "brief-1",
        user_id: "user_alpha",
        pasted_text: "First brief",
        source_url: null,
        buyer: null,
        analysis_json: JSON.stringify(DEMO_ENTRIES[0].analysis),
        created_at: "2026-12-16T21:00:00.000Z",
        updated_at: "2026-12-16T21:00:00.000Z",
      },
    ]);

    const entries = await listSavedBriefs("user_alpha", query);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]).toContain("WHERE user_id = $1");
    expect(query.mock.calls[0]?.[0]).toContain("ORDER BY created_at DESC, id DESC");
    expect(query.mock.calls[0]?.[1]).toEqual(["user_alpha"]);
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.id)).toEqual(["brief-2", "brief-1"]);
    expect(entries.every((e) => e.isDemo === false)).toBe(true);
    expect(entries[1]?.analysis.decision).toBe("Bid");
  });

  it("saves an analyzed brief owned by userId and maps the returned row", async () => {
    const query = vi.fn().mockImplementation(async (_sql, params) => [
      {
        id: params?.[0],
        user_id: params?.[1],
        pasted_text: params?.[2],
        source_url: params?.[3],
        buyer: params?.[4],
        analysis_json: JSON.parse(String(params?.[5])),
        created_at: "2026-12-16T22:10:00.000Z",
        updated_at: "2026-12-16T22:10:00.000Z",
      },
    ]);

    const saved = await saveAnalyzedBrief(
      {
        id: "brief-saved-1",
        userId: "user_alpha",
        pastedText: "Issued By: Acme\nProject Name: Web Redesign",
        sourceUrl: "https://example.org/acme",
        buyer: "Acme",
        analysis: DEMO_ENTRIES[0].analysis,
      },
      query
    );

    expect(query.mock.calls[0]?.[1]?.slice(0, 2)).toEqual([
      "brief-saved-1",
      "user_alpha",
    ]);
    expect(saved.id).toBe("brief-saved-1");
    expect(saved.isDemo).toBe(false);
    expect(saved.sourceUrl).toBe("https://example.org/acme");
    expect(saved.buyer).toBe("Acme");
    expect(saved.analysis.decision).toBe("Bid");
  });

  it("rejects saving blank pasted text or missing userId", async () => {
    const query = vi.fn();
    await expect(
      saveAnalyzedBrief(
        {
          userId: "user_alpha",
          pastedText: "   ",
          sourceUrl: null,
          buyer: null,
          analysis: DEMO_ENTRIES[0].analysis,
        },
        query
      )
    ).rejects.toThrow("Cannot save a brief without pasted text.");

    await expect(
      saveAnalyzedBrief(
        {
          userId: "   ",
          pastedText: "Valid text",
          sourceUrl: null,
          buyer: null,
          analysis: DEMO_ENTRIES[0].analysis,
        },
        query
      )
    ).rejects.toThrow("signed-in userId is required");

    expect(query).not.toHaveBeenCalled();
  });

  it("throws DatabaseConfigError when DATABASE_URL is missing and redacts connection URLs in errors", async () => {
    const prev = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      await expect(listSavedBriefs("user_alpha")).rejects.toBeInstanceOf(
        DatabaseConfigError
      );
    } finally {
      if (prev !== undefined) {
        process.env.DATABASE_URL = prev;
      }
    }

    const sanitized = sanitizeDatabaseErrorMessage(
      new Error("connect failed for postgresql://user:secret@host.neon.tech/db")
    );
    expect(sanitized).toBe("connect failed for [redacted-database-url]");
    expect(sanitized).not.toContain("secret");
  });
});
