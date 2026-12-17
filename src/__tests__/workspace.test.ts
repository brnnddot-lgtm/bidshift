import { describe, expect, it } from "vitest";
import { DEMO_ENTRIES } from "../lib/demo-entries";
import {
  extractExplicitBuyer,
  filterBriefEntries,
  getDeadlineTimezoneDisplay,
  getEmailEvidenceStatus,
  getVerificationItems,
} from "../lib/workspace-helpers";

describe("BidSift workspace helpers and demo entries", () => {
  it("provides 3 clearly labeled demo entries covering Bid, Ask, and Skip", () => {
    expect(DEMO_ENTRIES).toHaveLength(3);
    expect(DEMO_ENTRIES.every((entry) => entry.isDemo)).toBe(true);
    const decisions = DEMO_ENTRIES.map((entry) => entry.analysis.decision);
    expect(decisions).toEqual(["Bid", "Ask", "Skip"]);
  });

  it("filters entries by All, Bid, Ask, and Skip", () => {
    expect(filterBriefEntries(DEMO_ENTRIES, "All")).toHaveLength(3);
    expect(filterBriefEntries(DEMO_ENTRIES, "Bid").map((e) => e.id)).toEqual([
      "demo-bid-nordic",
    ]);
    expect(filterBriefEntries(DEMO_ENTRIES, "Ask").map((e) => e.id)).toEqual([
      "demo-ask-ilri",
    ]);
    expect(filterBriefEntries(DEMO_ENTRIES, "Skip").map((e) => e.id)).toEqual([
      "demo-skip-friends",
    ]);
  });

  it("extracts explicit buyer labels without guessing missing buyers", () => {
    expect(extractExplicitBuyer("Issued By: City of Austin\nProject: Website")).toBe(
      "City of Austin"
    );
    expect(
      extractExplicitBuyer("Contracting Authority: Nordic Agency\nDeadline: May 1")
    ).toBe("Nordic Agency");
    expect(
      extractExplicitBuyer("We are looking for a team to redesign our website.")
    ).toBeNull();
  });

  it("marks flagged email excerpts as Needs review instead of Verified", () => {
    const askEntry = DEMO_ENTRIES.find((e) => e.id === "demo-ask-ilri");
    expect(askEntry).toBeDefined();
    if (!askEntry) return;

    expect(getEmailEvidenceStatus(askEntry.analysis, 0)).toBe("Verified");
    expect(getEmailEvidenceStatus(askEntry.analysis, 1)).toBe("Needs review");

    const needsReviewClone = structuredClone(askEntry.analysis);
    needsReviewClone.submissionEmails.status = "needs_review";
    expect(getEmailEvidenceStatus(needsReviewClone, 0)).toBe("Needs review");
  });

  it("collects open verification items and formats deadline timezone", () => {
    const bidEntry = DEMO_ENTRIES.find((e) => e.id === "demo-bid-nordic")!;
    expect(getVerificationItems(bidEntry.analysis)).toHaveLength(0);
    expect(bidEntry.analysis.deadline.value).toBe("February 15, 2027, 17:00 UTC");
    expect(getDeadlineTimezoneDisplay(bidEntry.analysis)).toBe("UTC");

    const askEntry = DEMO_ENTRIES.find((e) => e.id === "demo-ask-ilri")!;
    const askItems = getVerificationItems(askEntry.analysis);
    expect(askItems.length).toBeGreaterThanOrEqual(2);
    expect(askItems.some((item) => item.label.includes("submissionEmails[1]"))).toBe(
      true
    );
  });
});
