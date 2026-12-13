import { z } from "zod";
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
  providerId: string; org: string; status: "invited" | "quoted" | "declined";
  amount?: number; note?: string; transitDays?: number; validUntil?: Date;
};
export type ServiceRequest = {
  _id: string; shipmentId: string; requester: string; code: string; route: string;
  currency: string; service: Service; brief: string; bids: Bid[];
  createdAt: Date; winner: string | null;
};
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
  z.object({ action: z.literal("award"), id: z.string(), providerId: z.string() }),
]);

export type Lane = Pick<Shipment, "origin" | "destination" | "cargo" | "mode">;
function overlaps(a: string, b: string) {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? [];
  const set = new Set(words(b));
  return words(a).some((word) => set.has(word));
}

export function rankProviders(providers: Provider[], service: Service, lane?: Lane,
  filters: { verified?: boolean; query?: string } = {}) {
  const query = filters.query?.trim().toLowerCase() ?? "";
  return providers.filter(p => p.role === serviceRole[service] &&
    (!filters.verified || p.verified) &&
    (!lane || ((service !== "ocean" || lane.mode === "sea") &&
      (!p.modes.length || p.modes.includes(service === "transport" ? "road" : lane.mode)))) &&
    [p.org, p.coverage, p.specialties].join(" ").toLowerCase().includes(query)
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

// Each bidder sees only its own response, even after a competitor wins.
export function requestView(r: ServiceRequest, userId: string, unavailable = false) {
  const owner = r.requester === userId;
  const bids = owner ? r.bids : r.bids.filter(b => b.providerId === userId);
  if (!bids.length) return null;
  return { id: r._id, owner, code: r.code, route: r.route, service: r.service, brief: r.brief, currency: r.currency, bids,
    closed: !!r.winner || unavailable || r.bids.every(b => b.status === "declined"), winner: owner || r.winner === userId ? r.winner : null,
    shipmentId: owner || r.winner === userId ? r.shipmentId : null };
}
