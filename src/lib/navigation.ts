export type NavIconKey =
  | "overview"
  | "opportunities"
  | "analyzer"
  | "bid-workspace"
  | "company-profile"
  | "gap-intelligence"
  | "notifications"
  | "settings"
  | "billing";

export interface NavModuleItem {
  id: NavIconKey;
  label: string;
  href: string;
  matchPaths?: readonly string[];
  group: "Core" | "Intelligence" | "Workspace";
  phase1Status: "Active" | "Foundation";
  description: string;
}

export const WORKSPACE_MODULES: readonly NavModuleItem[] = [
  {
    id: "overview",
    label: "Overview",
    href: "/overview",
    matchPaths: ["/", "/overview"],
    group: "Core",
    phase1Status: "Active",
    description: "Workspace summary, qualification counts, and recent analyzed briefs.",
  },
  {
    id: "opportunities",
    label: "Opportunities",
    href: "/opportunities",
    group: "Core",
    phase1Status: "Foundation",
    description: "Structured opportunity register linked to saved analyses.",
  },
  {
    id: "analyzer",
    label: "Analyzer",
    href: "/analyzer",
    group: "Core",
    phase1Status: "Active",
    description: "PDF extraction and pasted RFP Bid / Ask / Skip qualification.",
  },
  {
    id: "bid-workspace",
    label: "Bid Workspace",
    href: "/bid-workspace",
    group: "Core",
    phase1Status: "Foundation",
    description: "Execution hub for qualified bids and submission readiness.",
  },
  {
    id: "company-profile",
    label: "Company Profile",
    href: "/company-profile",
    group: "Intelligence",
    phase1Status: "Foundation",
    description: "Verified capabilities, past experience, documents, and team.",
  },
  {
    id: "gap-intelligence",
    label: "Gap Intelligence",
    href: "/gap-intelligence",
    group: "Intelligence",
    phase1Status: "Foundation",
    description: "Unverified or blocking requirements surfaced from analyzed briefs.",
  },
  {
    id: "notifications",
    label: "Notifications",
    href: "/notifications",
    group: "Workspace",
    phase1Status: "Foundation",
    description: "Deadline reminders and qualification review alerts.",
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    group: "Workspace",
    phase1Status: "Foundation",
    description: "Workspace authentication, data isolation, and member controls.",
  },
  {
    id: "billing",
    label: "Billing",
    href: "/billing",
    group: "Workspace",
    phase1Status: "Foundation",
    description: "Private beta status and future plan management.",
  },
] as const;

export const NAV_GROUPS: readonly NavModuleItem["group"][] = [
  "Core",
  "Intelligence",
  "Workspace",
];

export function isModulePathActive(
  item: NavModuleItem,
  pathname: string
): boolean {
  if (item.matchPaths) {
    return item.matchPaths.includes(pathname);
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
