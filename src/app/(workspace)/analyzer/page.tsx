import BidSiftWorkspace from "../../../components/BidSiftWorkspace";
import { sanitizeDatabaseErrorMessage } from "../../../lib/briefs-db";
import {
  createUnconfiguredCompanyProfileContext,
  loadCompanyProfileContext,
} from "../../../lib/company-context";
import { requireUserId } from "../../../lib/server-auth";
import { listAnnotatedBriefsForUser } from "../../../lib/workspace-data";
import type { WorkspaceBriefEntry } from "../../../lib/workspace-helpers";

export const dynamic = "force-dynamic";

export default async function AnalyzerPage({
  searchParams,
}: {
  searchParams: Promise<{ brief?: string; add?: string }>;
}) {
  const userId = await requireUserId();
  const params = await searchParams;

  let initialSavedEntries: WorkspaceBriefEntry[] = [];
  let initialLoadError: string | null = null;
  let companyProfile = createUnconfiguredCompanyProfileContext();

  try {
    const [loadedBriefs, loadedProfile] = await Promise.all([
      listAnnotatedBriefsForUser(userId),
      loadCompanyProfileContext(userId),
    ]);
    initialSavedEntries = loadedBriefs;
    companyProfile = loadedProfile;
  } catch (err) {
    initialLoadError = `Could not load saved briefs from Neon: ${sanitizeDatabaseErrorMessage(err)}`;
  }

  return (
    <BidSiftWorkspace
      initialSavedEntries={initialSavedEntries}
      initialLoadError={initialLoadError}
      initialSelectedId={params.brief ?? null}
      initialAdding={params.add === "1"}
      companyName={companyProfile.name}
      companyConfigured={companyProfile.isConfigured}
    />
  );
}
