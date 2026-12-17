"use client";

import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BriefcaseBusiness,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Columns2,
  Compass,
  ExternalLink,
  FileText,
  Filter,
  Globe,
  Layers,
  List,
  MapPin,
  MoreHorizontal,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Target,
  X,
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

function formatDatePretty(iso: string | null): string {
  if (!iso) return "Not stated";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getDeadlineCountdown(iso: string | null, isExpired: boolean): string | null {
  if (!iso) return null;
  if (isExpired) return "Expired";
  const diffDays = Math.ceil((Date.parse(iso) - Date.now()) / 86400_000);
  if (diffDays < 0) return "Expired";
  if (diffDays === 0) return "Due today";
  if (diffDays === 1) return "1 day";
  return `${diffDays} days`;
}

function MatchRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const r = 18;
  const c = 2 * Math.PI * r;
  const dashOffset = c * (1 - clamped / 100);
  const strokeColor = clamped >= 65 ? "#2e6f40" : clamped >= 40 ? "#4f8a5e" : "#7ca886";
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="23" cy="23" r={r} fill="none" stroke="#e6e7ea" strokeWidth="4" />
      <circle
        cx="23"
        cy="23"
        r={r}
        fill="none"
        stroke={strokeColor}
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={dashOffset}
        transform="rotate(-90 23 23)"
      />
      <text
        x="23"
        y="26"
        textAnchor="middle"
        fontSize="11"
        fontWeight="600"
        fill="#171717"
      >
        {clamped}%
      </text>
    </svg>
  );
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
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<
    "overview" | "requirements" | "analysis" | "documents"
  >("overview");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [renderNowMs] = useState(() => Date.now());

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
  const strongMatchesCount = feed.items.filter(
    (it) => it.match.relevanceScore >= 65 || it.match.relevanceTier === "high"
  ).length;
  const savedCount =
    tab === "saved"
      ? feed.totalCount
      : feed.items.filter((it) => it.userState.isSaved).length;
  const closingSoonCount =
    tab === "closing_soon"
      ? feed.totalCount
      : feed.items.filter((it) => {
          if (!it.opportunity.submissionDeadlineAt || it.opportunity.isExpired) return false;
          const days = Math.ceil(
            (Date.parse(it.opportunity.submissionDeadlineAt) - renderNowMs) / 86400_000
          );
          return days >= 0 && days <= 14;
        }).length;
  const connectedSourcesCount = feed.sources.filter(
    (s) => s.lastStatus === "healthy" || s.totalSyncedCount > 0
  ).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.95rem" }}>
      {/* 4-Card KPI Strip */}
      <div className="bs-kpi-grid">
        <div className="bs-kpi-card">
          <div className="bs-kpi-label">
            <Layers size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Available tenders</span>
          </div>
          <div className="bs-kpi-value-row">
            <span className="bs-kpi-value">{feed.totalCount}</span>
          </div>
        </div>

        <div className="bs-kpi-card">
          <div className="bs-kpi-label">
            <Target size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Strong matches</span>
          </div>
          <div className="bs-kpi-value-row">
            <span className="bs-kpi-value">{strongMatchesCount}</span>
          </div>
        </div>

        <div className="bs-kpi-card">
          <div className="bs-kpi-label">
            <Bookmark size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Saved tenders</span>
          </div>
          <div className="bs-kpi-value-row">
            <span className="bs-kpi-value">{savedCount}</span>
          </div>
        </div>

        <div className="bs-kpi-card">
          <div className="bs-kpi-label">
            <Clock size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Closing soon</span>
          </div>
          <div className="bs-kpi-value-row">
            <span className="bs-kpi-value">{closingSoonCount}</span>
          </div>
        </div>
      </div>

      {/* Connected Sources Banner */}
      <div className="bs-source-strip">
        <div className="bs-source-strip-left">
          <span className="bs-source-dot" aria-hidden="true" />
          <span style={{ fontWeight: 500 }}>
            {connectedSourcesCount} tender source{connectedSourcesCount === 1 ? "" : "s"} connected
          </span>
          <span style={{ color: "#4b5563", fontSize: "0.8rem" }}>
            · {feed.aiUsage.callsLast30Days} AI runs ({feed.aiUsage.cacheHitsLast30Days} cached)
            {budgetStatus
              ? ` · $${budgetStatus.dailySpendUsd.toFixed(4)} / $${budgetStatus.policy.dailyLimitUsd.toFixed(2)} daily`
              : ""}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <button
            type="button"
            onClick={() => void handleSyncSources()}
            disabled={syncing}
            style={{
              border: 0,
              background: "transparent",
              padding: 0,
              fontSize: "0.82rem",
              fontWeight: 500,
              color: "#374151",
              cursor: syncing ? "wait" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.3rem",
            }}
          >
            <RefreshCw size={12} className={syncing ? "animate-spin" : undefined} />
            {syncing ? "Syncing…" : "Sync now"}
          </button>
          <button
            type="button"
            onClick={() => setShowSourcesDrawer((v) => !v)}
            style={{
              border: 0,
              background: "transparent",
              padding: 0,
              fontSize: "0.82rem",
              fontWeight: 600,
              color: "#171717",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.3rem",
            }}
          >
            Manage sources
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      {showSourcesDrawer && (
        <div className="bs-table-shell" style={{ padding: "1rem 1.15rem" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "0.75rem",
              flexWrap: "wrap",
              gap: "0.5rem",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>
                Procurement Data Source Feasibility & Adapter Health
              </div>
              <div style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                Verified API availability across 6 major official procurement portals.
              </div>
            </div>
            <button
              type="button"
              className="bs-btn-soft"
              onClick={() => setShowSourcesDrawer(false)}
            >
              Close
            </button>
          </div>
          <div className="bs-table-scroll">
            <table className="bs-radar-table">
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
                    <td style={{ fontSize: "0.8rem", color: "#4b5563" }}>
                      {row.authRequirement}
                    </td>
                    <td>
                      <span
                        className={
                          row.selectedForV1 ? "bb-pill bb-pill-bid" : "bb-pill bb-pill-demo"
                        }
                      >
                        {row.selectedForV1 ? "Active Adapter" : "Deferred"}
                      </span>
                    </td>
                    <td style={{ fontSize: "0.8rem", color: "#4b5563" }}>
                      {row.rationale}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!feed.profileConfigured && tab !== "analyzed" && (
        <div
          className="bb-banner-warn"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            flexWrap: "wrap",
            borderRadius: "8px",
          }}
        >
          <span>
            Complete your Company Profile to personalize &ldquo;For you&rdquo; relevance matching, geographic eligibility, and win fit signals.
          </span>
          <Link href="/company-profile?onboarding=1" className="bs-btn-ink">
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

      {/* Underline Navigation Tabs */}
      <div className="bs-tabs-bar" role="tablist" aria-label="Opportunity radar views">
        {FEED_TABS.map((t) => {
          const active = tab === t.id;
          const badgeCount =
            t.id === "all"
              ? feed.totalCount
              : t.id === "for_you"
                ? strongMatchesCount
                : t.id === "saved"
                  ? savedCount
                  : t.id === "closing_soon"
                    ? closingSoonCount
                    : t.id === "analyzed"
                      ? analyzedBriefEntries.length
                      : null;

          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-active={active}
              className="bs-tab-btn"
              onClick={() => {
                setTab(t.id);
                setPage(1);
                void loadFeed({ tab: t.id, page: 1 });
              }}
            >
              <span>{t.id === "for_you" ? "Recommended" : t.label}</span>
              {badgeCount !== null && <span className="bs-count-pill">{badgeCount}</span>}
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
          {/* Search, Filters, Sort & View Controls */}
          <div className="bs-controls-row">
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flex: "1 1 320px", flexWrap: "wrap" }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPage(1);
                  setSearchQuery(searchInput);
                  void loadFeed({ search: searchInput, page: 1 });
                }}
                className="bs-search-box"
              >
                <Search size={14} strokeWidth={1.75} color="#9ca3af" aria-hidden="true" />
                <input
                  id="radar-search-input"
                  type="text"
                  placeholder="Search opportunities, buyers, or keywords..."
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
              </form>

              <button
                type="button"
                className="bs-btn-soft"
                aria-expanded={showFilters}
                onClick={() => setShowFilters((v) => !v)}
              >
                <Filter size={13} strokeWidth={1.75} aria-hidden="true" />
                Filters
              </button>

              <select
                aria-label="Sort opportunities"
                value={sortBy}
                onChange={(e) => {
                  const nextSort = e.target.value as OpportunitySortOption;
                  setSortBy(nextSort);
                  setPage(1);
                  void loadFeed({ sort: nextSort, page: 1 });
                }}
                className="bs-btn-soft"
              >
                <option value="best_match">Best match</option>
                <option value="closing_soonest">Closing soonest</option>
                <option value="newest">Recently published</option>
                <option value="highest_value">Highest contract value</option>
              </select>
            </div>

            <div style={{ display: "inline-flex", border: "1px solid #e6e7ea", borderRadius: "8px", overflow: "hidden" }}>
              <button
                type="button"
                aria-label="List view"
                onClick={() => setInspectorOpen(false)}
                style={{
                  border: 0,
                  padding: "0.42rem 0.6rem",
                  background: !inspectorOpen ? "#f3f4f6" : "#ffffff",
                  color: !inspectorOpen ? "#171717" : "#6b7280",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                <List size={15} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label="Split inspector view"
                onClick={() => setInspectorOpen(true)}
                style={{
                  border: 0,
                  borderLeft: "1px solid #e6e7ea",
                  padding: "0.42rem 0.6rem",
                  background: inspectorOpen ? "#f3f4f6" : "#ffffff",
                  color: inspectorOpen ? "#171717" : "#6b7280",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                <Columns2 size={15} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {showFilters && (
            <div className="bb-radar-filters-grid" style={{ border: "1px solid #e6e7ea", borderRadius: "10px" }}>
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

          {/* Main Workbench: Table + Right Inspector */}
          {loading && feed.items.length === 0 ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#6b7280" }}>
              Loading matched procurement opportunities…
            </div>
          ) : errorMsg && feed.items.length === 0 ? (
            <ErrorState title="Could not load Opportunity Radar" message={errorMsg} />
          ) : feed.items.length === 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <EmptyState
                icon={<Compass size={16} strokeWidth={1.75} />}
                title={
                  tab === "saved"
                    ? "No saved opportunities yet"
                    : "No opportunities match your filters"
                }
                description={
                  tab === "saved"
                    ? "Bookmark opportunities to keep track of them here."
                    : "Try clearing filters or sync the latest notices from World Bank and UK Contracts Finder."
                }
              />
              {tab !== "saved" && (
                <div>
                  <button
                    type="button"
                    className="bs-btn-ink"
                    disabled={syncing}
                    onClick={() => void handleSyncSources()}
                  >
                    {syncing ? "Syncing…" : "Sync live sources"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              className="bs-workbench"
              data-inspector={inspectorOpen && selectedItem ? "open" : "closed"}
            >
              {/* Left: Clean Data Table */}
              <div className="bs-table-shell">
                <div className="bs-table-scroll">
                  <table className="bs-radar-table">
                    <thead>
                      <tr>
                        <th style={{ width: "36px" }}>
                          <input
                            type="checkbox"
                            aria-label="Select all visible opportunities"
                            checked={
                              feed.items.length > 0 &&
                              feed.items.every((it) => selectedIds.has(it.opportunity.id))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedIds(
                                  new Set(feed.items.map((it) => it.opportunity.id))
                                );
                              } else {
                                setSelectedIds(new Set());
                              }
                            }}
                          />
                        </th>
                        <th>Opportunity</th>
                        <th>Source</th>
                        <th>Value</th>
                        <th>Deadline</th>
                        <th>Match ↑</th>
                        <th style={{ width: "68px" }} />
                      </tr>
                    </thead>
                    <tbody>
                      {feed.items.map((item) => {
                        const opp = item.opportunity;
                        const match = item.match;
                        const selected = selectedItem?.opportunity.id === opp.id;
                        const countdown = getDeadlineCountdown(
                          opp.submissionDeadlineAt,
                          opp.isExpired
                        );
                        const matchTier =
                          match.relevanceScore >= 65
                            ? "high"
                            : match.relevanceScore >= 40
                              ? "mid"
                              : "low";
                        const valText = formatContractValue(
                          opp.contractValueMin,
                          opp.contractValueMax,
                          opp.contractCurrency
                        );

                        return (
                          <tr
                            key={opp.id}
                            className="bs-radar-tr"
                            data-selected={selected}
                            onClick={() => {
                              setSelectedId(opp.id);
                              setInspectorOpen(true);
                            }}
                          >
                            <td onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                aria-label={`Select ${opp.title}`}
                                checked={selectedIds.has(opp.id)}
                                onChange={(e) => {
                                  setSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(opp.id);
                                    else next.delete(opp.id);
                                    return next;
                                  });
                                }}
                              />
                            </td>
                            <td>
                              <div
                                style={{
                                  fontWeight: 600,
                                  color: "#171717",
                                  lineHeight: 1.35,
                                  marginBottom: "0.18rem",
                                }}
                              >
                                {opp.title}
                              </div>
                              <div style={{ fontSize: "0.78rem", color: "#6b7280" }}>
                                {opp.buyerOrganization ?? "Buyer not stated"}
                              </div>
                            </td>
                            <td>
                              <span className="bs-source-badge">
                                {getSourceShortLabel(opp.sourceId)}
                              </span>
                              <div
                                style={{
                                  fontSize: "0.74rem",
                                  color: "#6b7280",
                                  marginTop: "0.2rem",
                                }}
                              >
                                {opp.country ?? "Global"}
                              </div>
                            </td>
                            <td
                              style={{
                                fontVariantNumeric: "tabular-nums",
                                fontWeight: 500,
                                color: valText === "Not stated" ? "#9ca3af" : "#171717",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {valText === "Not stated" ? "—" : valText}
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              <div
                                style={{
                                  fontWeight: 500,
                                  color: opp.isExpired ? "#b91c1c" : "#171717",
                                }}
                              >
                                {countdown ?? "—"}
                              </div>
                              <div style={{ fontSize: "0.74rem", color: "#6b7280" }}>
                                {formatDatePretty(opp.submissionDeadlineAt)}
                              </div>
                            </td>
                            <td>
                              <span className="bs-match-pill" data-tier={matchTier}>
                                {Math.round(match.relevanceScore)}%
                              </span>
                            </td>
                            <td onClick={(e) => e.stopPropagation()}>
                              <div style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                                <button
                                  type="button"
                                  aria-label={
                                    item.userState.isSaved
                                      ? "Remove from saved"
                                      : "Save opportunity"
                                  }
                                  disabled={actionBusyId === opp.id}
                                  onClick={() => void handleToggleSave(item)}
                                  style={{
                                    border: 0,
                                    background: "transparent",
                                    padding: "0.25rem",
                                    cursor: "pointer",
                                    color: item.userState.isSaved ? "#2e6f40" : "#6b7280",
                                  }}
                                >
                                  <Bookmark
                                    size={15}
                                    strokeWidth={1.75}
                                    fill={item.userState.isSaved ? "#2e6f40" : "none"}
                                  />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Inspect opportunity"
                                  onClick={() => {
                                    setSelectedId(opp.id);
                                    setInspectorOpen(true);
                                  }}
                                  style={{
                                    border: 0,
                                    background: "transparent",
                                    padding: "0.25rem",
                                    cursor: "pointer",
                                    color: "#6b7280",
                                  }}
                                >
                                  <MoreHorizontal size={15} strokeWidth={1.75} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Footer */}
                <div
                  style={{
                    padding: "0.7rem 1rem",
                    borderTop: "1px solid #e6e7ea",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.5rem",
                    background: "#fafafa",
                  }}
                >
                  <span style={{ fontSize: "0.78rem", color: "#6b7280" }}>
                    Page {feed.page} of {totalPages}
                    {loading ? " · Refreshing…" : ""}
                  </span>
                  <div style={{ display: "flex", gap: "0.4rem" }}>
                    <button
                      type="button"
                      className="bs-btn-soft"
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
                      className="bs-btn-soft"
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

              {/* Right: Clean Opportunity Inspector Drawer */}
              {inspectorOpen && selectedItem && (
                <aside className="bs-inspector" aria-label="Opportunity inspector">
                  <div className="bs-inspector-body">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        marginBottom: "0.85rem",
                      }}
                    >
                      <span className="bs-source-badge">
                        {getSourceShortLabel(selectedItem.opportunity.sourceId)}
                      </span>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                        <button
                          type="button"
                          aria-label={
                            selectedItem.userState.isSaved
                              ? "Remove from saved"
                              : "Save opportunity"
                          }
                          disabled={actionBusyId === selectedItem.opportunity.id}
                          onClick={() => void handleToggleSave(selectedItem)}
                          style={{
                            border: 0,
                            background: "transparent",
                            padding: "0.25rem",
                            cursor: "pointer",
                            color: selectedItem.userState.isSaved ? "#2e6f40" : "#6b7280",
                          }}
                        >
                          <Bookmark
                            size={15}
                            strokeWidth={1.75}
                            fill={selectedItem.userState.isSaved ? "#2e6f40" : "none"}
                          />
                        </button>
                        <a
                          href={selectedItem.opportunity.noticeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open original notice"
                          style={{ color: "#6b7280", padding: "0.25rem", display: "inline-flex" }}
                        >
                          <ExternalLink size={15} strokeWidth={1.75} />
                        </a>
                        <button
                          type="button"
                          aria-label="Close inspector"
                          onClick={() => setInspectorOpen(false)}
                          style={{
                            border: 0,
                            background: "transparent",
                            padding: "0.25rem",
                            cursor: "pointer",
                            color: "#6b7280",
                          }}
                        >
                          <X size={16} strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    <h2
                      style={{
                        margin: 0,
                        fontSize: "1.08rem",
                        fontWeight: 600,
                        color: "#171717",
                        lineHeight: 1.35,
                      }}
                    >
                      {selectedItem.opportunity.title}
                    </h2>
                    <div
                      style={{
                        fontSize: "0.82rem",
                        color: "#6b7280",
                        marginTop: "0.25rem",
                      }}
                    >
                      {selectedItem.opportunity.buyerOrganization ?? "Buyer not stated"}
                    </div>

                    {/* Value + Deadline 2-column Strip */}
                    <div className="bs-inspector-metrics">
                      <div style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem" }}>
                        <Coins size={16} strokeWidth={1.65} color="#6b7280" style={{ marginTop: "2px" }} />
                        <div>
                          <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#171717" }}>
                            {formatContractValue(
                              selectedItem.opportunity.contractValueMin,
                              selectedItem.opportunity.contractValueMax,
                              selectedItem.opportunity.contractCurrency
                            )}
                          </div>
                          <div style={{ fontSize: "0.74rem", color: "#6b7280" }}>
                            Contract value
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem" }}>
                        <Calendar size={16} strokeWidth={1.65} color="#6b7280" style={{ marginTop: "2px" }} />
                        <div>
                          <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#171717" }}>
                            {formatDatePretty(selectedItem.opportunity.submissionDeadlineAt)}
                          </div>
                          <div style={{ fontSize: "0.74rem", color: "#6b7280" }}>
                            Submission deadline
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Sub-tabs: Overview / Requirements / Analysis / Documents */}
                    <div className="bs-inspector-tabs" role="tablist">
                      {(
                        [
                          { id: "overview", label: "Overview" },
                          { id: "requirements", label: "Requirements" },
                          { id: "analysis", label: "Analysis" },
                          { id: "documents", label: "Documents" },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={inspectorTab === t.id}
                          data-active={inspectorTab === t.id}
                          className="bs-inspector-tab"
                          onClick={() => setInspectorTab(t.id)}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    {inspectorTab === "overview" && (
                      <div>
                        <div style={{ fontSize: "0.84rem", fontWeight: 600, color: "#171717", marginBottom: "0.35rem" }}>
                          Summary
                        </div>
                        <p
                          style={{
                            margin: 0,
                            fontSize: "0.82rem",
                            lineHeight: 1.55,
                            color: "#4b5563",
                            display: "-webkit-box",
                            WebkitLineClamp: 5,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {selectedItem.opportunity.description}
                        </p>

                        <div className="bs-meta-kv">
                          <div style={{ color: "#6b7280", display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                            <Tag size={13} />
                            Contract type
                          </div>
                          <div style={{ color: "#171717", fontWeight: 500 }}>
                            {selectedItem.opportunity.normalizedServiceCategory ?? "Services"}
                          </div>

                          <div style={{ color: "#6b7280", display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                            <MapPin size={13} />
                            Location
                          </div>
                          <div style={{ color: "#171717", fontWeight: 500 }}>
                            {selectedItem.opportunity.deliveryLocation ??
                              selectedItem.opportunity.country ??
                              "Not stated"}
                          </div>

                          <div style={{ color: "#6b7280", display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                            <Building2 size={13} />
                            Buyer
                          </div>
                          <div style={{ color: "#171717", fontWeight: 500 }}>
                            {selectedItem.opportunity.buyerOrganization ?? "Not stated"}
                          </div>

                          <div style={{ color: "#6b7280", display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                            <Clock size={13} />
                            Method
                          </div>
                          <div style={{ color: "#171717", fontWeight: 500 }}>
                            {selectedItem.opportunity.procurementMethod ?? "Not stated"}
                          </div>

                          <div style={{ color: "#6b7280", display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                            <Globe size={13} />
                            Reference
                          </div>
                          <div className="bb-mono" style={{ color: "#171717", fontSize: "0.78rem" }}>
                            {selectedItem.opportunity.externalReference ??
                              selectedItem.opportunity.externalId}
                          </div>
                        </div>

                        {selectedItem.opportunity.revisionHistory &&
                          selectedItem.opportunity.revisionHistory.length > 1 && (
                            <div
                              style={{
                                marginTop: "0.85rem",
                                padding: "0.65rem 0.75rem",
                                border: "1px solid #e6e7ea",
                                borderRadius: "8px",
                                background: "#fafafa",
                                fontSize: "0.78rem",
                                color: "#4b5563",
                              }}
                            >
                              {selectedItem.opportunity.revisionHistory.length} revisions merged · Latest pub{" "}
                              {formatDateShort(selectedItem.opportunity.publishedAt)}
                            </div>
                          )}

                        <div style={{ fontSize: "0.84rem", fontWeight: 600, color: "#171717", marginTop: "1rem", marginBottom: "0.45rem" }}>
                          Qualification analysis
                        </div>
                        <button
                          type="button"
                          className="bs-qual-card"
                          onClick={() => setInspectorTab("analysis")}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                            <MatchRing score={selectedItem.match.relevanceScore} />
                            <div>
                              <div style={{ fontSize: "0.86rem", fontWeight: 600, color: "#171717" }}>
                                {selectedItem.match.relevanceScore >= 65
                                  ? "Strong match"
                                  : selectedItem.match.relevanceScore >= 40
                                    ? "Moderate match"
                                    : "Low match"}
                              </div>
                              <div style={{ fontSize: "0.77rem", color: "#6b7280", lineHeight: 1.4 }}>
                                {selectedItem.match.eligibilitySummary}
                              </div>
                            </div>
                          </div>
                          <ChevronRight size={16} color="#6b7280" />
                        </button>
                      </div>
                    )}

                    {inspectorTab === "requirements" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                        {workflowRequirements.length > 0 ? (
                          workflowRequirements.map((req) => (
                            <div
                              key={req.id}
                              style={{
                                border: "1px solid #e6e7ea",
                                borderRadius: "8px",
                                padding: "0.65rem 0.75rem",
                                fontSize: "0.8rem",
                              }}
                            >
                              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", marginBottom: "0.25rem" }}>
                                <span style={{ fontWeight: 600, color: "#171717" }}>
                                  {req.category} ({req.mandatoryClassification})
                                </span>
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
                              </div>
                              <div style={{ color: "#374151" }}>{req.originalRequirementText}</div>
                              {req.missingInformation && (
                                <div style={{ color: "#9a3412", marginTop: "0.25rem", fontSize: "0.76rem" }}>
                                  Gap: {req.missingInformation}
                                </div>
                              )}
                            </div>
                          ))
                        ) : (
                          <div style={{ fontSize: "0.82rem", color: "#6b7280", lineHeight: 1.5 }}>
                            No extracted requirements yet. Run the deep dossier workflow or analyze this opportunity to extract verbatim verified requirements.
                            <div style={{ marginTop: "0.75rem" }}>
                              <button
                                type="button"
                                className="bs-btn-ink"
                                disabled={workflowBusy}
                                onClick={() => void handleRunDeepWorkflow(selectedItem)}
                              >
                                <FileText size={13} />
                                {workflowBusy ? "Starting…" : "Extract requirements"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {inspectorTab === "analysis" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                          <span className={getEligibilityBadge(selectedItem.match.eligibilityStatus).className}>
                            {getEligibilityBadge(selectedItem.match.eligibilityStatus).label}
                          </span>
                          <span className={getWinBandBadge(selectedItem.match.winProbabilityBand).className}>
                            {getWinBandBadge(selectedItem.match.winProbabilityBand).label}
                          </span>
                        </div>

                        <div style={{ fontSize: "0.81rem", color: "#4b5563" }}>
                          {selectedItem.match.winProbabilityRationale}
                        </div>

                        {selectedItem.match.matchedSignals.map((sig) => (
                          <div key={sig} style={{ fontSize: "0.79rem", display: "flex", alignItems: "center", gap: "0.35rem", color: "#166534" }}>
                            <CheckCircle2 size={13} />
                            <span>{sig}</span>
                          </div>
                        ))}

                        {selectedItem.match.gapSignals.map((gap) => (
                          <div key={gap} style={{ fontSize: "0.79rem", display: "flex", alignItems: "center", gap: "0.35rem", color: "#9a3412" }}>
                            <AlertTriangle size={13} />
                            <span>{gap}</span>
                          </div>
                        ))}

                        {workflowJob && (
                          <div style={{ border: "1px solid #e6e7ea", borderRadius: "8px", padding: "0.75rem", background: "#fafafa" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", fontWeight: 600 }}>
                              <span>{workflowJob.stageLabel} ({workflowJob.progressPercent}%)</span>
                              <span>${workflowJob.estimatedCostUsd.toFixed(4)}</span>
                            </div>
                            {workflowJob.analysisSummary?.summary && (
                              <div style={{ fontSize: "0.79rem", color: "#4b5563", marginTop: "0.4rem" }}>
                                {workflowJob.analysisSummary.summary}
                              </div>
                            )}
                            {workflowJob.stage !== "completed" &&
                              workflowJob.stage !== "failed" &&
                              !workflowJob.cancelRequested && (
                                <button
                                  type="button"
                                  className="bs-btn-soft"
                                  style={{ marginTop: "0.5rem" }}
                                  disabled={workflowBusy}
                                  onClick={() => void handleCancelWorkflow(workflowJob.id)}
                                >
                                  Cancel workflow
                                </button>
                              )}
                          </div>
                        )}

                        <button
                          type="button"
                          className="bs-btn-soft"
                          disabled={workflowBusy}
                          onClick={() => void handleRunDeepWorkflow(selectedItem)}
                        >
                          <Sparkles size={13} />
                          {workflowBusy
                            ? "Running deep workflow…"
                            : workflowJob?.stage === "completed"
                              ? "Recheck deep dossier workflow"
                              : "Run deep dossier workflow"}
                        </button>
                      </div>
                    )}

                    {inspectorTab === "documents" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                        {selectedItem.opportunity.documents.length === 0 &&
                        workflowDocuments.length === 0 ? (
                          <div style={{ fontSize: "0.82rem", color: "#6b7280" }}>
                            No separate attachments listed. Primary notice available via Original notice link.
                          </div>
                        ) : (
                          <>
                            {selectedItem.opportunity.documents.map((doc) => (
                              <a
                                key={`${doc.id}-${doc.url}`}
                                href={doc.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="bs-btn-soft"
                                style={{ justifyContent: "space-between" }}
                              >
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {doc.title}
                                </span>
                                <ExternalLink size={12} />
                              </a>
                            ))}
                            {workflowDocuments.map((d) => (
                              <div
                                key={d.id}
                                style={{
                                  border: "1px solid #e6e7ea",
                                  borderRadius: "8px",
                                  padding: "0.55rem 0.7rem",
                                  fontSize: "0.78rem",
                                  color: "#4b5563",
                                }}
                              >
                                <div style={{ fontWeight: 600, color: "#171717" }}>{d.title}</div>
                                <div>
                                  {d.documentRole} · {d.totalPages}p · {d.extractionStatus}
                                </div>
                              </div>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Sticky Bottom Inspector CTA Bar */}
                  <div className="bs-inspector-footer">
                    {selectedItem.userState.linkedBriefId ? (
                      <Link
                        href={`/analyzer?brief=${encodeURIComponent(
                          selectedItem.userState.linkedBriefId
                        )}`}
                        className="bs-btn-ink"
                      >
                        <span>View full analysis</span>
                        <ArrowRight size={14} />
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="bs-btn-ink"
                        disabled={analyzingId === selectedItem.opportunity.id}
                        onClick={() => void handleAnalyzeOpportunity(selectedItem)}
                      >
                        <span>
                          {analyzingId === selectedItem.opportunity.id
                            ? "Analyzing…"
                            : "View full analysis"}
                        </span>
                        <ArrowRight size={14} />
                      </button>
                    )}

                    <button
                      type="button"
                      className="bs-btn-soft"
                      style={{ justifyContent: "center" }}
                      disabled={actionBusyId === selectedItem.opportunity.id}
                      onClick={() => void handleAddToBidWorkspace(selectedItem)}
                    >
                      <BriefcaseBusiness size={14} strokeWidth={1.75} />
                      <span>
                        {selectedItem.userState.bidWorkspaceStatus
                          ? "In workspace"
                          : "Add to workspace"}
                      </span>
                    </button>
                  </div>
                </aside>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
