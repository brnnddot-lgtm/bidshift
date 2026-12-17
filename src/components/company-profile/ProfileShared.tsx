"use client";

import { Plus, Trash2, Upload, X } from "lucide-react";
import React, { useState } from "react";
import type {
  CapabilityCategory,
  CompanyCapabilityItem,
  CompanyProfileData,
  ProfileCompletenessReport,
} from "../../lib/company-dna-types";

export function TagListInput({
  id,
  label,
  hint,
  values,
  placeholder,
  suggestions = [],
  onChange,
  disabled = false,
}: {
  id: string;
  label: string;
  hint?: string;
  values: string[];
  placeholder: string;
  suggestions?: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");

  function commitValue(raw: string) {
    const cleaned = raw.trim();
    if (!cleaned) return;
    if (!values.some((v) => v.toLowerCase() === cleaned.toLowerCase())) {
      onChange([...values, cleaned]);
    }
    setDraft("");
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commitValue(draft);
    }
  }

  const unusedSuggestions = suggestions.filter(
    (s) => !values.some((v) => v.toLowerCase() === s.toLowerCase())
  );

  return (
    <div className="bb-field">
      <label htmlFor={id} className="bb-label">
        {label}
      </label>
      <div className="bb-tag-box">
        <div className="bb-tag-input-row">
          <input
            id={id}
            type="text"
            className="bb-input"
            placeholder={placeholder}
            value={draft}
            disabled={disabled}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button
            type="button"
            className="bb-btn"
            disabled={disabled || !draft.trim()}
            onClick={() => commitValue(draft)}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Add
          </button>
        </div>

        {values.length > 0 && (
          <div className="bb-chip-row">
            {values.map((item) => (
              <span key={item} className="bb-tag-pill">
                <span>{item}</span>
                <button
                  type="button"
                  className="bb-tag-remove"
                  aria-label={`Remove ${item}`}
                  disabled={disabled}
                  onClick={() => onChange(values.filter((v) => v !== item))}
                >
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}

        {unusedSuggestions.length > 0 && (
          <div className="bb-chip-row" style={{ alignItems: "center" }}>
            <span className="bb-hint" style={{ marginRight: "0.2rem" }}>
              Quick add:
            </span>
            {unusedSuggestions.slice(0, 6).map((s) => (
              <button
                key={s}
                type="button"
                className="bb-chip"
                style={{ cursor: "pointer" }}
                disabled={disabled}
                onClick={() => commitValue(s)}
              >
                + {s}
              </button>
            ))}
          </div>
        )}
      </div>
      {hint && <span className="bb-hint">{hint}</span>}
    </div>
  );
}

export function CompletenessSummaryBar({
  completeness,
  profileVersion,
  statusLabel,
  rightSlot,
}: {
  completeness: ProfileCompletenessReport;
  profileVersion?: number | null;
  statusLabel: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="bb-progress-wrap">
      <div style={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <div className="bb-kicker-mono" style={{ marginBottom: "0.25rem" }}>
            PROFILE COMPLETENESS · {completeness.completedCount}/{completeness.totalCount} SECTIONS
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <div
              className="bb-progress-bar-track"
              role="progressbar"
              aria-valuenow={completeness.percentage}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="bb-progress-bar-fill"
                style={{ width: `${completeness.percentage}%` }}
              />
            </div>
            <span
              style={{
                fontWeight: 700,
                fontSize: "0.92rem",
                color: "var(--bs-ink)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {completeness.percentage}%
            </span>
            <span className="bb-pill bb-pill-sand">{statusLabel}</span>
            {profileVersion ? (
              <span className="bb-pill bb-pill-demo">v{profileVersion}</span>
            ) : null}
          </div>
        </div>
      </div>

      {rightSlot && <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>{rightSlot}</div>}
    </div>
  );
}

export interface Step1FormState {
  name: string;
  websiteUrl: string;
  businessType: string;
  legalStructure: string;
  registrationCountry: string;
  hqRegion: string;
  registrationNumber: string;
  foundedYear: string;
  employeeCount: string;
  businessAddress: string;
  description: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  languages: string[];
}

export function buildStep1InitialState(
  company: CompanyProfileData | null
): Step1FormState {
  return {
    name: company?.name ?? "",
    websiteUrl: company?.websiteUrl ?? "",
    businessType: company?.businessType ?? "",
    legalStructure: company?.legalStructure ?? "",
    registrationCountry: company?.registrationCountry ?? "",
    hqRegion: company?.hqRegion ?? "",
    registrationNumber: company?.registrationNumber ?? "",
    foundedYear: company?.foundedYear ? String(company.foundedYear) : "",
    employeeCount: company?.employeeCount ?? "",
    businessAddress: company?.businessAddress ?? "",
    description: company?.description ?? "",
    contactName: company?.contactName ?? "",
    contactEmail: company?.contactEmail ?? "",
    contactPhone: company?.contactPhone ?? "",
    languages: company?.languages ?? [],
  };
}

export function Step1CompanyForm({
  company,
  formState,
  onChange,
  onLogoUploaded,
  onLogoRemoved,
  storageConfigured,
  disabled = false,
}: {
  company: CompanyProfileData | null;
  formState: Step1FormState;
  onChange: (next: Step1FormState) => void;
  onLogoUploaded: (nextBundle: unknown) => void;
  onLogoRemoved: (nextBundle: unknown) => void;
  storageConfigured: boolean;
  disabled?: boolean;
}) {
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoVersion, setLogoVersion] = useState(0);

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoBusy(true);
    setLogoError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/company/logo", { method: "POST", body: fd });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setLogoError(data?.error ?? `Logo upload failed (HTTP ${res.status}).`);
        return;
      }
      setLogoVersion((v) => v + 1);
      onLogoUploaded(data?.bundle);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : "Logo upload failed.");
    } finally {
      setLogoBusy(false);
      e.target.value = "";
    }
  }

  async function handleRemoveLogo() {
    setLogoBusy(true);
    setLogoError(null);
    try {
      const res = await fetch("/api/company/logo", { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setLogoError(data?.error ?? "Failed to remove logo.");
        return;
      }
      onLogoRemoved(data?.bundle);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : "Failed to remove logo.");
    } finally {
      setLogoBusy(false);
    }
  }

  function setField<K extends keyof Step1FormState>(key: K, value: Step1FormState[K]) {
    onChange({ ...formState, [key]: value });
  }

  return (
    <div className="bb-form-grid-2">
      {/* Private Company Logo */}
      <div className="bb-field bb-form-span-2">
        <span className="bb-label">Company logo (optional)</span>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "1rem",
            flexWrap: "wrap",
            padding: "0.75rem 0.9rem",
            border: "1px solid var(--bb-border)",
            borderRadius: "4px",
            backgroundColor: "var(--bb-slate)",
          }}
        >
          {company?.logoObjectKey ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/company/logo?v=${logoVersion}`}
              alt={`${formState.name || "Company"} logo`}
              style={{
                width: "44px",
                height: "44px",
                objectFit: "contain",
                borderRadius: "4px",
                border: "1px solid var(--bb-border)",
                backgroundColor: "#ffffff",
              }}
            />
          ) : (
            <div className="bb-profile-avatar" aria-hidden="true">
              {(formState.name || "CO").slice(0, 2).toUpperCase()}
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <label
              className="bb-btn"
              style={{ cursor: logoBusy || disabled ? "not-allowed" : "pointer" }}
            >
              <Upload size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{logoBusy ? "Uploading…" : company?.logoObjectKey ? "Replace logo" : "Upload logo"}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={logoBusy || disabled}
                onChange={handleLogoChange}
                style={{ display: "none" }}
              />
            </label>
            {company?.logoObjectKey && (
              <button
                type="button"
                className="bb-btn"
                disabled={logoBusy || disabled}
                onClick={handleRemoveLogo}
              >
                Remove
              </button>
            )}
            <span className="bb-hint">
              PNG, JPEG, or WebP up to 2 MB stored in private object storage.
              {!storageConfigured && " (Storage not configured)"}
            </span>
          </div>
        </div>
        {logoError && (
          <div className="bb-alert" role="alert" style={{ marginTop: "0.35rem" }}>
            {logoError}
          </div>
        )}
      </div>

      <div className="bb-field">
        <label htmlFor="comp-name" className="bb-label">
          Company name *
        </label>
        <input
          id="comp-name"
          type="text"
          className="bb-input"
          placeholder="Acme Digital Labs Ltd."
          value={formState.name}
          disabled={disabled}
          required
          onChange={(e) => setField("name", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-website" className="bb-label">
          Website
        </label>
        <input
          id="comp-website"
          type="url"
          className="bb-input"
          placeholder="https://acmedigital.example.com"
          value={formState.websiteUrl}
          disabled={disabled}
          onChange={(e) => setField("websiteUrl", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-business-type" className="bb-label">
          Business type
        </label>
        <input
          id="comp-business-type"
          type="text"
          className="bb-input"
          placeholder="Digital product & engineering studio"
          value={formState.businessType}
          disabled={disabled}
          onChange={(e) => setField("businessType", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-legal-structure" className="bb-label">
          Legal structure
        </label>
        <input
          id="comp-legal-structure"
          type="text"
          className="bb-input"
          placeholder="LLC / Private Limited / Corporation"
          value={formState.legalStructure}
          disabled={disabled}
          onChange={(e) => setField("legalStructure", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-country" className="bb-label">
          Registration country *
        </label>
        <input
          id="comp-country"
          type="text"
          className="bb-input"
          placeholder="United States / United Kingdom / Canada"
          value={formState.registrationCountry}
          disabled={disabled}
          required
          onChange={(e) => setField("registrationCountry", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-region" className="bb-label">
          State / Province / Region
        </label>
        <input
          id="comp-region"
          type="text"
          className="bb-input"
          placeholder="Minnesota / England / Ontario"
          value={formState.hqRegion}
          disabled={disabled}
          onChange={(e) => setField("hqRegion", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-reg-number" className="bb-label">
          Registration number
        </label>
        <input
          id="comp-reg-number"
          type="text"
          className="bb-input"
          placeholder="EIN / Company No. / Trade Reg."
          value={formState.registrationNumber}
          disabled={disabled}
          onChange={(e) => setField("registrationNumber", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-founded" className="bb-label">
          Founded year
        </label>
        <input
          id="comp-founded"
          type="number"
          min={1800}
          max={new Date().getUTCFullYear() + 1}
          className="bb-input"
          placeholder="2019"
          value={formState.foundedYear}
          disabled={disabled}
          onChange={(e) => setField("foundedYear", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-employees" className="bb-label">
          Employee count
        </label>
        <select
          id="comp-employees"
          className="bb-input"
          value={formState.employeeCount}
          disabled={disabled}
          onChange={(e) => setField("employeeCount", e.target.value)}
        >
          <option value="">Select team size</option>
          <option value="1-5">1–5</option>
          <option value="6-15">6–15</option>
          <option value="16-50">16–50</option>
          <option value="51-200">51–200</option>
          <option value="200+">200+</option>
        </select>
      </div>

      <div className="bb-field">
        <label htmlFor="comp-contact-name" className="bb-label">
          Primary contact person
        </label>
        <input
          id="comp-contact-name"
          type="text"
          className="bb-input"
          placeholder="Full name"
          value={formState.contactName}
          disabled={disabled}
          onChange={(e) => setField("contactName", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-contact-email" className="bb-label">
          Contact email *
        </label>
        <input
          id="comp-contact-email"
          type="email"
          className="bb-input"
          placeholder="tenders@company.example.com"
          value={formState.contactEmail}
          disabled={disabled}
          required
          onChange={(e) => setField("contactEmail", e.target.value)}
        />
      </div>

      <div className="bb-field">
        <label htmlFor="comp-contact-phone" className="bb-label">
          Contact phone
        </label>
        <input
          id="comp-contact-phone"
          type="text"
          className="bb-input"
          placeholder="+1 555-0140"
          value={formState.contactPhone}
          disabled={disabled}
          onChange={(e) => setField("contactPhone", e.target.value)}
        />
      </div>

      <div className="bb-field bb-form-span-2">
        <label htmlFor="comp-address" className="bb-label">
          Business address
        </label>
        <input
          id="comp-address"
          type="text"
          className="bb-input"
          placeholder="Street, suite, city, postal code, country"
          value={formState.businessAddress}
          disabled={disabled}
          onChange={(e) => setField("businessAddress", e.target.value)}
        />
      </div>

      <div className="bb-field bb-form-span-2">
        <label htmlFor="comp-description" className="bb-label">
          Company description
        </label>
        <textarea
          id="comp-description"
          className="bb-textarea"
          style={{ minHeight: "100px" }}
          placeholder="Concise summary of core offering, specialization, and procurement track record."
          value={formState.description}
          disabled={disabled}
          onChange={(e) => setField("description", e.target.value)}
        />
      </div>

      <div className="bb-form-span-2">
        <TagListInput
          id="comp-languages"
          label="Supported working languages *"
          values={formState.languages}
          placeholder="Add language (e.g. English, French)"
          suggestions={["English", "French", "Spanish", "German", "Arabic"]}
          onChange={(next) => setField("languages", next)}
          disabled={disabled}
          hint="Used directly to evaluate proposal language rules."
        />
      </div>
    </div>
  );
}

export interface Step2FormState {
  primaryServices: string[];
  secondaryServices: string[];
  customServiceCategories: string[];
  industriesServed: string[];
  technicalSkills: string[];
  deliveryCapacity: string;
  remoteAvailable: boolean;
  onsiteAvailable: boolean;
  geographicCoverage: string[];
  preferredContractMin: string;
  preferredContractMax: string;
  preferredContractCurrency: string;
  supportedProjectTypes: string[];
}

export function buildStep2InitialState(
  company: CompanyProfileData | null
): Step2FormState {
  return {
    primaryServices: company?.primaryServices ?? [],
    secondaryServices: company?.secondaryServices ?? [],
    customServiceCategories: company?.customServiceCategories ?? [],
    industriesServed: company?.industriesServed ?? [],
    technicalSkills: company?.technicalSkills ?? [],
    deliveryCapacity: company?.deliveryCapacity ?? "",
    remoteAvailable: company?.remoteAvailable ?? true,
    onsiteAvailable: company?.onsiteAvailable ?? false,
    geographicCoverage: company?.geographicCoverage ?? [],
    preferredContractMin:
      company?.preferredContractMin !== null &&
      company?.preferredContractMin !== undefined
        ? String(company.preferredContractMin)
        : "",
    preferredContractMax:
      company?.preferredContractMax !== null &&
      company?.preferredContractMax !== undefined
        ? String(company.preferredContractMax)
        : "",
    preferredContractCurrency: company?.preferredContractCurrency ?? "USD",
    supportedProjectTypes: company?.supportedProjectTypes ?? [],
  };
}

export function Step2CapabilitiesForm({
  formState,
  onChange,
  capabilities,
  onCapabilitiesBundleUpdate,
  canEditRecords,
  disabled = false,
}: {
  formState: Step2FormState;
  onChange: (next: Step2FormState) => void;
  capabilities: CompanyCapabilityItem[];
  onCapabilitiesBundleUpdate: (bundle: unknown) => void;
  canEditRecords: boolean;
  disabled?: boolean;
}) {
  const [capName, setCapName] = useState("");
  const [capCategory, setCapCategory] = useState<CapabilityCategory>("certification");
  const [capIssuer, setCapIssuer] = useState("");
  const [capNote, setCapNote] = useState("");
  const [capBusy, setCapBusy] = useState(false);
  const [capError, setCapError] = useState<string | null>(null);

  function setField<K extends keyof Step2FormState>(key: K, value: Step2FormState[K]) {
    onChange({ ...formState, [key]: value });
  }

  async function handleAddCapabilityRecord(e: React.FormEvent) {
    e.preventDefault();
    if (!capName.trim()) {
      setCapError("Enter a capability or credential name.");
      return;
    }
    setCapBusy(true);
    setCapError(null);
    try {
      const res = await fetch("/api/company/capabilities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: capName.trim(),
          category: capCategory,
          issuer: capIssuer.trim() || null,
          evidenceNote: capNote.trim() || null,
          verified: false,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCapError(data?.error ?? "Failed to add capability entry.");
        return;
      }
      setCapName("");
      setCapIssuer("");
      setCapNote("");
      onCapabilitiesBundleUpdate(data?.bundle);
    } catch (err) {
      setCapError(err instanceof Error ? err.message : "Failed to save capability.");
    } finally {
      setCapBusy(false);
    }
  }

  async function handleDeleteCapabilityRecord(id: string) {
    setCapBusy(true);
    setCapError(null);
    try {
      const res = await fetch(`/api/company/capabilities/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCapError(data?.error ?? "Failed to remove item.");
        return;
      }
      onCapabilitiesBundleUpdate(data?.bundle);
    } catch (err) {
      setCapError(err instanceof Error ? err.message : "Failed to remove item.");
    } finally {
      setCapBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      <div className="bb-form-grid-2">
        <div className="bb-form-span-2">
          <TagListInput
            id="cap-primary"
            label="Primary services *"
            values={formState.primaryServices}
            placeholder="e.g. Web design & development"
            suggestions={[
              "Web design & development",
              "UI/UX design",
              "Brand strategy & identity",
              "Software engineering",
              "CMS implementation",
            ]}
            onChange={(next) => setField("primaryServices", next)}
            disabled={disabled}
          />
        </div>

        <TagListInput
          id="cap-secondary"
          label="Secondary services"
          values={formState.secondaryServices}
          placeholder="e.g. Accessibility auditing"
          suggestions={["Accessibility (WCAG 2.1)", "SEO & analytics", "Maintenance & SLA"]}
          onChange={(next) => setField("secondaryServices", next)}
          disabled={disabled}
        />

        <TagListInput
          id="cap-custom"
          label="Custom service categories"
          values={formState.customServiceCategories}
          placeholder="e.g. Public portal modernization"
          onChange={(next) => setField("customServiceCategories", next)}
          disabled={disabled}
        />

        <TagListInput
          id="cap-industries"
          label="Industries served"
          values={formState.industriesServed}
          placeholder="e.g. Public Sector, Healthcare"
          suggestions={["Public Sector", "Intergovernmental / NGO", "Education", "Financial Services"]}
          onChange={(next) => setField("industriesServed", next)}
          disabled={disabled}
        />

        <TagListInput
          id="cap-skills"
          label="Technical skills & technologies"
          values={formState.technicalSkills}
          placeholder="e.g. Next.js, TypeScript, Drupal, WordPress"
          suggestions={["Next.js", "TypeScript", "WordPress", "Drupal", "PostgreSQL", "AWS"]}
          onChange={(next) => setField("technicalSkills", next)}
          disabled={disabled}
        />

        <TagListInput
          id="cap-geo"
          label="Geographic coverage"
          values={formState.geographicCoverage}
          placeholder="e.g. Global remote, North America, Europe"
          suggestions={["Global (Remote)", "United States", "European Union", "United Kingdom"]}
          onChange={(next) => setField("geographicCoverage", next)}
          disabled={disabled}
        />

        <TagListInput
          id="cap-project-types"
          label="Supported project types"
          values={formState.supportedProjectTypes}
          placeholder="e.g. Website redesign, Design system"
          suggestions={["Website Redesign", "Web Application", "Brand Identity", "Discovery & Audit"]}
          onChange={(next) => setField("supportedProjectTypes", next)}
          disabled={disabled}
        />

        <div className="bb-field">
          <label htmlFor="cap-capacity" className="bb-label">
            Delivery capacity
          </label>
          <input
            id="cap-capacity"
            type="text"
            className="bb-input"
            placeholder="e.g. 2 concurrent multi-month projects / 160 hrs/wk"
            value={formState.deliveryCapacity}
            disabled={disabled}
            onChange={(e) => setField("deliveryCapacity", e.target.value)}
          />
        </div>

        <div className="bb-field">
          <span className="bb-label">Delivery mode</span>
          <div style={{ display: "flex", gap: "1.25rem", paddingTop: "0.45rem" }}>
            <label className="bb-checkbox-row">
              <input
                type="checkbox"
                checked={formState.remoteAvailable}
                disabled={disabled}
                onChange={(e) => setField("remoteAvailable", e.target.checked)}
              />
              <span>Remote delivery available</span>
            </label>
            <label className="bb-checkbox-row">
              <input
                type="checkbox"
                checked={formState.onsiteAvailable}
                disabled={disabled}
                onChange={(e) => setField("onsiteAvailable", e.target.checked)}
              />
              <span>Onsite delivery available</span>
            </label>
          </div>
        </div>

        <div className="bb-field">
          <label htmlFor="cap-val-min" className="bb-label">
            Preferred contract minimum
          </label>
          <input
            id="cap-val-min"
            type="number"
            min={0}
            className="bb-input"
            placeholder="25000"
            value={formState.preferredContractMin}
            disabled={disabled}
            onChange={(e) => setField("preferredContractMin", e.target.value)}
          />
        </div>

        <div className="bb-field">
          <div style={{ display: "grid", gridTemplateColumns: "1fr 100px", gap: "0.5rem" }}>
            <div className="bb-field">
              <label htmlFor="cap-val-max" className="bb-label">
                Preferred contract maximum
              </label>
              <input
                id="cap-val-max"
                type="number"
                min={0}
                className="bb-input"
                placeholder="250000"
                value={formState.preferredContractMax}
                disabled={disabled}
                onChange={(e) => setField("preferredContractMax", e.target.value)}
              />
            </div>
            <div className="bb-field">
              <label htmlFor="cap-currency" className="bb-label">
                Currency
              </label>
              <input
                id="cap-currency"
                type="text"
                maxLength={8}
                className="bb-input"
                value={formState.preferredContractCurrency}
                disabled={disabled}
                onChange={(e) => setField("preferredContractCurrency", e.target.value.toUpperCase())}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Explicit Credentials / Specific Capabilities Sub-records */}
      <div
        style={{
          borderTop: "1px solid var(--bb-border)",
          paddingTop: "1rem",
        }}
      >
        <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "var(--bs-ink)" }}>
          Declared certifications, registrations &amp; insurance records (optional)
        </div>
        <p className="bb-hint" style={{ marginTop: "0.2rem", marginBottom: "0.75rem" }}>
          Declarations added here remain unverified unless backed by an official verification workflow.
        </p>

        {canEditRecords ? (
          <form
            onSubmit={handleAddCapabilityRecord}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "0.5rem",
              alignItems: "end",
              marginBottom: "0.75rem",
            }}
          >
            <div className="bb-field">
              <label htmlFor="cap-rec-name" className="bb-label">
                Name
              </label>
              <input
                id="cap-rec-name"
                type="text"
                className="bb-input"
                placeholder="e.g. ISO 27001 / SAM.gov"
                value={capName}
                disabled={capBusy || disabled}
                onChange={(e) => setCapName(e.target.value)}
              />
            </div>
            <div className="bb-field">
              <label htmlFor="cap-rec-cat" className="bb-label">
                Category
              </label>
              <select
                id="cap-rec-cat"
                className="bb-input"
                value={capCategory}
                disabled={capBusy || disabled}
                onChange={(e) => setCapCategory(e.target.value as CapabilityCategory)}
              >
                <option value="certification">Certification</option>
                <option value="registration">Registration</option>
                <option value="insurance">Insurance</option>
                <option value="capability">Capability</option>
              </select>
            </div>
            <div className="bb-field">
              <label htmlFor="cap-rec-issuer" className="bb-label">
                Issuer / Note
              </label>
              <input
                id="cap-rec-issuer"
                type="text"
                className="bb-input"
                placeholder="e.g. BSI / State Registry"
                value={capIssuer}
                disabled={capBusy || disabled}
                onChange={(e) => setCapIssuer(e.target.value)}
              />
            </div>
            <button type="submit" className="bb-btn" disabled={capBusy || disabled}>
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              Add item
            </button>
          </form>
        ) : (
          <div className="bb-alert-info" style={{ marginBottom: "0.75rem" }}>
            Complete Step 1 (Company basics) first to attach structured credential records.
          </div>
        )}

        {capError && (
          <div className="bb-alert" role="alert" style={{ marginBottom: "0.75rem" }}>
            {capError}
          </div>
        )}

        {capabilities.length > 0 && (
          <ul className="bb-list-plain">
            {capabilities.map((cap) => (
              <li
                key={cap.id}
                className="bb-item-box"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                }}
              >
                <div>
                  <div className="bb-item-title">{cap.name}</div>
                  <div className="bb-hint">
                    {cap.category}
                    {cap.issuer ? ` · ${cap.issuer}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <span
                    className={
                      cap.verified ? "bb-pill bb-pill-verified" : "bb-pill bb-pill-review"
                    }
                  >
                    {cap.verified ? "Verified" : "Unverified"}
                  </span>
                  <button
                    type="button"
                    className="bb-icon-btn"
                    aria-label={`Remove ${cap.name}`}
                    disabled={capBusy || disabled}
                    onClick={() => handleDeleteCapabilityRecord(cap.id)}
                  >
                    <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
