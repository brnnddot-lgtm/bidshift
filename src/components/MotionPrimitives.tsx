"use client";

import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { ArrowRight, Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { WORKSPACE_MODULES } from "../lib/navigation";
import { ModuleIcon } from "./ModuleIcon";

const STUDIO_EASE = [0.22, 1, 0.36, 1] as const;

export function MotionRoot({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

export function MotionPanel({
  motionKey,
  children,
  className,
}: {
  motionKey: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={motionKey}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -3 }}
        transition={{ duration: 0.16, ease: STUDIO_EASE }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

export function MotionFade({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay, ease: STUDIO_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <AnimatePresence>
      {open && <CommandPaletteDialog onClose={onClose} />}
    </AnimatePresence>
  );
}

function CommandPaletteDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const filteredModules = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return WORKSPACE_MODULES;
    return WORKSPACE_MODULES.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
    );
  }, [query]);

  function navigateTo(href: string) {
    onClose();
    router.push(href);
  }

  return (
    <motion.div
      className="bs-cmd-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      onClick={onClose}
    >
      <motion.div
        className="bs-cmd-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Quick actions"
        initial={{ opacity: 0, scale: 0.98, y: -6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: -4 }}
        transition={{ duration: 0.16, ease: STUDIO_EASE }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bs-cmd-input-wrap">
          <Search
            size={15}
            strokeWidth={1.75}
            className="bs-cmd-search-icon"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            className="bs-cmd-input"
            placeholder="Jump to workspace view or action..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd className="bs-kbd">Esc</kbd>
        </div>

        <div className="bs-cmd-results">
          <button
            type="button"
            className="bs-cmd-item bs-cmd-item-accent"
            onClick={() => navigateTo("/analyzer?add=1")}
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            <span className="bs-cmd-item-label">Analyze new brief or PDF</span>
            <ArrowRight
              size={13}
              strokeWidth={1.75}
              className="bs-cmd-arrow"
              aria-hidden="true"
            />
          </button>

          {filteredModules.map((item) => (
            <button
              key={item.id}
              type="button"
              className="bs-cmd-item"
              onClick={() => navigateTo(item.href)}
            >
              <ModuleIcon icon={item.id} size={14} />
              <span className="bs-cmd-item-label">{item.label}</span>
              <span className="bs-cmd-item-group">{item.group}</span>
            </button>
          ))}

          {filteredModules.length === 0 && (
            <div className="bs-cmd-empty">No matching views</div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
