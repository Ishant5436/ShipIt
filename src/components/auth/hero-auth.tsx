import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Ship, ShieldCheck } from "lucide-react";
import { brandFonts } from "../brand-fonts";
import "./hero-auth.css";

/**
 * Split layout for sign-in, sign-up and password pages, matching the landing
 * hero: the ocean panel with the cargo-ship photo and chart lines on the left,
 * the form on sand on the right. Figma: "ShipIt – Sign in, Sign up & Join room".
 */
export function HeroAuthLayout({
  eyebrow,
  title,
  accent,
  intro,
  children,
  footer,
  wide = false,
}: {
  eyebrow: string;
  title: string;
  accent: string;
  intro?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`shipit-auth ${brandFonts}`}>
      <aside className="shipit-auth-hero" aria-hidden="true">
        <div className="shipit-auth-photo" />
        <div className="shipit-auth-shade" />
        <svg className="shipit-auth-chart" viewBox="0 0 640 900" preserveAspectRatio="xMidYMid slice">
          <defs>
            <pattern id="auth-grid" width="55" height="55" patternUnits="userSpaceOnUse">
              <path d="M55 0H0V55" fill="none" stroke="#287F8E" opacity=".3" />
            </pattern>
          </defs>
          <rect width="640" height="900" fill="url(#auth-grid)" />
          {Array.from({ length: 17 }, (_, i) => (
            <path key={i} d={`M-40 ${i * 55} Q160 ${i * 55 - 140} 320 ${i * 55} T680 ${i * 55}`} fill="none" stroke="#287F8E" opacity=".35" />
          ))}
          <path d="M90 700 Q300 160 560 300" fill="none" stroke="#78B7B8" strokeWidth="2" strokeDasharray="8 8" />
          <circle cx="90" cy="700" r="6" fill="#E9DFCC" />
          <circle cx="560" cy="300" r="6" fill="#78B7B8" />
        </svg>
        <div className="shipit-auth-hero-copy">
          <p className="shipit-auth-eyebrow">THE CONNECTED LOGISTICS PLATFORM</p>
          <p className="shipit-auth-hero-title">
            The world moves
            <br />
            <em>better together.</em>
          </p>
          <p className="shipit-auth-hero-intro">
            Every partner. Every process. Every shipment.
            <br />
            Connected through one digital platform.
          </p>
        </div>
        <div className="shipit-auth-meta">
          <span>19°04′ N / 72°52′ E</span>
          <span>ONE SHIPMENT / ONE PLATFORM</span>
        </div>
      </aside>

      <div className="shipit-auth-side">
        <header className="shipit-auth-top">
          <Link href="/" aria-label="ShipIt home" className="shipit-auth-logo">
            <span aria-hidden className="shipit-auth-badge">
              <Ship className="size-[17px]" />
            </span>
            <span>
              shipit<span className="shipit-auth-dot">.</span>
            </span>
          </Link>
          <Link href="/" className="shipit-auth-back">
            <ArrowLeft aria-hidden className="size-4" /> Back to home
          </Link>
        </header>
        <main className={wide ? "shipit-auth-main shipit-auth-main-wide" : "shipit-auth-main"}>
          <p className="shipit-auth-eyebrow shipit-auth-eyebrow-teal">{eyebrow}</p>
          <h1 className="shipit-auth-title">
            {title}
            <br />
            <em>{accent}</em>
          </h1>
          {intro ? <div className="shipit-auth-intro">{intro}</div> : null}
          <div className="shipit-auth-card">{children}</div>
          {footer ? <div className="shipit-auth-footer">{footer}</div> : null}
        </main>
      </div>
    </div>
  );
}

/** The firewall reassurance line shown under sign-in and sign-up. */
export function FirewallNote({ children }: { children: ReactNode }) {
  return (
    <p className="shipit-auth-firewall">
      <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
