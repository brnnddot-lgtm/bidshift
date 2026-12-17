import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { MotionFade } from "../../../components/MotionPrimitives";
import { EmptyState, ErrorState, PageHeader } from "../../../components/StateViews";
import { listSavedBriefs, sanitizeDatabaseErrorMessage } from "../../../lib/briefs-db";
import type { DerivedGapItem } from "../../../lib/domain-types";
import { requireUserId } from "../../../lib/server-auth";
import { deriveGapItemsFromBriefs } from "../../../lib/workspace-data";

export const dynamic = "force-dynamic";

export default async function GapIntelligencePage() {
  const userId = await requireUserId();
  let gaps: DerivedGapItem[] = [];
  let loadError: string | null = null;

  try {
    const entries = await listSavedBriefs(userId);
    gaps = deriveGapItemsFromBriefs(entries);
  } catch (err) {
    loadError = sanitizeDatabaseErrorMessage(err);
  }

  return (
    <div>
      <PageHeader
        kicker="< GAP INTELLIGENCE >"
        title="Gap Intelligence"
        subtitle="Unverified or disqualifying eligibility requirements surfaced from your analyzed briefs."
      />

      <div className="bb-section-pad">
        {loadError ? (
          <ErrorState title="Could not load gap intelligence" message={loadError} />
        ) : gaps.length === 0 ? (
          <div className="bb-panel">
            <EmptyState
              icon={<ShieldAlert size={16} strokeWidth={1.75} />}
              title="No requirement gaps surfaced"
              description="Missing certifications, registrations, references, or geographic restrictions from analyzed tenders appear here."
              actionLabel="Open Analyzer"
              actionHref="/analyzer"
            />
          </div>
        ) : (
          <MotionFade>
            <div className="bb-panel">
              <div className="bb-panel-header">
                <h2 className="bb-panel-title">Surfaced gaps</h2>
                <span className="bb-count-label">{gaps.length} items</span>
              </div>
              <div className="bb-table-wrap">
                <table className="bb-table">
                  <thead>
                    <tr>
                      <th>Requirement</th>
                      <th>Category</th>
                      <th>Status</th>
                      <th>Opportunity</th>
                      <th>Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gaps.map((gap, index) => (
                      <tr key={`${gap.briefId}-${index}`}>
                        <td style={{ fontWeight: 600 }}>{gap.rule}</td>
                        <td>
                          <span className="bb-pill bb-pill-demo">{gap.category}</span>
                        </td>
                        <td>
                          <span
                            className={
                              gap.status === "ineligible"
                                ? "bb-pill bb-pill-warn"
                                : "bb-pill bb-pill-review"
                            }
                          >
                            {gap.status}
                          </span>
                        </td>
                        <td>
                          <Link
                            href={`/analyzer?brief=${encodeURIComponent(gap.briefId)}`}
                            style={{ color: "var(--bb-blue)", fontWeight: 500 }}
                          >
                            {gap.projectName}
                          </Link>
                        </td>
                        <td style={{ color: "var(--bb-ink-secondary)" }}>{gap.reason}</td>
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
