"use client";

import React, { useState } from "react";
import type { CompanyWorkspaceBundle } from "../../lib/company-dna-types";
import { CompanyOnboardingWizard } from "./CompanyOnboardingWizard";
import { CompletedCompanyProfile } from "./CompletedCompanyProfile";
import { PageHeader } from "../StateViews";

export function CompanyProfileClient({
  initialBundle,
  storageConfigured,
  initialShowOnboarding,
}: {
  initialBundle: CompanyWorkspaceBundle;
  storageConfigured: boolean;
  initialShowOnboarding: boolean;
}) {
  const [bundle, setBundle] = useState<CompanyWorkspaceBundle>(initialBundle);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    initialShowOnboarding ||
      !initialBundle.company ||
      initialBundle.company.onboardingStatus !== "completed"
  );

  return (
    <div>
      <PageHeader
        kicker={showOnboarding ? "< COMPANY ONBOARDING >" : "< COMPANY PROFILE >"}
        title={
          showOnboarding
            ? "Company DNA Onboarding"
            : bundle.company?.name || "Company Profile"
        }
        subtitle={
          showOnboarding
            ? "Configure your company identity, capabilities, delivery history, private documents, and key personnel. Drafts save automatically."
            : "Verified company profile powering personalized bid eligibility evaluation across every analyzed RFP."
        }
        actions={
          bundle.company?.onboardingStatus === "completed" && showOnboarding ? (
            <button
              type="button"
              className="bb-btn"
              onClick={() => setShowOnboarding(false)}
            >
              Return to profile tabs
            </button>
          ) : undefined
        }
      />

      <div className="bb-section-pad">
        {showOnboarding ? (
          <CompanyOnboardingWizard
            bundle={bundle}
            storageConfigured={storageConfigured}
            onBundleChange={setBundle}
            onCompleted={(completedBundle) => {
              setBundle(completedBundle);
              setShowOnboarding(false);
            }}
          />
        ) : (
          <CompletedCompanyProfile
            bundle={bundle}
            storageConfigured={storageConfigured}
            onBundleChange={setBundle}
            onOpenWizard={() => setShowOnboarding(true)}
          />
        )}
      </div>
    </div>
  );
}
