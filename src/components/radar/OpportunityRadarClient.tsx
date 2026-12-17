"use client";

import {
  Activity,
  AlertTriangle,
  Bookmark,
  BriefcaseBusiness,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  ExternalLink,
  FileText,
  Filter,
  Globe,
  RefreshCw,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import type {
  AiUsageSummary,
  EligibilityMatchStatus,
  MatchedOpportunityItem,
  OpportunityFeedTab,
  OpportunitySortOption,
  RadarSourceHealthRecord,
  RadarSourceId,
  SourceFeasibilityEntry,
} from "../../lib/radar/types";
import {
  NORMALIZED_SERVICE_CATEGORIES,
  type NormalizedServiceCategory,
} from "../../lib/intelligence/taxonomy";
import type { AnalysisJobRecord } from "../../lib/intelligence/analysis-jobs-db";
import type { ProcurementDocumentRecord } from "../../lib/intelligence/document-intelligence";
import type { StructuredRequirementV1 } from "../../lib/intelligence/requirement-schema";
import type { AiBudgetStatus } from "../../lib/intelligence/cost-protection";
import type { WorkspaceBriefEntry } from "../../lib/workspace-helpers";
import { OpportunitiesTable } from "../OpportunitiesTable";
import { EmptyState, ErrorState } from "../StateViews";

interface RadarFeedPayload {
  items: MatchedOpportunityItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  facets: {
    countries: string[];
    services: string[];
    normalizedCategories?: string[];
  };
  sources: RadarSourceHealthRecord[];
  aiUsage: AiUsageSummary;
  profileConfigured: boolean;
  companyName: string | null;
  feasibilityCatalog: SourceFeasibilityEntry[];
}

const FEED_TABS: Array<{ id: OpportunityFeedTab; label: string }> = [
  { id: "for_you", label: "For you" },
  { id: "all", label: "All opportunities" },
  { id: "saved", label: "Saved" },
  { id: "closing_soon", label: "Closing soon" },
  { id: "recently_published", label: "Recently published" },
  { id: "analyzed", label: "Analyzed briefs" },
];

function formatDateShort(iso: string | null): string {
  if (!iso) return "Not stated";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

function getDeadlineCountdown(iso: string | null, isExpired: boolean): string | null {
  if (!iso) return null;
  if (isExpired) return "Expired";
  const diffDays = Math.ceil((Date.parse(iso) - Date.now()) / 86400_000);
  if (diffDays < 0) return "Expired";
  if (diffDays === 0) return "Due today";
  if (diffDays === 1) return "1 day left";
  return `${diffDays}d left`;
}

function formatContractValue(
  minVal: number | null,
  maxVal: number | null,
  currency: string | null
): string {
  if (minVal === null && maxVal === null) return "Not stated";
  const cur = currency ? `${currency} ` : "";
  if (minVal !== null && maxVal !== null && minVal !== maxVal) {
    return `${cur}${minVal.toLocaleString()} – ${maxVal.toLocaleString()}`;
  }
  const val = maxVal ?? minVal ?? 0;
  return `${cur}${val.toLocaleString()}`;
}

function getEligibilityBadge(status: EligibilityMatchStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "likely_eligible":
      return { label: "Likely eligible", className: "bb-pill bb-pill-bid" };
    case "needs_verification":
      return { label: "Verify eligibility", className: "bb-pill bb-pill-ask" };
    case "likely_ineligible":
      return { label: "Likely ineligible", className: "bb-pill bb-pill-skip" };
  }
}

function getWinBandBadge(band: string): { label: string; className: string } {
  switch (band) {
    case "strong":
      return { label: "Win fit: Strong", className: "bb-pill bb-pill-bid" };
    case "moderate":
      return { label: "Win fit: Moderate", className: "bb-pill bb-pill-sand" };
    case "stretch":
      return { label: "Win fit: Stretch", className: "bb-pill bb-pill-demo" };
    default:
      return { label: "Win fit: Unknown", className: "bb-pill bb-pill-demo" };
  }
}

function getSourceShortLabel(sourceId: RadarSourceId): string {
  return sourceId === "world_bank" ? "World Bank" : "UK Contracts Finder";
}

export function OpportunityRadarClient({
  initialFeed,
  analyzedBriefEntries,
}: {
  initialFeed: RadarFeedPayload;
  analyzedBriefEntries: WorkspaceBriefEntry[];
}) {
  const [feed, setFeed] = useState<RadarFeedPayload>(initialFeed);
  const [tab, setTab] = useState<OpportunityFeedTab>("for_you");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<RadarSourceId | "all">("all");
  const [eligibilityFilter, setEligibilityFilter] = useState<
    EligibilityMatchStatus | "all"
  >("all");
  const [countryFilter, setCountryFilter] = useState("");
  const [taxonomyFilter, setTaxonomyFilter] = useState<NormalizedServiceCategory | "">("");
  const [minScore, setMinScore] = useState<number>(0);
  const [internationalOnly, setInternationalOnly] = useState(false);
  const [excludeExpired, setExcludeExpired] = useState(true);
  const [sortBy, setSortBy] = useState<OpportunitySortOption>("best_match");
  const [page, setPage] = useState(1);

  const [showFilters, setShowFilters] = useState(false);
  const [showSourcesDrawer, setShowSourcesDrawer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [workflowJob, setWorkflowJob] = useState<AnalysisJobRecord | null>(null);
  const [workflowRequirements, setWorkflowRequirements] = useState<StructuredRequirementV1[]>([]);
  const [workflowDocuments, setWorkflowDocuments] = useState<ProcurementDocumentRecord[]>([]);
  const [budgetStatus, setBudgetStatus] = useState<AiBudgetStatus | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(
    initialFeed.items[0]?.opportunity.id ?? null
  );

  const loadFeed = useCallback(
    async (opts?: {
      tab?: OpportunityFeedTab;
      page?: number;
      sourceId?: RadarSourceId | "all";
      eligibility?: EligibilityMatchStatus | "all";
      excludeExpired?: boolean;
      internationalOnly?: boolean;
      sort?: OpportunitySortOption;
      search?: string;
      country?: string;
      service?: NormalizedServiceCategory | "";
      minScore?: number;
    }) => {
      const targetTab = opts?.tab ?? tab;
      if (targetTab === "analyzed") return;
      const targetPage = opts?.page ?? page;
      const targetSource = opts?.sourceId ?? sourceFilter;
      const targetElig = opts?.eligibility ?? eligibilityFilter;
      const targetExcl = opts?.excludeExpired ?? excludeExpired;
      const targetIntl = opts?.internationalOnly ?? internationalOnly;
      const targetSort = opts?.sort ?? sortBy;
      const targetSearch = opts?.search ?? searchQuery;
      const targetCountry = opts?.country ?? countryFilter;
      const targetService = opts?.service ?? taxonomyFilter;
      const targetMinScore = opts?.minScore ?? minScore;

      setLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          tab: targetTab,
          sourceId: targetSource,
          eligibility: targetElig,
          excludeExpired: String(targetExcl),
          internationalOnly: String(targetIntl),
          sort: targetSort,
          page: String(targetPage),
          pageSize: "20",
        });
        if (targetSearch.trim()) params.set("search", targetSearch.trim());
        if (targetCountry.trim()) params.set("country", targetCountry.trim());
        if (targetService) params.set("service", targetService);
        if (targetMinScore > 0) params.set("minScore", String(targetMinScore));

        const res = await fetch(`/api/radar/opportunities?${params.toString()}`);
        const data = (await res.json()) as RadarFeedPayload & { error?: string };
        if (!res.ok) {
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        setFeed(data);
        if (
          data.items.length > 0 &&
          !data.items.some((it) => it.opportunity.id === selectedId)
        ) {
          setSelectedId(data.items[0].opportunity.id);
        } else if (data.items.length === 0) {
          setSelectedId(null);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to load opportunities."
        );
      } finally {
        setLoading(false);
      }
    },
    [
      tab,
      page,
      sourceFilter,
      eligibilityFilter,
      excludeExpired,
      internationalOnly,
      sortBy,
      searchQuery,
      countryFilter,
      taxonomyFilter,
      minScore,
      selectedId,
    ]
  );

  const selectedItem =
    feed.items.find((it) => it.opportunity.id === selectedId) ??
    feed.items[0] ??
    null;

  useEffect(() => {
    let active = true;
    const oppId = selectedItem?.opportunity.id ?? null;

    fetch("/api/radar/budget")
      .then((r) => (r.ok ? r.json() : null))
      .then((bData: { budgetStatus?: AiBudgetStatus } | null) => {
        if (active && bData?.budgetStatus) setBudgetStatus(bData.budgetStatus);
      })
      .catch(() => undefined);

    if (!oppId) {
      return () => {
        active = false;
      };
    }

    fetch(`/api/radar/analysis-jobs?opportunityId=${encodeURIComponent(oppId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(async (jobsPayload: { jobs?: AnalysisJobRecord[] } | null) => {
        if (!active) return;
        const latest = jobsPayload?.jobs?.[0] ?? null;
        if (!latest) {
          setWorkflowJob(null);
          setWorkflowRequirements([]);
          setWorkflowDocuments([]);
          return;
        }
        const detailRes = await fetch(`/api/radar/analysis-jobs/${latest.id}`);
        if (!active) return;
        if (!detailRes.ok) {
          setWorkflowJob(latest);
          return;
        }
        const detail = (await detailRes.json()) as {
          job: AnalysisJobRecord;
          requirements: StructuredRequirementV1[];
          documents: ProcurementDocumentRecord[];
          budgetStatus?: AiBudgetStatus;
        };
        if (!active) return;
        setWorkflowJob(detail.job);
        setWorkflowRequirements(detail.requirements ?? []);
        setWorkflowDocuments(detail.documents ?? []);
        if (detail.budgetStatus) setBudgetStatus(detail.budgetStatus);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [selectedItem?.opportunity.id]);

  useEffect(() => {
    if (
      !workflowJob ||
      workflowJob.stage === "completed" ||
      workflowJob.stage === "failed" ||
      workflowJob.cancelRequested
    ) {
      return;
    }
    const timer = setInterval(() => {
      void fetch(`/api/radar/analysis-jobs/${workflowJob.id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            detail: {
              job?: AnalysisJobRecord;
              requirements?: StructuredRequirementV1[];
              documents?: ProcurementDocumentRecord[];
              budgetStatus?: AiBudgetStatus;
            } | null
          ) => {
            if (!detail?.job) return;
            setWorkflowJob(detail.job);
            setWorkflowRequirements(detail.requirements ?? []);
            setWorkflowDocuments(detail.documents ?? []);
            if (detail.budgetStatus) setBudgetStatus(detail.budgetStatus);
          }
        )
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [workflowJob]);

  async function handleRunDeepWorkflow(item: MatchedOpportunityItem, forceRefresh = false) {
    setWorkflowBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/radar/analysis-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: item.opportunity.id,
          forceRefresh,
        }),
      });
      const data = (await res.json()) as {
        job?: AnalysisJobRecord;
        requirements?: StructuredRequirementV1[];
        documents?: ProcurementDocumentRecord[];
        deduplicated?: boolean;
        error?: string;
      };
      if (!res.ok || !data.job) {
        throw new Error(data.error ?? `Workflow start failed (${res.status})`);
      }
      setWorkflowJob(data.job);
      if (data.requirements) setWorkflowRequirements(data.requirements);
      if (data.documents) setWorkflowDocuments(data.documents);
      setStatusMsg(
        data.deduplicated
          ? "Reused matching dossier intelligence job (0 duplicate AI calls)."
          : "Durable document & requirement workflow queued via Inngest."
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not queue deep dossier analysis."
      );
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function handleCancelWorkflow(jobId: string) {
    setWorkflowBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/radar/analysis-jobs/${jobId}/cancel`, {
        method: "POST",
      });
      const data = (await res.json()) as { job?: AnalysisJobRecord; error?: string };
      if (!res.ok || !data.job) {
        throw new Error(data.error ?? "Cancel failed");
      }
      setWorkflowJob(data.job);
      setStatusMsg("Analysis job cancelled.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to cancel job.");
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function handleSyncSources(targetSource?: RadarSourceId) {
    setSyncing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/radar/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId: targetSource,
          maxPages: 1,
          pageSize: 25,
        }),
      });
      const data = (await res.json()) as {
        outcomes?: Array<{
          sourceId: string;
          status: string;
          fetchedCount: number;
          insertedCount: number;
          updatedCount: number;
          duplicateCount: number;
          errorMessage: string | null;
        }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Sync failed");
      }
      const summary = (data.outcomes ?? [])
        .map((o) =>
          o.status === "completed"
            ? `${getSourceShortLabel(o.sourceId as RadarSourceId)}: +${o.insertedCount} new, ${o.updatedCount} updated, ${o.duplicateCount} unchanged`
            : `${getSourceShortLabel(o.sourceId as RadarSourceId)}: error (${o.errorMessage})`
        )
        .join(" · ");
      setStatusMsg(`Sync complete — ${summary}`);
      setPage(1);
      await loadFeed({ page: 1 });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to sync sources.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleToggleSave(item: MatchedOpportunityItem) {
    const oppId = item.opportunity.id;
    const nextSave = !item.userState.isSaved;
    setActionBusyId(oppId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/radar/opportunities/${oppId}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ save: nextSave }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Save action failed");
      setFeed((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.opportunity.id === oppId
            ? {
                ...it,
                userState: {
                  ...it.userState,
                  isSaved: nextSave,
                  savedAt: nextSave ? new Date().toISOString() : null,
                },
              }
            : it
        ),
      }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save opportunity.");
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleAddToBidWorkspace(item: MatchedOpportunityItem) {
    const oppId = item.opportunity.id;
    setActionBusyId(oppId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/radar/opportunities/${oppId}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          save: true,
          bidWorkspaceStatus: "shortlisted",
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not add to Bid Workspace");
      setFeed((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.opportunity.id === oppId
            ? {
                ...it,
                userState: {
                  ...it.userState,
                  isSaved: true,
                  bidWorkspaceStatus: "shortlisted",
                },
              }
            : it
        ),
      }));
      setStatusMsg(`Added "${item.opportunity.title}" to Bid Workspace shortlist.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update Bid Workspace."
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleAnalyzeOpportunity(item: MatchedOpportunityItem) {
    const oppId = item.opportunity.id;
    setAnalyzingId(oppId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/radar/opportunities/${oppId}/analyze`, {
        method: "POST",
      });
      const data = (await res.json()) as {
        briefId?: string;
        cacheHit?: boolean;
        brief?: WorkspaceBriefEntry;
        error?: string;
      };
      if (!res.ok || !data.briefId) {
        throw new Error(data.error ?? "Analysis request failed");
      }
      setFeed((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.opportunity.id === oppId
            ? {
                ...it,
                userState: {
                  ...it.userState,
                  isSaved: true,
                  linkedBriefId: data.briefId ?? null,
                  linkedDecision: data.brief?.analysis.decision ?? it.userState.linkedDecision,
                  bidWorkspaceStatus:
                    data.brief?.analysis.decision === "Bid"
                      ? "in_bid"
                      : it.userState.bidWorkspaceStatus ?? "shortlisted",
                },
              }
            : it
        ),
        aiUsage: {
          ...prev.aiUsage,
          callsLast30Days: data.cacheHit
            ? prev.aiUsage.callsLast30Days
            : prev.aiUsage.callsLast30Days + 1,
          cacheHitsLast30Days: data.cacheHit
            ? prev.aiUsage.cacheHitsLast30Days + 1
            : prev.aiUsage.cacheHitsLast30Days,
        },
      }));
      setStatusMsg(
        data.cacheHit
          ? "Loaded cached qualification analysis (0 AI API calls)."
          : `Analyzed and saved qualification verdict (${data.brief?.analysis.decision ?? "Done"}).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to analyze opportunity."
      );
    } finally {
      setAnalyzingId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(feed.totalCount / feed.pageSize));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* Source Health + Cost Guardrail Strip */}
      <div className="bb-panel">
        <div
          className="bb-progress-wrap"
          style={{ borderBottom: showSourcesDrawer ? "1px solid var(--bb-border)" : "none" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <span className="bb-kicker-mono" style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
              <Activity size={13} strokeWidth={1.8} />
              RADAR SOURCES
            </span>
            {feed.sources.map((src) => (
              <span
                key={src.id}
                className={
                  src.lastStatus === "healthy"
                    ? "bb-pill bb-pill-bid"
                    : src.lastStatus === "error" || src.lastStatus === "degraded"
                      ? "bb-pill bb-pill-ask"
                      : "bb-pill bb-pill-demo"
                }
                title={src.lastError ?? src.licenseNote ?? src.name}
              >
                {getSourceShortLabel(src.id)} · {src.totalSyncedCount}
              </span>
            ))}
            <span className="bb-pill bb-pill-sand" title="AI Cost Protection Active">
              <Zap size={11} strokeWidth={2} style={{ marginRight: "0.25rem" }} />
              On-demand AI · {feed.aiUsage.callsLast30Days} calls ({feed.aiUsage.cacheHitsLast30Days} cached)
              {budgetStatus
                ? ` · $${budgetStatus.dailySpendUsd.toFixed(4)} / $${budgetStatus.policy.dailyLimitUsd.toFixed(2)} daily`
                : ""}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="bb-btn"
              onClick={() => setShowSourcesDrawer((v) => !v)}
            >
              Source matrix
            </button>
            <button
              type="button"
              className="bb-btn bb-btn-dark"
              disabled={syncing}
              onClick={() => void handleSyncSources()}
            >
              <RefreshCw
                size={13}
                strokeWidth={2}
                className={syncing ? "animate-spin" : undefined}
                aria-hidden="true"
              />
              {syncing ? "Syncing…" : "Sync live sources"}
            </button>
          </div>
        </div>

        {showSourcesDrawer && (
          <div style={{ padding: "1rem 1.25rem", background: "#fff" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem", flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>
                  Procurement Data Source Feasibility & Adapter Health
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--bb-ink-muted)" }}>
                  Verified API availability across 6 major official procurement portals. Zero key-bypass or fragile scraping.
                </div>
              </div>
              <button
                type="button"
                className="bb-btn"
                onClick={() => setShowSourcesDrawer(false)}
              >
                Close
              </button>
            </div>
            <div className="bb-table-wrap">
              <table className="bb-table">
                <thead>
                  <tr>
                    <th>Portal</th>
                    <th>API Status</th>
                    <th>Auth & Rate Limit</th>
                    <th>V1 Radar Status</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {feed.feasibilityCatalog.map((row) => (
                    <tr key={row.id}>
                      <td style={{ fontWeight: 600 }}>{row.name}</td>
                      <td>{row.apiAvailable}</td>
                      <td style={{ fontSize: "0.8rem", color: "var(--bb-ink-secondary)" }}>
                        {row.authRequirement}
                      </td>
                      <td>
                        <span
                          className={
                            row.selectedForV1 ? "bb-pill bb-pill-bid" : "bb-pill bb-pill-demo"
                          }
                        >
                          {row.selectedForV1 ? "Active Adapter" : "Deferred / Not Used"}
                        </span>
                      </td>
                      <td style={{ fontSize: "0.8rem", color: "var(--bb-ink-secondary)" }}>
                        {row.rationale}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {!feed.profileConfigured && tab !== "analyzed" && (
        <div
          className="bb-banner-warn"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            flexWrap: "wrap",
          }}
        >
          <span>
            Complete your Company Profile to personalize &ldquo;For you&rdquo; relevance matching, geographic eligibility, and win fit signals.
          </span>
          <Link href="/company-profile?onboarding=1" className="bb-btn bb-btn-primary">
            Set up Company Profile
          </Link>
        </div>
      )}

      {errorMsg && (
        <div className="bb-banner-error" role="alert">
          {errorMsg}
        </div>
      )}
      {statusMsg && <div className="bb-banner-ok">{statusMsg}</div>}

      {/* Primary Discovery Navigation Tabs */}
      <div className="bb-panel">
        <div
          className="bb-profile-tabs-bar"
          role="tablist"
          aria-label="Opportunity radar views"
          style={{ padding: "0 1.25rem" }}
        >
          {FEED_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active}
                className="bb-profile-tab-btn"
                onClick={() => {
                  setTab(t.id);
                  setPage(1);
                  void loadFeed({ tab: t.id, page: 1 });
                }}
              >
                {t.label}
                {t.id === "analyzed" ? ` (${analyzedBriefEntries.length})` : ""}
                {active && <span className="bb-profile-tab-underline" />}
              </button>
            );
          })}
        </div>

        {tab === "analyzed" ? (
          analyzedBriefEntries.length === 0 ? (
            <EmptyState
              icon={<Compass size={16} strokeWidth={1.75} />}
              title="No deep brief analyses saved yet"
              description="Analyze a brief manually or click 'Analyze opportunity' on any discovered tender to store its deep qualification audit."
              actionLabel="Open Analyzer"
              actionHref="/analyzer?add=1"
            />
          ) : (
            <OpportunitiesTable entries={analyzedBriefEntries} />
          )
        ) : (
          <>
            {/* Search, Sort & Filter Toolbar */}
            <div className="bb-table-toolbar">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPage(1);
                  setSearchQuery(searchInput);
                  void loadFeed({ search: searchInput, page: 1 });
                }}
                style={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: "1 1 280px" }}
              >
                <label className="bb-search-inline" style={{ width: "100%", maxWidth: "380px" }}>
                  <Search
                    size={13}
                    strokeWidth={1.75}
                    style={{ color: "var(--bb-ink-muted)" }}
                    aria-hidden="true"
                  />
                  <input
                    id="radar-search-input"
                    type="text"
                    placeholder="Search tender titles, buyers, or technical keywords…"
                    value={searchInput}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      if (!e.target.value.trim() && searchQuery) {
                        setSearchQuery("");
                        setPage(1);
                        void loadFeed({ search: "", page: 1 });
                      }
                    }}
                  />
                </label>
                <button type="submit" className="bb-btn">
                  Search
                </button>
              </form>

              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem" }}>
                  <span style={{ color: "var(--bb-ink-muted)" }}>Sort</span>
                  <select
                    aria-label="Sort opportunities"
                    value={sortBy}
                    onChange={(e) => {
                      const nextSort = e.target.value as OpportunitySortOption;
                      setSortBy(nextSort);
                      setPage(1);
                      void loadFeed({ sort: nextSort, page: 1 });
                    }}
                    className="bb-input"
                    style={{ width: "auto", padding: "0.35rem 0.6rem", fontSize: "0.82rem" }}
                  >
                    <option value="best_match">Best match</option>
                    <option value="closing_soonest">Closing soonest</option>
                    <option value="newest">Recently published</option>
                    <option value="highest_value">Highest contract value</option>
                  </select>
                </label>

                <button
                  type="button"
                  className="bb-btn"
                  aria-expanded={showFilters}
                  onClick={() => setShowFilters((v) => !v)}
                >
                  <Filter size={13} strokeWidth={1.75} aria-hidden="true" />
                  Filters
                </button>
              </div>
            </div>

            {showFilters && (
              <div className="bb-radar-filters-grid">
                <div>
                  <label className="bb-kicker-mono" htmlFor="radar-filter-source">
                    Source
                  </label>
                  <select
                    id="radar-filter-source"
                    className="bb-input"
                    style={{ marginTop: "0.25rem", padding: "0.4rem 0.55rem", fontSize: "0.82rem" }}
                    value={sourceFilter}
                    onChange={(e) => {
                      const nextSrc = e.target.value as RadarSourceId | "all";
                      setSourceFilter(nextSrc);
                      setPage(1);
                      void loadFeed({ sourceId: nextSrc, page: 1 });
                    }}
                  >
                    <option value="all">All active sources</option>
                    <option value="world_bank">World Bank</option>
                    <option value="uk_contracts_finder">UK Contracts Finder</option>
                  </select>
                </div>

                <div>
                  <label className="bb-kicker-mono" htmlFor="radar-filter-elig">
                    Eligibility
                  </label>
                  <select
                    id="radar-filter-elig"
                    className="bb-input"
                    style={{ marginTop: "0.25rem", padding: "0.4rem 0.55rem", fontSize: "0.82rem" }}
                    value={eligibilityFilter}
                    onChange={(e) => {
                      const nextElig = e.target.value as EligibilityMatchStatus | "all";
                      setEligibilityFilter(nextElig);
                      setPage(1);
                      void loadFeed({ eligibility: nextElig, page: 1 });
                    }}
                  >
                    <option value="all">All eligibility states</option>
                    <option value="likely_eligible">Likely eligible</option>
                    <option value="needs_verification">Verify eligibility</option>
                    <option value="likely_ineligible">Likely ineligible</option>
                  </select>
                </div>

                <div>
                  <label className="bb-kicker-mono" htmlFor="radar-filter-country">
                    Country
                  </label>
                  <select
                    id="radar-filter-country"
                    className="bb-input"
                    style={{ marginTop: "0.25rem", padding: "0.4rem 0.55rem", fontSize: "0.82rem" }}
                    value={countryFilter}
                    onChange={(e) => {
                      const nextCountry = e.target.value;
                      setCountryFilter(nextCountry);
                      setPage(1);
                      void loadFeed({ country: nextCountry, page: 1 });
                    }}
                  >
                    <option value="">All countries</option>
                    {feed.facets.countries.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="bb-kicker-mono" htmlFor="radar-filter-taxonomy">
                    Service Taxonomy
                  </label>
                  <select
                    id="radar-filter-taxonomy"
                    className="bb-input"
                    style={{ marginTop: "0.25rem", padding: "0.4rem 0.55rem", fontSize: "0.82rem" }}
                    value={taxonomyFilter}
                    onChange={(e) => {
                      const nextSvc = e.target.value as NormalizedServiceCategory | "";
                      setTaxonomyFilter(nextSvc);
                      setPage(1);
                      void loadFeed({ service: nextSvc, page: 1 });
                    }}
                  >
                    <option value="">All service categories</option>
                    {NORMALIZED_SERVICE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="bb-kicker-mono" htmlFor="radar-filter-score">
                    Minimum Relevance
                  </label>
                  <select
                    id="radar-filter-score"
                    className="bb-input"
                    style={{ marginTop: "0.25rem", padding: "0.4rem 0.55rem", fontSize: "0.82rem" }}
                    value={String(minScore)}
                    onChange={(e) => {
                      const nextScore = Number(e.target.value);
                      setMinScore(nextScore);
                      setPage(1);
                      void loadFeed({ minScore: nextScore, page: 1 });
                    }}
                  >
                    <option value="0">Any score</option>
                    <option value="40">40+ (Moderate fit)</option>
                    <option value="65">65+ (High fit)</option>
                  </select>
                </div>

                <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: "0.35rem" }}>
                  <label className="bb-checkbox-row" style={{ fontSize: "0.8rem" }}>
                    <input
                      type="checkbox"
                      checked={internationalOnly}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setInternationalOnly(checked);
                        setPage(1);
                        void loadFeed({ internationalOnly: checked, page: 1 });
                      }}
                    />
                    <span>International eligible only</span>
                  </label>
                  <label className="bb-checkbox-row" style={{ fontSize: "0.8rem" }}>
                    <input
                      type="checkbox"
                      checked={excludeExpired}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setExcludeExpired(checked);
                        setPage(1);
                        void loadFeed({ excludeExpired: checked, page: 1 });
                      }}
                    />
                    <span>Hide expired notices</span>
                  </label>
                </div>
              </div>
            )}

            {/* Split Master-Detail Feed */}
            {loading && feed.items.length === 0 ? (
              <div style={{ padding: "3rem", textAlign: "center", color: "var(--bb-ink-muted)" }}>
                Loading matched procurement opportunities…
              </div>
            ) : errorMsg && feed.items.length === 0 ? (
              <div style={{ padding: "1.5rem" }}>
                <ErrorState
                  title="Could not load Opportunity Radar"
                  message={errorMsg}
                />
              </div>
            ) : feed.items.length === 0 ? (
              <div style={{ padding: "1.5rem" }}>
                <EmptyState
                  icon={<Compass size={16} strokeWidth={1.75} />}
                  title={
                    tab === "saved"
                      ? "No saved opportunities yet"
                      : "No opportunities match your filters"
                  }
                  description={
                    tab === "saved"
                      ? "Bookmark opportunities from For you or All opportunities to keep track of them here."
                      : "Try clearing filters or sync the latest notices from World Bank and UK Contracts Finder."
                  }
                />
                {tab !== "saved" && (
                  <div style={{ padding: "0 1.25rem 1.25rem" }}>
                    <button
                      type="button"
                      className="bb-btn bb-btn-dark"
                      disabled={syncing}
                      onClick={() => void handleSyncSources()}
                    >
                      {syncing ? "Syncing…" : "Sync live sources"}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ padding: "1.25rem" }}>
                <div className="bb-radar-split">
                  {/* Left: Discovery Feed List */}
                  <div className="bb-panel bb-radar-list">
                    <div
                      style={{
                        padding: "0.65rem 1.2rem",
                        borderBottom: "1px solid var(--bb-border)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: "0.78rem",
                        color: "var(--bb-ink-muted)",
                      }}
                    >
                      <span>
                        Showing {feed.items.length} of {feed.totalCount} notices
                        {feed.companyName ? ` · matched for ${feed.companyName}` : ""}
                      </span>
                      {loading && <span>Refreshing…</span>}
                    </div>

                    {feed.items.map((item) => {
                      const opp = item.opportunity;
                      const match = item.match;
                      const selected = selectedItem?.opportunity.id === opp.id;
                      const countdown = getDeadlineCountdown(
                        opp.submissionDeadlineAt,
                        opp.isExpired
                      );
                      const eligBadge = getEligibilityBadge(match.eligibilityStatus);
                      const winBadge = getWinBandBadge(match.winProbabilityBand);

                      return (
                        <div
                          key={opp.id}
                          role="button"
                          tabIndex={0}
                          className="bb-radar-row"
                          data-selected={selected}
                          onClick={() => setSelectedId(opp.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedId(opp.id);
                            }
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "flex-start",
                              gap: "0.5rem",
                              marginBottom: "0.35rem",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                              <span className="bb-pill bb-pill-demo">
                                {getSourceShortLabel(opp.sourceId)}
                              </span>
                              {opp.normalizedServiceCategory && (
                                <span className="bb-pill bb-pill-sand">
                                  {opp.normalizedServiceCategory}
                                </span>
                              )}
                              {opp.country && (
                                <span style={{ fontSize: "0.76rem", color: "var(--bb-ink-muted)" }}>
                                  {opp.country}
                                </span>
                              )}
                              {countdown && (
                                <span
                                  className={
                                    opp.isExpired
                                      ? "bb-pill bb-pill-skip"
                                      : "bb-pill bb-pill-flame"
                                  }
                                >
                                  {countdown}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              aria-label={
                                item.userState.isSaved
                                  ? "Remove from saved"
                                  : "Save opportunity"
                              }
                              className="bb-btn"
                              style={{ padding: "0.25rem 0.45rem" }}
                              disabled={actionBusyId === opp.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleSave(item);
                              }}
                            >
                              <Bookmark
                                size={13}
                                strokeWidth={1.85}
                                fill={item.userState.isSaved ? "#FF5833" : "none"}
                                color={item.userState.isSaved ? "#FF5833" : "currentColor"}
                              />
                            </button>
                          </div>

                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: "0.94rem",
                              color: "var(--bs-ink)",
                              lineHeight: 1.35,
                              marginBottom: "0.25rem",
                            }}
                          >
                            {opp.title}
                          </div>

                          <div
                            style={{
                              fontSize: "0.8rem",
                              color: "var(--bb-ink-secondary)",
                              marginBottom: "0.55rem",
                            }}
                          >
                            {opp.buyerOrganization ?? "Buyer not stated"} ·{" "}
                            {formatContractValue(
                              opp.contractValueMin,
                              opp.contractValueMax,
                              opp.contractCurrency
                            )}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                            <span
                              className={
                                match.relevanceTier === "high"
                                  ? "bb-pill bb-pill-flame"
                                  : "bb-pill bb-pill-sand"
                              }
                            >
                              Relevance {match.relevanceScore}/100
                            </span>
                            <span className={eligBadge.className}>
                              {eligBadge.label}
                            </span>
                            <span className={winBadge.className}>
                              {winBadge.label}
                            </span>
                            {item.userState.linkedDecision && (
                              <span
                                className={
                                  item.userState.linkedDecision === "Bid"
                                    ? "bb-pill bb-pill-bid"
                                    : item.userState.linkedDecision === "Ask"
                                      ? "bb-pill bb-pill-ask"
                                      : "bb-pill bb-pill-skip"
                                }
                              >
                                AI: {item.userState.linkedDecision}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Pagination Footer */}
                    <div
                      style={{
                        padding: "0.75rem 1.2rem",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "0.5rem",
                        background: "#fafafa",
                      }}
                    >
                      <span style={{ fontSize: "0.8rem", color: "var(--bb-ink-muted)" }}>
                        Page {feed.page} of {totalPages}
                      </span>
                      <div style={{ display: "flex", gap: "0.4rem" }}>
                        <button
                          type="button"
                          className="bb-btn"
                          disabled={feed.page <= 1 || loading}
                          onClick={() => {
                            const prev = Math.max(1, page - 1);
                            setPage(prev);
                            void loadFeed({ page: prev });
                          }}
                        >
                          <ChevronLeft size={14} />
                          Previous
                        </button>
                        <button
                          type="button"
                          className="bb-btn"
                          disabled={feed.page >= totalPages || loading}
                          onClick={() => {
                            const next = Math.min(totalPages, page + 1);
                            setPage(next);
                            void loadFeed({ page: next });
                          }}
                        >
                          Next
                          <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Right: Opportunity Detail & Actions Panel */}
                  {selectedItem && (
                    <div className="bb-panel bb-radar-detail" style={{ padding: "1.25rem" }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          gap: "0.75rem",
                          flexWrap: "wrap",
                          marginBottom: "0.75rem",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                          <span className="bb-pill bb-pill-demo">
                            {getSourceShortLabel(selectedItem.opportunity.sourceId)}
                          </span>
                          {selectedItem.opportunity.externalReference && (
                            <span className="bb-mono" style={{ fontSize: "0.76rem", color: "var(--bb-ink-muted)" }}>
                              {selectedItem.opportunity.externalReference}
                            </span>
                          )}
                        </div>
                        <a
                          href={selectedItem.opportunity.noticeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="bb-btn"
                          style={{ fontSize: "0.8rem" }}
                        >
                          Original notice
                          <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      </div>

                      <h2
                        style={{
                          fontSize: "1.12rem",
                          fontWeight: 700,
                          color: "var(--bs-ink)",
                          lineHeight: 1.35,
                          marginBottom: "0.35rem",
                        }}
                      >
                        {selectedItem.opportunity.title}
                      </h2>

                      <p
                        style={{
                          fontSize: "0.85rem",
                          color: "var(--bb-ink-secondary)",
                          marginBottom: "1rem",
                        }}
                      >
                        {selectedItem.opportunity.buyerOrganization ?? "Buyer not stated"}
                      </p>

                      {/* Primary Action Bar */}
                      <div
                        style={{
                          display: "flex",
                          gap: "0.5rem",
                          flexWrap: "wrap",
                          marginBottom: "1.1rem",
                        }}
                      >
                        <button
                          type="button"
                          className="bb-btn bb-btn-primary"
                          disabled={analyzingId === selectedItem.opportunity.id}
                          onClick={() => void handleAnalyzeOpportunity(selectedItem)}
                        >
                          <Sparkles size={13} strokeWidth={1.85} aria-hidden="true" />
                          {analyzingId === selectedItem.opportunity.id
                            ? "Analyzing…"
                            : selectedItem.userState.linkedBriefId
                              ? "Open / refresh cached analysis"
                              : "Analyze opportunity"}
                        </button>

                        {selectedItem.userState.linkedBriefId && (
                          <Link
                            href={`/analyzer?brief=${encodeURIComponent(
                              selectedItem.userState.linkedBriefId
                            )}`}
                            className="bb-btn bb-btn-dark"
                          >
                            View qualification verdict
                          </Link>
                        )}

                        <button
                          type="button"
                          className="bb-btn"
                          disabled={actionBusyId === selectedItem.opportunity.id}
                          onClick={() => void handleAddToBidWorkspace(selectedItem)}
                        >
                          <BriefcaseBusiness size={13} strokeWidth={1.8} aria-hidden="true" />
                          {selectedItem.userState.bidWorkspaceStatus
                            ? "In Bid Workspace"
                            : "Add to Bid Workspace"}
                        </button>

                        <button
                          type="button"
                          className="bb-btn bb-btn-dark"
                          disabled={workflowBusy}
                          onClick={() => void handleRunDeepWorkflow(selectedItem)}
                        >
                          <FileText size={13} strokeWidth={1.85} aria-hidden="true" />
                          {workflowBusy
                            ? "Starting workflow…"
                            : workflowJob?.stage === "completed"
                              ? "Open / recheck deep dossier"
                              : "Run deep dossier workflow"}
                        </button>

                        {workflowJob &&
                          workflowJob.stage !== "completed" &&
                          workflowJob.stage !== "failed" &&
                          !workflowJob.cancelRequested && (
                            <button
                              type="button"
                              className="bb-btn"
                              disabled={workflowBusy}
                              onClick={() => void handleCancelWorkflow(workflowJob.id)}
                            >
                              Cancel workflow
                            </button>
                          )}

                        <button
                          type="button"
                          className="bb-btn"
                          disabled={actionBusyId === selectedItem.opportunity.id}
                          onClick={() => void handleToggleSave(selectedItem)}
                        >
                          <Bookmark
                            size={13}
                            strokeWidth={1.8}
                            fill={selectedItem.userState.isSaved ? "#FF5833" : "none"}
                            color={selectedItem.userState.isSaved ? "#FF5833" : "currentColor"}
                          />
                          {selectedItem.userState.isSaved ? "Saved" : "Save"}
                        </button>
                      </div>

                      {/* Structured Notice Metadata */}
                      <div className="bb-radar-meta-grid" style={{ marginBottom: "1rem" }}>
                        <div>
                          <div className="bb-kicker-mono">DEADLINE & TIMEZONE</div>
                          <div style={{ fontSize: "0.84rem", fontWeight: 600, marginTop: "0.2rem" }}>
                            {selectedItem.opportunity.deadlineDisplay ??
                              formatDateShort(selectedItem.opportunity.submissionDeadlineAt)}
                          </div>
                        </div>
                        <div>
                          <div className="bb-kicker-mono">CONTRACT VALUE</div>
                          <div style={{ fontSize: "0.84rem", fontWeight: 600, marginTop: "0.2rem" }}>
                            {formatContractValue(
                              selectedItem.opportunity.contractValueMin,
                              selectedItem.opportunity.contractValueMax,
                              selectedItem.opportunity.contractCurrency
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="bb-kicker-mono">COUNTRY & DELIVERY</div>
                          <div style={{ fontSize: "0.84rem", marginTop: "0.2rem" }}>
                            {selectedItem.opportunity.deliveryLocation ??
                              selectedItem.opportunity.country ??
                              "Not stated"}
                          </div>
                        </div>
                        <div>
                          <div className="bb-kicker-mono">PUBLISHED & SYNCED</div>
                          <div style={{ fontSize: "0.84rem", marginTop: "0.2rem" }}>
                            Pub: {formatDateShort(selectedItem.opportunity.publishedAt)} · Sync:{" "}
                            {formatDateShort(selectedItem.opportunity.lastSyncedAt)}
                          </div>
                        </div>
                        <div>
                          <div className="bb-kicker-mono">SERVICE TAXONOMY</div>
                          <div style={{ fontSize: "0.84rem", fontWeight: 600, marginTop: "0.2rem" }}>
                            {selectedItem.opportunity.normalizedServiceCategory ?? "Other industries"}
                            {selectedItem.opportunity.taxonomyConfidence
                              ? ` (${selectedItem.opportunity.taxonomyConfidence})`
                              : ""}
                          </div>
                        </div>
                        <div>
                          <div className="bb-kicker-mono">PROCUREMENT METHOD</div>
                          <div style={{ fontSize: "0.84rem", marginTop: "0.2rem" }}>
                            {selectedItem.opportunity.procurementMethod ?? "Not stated"}
                          </div>
                        </div>
                      </div>

                      {workflowJob && (
                        <div
                          style={{
                            border: "1px solid var(--bb-border)",
                            borderRadius: "6px",
                            padding: "0.95rem 1rem",
                            marginBottom: "1rem",
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.75rem",
                            background: "#fff",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: "0.5rem",
                              flexWrap: "wrap",
                            }}
                          >
                            <div className="bb-kicker-mono">
                              DEEP INTELLIGENCE WORKFLOW ({workflowJob.stageLabel.toUpperCase()} ·{" "}
                              {workflowJob.progressPercent}%)
                            </div>
                            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                              {workflowJob.cacheHit && (
                                <span className="bb-pill bb-pill-bid">Cached reuse ($0)</span>
                              )}
                              <span className="bb-pill bb-pill-demo">
                                Cost: ${workflowJob.estimatedCostUsd.toFixed(4)}
                              </span>
                              {workflowJob.analysisSummary?.decisionRecommendation && (
                                <span
                                  className={
                                    workflowJob.analysisSummary.decisionRecommendation === "Bid"
                                      ? "bb-pill bb-pill-bid"
                                      : workflowJob.analysisSummary.decisionRecommendation === "Skip"
                                        ? "bb-pill bb-pill-skip"
                                        : "bb-pill bb-pill-ask"
                                  }
                                >
                                  Verdict: {workflowJob.analysisSummary.decisionRecommendation}
                                </span>
                              )}
                            </div>
                          </div>

                          <div
                            style={{
                              height: "6px",
                              background: "var(--bb-cloud)",
                              borderRadius: "3px",
                              overflow: "hidden",
                            }}
                          >
                            <div
                              style={{
                                height: "100%",
                                width: `${workflowJob.progressPercent}%`,
                                background:
                                  workflowJob.stage === "failed"
                                    ? "#b91c1c"
                                    : "#FF5833",
                                transition: "width 0.25s ease",
                              }}
                            />
                          </div>

                          {workflowJob.errorMessage && (
                            <div className="bb-banner-error" style={{ fontSize: "0.8rem" }}>
                              {workflowJob.errorMessage}
                            </div>
                          )}

                          {workflowJob.analysisSummary?.summary && (
                            <div style={{ fontSize: "0.82rem", color: "var(--bb-ink-secondary)" }}>
                              {workflowJob.analysisSummary.summary}
                            </div>
                          )}

                          {workflowDocuments.length > 0 && (
                            <div>
                              <div className="bb-kicker-mono" style={{ marginBottom: "0.3rem" }}>
                                RETRIEVED & HASHED DOCUMENTS ({workflowDocuments.length})
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                                {workflowDocuments.map((d) => (
                                  <div
                                    key={d.id}
                                    style={{
                                      fontSize: "0.78rem",
                                      color: "var(--bb-ink-secondary)",
                                      display: "flex",
                                      gap: "0.45rem",
                                      flexWrap: "wrap",
                                      alignItems: "center",
                                    }}
                                  >
                                    <span style={{ fontWeight: 600 }}>{d.title}</span>
                                    <span className="bb-pill bb-pill-demo">
                                      {d.documentRole} · {d.totalPages}p · {d.extractionStatus}
                                    </span>
                                    <span className="bb-mono" style={{ fontSize: "0.72rem" }}>
                                      sha256:{d.documentHash.slice(0, 10)}
                                    </span>
                                    {d.securityFlags.length > 0 && (
                                      <span className="bb-pill bb-pill-ask">
                                        Flags: {d.securityFlags.join(", ")}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {workflowRequirements.length > 0 && (
                            <div className="bb-table-wrap">
                              <table className="bb-table">
                                <thead>
                                  <tr>
                                    <th>Requirement</th>
                                    <th>Evidence</th>
                                    <th>Company Match</th>
                                    <th>Recommended Action</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {workflowRequirements.map((req) => (
                                    <tr key={req.id}>
                                      <td style={{ fontSize: "0.8rem" }}>
                                        <div style={{ fontWeight: 600 }}>
                                          {req.category} ({req.mandatoryClassification})
                                        </div>
                                        <div>{req.originalRequirementText}</div>
                                      </td>
                                      <td style={{ fontSize: "0.78rem" }}>
                                        <div>{req.evidenceVerificationStatus}</div>
                                        {req.pageNumber && (
                                          <div className="bb-mono">p.{req.pageNumber}</div>
                                        )}
                                      </td>
                                      <td style={{ fontSize: "0.78rem" }}>
                                        <span
                                          className={
                                            req.companyMatchingStatus === "matched" ||
                                            req.companyMatchingStatus === "waived"
                                              ? "bb-pill bb-pill-bid"
                                              : req.companyMatchingStatus === "failed"
                                                ? "bb-pill bb-pill-skip"
                                                : "bb-pill bb-pill-ask"
                                          }
                                        >
                                          {req.companyMatchingStatus}
                                        </span>
                                      </td>
                                      <td style={{ fontSize: "0.78rem", color: "var(--bb-ink-secondary)" }}>
                                        {req.missingInformation ? (
                                          <div>
                                            <strong>Gap:</strong> {req.missingInformation}
                                          </div>
                                        ) : null}
                                        <div>{req.recommendedAction}</div>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Distinct Match, Eligibility, and Win Probability Signals */}
                      <div
                        style={{
                          border: "1px solid var(--bb-border)",
                          borderRadius: "6px",
                          padding: "0.95rem 1rem",
                          marginBottom: "1rem",
                          display: "flex",
                          flexDirection: "column",
                          gap: "0.65rem",
                        }}
                      >
                        <div className="bb-kicker-mono">
                          COMPANY DNA MATCHING SIGNALS (DETERMINISTIC)
                        </div>

                        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                          <span className="bb-pill bb-pill-flame">
                            Relevance: {selectedItem.match.relevanceScore}/100
                          </span>
                          <span
                            className={
                              getEligibilityBadge(selectedItem.match.eligibilityStatus)
                                .className
                            }
                          >
                            {
                              getEligibilityBadge(selectedItem.match.eligibilityStatus)
                                .label
                            }
                          </span>
                          <span
                            className={
                              getWinBandBadge(selectedItem.match.winProbabilityBand)
                                .className
                            }
                          >
                            {
                              getWinBandBadge(selectedItem.match.winProbabilityBand)
                                .label
                            }
                          </span>
                        </div>

                        <div style={{ fontSize: "0.82rem", color: "var(--bb-ink-secondary)" }}>
                          <strong>Eligibility posture:</strong>{" "}
                          {selectedItem.match.eligibilitySummary}
                        </div>

                        <div style={{ fontSize: "0.82rem", color: "var(--bb-ink-secondary)" }}>
                          <strong>Win fit rationale:</strong>{" "}
                          {selectedItem.match.winProbabilityRationale}
                        </div>

                        {selectedItem.match.matchedSignals.length > 0 && (
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                            {selectedItem.match.matchedSignals.map((sig) => (
                              <div
                                key={sig}
                                style={{
                                  fontSize: "0.8rem",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "0.35rem",
                                  color: "#166534",
                                }}
                              >
                                <CheckCircle2 size={13} strokeWidth={2} />
                                <span>{sig}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {selectedItem.match.gapSignals.length > 0 && (
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                            {selectedItem.match.gapSignals.map((gap) => (
                              <div
                                key={gap}
                                style={{
                                  fontSize: "0.8rem",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "0.35rem",
                                  color: "#9a3412",
                                }}
                              >
                                <AlertTriangle size={13} strokeWidth={2} />
                                <span>{gap}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Eligibility Restrictions & Documents */}
                      {(selectedItem.opportunity.eligibilityRestrictions.length > 0 ||
                        selectedItem.opportunity.documents.length > 0) && (
                        <div
                          style={{
                            border: "1px solid var(--bb-border)",
                            borderRadius: "6px",
                            padding: "0.9rem 1rem",
                            marginBottom: "1rem",
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.6rem",
                          }}
                        >
                          {selectedItem.opportunity.eligibilityRestrictions.length > 0 && (
                            <div>
                              <div className="bb-kicker-mono" style={{ marginBottom: "0.3rem" }}>
                                <Globe size={11} style={{ display: "inline", marginRight: "0.25rem" }} />
                                BUYER ELIGIBILITY NOTES
                              </div>
                              <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.82rem", color: "var(--bb-ink-secondary)" }}>
                                {selectedItem.opportunity.eligibilityRestrictions.map((r) => (
                                  <li key={r}>{r}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {selectedItem.opportunity.documents.length > 0 && (
                            <div>
                              <div className="bb-kicker-mono" style={{ marginBottom: "0.3rem" }}>
                                <FileText size={11} style={{ display: "inline", marginRight: "0.25rem" }} />
                                PROCUREMENT DOCUMENTS ({selectedItem.opportunity.documents.length})
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                                {selectedItem.opportunity.documents.map((doc) => (
                                  <a
                                    key={`${doc.id}-${doc.url}`}
                                    href={doc.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      fontSize: "0.82rem",
                                      color: "var(--bs-ink)",
                                      textDecoration: "underline",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "0.3rem",
                                    }}
                                  >
                                    {doc.title}
                                    <ExternalLink size={11} />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Notice Description */}
                      <div>
                        <div className="bb-kicker-mono" style={{ marginBottom: "0.4rem" }}>
                          <Clock size={11} style={{ display: "inline", marginRight: "0.25rem" }} />
                          OPPORTUNITY DESCRIPTION
                        </div>
                        <div
                          style={{
                            fontSize: "0.85rem",
                            lineHeight: 1.55,
                            color: "var(--bb-ink-secondary)",
                            whiteSpace: "pre-wrap",
                          }}
                        >
                          {selectedItem.opportunity.description}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
