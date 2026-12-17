import { Bell } from "lucide-react";
import { EmptyState, PageHeader } from "../../../components/StateViews";
import { requireUserId } from "../../../lib/server-auth";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  await requireUserId();

  return (
    <div>
      <PageHeader
        kicker="< NOTIFICATIONS >"
        title="Notifications"
        subtitle="Submission deadline alerts and excerpt review notices."
      />
      <div className="bb-section-pad">
        <div className="bb-panel">
          <EmptyState
            icon={<Bell size={16} strokeWidth={1.75} />}
            title="All caught up"
            description="No pending deadline alerts or verification notices."
            actionLabel="Go to Analyzer"
            actionHref="/analyzer"
          />
        </div>
      </div>
    </div>
  );
}
