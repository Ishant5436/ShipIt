import type { Role, Shipment } from "@/lib/types";

/** Short role names for the top bar, where the full labels do not fit on a phone. */
export const ROLE_SHORT: Record<Role, string> = {
  exporter: "Exporter",
  forwarder: "Forwarder",
  cha: "CHA",
  transporter: "Transporter",
  shipping_line: "Shipping line",
  warehouse: "Warehouse",
  admin: "Admin",
};

export const MODE_LABEL: Record<Shipment["mode"], string> = {
  sea: "Sea",
  air: "Air",
  road: "Road",
};

const HOUR = 60 * 60 * 1000;

/** "in 18 h", "in 3 d", "5 h ago", "2 d ago". Callers pass `now` so the result is stable per render. */
export function relativeTime(target: Date, now: Date): string {
  const diffHours = (target.getTime() - now.getTime()) / HOUR;
  const abs = Math.abs(diffHours);
  if (abs < 1) return diffHours >= 0 ? "in under 1 h" : "under 1 h ago";
  const amount = abs < 48 ? `${Math.round(abs)} h` : `${Math.round(abs / 24)} d`;
  return diffHours >= 0 ? `in ${amount}` : `${amount} ago`;
}

/** Time-of-day greeting in Indian Standard Time, the zone the demo users work in. */
export function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(now),
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
