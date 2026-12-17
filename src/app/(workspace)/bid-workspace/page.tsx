import { BriefcaseBusiness, ExternalLink, Plus } from "lucide-react";
import Link from "next/link";
import { MotionFade } from "../../../components/MotionPrimitives";
import { EmptyState, ErrorState, PageHeader } from "../../../components/StateViews";
import {
  listSavedBriefs,
  sanitizeDatabaseErrorMessage,
  type QueryExecutor,
} from "../../../lib/briefs-db";
import { neon } from "@neondatabase/serverless";
import { requireUserId } from "../../../lib/server-auth";
import type { WorkspaceBriefEntry } from "../../../lib/workspace-helpers";

export const dynamic = "force-dynamic";

interface ShortlistedRadarRow {
  opportunityId: string;
  title: string;
  buyerOrganization: string | null;
  deadlineDisplay: string | null;
  sourceId: string;
  noticeUrl: string;
  bidWorkspaceStatus: string;
  linkedBriefId: string | null;
}

async function listShortlistedRadarForUser(
  userId: string
): Promise<ShortlistedRadarRow[]> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return [];
  const sql = neon(connectionString);
  const query: QueryExecutor = async (text, params = []) =>
    (await sql.query(text, params)) as Record<string, unknown>[];

  const rows = await query(
    `SELECT d.id AS opportunity_id,
            d.title,
            d.buyer_organization,
            d.deadline_display,
            d.source_id,
            d.notice_url,
            s.bid_workspace_status,
            s.linked_brief_id
     FROM saved_opportunities s
     JOIN discovered_opportunities d ON d.id = s.opportunity_id
     WHERE s.user_id = $1
       AND s.bid_workspace_status IS NOT NULL
     ORDER BY s.updated_at DESC`,
    [userId]
  );

  return rows.map((r) => ({
    opportunityId: String(r.opportunity_id),
    title: String(r.title),
    buyerOrganization: r.buyer_organization ? String(r.buyer_organization) : null,
    deadlineDisplay: r.deadline_display ? String(r.deadline_display) : null,
    sourceId: String(r.source_id),
    noticeUrl: String(r.notice_url),
    bidWorkspaceStatus: String(r.bid_workspace_status),
    linkedBriefId: r.linked_brief_id ? String(r.linked_brief_id) : null,
  }));
}

export default async function BidWorkspacePage() {
  const userId = await requireUserId();
  let qualifiedBids: WorkspaceBriefEntry[] = [];
  let shortlistedRadar: ShortlistedRadarRow[] = [];
  let loadError: string | null = null;

  try {
    const [saved, radarRows] = await Promise.all([
      listSavedBriefs(userId),
      listShortlistedRadarForUser(userId),
    ]);
    qualifiedBids = saved.filter((e) => e.analysis.decision === "Bid");
    shortlistedRadar = radarRows.filter(
      (r) => !qualifiedBids.some((b) => b.id === r.linkedBriefId)
    );
  } catch (err) {
    loadError = sanitizeDatabaseErrorMessage(err);
  }

  return (
    <div>
      <PageHeader
        kicker="< BID WORKSPACE >"
        title="Bid Workspace"
        subtitle="Qualified bids and Radar-shortlisted opportunities staged for pursuit."
        actions={
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Link href="/opportunities" className="bb-btn">
              Opportunity Radar
            </Link>
            <Link href="/analyzer?add=1" className="bb-btn bb-btn-dark">
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              Qualify brief
            </Link>
          </div>
        }
      />

      <div className="bb-section-pad" style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
        {loadError ? (
          <ErrorState title="Could not load bid workspace" message={loadError} />
        ) : qualifiedBids.length === 0 && shortlistedRadar.length === 0 ? (
          <div className="bb-panel">
            <EmptyState
              icon={<BriefcaseBusiness size={16} strokeWidth={1.75} />}
              title="No active bids or shortlisted opportunities yet"
              description="Opportunities marked Bid after analysis or added from Opportunity Radar appear here."
              actionLabel="Browse Opportunity Radar"
              actionHref="/opportunities"
            />
          </div>
        ) : (
          <MotionFade>
            {qualifiedBids.length > 0 && (
              <div className="bb-panel" style={{ marginBottom: "1.25rem" }}>
                <div className="bb-panel-header">
                  <h2 className="bb-panel-title">Qualified Bid briefs</h2>
                  <span className="bb-count-label">{qualifiedBids.length} active</span>
                </div>
                <div className="bb-table-wrap">
                  <table className="bb-table">
                    <thead>
                      <tr>
                        <th>Project</th>
                        <th>Buyer</th>
                        <th>Deadline</th>
                        <th>Submission route</th>
                        <th>Verdict</th>
                      </tr>
                    </thead>
                    <tbody>
                      {qualifiedBids.map((entry) => (
                        <tr key={entry.id}>
                          <td style={{ fontWeight: 600 }}>
                            <Link href={`/analyzer?brief=${encodeURIComponent(entry.id)}`}>
                              {entry.analysis.projectName.value ?? "Project name not stated"}
                            </Link>
                          </td>
                          <td style={{ color: "var(--bb-ink-secondary)" }}>
                            {entry.buyer ?? "Not stated"}
                          </td>
                          <td style={{ color: "var(--bb-ink-secondary)" }}>
                            {entry.analysis.deadline.value ?? "Not stated"}
                          </td>
                          <td>
                            <span className="bb-pill bb-pill-demo">
                              {entry.analysis.submissionMethod.value}
                            </span>
                          </td>
                          <td>
                            <span className="bb-pill bb-pill-bid">Bid</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {shortlistedRadar.length > 0 && (
              <div className="bb-panel">
                <div className="bb-panel-header">
                  <h2 className="bb-panel-title">Shortlisted from Opportunity Radar</h2>
                  <span className="bb-count-label">{shortlistedRadar.length} staged</span>
                </div>
                <div className="bb-table-wrap">
                  <table className="bb-table">
                    <thead>
                      <tr>
                        <th>Opportunity</th>
                        <th>Buyer</th>
                        <th>Deadline</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shortlistedRadar.map((row) => (
                        <tr key={row.opportunityId}>
                          <td style={{ fontWeight: 600 }}>{row.title}</td>
                          <td style={{ color: "var(--bb-ink-secondary)" }}>
                            {row.buyerOrganization ?? "Not stated"}
                          </td>
                          <td style={{ color: "var(--bb-ink-secondary)" }}>
                            {row.deadlineDisplay ?? "Not stated"}
                          </td>
                          <td>
                            <span className="bb-pill bb-pill-sand">
                              {row.bidWorkspaceStatus}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                              {row.linkedBriefId ? (
                                <Link
                                  href={`/analyzer?brief=${encodeURIComponent(row.linkedBriefId)}`}
                                  className="bb-btn"
                                  style={{ padding: "0.28rem 0.55rem", fontSize: "0.78rem" }}
                                >
                                  Open analysis
                                </Link>
                              ) : (
                                <Link
                                  href="/opportunities"
                                  className="bb-btn"
                                  style={{ padding: "0.28rem 0.55rem", fontSize: "0.78rem" }}
                                >
                                  View in Radar
                                </Link>
                              )}
                              <a
                                href={row.noticeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="bb-btn"
                                style={{ padding: "0.28rem 0.55rem", fontSize: "0.78rem" }}
                              >
                                Notice
                                <ExternalLink size={11} />
                              </a>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </MotionFade>
        )}
      </div>
    </div>
  );
}
