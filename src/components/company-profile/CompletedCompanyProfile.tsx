"use client";

import { motion } from "framer-motion";
import { Pencil, Save, Sparkles } from "lucide-react";
import React, { useState } from "react";
import type { CompanyWorkspaceBundle } from "../../lib/company-dna-types";
import {
  DocumentsManager,
  ExperienceManager,
  TeamManager,
} from "./CompanyRecordManagers";
import {
  CompletenessSummaryBar,
  Step1CompanyForm,
  Step2CapabilitiesForm,
  buildStep1InitialState,
  buildStep2InitialState,
  type Step1FormState,
  type Step2FormState,
} from "./ProfileShared";

export type ProfileTabId =
  | "overview"
  | "capabilities"
  | "experience"
  | "documents"
  | "team";

const PROFILE_TABS: Array<{ id: ProfileTabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "capabilities", label: "Capabilities" },
  { id: "experience", label: "Experience" },
  { id: "documents", label: "Documents" },
  { id: "team", label: "Team" },
];

export function CompletedCompanyProfile({
  bundle,
  storageConfigured,
  onBundleChange,
  onOpenWizard,
}: {
  bundle: CompanyWorkspaceBundle;
  storageConfigured: boolean;
  onBundleChange: (next: CompanyWorkspaceBundle) => void;
  onOpenWizard: () => void;
}) {
  const company = bundle.company!;
  const [activeTab, setActiveTab] = useState<ProfileTabId>("overview");
  const [editingOverview, setEditingOverview] = useState(false);
  const [step1, setStep1] = useState<Step1FormState>(() =>
    buildStep1InitialState(company)
  );
  const [step2, setStep2] = useState<Step2FormState>(() =>
    buildStep2InitialState(company)
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function saveOverviewChanges(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/company", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete_step1",
          data: {
            ...step1,
            foundedYear: step1.foundedYear ? Number(step1.foundedYear) : null,
          },
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;
      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? `Failed to save overview (HTTP ${res.status}).`);
        return;
      }
      onBundleChange(data.bundle);
      setEditingOverview(false);
      setNotice(
        `Overview updated (profile v${data.bundle.company?.profileVersion}). Previously analyzed briefs are flagged outdated until explicitly re-evaluated.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save overview.");
    } finally {
      setBusy(false);
    }
  }

  async function saveCapabilitiesChanges(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/company", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_capabilities_draft",
          data: {
            ...step2,
            preferredContractMin: step2.preferredContractMin
              ? Number(step2.preferredContractMin)
              : null,
            preferredContractMax: step2.preferredContractMax
              ? Number(step2.preferredContractMax)
              : null,
          },
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;
      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? `Failed to save capabilities (HTTP ${res.status}).`);
        return;
      }
      onBundleChange(data.bundle);
      setNotice(
        `Capabilities updated (profile v${data.bundle.company?.profileVersion}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save capabilities.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bb-panel">
      {/* Top Identity Banner */}
      <div className="bb-profile-banner" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.9rem" }}>
          {company.logoObjectKey ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/api/company/logo"
              alt={`${company.name} logo`}
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "4px",
                objectFit: "contain",
                border: "1px solid var(--bb-border)",
                backgroundColor: "#ffffff",
              }}
            />
          ) : (
            <div className="bb-profile-avatar" aria-hidden="true">
              {company.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <div style={{ fontWeight: 700, fontSize: "1.05rem", color: "var(--bs-ink)" }}>
              {company.name}
            </div>
            <div style={{ fontSize: "0.82rem", color: "var(--bb-ink-secondary)" }}>
              {company.registrationCountry ?? "Country not stated"}
              {company.hqRegion ? ` · ${company.hqRegion}` : ""}
              {company.businessType ? ` · ${company.businessType}` : ""}
            </div>
          </div>
        </div>

        <button type="button" className="bb-btn" onClick={onOpenWizard}>
          <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
          Re-open onboarding wizard
        </button>
      </div>

      <CompletenessSummaryBar
        completeness={bundle.completeness}
        profileVersion={company.profileVersion}
        statusLabel="Active Profile"
      />

      {/* Five Editable Tabs */}
      <div className="bb-profile-tabs-bar" role="tablist" aria-label="Company profile tabs">
        {PROFILE_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className="bb-profile-tab-btn"
              data-active={active}
              onClick={() => {
                setActiveTab(tab.id);
                setError(null);
                setNotice(null);
              }}
            >
              <span>{tab.label}</span>
              {active && (
                <motion.span
                  layoutId="bb-company-tab-underline"
                  className="bb-profile-tab-underline"
                  transition={{ type: "spring", stiffness: 520, damping: 38 }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div style={{ padding: "1.5rem 1.75rem" }}>
        {error && (
          <div className="bb-alert" role="alert" style={{ marginBottom: "1rem" }}>
            {error}
          </div>
        )}
        {notice && (
          <div className="bb-alert-info" style={{ marginBottom: "1rem" }}>
            {notice}
          </div>
        )}

        {activeTab === "overview" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="bb-panel-title">Company overview &amp; legal registration</h2>
              {!editingOverview && (
                <button
                  type="button"
                  className="bb-btn"
                  onClick={() => {
                    setStep1(buildStep1InitialState(company));
                    setEditingOverview(true);
                  }}
                >
                  <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                  Edit overview
                </button>
              )}
            </div>

            {editingOverview ? (
              <form onSubmit={saveOverviewChanges}>
                <Step1CompanyForm
                  company={company}
                  formState={step1}
                  storageConfigured={storageConfigured}
                  disabled={busy}
                  onChange={setStep1}
                  onLogoUploaded={(next) => next && onBundleChange(next as CompanyWorkspaceBundle)}
                  onLogoRemoved={(next) => next && onBundleChange(next as CompanyWorkspaceBundle)}
                />
                <div className="bb-form-actions" style={{ marginTop: "1.1rem" }}>
                  <button type="submit" className="bb-btn bb-btn-dark" disabled={busy}>
                    <Save size={14} strokeWidth={1.75} aria-hidden="true" />
                    {busy ? "Saving…" : "Save overview"}
                  </button>
                  <button
                    type="button"
                    className="bb-btn"
                    disabled={busy}
                    onClick={() => setEditingOverview(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="bb-profile-grid">
                <div className="bb-panel">
                  <div className="bb-kv-row">
                    <span className="bb-kv-label">Company name</span>
                    <span className="bb-kv-value">{company.name}</span>
                  </div>
                  <div className="bb-kv-row">
                    <span className="bb-kv-label">Registration country</span>
                    <span className="bb-kv-value">
                      {company.registrationCountry ?? "Not stated"}
                    </span>
                  </div>
                  <div className="bb-kv-row">
                    <span className="bb-kv-label">Region / State</span>
                    <span className="bb-kv-value">{company.hqRegion ?? "Not stated"}</span>
                  </div>
                  <div className="bb-kv-row">
                    <span className="bb-kv-label">Legal structure</span>
                    <span className="bb-kv-value">{company.legalStructure ?? "Not stated"}</span>
                  </div>
                  <div className="bb-kv-row">
                    <span className="bb-kv-label">Registration number</span>
                    <span className="bb-kv-value">
                      {company.registrationNumber ?? "Not stated"}
                    </span>
                  </div>
                  <div className="bb-kv-row">
                    <span className="bb-kv-label">Founded / Team size</span>
                    <span className="bb-kv-value">
                      {company.foundedYear ?? "—"} · {company.employeeCount ?? "—"}
                    </span>
                  </div>
                  <div className="bb-kv-row">
                    <span className="bb-kv-label">Contact</span>
                    <span className="bb-kv-value">
                      {company.contactName ? `${company.contactName} · ` : ""}
                      {company.contactEmail ?? "Not stated"}
                      {company.contactPhone ? ` · ${company.contactPhone}` : ""}
                    </span>
                  </div>
                  <div className="bb-kv-row">
                    <span className="bb-kv-label">Languages</span>
                    <span className="bb-kv-value">
                      <span className="bb-chip-row" style={{ justifyContent: "flex-end" }}>
                        {company.languages.length > 0 ? (
                          company.languages.map((l) => (
                            <span key={l} className="bb-chip">
                              {l}
                            </span>
                          ))
                        ) : (
                          <span style={{ color: "var(--bb-ink-muted)" }}>None recorded</span>
                        )}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="bb-panel">
                  <div className="bb-panel-header">
                    <span className="bb-panel-title">Completeness checklist</span>
                    <span className="bb-count-label">
                      {bundle.completeness.completedCount}/{bundle.completeness.totalCount}
                    </span>
                  </div>
                  {bundle.completeness.checks.map((chk) => (
                    <div key={chk.id} className="bb-kv-row">
                      <div>
                        <div style={{ fontWeight: 600, color: "var(--bs-ink)" }}>
                          {chk.label}
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "var(--bb-ink-muted)" }}>
                          {chk.detail}
                        </div>
                      </div>
                      <span
                        className={
                          chk.completed ? "bb-pill bb-pill-verified" : "bb-pill bb-pill-review"
                        }
                      >
                        {chk.completed ? "Complete" : "Missing"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "capabilities" && (
          <form onSubmit={saveCapabilitiesChanges}>
            <Step2CapabilitiesForm
              formState={step2}
              capabilities={bundle.capabilities}
              canEditRecords
              disabled={busy}
              onChange={setStep2}
              onCapabilitiesBundleUpdate={(next) =>
                next && onBundleChange(next as CompanyWorkspaceBundle)
              }
            />
            <div className="bb-form-actions" style={{ marginTop: "1.1rem" }}>
              <button type="submit" className="bb-btn bb-btn-dark" disabled={busy}>
                <Save size={14} strokeWidth={1.75} aria-hidden="true" />
                {busy ? "Saving…" : "Save capabilities"}
              </button>
            </div>
          </form>
        )}

        {activeTab === "experience" && (
          <ExperienceManager
            experience={bundle.experience}
            documents={bundle.documents}
            canEdit
            onBundleUpdate={onBundleChange}
          />
        )}

        {activeTab === "documents" && (
          <DocumentsManager
            documents={bundle.documents}
            canEdit
            storageConfigured={storageConfigured}
            onBundleUpdate={onBundleChange}
          />
        )}

        {activeTab === "team" && (
          <TeamManager
            personnel={bundle.personnel}
            documents={bundle.documents}
            canEdit
            onBundleUpdate={onBundleChange}
          />
        )}
      </div>
    </div>
  );
}
