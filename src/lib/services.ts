import { z } from "zod";
import { canonicalPlaces } from "./places";
import type { Role, Shipment } from "./types";

export const providerRoles = ["forwarder", "shipping_line", "cha", "transporter", "warehouse"] as const;
export type ProviderRole = typeof providerRoles[number];
export const services = {
  freight: "Freight forwarding",
  ocean: "Ocean shipping",
  customs: "Customs clearance",
  transport: "Inland transport",
  storage: "Warehousing",
};
export type Service = keyof typeof services;
export const serviceRole: Record<Service, ProviderRole> = {
  freight: "forwarder", ocean: "shipping_line", customs: "cha", transport: "transporter", storage: "warehouse",
};

const service = z.enum(Object.keys(services) as Service[]);
const profile = z.object({
  coverage: z.string().trim().min(2, "Enter the cities or ports you serve.").max(200),
  specialties: z.string().trim().min(2, "Enter your cargo or specialties.").max(240),
  modes: z.array(z.enum(["sea", "air", "road"])).min(1, "Choose at least one transport mode.").max(3),
});
export type Provider = z.infer<typeof profile> & {
  _id: string; role: ProviderRole; org: string; verified: boolean;
  revision?: string;
  revoked?: boolean;
};

export function listingStatus(provider: Provider) {
  return provider.verified ? "Verified" : provider.revoked ? "Verification revoked" : "Pending review";
}

export function modeError(role: Role, modes: Provider["modes"]) {
  if (!modes.length) return "Choose at least one transport mode.";
  if (role === "shipping_line" && !modes.includes("sea")) return "Shipping lines must include sea transport.";
  if (role === "transporter" && !modes.includes("road")) return "Inland transporters must include road transport.";
}
export type Bid = {
  providerId: string; org: string; status: "invited" | "quoted" | "declined" | "withdrawn";
  amount?: number; note?: string; transitDays?: number; validUntil?: Date;
};
export type ServiceRequest = {
  _id: string; shipmentId: string; requester: string; code: string; route: string;
  currency: string; service: Service; brief: string; bids: Bid[];
  createdAt: Date; winner: string | null;
  /** Set when the requester calls the request off before choosing an offer. */
  cancelledAt?: Date | null;
};
export const MAX_BIDS = 10;
/** A bid that can no longer be awarded or changed by its partner. */
export const finalBid = (b: Bid) => b.status === "declined" || b.status === "withdrawn";
const request = z.object({
  shipmentId: z.string().min(1), service,
  verified: z.boolean().optional(), query: z.string().trim().max(200).optional(),
});
export const ServiceAction = z.discriminatedUnion("action", [
  profile.extend({ action: z.literal("list") }),
  z.object({ action: z.literal("unlist") }),
  z.object({ action: z.literal("verify"), providerId: z.string(), verified: z.boolean(), revision: z.string().min(1).optional() }),
  request.extend({ action: z.literal("match"), brief: z.string().trim().max(1000).optional() }),
  request.extend({ action: z.literal("request"), brief: z.string().trim().min(3).max(1000),
    providers: z.array(z.string().min(1)).min(1).max(10) }),
  z.object({ action: z.literal("quote"), transitDays: z.number().int().min(1).max(120).optional(), validUntil: z.coerce.date().optional(), id: z.string(), amount: z.number().positive().multipleOf(0.01).max(1e12), note: z.string().trim().max(500) }),
  z.object({ action: z.literal("decline"), id: z.string() }),
  z.object({ action: z.literal("withdraw"), id: z.string() }),
  // amount is the price the requester saw, so a revision made meanwhile cannot be accepted unseen.
  z.object({ action: z.literal("award"), id: z.string(), providerId: z.string(), amount: z.number().positive().optional() }),
  z.object({ action: z.literal("cancel"), id: z.string() }),
  z.object({ action: z.literal("invite"), id: z.string(), providers: z.array(z.string().min(1)).min(1).max(MAX_BIDS) }),
]);

export type Lane = Pick<Shipment, "origin" | "destination" | "cargo" | "mode">;
function overlaps(a: string, b: string) {
  const words = (s: string) => canonicalPlaces(s).match(/[\p{L}\d]{3,}/gu) ?? [];
  const set = new Set(words(b));
  return words(a).some((word) => set.has(word));
}

/** Plain text match, or a match once place aliases are resolved ("Bom" finds "Mumbai"). */
function searchable(p: Provider, query: string, place: string) {
  const text = [p.org, p.coverage, p.specialties].join(" ").toLowerCase();
  return text.includes(query) || canonicalPlaces(text).includes(place);
}

export function rankProviders(providers: Provider[], service: Service, lane?: Lane,
  filters: { verified?: boolean; query?: string } = {}) {
  const query = filters.query?.trim().toLowerCase() ?? "";
  const place = canonicalPlaces(query);
  return providers.filter(p => p.role === serviceRole[service] &&
    (!filters.verified || p.verified) &&
    (!lane || ((service !== "ocean" || lane.mode === "sea") &&
      (!p.modes.length || p.modes.includes(service === "transport" ? "road" : lane.mode)))) &&
    searchable(p, query, place)
  ).map(p => {
    const reasons: string[] = [];
    let score = 0;
    if (lane) {
      const mode = service === "transport" ? "road" : lane.mode;
      if (p.modes.includes(mode)) { score += 3; reasons.push(mode + " mode"); }
      if (overlaps(lane.origin, p.coverage)) { score += 4; reasons.push("origin"); }
      if (overlaps(lane.destination, p.coverage)) { score += 4; reasons.push("destination"); }
      if (overlaps(lane.cargo, p.specialties)) { score += 2; reasons.push("cargo"); }
    }
    if (p.verified) score++;
    return { ...p, reasons, score };
  }).sort((a, b) => b.score - a.score || a.org.localeCompare(b.org));
}

/**
 * Why the directory shows nobody, when it is not the search or Verified filter:
 * no partner offers this service yet, or none of them serves the shipment's mode.
 * Returns null when listings exist and only the filters hide them.
 */
export function emptyDirectoryReason(providers: Provider[], service: Service, lane?: Lane) {
  const name = services[service].toLowerCase();
  if (!providers.some(p => p.role === serviceRole[service])) {
    return `No ${name} partners have published a listing yet. Partners appear here once they publish one under My listing on this page.`;
  }
  if (lane && !rankProviders(providers, service, lane).length) {
    return `No listed ${name} partners serve ${lane.mode} shipments yet. Try another service or shipment.`;
  }
  return null;
}

// Each bidder sees only its own response, even after a competitor wins.
export function requestView(r: ServiceRequest, userId: string, unavailable = false) {
  const owner = r.requester === userId;
  const bids = owner ? r.bids : r.bids.filter(b => b.providerId === userId);
  if (!bids.length) return null;
  return { id: r._id, owner, code: r.code, route: r.route, service: r.service, brief: r.brief, currency: r.currency, bids,
    cancelled: !!r.cancelledAt,
    closed: !!r.winner || !!r.cancelledAt || unavailable || r.bids.every(finalBid), winner: owner || r.winner === userId ? r.winner : null,
    shipmentId: owner || r.winner === userId ? r.shipmentId : null };
}

export type RequestView = NonNullable<ReturnType<typeof requestView>>;

/** A partner's own pipeline: what needs a quote, what is waiting, and how past requests ended. */
export function inboxCounts(requests: RequestView[], userId: string) {
  const counts = { toQuote: 0, quoted: 0, won: 0, notSelected: 0 };
  for (const r of requests) {
    if (r.owner) continue;
    const bid = r.bids.find(b => b.providerId === userId);
    if (!bid) continue;
    if (r.winner === userId) counts.won++;
    else if (r.closed) { if (bid.status === "quoted") counts.notSelected++; }
    else if (bid.status === "invited") counts.toQuote++;
    else if (bid.status === "quoted") counts.quoted++;
  }
  return counts;
}

/** Requests that need this user's action come first; finished ones sink to the bottom. */
export function inboxOrder(r: RequestView, userId: string) {
  if (r.closed) return 2;
  if (r.owner) return r.bids.some(b => b.status === "quoted") ? 0 : 1;
  return r.bids.some(b => b.providerId === userId && b.status === "invited") ? 0 : 1;
}
