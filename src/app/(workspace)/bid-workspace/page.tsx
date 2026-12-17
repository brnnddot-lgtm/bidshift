import { BriefcaseBusiness, Plus } from "lucide-react";
import Link from "next/link";
import { MotionFade } from "../../../components/MotionPrimitives";
import { EmptyState, ErrorState, PageHeader } from "../../../components/StateViews";
import { listSavedBriefs, sanitizeDatabaseErrorMessage } from "../../../lib/briefs-db";
import { requireUserId } from "../../../lib/server-auth";
import type { WorkspaceBriefEntry } from "../../../lib/workspace-helpers";

export const dynamic = "force-dynamic";

export default async function BidWorkspacePage() {
  const userId = await requireUserId();
  let qualifiedBids: WorkspaceBriefEntry[] = [];
  let loadError: string | null = null;

  try {
    const saved = await listSavedBriefs(userId);
    qualifiedBids = saved.filter((e) => e.analysis.decision === "Bid");
  } catch (err) {
    loadError = sanitizeDatabaseErrorMessage(err);
  }

  return (
    <div>
      <PageHeader
        kicker="< BID WORKSPACE >"
        title="Bid Workspace"
        subtitle="Qualified bids ready for proposal coordination and submission."
        actions={
          <Link href="/analyzer?add=1" className="bb-btn bb-btn-dark">
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Qualify brief
          </Link>
        }
      />

      <div className="bb-section-pad">
        {loadError ? (
          <ErrorState title="Could not load bid workspace" message={loadError} />
        ) : qualifiedBids.length === 0 ? (
          <div className="bb-panel">
            <EmptyState
              icon={<BriefcaseBusiness size={16} strokeWidth={1.75} />}
              title="No qualified Bid briefs yet"
              description="Opportunities marked Bid after requirement verification appear here for submission tracking."
              actionLabel="Open Analyzer"
              actionHref="/analyzer"
            />
          </div>
        ) : (
          <MotionFade>
            <div className="bb-panel">
              <div className="bb-panel-header">
                <h2 className="bb-panel-title">Qualified bids</h2>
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
          </MotionFade>
        )}
      </div>
    </div>
  );
}
