import { Plus } from "lucide-react";
import Link from "next/link";
import { MotionFade } from "../../../components/MotionPrimitives";
import { OpportunityRadarClient } from "../../../components/radar/OpportunityRadarClient";
import { ErrorState, PageHeader } from "../../../components/StateViews";
import { sanitizeDatabaseErrorMessage } from "../../../lib/briefs-db";
import { buildCompanyProfileContextFromBundle } from "../../../lib/company-context";
import { getCompanyWorkspaceBundle } from "../../../lib/company-db";
import { SOURCE_FEASIBILITY_CATALOG } from "../../../lib/radar/adapters";
import {
  getAiUsageSummaryForUser,
  listRadarSources,
  queryMatchedOpportunitiesForUser,
} from "../../../lib/radar/radar-db";
import { requireUserId } from "../../../lib/server-auth";
import { listAnnotatedBriefsForUser } from "../../../lib/workspace-data";
import type { WorkspaceBriefEntry } from "../../../lib/workspace-helpers";

export const dynamic = "force-dynamic";

export default async function OpportunitiesPage() {
  const userId = await requireUserId();
  let analyzedEntries: WorkspaceBriefEntry[] = [];
  let loadError: string | null = null;
  let initialFeed: React.ComponentProps<typeof OpportunityRadarClient>["initialFeed"] | null =
    null;

  try {
    const [briefs, bundle, sources, aiUsage] = await Promise.all([
      listAnnotatedBriefsForUser(userId),
      getCompanyWorkspaceBundle(userId),
      listRadarSources(),
      getAiUsageSummaryForUser(userId),
    ]);
    analyzedEntries = briefs;
    const profile = buildCompanyProfileContextFromBundle(bundle);
    const feed = await queryMatchedOpportunitiesForUser({
      userId,
      filters: { tab: "for_you", page: 1, pageSize: 20, excludeExpired: true },
      profile,
      bundle,
    });

    initialFeed = {
      ...feed,
      sources,
      aiUsage,
      profileConfigured: profile.isConfigured,
      companyName: bundle.company?.name ?? null,
      feasibilityCatalog: [...SOURCE_FEASIBILITY_CATALOG],
    };
  } catch (err) {
    loadError = sanitizeDatabaseErrorMessage(err);
  }

  return (
    <div>
      <PageHeader
        kicker="< OPPORTUNITY RADAR >"
        title="Opportunities"
        subtitle="Discover live international & UK tenders matched deterministically against your Company DNA before running paid AI qualification."
        actions={
          <Link href="/analyzer?add=1" className="bb-btn bb-btn-dark">
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Manual brief
          </Link>
        }
      />

      <div className="bb-section-pad">
        {loadError || !initialFeed ? (
          <ErrorState
            title="Could not load Opportunity Radar"
            message={loadError ?? "Database unavailable"}
          />
        ) : (
          <MotionFade>
            <OpportunityRadarClient
              initialFeed={initialFeed}
              analyzedBriefEntries={analyzedEntries}
            />
          </MotionFade>
        )}
      </div>
    </div>
  );
}
