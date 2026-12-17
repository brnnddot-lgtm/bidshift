"use client";

import { UserButton } from "@clerk/nextjs";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Compass,
  FileSearch,
  FileText,
  Globe,
  MailCheck,
  Minus,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserCheck,
} from "lucide-react";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { BidSiftLogo } from "./BidSiftLogo";
import {
  BytebaseHeroGeometry,
  BytebaseWorkflowDiagram,
  GeoArcViolet,
  GeoCheckGreen,
  GeoChevronBlue,
  GeoDiamondAmber,
} from "./BytebaseMotifs";
import { MotionRoot } from "./MotionPrimitives";

const EASE = [0.22, 1, 0.36, 1] as const;

type PillarId = "pipeline" | "compliance" | "governance";
type ActorMode = "human" | "engine";
type VerifyMode = "dehyphenation" | "deadlines" | "routing";

const PILLARS: Array<{
  id: PillarId;
  label: string;
  kicker: string;
  title: string;
  description: string;
  href: string;
  ctaLabel: string;
  stageBgClass: string;
  steps: Array<{ title: string; detail: string; statusBadge: string }>;
}> = [
  {
    id: "pipeline",
    label: "Bid Qualification Pipeline",
    kicker: "< BID QUALIFICATION >",
    title: "One workflow. Every tender.",
    description:
      "Ingest multi-page RFP PDFs, preserve page numbers, separate mandatory rules from waivers, and surface Bid, Ask, or Skip without guessing.",
    href: "/analyzer",
    ctaLabel: "Open Analyzer",
    stageBgClass: "bb-visual-blue",
    steps: [
      {
        title: "Ingest",
        detail: "Extract page-numbered PDF text on the server with corruption and size checks.",
        statusBadge: "PDF p.1–18 extracted",
      },
      {
        title: "Verify",
        detail: "Cross-check mandatory capabilities and verify supporting quotes verbatim.",
        statusBadge: "Excerpt check passed",
      },
      {
        title: "Decide",
        detail: "Assign Bid, Ask, or Skip using strict rule gates — never fabricate credentials.",
        statusBadge: "Ask · 1 item to verify",
      },
    ],
  },
  {
    id: "compliance",
    label: "Gap & Compliance Guardrails",
    kicker: "< CREDENTIAL GUARDRAILS >",
    title: "Surface blockers before writing.",
    description:
      "Never assume ISO certifications, domestic entity registrations, or client references. Inspect eligibility blockers early across every brief.",
    href: "/gap-intelligence",
    ctaLabel: "Inspect Gaps",
    stageBgClass: "bb-visual-green",
    steps: [
      {
        title: "Audit Rules",
        detail: "Distinguish explicit buyer waivers from binding mandatory qualifications.",
        statusBadge: "Waiver detected",
      },
      {
        title: "Flag Unverified",
        detail: "Mark missing certifications or references clearly as Needs review.",
        statusBadge: "2 gaps surfaced",
      },
      {
        title: "Protect Scope",
        detail: "Only pass requirements matched directly against your verified company profile.",
        statusBadge: "Zero false Bids",
      },
    ],
  },
  {
    id: "governance",
    label: "Submission Route Control",
    kicker: "< DEADLINE & ROUTE CONTROL >",
    title: "Zero missed cutoffs or misrouted bids.",
    description:
      "Separate Q&A dates from submission deadlines, detect official addendum extensions, and keep inquiry-only emails out of proposal recipient lists.",
    href: "/opportunities",
    ctaLabel: "View Opportunities",
    stageBgClass: "bb-visual-violet",
    steps: [
      {
        title: "Track Cutoffs",
        detail: "Keep candidate dates with page citations and preserve exact timezones.",
        statusBadge: "Feb 2, 2027 · 18:00 CET",
      },
      {
        title: "Route Files",
        detail: "Split technical, financial, and portal submission instructions cleanly.",
        statusBadge: "Portal + Email split",
      },
      {
        title: "Audit Quotes",
        detail: "Dehyphenate wrapped PDF lines strictly and flag ambiguous table layouts.",
        statusBadge: "Source-verified quote",
      },
    ],
  },
];

const VERIFY_EXAMPLES: Record<
  VerifyMode,
  {
    title: string;
    subtitle: string;
    kicker: string;
    badge: string;
    badgeClass: string;
    sourceQuote: string;
    rules: string[];
  }
> = {
  dehyphenation: {
    title: "PDF line-wrap dehyphenation",
    subtitle: "Rejoins split line-wrap words verbatim while flagging paraphrased or stitched quotes.",
    kicker: "< PAGE 6 · PDF EXTRACT >",
    badge: "Verified",
    badgeClass: "bb-pill bb-pill-verified",
    sourceQuote:
      "p.6 — \"Inter-national web development firms may submit technical and financial proposals electronically.\"",
    rules: [
      "overseasEligibility: allowed (explicit foreign participation clause)",
      "supportingText check: exact match after verified line-wrap normalize",
      "unsupportedFields: [] (no paraphrased claims permitted)",
    ],
  },
  deadlines: {
    title: "Q&A vs. addendum cutoff isolation",
    subtitle: "Separates clarification dates from final submission cutoffs and preserves missing timezone flags.",
    kicker: "< PAGE 4 & ADDENDUM #1 >",
    badge: "Ask · Timezone audit",
    badgeClass: "bb-pill bb-pill-ask",
    sourceQuote:
      "p.4 — \"Clarification questions due Jan 12, 2027. Final proposals due Feb 2, 2027 at 18:00 CET.\"",
    rules: [
      "questionDeadlines: [\"January 12, 2027\"] (isolated from closing date)",
      "deadlineCandidates: [\"February 2, 2027, 18:00 CET\"] · open",
      "Past verified deadlines automatically trigger Skip",
    ],
  },
  routing: {
    title: "Proposal recipients vs. inquiry contacts",
    subtitle: "Keeps procurement Q&A addresses out of proposal submission targets and splits multi-recipient instructions.",
    kicker: "< SUBMISSION SECTION >",
    badge: "Verified route",
    badgeClass: "bb-pill bb-pill-verified",
    sourceQuote:
      "p.9 — \"Direct technical questions to info@buyer.org. Submit technical and financial files to rfp@buyer.org.\"",
    rules: [
      "submissionMethod: \"email\" -> rfp@buyer.org (All proposals)",
      "inquiriesEmails: [\"info@buyer.org\"] (excluded from recipients)",
      "Ambiguous or missing email destinations surface as Needs review",
    ],
  },
};

const SPEC_RULES = [
  {
    num: "01 / VERDICT GATE",
    title: "Strict Bid / Ask / Skip rules",
    copy: "A brief is only marked Bid when overseas participation is permitted, a verified open deadline exists, and every mandatory requirement matches your verified company profile.",
    icon: "blue" as const,
  },
  {
    num: "02 / WAIVER AUDIT",
    title: "Explicit waivers, zero assumed proof",
    copy: "When a tender waives prior certifications or references, BidSift records it as a waiver. Unverified ISO standards, registrations, or client references never pass automatically.",
    icon: "green" as const,
  },
  {
    num: "03 / QUOTE GROUNDING",
    title: "Page-referenced supporting evidence",
    copy: "Every deadline candidate, eligibility clause, and submission instruction is checked against the server-extracted source text. Unsupported or stitched quotes are flagged.",
    icon: "violet" as const,
  },
  {
    num: "04 / ACCOUNT ISOLATION",
    title: "Server-enforced workspace boundaries",
    copy: "Signed-in accounts access only briefs and organizational records tied to their verified Clerk user ID on the server. Signed-out requests never query saved data or call Gemini.",
    icon: "amber" as const,
  },
];

const FAQ_ITEMS = [
  {
    q: "Does BidSift store uploaded tender PDF files?",
    a: "No. PDF text is extracted on the server with explicit page numbers and validated for readability and size limits (max 10 MB). Only the extracted text and structured qualification JSON are stored in Postgres.",
  },
  {
    q: "What happens if a brief has conflicting deadlines or no timezone?",
    a: "BidSift retains all submission deadline candidates with their page references. If dates conflict without an official superseding addendum, or if a timezone cannot be verified from the source, BidSift preserves the ambiguity as Ask rather than guessing.",
  },
  {
    q: "How does BidSift prevent false Bid recommendations?",
    a: "Certifications, local registrations, and client references are never assumed. Unless the buyer explicitly waives a requirement or your verified company profile supports it, the requirement triggers Ask or Skip.",
  },
  {
    q: "Does opening saved briefs consume additional Gemini API credits?",
    a: "No. Once a tender analysis succeeds and is saved, loading the shortlist, detail view, opportunities register, or gap intelligence reads straight from Neon Postgres with zero extra model calls.",
  },
];

const CAPABILITY_STRIP = [
  { label: "RFP PDFs", icon: FileText },
  { label: "Addenda & Errata", icon: CalendarClock },
  { label: "Email vs. Portal", icon: MailCheck },
  { label: "Overseas Check", icon: Globe },
  { label: "Gap Guardrails", icon: ShieldAlert },
  { label: "Rule Audit", icon: CheckCircle2 },
] as const;

export function LandingPage({ isSignedIn }: { isSignedIn: boolean }) {
  const [productMenuOpen, setProductMenuOpen] = useState(false);
  const [activePillar, setActivePillar] = useState<PillarId>("pipeline");
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [activeVerify, setActiveVerify] = useState<VerifyMode>("dehyphenation");
  const [activeActor, setActiveActor] = useState<ActorMode>("human");
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    if (!productMenuOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setProductMenuOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [productMenuOpen]);

  const currentPillar = PILLARS.find((p) => p.id === activePillar) ?? PILLARS[0];
  const currentStep = currentPillar.steps[activeStepIndex] ?? currentPillar.steps[0];
  const currentVerify = VERIFY_EXAMPLES[activeVerify];

  const primaryHref = isSignedIn ? "/analyzer" : "/sign-up";
  const secondaryHref = isSignedIn ? "/overview" : "/sign-in";

  return (
    <MotionRoot>
      <div>
        <header className="bb-header">
          <div className="bb-header-inner">
            <div className="bb-header-left">
              <Link href="/" className="bb-logo-link">
                <BidSiftLogo />
              </Link>

              <nav className="bb-land-nav" aria-label="Landing navigation">
                <div className="bb-dropdown-wrap">
                  <button
                    type="button"
                    className="bb-dropdown-trigger"
                    aria-expanded={productMenuOpen}
                    onClick={() => setProductMenuOpen((prev) => !prev)}
                  >
                    <span>Product</span>
                    <ChevronDown
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      style={{
                        transform: productMenuOpen ? "rotate(180deg)" : "rotate(0deg)",
                        transition: "transform 160ms ease",
                      }}
                    />
                  </button>

                  <AnimatePresence>
                    {productMenuOpen && (
                      <>
                        <div
                          className="bb-dropdown-backdrop"
                          onClick={() => setProductMenuOpen(false)}
                        />
                        <motion.div
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 4 }}
                          transition={{ duration: 0.14, ease: EASE }}
                          className="bb-dropdown-menu"
                        >
                          <div className="bb-dropdown-label">PLATFORM MODULES</div>
                          <Link
                            href="/analyzer"
                            className="bb-dropdown-item"
                            onClick={() => setProductMenuOpen(false)}
                          >
                            <FileSearch size={16} strokeWidth={1.75} aria-hidden="true" />
                            <span>Bid Qualification Analyzer</span>
                          </Link>
                          <Link
                            href="/opportunities"
                            className="bb-dropdown-item"
                            onClick={() => setProductMenuOpen(false)}
                          >
                            <Compass size={16} strokeWidth={1.75} aria-hidden="true" />
                            <span>Opportunities Register</span>
                          </Link>
                          <Link
                            href="/gap-intelligence"
                            className="bb-dropdown-item"
                            onClick={() => setProductMenuOpen(false)}
                          >
                            <ShieldCheck size={16} strokeWidth={1.75} aria-hidden="true" />
                            <span>Gap Intelligence</span>
                          </Link>
                          <Link
                            href="/company-profile"
                            className="bb-dropdown-item"
                            onClick={() => setProductMenuOpen(false)}
                          >
                            <Building2 size={16} strokeWidth={1.75} aria-hidden="true" />
                            <span>Company Profile</span>
                          </Link>
                        </motion.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>

                <a href="#workflow" className="bb-topnav-link">
                  Workflow
                </a>
                <a href="#verification" className="bb-topnav-link">
                  Verification
                </a>
                <a href="#rules" className="bb-topnav-link">
                  Rules
                </a>
                <a href="#faq" className="bb-topnav-link">
                  FAQ
                </a>
              </nav>
            </div>

            <div className="bb-header-right">
              {isSignedIn ? (
                <>
                  <Link href="/overview" className="bb-btn">
                    Workspace
                  </Link>
                  <Link href="/analyzer" className="bb-btn bb-btn-dark">
                    Open Analyzer
                  </Link>
                  <UserButton />
                </>
              ) : (
                <>
                  <Link href="/sign-in" className="bb-btn">
                    Sign in
                  </Link>
                  <Link href="/sign-up" className="bb-btn bb-btn-dark">
                    Start Beta
                  </Link>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="bb-main">
          {/* 1. Hero Split */}
          <section className="bb-hero-split" aria-label="Hero">
            <div className="bb-hero-left">
              <div>
                <div className="bb-kicker-pill">
                  <span className="bb-kicker-badge">TENDER INTELLIGENCE</span>
                  <span>Evidence-backed Bid, Ask &amp; Skip</span>
                </div>

                <h1 className="bb-hero-title">
                  Find what you&apos;re built to win.
                </h1>

                <p className="bb-hero-subtitle">
                  BidSift is a qualification platform for turning complex RFP PDFs
                  and buyer briefs into verified Bid, Ask, or Skip decisions.
                </p>

                <div className="bb-hero-ctas">
                  <Link href={primaryHref} className="bb-btn bb-btn-dark bb-btn-lg">
                    {isSignedIn ? "Open Analyzer" : "Start Qualifying"}
                  </Link>
                  <Link href={secondaryHref} className="bb-btn bb-btn-lg">
                    {isSignedIn ? "Workspace Overview" : "Sign in"}
                  </Link>
                </div>
              </div>

              <BytebaseHeroGeometry />
            </div>

            <div className="bb-hero-right">
              <BytebaseWorkflowDiagram
                latestTitle="UPU Web CMS Redesign"
                latestBuyer="Universal Postal Union"
                latestVerdict="Ask"
                latestDeadline="Feb 2, 2027 · 18:00 CET"
              />
            </div>
          </section>

          {/* 2. Procurement Coverage Strip */}
          <section className="bb-trust-strip" aria-label="Supported tender workflows">
            {CAPABILITY_STRIP.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className="bb-trust-cell">
                  <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                  <span>{item.label}</span>
                </div>
              );
            })}
          </section>

          {/* 3. Editorial Lead + Interactive 3-Pillar Showcase */}
          <section id="workflow" className="bb-land-lead">
            <div className="bb-kicker-mono">&lt; QUALIFICATION PLATFORM &gt;</div>
            <h2 className="bb-land-h2">Qualification intelligence at scale.</h2>
            <p className="bb-land-sub">
              Safely extract, verify, and audit public tenders — across every
              multi-page PDF, buyer addendum, and submission portal.
            </p>
          </section>

          <section aria-label="Interactive qualification capabilities">
            <div className="bb-pillar-tabs" role="tablist">
              {PILLARS.map((pillar) => {
                const selected = pillar.id === activePillar;
                return (
                  <button
                    key={pillar.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className="bb-pillar-tab"
                    onClick={() => {
                      setActivePillar(pillar.id);
                      setActiveStepIndex(0);
                    }}
                  >
                    {pillar.id === "pipeline" && <GeoChevronBlue size={26} />}
                    {pillar.id === "compliance" && <GeoCheckGreen size={26} />}
                    {pillar.id === "governance" && <GeoArcViolet size={26} />}
                    <span>{pillar.label}</span>
                    {selected && <span className="bb-pillar-chevron">&raquo;</span>}
                  </button>
                );
              })}
            </div>

            <div className="bb-pillar-stage">
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentPillar.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: EASE }}
                  className="bb-pillar-info"
                >
                  <div>
                    <div className="bb-kicker-mono">{currentPillar.kicker}</div>
                    <h3 className="bb-stage-title">{currentPillar.title}</h3>
                    <p className="bb-stage-desc">{currentPillar.description}</p>
                    <Link href={currentPillar.href} className="bb-btn bb-btn-dark">
                      <span>{currentPillar.ctaLabel}</span>
                      <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                    </Link>
                  </div>

                  <ul className="bb-stepper-list">
                    {currentPillar.steps.map((step, idx) => {
                      const active = idx === activeStepIndex;
                      return (
                        <li key={step.title}>
                          <button
                            type="button"
                            className="bb-step-btn"
                            data-active={active}
                            onClick={() => setActiveStepIndex(idx)}
                          >
                            <span className="bb-step-icon">
                              {idx === 0 ? (
                                <Upload size={15} strokeWidth={1.75} aria-hidden="true" />
                              ) : idx === 1 ? (
                                <ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" />
                              ) : (
                                <FileText size={15} strokeWidth={1.75} aria-hidden="true" />
                              )}
                            </span>
                            <span>{step.title}</span>
                            {active && (
                              <span
                                className="bb-mono"
                                style={{ marginLeft: "auto", fontSize: "0.82rem", color: "var(--bb-blue)" }}
                              >
                                &raquo;
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </motion.div>
              </AnimatePresence>

              <div className={`bb-pillar-visual ${currentPillar.stageBgClass}`}>
                <svg
                  className="bb-stage-bg-svg"
                  viewBox="0 0 260 360"
                  fill="none"
                  aria-hidden="true"
                >
                  {currentPillar.id === "pipeline" ? (
                    <>
                      <polygon points="260,0 130,90 260,180" fill="#111819" />
                      <polygon points="260,180 130,270 260,360" fill="#111819" />
                    </>
                  ) : currentPillar.id === "compliance" ? (
                    <>
                      <polygon points="180,20 250,90 180,160 110,90" fill="#B4F34D" />
                      <polygon points="180,200 250,270 180,340 110,270" fill="#B4F34D" />
                    </>
                  ) : (
                    <>
                      <circle cx="240" cy="95" r="85" fill="#111819" />
                      <circle cx="240" cy="265" r="85" fill="#111819" />
                    </>
                  )}
                </svg>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${currentPillar.id}-${activeStepIndex}`}
                    initial={{ opacity: 0, scale: 0.98, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98, y: -8 }}
                    transition={{ duration: 0.18, ease: EASE }}
                    className="bb-floating-stage-bar"
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.75rem",
                        paddingBottom: "0.8rem",
                        borderBottom: "1px solid var(--bb-border)",
                      }}
                    >
                      <BidSiftLogo compact />
                      <div style={{ display: "flex", gap: "0.3rem" }}>
                        <GeoChevronBlue size={22} />
                        <GeoCheckGreen size={22} />
                        <GeoArcViolet size={22} />
                      </div>
                    </div>

                    <div style={{ marginTop: "0.9rem" }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "0.5rem",
                          marginBottom: "0.45rem",
                        }}
                      >
                        <span className="bb-kicker-mono">
                          STEP 0{activeStepIndex + 1} · {currentStep.title.toUpperCase()}
                        </span>
                        <span className="bb-pill bb-pill-verified">
                          {currentStep.statusBadge}
                        </span>
                      </div>
                      <p
                        style={{
                          margin: 0,
                          fontSize: "0.96rem",
                          color: "var(--bb-ink)",
                          lineHeight: 1.5,
                          fontWeight: 500,
                        }}
                      >
                        {currentStep.detail}
                      </p>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </section>

          {/* 4. Source Excerpt Verification Split */}
          <section id="verification" className="bb-verify-split" aria-label="Source verification">
            <div className="bb-verify-left">
              <div>
                <div className="bb-kicker-mono">&lt; EXCERPT VERIFICATION &gt;</div>
                <h2 className="bb-stage-title" style={{ marginTop: "0.6rem" }}>
                  Every claim anchored to a page and quote.
                </h2>
                <p className="bb-stage-desc">
                  BidSift checks extracted eligibility rules, submission routes,
                  and deadline candidates verbatim against server-extracted tender text.
                </p>
              </div>

              <div className="bb-verify-tabs" role="tablist" aria-label="Verification modes">
                {(["dehyphenation", "deadlines", "routing"] as const).map((mode) => {
                  const item = VERIFY_EXAMPLES[mode];
                  const active = activeVerify === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className="bb-verify-tab"
                      data-active={active}
                      onClick={() => setActiveVerify(mode)}
                    >
                      <div>
                        <div className="bb-verify-tab-title">{item.title}</div>
                        <div className="bb-verify-tab-sub">{item.subtitle}</div>
                      </div>
                      <span
                        className="bb-mono"
                        style={{
                          fontSize: "0.88rem",
                          color: active ? "var(--bb-blue)" : "var(--bb-ink-muted)",
                        }}
                      >
                        {active ? "»" : "→"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bb-verify-right">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeVerify}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18, ease: EASE }}
                  className="bb-visual-card"
                  style={{ maxWidth: "540px", boxShadow: "0 14px 36px rgba(17, 24, 25, 0.08)" }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      marginBottom: "0.75rem",
                    }}
                  >
                    <span className="bb-kicker-mono">{currentVerify.kicker}</span>
                    <span className={currentVerify.badgeClass}>{currentVerify.badge}</span>
                  </div>

                  <blockquote className="bb-quote" style={{ marginBottom: "0.9rem" }}>
                    {currentVerify.sourceQuote}
                  </blockquote>

                  <ul className="bb-list-plain" style={{ gap: "0.45rem" }}>
                    {currentVerify.rules.map((line) => (
                      <li
                        key={line}
                        className="bb-item-box"
                        style={{ padding: "0.55rem 0.75rem" }}
                      >
                        <span className="bb-mono" style={{ fontSize: "0.78rem" }}>
                          {line}
                        </span>
                      </li>
                    ))}
                  </ul>
                </motion.div>
              </AnimatePresence>
            </div>
          </section>

          {/* 5. Human + Engine Split */}
          <section
            id="guardrails"
            className="bb-human-stage"
            aria-label="Human and rule engine governance"
          >
            <div className="bb-seam-badge" aria-hidden="true">
              &lt;&gt;
            </div>

            <div className="bb-night-panel">
              <div>
                <div className="bb-kicker-mono" style={{ color: "var(--bb-lime)" }}>
                  &lt; VERIFICATION ARCHITECTURE &gt;
                </div>
                <h2 className="bb-night-title">
                  Deterministic guardrails. Human bid judgment.
                </h2>
                <p className="bb-night-copy">
                  Switch between how BidSift&apos;s rule verifier checks every
                  extracted excerpt and what pursuit leads inspect before writing.
                </p>
              </div>

              <div className="bb-actor-stack" style={{ padding: "0.75rem 0 0" }}>
                <div style={{ display: "flex", gap: "2.25rem" }}>
                  <button
                    type="button"
                    className="bb-actor-btn"
                    data-active={activeActor === "human"}
                    onClick={() => setActiveActor("human")}
                  >
                    <span className="bb-actor-tile">
                      <UserCheck size={34} strokeWidth={1.6} aria-hidden="true" />
                    </span>
                    <span className="bb-actor-label">Bid Lead</span>
                  </button>

                  <button
                    type="button"
                    className="bb-actor-btn"
                    data-active={activeActor === "engine"}
                    onClick={() => setActiveActor("engine")}
                  >
                    <span className="bb-actor-tile">
                      <Bot size={34} strokeWidth={1.6} aria-hidden="true" />
                    </span>
                    <span className="bb-actor-label">Rule Engine</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="bb-proof-panel">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeActor}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18, ease: EASE }}
                  className="bb-visual-card"
                  style={{ maxWidth: "540px", boxShadow: "0 14px 36px rgba(17, 24, 25, 0.08)" }}
                >
                  {activeActor === "human" ? (
                    <div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          marginBottom: "0.75rem",
                        }}
                      >
                        <span className="bb-kicker-mono">&lt; BID LEAD REVIEW &gt;</span>
                        <span className="bb-pill bb-pill-ask">Ask · Clarify Buyer</span>
                      </div>
                      <div style={{ fontWeight: 600, fontSize: "1.06rem", color: "var(--bb-ink)" }}>
                        Inspect verified gaps instead of reading 80 pages cold
                      </div>
                      <p
                        style={{
                          margin: "0.5rem 0 0.9rem",
                          fontSize: "0.9rem",
                          color: "var(--bb-ink-secondary)",
                        }}
                      >
                        Every unverified certification, ambiguous submission table,
                        or conflicting deadline surfaces in one structured decision sheet.
                      </p>
                      <blockquote className="bb-quote">
                        p.6 — &ldquo;Proposals must be submitted by February 2, 2027,
                        18:00 CET via the buyer procurement portal.&rdquo;
                      </blockquote>
                    </div>
                  ) : (
                    <div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          marginBottom: "0.75rem",
                        }}
                      >
                        <span className="bb-kicker-mono">&lt; ENGINE INVARIANTS &gt;</span>
                        <span className="bb-pill bb-pill-verified">Strict Check ✓</span>
                      </div>
                      <div style={{ fontWeight: 600, fontSize: "1.06rem", color: "var(--bb-ink)" }}>
                        Quote-grounded extraction with zero invented fields
                      </div>
                      <ul
                        className="bb-list-plain"
                        style={{ marginTop: "0.85rem", gap: "0.5rem" }}
                      >
                        <li className="bb-item-box" style={{ padding: "0.6rem 0.75rem" }}>
                          <span className="bb-mono" style={{ fontSize: "0.8rem" }}>
                            deadlineStatus: &quot;open&quot; · tz: &quot;CET&quot; (no guessing)
                          </span>
                        </li>
                        <li className="bb-item-box" style={{ padding: "0.6rem 0.75rem" }}>
                          <span className="bb-mono" style={{ fontSize: "0.8rem" }}>
                            inquiriesEmails excluded from submissionRecipients
                          </span>
                        </li>
                        <li className="bb-item-box" style={{ padding: "0.6rem 0.75rem" }}>
                          <span className="bb-mono" style={{ fontSize: "0.8rem" }}>
                            certifications: [] → Ask unless explicit waiver found
                          </span>
                        </li>
                      </ul>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </section>

          {/* 6. Qualification Specification Grid */}
          <section id="rules" className="bb-spec-section" aria-label="Qualification specification">
            <div className="bb-spec-header">
              <div className="bb-kicker-mono">&lt; QUALIFICATION SPECIFICATION &gt;</div>
              <h2 className="bb-land-h2">
                Built for pursuit teams who read the fine print.
              </h2>
              <p className="bb-land-sub">
                Four deterministic rules govern every brief evaluation from ingestion to final Bid, Ask, or Skip verdict.
              </p>
            </div>

            <div className="bb-spec-grid">
              {SPEC_RULES.map((spec) => (
                <div key={spec.num} className="bb-spec-cell">
                  <div className="bb-spec-top">
                    <span className="bb-spec-num">{spec.num}</span>
                    {spec.icon === "blue" && <GeoChevronBlue size={24} />}
                    {spec.icon === "green" && <GeoCheckGreen size={24} />}
                    {spec.icon === "violet" && <GeoArcViolet size={24} />}
                    {spec.icon === "amber" && <GeoDiamondAmber size={24} />}
                  </div>
                  <h3 className="bb-spec-title">{spec.title}</h3>
                  <p className="bb-spec-copy">{spec.copy}</p>
                </div>
              ))}
            </div>
          </section>

          {/* 7. FAQ Split */}
          <section id="faq" className="bb-faq-split" aria-label="Frequently asked questions">
            <div className="bb-faq-left">
              <div className="bb-kicker-mono">&lt; QUESTIONS &amp; GUARANTEES &gt;</div>
              <h2 className="bb-stage-title" style={{ marginTop: "0.65rem" }}>
                Frequently asked questions.
              </h2>
              <p className="bb-stage-desc" style={{ marginBottom: 0 }}>
                How BidSift handles tender documents, verification rules, credentials, and per-user persistence.
              </p>
            </div>

            <div className="bb-faq-right">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className="bb-faq-item">
                    <button
                      type="button"
                      className="bb-faq-btn"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                    >
                      <span>{item.q}</span>
                      {isOpen ? (
                        <Minus size={18} strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18, ease: EASE }}
                          style={{ overflow: "hidden" }}
                        >
                          <div className="bb-faq-answer">{item.a}</div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 8. Final CTA Band */}
          <section className="bb-cta-band" aria-label="Get started">
            <div>
              <div className="bb-kicker-mono">&lt; PRIVATE BETA &gt;</div>
              <h2 className="bb-land-h2" style={{ fontSize: "clamp(1.65rem, 2.7vw, 2.25rem)" }}>
                Stop guessing on tenders you aren&apos;t eligible to win.
              </h2>
            </div>
            <div className="bb-hero-ctas">
              <Link href={primaryHref} className="bb-btn bb-btn-dark bb-btn-lg">
                {isSignedIn ? "Go to Analyzer" : "Start Free Beta"}
              </Link>
              <Link href={secondaryHref} className="bb-btn bb-btn-lg">
                {isSignedIn ? "Open Overview" : "Sign in"}
              </Link>
            </div>
          </section>

          {/* 9. Structured Multi-Column Footer */}
          <footer className="bb-footer-rich">
            <div className="bb-footer-col">
              <BidSiftLogo compact />
              <p style={{ margin: "0.35rem 0 0", fontSize: "0.88rem", color: "var(--bb-ink-secondary)", maxWidth: "280px" }}>
                Find what you&apos;re built to win. Procurement qualification with source-verified evidence.
              </p>
            </div>

            <div className="bb-footer-col">
              <div className="bb-footer-col-title">PLATFORM</div>
              <Link href="/analyzer">Qualification Analyzer</Link>
              <Link href="/opportunities">Opportunities Register</Link>
              <Link href="/bid-workspace">Bid Workspace</Link>
              <Link href="/gap-intelligence">Gap Intelligence</Link>
            </div>

            <div className="bb-footer-col">
              <div className="bb-footer-col-title">ARCHITECTURE</div>
              <a href="#workflow">Qualification Workflow</a>
              <a href="#verification">Excerpt Verification</a>
              <a href="#rules">Decision Rules</a>
              <a href="#faq">FAQ</a>
            </div>

            <div className="bb-footer-col">
              <div className="bb-footer-col-title">ACCOUNT</div>
              <Link href="/company-profile">Company Profile</Link>
              <Link href="/settings">Workspace Settings</Link>
              {isSignedIn ? (
                <Link href="/overview">Overview</Link>
              ) : (
                <>
                  <Link href="/sign-in">Sign in</Link>
                  <Link href="/sign-up">Create account</Link>
                </>
              )}
            </div>
          </footer>
        </main>
      </div>
    </MotionRoot>
  );
}
