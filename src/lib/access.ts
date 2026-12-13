import { createHash, randomBytes } from "node:crypto";
import { cols, newId } from "./db";
import { getSessionUser } from "./auth";
import type { DocumentVersion, MagicLink, Role, Shipment, ShipmentMember, User } from "./types";
import type { Session } from "./session";
import { publicBaseUrl } from "./public-url";

/** Thrown by access helpers; route handlers turn it into a JSON error. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status });
  console.error(err);
  return Response.json({ error: "Internal error" }, { status: 500 });
}

export async function requireUser(): Promise<{ user: User; session: Session }> {
  const s = await getSessionUser();
  if (!s) throw new HttpError(401, "Sign in required");
  return s;
}

export type MemberContext = {
  user: User;
  session: Session;
  member: ShipmentMember | null; // null only for admins viewing without membership
  role: Role;
  shipment: Shipment;
};

/**
 * THE access check (NFR-04). Every shipment-scoped route and page calls this.
 * - the user must be a member of the shipment (admins may view any shipment)
 * - a magic-link session only works for the one shipment it was issued for
 * - `allowedRoles` narrows which member roles may perform the action
 */
export async function requireMember(shipmentId: string, allowedRoles?: readonly Role[]): Promise<MemberContext> {
  const { user, session } = await requireUser();
  if (session.sid && session.sid !== shipmentId) {
    throw new HttpError(403, "This link only opens its own shipment");
  }
  const { shipments, members } = await cols();
  const shipment = await shipments.findOne({ _id: shipmentId });
  if (!shipment) throw new HttpError(404, "Shipment not found");
  const member = await members.findOne({ shipmentId, userId: user._id });
  const role: Role | null = member?.role ?? (user.role === "admin" ? "admin" : null);
  if (!role) throw new HttpError(403, "You are not part of this shipment");
  if (allowedRoles && !allowedRoles.includes(role) && role !== "admin") {
    throw new HttpError(403, `Only ${allowedRoles.join(", ")} can do this`);
  }
  return { user, session, member, role, shipment };
}

/* ------------------------------------------------------------------ */
/* NFR-07: commercially sensitive fields                                */
/* ------------------------------------------------------------------ */

export const FIELD_VISIBILITY = {
  invoiceValue: ["exporter", "cha", "admin"],
  freightRate: ["exporter", "forwarder", "admin"],
} as const satisfies Record<string, readonly Role[]>;

export function canSee(role: Role, field: keyof typeof FIELD_VISIBILITY): boolean {
  return (FIELD_VISIBILITY[field] as readonly Role[]).includes(role);
}

/** Server-side redaction: restricted values never leave the server for other roles. */
export function redactShipment(s: Shipment, role: Role): Shipment {
  return {
    ...s,
    invoiceValue: canSee(role, "invoiceValue") ? s.invoiceValue : null,
    freightRate: canSee(role, "freightRate") ? s.freightRate : null,
  };
}

export function redactVersion(v: DocumentVersion, role: Role): DocumentVersion {
  if (canSee(role, "invoiceValue") || !v.extracted_fields) return v;
  return { ...v, extracted_fields: { ...v.extracted_fields, invoice_value: null } };
}

/**
 * Agent messages are posted to the whole room, so they must not contain
 * restricted numbers in any common format (12500, 12,500, 12500.00).
 */
export function scrubRestricted(text: string, values: Array<number | null | undefined>): string {
  return makeScrubber(values)(text);
}

/** Compile currency spellings once per room snapshot, including historical values. */
export function makeScrubber(values: Array<number | null | undefined>) {
  const forms = new Set<string>();
  for (const v of new Set(values)) {
    if (v == null || !Number.isFinite(v)) continue;
    forms.add(String(v));
    forms.add(v.toFixed(2));
    forms.add(v.toLocaleString("en-US"));
    forms.add(v.toLocaleString("en-US", { minimumFractionDigits: 2 }));
    forms.add(v.toLocaleString("en-IN"));
  }
  const ordered = [...forms].sort((a, b) => b.length - a.length);
  return (text: string) => {
    let out = text;
    for (const form of ordered) {
      if (out.includes(form)) out = out.split(form).join("[restricted]");
    }
    return out;
  };
}

/**
 * The one place that decides which restricted numbers a role must not see in
 * free text (agent messages, issue titles, notifications, inbox, digest).
 */
export function scrubForRole(text: string, shipment: Pick<Shipment, "invoiceValue" | "freightRate">, role: Role): string {
  const hidden = [
    canSee(role, "invoiceValue") ? null : shipment.invoiceValue,
    canSee(role, "freightRate") ? null : shipment.freightRate,
  ];
  return scrubRestricted(text, hidden);
}

/* ------------------------------------------------------------------ */
/* Magic links (FR-04): hash stored, 72 h expiry, one shipment only      */
/* ------------------------------------------------------------------ */

export const MAGIC_LINK_TTL_MS = 72 * 60 * 60 * 1000;

export const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");

export function isMagicLinkValid(link: Pick<MagicLink, "expiresAt">, now = new Date()): boolean {
  return link.expiresAt.getTime() > now.getTime();
}

export async function issueMagicLink(args: {
  shipmentId: string;
  userId: string;
  role: Role;
  createdBy: string;
  now?: Date;
  /** Where the link should point; defaults to publicBaseUrl() (see lib/public-url). */
  baseUrl?: string;
}): Promise<{ url: string; link: MagicLink }> {
  const raw = randomBytes(24).toString("base64url");
  const now = args.now ?? new Date();
  const link: MagicLink = {
    _id: newId(),
    tokenHash: hashToken(raw),
    shipmentId: args.shipmentId,
    userId: args.userId,
    role: args.role,
    expiresAt: new Date(now.getTime() + MAGIC_LINK_TTL_MS),
    usedAt: null,
    createdBy: args.createdBy,
    createdAt: now,
  };
  const { magicLinks } = await cols();
  await magicLinks.insertOne(link);
  return { url: `${args.baseUrl ?? publicBaseUrl()}/m/${raw}`, link };
}

/** Looks a raw token up by hash. Reusable until expiry; first use is recorded. */
export async function resolveMagicLink(raw: string): Promise<MagicLink> {
  const { magicLinks } = await cols();
  const link = await magicLinks.findOne({ tokenHash: hashToken(raw) });
  if (!link) throw new HttpError(404, "This link is not valid");
  if (!isMagicLinkValid(link)) throw new HttpError(410, "This link has expired. Ask the exporter for a new one.");
  if (!link.usedAt) await magicLinks.updateOne({ _id: link._id }, { $set: { usedAt: new Date() } });
  return link;
}
