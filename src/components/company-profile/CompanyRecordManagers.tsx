"use client";

import {
  Download,
  ExternalLink,
  FileCheck2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import React, { useState } from "react";
import {
  COMPANY_DOCUMENT_CATEGORIES,
  type CompanyDocumentCategory,
  type CompanyDocumentItem,
  type CompanyExperienceItem,
  type CompanyTeamMemberItem,
  type CompanyWorkspaceBundle,
} from "../../lib/company-dna-types";
import { TagListInput } from "./ProfileShared";

function formatDocCategory(cat: CompanyDocumentCategory, custom?: string | null): string {
  if (cat === "custom" && custom) return custom;
  return (
    COMPANY_DOCUMENT_CATEGORIES.find((c) => c.value === cat)?.label ?? cat
  );
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/* ==========================================================================
   3. Experience Manager (Step 3 & Tab 3)
   ========================================================================== */

interface ExpFormState {
  projectTitle: string;
  clientName: string;
  industry: string;
  location: string;
  contractValue: string;
  contractCurrency: string;
  valueConfidential: boolean;
  startDate: string;
  completionDate: string;
  summary: string;
  technologies: string[];
  servicesDelivered: string[];
  portfolioUrl: string;
  supportingDocumentId: string;
  referenceAvailable: boolean;
  referenceContactName: string;
  referenceContactEmail: string;
  referenceContactRole: string;
}

const EMPTY_EXP: ExpFormState = {
  projectTitle: "",
  clientName: "",
  industry: "",
  location: "",
  contractValue: "",
  contractCurrency: "USD",
  valueConfidential: false,
  startDate: "",
  completionDate: "",
  summary: "",
  technologies: [],
  servicesDelivered: [],
  portfolioUrl: "",
  supportingDocumentId: "",
  referenceAvailable: false,
  referenceContactName: "",
  referenceContactEmail: "",
  referenceContactRole: "",
};

function expToFormState(item: CompanyExperienceItem): ExpFormState {
  return {
    projectTitle: item.projectTitle,
    clientName: item.clientName ?? "",
    industry: item.industry ?? "",
    location: item.location ?? "",
    contractValue:
      item.contractValue !== null && item.contractValue !== undefined
        ? String(item.contractValue)
        : "",
    contractCurrency: item.contractCurrency || "USD",
    valueConfidential: item.valueConfidential,
    startDate: item.startDate ?? "",
    completionDate: item.completionDate ?? "",
    summary: item.summary ?? "",
    technologies: item.technologies,
    servicesDelivered: item.servicesDelivered,
    portfolioUrl: item.portfolioUrl ?? "",
    supportingDocumentId: item.supportingDocumentId ?? "",
    referenceAvailable: item.referenceAvailable,
    referenceContactName: item.referenceContactName ?? "",
    referenceContactEmail: item.referenceContactEmail ?? "",
    referenceContactRole: item.referenceContactRole ?? "",
  };
}

export function ExperienceManager({
  experience,
  documents,
  canEdit,
  onBundleUpdate,
}: {
  experience: CompanyExperienceItem[];
  documents: CompanyDocumentItem[];
  canEdit: boolean;
  onBundleUpdate: (bundle: CompanyWorkspaceBundle) => void;
}) {
  const [showForm, setShowForm] = useState(experience.length === 0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ExpFormState>(EMPTY_EXP);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function startNew() {
    setEditingId(null);
    setForm(EMPTY_EXP);
    setShowForm(true);
    setError(null);
    setNotice(null);
  }

  function startEdit(item: CompanyExperienceItem) {
    setEditingId(item.id);
    setForm(expToFormState(item));
    setShowForm(true);
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.projectTitle.trim()) {
      setError("Project title is required.");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const payload = {
        projectTitle: form.projectTitle.trim(),
        clientName: form.clientName.trim() || null,
        sector: form.industry.trim() || null,
        industry: form.industry.trim() || null,
        location: form.location.trim() || null,
        contractValue: form.contractValue ? Number(form.contractValue) : null,
        contractCurrency: form.contractCurrency.trim() || "USD",
        valueConfidential: form.valueConfidential,
        startDate: form.startDate || null,
        completionDate: form.completionDate || null,
        summary: form.summary.trim() || null,
        technologies: form.technologies,
        servicesDelivered: form.servicesDelivered,
        portfolioUrl: form.portfolioUrl.trim() || null,
        supportingDocumentId: form.supportingDocumentId || null,
        referenceAvailable: form.referenceAvailable,
        referenceContactName: form.referenceContactName.trim() || null,
        referenceContactEmail: form.referenceContactEmail.trim() || null,
        referenceContactRole: form.referenceContactRole.trim() || null,
      };

      const url = editingId
        ? `/api/company/experience/${encodeURIComponent(editingId)}`
        : "/api/company/experience";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;

      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? `Failed to save project (HTTP ${res.status}).`);
        return;
      }

      onBundleUpdate(data.bundle);
      setNotice(editingId ? "Experience record updated." : "Project added to company profile.");
      setEditingId(null);
      setForm(EMPTY_EXP);
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save experience.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/company/experience/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;
      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? "Failed to remove experience record.");
        return;
      }
      onBundleUpdate(data.bundle);
      setNotice("Experience record removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove experience.");
    } finally {
      setBusy(false);
    }
  }

  if (!canEdit) {
    return (
      <div className="bb-alert-info">
        Complete and save Step 1 (Company basics) before adding experience records.
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ fontWeight: 600, color: "var(--bs-ink)" }}>
            Past project delivery &amp; client references ({experience.length})
          </div>
          <div className="bb-hint">
            Projects marked with an available client reference count toward tender reference eligibility.
          </div>
        </div>
        {!showForm && (
          <button type="button" className="bb-btn bb-btn-dark" onClick={startNew}>
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Add project
          </button>
        )}
      </div>

      {notice && <div className="bb-alert-info">{notice}</div>}
      {error && (
        <div className="bb-alert" role="alert">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bb-panel"
          style={{ padding: "1.1rem" }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "0.9rem",
            }}
          >
            <h3 className="bb-panel-title">
              {editingId ? "Edit project record" : "Add project record"}
            </h3>
            {experience.length > 0 && (
              <button
                type="button"
                className="bb-btn"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                  setError(null);
                }}
              >
                Cancel
              </button>
            )}
          </div>

          <div className="bb-form-grid-2">
            <div className="bb-field">
              <label htmlFor="exp-title" className="bb-label">
                Project name *
              </label>
              <input
                id="exp-title"
                type="text"
                className="bb-input"
                placeholder="e.g. Climate Data Portal Redesign"
                value={form.projectTitle}
                disabled={busy}
                required
                onChange={(e) => setForm({ ...form, projectTitle: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <label htmlFor="exp-client" className="bb-label">
                Client name
              </label>
              <input
                id="exp-client"
                type="text"
                className="bb-input"
                placeholder="e.g. Nordic Open Climate Foundation"
                value={form.clientName}
                disabled={busy}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <label htmlFor="exp-industry" className="bb-label">
                Industry
              </label>
              <input
                id="exp-industry"
                type="text"
                className="bb-input"
                placeholder="e.g. Public Sector / Environment"
                value={form.industry}
                disabled={busy}
                onChange={(e) => setForm({ ...form, industry: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <label htmlFor="exp-location" className="bb-label">
                Location
              </label>
              <input
                id="exp-location"
                type="text"
                className="bb-input"
                placeholder="e.g. Norway (Remote delivery)"
                value={form.location}
                disabled={busy}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 90px", gap: "0.5rem" }}>
                <div className="bb-field">
                  <label htmlFor="exp-val" className="bb-label">
                    Contract value
                  </label>
                  <input
                    id="exp-val"
                    type="number"
                    min={0}
                    className="bb-input"
                    placeholder="85000"
                    value={form.contractValue}
                    disabled={busy}
                    onChange={(e) => setForm({ ...form, contractValue: e.target.value })}
                  />
                </div>
                <div className="bb-field">
                  <label htmlFor="exp-cur" className="bb-label">
                    Currency
                  </label>
                  <input
                    id="exp-cur"
                    type="text"
                    maxLength={8}
                    className="bb-input"
                    value={form.contractCurrency}
                    disabled={busy}
                    onChange={(e) =>
                      setForm({ ...form, contractCurrency: e.target.value.toUpperCase() })
                    }
                  />
                </div>
              </div>
              <label className="bb-checkbox-row" style={{ marginTop: "0.25rem" }}>
                <input
                  type="checkbox"
                  checked={form.valueConfidential}
                  disabled={busy}
                  onChange={(e) => setForm({ ...form, valueConfidential: e.target.checked })}
                />
                <span>Keep contract value confidential</span>
              </label>
            </div>

            <div className="bb-field">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <div className="bb-field">
                  <label htmlFor="exp-start" className="bb-label">
                    Start date
                  </label>
                  <input
                    id="exp-start"
                    type="date"
                    className="bb-input"
                    value={form.startDate}
                    disabled={busy}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  />
                </div>
                <div className="bb-field">
                  <label htmlFor="exp-end" className="bb-label">
                    Completion date
                  </label>
                  <input
                    id="exp-end"
                    type="date"
                    className="bb-input"
                    value={form.completionDate}
                    disabled={busy}
                    onChange={(e) => setForm({ ...form, completionDate: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="bb-field bb-form-span-2">
              <label htmlFor="exp-summary" className="bb-label">
                Project description
              </label>
              <textarea
                id="exp-summary"
                className="bb-textarea"
                style={{ minHeight: "88px" }}
                placeholder="Scope, outcomes, accessibility or compliance milestones delivered."
                value={form.summary}
                disabled={busy}
                onChange={(e) => setForm({ ...form, summary: e.target.value })}
              />
            </div>

            <TagListInput
              id="exp-services"
              label="Services delivered"
              values={form.servicesDelivered}
              placeholder="e.g. UX architecture, CMS migration"
              onChange={(next) => setForm({ ...form, servicesDelivered: next })}
              disabled={busy}
            />

            <TagListInput
              id="exp-tech"
              label="Technologies used"
              values={form.technologies}
              placeholder="e.g. Next.js, PostgreSQL"
              onChange={(next) => setForm({ ...form, technologies: next })}
              disabled={busy}
            />

            <div className="bb-field">
              <label htmlFor="exp-url" className="bb-label">
                Portfolio URL
              </label>
              <input
                id="exp-url"
                type="url"
                className="bb-input"
                placeholder="https://portfolio.example.com/project"
                value={form.portfolioUrl}
                disabled={busy}
                onChange={(e) => setForm({ ...form, portfolioUrl: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <label htmlFor="exp-doc" className="bb-label">
                Supporting document
              </label>
              <select
                id="exp-doc"
                className="bb-input"
                value={form.supportingDocumentId}
                disabled={busy}
                onChange={(e) => setForm({ ...form, supportingDocumentId: e.target.value })}
              >
                <option value="">None attached</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title} ({formatDocCategory(doc.docType, doc.customCategory)})
                  </option>
                ))}
              </select>
            </div>

            <div className="bb-field bb-form-span-2">
              <label className="bb-checkbox-row">
                <input
                  type="checkbox"
                  checked={form.referenceAvailable}
                  disabled={busy}
                  onChange={(e) => setForm({ ...form, referenceAvailable: e.target.checked })}
                />
                <span>Client reference available for procurement verification</span>
              </label>
            </div>

            {form.referenceAvailable && (
              <>
                <div className="bb-field">
                  <label htmlFor="exp-ref-name" className="bb-label">
                    Reference contact name
                  </label>
                  <input
                    id="exp-ref-name"
                    type="text"
                    className="bb-input"
                    value={form.referenceContactName}
                    disabled={busy}
                    onChange={(e) =>
                      setForm({ ...form, referenceContactName: e.target.value })
                    }
                  />
                </div>
                <div className="bb-field">
                  <label htmlFor="exp-ref-email" className="bb-label">
                    Reference contact email
                  </label>
                  <input
                    id="exp-ref-email"
                    type="email"
                    className="bb-input"
                    value={form.referenceContactEmail}
                    disabled={busy}
                    onChange={(e) =>
                      setForm({ ...form, referenceContactEmail: e.target.value })
                    }
                  />
                </div>
              </>
            )}
          </div>

          <div className="bb-form-actions" style={{ marginTop: "1rem" }}>
            <button type="submit" className="bb-btn bb-btn-dark" disabled={busy}>
              {busy ? "Saving…" : editingId ? "Save project changes" : "Save project"}
            </button>
          </div>
        </form>
      )}

      {experience.length > 0 && (
        <ul className="bb-list-plain">
          {experience.map((item) => (
            <li key={item.id} className="bb-item-box">
              <div className="bb-item-box-head">
                <div>
                  <div className="bb-item-title">{item.projectTitle}</div>
                  <div className="bb-hint">
                    {item.clientName || "Client undisclosed"}
                    {item.industry ? ` · ${item.industry}` : ""}
                    {item.location ? ` · ${item.location}` : ""}
                    {item.completionDate
                      ? ` · Completed ${item.completionDate}`
                      : item.deliveryYear
                        ? ` · ${item.deliveryYear}`
                        : ""}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                  {item.valueConfidential ? (
                    <span className="bb-pill bb-pill-demo">Value confidential</span>
                  ) : item.contractValue !== null ? (
                    <span className="bb-pill bb-pill-demo">
                      {item.contractCurrency} {item.contractValue.toLocaleString()}
                    </span>
                  ) : null}
                  {item.referenceAvailable && (
                    <span className="bb-pill bb-pill-bid">Reference ready</span>
                  )}
                  <button
                    type="button"
                    className="bb-icon-btn"
                    onClick={() => startEdit(item)}
                    aria-label={`Edit ${item.projectTitle}`}
                  >
                    <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="bb-icon-btn"
                    onClick={() => handleDelete(item.id)}
                    aria-label={`Delete ${item.projectTitle}`}
                  >
                    <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {item.summary && (
                <p style={{ margin: "0.4rem 0 0", fontSize: "0.85rem", color: "var(--bb-ink-secondary)" }}>
                  {item.summary}
                </p>
              )}

              {(item.servicesDelivered.length > 0 || item.technologies.length > 0) && (
                <div className="bb-chip-row" style={{ marginTop: "0.5rem" }}>
                  {item.servicesDelivered.map((s) => (
                    <span key={`svc-${s}`} className="bb-chip">
                      {s}
                    </span>
                  ))}
                  {item.technologies.map((t) => (
                    <span key={`tech-${t}`} className="bb-chip">
                      {t}
                    </span>
                  ))}
                </div>
              )}

              {item.portfolioUrl && (
                <div style={{ marginTop: "0.45rem", fontSize: "0.8rem" }}>
                  <a
                    href={item.portfolioUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "var(--bb-blue)" }}
                  >
                    Portfolio link <ExternalLink size={12} strokeWidth={1.75} />
                  </a>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ==========================================================================
   4. Documents Manager (Step 4 & Tab 4)
   ========================================================================== */

export function DocumentsManager({
  documents,
  canEdit,
  storageConfigured,
  onBundleUpdate,
}: {
  documents: CompanyDocumentItem[];
  canEdit: boolean;
  storageConfigured: boolean;
  onBundleUpdate: (bundle: CompanyWorkspaceBundle) => void;
}) {
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState<CompanyDocumentCategory>("company_registration");
  const [customCategory, setCustomCategory] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Document title is required.");
      return;
    }
    if (!file) {
      setError("Select a file to upload.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const fd = new FormData();
      fd.append("title", title.trim());
      fd.append("docType", docType);
      if (docType === "custom" && customCategory.trim()) {
        fd.append("customCategory", customCategory.trim());
      }
      if (issueDate) fd.append("issueDate", issueDate);
      if (expirationDate) fd.append("expirationDate", expirationDate);
      if (notes.trim()) fd.append("notes", notes.trim());
      fd.append("file", file);

      const res = await fetch("/api/company/documents", { method: "POST", body: fd });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;

      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? `Document upload failed (HTTP ${res.status}).`);
        return;
      }

      onBundleUpdate(data.bundle);
      setTitle("");
      setCustomCategory("");
      setIssueDate("");
      setExpirationDate("");
      setNotes("");
      setFile(null);
      setNotice("Document uploaded privately. Verification status remains Unverified.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReplaceFile(doc: CompanyDocumentItem, newFile: File) {
    setReplacingId(doc.id);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append("title", doc.title);
      fd.append("docType", doc.docType);
      if (doc.customCategory) fd.append("customCategory", doc.customCategory);
      if (doc.issueDate) fd.append("issueDate", doc.issueDate);
      if (doc.expirationDate) fd.append("expirationDate", doc.expirationDate);
      if (doc.notes) fd.append("notes", doc.notes);
      fd.append("file", newFile);

      const res = await fetch(`/api/company/documents/${encodeURIComponent(doc.id)}`, {
        method: "PUT",
        body: fd,
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;
      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? "Failed to replace document file.");
        return;
      }
      onBundleUpdate(data.bundle);
      setNotice(`Replaced file for "${doc.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to replace document.");
    } finally {
      setReplacingId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/company/documents/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;
      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? "Failed to delete document.");
        return;
      }
      onBundleUpdate(data.bundle);
      setNotice("Document removed from Neon and private storage.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!canEdit) {
    return (
      <div className="bb-alert-info">
        Complete and save Step 1 (Company basics) before uploading private company documents.
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div className="bs-cloud-callout">
        <div>
          <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "var(--bs-ink)" }}>
            Private company vault ({documents.length} file{documents.length === 1 ? "" : "s"})
          </div>
          <div className="bb-hint" style={{ marginTop: "0.15rem" }}>
            Files are uploaded strictly to private object storage (max 10 MB; PDF, DOC, DOCX, TXT, PNG, JPEG, WebP). Uploaded documents are labeled Unverified unless audited through an external verification process.
          </div>
        </div>
        <span className={storageConfigured ? "bb-pill bb-pill-verified" : "bb-pill bb-pill-warn"}>
          {storageConfigured ? "Private storage active" : "Private storage not configured"}
        </span>
      </div>

      {notice && <div className="bb-alert-info">{notice}</div>}
      {error && (
        <div className="bb-alert" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleUpload} className="bb-panel" style={{ padding: "1.1rem" }}>
        <div className="bb-form-grid-2">
          <div className="bb-field">
            <label htmlFor="doc-title" className="bb-label">
              Document title *
            </label>
            <input
              id="doc-title"
              type="text"
              className="bb-input"
              placeholder="e.g. Certificate of Incorporation"
              value={title}
              disabled={busy}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="bb-field">
            <label htmlFor="doc-cat" className="bb-label">
              Category
            </label>
            <select
              id="doc-cat"
              className="bb-input"
              value={docType}
              disabled={busy}
              onChange={(e) => setDocType(e.target.value as CompanyDocumentCategory)}
            >
              {COMPANY_DOCUMENT_CATEGORIES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {docType === "custom" && (
            <div className="bb-field bb-form-span-2">
              <label htmlFor="doc-custom-cat" className="bb-label">
                Custom category name
              </label>
              <input
                id="doc-custom-cat"
                type="text"
                className="bb-input"
                placeholder="e.g. Security Attestation"
                value={customCategory}
                disabled={busy}
                onChange={(e) => setCustomCategory(e.target.value)}
              />
            </div>
          )}

          <div className="bb-field">
            <label htmlFor="doc-issue" className="bb-label">
              Issue date
            </label>
            <input
              id="doc-issue"
              type="date"
              className="bb-input"
              value={issueDate}
              disabled={busy}
              onChange={(e) => setIssueDate(e.target.value)}
            />
          </div>

          <div className="bb-field">
            <label htmlFor="doc-exp" className="bb-label">
              Expiration date
            </label>
            <input
              id="doc-exp"
              type="date"
              className="bb-input"
              value={expirationDate}
              disabled={busy}
              onChange={(e) => setExpirationDate(e.target.value)}
            />
          </div>

          <div className="bb-field bb-form-span-2">
            <label htmlFor="doc-file" className="bb-label">
              File *
            </label>
            <div className="bb-file-box">
              <input
                id="doc-file"
                type="file"
                accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.webp"
                className="bb-file-input"
                disabled={busy}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              {file && (
                <div className="bb-file-meta">
                  Selected: {file.name} ({formatBytes(file.size)})
                </div>
              )}
            </div>
          </div>

          <div className="bb-field bb-form-span-2">
            <label htmlFor="doc-notes" className="bb-label">
              Notes
            </label>
            <input
              id="doc-notes"
              type="text"
              className="bb-input"
              placeholder="Optional issuing jurisdiction or scope note"
              value={notes}
              disabled={busy}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="bb-form-actions" style={{ marginTop: "1rem" }}>
          <button type="submit" className="bb-btn bb-btn-dark" disabled={busy}>
            <Upload size={14} strokeWidth={2} aria-hidden="true" />
            {busy ? "Uploading securely…" : "Upload document"}
          </button>
        </div>
      </form>

      {documents.length > 0 && (
        <ul className="bb-list-plain">
          {documents.map((doc) => (
            <li key={doc.id} className="bb-item-box">
              <div className="bb-item-box-head">
                <div>
                  <div className="bb-item-title">
                    <FileCheck2
                      size={14}
                      strokeWidth={1.75}
                      style={{ marginRight: "0.35rem", verticalAlign: "-2px" }}
                      aria-hidden="true"
                    />
                    {doc.title}
                  </div>
                  <div className="bb-hint">
                    {formatDocCategory(doc.docType, doc.customCategory)}
                    {doc.fileName ? ` · ${doc.fileName}` : ""}
                    {doc.fileSizeBytes ? ` (${formatBytes(doc.fileSizeBytes)})` : ""}
                    {doc.issueDate ? ` · Issued ${doc.issueDate}` : ""}
                    {doc.expirationDate ? ` · Expires ${doc.expirationDate}` : ""}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                  <span className="bb-pill bb-pill-review">Unverified</span>

                  {doc.hasStoredFile && (
                    <a
                      href={`/api/company/documents/${encodeURIComponent(doc.id)}/download`}
                      className="bb-btn"
                      style={{ minHeight: "32px", padding: "0.25rem 0.65rem", fontSize: "0.78rem" }}
                    >
                      <Download size={13} strokeWidth={1.75} aria-hidden="true" />
                      Download
                    </a>
                  )}

                  <label
                    className="bb-btn"
                    style={{
                      minHeight: "32px",
                      padding: "0.25rem 0.65rem",
                      fontSize: "0.78rem",
                      cursor: replacingId === doc.id ? "not-allowed" : "pointer",
                    }}
                  >
                    <RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />
                    <span>{replacingId === doc.id ? "Replacing…" : "Replace"}</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.webp"
                      disabled={replacingId === doc.id}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleReplaceFile(doc, f);
                        e.target.value = "";
                      }}
                      style={{ display: "none" }}
                    />
                  </label>

                  <button
                    type="button"
                    className="bb-icon-btn"
                    aria-label={`Delete ${doc.title}`}
                    disabled={busy}
                    onClick={() => handleDelete(doc.id)}
                  >
                    <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {doc.notes && (
                <div style={{ marginTop: "0.35rem", fontSize: "0.82rem", color: "var(--bb-ink-secondary)" }}>
                  {doc.notes}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ==========================================================================
   5. Team / Personnel Manager (Step 5 & Tab 5)
   ========================================================================== */

interface TeamFormState {
  fullName: string;
  professionalRole: string;
  email: string;
  yearsExperience: string;
  expertise: string[];
  qualifications: string[];
  certifications: string[];
  languages: string[];
  bio: string;
  portfolioUrl: string;
  cvDocumentId: string;
}

const EMPTY_TEAM: TeamFormState = {
  fullName: "",
  professionalRole: "",
  email: "",
  yearsExperience: "",
  expertise: [],
  qualifications: [],
  certifications: [],
  languages: [],
  bio: "",
  portfolioUrl: "",
  cvDocumentId: "",
};

function teamToFormState(member: CompanyTeamMemberItem): TeamFormState {
  return {
    fullName: member.fullName,
    professionalRole: member.professionalRole,
    email: member.email ?? "",
    yearsExperience:
      member.yearsExperience !== null && member.yearsExperience !== undefined
        ? String(member.yearsExperience)
        : "",
    expertise: member.expertise,
    qualifications: member.qualifications,
    certifications: member.certifications,
    languages: member.languages,
    bio: member.bio ?? "",
    portfolioUrl: member.portfolioUrl ?? "",
    cvDocumentId: member.cvDocumentId ?? "",
  };
}

export function TeamManager({
  personnel,
  documents,
  canEdit,
  onBundleUpdate,
}: {
  personnel: CompanyTeamMemberItem[];
  documents: CompanyDocumentItem[];
  canEdit: boolean;
  onBundleUpdate: (bundle: CompanyWorkspaceBundle) => void;
}) {
  const [showForm, setShowForm] = useState(personnel.length === 0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TeamFormState>(EMPTY_TEAM);
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function startNew() {
    setEditingId(null);
    setForm(EMPTY_TEAM);
    setCvFile(null);
    setPhotoFile(null);
    setShowForm(true);
    setError(null);
    setNotice(null);
  }

  function startEdit(member: CompanyTeamMemberItem) {
    setEditingId(member.id);
    setForm(teamToFormState(member));
    setCvFile(null);
    setPhotoFile(null);
    setShowForm(true);
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.fullName.trim() || !form.professionalRole.trim()) {
      setError("Full name and professional role are required.");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const fd = new FormData();
      fd.append("fullName", form.fullName.trim());
      fd.append("professionalRole", form.professionalRole.trim());
      if (form.email.trim()) fd.append("email", form.email.trim());
      if (form.yearsExperience.trim()) {
        fd.append("yearsExperience", form.yearsExperience.trim());
      }
      fd.append("expertise", JSON.stringify(form.expertise));
      fd.append("qualifications", JSON.stringify(form.qualifications));
      fd.append("certifications", JSON.stringify(form.certifications));
      fd.append("languages", JSON.stringify(form.languages));
      if (form.bio.trim()) fd.append("bio", form.bio.trim());
      if (form.portfolioUrl.trim()) fd.append("portfolioUrl", form.portfolioUrl.trim());
      if (form.cvDocumentId) fd.append("cvDocumentId", form.cvDocumentId);
      if (cvFile) fd.append("cvFile", cvFile);
      if (photoFile) fd.append("photoFile", photoFile);

      const url = editingId
        ? `/api/company/team/${encodeURIComponent(editingId)}`
        : "/api/company/team";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        body: fd,
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;

      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? `Failed to save team member (HTTP ${res.status}).`);
        return;
      }

      onBundleUpdate(data.bundle);
      setNotice(
        editingId
          ? "Personnel profile updated."
          : "Personnel profile added (no workspace login access granted)."
      );
      setEditingId(null);
      setForm(EMPTY_TEAM);
      setCvFile(null);
      setPhotoFile(null);
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save team member.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/company/team/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as {
        bundle?: CompanyWorkspaceBundle;
        error?: string;
      } | null;
      if (!res.ok || !data?.bundle) {
        setError(data?.error ?? "Failed to remove team member.");
        return;
      }
      onBundleUpdate(data.bundle);
      setNotice("Personnel record removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!canEdit) {
    return (
      <div className="bb-alert-info">
        Complete and save Step 1 (Company basics) before adding key company personnel.
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div className="bs-cloud-callout">
        <div>
          <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "var(--bs-ink)" }}>
            Key bid personnel &amp; specialists ({personnel.length})
          </div>
          <div className="bb-hint" style={{ marginTop: "0.15rem" }}>
            Security boundary: adding personnel here builds capability evidence for RFP matching and does NOT grant authenticated Clerk workspace access.
          </div>
        </div>
        {!showForm && (
          <button type="button" className="bb-btn bb-btn-dark" onClick={startNew}>
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Add team member
          </button>
        )}
      </div>

      {notice && <div className="bb-alert-info">{notice}</div>}
      {error && (
        <div className="bb-alert" role="alert">
          {error}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="bb-panel" style={{ padding: "1.1rem" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "0.9rem",
            }}
          >
            <h3 className="bb-panel-title">
              {editingId ? "Edit team member" : "Add team member"}
            </h3>
            {personnel.length > 0 && (
              <button
                type="button"
                className="bb-btn"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                  setError(null);
                }}
              >
                Cancel
              </button>
            )}
          </div>

          <div className="bb-form-grid-2">
            <div className="bb-field">
              <label htmlFor="tm-name" className="bb-label">
                Full name *
              </label>
              <input
                id="tm-name"
                type="text"
                className="bb-input"
                placeholder="e.g. Nadia Rahman"
                value={form.fullName}
                disabled={busy}
                required
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <label htmlFor="tm-role" className="bb-label">
                Professional role *
              </label>
              <input
                id="tm-role"
                type="text"
                className="bb-input"
                placeholder="e.g. Lead Solutions Architect"
                value={form.professionalRole}
                disabled={busy}
                required
                onChange={(e) => setForm({ ...form, professionalRole: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <label htmlFor="tm-email" className="bb-label">
                Work email (optional)
              </label>
              <input
                id="tm-email"
                type="email"
                className="bb-input"
                placeholder="Does NOT grant login access"
                value={form.email}
                disabled={busy}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <label htmlFor="tm-years" className="bb-label">
                Years of experience
              </label>
              <input
                id="tm-years"
                type="number"
                min={0}
                max={80}
                className="bb-input"
                placeholder="9"
                value={form.yearsExperience}
                disabled={busy}
                onChange={(e) => setForm({ ...form, yearsExperience: e.target.value })}
              />
            </div>

            <TagListInput
              id="tm-expertise"
              label="Expertise"
              values={form.expertise}
              placeholder="e.g. WCAG 2.1, Headless CMS, Security Architecture"
              onChange={(next) => setForm({ ...form, expertise: next })}
              disabled={busy}
            />

            <TagListInput
              id="tm-langs"
              label="Languages"
              values={form.languages}
              placeholder="e.g. English, French"
              suggestions={["English", "French", "Spanish", "German"]}
              onChange={(next) => setForm({ ...form, languages: next })}
              disabled={busy}
            />

            <TagListInput
              id="tm-quals"
              label="Academic / professional qualifications"
              values={form.qualifications}
              placeholder="e.g. MSc Computer Science"
              onChange={(next) => setForm({ ...form, qualifications: next })}
              disabled={busy}
            />

            <TagListInput
              id="tm-certs"
              label="Individual certifications"
              values={form.certifications}
              placeholder="e.g. AWS Solutions Architect, PMP"
              onChange={(next) => setForm({ ...form, certifications: next })}
              disabled={busy}
            />

            <div className="bb-field">
              <label htmlFor="tm-portfolio" className="bb-label">
                Portfolio URL
              </label>
              <input
                id="tm-portfolio"
                type="url"
                className="bb-input"
                placeholder="https://example.com/cv-portfolio"
                value={form.portfolioUrl}
                disabled={busy}
                onChange={(e) => setForm({ ...form, portfolioUrl: e.target.value })}
              />
            </div>

            <div className="bb-field">
              <label htmlFor="tm-cv-doc" className="bb-label">
                Link existing vault document as CV (optional)
              </label>
              <select
                id="tm-cv-doc"
                className="bb-input"
                value={form.cvDocumentId}
                disabled={busy}
                onChange={(e) => setForm({ ...form, cvDocumentId: e.target.value })}
              >
                <option value="">None linked</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="bb-field">
              <label htmlFor="tm-cv-file" className="bb-label">
                Upload CV file (PDF/DOC/DOCX, max 10 MB)
              </label>
              <div className="bb-file-box">
                <input
                  id="tm-cv-file"
                  type="file"
                  accept=".pdf,.doc,.docx,.txt"
                  className="bb-file-input"
                  disabled={busy}
                  onChange={(e) => setCvFile(e.target.files?.[0] ?? null)}
                />
              </div>
            </div>

            <div className="bb-field">
              <label htmlFor="tm-photo-file" className="bb-label">
                Profile photo (optional PNG/JPG/WebP, max 2 MB)
              </label>
              <div className="bb-file-box">
                <input
                  id="tm-photo-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="bb-file-input"
                  disabled={busy}
                  onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                />
              </div>
            </div>

            <div className="bb-field bb-form-span-2">
              <label htmlFor="tm-bio" className="bb-label">
                Professional biography
              </label>
              <textarea
                id="tm-bio"
                className="bb-textarea"
                style={{ minHeight: "84px" }}
                placeholder="Relevant delivery history for bid evaluation."
                value={form.bio}
                disabled={busy}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
              />
            </div>
          </div>

          <div className="bb-form-actions" style={{ marginTop: "1rem" }}>
            <button type="submit" className="bb-btn bb-btn-dark" disabled={busy}>
              {busy ? "Saving…" : editingId ? "Save changes" : "Add personnel"}
            </button>
          </div>
        </form>
      )}

      {personnel.length > 0 && (
        <ul className="bb-list-plain">
          {personnel.map((member) => (
            <li key={member.id} className="bb-item-box">
              <div className="bb-item-box-head">
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  {member.hasPhotoFile ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/company/team/${encodeURIComponent(member.id)}/asset?kind=photo`}
                      alt={member.fullName}
                      style={{
                        width: "38px",
                        height: "38px",
                        borderRadius: "4px",
                        objectFit: "cover",
                        border: "1px solid var(--bb-border)",
                      }}
                    />
                  ) : (
                    <div className="bb-profile-avatar" style={{ width: "2.1rem", height: "2.1rem", fontSize: "0.76rem" }}>
                      {member.fullName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="bb-item-title">{member.fullName}</div>
                    <div className="bb-hint">
                      {member.professionalRole}
                      {member.yearsExperience !== null
                        ? ` · ${member.yearsExperience} yrs experience`
                        : ""}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                  <span className="bb-pill bb-pill-demo">No login access</span>
                  {member.hasCvFile && (
                    <a
                      href={`/api/company/team/${encodeURIComponent(member.id)}/asset?kind=cv`}
                      className="bb-btn"
                      style={{ minHeight: "32px", padding: "0.25rem 0.65rem", fontSize: "0.78rem" }}
                    >
                      <Download size={13} strokeWidth={1.75} aria-hidden="true" />
                      CV
                    </a>
                  )}
                  <button
                    type="button"
                    className="bb-icon-btn"
                    onClick={() => startEdit(member)}
                    aria-label={`Edit ${member.fullName}`}
                  >
                    <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="bb-icon-btn"
                    onClick={() => handleDelete(member.id)}
                    aria-label={`Remove ${member.fullName}`}
                  >
                    <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {member.bio && (
                <p style={{ margin: "0.45rem 0 0", fontSize: "0.85rem", color: "var(--bb-ink-secondary)" }}>
                  {member.bio}
                </p>
              )}

              {(member.expertise.length > 0 ||
                member.qualifications.length > 0 ||
                member.certifications.length > 0 ||
                member.languages.length > 0) && (
                <div className="bb-chip-row" style={{ marginTop: "0.5rem" }}>
                  {member.expertise.map((e) => (
                    <span key={`exp-${e}`} className="bb-chip">
                      {e}
                    </span>
                  ))}
                  {member.certifications.map((c) => (
                    <span key={`cert-${c}`} className="bb-chip">
                      Cert: {c}
                    </span>
                  ))}
                  {member.qualifications.map((q) => (
                    <span key={`qual-${q}`} className="bb-chip">
                      {q}
                    </span>
                  ))}
                  {member.languages.map((l) => (
                    <span key={`lang-${l}`} className="bb-chip">
                      {l}
                    </span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
