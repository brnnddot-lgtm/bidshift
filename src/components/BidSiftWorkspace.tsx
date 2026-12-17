"use client";

import { motion } from "framer-motion";
import { FileText, Plus, RefreshCw, Upload } from "lucide-react";
import React, { useMemo, useRef, useState } from "react";
import { MotionPanel } from "./MotionPrimitives";
import { PageHeader } from "./StateViews";
import { DEMO_ENTRIES } from "../lib/demo-entries";
import type { BriefAnalysisResult, Decision, SubmissionMethod } from "../lib/types";
import {
  extractExplicitBuyer,
  filterBriefEntries,
  findUnsupportedForField,
  formatRoleLabel,
  getDeadlineTimezoneDisplay,
  getEmailEvidenceStatus,
  getVerificationItems,
  type DecisionFilter,
  type WorkspaceBriefEntry,
} from "../lib/workspace-helpers";

const DECISION_FILTERS: readonly DecisionFilter[] = ["All", "Bid", "Ask", "Skip"];
const MAX_PDF_UPLOAD_BYTES = 10 * 1024 * 1024;
type AddBriefMode = "pdf" | "text";

function decisionPillClass(decision: Decision): string {
  switch (decision) {
    case "Bid":
      return "bb-pill bb-pill-bid";
    case "Ask":
      return "bb-pill bb-pill-ask";
    case "Skip":
      return "bb-pill bb-pill-skip";
  }
}

function formatSubmissionMethodLabel(method: SubmissionMethod): string {
  switch (method) {
    case "email":
      return "Email";
    case "portal":
      return "Online portal";
    case "physical":
      return "Physical mail / hand delivery";
    case "email_and_physical":
      return "Email and physical";
    case "not_stated":
      return "Not stated";
  }
}

function formatOverseasLabel(status: BriefAnalysisResult["overseasEligibility"]["status"]): string {
  switch (status) {
    case "eligible":
      return "Overseas firms allowed";
    case "ineligible":
      return "Overseas firms excluded";
    case "not_stated":
      return "Overseas eligibility not stated";
  }
}

function formatDeadlineWithTimezone(analysis: BriefAnalysisResult): string | null {
  const value = analysis.deadline.value;
  const tz = getDeadlineTimezoneDisplay(analysis);
  if (!value) {
    return tz && tz !== "Timezone not stated" ? `Not stated (${tz})` : null;
  }
  if (!tz) return value;
  if (tz === "Timezone not stated") {
    return `${value} (Timezone not stated)`;
  }
  if (value.toLowerCase().includes(tz.toLowerCase())) {
    return value;
  }
  return `${value} (${tz})`;
}

function formatDeadlineStatusLabel(status: BriefAnalysisResult["deadlineStatus"]): string {
  switch (status) {
    case "open":
      return "Open";
    case "expired":
      return "Expired";
    case "conflicting":
      return "Conflicting dates";
    case "ambiguous_timezone":
      return "Timezone missing";
    case "not_stated":
      return "Not stated";
  }
}

function isSafeHttpUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export interface BidSiftWorkspaceProps {
  initialSavedEntries?: WorkspaceBriefEntry[];
  initialLoadError?: string | null;
  initialSelectedId?: string | null;
  initialAdding?: boolean;
  companyName?: string;
  companyConfigured?: boolean;
}

export default function BidSiftWorkspace({
  initialSavedEntries = [],
  initialLoadError = null,
  initialSelectedId = null,
  initialAdding = false,
  companyName = "Your company",
  companyConfigured = true,
}: BidSiftWorkspaceProps) {
  const [savedEntries, setSavedEntries] =
    useState<WorkspaceBriefEntry[]>(initialSavedEntries);
  const entries = useMemo(
    () => [...savedEntries, ...DEMO_ENTRIES],
    [savedEntries]
  );
  const [filter, setFilter] = useState<DecisionFilter>("All");
  const defaultSelected =
    (initialSelectedId && entries.some((e) => e.id === initialSelectedId)
      ? initialSelectedId
      : null) ??
    initialSavedEntries[0]?.id ??
    DEMO_ENTRIES[0].id;
  const [selectedId, setSelectedId] = useState<string>(defaultSelected);
  const [isAdding, setIsAdding] = useState<boolean>(initialAdding);

  const [addMode, setAddMode] = useState<AddBriefMode>("pdf");
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null);
  const [sourceUrlInput, setSourceUrlInput] = useState<string>("");
  const [briefInput, setBriefInput] = useState<string>("");
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isReevaluating, setIsReevaluating] = useState<boolean>(false);
  const [reevaluateError, setReevaluateError] = useState<string | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(initialLoadError);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const pendingAnalysisRef = useRef<{
    briefText: string;
    analysis: BriefAnalysisResult;
  } | null>(null);

  const counts = useMemo(() => {
    return {
      All: entries.length,
      Bid: entries.filter((e) => e.analysis.decision === "Bid").length,
      Ask: entries.filter((e) => e.analysis.decision === "Ask").length,
      Skip: entries.filter((e) => e.analysis.decision === "Skip").length,
    };
  }, [entries]);

  const filteredEntries = useMemo(
    () => filterBriefEntries(entries, filter),
    [entries, filter]
  );

  const selectedEntry = useMemo(
    () => entries.find((e) => e.id === selectedId) ?? filteredEntries[0] ?? null,
    [entries, selectedId, filteredEntries]
  );

  const verificationItems = useMemo(
    () => (selectedEntry ? getVerificationItems(selectedEntry.analysis) : []),
    [selectedEntry]
  );

  function handleSelectEntry(id: string) {
    setSelectedId(id);
    setIsAdding(false);
    setAnalyzeError(null);
    setReevaluateError(null);
  }

  async function handleReevaluateEntry(entryId: string) {
    setIsReevaluating(true);
    setReevaluateError(null);
    try {
      const response = await fetch(
        `/api/briefs/${encodeURIComponent(entryId)}/reevaluate`,
        { method: "POST" }
      );
      const payload = (await response.json().catch(() => null)) as
        | { brief?: WorkspaceBriefEntry; error?: string }
        | null;
      if (!response.ok || !payload?.brief) {
        setReevaluateError(
          payload?.error ?? `Re-evaluation failed (HTTP ${response.status}).`
        );
        return;
      }
      const updated = payload.brief;
      setSavedEntries((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
    } catch (err) {
      setReevaluateError(
        err instanceof Error ? err.message : "Network error while re-evaluating brief."
      );
    } finally {
      setIsReevaluating(false);
    }
  }

  function handleOpenAddForm() {
    setIsAdding(true);
    setAnalyzeError(null);
  }

  async function handleAnalyzeSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = sourceUrlInput.trim();

    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      setAnalyzeError("Source URL must start with http:// or https://, or be left blank.");
      return;
    }

    if (addMode === "pdf") {
      if (!selectedPdfFile) {
        setAnalyzeError("Choose a PDF file before uploading and analyzing.");
        return;
      }

      if (selectedPdfFile.size === 0) {
        setAnalyzeError("Uploaded PDF file is empty.");
        return;
      }

      if (selectedPdfFile.size > MAX_PDF_UPLOAD_BYTES) {
        setAnalyzeError(
          "PDF exceeds the 10 MB size limit. Upload a smaller PDF or switch to Paste text."
        );
        return;
      }

      setIsAnalyzing(true);
      setAnalyzeError(null);

      try {
        const formData = new FormData();
        formData.append("file", selectedPdfFile);
        if (trimmedUrl) {
          formData.append("sourceUrl", trimmedUrl);
        }

        const response = await fetch("/api/analyze-pdf", {
          method: "POST",
          body: formData,
        });

        const payload = (await response.json().catch(() => null)) as
          | { brief?: WorkspaceBriefEntry; error?: string }
          | null;

        if (!response.ok || !payload?.brief) {
          setAnalyzeError(
            payload?.error ??
              `PDF analysis failed (HTTP ${response.status}).`
          );
          return;
        }

        const savedEntry = payload.brief;
        setSavedEntries((prev) => [savedEntry, ...prev]);
        if (filter !== "All" && filter !== savedEntry.analysis.decision) {
          setFilter("All");
        }
        setSelectedId(savedEntry.id);
        setIsAdding(false);
        setSourceUrlInput("");
        setSelectedPdfFile(null);
        if (pdfInputRef.current) {
          pdfInputRef.current.value = "";
        }
        setLoadError(null);
      } catch (err) {
        setAnalyzeError(
          err instanceof Error
            ? err.message
            : "Network error while uploading and analyzing PDF."
        );
      } finally {
        setIsAnalyzing(false);
      }
      return;
    }

    const trimmedBrief = briefInput.trim();
    if (!trimmedBrief) {
      setAnalyzeError("Paste the project brief text before running analysis.");
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeError(null);

    try {
      let analyzedResult: BriefAnalysisResult;

      if (pendingAnalysisRef.current?.briefText === trimmedBrief) {
        analyzedResult = pendingAnalysisRef.current.analysis;
      } else {
        const response = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ brief: trimmedBrief }),
        });

        const payload = (await response.json().catch(() => null)) as
          | (BriefAnalysisResult & { error?: string })
          | { error?: string }
          | null;

        if (!response.ok || !payload || !("decision" in payload)) {
          const message =
            payload && "error" in payload && typeof payload.error === "string"
              ? payload.error
              : `Analysis failed (HTTP ${response.status}).`;
          setAnalyzeError(message);
          return;
        }

        analyzedResult = payload;
      }

      const buyer = extractExplicitBuyer(trimmedBrief);
      const saveResponse = await fetch("/api/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pastedText: trimmedBrief,
          sourceUrl: trimmedUrl.length > 0 ? trimmedUrl : null,
          buyer,
          analysis: analyzedResult,
        }),
      });

      const savePayload = (await saveResponse.json().catch(() => null)) as
        | { brief?: WorkspaceBriefEntry; error?: string }
        | null;

      if (!saveResponse.ok || !savePayload?.brief) {
        pendingAnalysisRef.current = {
          briefText: trimmedBrief,
          analysis: analyzedResult,
        };
        const saveMessage =
          savePayload?.error ??
          `Database save failed (HTTP ${saveResponse.status}).`;
        setAnalyzeError(
          `Brief was analyzed, but saving failed: ${saveMessage}`
        );
        return;
      }

      pendingAnalysisRef.current = null;
      const savedEntry = savePayload.brief;

      setSavedEntries((prev) => [savedEntry, ...prev]);
      if (filter !== "All" && filter !== analyzedResult.decision) {
        setFilter("All");
      }
      setSelectedId(savedEntry.id);
      setIsAdding(false);
      setSourceUrlInput("");
      setBriefInput("");
      setLoadError(null);
    } catch (err) {
      setAnalyzeError(
        err instanceof Error
          ? err.message
          : "Network error while analyzing or saving brief."
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  return (
    <div>
      <PageHeader
        kicker="< ANALYZER >"
        title="Bid Qualification Analyzer"
        subtitle="Extract tender PDFs or paste RFP text to qualify eligibility, deadlines, and submission routing."
        actions={
          <button
            type="button"
            className="bb-btn bb-btn-dark"
            onClick={handleOpenAddForm}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Add brief
          </button>
        }
      />

      {loadError && (
        <div className="bb-section-pad" style={{ paddingBottom: 0 }}>
          <div className="bb-alert" role="alert">
            {loadError}
          </div>
        </div>
      )}

      <div className="bb-analyzer-grid">
        <section className="bb-shortlist-col" aria-label="Brief shortlist">
          <div className="bb-shortlist-header">
            <div className="bb-panel-title-row">
              <h2 className="bb-panel-title">Shortlist</h2>
              <span className="bb-count-label">
                {filteredEntries.length} of {entries.length}
              </span>
            </div>
            <div className="bb-filter-tabs" role="group" aria-label="Filter by decision">
              {DECISION_FILTERS.map((option) => {
                const active = filter === option;
                return (
                  <button
                    key={option}
                    type="button"
                    className="bb-filter-tab"
                    aria-pressed={active}
                    onClick={() => setFilter(option)}
                  >
                    {active && (
                      <motion.span
                        layoutId="bb-filter-active"
                        className="bb-filter-active-bg"
                        transition={{ type: "spring", stiffness: 520, damping: 38 }}
                      />
                    )}
                    <span className="bb-filter-tab-text">
                      {option} ({counts[option]})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <div className="bb-muted-note" style={{ padding: "1.5rem 1.1rem" }}>
              No briefs match the {filter} filter.
            </div>
          ) : (
            <ul className="bb-shortlist">
              {filteredEntries.map((entry) => {
                const isSelected = !isAdding && selectedEntry?.id === entry.id;
                const deadlineDisplay = formatDeadlineWithTimezone(entry.analysis);
                return (
                  <li key={entry.id} className="bb-shortlist-item">
                    <button
                      type="button"
                      className="bb-shortlist-btn"
                      data-selected={isSelected}
                      aria-current={isSelected ? "true" : undefined}
                      onClick={() => handleSelectEntry(entry.id)}
                    >
                      <div className="bb-shortlist-top">
                        <span className="bb-shortlist-name">
                          {entry.analysis.projectName.value ?? "Project name not stated"}
                        </span>
                        <span className={decisionPillClass(entry.analysis.decision)}>
                          {entry.analysis.decision}
                        </span>
                      </div>
                      <div className="bb-shortlist-meta">
                        <div className="bb-shortlist-meta-row">
                          <span>Buyer: {entry.buyer ?? "Not stated"}</span>
                          <div style={{ display: "flex", gap: "0.25rem", flexWrap: "wrap" }}>
                            {entry.isOutdated && (
                              <span className="bb-pill bb-pill-review">Outdated</span>
                            )}
                            {entry.isDemo && (
                              <span className="bb-pill bb-pill-demo">Demo</span>
                            )}
                          </div>
                        </div>
                        <div>Deadline: {deadlineDisplay ?? "Not stated"}</div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          className="bb-detail-col"
          aria-label={isAdding ? "Add brief" : "Selected brief detail"}
        >
          <MotionPanel
            motionKey={isAdding ? "add-brief" : `detail-${selectedEntry?.id ?? "empty"}`}
          >
            {isAdding ? (
              <>
                <div className="bb-panel-header">
                  <h2 className="bb-panel-title">Add brief</h2>
                  <button
                    type="button"
                    className="bb-btn"
                    onClick={() => {
                      setIsAdding(false);
                      setAnalyzeError(null);
                    }}
                    disabled={isAnalyzing}
                  >
                    Cancel
                  </button>
                </div>
                <div className="bb-detail-body">
                  <form className="bb-form" onSubmit={handleAnalyzeSubmit}>
                    <div className="bb-field">
                      <span className="bb-label">Input method</span>
                      <div className="bb-mode-tabs" role="group" aria-label="Brief input mode">
                        <button
                          type="button"
                          className="bb-mode-tab"
                          aria-pressed={addMode === "pdf"}
                          disabled={isAnalyzing}
                          onClick={() => {
                            setAddMode("pdf");
                            setAnalyzeError(null);
                          }}
                        >
                          {addMode === "pdf" && (
                            <motion.span
                              layoutId="bb-mode-active"
                              className="bb-filter-active-bg"
                              transition={{ type: "spring", stiffness: 520, damping: 38 }}
                            />
                          )}
                          <span className="bb-mode-tab-text">
                            <Upload size={13} strokeWidth={1.75} aria-hidden="true" />
                            Upload PDF
                          </span>
                        </button>
                        <button
                          type="button"
                          className="bb-mode-tab"
                          aria-pressed={addMode === "text"}
                          disabled={isAnalyzing}
                          onClick={() => {
                            setAddMode("text");
                            setAnalyzeError(null);
                          }}
                        >
                          {addMode === "text" && (
                            <motion.span
                              layoutId="bb-mode-active"
                              className="bb-filter-active-bg"
                              transition={{ type: "spring", stiffness: 520, damping: 38 }}
                            />
                          )}
                          <span className="bb-mode-tab-text">
                            <FileText size={13} strokeWidth={1.75} aria-hidden="true" />
                            Paste text
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="bb-field">
                      <label htmlFor="bs-source-url" className="bb-label">
                        Source URL
                      </label>
                      <input
                        id="bs-source-url"
                        type="url"
                        className="bb-input"
                        placeholder="https://example.org/rfp.pdf"
                        value={sourceUrlInput}
                        onChange={(e) => setSourceUrlInput(e.target.value)}
                        disabled={isAnalyzing}
                      />
                      <span className="bb-hint">
                        Optional link to the original buyer brief or portal notice. Left as null if omitted.
                      </span>
                    </div>

                    {addMode === "pdf" ? (
                      <div className="bb-field">
                        <label htmlFor="bs-pdf-file" className="bb-label">
                          Tender / RFP PDF
                        </label>
                        <div className="bb-file-box">
                          <input
                            ref={pdfInputRef}
                            id="bs-pdf-file"
                            type="file"
                            accept=".pdf,application/pdf"
                            className="bb-file-input"
                            disabled={isAnalyzing}
                            onChange={(e) => {
                              const file = e.target.files?.[0] ?? null;
                              setSelectedPdfFile(file);
                              setAnalyzeError(null);
                            }}
                          />
                          {selectedPdfFile && (
                            <div className="bb-file-meta">
                              Selected: {selectedPdfFile.name} (
                              {(selectedPdfFile.size / 1024).toFixed(1)} KB)
                            </div>
                          )}
                        </div>
                        <span className="bb-hint">
                          Max 10 MB. Text is extracted on the server with page numbers and saved with the analysis (not the PDF file).
                        </span>
                      </div>
                    ) : (
                      <div className="bb-field">
                        <label htmlFor="bs-brief-text" className="bb-label">
                          Pasted project brief
                        </label>
                        <textarea
                          id="bs-brief-text"
                          className="bb-textarea"
                          placeholder="Paste the full RFP text, eligibility rules, submission instructions, and deadlines..."
                          value={briefInput}
                          onChange={(e) => {
                            setBriefInput(e.target.value);
                            pendingAnalysisRef.current = null;
                          }}
                          disabled={isAnalyzing}
                          required
                        />
                        <span className="bb-hint">
                          Saved after analysis succeeds. Missing fields are never guessed.
                        </span>
                      </div>
                    )}

                    {analyzeError && (
                      <div className="bb-alert" role="alert">
                        {analyzeError}
                      </div>
                    )}

                    <div className="bb-form-actions">
                      <button
                        type="submit"
                        className="bb-btn bb-btn-dark"
                        disabled={isAnalyzing}
                      >
                        {isAnalyzing
                          ? addMode === "pdf"
                            ? "Extracting & analyzing…"
                            : "Analyzing…"
                          : "Analyze"}
                      </button>
                      <button
                        type="button"
                        className="bb-btn"
                        disabled={isAnalyzing}
                        onClick={() => {
                          setIsAdding(false);
                          setAnalyzeError(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              </>
            ) : selectedEntry ? (
              <BriefDetailView
                entry={selectedEntry}
                verificationItems={verificationItems}
                activeCompanyName={companyName}
                activeCompanyConfigured={companyConfigured}
                isReevaluating={isReevaluating}
                reevaluateError={reevaluateError}
                onReevaluate={() => handleReevaluateEntry(selectedEntry.id)}
              />
            ) : (
              <div className="bb-muted-note" style={{ padding: "2rem 1.5rem" }}>
                Select a brief from the shortlist or click Add brief to analyze a new one.
              </div>
            )}
          </MotionPanel>
        </section>
      </div>
    </div>
  );
}

function BriefDetailView({
  entry,
  verificationItems,
  activeCompanyName,
  activeCompanyConfigured,
  isReevaluating,
  reevaluateError,
  onReevaluate,
}: {
  entry: WorkspaceBriefEntry;
  verificationItems: ReturnType<typeof getVerificationItems>;
  activeCompanyName: string;
  activeCompanyConfigured: boolean;
  isReevaluating: boolean;
  reevaluateError: string | null;
  onReevaluate: () => void;
}) {
  const { analysis } = entry;
  const deadlineDisplay = formatDeadlineWithTimezone(analysis);
  const emails = analysis.submissionEmails.value ?? [];
  const rules = analysis.eligibilityRules.value ?? [];
  const subjectName = entry.isDemo
    ? "BRNND (Demo)"
    : entry.profileSnapshot?.companyName || activeCompanyName;

  return (
    <div className="bb-detail-body">
      {!entry.isDemo && !activeCompanyConfigured && (
        <div className="bs-cloud-callout" style={{ marginBottom: "0.75rem" }}>
          <div style={{ fontSize: "0.84rem", color: "var(--bb-ink-secondary)" }}>
            <strong style={{ color: "var(--bs-ink)" }}>Company Profile incomplete:</strong>{" "}
            New analyses are evaluated without assumed credentials until onboarding is completed.
          </div>
          <a href="/company-profile" className="bs-btn-flame">
            Complete profile
          </a>
        </div>
      )}

      {!entry.isDemo && entry.isOutdated && (
        <div className="bb-alert-info" style={{ marginBottom: "0.75rem" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.75rem",
              flexWrap: "wrap",
            }}
          >
            <div>
              <strong>Profile changed since evaluation:</strong>{" "}
              {entry.outdatedReason ??
                "Your company profile was updated after this brief was analyzed."}{" "}
              Original snapshot is preserved until you explicitly re-evaluate.
            </div>
            <button
              type="button"
              className="bb-btn bb-btn-dark"
              disabled={isReevaluating}
              onClick={onReevaluate}
            >
              <RefreshCw
                size={13}
                strokeWidth={2}
                className={isReevaluating ? "bb-spin" : undefined}
                aria-hidden="true"
              />
              {isReevaluating ? "Re-evaluating…" : "Re-evaluate with current profile"}
            </button>
          </div>
          {reevaluateError && (
            <div style={{ marginTop: "0.45rem", color: "#b42318", fontWeight: 500 }}>
              {reevaluateError}
            </div>
          )}
        </div>
      )}

      <div className="bb-verdict-banner">
        <div className="bb-verdict-header">
          <div className="bb-verdict-badges">
            <span className={decisionPillClass(analysis.decision)}>
              {analysis.decision}
            </span>
            {entry.isDemo && <span className="bb-pill bb-pill-demo">Demo</span>}
            {entry.isOutdated && (
              <span className="bb-pill bb-pill-review">Outdated profile</span>
            )}
            {entry.profileSnapshot && (
              <span className="bb-pill bb-pill-demo">
                {entry.profileSnapshot.companyName} · v{entry.profileSnapshot.profileVersion} · eval v{entry.evaluationVersion ?? entry.profileSnapshot.evaluationVersion}
              </span>
            )}
            {analysis.deadlineStatus !== "open" && (
              <span className="bb-pill bb-pill-review">
                {formatDeadlineStatusLabel(analysis.deadlineStatus)}
              </span>
            )}
            {analysis.unsupportedFields.length > 0 && (
              <span className="bb-pill bb-pill-review">
                {analysis.unsupportedFields.length} excerpt flag
                {analysis.unsupportedFields.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <span className="bb-count-label">
            Buyer: {entry.buyer ?? "Not stated"}
          </span>
        </div>
        <h2 className="bb-detail-title">
          {analysis.projectName.value ?? "Project name not stated"}
        </h2>
        <p className="bb-verdict-reason">{analysis.decisionReason}</p>
      </div>

      <div className="bb-meta-strip">
        <div>
          <div className="bb-meta-cell-label">Original source</div>
          <div className="bb-meta-cell-value">
            {isSafeHttpUrl(entry.sourceUrl) ? (
              <a href={entry.sourceUrl} target="_blank" rel="noopener noreferrer">
                {entry.sourceUrl}
              </a>
            ) : (
              "Not stated"
            )}
          </div>
        </div>

        <div>
          <div className="bb-meta-cell-label">Deadline &amp; timezone</div>
          <div className="bb-meta-cell-value">
            {deadlineDisplay ?? "Not stated"} ({formatDeadlineStatusLabel(analysis.deadlineStatus)})
          </div>
        </div>

        <div>
          <div className="bb-meta-cell-label">Submission method</div>
          <div className="bb-meta-cell-value">
            {formatSubmissionMethodLabel(analysis.submissionMethod.value)}
          </div>
        </div>

        <div>
          <div className="bb-meta-cell-label">Overseas status</div>
          <div className="bb-meta-cell-value">
            {formatOverseasLabel(analysis.overseasEligibility.status)}
          </div>
        </div>
      </div>

      <div className="bb-section">
        <h3 className="bb-section-title">What {subjectName} still needs to verify</h3>
        {verificationItems.length === 0 ? (
          <p className="bb-muted-note">
            No open items to verify — all stated requirements match {subjectName}&apos;s verified profile.
          </p>
        ) : (
          <ul className="bb-list-plain">
            {verificationItems.map((item, idx) => (
              <li key={`${item.label}-${idx}`} className="bb-item-box">
                <div className="bb-item-title">{item.label}</div>
                <div style={{ fontSize: "0.82rem", color: "var(--bb-ink-secondary)", marginTop: "0.2rem" }}>
                  {item.detail}
                </div>
                {item.excerpt && <blockquote className="bb-quote">{item.excerpt}</blockquote>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bb-section">
        <h3 className="bb-section-title">Submission instructions &amp; required recipients</h3>

        {analysis.submissionMethod.supportingText && (
          <div className="bb-item-box" style={{ marginBottom: "0.625rem" }}>
            <div className="bb-item-title">
              Route: {formatSubmissionMethodLabel(analysis.submissionMethod.value)}
            </div>
            <blockquote className="bb-quote">
              {analysis.submissionMethod.supportingText}
            </blockquote>
          </div>
        )}

        {analysis.submissionEmails.status === "needs_review" && (
          <div className="bb-alert-info">
            <strong>Needs review:</strong> Brief indicates email submission, but no verified
            destination email could be confirmed from the source.
            {analysis.submissionEmails.supportingText && (
              <blockquote className="bb-quote">
                {analysis.submissionEmails.supportingText}
              </blockquote>
            )}
          </div>
        )}

        {emails.length > 0 ? (
          <ul className="bb-list-plain">
            {emails.map((recipient, idx) => {
              const evidenceStatus = getEmailEvidenceStatus(analysis, idx);
              const flagged = findUnsupportedForField(
                analysis.unsupportedFields,
                `submissionEmails[${idx}]`
              );
              return (
                <li key={`${recipient.email}-${idx}`} className="bb-item-box">
                  <div className="bb-item-box-head">
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <span className="bb-code-inline">{recipient.email}</span>
                      <span className="bb-pill bb-pill-demo">
                        {formatRoleLabel(recipient.purpose)}
                      </span>
                    </div>
                    <span
                      className={
                        evidenceStatus === "Verified"
                          ? "bb-pill bb-pill-verified"
                          : "bb-pill bb-pill-review"
                      }
                    >
                      {evidenceStatus}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "var(--bb-ink)" }}>
                    {recipient.instruction}
                  </div>
                  {recipient.supportingText && (
                    <blockquote className="bb-quote">{recipient.supportingText}</blockquote>
                  )}
                  {flagged && (
                    <div style={{ fontSize: "0.78rem", color: "#b54708", marginTop: "0.35rem" }}>
                      Flag reason: {flagged.reason}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : analysis.submissionEmails.status === "none" ? (
          <p className="bb-muted-note">
            No proposal submission email required ({formatSubmissionMethodLabel(analysis.submissionMethod.value)}).
          </p>
        ) : null}

        {analysis.inquiriesEmails.length > 0 && (
          <div style={{ marginTop: "0.625rem", fontSize: "0.8rem", color: "var(--bb-ink-secondary)" }}>
            Inquiries-only contacts (excluded from proposal recipients):{" "}
            {analysis.inquiriesEmails.map((email) => (
              <span key={email} className="bb-code-inline" style={{ marginRight: "0.35rem" }}>
                {email}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="bb-section">
        <h3 className="bb-section-title">Deadlines</h3>
        {analysis.deadline.supportingText && (
          <div className="bb-item-box" style={{ marginBottom: "0.625rem" }}>
            <div className="bb-item-title">
              Selected proposal deadline: {deadlineDisplay ?? "Not stated"}
            </div>
            <blockquote className="bb-quote">{analysis.deadline.supportingText}</blockquote>
          </div>
        )}

        {analysis.deadlineCandidates.length > 0 ? (
          <ul className="bb-list-plain">
            {analysis.deadlineCandidates.map((cand, idx) => (
              <li key={`${cand.value}-${idx}`} className="bb-item-box">
                <div className="bb-item-box-head">
                  <span className="bb-item-title">
                    {cand.value}
                    {cand.timezone ? ` (${cand.timezone})` : " (no timezone stated)"}
                  </span>
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    {cand.page !== null && (
                      <span className="bb-pill bb-pill-demo">p.{cand.page}</span>
                    )}
                    {cand.supersededByAddendum && (
                      <span className="bb-pill bb-pill-skip">Superseded</span>
                    )}
                  </div>
                </div>
                {cand.addendumNote && (
                  <div style={{ fontSize: "0.8rem", color: "var(--bb-ink-secondary)" }}>
                    {cand.addendumNote}
                  </div>
                )}
                <blockquote className="bb-quote">{cand.supportingText}</blockquote>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bb-muted-note">No proposal deadline candidates found in the brief.</p>
        )}

        {analysis.questionDeadlines.length > 0 && (
          <div style={{ marginTop: "0.75rem" }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--bb-ink-secondary)", marginBottom: "0.35rem" }}>
              Question / Q&amp;A deadlines (separate from proposal submission)
            </div>
            <ul className="bb-list-plain">
              {analysis.questionDeadlines.map((qd, idx) => (
                <li key={`${qd.value}-${idx}`} className="bb-item-box">
                  <div className="bb-item-box-head">
                    <span className="bb-item-title">{qd.value}</span>
                    {qd.page !== null && (
                      <span className="bb-pill bb-pill-demo">p.{qd.page}</span>
                    )}
                  </div>
                  <blockquote className="bb-quote">{qd.supportingText}</blockquote>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="bb-section">
        <h3 className="bb-section-title">Eligibility rules &amp; overseas check</h3>
        <div className="bb-item-box" style={{ marginBottom: "0.625rem" }}>
          <div className="bb-item-title">
            Overseas eligibility: {formatOverseasLabel(analysis.overseasEligibility.status)}
          </div>
          {analysis.overseasEligibility.supportingText && (
            <blockquote className="bb-quote">
              {analysis.overseasEligibility.supportingText}
            </blockquote>
          )}
        </div>

        {rules.length > 0 ? (
          <ul className="bb-list-plain">
            {rules.map((rule, idx) => (
              <li key={`${rule.rule}-${idx}`} className="bb-item-box">
                <div className="bb-item-box-head">
                  <span className="bb-item-title">{rule.rule}</span>
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    <span className="bb-pill bb-pill-demo">{rule.category}</span>
                    {rule.isWaiver && <span className="bb-pill bb-pill-bid">Waiver</span>}
                    <span
                      className={
                        rule.status === "verified"
                          ? "bb-pill bb-pill-verified"
                          : rule.status === "ineligible"
                            ? "bb-pill bb-pill-warn"
                            : "bb-pill bb-pill-review"
                      }
                    >
                      {rule.status}
                    </span>
                  </div>
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--bb-ink-secondary)" }}>
                  {rule.reason}
                </div>
                {rule.supportingText && (
                  <blockquote className="bb-quote">{rule.supportingText}</blockquote>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="bb-muted-note">No specific eligibility rules extracted.</p>
        )}
      </div>

      {analysis.unsupportedFields.length > 0 && (
        <div className="bb-section">
          <h3 className="bb-section-title">Flagged supporting excerpts</h3>
          <ul className="bb-list-plain">
            {analysis.unsupportedFields.map((flag, idx) => (
              <li key={`${flag.field}-${idx}`} className="bb-item-box">
                <div className="bb-item-box-head">
                  <span className="bb-code-inline">{flag.field}</span>
                  <div style={{ display: "flex", gap: "0.35rem" }}>
                    {flag.page !== null && (
                      <span className="bb-pill bb-pill-demo">p.{flag.page}</span>
                    )}
                    <span className="bb-pill bb-pill-review">Needs review</span>
                  </div>
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--bb-ink-secondary)" }}>
                  {flag.reason}
                </div>
                <blockquote className="bb-quote">{flag.excerpt}</blockquote>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
