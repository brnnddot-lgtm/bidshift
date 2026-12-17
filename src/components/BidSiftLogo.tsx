import React from "react";

interface BidSiftLogoProps {
  showTagline?: boolean;
  compact?: boolean;
}

export function BidSiftLogo({
  showTagline = false,
  compact = false,
}: BidSiftLogoProps) {
  return (
    <div className="bb-logo-wrap">
      <svg
        width={compact ? 24 : 28}
        height={compact ? 24 : 28}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="bb-logo-mark"
      >
        <rect x="0" y="0" width="24" height="24" rx="4" fill="#111819" />
        <rect x="4" y="4" width="7" height="16" fill="#FFFFFF" />
        <polygon points="13,4 20,4 13,12" fill="#2B66FF" />
        <circle cx="16.5" cy="16.5" r="3.5" fill="#B4F34D" />
      </svg>
      <div className="bb-logo-text-group">
        <span className="bb-logo-wordmark">BidSift</span>
        {showTagline && (
          <span className="bb-logo-tagline">
            Find what you&apos;re built to win.
          </span>
        )}
      </div>
    </div>
  );
}
