import { currentUser } from "@clerk/nextjs/server";
import { MotionFade } from "../../../components/MotionPrimitives";
import { PageHeader } from "../../../components/StateViews";
import { sanitizeDatabaseErrorMessage } from "../../../lib/briefs-db";
import { requireUserId } from "../../../lib/server-auth";
import { getCompanyFoundationSummary } from "../../../lib/workspace-data";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const userId = await requireUserId();
  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress ?? "Not available";

  let teamCount = 0;
  let dbStatus = "Connected";
  try {
    const summary = await getCompanyFoundationSummary(userId);
    teamCount = summary.teamMembersCount;
  } catch (err) {
    dbStatus = `Error: ${sanitizeDatabaseErrorMessage(err)}`;
  }

  return (
    <div>
      <PageHeader
        kicker="< SETTINGS >"
        title="Settings"
        subtitle="Account session, authorization boundaries, and workspace storage."
      />

      <div className="bb-section-pad">
        <MotionFade className="bb-profile-grid">
          <section className="bb-panel">
            <div className="bb-panel-header">
              <h2 className="bb-panel-title">Account</h2>
            </div>
            <div className="bb-kv-row">
              <span className="bb-kv-label">Email</span>
              <span className="bb-kv-value">{email}</span>
            </div>
            <div className="bb-kv-row">
              <span className="bb-kv-label">User ID</span>
              <span className="bb-kv-value">
                <span className="bb-code-inline">{userId}</span>
              </span>
            </div>
            <div className="bb-kv-row">
              <span className="bb-kv-label">Auth provider</span>
              <span className="bb-kv-value">Clerk</span>
            </div>
          </section>

          <section className="bb-panel">
            <div className="bb-panel-header">
              <h2 className="bb-panel-title">Workspace</h2>
            </div>
            <div className="bb-kv-row">
              <span className="bb-kv-label">Database</span>
              <span className="bb-kv-value">{dbStatus}</span>
            </div>
            <div className="bb-kv-row">
              <span className="bb-kv-label">Data scope</span>
              <span className="bb-kv-value">Private to signed-in user</span>
            </div>
            <div className="bb-kv-row">
              <span className="bb-kv-label">Team members</span>
              <span className="bb-kv-value">{teamCount}</span>
            </div>
          </section>
        </MotionFade>
      </div>
    </div>
  );
}
