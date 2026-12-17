import {
  createUnconfiguredCompanyProfileContext,
  loadCompanyProfileContext,
} from "../lib/company-context";
import { sanitizeDatabaseErrorMessage } from "../lib/briefs-db";
import type { WorkspaceBriefEntry } from "../lib/workspace-helpers";
import {
  deriveGapItemsFromBriefs,
  getOverviewMetrics,
  listAnnotatedBriefsForUser,
} from "../lib/workspace-data";
import { OverviewInteractive } from "./OverviewInteractive";

export async function OverviewModule({ userId }: { userId: string }) {
  let entries: WorkspaceBriefEntry[] = [];
  let loadError: string | null = null;
  let companyProfile = createUnconfiguredCompanyProfileContext();

  try {
    const [loadedEntries, loadedProfile] = await Promise.all([
      listAnnotatedBriefsForUser(userId),
      loadCompanyProfileContext(userId),
    ]);
    entries = loadedEntries;
    companyProfile = loadedProfile;
  } catch (err) {
    loadError = sanitizeDatabaseErrorMessage(err);
  }

  const metrics = getOverviewMetrics(entries);
  const gaps = deriveGapItemsFromBriefs(entries);

  return (
    <OverviewInteractive
      entries={entries}
      gaps={gaps}
      metrics={metrics}
      companyProfile={companyProfile}
      loadError={loadError}
    />
  );
}
