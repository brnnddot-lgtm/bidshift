import { CreditCard } from "lucide-react";
import { EmptyState, PageHeader } from "../../../components/StateViews";
import { requireUserId } from "../../../lib/server-auth";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  await requireUserId();

  return (
    <div>
      <PageHeader
        kicker="< BILLING >"
        title="Billing"
        subtitle="Workspace plan and private beta status."
      />
      <div className="bb-section-pad">
        <div className="bb-panel">
          <EmptyState
            icon={<CreditCard size={16} strokeWidth={1.75} />}
            title="Private Beta"
            description="Your workspace is currently on private beta access with no active billing charges."
          />
        </div>
      </div>
    </div>
  );
}
