"use client";

import { ArrowLeft, ArrowRight, Check, CheckCircle2, Save } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import type {
  CompanyWorkspaceBundle,
  OnboardingStepNumber,
} from "../../lib/company-dna-types";
import {
  ExperienceManager,
  DocumentsManager,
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

const STEPS: Array<{
  num: OnboardingStepNumber;
  label: string;
  subtitle: string;
}> = [
  { num: 1, label: "Company info", subtitle: "Identity, location & contacts" },
  { num: 2, label: "Capabilities", subtitle: "Services, skills & coverage" },
  { num: 3, label: "Experience", subtitle: "Past projects & references" },
  { num: 4, label: "Documents", subtitle: "Private compliance vault" },
  { num: 5, label: "Team", subtitle: "Specialists & CVs" },
];

export function CompanyOnboardingWizard({
  bundle,
  storageConfigured,
  onBundleChange,
  onCompleted,
}: {
  bundle: CompanyWorkspaceBundle;
  storageConfigured: boolean;
  onBundleChange: (next: CompanyWorkspaceBundle) => void;
  onCompleted: (next: CompanyWorkspaceBundle) => void;
}) {
  const company = bundle.company;
  const [step, setStep] = useState<OnboardingStepNumber>(
    company?.onboardingStep ?? 1
  );
  const [step1, setStep1] = useState<Step1FormState>(() =>
    buildStep1InitialState(company)
  );
  const [step2, setStep2] = useState<Step2FormState>(() =>
    buildStep2InitialState(company)
  );
  const [busy, setBusy] = useState(false);
  const [saveIndicator, setSaveIndicator] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const step1DirtyRef = useRef(false);
  const step2DirtyRef = useRef(false);

  // Sync step1/step2 inputs cleanly ONLY when first establishing a company row or explicit reset
  const companyIdRef = useRef(company?.id ?? null);
  useEffect(() => {
    if (company?.id && company.id !== companyIdRef.current) {
      companyIdRef.current = company.id;
    }
  }, [company?.id]);

  // Debounced auto-save draft for Step 1 (when active)
  useEffect(() => {
    if (step !== 1 || !step1DirtyRef.current || busy) return;
    if (!step1.name.trim() && !step1.contactEmail.trim() && !step1.registrationCountry.trim()) {
      return;
    }
    const timer = setTimeout(async () => {
      if (!step1DirtyRef.current) return;
      try {
        setSaveIndicator("Auto-saving draft…");
        const res = await fetch("/api/company", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save_step1_draft",
            data: {
              ...step1,
              foundedYear: step1.foundedYear ? Number(step1.foundedYear) : null,
            },
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          bundle?: CompanyWorkspaceBundle;
        } | null;
        if (res.ok && data?.bundle) {
          onBundleChange(data.bundle);
          step1DirtyRef.current = false;
          setSaveIndicator("Draft saved automatically");
        }
      } catch {
        setSaveIndicator(null);
      }
    }, 900);
    return () => clearTimeout(timer);
  }, [step, step1, busy, onBundleChange]);

  // Debounced auto-save draft for Step 2 (when company exists)
  useEffect(() => {
    if (step !== 2 || !step2DirtyRef.current || !company || busy) return;
    const timer = setTimeout(async () => {
      if (!step2DirtyRef.current) return;
      try {
        setSaveIndicator("Auto-saving draft…");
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
        } | null;
        if (res.ok && data?.bundle) {
          onBundleChange(data.bundle);
          step2DirtyRef.current = false;
          setSaveIndicator("Draft saved automatically");
        }
      } catch {
        setSaveIndicator(null);
      }
    }, 900);
    return () => clearTimeout(timer);
  }, [step, step2, company, busy, onBundleChange]);

  async function runPatchAction(
    action: string,
    payload: { step?: OnboardingStepNumber; data?: Record<string, unknown> }
  ): Promise<CompanyWorkspaceBundle | null> {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/company", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;
      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? `Request failed (HTTP ${res.status}).`);
        return null;
      }
      onBundleChange(data.bundle);
      return data.bundle;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error while saving.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDraftExplicit() {
    if (step === 1) {
      step1DirtyRef.current = false;
      const updated = await runPatchAction("save_step1_draft", {
        data: {
          ...step1,
          foundedYear: step1.foundedYear ? Number(step1.foundedYear) : null,
        },
      });
      if (updated) {
        setSaveIndicator("Draft saved");
        setSuccess("Step 1 draft saved to Neon.");
      } else {
        step1DirtyRef.current = true;
      }
    } else if (step === 2) {
      step2DirtyRef.current = false;
      const updated = await runPatchAction("save_capabilities_draft", {
        data: {
          ...step2,
          preferredContractMin: step2.preferredContractMin
            ? Number(step2.preferredContractMin)
            : null,
          preferredContractMax: step2.preferredContractMax
            ? Number(step2.preferredContractMax)
            : null,
        },
      });
      if (updated) {
        setSaveIndicator("Draft saved");
        setSuccess("Step 2 draft saved to Neon.");
      } else {
        step2DirtyRef.current = true;
      }
    } else {
      const updated = await runPatchAction("set_step", { step });
      if (updated) setSuccess("Draft position saved.");
    }
  }

  async function handleNextStep() {
    setError(null);
    setSuccess(null);

    if (step === 1) {
      if (!step1.name.trim()) {
        setError("Company name is required.");
        return;
      }
      if (!step1.registrationCountry.trim()) {
        setError("Registration country is required.");
        return;
      }
      if (!step1.contactEmail.trim()) {
        setError("Contact email is required.");
        return;
      }
      if (step1.languages.length === 0) {
        setError("Add at least one supported working language.");
        return;
      }
      step1DirtyRef.current = false;
      const updated = await runPatchAction("complete_step1", {
        data: {
          ...step1,
          foundedYear: step1.foundedYear ? Number(step1.foundedYear) : null,
        },
      });
      if (updated) {
        setSaveIndicator("Step 1 saved");
        setStep(2);
      } else {
        step1DirtyRef.current = true;
      }
      return;
    }

    if (step === 2) {
      if (step2.primaryServices.length === 0 && step2.technicalSkills.length === 0) {
        setError(
          "Add at least one primary service or technical skill, or click Skip for now."
        );
        return;
      }
      step2DirtyRef.current = false;
      const updated = await runPatchAction("complete_capabilities", {
        data: {
          ...step2,
          preferredContractMin: step2.preferredContractMin
            ? Number(step2.preferredContractMin)
            : null,
          preferredContractMax: step2.preferredContractMax
            ? Number(step2.preferredContractMax)
            : null,
        },
      });
      if (updated) {
        setSaveIndicator("Step 2 saved");
        setStep(3);
      } else {
        step2DirtyRef.current = true;
      }
      return;
    }

    if (step === 3 || step === 4) {
      const updated = await runPatchAction("complete_step", { step });
      if (updated) {
        setStep((step + 1) as OnboardingStepNumber);
      }
      return;
    }

    if (step === 5) {
      const updated = await runPatchAction("complete_onboarding", { step: 5 });
      if (updated) {
        onCompleted(updated);
      }
    }
  }

  async function handleSkipStep() {
    if (step === 1) return;
    if (step === 5) {
      const updated = await runPatchAction("complete_onboarding", { step: 5 });
      if (updated) onCompleted(updated);
      return;
    }
    const updated = await runPatchAction("skip_step", { step });
    if (updated) {
      setStep((Math.min(5, step + 1)) as OnboardingStepNumber);
    }
  }

  async function handleStepJump(target: OnboardingStepNumber) {
    if (!company && target > 1) {
      setError("Save Step 1 (Company info) before jumping to later sections.");
      return;
    }
    setError(null);
    setSuccess(null);
    setStep(target);
    if (company) {
      void runPatchAction("set_step", { step: target });
    }
  }

  const completedSet = new Set(company?.completedSteps ?? []);

  return (
    <div className="bb-panel">
      <CompletenessSummaryBar
        completeness={bundle.completeness}
        profileVersion={company?.profileVersion ?? null}
        statusLabel="Onboarding Draft"
        rightSlot={
          saveIndicator ? (
            <span className="bb-mono" style={{ fontSize: "0.74rem", color: "var(--bb-ink-muted)" }}>
              {saveIndicator}
            </span>
          ) : null
        }
      />

      {/* 5-Step Progress Rail */}
      <nav className="bb-wizard-rail" aria-label="Onboarding steps">
        {STEPS.map((item) => {
          const active = step === item.num;
          const completed = completedSet.has(item.num);
          const locked = !company && item.num > 1;
          return (
            <button
              key={item.num}
              type="button"
              className="bb-wizard-step-btn"
              data-active={active}
              data-completed={completed}
              disabled={locked || busy}
              onClick={() => handleStepJump(item.num)}
            >
              <span className="bb-wizard-num">
                {completed && !active ? (
                  <Check size={13} strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  item.num
                )}
              </span>
              <span style={{ minWidth: 0 }}>
                <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>{item.label}</div>
                <div style={{ fontSize: "0.72rem", color: "var(--bb-ink-muted)" }}>
                  {item.subtitle}
                </div>
              </span>
            </button>
          );
        })}
      </nav>

      <div style={{ padding: "1.5rem 1.75rem" }}>
        {error && (
          <div className="bb-alert" role="alert" style={{ marginBottom: "1rem" }}>
            {error}
          </div>
        )}
        {success && (
          <div className="bb-alert-info" style={{ marginBottom: "1rem" }}>
            {success}
          </div>
        )}

        {step === 1 && (
          <Step1CompanyForm
            company={company}
            formState={step1}
            storageConfigured={storageConfigured}
            disabled={busy}
            onChange={(next) => {
              step1DirtyRef.current = true;
              setStep1(next);
            }}
            onLogoUploaded={(nextBundle) => {
              if (nextBundle) onBundleChange(nextBundle as CompanyWorkspaceBundle);
            }}
            onLogoRemoved={(nextBundle) => {
              if (nextBundle) onBundleChange(nextBundle as CompanyWorkspaceBundle);
            }}
          />
        )}

        {step === 2 && (
          <Step2CapabilitiesForm
            formState={step2}
            capabilities={bundle.capabilities}
            canEditRecords={Boolean(company)}
            disabled={busy}
            onChange={(next) => {
              step2DirtyRef.current = true;
              setStep2(next);
            }}
            onCapabilitiesBundleUpdate={(nextBundle) => {
              if (nextBundle) onBundleChange(nextBundle as CompanyWorkspaceBundle);
            }}
          />
        )}

        {step === 3 && (
          <ExperienceManager
            experience={bundle.experience}
            documents={bundle.documents}
            canEdit={Boolean(company)}
            onBundleUpdate={onBundleChange}
          />
        )}

        {step === 4 && (
          <DocumentsManager
            documents={bundle.documents}
            canEdit={Boolean(company)}
            storageConfigured={storageConfigured}
            onBundleUpdate={onBundleChange}
          />
        )}

        {step === 5 && (
          <TeamManager
            personnel={bundle.personnel}
            documents={bundle.documents}
            canEdit={Boolean(company)}
            onBundleUpdate={onBundleChange}
          />
        )}

        {/* Footer Controls */}
        <div className="bb-wizard-footer">
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {step > 1 && (
              <button
                type="button"
                className="bb-btn"
                disabled={busy}
                onClick={() => handleStepJump((step - 1) as OnboardingStepNumber)}
              >
                <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
                Back
              </button>
            )}
            <button
              type="button"
              className="bb-btn"
              disabled={busy}
              onClick={handleSaveDraftExplicit}
            >
              <Save size={14} strokeWidth={1.75} aria-hidden="true" />
              Save draft
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            {step > 1 && (
              <button
                type="button"
                className="bb-btn"
                disabled={busy}
                onClick={handleSkipStep}
              >
                {step === 5 ? "Skip & finish onboarding" : "Skip for now"}
              </button>
            )}
            <button
              type="button"
              className="bs-btn-flame"
              disabled={busy}
              onClick={handleNextStep}
            >
              {step === 5 ? (
                <>
                  <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
                  <span>{busy ? "Finishing…" : "Finish onboarding"}</span>
                </>
              ) : (
                <>
                  <span>{busy ? "Saving…" : "Save & continue"}</span>
                  <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
