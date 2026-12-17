import { Compass, Plus } from "lucide-react";
import Link from "next/link";
import { MotionFade } from "../../../components/MotionPrimitives";
import { OpportunitiesTable } from "../../../components/OpportunitiesTable";
import { EmptyState, ErrorState, PageHeader } from "../../../components/StateViews";
import { sanitizeDatabaseErrorMessage } from "../../../lib/briefs-db";
import { requireUserId } from "../../../lib/server-auth";
import { listAnnotatedBriefsForUser } from "../../../lib/workspace-data";
import type { WorkspaceBriefEntry } from "../../../lib/workspace-helpers";

export const dynamic = "force-dynamic";

export default async function OpportunitiesPage() {
  const userId = await requireUserId();
  let entries: WorkspaceBriefEntry[] = [];
  let loadError: string | null = null;

  try {
    entries = await listAnnotatedBriefsForUser(userId);
  } catch (err) {
    loadError = sanitizeDatabaseErrorMessage(err);
  }

  return (
    <div>
      <PageHeader
        kicker="< OPPORTUNITIES >"
        title="Opportunities"
        subtitle="Structured register of procurement briefs analyzed in your workspace."
        actions={
          <Link href="/analyzer?add=1" className="bb-btn bb-btn-dark">
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Add opportunity
          </Link>
        }
      />

      <div className="bb-section-pad">
        {loadError ? (
          <ErrorState title="Could not load opportunities" message={loadError} />
        ) : entries.length === 0 ? (
          <div className="bb-panel">
            <EmptyState
              icon={<Compass size={16} strokeWidth={1.75} />}
              title="No saved opportunities yet"
              description="Analyze a tender PDF or brief text in Analyzer to track buyers, deadlines, and qualification verdicts."
              actionLabel="Analyze brief"
              actionHref="/analyzer?add=1"
            />
          </div>
        ) : (
          <MotionFade>
            <OpportunitiesTable entries={entries} />
          </MotionFade>
        )}
      </div>
    </div>
  );
}
