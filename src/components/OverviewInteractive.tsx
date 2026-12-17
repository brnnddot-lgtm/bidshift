"use client";

import { ArrowRight, CheckCircle2, FileSearch, Plus } from "lucide-react";
import Link from "next/link";
import React from "react";
import type { CompanyProfileContext } from "../lib/company-context";
import type { DerivedGapItem } from "../lib/domain-types";
import type { OverviewMetrics } from "../lib/workspace-data";
import {
  getDeadlineTimezoneDisplay,
  type WorkspaceBriefEntry,
} from "../lib/workspace-helpers";
import { MotionFade } from "./MotionPrimitives";
import { EmptyState, ErrorState, PageHeader } from "./StateViews";

function verdictPillClass(decision: "Bid" | "Ask" | "Skip"): string {
  if (decision === "Bid") return "bb-pill bb-pill-bid";
  if (decision === "Ask") return "bb-pill bb-pill-ask";
  return "bb-pill bb-pill-skip";
}

export function OverviewInteractive({
  entries,
  gaps,
  metrics,
  companyProfile,
  loadError,
}: {
  entries: WorkspaceBriefEntry[];
  gaps: DerivedGapItem[];
  metrics: OverviewMetrics;
  companyProfile: CompanyProfileContext;
  loadError: string | null;
}) {
  const recentEntries = entries.slice(0, 6);
  const topGaps = gaps.slice(0, 5);
  const outdatedCount = entries.filter((e) => e.isOutdated).length;

  return (
    <div>
      <PageHeader
        kicker="< OVERVIEW >"
        title="Workspace Overview"
        subtitle="Saved brief qualification summary, open eligibility gaps, and your active company qualification baseline."
        actions={
          <>
            <Link href="/opportunities" className="bb-btn">
              Opportunities
            </Link>
            <Link href="/analyzer?add=1" className="bb-btn bb-btn-dark">
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              Analyze brief
            </Link>
          </>
        }
      />

      {/* Telemetry Strip */}
      <section className="bb-strip-bar" aria-label="Qualification counts">
        <div className="bb-strip-cell">
          <span className="bb-strip-label">Analyzed</span>
          <span className="bb-strip-val">{metrics.totalBriefs}</span>
        </div>
        <div className="bb-strip-cell">
          <span className="bb-strip-label">Bid</span>
          <span className="bb-strip-val" style={{ color: "var(--bb-green)" }}>
            {metrics.bidCount}
          </span>
        </div>
        <div className="bb-strip-cell">
          <span className="bb-strip-label">Ask</span>
          <span className="bb-strip-val" style={{ color: "#b84a18" }}>
            {metrics.askCount}
          </span>
        </div>
        <div className="bb-strip-cell">
          <span className="bb-strip-label">Skip</span>
          <span className="bb-strip-val">{metrics.skipCount}</span>
        </div>
        <div className="bb-strip-cell">
          <span className="bb-strip-label">Open gaps</span>
          <span className="bb-strip-val" style={{ color: "var(--bb-blue)" }}>
            {gaps.length}
          </span>
        </div>
      </section>

      <div className="bb-section-pad">
        {loadError && (
          <div style={{ marginBottom: "1.25rem" }}>
            <ErrorState title="Unable to load saved briefs" message={loadError} />
          </div>
        )}

        {!companyProfile.isConfigured && (
          <div
            className="bs-cloud-callout"
            style={{ marginBottom: "1.25rem" }}
          >
            <div>
              <div style={{ fontWeight: 600, color: "var(--bs-ink)", fontSize: "0.95rem" }}>
                Complete your Company Profile to unlock accurate qualification
              </div>
              <div style={{ fontSize: "0.84rem", color: "var(--bb-ink-secondary)", marginTop: "0.2rem" }}>
                Add your legal registration country, services, prior experience, and working languages. Unconfigured profiles never qualify as Bid automatically.
              </div>
            </div>
            <Link href="/company-profile" className="bs-btn-flame">
              Start onboarding
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </Link>
          </div>
        )}

        {outdatedCount > 0 && (
          <div className="bb-alert-info" style={{ marginBottom: "1.25rem" }}>
            <strong>{outdatedCount} analyzed brief{outdatedCount === 1 ? " is" : "s are"} flagged as outdated:</strong>{" "}
            your Company Profile changed after evaluation. Open a brief in{" "}
            <Link href="/analyzer">Analyzer</Link> to re-evaluate explicitly.
          </div>
        )}

        <MotionFade className="bb-profile-grid">
          {/* Left Column: Recent Briefs */}
          <section className="bb-panel" aria-label="Recent analyzed briefs">
            <div className="bb-panel-header">
              <h2 className="bb-panel-title">Recent analyzed briefs</h2>
              <Link
                href="/opportunities"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  fontSize: "0.82rem",
                  fontWeight: 500,
                  color: "var(--bb-blue)",
                  textDecoration: "none",
                }}
              >
                All opportunities
                <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>

            {recentEntries.length === 0 ? (
              <EmptyState
                icon={<FileSearch size={18} strokeWidth={1.75} />}
                title="No saved briefs yet"
                description="Upload a tender PDF or paste brief text in Analyzer to track deadlines, submission routes, and verdicts."
                actionLabel="Analyze brief"
                actionHref="/analyzer?add=1"
              />
            ) : (
              <div className="bb-table-wrap">
                <table className="bb-table">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Buyer</th>
                      <th>Deadline</th>
                      <th>Verdict</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentEntries.map((entry) => {
                      const deadline =
                        entry.analysis.deadline.value ??
                        getDeadlineTimezoneDisplay(entry.analysis) ??
                        "Not stated";
                      return (
                        <tr key={entry.id}>
                          <td style={{ fontWeight: 600 }}>
                            <Link
                              href={`/analyzer?brief=${encodeURIComponent(entry.id)}`}
                              style={{ textDecoration: "none" }}
                            >
                              {entry.analysis.projectName.value ?? "Project name not stated"}
                            </Link>
                          </td>
                          <td style={{ color: "var(--bb-ink-secondary)" }}>
                            {entry.buyer ?? "Not stated"}
                          </td>
                          <td style={{ color: "var(--bb-ink-secondary)" }}>
                            {deadline}
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                              <span className={verdictPillClass(entry.analysis.decision)}>
                                {entry.analysis.decision}
                              </span>
                              {entry.isOutdated && (
                                <span className="bb-pill bb-pill-review">Outdated</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Right Column: Requirement Gaps + Profile Baseline */}
          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <section className="bb-panel" aria-label="Requirement gaps">
              <div className="bb-panel-header">
                <h2 className="bb-panel-title">Surfaced eligibility gaps</h2>
                <Link
                  href="/gap-intelligence"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                    fontSize: "0.82rem",
                    fontWeight: 500,
                    color: "var(--bb-blue)",
                    textDecoration: "none",
                  }}
                >
                  Inspect gaps
                  <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
                </Link>
              </div>

              {topGaps.length === 0 ? (
                <div
                  style={{
                    padding: "1.25rem 1.1rem",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.6rem",
                    fontSize: "0.88rem",
                    color: "var(--bb-ink-secondary)",
                  }}
                >
                  <CheckCircle2
                    size={16}
                    strokeWidth={1.75}
                    style={{ color: "var(--bb-green)", flexShrink: 0 }}
                    aria-hidden="true"
                  />
                  <span>No blocking or unverified eligibility gaps surfaced.</span>
                </div>
              ) : (
                <ul className="bb-queue-list">
                  {topGaps.map((gap, idx) => (
                    <li key={`${gap.briefId}-${idx}`} className="bb-queue-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: "0.88rem", color: "var(--bb-ink)" }}>
                          {gap.rule}
                        </div>
                        <div style={{ fontSize: "0.8rem", color: "var(--bb-ink-muted)", marginTop: "0.15rem" }}>
                          <Link
                            href={`/analyzer?brief=${encodeURIComponent(gap.briefId)}`}
                            style={{ color: "var(--bb-blue)", textDecoration: "none" }}
                          >
                            {gap.projectName}
                          </Link>
                          {" · "}
                          {gap.reason}
                        </div>
                      </div>
                      <span
                        className={
                          gap.status === "ineligible"
                            ? "bb-pill bb-pill-warn"
                            : "bb-pill bb-pill-review"
                        }
                      >
                        {gap.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="bb-panel" aria-label="Qualification profile baseline">
              <div className="bb-panel-header">
                <h2 className="bb-panel-title">Qualification profile</h2>
                <Link
                  href="/company-profile"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                    fontSize: "0.82rem",
                    fontWeight: 500,
                    color: "var(--bb-blue)",
                    textDecoration: "none",
                  }}
                >
                  {companyProfile.isConfigured ? "Manage profile" : "Setup profile"}
                  <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
                </Link>
              </div>
              <div className="bb-kv-row">
                <span className="bb-kv-label">Organization</span>
                <span className="bb-kv-value">{companyProfile.name}</span>
              </div>
              <div className="bb-kv-row">
                <span className="bb-kv-label">Completeness</span>
                <span className="bb-kv-value">{companyProfile.completenessPercent}%</span>
              </div>
              <div className="bb-kv-row">
                <span className="bb-kv-label">Location</span>
                <span className="bb-kv-value">
                  {companyProfile.location ?? "Not configured"}
                </span>
              </div>
              <div className="bb-kv-row">
                <span className="bb-kv-label">Languages</span>
                <span className="bb-kv-value">
                  {companyProfile.verifiedLanguages.length > 0
                    ? companyProfile.verifiedLanguages.join(", ")
                    : "None recorded"}
                </span>
              </div>
              <div className="bb-kv-row">
                <span className="bb-kv-label">Certifications</span>
                <span className="bb-kv-value" style={{ color: "var(--bb-ink-muted)" }}>
                  {companyProfile.verifiedCertifications.length > 0
                    ? companyProfile.verifiedCertifications.join(", ")
                    : companyProfile.unverifiedCredentials.length > 0
                      ? `${companyProfile.unverifiedCredentials.length} uploaded (unverified)`
                      : "None verified (never assumed)"}
                </span>
              </div>
            </section>
          </div>
        </MotionFade>
      </div>
    </div>
  );
}
