"use client";

import { motion } from "framer-motion";
import {
  Building2,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Link2,
  Search,
  Send,
} from "lucide-react";
import Link from "next/link";
import React, { useMemo, useState } from "react";
import {
  filterBriefEntries,
  getDeadlineTimezoneDisplay,
  type DecisionFilter,
  type WorkspaceBriefEntry,
} from "../lib/workspace-helpers";

const FILTERS: readonly DecisionFilter[] = ["All", "Bid", "Ask", "Skip"];

function getInitials(label: string | null): string {
  if (!label) return "OP";
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return words[0].slice(0, 2).toUpperCase();
}

export function OpportunitiesTable({
  entries,
}: {
  entries: WorkspaceBriefEntry[];
}) {
  const [filter, setFilter] = useState<DecisionFilter>("All");
  const [searchQuery, setSearchQuery] = useState("");

  const visibleEntries = useMemo(() => {
    const byDecision = filterBriefEntries(entries, filter);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return byDecision;
    return byDecision.filter((entry) => {
      const name = entry.analysis.projectName.value?.toLowerCase() ?? "";
      const buyer = entry.buyer?.toLowerCase() ?? "";
      return name.includes(q) || buyer.includes(q);
    });
  }, [entries, filter, searchQuery]);

  return (
    <div className="bb-panel">
      <div className="bb-table-toolbar">
        <div className="bb-filter-tabs" role="group" aria-label="Filter opportunities">
          {FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              className="bb-filter-tab"
              aria-pressed={filter === option}
              onClick={() => setFilter(option)}
            >
              {filter === option && (
                <motion.span
                  layoutId="opp-filter-bg"
                  className="bb-filter-active-bg"
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                />
              )}
              <span className="bb-filter-tab-text">{option}</span>
            </button>
          ))}
        </div>

        <label className="bb-search-inline">
          <Search
            size={13}
            strokeWidth={1.75}
            style={{ color: "var(--bb-ink-muted)" }}
            aria-hidden="true"
          />
          <input
            type="text"
            placeholder="Filter by project or buyer..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </label>
      </div>

      <div className="bb-table-wrap">
        <table className="bb-table">
          <thead>
            <tr>
              <th>Opportunity</th>
              <th>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <Building2 size={12} strokeWidth={1.75} aria-hidden="true" />
                  Buyer
                </span>
              </th>
              <th>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <Send size={12} strokeWidth={1.75} aria-hidden="true" />
                  Method
                </span>
              </th>
              <th>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <Calendar size={12} strokeWidth={1.75} aria-hidden="true" />
                  Deadline
                </span>
              </th>
              <th>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <CheckCircle2 size={12} strokeWidth={1.75} aria-hidden="true" />
                  Verdict
                </span>
              </th>
              <th>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <Link2 size={12} strokeWidth={1.75} aria-hidden="true" />
                  Source
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleEntries.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  style={{ color: "var(--bb-ink-muted)", textAlign: "center", padding: "1.75rem" }}
                >
                  No opportunities match your filter.
                </td>
              </tr>
            ) : (
              visibleEntries.map((entry) => {
                const deadline =
                  entry.analysis.deadline.value ??
                  getDeadlineTimezoneDisplay(entry.analysis) ??
                  "Not stated";
                return (
                  <tr key={entry.id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                        <span className="bb-monogram" aria-hidden="true">
                          {getInitials(entry.buyer ?? entry.analysis.projectName.value)}
                        </span>
                        <Link
                          href={`/analyzer?brief=${encodeURIComponent(entry.id)}`}
                          style={{ fontWeight: 600 }}
                        >
                          {entry.analysis.projectName.value ?? "Project name not stated"}
                        </Link>
                      </div>
                    </td>
                    <td style={{ color: "var(--bb-ink-secondary)" }}>
                      {entry.buyer ?? "Not stated"}
                    </td>
                    <td>
                      <span className="bb-pill bb-pill-demo">
                        {entry.analysis.submissionMethod.value}
                      </span>
                    </td>
                    <td style={{ color: "var(--bb-ink-secondary)" }}>{deadline}</td>
                    <td>
                      <span
                        className={
                          entry.analysis.decision === "Bid"
                            ? "bb-pill bb-pill-bid"
                            : entry.analysis.decision === "Ask"
                              ? "bb-pill bb-pill-ask"
                              : "bb-pill bb-pill-skip"
                        }
                      >
                        {entry.analysis.decision}
                      </span>
                    </td>
                    <td>
                      {entry.sourceUrl ? (
                        <a
                          href={entry.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.25rem",
                            color: "var(--bb-blue)",
                            fontWeight: 500,
                          }}
                        >
                          Source
                          <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
                        </a>
                      ) : (
                        <span style={{ color: "var(--bb-ink-muted)" }}>Not stated</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="bb-table-footer">
        {visibleEntries.length} of {entries.length} opportunities
      </div>
    </div>
  );
}
