"use client";

import { ErrorState } from "../../components/StateViews";

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="bb-section-pad">
      <ErrorState
        title="Unable to load view"
        message={error.message || "An unexpected error occurred."}
        onRetry={reset}
      />
    </div>
  );
}
