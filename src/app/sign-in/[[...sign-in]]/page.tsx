import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { BidSiftLogo } from "../../../components/BidSiftLogo";
import { BytebaseHeroGeometry } from "../../../components/BytebaseMotifs";

export default function SignInPage() {
  return (
    <div className="bb-auth-shell">
      <header className="bb-header">
        <div className="bb-header-inner">
          <BidSiftLogo />
          <div className="bb-header-right">
            <span className="bb-mono" style={{ fontSize: "0.72rem", color: "var(--bb-ink-muted)" }}>
              PRIVATE BETA
            </span>
            <Link href="/sign-up" className="bb-btn bb-btn-dark">
              Create account
            </Link>
          </div>
        </div>
      </header>

      <main className="bb-auth-grid">
        <section className="bb-hero-left">
          <div>
            <div className="bb-kicker-pill">
              <span className="bb-kicker-badge">TENDER INTELLIGENCE</span>
              <span>Rule-checked qualification</span>
            </div>
            <h1 className="bb-hero-title">
              Find what you&apos;re built to win.
            </h1>
            <p className="bb-hero-subtitle">
              Qualify public tenders and RFPs against verified capabilities,
              extract exact deadlines and submission routes, and surface
              disqualifying requirements before investing bid effort.
            </p>
          </div>

          <BytebaseHeroGeometry />
        </section>

        <section className="bb-auth-form-col" aria-label="Sign in">
          <SignIn />
        </section>
      </main>
    </div>
  );
}
