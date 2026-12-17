"use client";

import { UserButton } from "@clerk/nextjs";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, Plus, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useEffect, useState } from "react";
import {
  WORKSPACE_MODULES,
  isModulePathActive,
} from "../lib/navigation";
import { BidSiftLogo } from "./BidSiftLogo";
import { ModuleIcon } from "./ModuleIcon";
import { CommandPalette, MotionRoot } from "./MotionPrimitives";

export interface AppShellProps {
  userLabel: string;
  userEmail: string | null;
  children: React.ReactNode;
}

export function AppShell({ userLabel, userEmail, children }: AppShellProps) {
  const pathname = usePathname() || "/overview";
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const primaryItems = WORKSPACE_MODULES.filter((m) => m.group !== "Workspace");
  const workspaceItems = WORKSPACE_MODULES.filter((m) => m.group === "Workspace");

  const renderNavLink = (
    item: (typeof WORKSPACE_MODULES)[number],
    variant: "desktop" | "mobile",
    onNavigate?: () => void
  ) => {
    const active = isModulePathActive(item, pathname);
    return (
      <li key={item.id}>
        <Link
          href={item.href}
          className="bb-sidebar-link"
          data-active={active}
          aria-current={active ? "page" : undefined}
          onClick={onNavigate}
        >
          {active && (
            <motion.span
              layoutId={`bb-sidebar-active-${variant}`}
              className="bb-sidebar-active-bar"
              transition={{ type: "spring", stiffness: 520, damping: 38 }}
            />
          )}
          <ModuleIcon icon={item.id} size={16} />
          <span style={{ flex: 1 }}>{item.label}</span>
          {item.id === "notifications" && (
            <span className="bb-sidebar-dot" aria-hidden="true" />
          )}
        </Link>
      </li>
    );
  };

  const renderSidebarContent = (
    variant: "desktop" | "mobile",
    onNavigate?: () => void
  ) => (
    <>
      <div className="bb-sidebar-upper">
        <div className="bb-sidebar-top">
          <div className="bb-sidebar-brand">
            <Link href="/" className="bb-logo-link" onClick={onNavigate}>
              <BidSiftLogo compact />
            </Link>
          </div>
        </div>

        <nav className="bb-sidebar-nav" aria-label="Workspace navigation">
          <ul className="bb-sidebar-list">
            {primaryItems.map((item) => renderNavLink(item, variant, onNavigate))}
          </ul>

          <div className="bb-sidebar-bottom-group">
            <div className="bb-sidebar-group-title">Workspace</div>
            <ul className="bb-sidebar-list">
              {workspaceItems.map((item) => renderNavLink(item, variant, onNavigate))}
            </ul>
          </div>
        </nav>
      </div>

      <div className="bb-sidebar-footer">
        <UserButton />
        <div className="bb-sidebar-user-meta">
          <div className="bb-sidebar-user-name">{userLabel}</div>
          <div className="bb-sidebar-user-email">
            {userEmail ? "My workspace" : "Personal workspace"}
          </div>
        </div>
      </div>
    </>
  );

  return (
    <MotionRoot>
      <div className="bb-app-shell">
        {/* Mobile top bar */}
        <header className="bb-mobile-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <button
              type="button"
              className="bb-icon-btn"
              aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? (
                <X size={17} strokeWidth={1.75} />
              ) : (
                <Menu size={17} strokeWidth={1.75} />
              )}
            </button>
            <Link href="/" className="bb-logo-link">
              <BidSiftLogo compact />
            </Link>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Link href="/analyzer?add=1" className="bb-btn bb-btn-dark">
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              Analyze
            </Link>
            <UserButton />
          </div>
        </header>

        {/* Desktop Sidebar */}
        <aside className="bb-sidebar" aria-label="Workspace sidebar">
          {renderSidebarContent("desktop")}
        </aside>

        {/* Mobile Slide-Over Sidebar */}
        <AnimatePresence>
          {mobileNavOpen && (
            <motion.div
              className="bb-sidebar-mobile-drawer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={() => setMobileNavOpen(false)}
            >
              <motion.aside
                className="bb-sidebar-drawer-panel"
                initial={{ x: -260 }}
                animate={{ x: 0 }}
                exit={{ x: -260 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
              >
                {renderSidebarContent("mobile", () => setMobileNavOpen(false))}
              </motion.aside>
            </motion.div>
          )}
        </AnimatePresence>

        <main className="bb-app-main">{children}</main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </MotionRoot>
  );
}
