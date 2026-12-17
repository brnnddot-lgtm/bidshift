import { OverviewModule } from "../../../components/OverviewModule";
import { requireUserId } from "../../../lib/server-auth";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const userId = await requireUserId();
  return <OverviewModule userId={userId} />;
}
