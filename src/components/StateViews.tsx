import { AlertTriangle, Loader2 } from "lucide-react";
import Link from "next/link";
import React from "react";

export function PageHeader({
  kicker,
  title,
  subtitle,
  actions,
}: {
  kicker?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  const cleanBreadcrumb = kicker?.startsWith("<")
    ? `Workspace  ›  ${title}`
    : kicker;
  return (
    <header className="bb-page-toolbar">
      <div>
        {cleanBreadcrumb && <div className="bs-breadcrumb">{cleanBreadcrumb}</div>}
        <h1 className="bb-page-title">{title}</h1>
        {subtitle && <p className="bb-page-desc">{subtitle}</p>}
      </div>
      {actions && <div className="bb-form-actions">{actions}</div>}
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  actionHref,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
}) {
  return (
    <div className="bb-empty-inline">
      <div className="bb-empty-inline-row">
        <span className="bb-empty-inline-icon">{icon}</span>
        <div>
          <h2 className="bb-empty-inline-title">{title}</h2>
          <p className="bb-empty-inline-desc">{description}</p>
        </div>
      </div>
      {actionLabel && actionHref && (
        <Link href={actionHref} className="bb-btn bb-btn-dark">
          {actionLabel}
        </Link>
      )}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load view",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="bb-empty-inline bb-empty-inline-error" role="alert">
      <div className="bb-empty-inline-row">
        <span className="bb-empty-inline-icon bb-empty-inline-icon-error">
          <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div>
          <h2 className="bb-empty-inline-title">{title}</h2>
          <p className="bb-empty-inline-desc">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button type="button" className="bb-btn" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function LoadingState({
  label = "Loading...",
}: {
  label?: string;
}) {
  return (
    <div className="bb-loading-inline" role="status" aria-live="polite">
      <Loader2 size={16} strokeWidth={1.75} className="bb-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
