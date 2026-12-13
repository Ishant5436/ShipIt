import { z } from "zod";

/**
 * ShipIt domain model: one zod schema per collection in SRS section 9.
 * Every document uses a string `_id` (UUID) so it serialises cleanly from
 * server components to client components and into URLs.
 */

export const ROLES = ["exporter", "forwarder", "cha", "transporter", "shipping_line", "warehouse", "admin"] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

export const ROLE_LABEL: Record<Role, string> = {
  exporter: "Exporter",
  forwarder: "Freight forwarder",
  cha: "Customs broker (CHA)",
  transporter: "Transporter",
  shipping_line: "Shipping line",
  warehouse: "Warehouse",
  admin: "Admin",
};

/** Sea export milestones. Order matters: index = sequence. */
export const MILESTONES = [
  { key: "created", label: "Shipment created", owner: "exporter" },
  { key: "booking_confirmed", label: "Booking confirmed", owner: "forwarder" },
  { key: "picked_up", label: "Cargo picked up", owner: "transporter" },
  { key: "gate_in", label: "Gate-in at port", owner: "transporter" },
  { key: "customs_cleared", label: "Customs cleared", owner: "cha" },
  { key: "loaded", label: "Loaded on vessel", owner: "forwarder" },
  { key: "bl_issued", label: "BL issued", owner: "forwarder" },
  { key: "closed", label: "Shipment closed", owner: "exporter" },
] as const satisfies ReadonlyArray<{ key: string; label: string; owner: Role }>;
export type MilestoneKey = (typeof MILESTONES)[number]["key"];

type Step = { key: string; label: string; owner: Role };

export function milestonesForMode(mode: Shipment["mode"]): readonly Step[] {
  if (mode === "sea") return MILESTONES;
  const air = mode === "air";
  return [
    MILESTONES[0],
    MILESTONES[1],
    MILESTONES[2],
    air ? { key: "airport_in", label: "Cargo received at airport", owner: "transporter" }
        : { key: "depot_in", label: "Cargo received at dispatch depot", owner: "transporter" },
    MILESTONES[4],
    air ? { key: "awb_issued", label: "Air waybill issued", owner: "forwarder" }
        : { key: "road_waybill_issued", label: "Road waybill issued", owner: "transporter" },
    { key: "loaded", label: air ? "Loaded on aircraft" : "Loaded on truck", owner: air ? "forwarder" : "transporter" },
    MILESTONES[7],
  ];
}

export const DOC_TYPES = [
  "commercial_invoice",
  "packing_list",
  "shipping_bill",
  "bill_of_lading",
  "air_waybill",
  "road_waybill",
  "certificate_of_origin",
  "shipping_instructions",
  "other",
] as const;
export const DocType = z.enum(DOC_TYPES);
export type DocType = z.infer<typeof DocType>;
export const DOC_LABEL: Record<DocType, string> = {
  commercial_invoice: "Commercial invoice",
  packing_list: "Packing list",
  shipping_bill: "Shipping bill",
  bill_of_lading: "Bill of lading",
  air_waybill: "Air waybill",
  road_waybill: "Road waybill",
  certificate_of_origin: "Certificate of origin",
  shipping_instructions: "Shipping instructions",
  other: "Other",
};

/** Fields the Document Auditor extracts and compares (AG-04). */
export const EXTRACTED_FIELDS = [
  "consignee",
  "hs_code",
  "gross_weight_kg",
  "net_weight_kg",
  "package_count",
  "incoterm",
  "invoice_value",
] as const;
export type ExtractedFieldKey = (typeof EXTRACTED_FIELDS)[number];
export const ExtractedFields = z.object({
  consignee: z.string().nullable().optional(),
  hs_code: z.string().nullable().optional(),
  gross_weight_kg: z.number().nullable().optional(),
  net_weight_kg: z.number().nullable().optional(),
  package_count: z.number().nullable().optional(),
  incoterm: z.string().nullable().optional(),
  invoice_value: z.number().nullable().optional(),
});
export type ExtractedFields = z.infer<typeof ExtractedFields>;

const id = z.string().min(1);
const date = z.coerce.date();

export const User = z.object({
  _id: id,
  name: z.string(),
  email: z.string().email(),
  phone: z.string().optional(),
  org: z.string(),
  role: Role, // default role; per-shipment role lives on shipment_members
  supabaseId: z.string().optional(),
  /** Google account subject, set the first time the user continues with Google. */
  googleSub: z.string().optional(),
  createdAt: date,
});
export type User = z.infer<typeof User>;

export const HealthBand = z.enum(["green", "amber", "red"]);
export type HealthBand = z.infer<typeof HealthBand>;

export const Health = z.object({
  score: z.number(),
  band: HealthBand,
  reasons: z.array(z.string()),
  suggestedAction: z.string().nullable(),
  updatedAt: date,
});
export type Health = z.infer<typeof Health>;

export const Shipment = z.object({
  _id: id,
  code: z.string().regex(/^SHP-\d{4}-\d{4}$/),
  title: z.string(),
  origin: z.string(),
  destination: z.string(),
  mode: z.enum(["sea", "air", "road"]),
  incoterm: z.string(),
  cargo: z.string(),
  etd: date, // estimated departure (vessel sailing)
  cutoff: date, // port gate-in / documentation cutoff
  status: z.enum(["active", "closed"]),
  roomRevision: z.string().optional(),
  invoiceValue: z.number().nullable(), // NFR-07 restricted
  freightRate: z.number().nullable(), // NFR-07 restricted
  currency: z.string(),
  health: Health,
  createdBy: id,
  createdAt: date,
  updatedAt: date,
});
export type Shipment = z.infer<typeof Shipment>;

export const ShipmentMember = z.object({
  _id: id,
  shipmentId: id,
  userId: id,
  role: Role,
  addedBy: id,
  createdAt: date,
});
export type ShipmentMember = z.infer<typeof ShipmentMember>;

export const MagicLink = z.object({
  _id: id,
  tokenHash: z.string(), // sha256 of the raw token; raw token is never stored
  shipmentId: id,
  userId: id,
  role: Role,
  expiresAt: date, // 72 h after issue (FR-04)
  usedAt: date.nullable(),
  createdBy: id,
  createdAt: date,
});
export type MagicLink = z.infer<typeof MagicLink>;

export const DocumentRec = z.object({
  _id: id,
  shipmentId: id,
  type: DocType,
  name: z.string(),
  currentVersion: z.number().int(),
  uploadedBy: id,
  createdAt: date,
  updatedAt: date,
});
export type DocumentRec = z.infer<typeof DocumentRec>;

export const DocumentVersion = z.object({
  _id: id,
  documentId: id,
  shipmentId: id,
  version: z.number().int(),
  storageKey: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  size: z.number(),
  extracted_fields: ExtractedFields.nullable(),
  extraction_confidence: z.record(z.string(), z.number()).nullable(),
  extraction_status: z.enum(["pending", "done", "needs_review", "failed"]),
  /** What the reader judged the file to be; differs from the document's type when it was uploaded under the wrong one. */
  detected_type: DocType.nullable().optional(),
  /** When the current read started, and how many reads were started; used to recover reads cut off by a restart. */
  readStartedAt: date.optional(),
  readAttempts: z.number().int().optional(),
  approval: z.object({
    status: z.enum(["pending", "approved", "rejected"]),
    by: id.nullable(),
    at: date.nullable(),
    note: z.string().nullable(),
  }),
  uploadedBy: id,
  createdAt: date,
});
export type DocumentVersion = z.infer<typeof DocumentVersion>;

export const Milestone = z.object({
  _id: id,
  shipmentId: id,
  key: z.string(),
  label: z.string(),
  order: z.number().int(),
  ownerRole: Role,
  status: z.enum(["pending", "done"]),
  dueAt: date.nullable(),
  doneAt: date.nullable(),
  doneBy: id.nullable(),
  note: z.string().nullable(),
});
export type Milestone = z.infer<typeof Milestone>;

export const Task = z.object({
  _id: id,
  shipmentId: id,
  title: z.string(),
  assigneeRole: Role,
  assigneeId: id.nullable(),
  /** The milestone this task leads to; completing that milestone closes the task. */
  milestoneKey: z.string().nullable().optional(),
  /** The record this task is about (e.g. a document version to review); acting on it closes the task. */
  refId: z.string().nullable().optional(),
  dueAt: date.nullable(),
  status: z.enum(["open", "done"]),
  nudge_count: z.number().int(),
  lastNudgedAt: date.nullable(),
  escalatedAt: date.nullable(),
  createdBy: z.string(), // user id or "agent:coordinator"
  createdAt: date,
  acknowledgedBy: id.optional(),
  acknowledgedAt: date.optional(),
  completedAt: date.nullable(),
});
export type Task = z.infer<typeof Task>;

export const ProposedChange = z.object({
  collection: z.literal("shipments"),
  field: z.string(),
  from: z.unknown(),
  to: z.unknown(),
  status: z.enum(["pending", "approved", "rejected"]),
  decidedBy: id.nullable(),
});
export type ProposedChange = z.infer<typeof ProposedChange>;

export const Issue = z.object({
  _id: id,
  shipmentId: id,
  kind: z.enum(["document_mismatch", "risk", "escalation", "other"]),
  severity: z.enum(["low", "medium", "high"]),
  title: z.string(),
  detail: z.string(),
  status: z.enum(["open", "resolved"]),
  dedupeKey: z.string().optional(),
  source: z.string(), // "agent:auditor" or a user id
  /** AG-09: an agent may only *propose* a data change; the exporter approves it. */
  proposedChange: ProposedChange.nullable(),
  refs: z.array(z.string()),
  /** For document mismatches: which extracted field disagrees (lets the Auditor close it when fixed). */
  field: z.string().nullable().optional(),
  /** For document mismatches: the document compared with the invoice. Missing on older issues, which mean the packing list. */
  against: z.enum(["packing_list", "shipping_bill", "bill_of_lading", "shipping_instructions", "air_waybill", "road_waybill"]).nullable().optional(),
  createdAt: date,
  resolvedAt: date.nullable(),
  resolvedBy: id.nullable(),
});
export type Issue = z.infer<typeof Issue>;

export const Message = z.object({
  _id: id,
  shipmentId: id,
  author: z.object({
    type: z.enum(["user", "agent", "system"]),
    id: z.string(),
    name: z.string(),
    role: z.string().nullable(),
  }),
  body: z.string(),
  createdAt: date,
});
export type Message = z.infer<typeof Message>;

export const AuditEvent = z.object({
  _id: id,
  shipmentId: id.nullable(),
  actor: z.object({ type: z.enum(["user", "agent", "system"]), id: z.string(), name: z.string() }),
  action: z.string(), // e.g. "milestone.done", "document.uploaded", "agent.nudge"
  detail: z.record(z.string(), z.unknown()),
  at: date,
});
export type AuditEvent = z.infer<typeof AuditEvent>;

export const Quote = z.object({
  _id: id,
  shipmentId: id,
  provider: z.string(),
  amount: z.number(),
  currency: z.string(),
  serviceRequestId: id.optional(),
  // Older marketplace offers have no structured transit time or expiry.
  transitDays: z.number().int().nullable(),
  validUntil: date.nullable(),
  /** open -> accepted (one per shipment) or declined. Amounts are freight data (NFR-07). */
  status: z.enum(["open", "accepted", "declined"]),
  note: z.string().nullable(),
  decidedAt: date.nullable(),
  createdBy: id,
  createdAt: date,
});
export type Quote = z.infer<typeof Quote>;

export const OutboxEmail = z.object({
  _id: id,
  to: z.string(),
  subject: z.string(),
  text: z.string(),
  html: z.string().nullable(),
  provider: z.enum(["outbox", "resend"]),
  status: z.enum(["queued", "sent", "failed"]),
  error: z.string().nullable(),
  createdAt: date,
});
export type OutboxEmail = z.infer<typeof OutboxEmail>;

/**
 * Password credentials live in their own collection, keyed by userId, so a
 * `users` row sent to the browser can never carry a hash.
 */
export const Credential = z.object({
  _id: id, // = userId
  passwordHash: z.string(), // scrypt$N$r$p$salt$hash
  passwordChangedAt: date,
  sessionVersion: z.number().int(), // bump to revoke every existing session
  failedCount: z.number().int(),
  lockedUntil: date.nullable(),
  lastLoginAt: date.nullable(),
});
export type Credential = z.infer<typeof Credential>;

/**
 * Share code for a shipment chat room. Anyone signed in who enters a live code
 * joins the room as a chat-only guest (see lib/room-codes.ts). One live code per
 * shipment; rotating or revoking sets revokedAt on the old one.
 */
export const RoomCode = z.object({
  _id: id,
  shipmentId: id,
  code: z.string().regex(/^[2-9A-HJ-NP-Z]{6}$/),
  createdBy: id,
  createdAt: date,
  expiresAt: date,
  revokedAt: date.nullable(),
  uses: z.number().int(),
});
export type RoomCode = z.infer<typeof RoomCode>;

/** A chat-only guest of one shipment room. Never a shipment member: requireMember() rejects guests. */
export const RoomGuest = z.object({
  _id: id,
  shipmentId: id,
  userId: id,
  codeId: id,
  joinedAt: date,
  accessRequestedAt: date.optional(),
  removedAt: date.nullable(),
  removedBy: id.nullable(),
});
export type RoomGuest = z.infer<typeof RoomGuest>;

/** Single-use, short-lived tokens (password reset). Only the sha256 is stored. */
export const AuthToken = z.object({
  _id: id,
  purpose: z.enum(["password_reset"]),
  tokenHash: z.string(),
  userId: id,
  expiresAt: date, // TTL index deletes the row after this
  usedAt: date.nullable(),
  createdAt: date,
  requestIp: z.string(),
});
export type AuthToken = z.infer<typeof AuthToken>;

/** In-app notifications (the bell). Text is redacted for the recipient's role before it is stored. */
export const NOTIFICATION_KINDS = ["nudge", "escalation", "issue", "document", "turn", "milestone", "mention", "quote", "invite", "task", "service"] as const;
export const Notification = z.object({
  _id: id,
  userId: id,
  shipmentId: id.nullable(),
  kind: z.enum(NOTIFICATION_KINDS),
  title: z.string(),
  body: z.string(),
  href: z.string(),
  readAt: date.nullable(),
  createdAt: date,
});
export type Notification = z.infer<typeof Notification>;

/** Fixed-window counters for login / forgot-password throttling. */
export type RateLimit = { _id: string; count: number; expireAt: Date };

/** Actor = whoever performs a write; used by audit() and realtime. */
export type Actor = { type: "user" | "agent" | "system"; id: string; name: string };
