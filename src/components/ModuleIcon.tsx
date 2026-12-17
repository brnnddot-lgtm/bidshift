import {
  Bell,
  BriefcaseBusiness,
  Building2,
  Compass,
  CreditCard,
  FileSearch,
  LayoutGrid,
  Settings,
  ShieldAlert,
} from "lucide-react";
import type { NavIconKey } from "../lib/navigation";

export function ModuleIcon({
  icon,
  size = 16,
  className,
}: {
  icon: NavIconKey;
  size?: number;
  className?: string;
}) {
  const props = {
    size,
    strokeWidth: 1.75,
    className,
    "aria-hidden": true as const,
  };

  switch (icon) {
    case "overview":
      return <LayoutGrid {...props} />;
    case "opportunities":
      return <Compass {...props} />;
    case "analyzer":
      return <FileSearch {...props} />;
    case "bid-workspace":
      return <BriefcaseBusiness {...props} />;
    case "company-profile":
      return <Building2 {...props} />;
    case "gap-intelligence":
      return <ShieldAlert {...props} />;
    case "notifications":
      return <Bell {...props} />;
    case "settings":
      return <Settings {...props} />;
    case "billing":
      return <CreditCard {...props} />;
  }
}
