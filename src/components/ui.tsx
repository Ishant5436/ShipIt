import Link from "next/link";
import { Ship } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import type { HealthBand } from "@/lib/types";

/**
 * ShipIt design primitives in the landing and sign-in style (Figma
 * "ShipIt – Sign in, Sign up & Join room"): sand pages, ivory cards with a
 * soft ocean shadow, deep-ocean pill buttons, IBM Plex Sans headings with a
 * teal accent word, and IBM Plex Mono "05 / SECTION" labels in teal.
 */

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2.5 font-[family-name:var(--landing-heading)] text-[22px] font-bold text-ink", className)} style={{ letterSpacing: "-0.03em" }}>
      <span aria-hidden className="grid size-9 place-items-center rounded-full bg-brand text-sand">
        <Ship className="size-4" />
      </span>
      <span>
        shipit<span className="text-teal">.</span>
      </span>
    </span>
  );
}

/** "05 / HOW IT WORKS" */
export function SectionLabel({ index, children, className }: { index?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-center gap-3", className)}>
      <span className="shipit-section-label whitespace-nowrap font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-teal">
        {index ? `${index} / ` : ""}
        {children}
      </span>
      <span className="shipit-section-rule h-px flex-1 bg-ink/12" />
    </div>
  );
}

/** Display heading. Wrap accent words in <Accent> for the lighter teal accent. */
export function Display({ as = "h1", children, className }: { as?: "h1" | "h2" | "h3"; children: ReactNode; className?: string }) {
  const Tag = as;
  const size = as === "h1" ? "text-4xl sm:text-5xl" : as === "h2" ? "text-3xl" : "text-2xl";
  return <Tag className={cx("font-display leading-[1.05] text-ink", size, className)}>{children}</Tag>;
}

export function Accent({ children }: { children: ReactNode }) {
  return <em className="shipit-accent">{children}</em>;
}

export function Card({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className={cx("rounded-[1.25rem] border border-ink/10 bg-paper p-5 shadow-[0_12px_32px_rgba(16,47,61,0.08)]", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h3 className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-teal">{children}</h3>
      {aside}
    </div>
  );
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-brand text-ivory hover:bg-brand-deep border border-brand",
  secondary: "bg-white text-ink border border-ink/25 hover:border-ink hover:bg-ivory",
  ghost: "bg-transparent text-ink-2 hover:text-teal border border-transparent",
  danger: "bg-white text-danger border border-danger/50 hover:bg-danger hover:text-white",
};
const btnBase =
  "inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 font-display text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 min-h-10";

export function Button({ variant = "primary", className, ...rest }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={cx(btnBase, variants[variant], className)} {...rest} />;
}

export function ButtonLink({ variant = "primary", className, ...rest }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={cx(btnBase, variants[variant], className)} {...rest} />;
}

export function Pill({ tone = "brand", children, className }: { tone?: "brand" | "ink" | "muted" | HealthBand; children: ReactNode; className?: string }) {
  const tones: Record<string, string> = {
    brand: "bg-brand text-sand",
    ink: "bg-ink text-sand",
    muted: "bg-ivory text-ink-2 border border-rose",
    green: "bg-ok/10 text-ok border border-ok/30",
    amber: "bg-warn/10 text-warn border border-warn/40",
    red: "bg-danger/10 text-danger border border-danger/40",
  };
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", tones[tone], className)}>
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
      {score !== undefined ? <span className="font-mono text-[11px] opacity-80">{score}</span> : null}
    </Pill>
  );
}

/** The diagonal stripe motif from the deck's bottom-left corner. */
export function Stripes({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 120" className={cx("pointer-events-none text-teal", className)}>
      {Array.from({ length: 9 }, (_, i) => (
        <line key={i} x1={-20 + i * 16} y1={120} x2={40 + i * 16} y2={0} stroke="currentColor" strokeWidth="3" opacity={0.18 + i * 0.02} />
      ))}
    </svg>
  );
}

const fieldBase =
  "w-full rounded-xl border border-ink/20 bg-white px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/20 min-h-11";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[11px] font-medium uppercase tracking-[0.13em] text-ink-2">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}
export const Input = ({ className, ...rest }: ComponentProps<"input">) => <input className={cx(fieldBase, className)} {...rest} />;
export const Select = ({ className, ...rest }: ComponentProps<"select">) => <select className={cx(fieldBase, className)} {...rest} />;
export const Textarea = ({ className, ...rest }: ComponentProps<"textarea">) => <textarea className={cx(fieldBase, className)} {...rest} />;

/** Top bar used on signed-in pages: wordmark on the left, as on the sign-in page. */
export function AppBar({ left, right, homeHref = "/dashboard", className }: { left?: ReactNode; right?: ReactNode; homeHref?: string; className?: string }) {
  return (
    <header className={cx("shipit-appbar sticky top-0 z-20 border-b border-ink/12 bg-cream/90 backdrop-blur", className)}>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <Link href={homeHref} aria-label="ShipIt home" className="shrink-0">
            <Logo className="max-sm:[&>span:last-child]:hidden" />
          </Link>
          {left}
        </div>
        <div className="flex items-center gap-4">{right}</div>
      </div>
    </header>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[1.25rem] border border-dashed border-ink/20 bg-paper/70 px-6 py-10 text-center">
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
