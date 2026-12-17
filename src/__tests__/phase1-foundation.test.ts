import { describe, expect, it, vi } from "vitest";
import { DEMO_ENTRIES } from "../lib/demo-entries";
import { WORKSPACE_MODULES, isModulePathActive } from "../lib/navigation";
import {
  deriveGapItemsFromBriefs,
  getCompanyFoundationSummary,
  getOverviewMetrics,
} from "../lib/workspace-data";

describe("Phase 1 foundation architecture", () => {
  it("registers all 9 BidSift workspace modules with unique routes and groups", () => {
    const labels = WORKSPACE_MODULES.map((m) => m.label);
    expect(labels).toEqual([
      "Overview",
      "Opportunities",
      "Analyzer",
      "Bid Workspace",
      "Company Profile",
      "Gap Intelligence",
      "Notifications",
      "Settings",
      "Billing",
    ]);

    const overview = WORKSPACE_MODULES.find((m) => m.id === "overview")!;
    expect(isModulePathActive(overview, "/")).toBe(true);
    expect(isModulePathActive(overview, "/overview")).toBe(true);
    expect(isModulePathActive(overview, "/analyzer")).toBe(false);

    const analyzer = WORKSPACE_MODULES.find((m) => m.id === "analyzer")!;
    expect(isModulePathActive(analyzer, "/analyzer")).toBe(true);
    expect(isModulePathActive(analyzer, "/")).toBe(false);
  });

  it("derives honest overview metrics and requirement gaps from analyzed entries", () => {
    const metrics = getOverviewMetrics(DEMO_ENTRIES);
    expect(metrics).toEqual({
      totalBriefs: 3,
      bidCount: 1,
      askCount: 1,
      skipCount: 1,
      flaggedExcerptsCount: 1,
    });

    const gaps = deriveGapItemsFromBriefs(DEMO_ENTRIES);
    expect(gaps.length).toBeGreaterThanOrEqual(2);
    expect(gaps.every((g) => g.status === "unclear" || g.status === "ineligible")).toBe(
      true
    );
    expect(gaps.some((g) => g.status === "ineligible")).toBe(true);
    expect(gaps.some((g) => g.status === "unclear")).toBe(true);
  });

  it("queries user-scoped relational company foundation summary safely", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: "comp_1",
          owner_user_id: "user_alpha",
          name: "Alpha Digital Studio",
          slug: "alpha-digital",
          hq_country: "Canada",
          hq_region: "North America",
          languages: ["English", "French"],
          website_url: "https://alpha.example.org",
          created_at: "2026-12-17T00:00:00.000Z",
          updated_at: "2026-12-17T00:00:00.000Z",
        },
      ])
      .mockResolvedValueOnce([
        {
          company_count: 1,
          capabilities_count: 4,
          experience_count: 2,
          documents_count: 3,
          team_members_count: 2,
          opportunities_count: 5,
          bids_count: 1,
        },
      ]);

    const summary = await getCompanyFoundationSummary("user_alpha", query);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0]?.[1]).toEqual(["user_alpha"]);
    expect(query.mock.calls[1]?.[1]).toEqual(["user_alpha"]);
    expect(summary.primaryCompany?.name).toBe("Alpha Digital Studio");
    expect(summary.capabilitiesCount).toBe(4);
    expect(summary.bidsCount).toBe(1);

    await expect(getCompanyFoundationSummary("  ", query)).rejects.toThrow(
      "signed-in userId is required"
    );
  });
});
