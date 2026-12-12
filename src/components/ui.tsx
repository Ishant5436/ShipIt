import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { HealthBand } from "@/lib/types";

/**
 * ShipIt design primitives, taken from the LogiTHON deck:
 * cream paper, navy ink, signal red; a serif display face with red italic
 * accent words; "05 / SECTION" labels in spaced red capitals over a thin rule;
 * rounded cards with a thin rose border; red pill badges; diagonal stripes.
 */

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("font-sans text-[13px] font-semibold tracking-[0.42em] text-ink", className)}>
      SHIPIT<span className="text-brand">.</span>
    </span>
  );
}

/** "05 / HOW IT WORKS" */
export function SectionLabel({ index, children, className }: { index?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-center gap-3", className)}>
      <span className="shipit-section-label whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.32em] text-brand">
        {index ? `${index} / ` : ""}
        {children}
      </span>
      <span className="shipit-section-rule h-px flex-1 bg-brand/40" />
    </div>
  );
}

/** Serif display heading. Wrap accent words in <Accent> for the red italic. */
export function Display({ as = "h1", children, className }: { as?: "h1" | "h2" | "h3"; children: ReactNode; className?: string }) {
  const Tag = as;
  const size = as === "h1" ? "text-4xl sm:text-5xl" : as === "h2" ? "text-3xl" : "text-2xl";
  return <Tag className={cx("font-display leading-[1.05] text-ink", size, className)}>{children}</Tag>;
}

export function Accent({ children }: { children: ReactNode }) {
  return <em className="shipit-accent font-display italic text-brand">{children}</em>;
}

export function Card({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className={cx("rounded-2xl border border-rose bg-paper p-5 shadow-[0_1px_0_rgba(168,20,31,0.04)]", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.24em] text-ink-2">{children}</h3>
      {aside}
    </div>
  );
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-brand text-white hover:bg-brand-deep border border-brand",
  secondary: "bg-paper text-ink border border-rose hover:border-brand hover:text-brand",
  ghost: "bg-transparent text-ink-2 hover:text-brand border border-transparent",
  danger: "bg-paper text-brand border border-brand hover:bg-brand hover:text-white",
};
const btnBase =
  "inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 min-h-10";

export function Button({ variant = "primary", className, ...rest }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={cx(btnBase, variants[variant], className)} {...rest} />;
}

export function ButtonLink({ variant = "primary", className, ...rest }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={cx(btnBase, variants[variant], className)} {...rest} />;
}

export function Pill({ tone = "brand", children, className }: { tone?: "brand" | "ink" | "muted" | HealthBand; children: ReactNode; className?: string }) {
  const tones: Record<string, string> = {
    brand: "bg-brand text-white",
    ink: "bg-ink text-cream",
    muted: "bg-cream text-ink-2 border border-rose",
    green: "bg-ok/10 text-ok border border-ok/30",
    amber: "bg-warn/10 text-warn border border-warn/40",
    red: "bg-danger/10 text-danger border border-danger/40",
  };
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider", tones[tone], className)}>
      {children}
    </span>
  );
}

export function HealthBadge({ band, score }: { band: HealthBand; score?: number }) {
  const label = { green: "On track", amber: "At risk", red: "Critical" }[band];
  return (
    <Pill tone={band}>
      <span className={cx("h-1.5 w-1.5 rounded-full", band === "green" ? "bg-ok" : band === "amber" ? "bg-warn" : "bg-danger")} />
      {label}
      {score !== undefined ? <span className="font-mono normal-case tracking-normal opacity-80">{score}</span> : null}
    </Pill>
  );
}

/** The diagonal stripe motif from the deck's bottom-left corner. */
export function Stripes({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 120" className={cx("pointer-events-none text-brand", className)}>
      {Array.from({ length: 9 }, (_, i) => (
        <line key={i} x1={-20 + i * 16} y1={120} x2={40 + i * 16} y2={0} stroke="currentColor" strokeWidth="3" opacity={0.18 + i * 0.02} />
      ))}
    </svg>
  );
}

const fieldBase =
  "w-full rounded-xl border border-rose bg-white px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 min-h-10";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-2">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}
export const Input = ({ className, ...rest }: ComponentProps<"input">) => <input className={cx(fieldBase, className)} {...rest} />;
export const Select = ({ className, ...rest }: ComponentProps<"select">) => <select className={cx(fieldBase, className)} {...rest} />;
export const Textarea = ({ className, ...rest }: ComponentProps<"textarea">) => <textarea className={cx(fieldBase, className)} {...rest} />;

/** Top bar used on every signed-in page: wordmark top right, as on the slides. */
export function AppBar({ left, right, homeHref = "/dashboard", className }: { left?: ReactNode; right?: ReactNode; homeHref?: string; className?: string }) {
  return (
    <header className={cx("shipit-appbar sticky top-0 z-20 border-b border-rose/70 bg-cream/90 backdrop-blur", className)}>
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-4">{left}</div>
        <div className="flex items-center gap-4">
          {right}
          <Link href={homeHref} aria-label="ShipIt home">
            <Logo />
          </Link>
        </div>
      </div>
    </header>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-rose bg-paper/60 px-6 py-10 text-center">
      <p className="font-display text-xl text-ink">{title}</p>
      {children ? <div className="mt-2 text-sm text-muted">{children}</div> : null}
    </div>
  );
}

export function fmtDate(d: Date | string | null | undefined, withTime = true): string {
  if (!d) return "-";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function fmtMoney(v: number | null | undefined, currency = "USD"): string {
  if (v === null || v === undefined) return "Restricted";
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(v);
}
