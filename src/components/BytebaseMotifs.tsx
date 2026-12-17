"use client";

import { motion } from "framer-motion";
import { Check, FileSearch, FileText, ShieldCheck, Sparkles, Upload } from "lucide-react";
import React from "react";

const EASE = [0.22, 1, 0.36, 1] as const;

export function GeoChevronBlue({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect width="24" height="24" fill="#EEF3FF" />
      <polygon points="12,3 21,11 3,11" fill="#2B66FF" />
      <polygon points="12,11 21,19 3,19" fill="#2B66FF" />
    </svg>
  );
}

export function GeoCheckGreen({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect width="24" height="24" fill="#B4F34D" />
      <polygon points="6,2 12,8 6,14 0,8" fill="#3B7F0D" />
      <polygon points="18,2 24,8 18,14 12,8" fill="#3B7F0D" />
      <polygon points="12,10 18,16 12,22 6,16" fill="#3B7F0D" />
    </svg>
  );
}

export function GeoArcViolet({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect width="24" height="24" fill="#C973FF" />
      <path d="M0 0 A12 12 0 0 1 12 12 A12 12 0 0 1 0 24 Z" fill="#AD2DF1" />
      <path d="M24 0 A12 12 0 0 0 12 12 A12 12 0 0 0 24 24 Z" fill="#AD2DF1" />
    </svg>
  );
}

export function GeoDiamondAmber({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect width="24" height="24" fill="#FF9F5B" />
      <polygon points="12,2 22,12 12,22 2,12" fill="#EA6B35" />
      <rect x="8.5" y="8.5" width="7" height="7" fill="#FF9F5B" />
    </svg>
  );
}

/**
 * Architectural Bauhaus 4-tile cluster directly inspired by Bytebase's signature hero corner geometry.
 */
export function BytebaseHeroGeometry() {
  return (
    <motion.div
      className="bb-geo-cluster"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.12, ease: EASE }}
      aria-hidden="true"
    >
      <div className="bb-geo-top">
        <motion.div
          whileHover={{ scale: 1.04 }}
          transition={{ duration: 0.2 }}
          className="bb-geo-cell"
        >
          <svg width="92" height="92" viewBox="0 0 72 72" fill="none">
            <rect width="72" height="72" fill="#FF9F5B" />
            <polygon points="36,4 68,36 36,68 4,36" fill="#EA6B35" />
            <rect x="24" y="24" width="24" height="24" fill="#FF9F5B" />
          </svg>
        </motion.div>
      </div>
      <div className="bb-geo-bottom">
        <motion.div
          whileHover={{ scale: 1.04 }}
          transition={{ duration: 0.2 }}
          className="bb-geo-cell"
        >
          <svg width="92" height="92" viewBox="0 0 72 72" fill="none">
            <rect width="72" height="72" fill="#FFFFFF" />
            <polygon points="36,0 0,36 36,72" fill="#2B66FF" />
            <polygon points="72,0 36,36 72,72" fill="#2B66FF" />
          </svg>
        </motion.div>
        <motion.div
          whileHover={{ scale: 1.04 }}
          transition={{ duration: 0.2 }}
          className="bb-geo-cell"
        >
          <svg width="92" height="92" viewBox="0 0 72 72" fill="none">
            <rect width="72" height="72" fill="#B4F34D" />
            <polygon points="18,0 36,18 18,36 0,18" fill="#3B7F0D" />
            <polygon points="54,0 72,18 54,36 36,18" fill="#3B7F0D" />
            <polygon points="18,36 36,54 18,72 0,54" fill="#3B7F0D" />
            <polygon points="54,36 72,54 54,72 36,54" fill="#3B7F0D" />
          </svg>
        </motion.div>
        <motion.div
          whileHover={{ scale: 1.04 }}
          transition={{ duration: 0.2 }}
          className="bb-geo-cell"
        >
          <svg width="92" height="92" viewBox="0 0 72 72" fill="none">
            <rect width="72" height="72" fill="#C973FF" />
            <path d="M0 0 A36 36 0 0 1 36 36 A36 36 0 0 1 0 72 Z" fill="#AD2DF1" />
            <path d="M72 0 A36 36 0 0 0 36 36 A36 36 0 0 0 72 72 Z" fill="#AD2DF1" />
          </svg>
        </motion.div>
      </div>
    </motion.div>
  );
}

/**
 * Animated Bytebase-style pipeline workflow preview card (`Schema Migration / Data Fix` -> `SQL LINT / AGENT REVIEW` -> `Review`).
 */
export function BytebaseWorkflowDiagram({
  latestTitle,
  latestBuyer,
  latestVerdict,
  latestDeadline,
}: {
  latestTitle: string;
  latestBuyer: string;
  latestVerdict: "Bid" | "Ask" | "Skip";
  latestDeadline: string;
}) {
  return (
    <div className="bb-diagram-canvas">
      <div className="bb-diagram-nodes">
        <motion.div
          className="bb-node-card"
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.35, delay: 0.05, ease: EASE }}
        >
          <span className="bb-node-icon bb-node-blue">
            <Upload size={13} strokeWidth={2} />
          </span>
          <span>PDF Ingestion</span>
        </motion.div>

        <motion.div
          className="bb-node-card"
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.35, delay: 0.14, ease: EASE }}
        >
          <span className="bb-node-icon bb-node-blue">
            <FileText size={13} strokeWidth={2} />
          </span>
          <span>Brief Extraction</span>
        </motion.div>

        <motion.div
          className="bb-node-card"
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.35, delay: 0.22, ease: EASE }}
        >
          <span className="bb-node-icon bb-node-blue">
            <FileSearch size={13} strokeWidth={2} />
          </span>
          <span>Deadline &amp; Eligibility</span>
        </motion.div>
      </div>

      <svg
        className="bb-diagram-wires"
        viewBox="0 0 80 180"
        fill="none"
        aria-hidden="true"
      >
        <path d="M0 30 H34 V90 H80" stroke="#CBD2E1" strokeWidth="1.25" />
        <path d="M0 90 H80" stroke="#CBD2E1" strokeWidth="1.25" />
        <path d="M0 150 H34 V90 H80" stroke="#CBD2E1" strokeWidth="1.25" />
        <motion.circle
          r="3"
          fill="#2B66FF"
          animate={{ cx: [0, 34, 34, 80], cy: [30, 30, 90, 90] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: "linear" }}
        />
        <motion.circle
          r="3"
          fill="#3B7F0D"
          animate={{ cx: [0, 80], cy: [90, 90] }}
          transition={{ duration: 2.1, repeat: Infinity, ease: "linear", delay: 0.6 }}
        />
      </svg>

      <div className="bb-diagram-right">
        <div className="bb-lint-stack">
          <motion.div
            className="bb-lint-pill bb-lint-green"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.2 }}
          >
            <span>→ EXCERPT CHECK</span>
            <Check size={12} strokeWidth={2.5} />
          </motion.div>
          <motion.div
            className="bb-lint-pill bb-lint-olive"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.3 }}
          >
            <span>→ RULE ENGINE</span>
            <Sparkles size={11} strokeWidth={2} />
          </motion.div>
        </div>

        <motion.div
          className="bb-review-card"
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.35, delay: 0.24, ease: EASE }}
        >
          <div className="bb-review-head">
            <span className="bb-review-badge-icon">
              <ShieldCheck size={14} strokeWidth={2} />
            </span>
            <span className="bb-review-title">Qualification Review</span>
            <span
              className={
                latestVerdict === "Bid"
                  ? "bb-verdict-chip bb-verdict-bid"
                  : latestVerdict === "Ask"
                    ? "bb-verdict-chip bb-verdict-ask"
                    : "bb-verdict-chip bb-verdict-skip"
              }
            >
              {latestVerdict}
            </span>
          </div>
          <div className="bb-review-kicker">VERIFIED BRIEF SNAPSHOT</div>
          <div className="bb-review-row">{latestTitle}</div>
          <div className="bb-review-row bb-review-muted">Buyer: {latestBuyer}</div>
          <div className="bb-review-foot">
            <span>deadline</span>
            <span>{latestDeadline}</span>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
