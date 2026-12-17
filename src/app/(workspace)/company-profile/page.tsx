import { CompanyProfileClient } from "../../../components/company-profile/CompanyProfileClient";
import { ErrorState, PageHeader } from "../../../components/StateViews";
import { sanitizeDatabaseErrorMessage } from "../../../lib/briefs-db";
import { getCompanyWorkspaceBundle } from "../../../lib/company-db";
import type { CompanyWorkspaceBundle } from "../../../lib/company-dna-types";
import { isPrivateStorageConfigured } from "../../../lib/private-storage";
import { requireUserId } from "../../../lib/server-auth";

export const dynamic = "force-dynamic";

export default async function CompanyProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ onboarding?: string }>;
}) {
  const userId = await requireUserId();
  const params = await searchParams;
  let bundle: CompanyWorkspaceBundle | null = null;
  let loadError: string | null = null;

  try {
    bundle = await getCompanyWorkspaceBundle(userId);
  } catch (err) {
    loadError = sanitizeDatabaseErrorMessage(err);
  }

  if (loadError || !bundle) {
    return (
      <div>
        <PageHeader
          kicker="< COMPANY PROFILE >"
          title="Company Profile"
          subtitle="Company identity, capabilities, documents, and team intelligence foundation."
        />
        <div className="bb-section-pad">
          <ErrorState
            title="Could not load company profile"
            message={loadError ?? "Database returned an empty response."}
          />
        </div>
      </div>
    );
  }

  const forceOnboarding = params.onboarding === "1";

  return (
    <CompanyProfileClient
      initialBundle={bundle}
      storageConfigured={isPrivateStorageConfigured()}
      initialShowOnboarding={forceOnboarding}
    />
  );
}
