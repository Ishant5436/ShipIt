import { after } from "next/server";
import { publicBaseUrl } from "./public-url";
import { cols, newId } from "./db";
import { audit } from "./audit";
import { publish } from "./realtime";
import { nextShipmentCode } from "./ids";
import { HttpError, canSee, issueMagicLink, scrubRestricted, type MemberContext } from "./access";
import { sendEmail } from "./email";
import { putObject, storageKeyFor } from "./storage";
import { computeHealth, countCurrentPendingApprovals, healthInputFromFacts } from "./health";
import {
  canAskReread,
  canUpload,
  milestoneBlocker,
  MILESTONE_DOC_GATES,
  needsAuditorRecheck,
  rereadAllowed,
  typesWithRejectedCurrentVersion,
} from "./flows";
import { notifyMembers, notifyMentions } from "./notify";
import {
  DOC_LABEL,
  MILESTONES,
  ROLE_LABEL,
  type Actor,
  type DocType,
  type DocumentVersion,
  type ExtractedFields,
  type Health,
  type Issue,
  type Message,
  type Milestone,
  type ProposedChange,
  type Quote,
  type Role,
  type Shipment,
  type Task,
  type User,
} from "./types";

/**
 * The shared write layer. Route handlers (people) and agent tools (AI) both
 * call these functions, so every write gets the same three side effects:
 *   1. an append-only audit event   2. a realtime hint to the room
 *   3. agent dispatch after the response is sent (no change streams needed)
 */

export const userActor = (u: Pick<User, "_id" | "name">): Actor => ({ type: "user", id: u._id, name: u.name });

export type AgentTrigger = {
  kind:
    | "shipment.created"
    | "member.added"
    | "milestone.done"
    | "document.uploaded"
    | "document.decided"
    | "document.reviewed"
    | "document.reread"
    | "quote.posted"
    | "quote.accepted"
    | "task.created"
    | "task.done"
    | "message.posted"
    | "issue.resolved"
    | "tick";
  ref?: string;
  actorId?: string;
};

/**
 * Runs the agents after the current response finishes. Outside a request
 * (seed script, unit tests) `after` is unavailable, so the work runs inline.
 */
export function dispatch(shipmentId: string, trigger: AgentTrigger) {
  // The seed script runs agents itself, awaiting them before it disconnects.
  if (process.env.SHIPIT_DISPATCH === "off") return;
  const run = async () => {
    const { runAgents } = await import("@/agents");
    await runAgents(shipmentId, trigger);
  };
  try {
    after(() => run().catch((e: unknown) => console.error("agent dispatch failed", e)));
  } catch {
    void run().catch((e: unknown) => console.error("agent dispatch failed", e));
  }
}

async function touch(shipmentId: string) {
  const { shipments } = await cols();
  await shipments.updateOne({ _id: shipmentId }, { $set: { updatedAt: new Date() } });
}

/* ------------------------------------------------------------------ */
/* Shipments and members                                               */
/* ------------------------------------------------------------------ */

export type CreateShipmentInput = {
  title: string;
  origin: string;
  destination: string;
  mode: Shipment["mode"];
  incoterm: string;
  cargo: string;
  etd: Date;
  cutoff: Date;
  invoiceValue: number | null;
  freightRate: number | null;
  currency: string;
};

export async function createShipment(creator: User, input: CreateShipmentInput, opts: { code?: string; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const c = await cols();
  const code = opts.code ?? (await nextShipmentCode(now));
  const initial = computeHealth({
    now,
    cutoff: input.cutoff,
    nextMilestoneLabel: MILESTONES[1].label,
    nextMilestoneDueAt: null,
    overdueTasks: 0,
    escalatedTasks: 0,
    openIssuesHigh: 0,
    openIssuesOther: 0,
    pendingApprovals: 0,
    customsCleared: false,
  });
  const shipment: Shipment = {
    _id: newId(),
    code,
    ...input,
    status: "active",
    health: { ...initial, updatedAt: now },
    createdBy: creator._id,
    createdAt: now,
    updatedAt: now,
  };
  await c.shipments.insertOne(shipment);
  await c.members.insertOne({
    _id: newId(),
    shipmentId: shipment._id,
    userId: creator._id,
    role: "exporter",
    addedBy: creator._id,
    createdAt: now,
  });
  const milestones: Milestone[] = MILESTONES.map((m, order) => ({
    _id: newId(),
    shipmentId: shipment._id,
    key: m.key,
    label: m.label,
    order,
    ownerRole: m.owner,
    status: order === 0 ? "done" : "pending",
    dueAt: null,
    doneAt: order === 0 ? now : null,
    doneBy: order === 0 ? creator._id : null,
    note: null,
  }));
  await c.milestones.insertMany(milestones);
  await audit(shipment._id, userActor(creator), "shipment.created", { code });
  await publish(shipment._id, "shipment.created");
  dispatch(shipment._id, { kind: "shipment.created", actorId: creator._id });
  return shipment;
}

/** FR-03/FR-04: invite a partner by email; they get a 72 h magic link. */
export async function invitePartner(
  ctx: MemberContext,
  input: { email: string; name: string; org: string; role: Exclude<Role, "admin" | "exporter"> },
  /** The address the exporter is using ShipIt from, so the link opens on the partner's device. */
  viewerOrigin?: string | null,
) {
  const c = await cols();
  const email = input.email.trim().toLowerCase();
  const now = new Date();
  await c.users.updateOne(
    { email },
    { $setOnInsert: { _id: newId(), email, name: input.name, org: input.org, role: input.role, createdAt: now } },
    { upsert: true },
  );
  const partner = await c.users.findOne({ email });
  if (!partner) throw new HttpError(500, "Could not create partner");
  if (partner.role === "admin") throw new HttpError(409, "That email belongs to a ShipIt admin");
  // The unique shipment/user key and insert-only role make concurrent invites
  // safe. A fresh link can be issued to an existing member with the same role.
  const membership = await c.members.findOneAndUpdate(
    { shipmentId: ctx.shipment._id, userId: partner._id },
    { $setOnInsert: { _id: newId(), role: input.role, addedBy: ctx.user._id, createdAt: now } },
    { upsert: true, returnDocument: "after" },
  );
  if (!membership) throw new HttpError(500, "Could not add partner");
  if (membership.role !== input.role) {
    throw new HttpError(409, partner.name + " is already on this shipment as " + ROLE_LABEL[membership.role]);
  }
  const { url, link } = await issueMagicLink({
    shipmentId: ctx.shipment._id,
    userId: partner._id,
    role: input.role,
    createdBy: ctx.user._id,
    baseUrl: publicBaseUrl(viewerOrigin),
  });
  const mail = await sendEmail({
    to: email,
    subject: `${ctx.user.name} invited you to shipment ${ctx.shipment.code}`,
    text:
      `Hi ${partner.name},\n\n${ctx.user.name} (${ctx.user.org}) added you as ${ROLE_LABEL[input.role]} on ` +
      `${ctx.shipment.code}: ${ctx.shipment.title}.\n\nOpen the shipment (no password needed, link valid 72 hours):\n${url}\n`,
  });
  await audit(ctx.shipment._id, userActor(ctx.user), "member.invited", { userId: partner._id, role: input.role, email });
  await notifyMembers(ctx.shipment._id, { userIds: [partner._id] }, {
    kind: "invite",
    title: `You were added to ${ctx.shipment.code}`,
    body: `${ctx.user.name} added you as ${ROLE_LABEL[input.role]} on ${ctx.shipment.title}.`,
  });
  await publish(ctx.shipment._id, "member.added", partner._id);
  dispatch(ctx.shipment._id, { kind: "member.added", ref: partner._id, actorId: ctx.user._id });
  const delivery = mail.provider === "outbox" ? "link_only" : mail.status === "sent" ? "sent" : "failed";
  return { partner, url, expiresAt: link.expiresAt, delivery } as const;
}

/* ------------------------------------------------------------------ */
/* Milestones (FR-07/08). Only people complete milestones (AG-09).      */
/* ------------------------------------------------------------------ */

export async function completeMilestone(ctx: MemberContext, key: string, note: string | null) {
  const c = await cols();
  const shipmentId = ctx.shipment._id;
  const all = await c.milestones.find({ shipmentId }).toArray();
  const m = all.find((milestone) => milestone.key === key);
  if (!m) throw new HttpError(404, "Unknown milestone");
  if (m.status === "done") throw new HttpError(409, "Already done");
  // Order, ownership and document gates come from lib/flows (shared with the UI).
  const gate = MILESTONE_DOC_GATES[key];
  const [docs, rejectedVersions, mismatch, blMismatch] = await Promise.all([
    gate ? c.documents.find({ shipmentId, type: gate }, { projection: { type: 1, currentVersion: 1 } }).toArray() : [],
    gate ? c.versions.find({ shipmentId, "approval.status": "rejected" }, { projection: { documentId: 1, version: 1, "approval.status": 1 } }).toArray() : [],
    key === "customs_cleared" ? c.issues.findOne({ shipmentId, status: "open", kind: "document_mismatch" }, { projection: { _id: 1 } }) : null,
    key === "bl_issued"
      ? c.issues.findOne({ shipmentId, status: "open", kind: "document_mismatch", against: "bill_of_lading" }, { projection: { _id: 1 } })
      : null,
  ]);
  const blocker = milestoneBlocker(ctx.role, key, all, docs.map((d) => d.type), {
    rejectedDocTypes: typesWithRejectedCurrentVersion(docs, rejectedVersions),
    hasOpenMismatch: mismatch !== null,
    hasOpenBlMismatch: blMismatch !== null,
  });
  if (blocker) {
    const notTheirs = ctx.role !== m.ownerRole && ctx.role !== "exporter" && ctx.role !== "admin";
    throw new HttpError(notTheirs ? 403 : 409, blocker);
  }
  const now = new Date();
  const res = await c.milestones.updateOne(
    { _id: m._id, status: "pending" },
    { $set: { status: "done", doneAt: now, doneBy: ctx.user._id, note } },
  );
  // Two taps at once: only the request that flipped the status carries on.
  if (res.modifiedCount === 0) throw new HttpError(409, "Already done");
  // Tasks that existed only to get this milestone done are finished with it.
  const closed = await c.tasks.updateMany(
    { shipmentId: ctx.shipment._id, milestoneKey: key, status: "open" },
    { $set: { status: "done", completedAt: now } },
  );
  if (closed.modifiedCount > 0) {
    await audit(ctx.shipment._id, userActor(ctx.user), "task.auto_closed", { milestone: key, count: closed.modifiedCount });
  }
  if (key === "closed") await c.shipments.updateOne({ _id: ctx.shipment._id }, { $set: { status: "closed" } });
  await touch(ctx.shipment._id);
  await audit(ctx.shipment._id, userActor(ctx.user), "milestone.done", { key, label: m.label, note, role: ctx.role });
  const nextM = all.filter((x) => x.status === "pending" && x.key !== key).sort((a, b) => a.order - b.order)[0];
  if (nextM) {
    await notifyMembers(ctx.shipment._id, { roles: [nextM.ownerRole] }, {
      kind: "turn",
      title: `Your turn on ${ctx.shipment.code}: ${nextM.label}`,
      body: `"${m.label}" was marked done by ${ctx.user.name}.`,
    }, ctx.user._id);
  }
  if (ctx.role !== "exporter" && nextM?.ownerRole !== "exporter") {
    await notifyMembers(ctx.shipment._id, { roles: ["exporter"] }, {
      kind: "milestone",
      title: `${ctx.shipment.code}: ${m.label}`,
      body: `${ctx.user.name} marked "${m.label}" done${note ? `: ${note}` : "."}`,
    }, ctx.user._id);
  }
  await publish(ctx.shipment._id, "milestone.done", key);
  dispatch(ctx.shipment._id, { kind: "milestone.done", ref: key, actorId: ctx.user._id });
  return { ...m, status: "done" as const, doneAt: now, doneBy: ctx.user._id, note };
}

/* ------------------------------------------------------------------ */
/* Documents with versions (FR-09/10)                                  */
/* ------------------------------------------------------------------ */

export async function uploadDocument(
  ctx: MemberContext,
  input: {
    type: DocType;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
    extracted?: ExtractedFields | null; // seed data only; normally the Auditor extracts
  },
) {
  if (!canUpload(ctx.role, input.type)) {
    throw new HttpError(403, `The ${ROLE_LABEL[ctx.role]} cannot upload a ${DOC_LABEL[input.type]}`);
  }
  const c = await cols();
  const now = new Date();
  const versionId = newId();
  const storageKey = storageKeyFor(ctx.shipment._id, versionId, input.fileName);
  await putObject(storageKey, input.bytes, input.mimeType);
  // Take the next version number atomically: two uploads at the same moment get
  // v2 and v3, never v2 twice. The first upload of a type creates the document.
  const takeVersion = () =>
    c.documents.findOneAndUpdate(
      { shipmentId: ctx.shipment._id, type: input.type },
      {
        $inc: { currentVersion: 1 },
        $set: { name: input.fileName, updatedAt: now },
        $setOnInsert: { _id: newId(), shipmentId: ctx.shipment._id, type: input.type, uploadedBy: ctx.user._id, createdAt: now },
      },
      { upsert: true, returnDocument: "after" },
    );
  // Two first uploads of a type at once: the unique (shipmentId, type) index
  // lets one create the document; the other hits it, and on retry takes v2.
  const doc = await takeVersion().catch((err: unknown) => {
    if ((err as { code?: number }).code === 11000) return takeVersion();
    throw err;
  });
  if (!doc) throw new Error("Could not record the document");
  const version = doc.currentVersion;
  const v: DocumentVersion = {
    _id: versionId,
    documentId: doc._id,
    shipmentId: ctx.shipment._id,
    version,
    storageKey,
    fileName: input.fileName,
    mimeType: input.mimeType,
    size: input.bytes.byteLength,
    extracted_fields: input.extracted ?? null,
    extraction_confidence: null,
    extraction_status: input.extracted ? "done" : "pending",
    ...(input.extracted ? {} : { readStartedAt: now, readAttempts: 1 }),
    approval: { status: "pending", by: null, at: null, note: null },
    uploadedBy: ctx.user._id,
    createdAt: now,
  };
  await c.versions.insertOne(v);
  await touch(ctx.shipment._id);
  await audit(ctx.shipment._id, userActor(ctx.user), "document.uploaded", {
    documentId: doc._id,
    versionId,
    type: input.type,
    version,
    fileName: input.fileName,
  });
  if (ctx.role !== "exporter") {
    await notifyMembers(ctx.shipment._id, { roles: ["exporter"] }, {
      kind: "document",
      title: `New ${DOC_LABEL[input.type]} on ${ctx.shipment.code}`,
      body: `${ctx.user.name} uploaded v${version} (${input.fileName}). Review and approve it.`,
    }, ctx.user._id);
  }
  await publish(ctx.shipment._id, "document.uploaded", versionId);
  dispatch(ctx.shipment._id, { kind: "document.uploaded", ref: versionId, actorId: ctx.user._id });
  return { document: { ...doc, currentVersion: version }, version: v };
}

/** FR-10: the exporter approves or rejects a document version. */
export async function decideVersion(ctx: MemberContext, versionId: string, decision: "approved" | "rejected", note: string | null) {
  if (ctx.role !== "exporter" && ctx.role !== "admin") throw new HttpError(403, "Only the exporter approves documents");
  const c = await cols();
  const v = await c.versions.findOne({ _id: versionId, shipmentId: ctx.shipment._id });
  if (!v) throw new HttpError(404, "Version not found");
  const at = new Date();
  await c.versions.updateOne({ _id: v._id }, { $set: { approval: { status: decision, by: ctx.user._id, at, note } } });
  await audit(ctx.shipment._id, userActor(ctx.user), `document.${decision}`, { versionId, documentId: v.documentId, note });
  if (decision === "rejected") {
    await notifyMembers(ctx.shipment._id, { userIds: [v.uploadedBy] }, {
      kind: "document",
      title: `${v.fileName} was rejected`,
      body: note ? `${ctx.user.name}: ${note}` : `${ctx.user.name} rejected v${v.version}. Upload a corrected version.`,
    }, ctx.user._id);
  }
  await publish(ctx.shipment._id, "document.decided", versionId);
  dispatch(ctx.shipment._id, { kind: "document.decided", ref: versionId, actorId: ctx.user._id });
}

/** Used by the Auditor tool extract_fields. */
export async function saveExtraction(
  shipmentId: string,
  versionId: string,
  actor: Actor,
  fields: ExtractedFields,
  confidence: Record<string, number>,
  status: DocumentVersion["extraction_status"],
  extra: { detected_type?: DocumentVersion["detected_type"] } = {},
) {
  const c = await cols();
  await c.versions.updateOne(
    { _id: versionId, shipmentId },
    { $set: { extracted_fields: fields, extraction_confidence: confidence, extraction_status: status, ...extra } },
  );
  await audit(shipmentId, actor, "document.extracted", { versionId, status });
  await publish(shipmentId, "document.extracted", versionId);
}

/**
 * Starts the read of the latest version again: after "Needs review", a failed
 * read, or a read cut off mid-way (still "Reading file" minutes later). The
 * claim is atomic, so two clicks start one read.
 */
export async function rereadVersion(ctx: MemberContext, versionId: string) {
  const c = await cols();
  const v = await c.versions.findOne({ _id: versionId, shipmentId: ctx.shipment._id });
  if (!v) throw new HttpError(404, "Version not found");
  const doc = await c.documents.findOne({ _id: v.documentId, shipmentId: ctx.shipment._id });
  if (!doc) throw new HttpError(404, "Document not found");
  if (!canAskReread(ctx.role, doc.type)) {
    throw new HttpError(403, `Only the exporter or the role that uploads the ${DOC_LABEL[doc.type]} can have it read again`);
  }
  if (doc.currentVersion !== v.version) throw new HttpError(409, "Only the latest version can be read again");
  const now = new Date();
  if (!rereadAllowed(v, now)) {
    throw new HttpError(
      409,
      v.extraction_status === "done" ? "This file has been read. Use Edit fields to correct it." : "This file is still being read. Try again in a minute.",
    );
  }
  const claimed = await c.versions.updateOne(
    { _id: v._id, extraction_status: v.extraction_status, readStartedAt: v.readStartedAt ?? { $exists: false } },
    {
      $set: { extraction_status: "pending", extracted_fields: null, extraction_confidence: null, detected_type: null, readStartedAt: now },
      $inc: { readAttempts: 1 },
    },
  );
  if (claimed.modifiedCount === 0) throw new HttpError(409, "This file is already being read again");
  await audit(ctx.shipment._id, userActor(ctx.user), "document.reread", { versionId: v._id, type: doc.type, version: v.version });
  await publish(ctx.shipment._id, "document.extracted", v._id);
  dispatch(ctx.shipment._id, { kind: "document.reread", ref: v._id, actorId: ctx.user._id });
}

/**
 * AG-06: a person confirms or corrects the fields read from a document (the
 * path for low-confidence or offline extraction). Saved as "done", closes the
 * linked review task, and wakes the Auditor to compare documents again.
 */
export async function reviewExtraction(ctx: MemberContext, versionId: string, input: ExtractedFields) {
  if (ctx.role !== "exporter" && ctx.role !== "admin") throw new HttpError(403, "Only the exporter can confirm document fields");
  const c = await cols();
  const v = await c.versions.findOne({ _id: versionId, shipmentId: ctx.shipment._id });
  if (!v) throw new HttpError(404, "Version not found");

  const provided = Object.fromEntries(
    Object.entries(input).filter(([k, val]) => val !== undefined && (k !== "invoice_value" || canSee(ctx.role, "invoiceValue"))),
  ) as ExtractedFields;
  const fields: ExtractedFields = { ...(v.extracted_fields ?? {}), ...provided };
  const confidence: Record<string, number> = { ...(v.extraction_confidence ?? {}) };
  for (const k of Object.keys(provided)) confidence[k] = 1;

  const now = new Date();
  await c.versions.updateOne(
    { _id: v._id },
    { $set: { extracted_fields: fields, extraction_confidence: confidence, extraction_status: "done" } },
  );
  await c.tasks.updateMany({ shipmentId: ctx.shipment._id, refId: v._id, status: "open" }, { $set: { status: "done", completedAt: now } });
  // Field names only: values (e.g. invoice value) must not reach the shared activity feed.
  await audit(ctx.shipment._id, userActor(ctx.user), "document.fields_reviewed", { versionId, fields: Object.keys(provided) });
  await publish(ctx.shipment._id, "document.extracted", v._id);
  dispatch(ctx.shipment._id, { kind: "document.reviewed", ref: v._id, actorId: ctx.user._id });
}

/* ------------------------------------------------------------------ */
/* Freight quotes. Amounts are freight data: never put them in audit     */
/* detail, chat or notifications that other roles can read (NFR-07).     */
/* ------------------------------------------------------------------ */

/** Quotes are collected while the booking is still open. */
async function bookingOpen(shipmentId: string) {
  const c = await cols();
  const m = await c.milestones.findOne({ shipmentId, key: "booking_confirmed" }, { projection: { status: 1 } });
  return m?.status === "pending";
}

export async function postQuote(
  ctx: MemberContext,
  input: { provider: string; amount: number; currency: string; transitDays: number; validUntil: Date; note: string | null },
) {
  if (ctx.role !== "forwarder" && ctx.role !== "admin") throw new HttpError(403, "Only the freight forwarder can quote");
  if (!(await bookingOpen(ctx.shipment._id))) throw new HttpError(409, "Booking is already confirmed; quotes are closed");
  if (input.validUntil <= new Date()) throw new HttpError(400, "The quote must be valid for some time");
  const c = await cols();
  const quote: Quote = {
    _id: newId(),
    shipmentId: ctx.shipment._id,
    provider: input.provider,
    amount: input.amount,
    currency: input.currency,
    transitDays: input.transitDays,
    validUntil: input.validUntil,
    status: "open",
    note: input.note,
    decidedAt: null,
    createdBy: ctx.user._id,
    createdAt: new Date(),
  };
  await c.quotes.insertOne(quote);
  await audit(ctx.shipment._id, userActor(ctx.user), "quote.posted", { quoteId: quote._id, provider: quote.provider, transitDays: quote.transitDays });
  // No amount in the notification: the price is shown only inside the Quotes tab.
  await notifyMembers(ctx.shipment._id, { roles: ["exporter"] }, {
    kind: "quote",
    title: `New freight quote on ${ctx.shipment.code}`,
    body: `${quote.provider}, ${quote.transitDays} days transit. Open Quotes to compare.`,
  }, ctx.user._id);
  await publish(ctx.shipment._id, "quote.posted", quote._id);
  dispatch(ctx.shipment._id, { kind: "quote.posted", ref: quote._id, actorId: ctx.user._id });
  return quote;
}

/** The exporter accepts one quote: it becomes the freight rate and the others are declined. */
export async function acceptQuote(ctx: MemberContext, quoteId: string) {
  if (ctx.role !== "exporter" && ctx.role !== "admin") throw new HttpError(403, "Only the exporter accepts quotes");
  const c = await cols();
  const now = new Date();
  if (await c.quotes.findOne({ shipmentId: ctx.shipment._id, status: "accepted" })) {
    throw new HttpError(409, "A quote is already accepted for this shipment");
  }
  // Atomic: only an open, unexpired quote can flip to accepted, once.
  const q = await c.quotes.findOneAndUpdate(
    { _id: quoteId, shipmentId: ctx.shipment._id, status: "open", validUntil: { $gt: now } },
    { $set: { status: "accepted", decidedAt: now } },
    { returnDocument: "after" },
  );
  if (!q) throw new HttpError(409, "This quote is no longer open or has expired");
  await c.quotes.updateMany(
    { shipmentId: ctx.shipment._id, status: "open", _id: { $ne: q._id } },
    { $set: { status: "declined", decidedAt: now } },
  );
  await c.shipments.updateOne({ _id: ctx.shipment._id }, { $set: { freightRate: q.amount, currency: q.currency, updatedAt: now } });
  await audit(ctx.shipment._id, userActor(ctx.user), "quote.accepted", { quoteId: q._id, provider: q.provider, transitDays: q.transitDays });
  await notifyMembers(ctx.shipment._id, { userIds: [q.createdBy] }, {
    kind: "quote",
    title: `Quote accepted on ${ctx.shipment.code}`,
    body: `${ctx.user.name} accepted ${q.provider}. You can confirm the booking.`,
  }, ctx.user._id);
  await publish(ctx.shipment._id, "quote.accepted", q._id);
  dispatch(ctx.shipment._id, { kind: "quote.accepted", ref: q._id, actorId: ctx.user._id });
  return q;
}

/** Agent-side resolve (the Auditor closing a mismatch its documents no longer show). */
export async function resolveIssueByAgent(shipmentId: string, actor: Actor, issueId: string, note: string) {
  const c = await cols();
  const res = await c.issues.updateOne(
    { _id: issueId, shipmentId, status: "open" },
    { $set: { status: "resolved", resolvedAt: new Date(), resolvedBy: actor.id } },
  );
  if (res.modifiedCount === 0) return false;
  await audit(shipmentId, actor, "issue.auto_resolved", { issueId, note });
  await publish(shipmentId, "issue.resolved", issueId);
  return true;
}

/* ------------------------------------------------------------------ */
/* Tasks (FR-12/13)                                                    */
/* ------------------------------------------------------------------ */

export async function createTask(
  shipmentId: string,
  actor: Actor,
  input: {
    title: string;
    assigneeRole: Role;
    assigneeId?: string | null;
    dueAt?: Date | null;
    milestoneKey?: string | null;
    refId?: string | null;
  },
) {
  const c = await cols();
  const task: Task = {
    _id: newId(),
    shipmentId,
    title: input.title,
    assigneeRole: input.assigneeRole,
    assigneeId: input.assigneeId ?? null,
    milestoneKey: input.milestoneKey ?? null,
    refId: input.refId ?? null,
    dueAt: input.dueAt ?? null,
    status: "open",
    nudge_count: 0,
    lastNudgedAt: null,
    escalatedAt: null,
    createdBy: actor.id,
    createdAt: new Date(),
    completedAt: null,
  };
  await c.tasks.insertOne(task);
  await audit(shipmentId, actor, "task.created", { taskId: task._id, title: task.title, assigneeRole: task.assigneeRole });
  if (actor.type === "user") {
    await notifyMembers(
      shipmentId,
      task.assigneeId ? { userIds: [task.assigneeId] } : { roles: [task.assigneeRole] },
      { kind: "task", title: "New shipment task", body: `${actor.name} assigned: ${task.title}` },
      actor.id,
    );
  }
  await publish(shipmentId, "task.created", task._id);
  if (actor.type === "user") dispatch(shipmentId, { kind: "task.created", ref: task._id, actorId: actor.id });
  return task;
}

export async function completeTask(ctx: MemberContext, taskId: string) {
  const c = await cols();
  const t = await c.tasks.findOne({ _id: taskId, shipmentId: ctx.shipment._id });
  if (!t) throw new HttpError(404, "Task not found");
  if (t.status === "done") return t;
  if (ctx.role !== t.assigneeRole && ctx.role !== "exporter" && ctx.role !== "admin") {
    throw new HttpError(403, "Only the assignee or exporter can complete this task");
  }
  const now = new Date();
  await c.tasks.updateOne({ _id: t._id }, { $set: { status: "done", completedAt: now } });
  await audit(ctx.shipment._id, userActor(ctx.user), "task.done", { taskId, title: t.title });
  await publish(ctx.shipment._id, "task.done", taskId);
  dispatch(ctx.shipment._id, { kind: "task.done", ref: taskId, actorId: ctx.user._id });
  return { ...t, status: "done" as const, completedAt: now };
}

/** Coordinator tool send_nudge: increments nudge_count and posts in the room. */
export async function recordNudge(shipmentId: string, actor: Actor, taskId: string, text: string) {
  const c = await cols();
  const now = new Date();
  await c.tasks.updateOne({ _id: taskId, shipmentId }, { $inc: { nudge_count: 1 }, $set: { lastNudgedAt: now } });
  await postMessage(shipmentId, { type: "agent", id: actor.id, name: actor.name, role: null }, text);
  await audit(shipmentId, actor, "agent.nudge", { taskId, text });
  const nudged = await c.tasks.findOne({ _id: taskId, shipmentId }, { projection: { title: 1, assigneeRole: 1 } });
  if (nudged) {
    await notifyMembers(shipmentId, { roles: [nudged.assigneeRole] }, { kind: "nudge", title: `Reminder: ${nudged.title}`, body: text });
  }
}

export async function markEscalated(shipmentId: string, actor: Actor, taskId: string, reason: string) {
  const c = await cols();
  await c.tasks.updateOne({ _id: taskId, shipmentId }, { $set: { escalatedAt: new Date() } });
  await audit(shipmentId, actor, "agent.escalate", { taskId, reason });
  await notifyMembers(shipmentId, { roles: ["exporter"] }, { kind: "escalation", title: "A task was escalated", body: reason });
}

/* ------------------------------------------------------------------ */
/* Messages (FR-14)                                                    */
/* ------------------------------------------------------------------ */

export async function postMessage(shipmentId: string, author: Message["author"], body: string) {
  const c = await cols();
  let text = body.trim().slice(0, 4000);
  if (author.type !== "user") {
    // NFR-07: agent messages go to every partner, so scrub restricted values.
    const s = await c.shipments.findOne({ _id: shipmentId });
    if (s) text = scrubRestricted(text, [s.invoiceValue, s.freightRate]);
  }
  const msg: Message = { _id: newId(), shipmentId, author, body: text, createdAt: new Date() };
  await c.messages.insertOne(msg);
  await publish(shipmentId, "message.posted", msg._id);
  if (author.type === "user") {
    await notifyMentions(shipmentId, author.id, author.name, text);
    dispatch(shipmentId, { kind: "message.posted", ref: msg._id, actorId: author.id });
  }
  return msg;
}

/* ------------------------------------------------------------------ */
/* Issues and agent-proposed changes (FR-15, AG-09)                    */
/* ------------------------------------------------------------------ */

export async function flagIssue(
  shipmentId: string,
  actor: Actor,
  input: Pick<Issue, "kind" | "severity" | "title" | "detail"> & {
    refs?: string[];
    proposedChange?: Omit<ProposedChange, "status" | "decidedBy"> | null;
    dedupeKey?: string;
    field?: string | null;
    against?: Issue["against"];
  },
) {
  const c = await cols();
  // Agents run on every write; do not raise the same open issue twice.
  const existing = await c.issues.findOne({ shipmentId, status: "open", title: input.title });
  if (existing) return existing;
  const issue: Issue = {
    _id: newId(),
    shipmentId,
    kind: input.kind,
    severity: input.severity,
    title: input.title,
    detail: input.detail,
    status: "open",
    source: actor.id,
    proposedChange: input.proposedChange ? { ...input.proposedChange, status: "pending", decidedBy: null } : null,
    refs: input.refs ?? [],
    field: input.field ?? null,
    ...(input.against ? { against: input.against } : {}),
    createdAt: new Date(),
    resolvedAt: null,
    resolvedBy: null,
  };
  await c.issues.insertOne(issue);
  await audit(shipmentId, actor, "issue.flagged", { issueId: issue._id, title: issue.title, severity: issue.severity });
  await notifyMembers(
    shipmentId,
    { roles: issue.kind === "document_mismatch" ? ["exporter", "cha"] : ["exporter"] },
    { kind: "issue", title: `${issue.severity === "high" ? "High: " : ""}${issue.title}`, body: issue.detail.slice(0, 300) },
    actor.type === "user" ? actor.id : null,
  );
  await publish(shipmentId, "issue.flagged", issue._id);
  return issue;
}

export async function resolveIssue(ctx: MemberContext, issueId: string) {
  const c = await cols();
  const issue = await c.issues.findOne({ _id: issueId, shipmentId: ctx.shipment._id });
  if (!issue) throw new HttpError(404, "Issue not found");
  if (issue.status === "resolved") return;
  if (issue.proposedChange?.status === "pending") {
    throw new HttpError(409, "Approve or reject the proposed change first");
  }
  if (needsAuditorRecheck(issue)) {
    throw new HttpError(409, "Confirm the corrected document fields so the Auditor can close this mismatch");
  }
  const result = await c.issues.updateOne(
    { _id: issueId, status: "open" },
    { $set: { status: "resolved", resolvedAt: new Date(), resolvedBy: ctx.user._id } },
  );
  if (result.modifiedCount === 0) return;
  await audit(ctx.shipment._id, userActor(ctx.user), "issue.resolved", { issueId, title: issue.title });
  await publish(ctx.shipment._id, "issue.resolved", issueId);
  dispatch(ctx.shipment._id, { kind: "issue.resolved", ref: issueId, actorId: ctx.user._id });
}

const CHANGEABLE_FIELDS = new Set(["incoterm", "cargo", "etd", "cutoff", "destination"]);

/** AG-09: only the exporter can apply a change an agent proposed. */
export async function decideProposedChange(ctx: MemberContext, issueId: string, approve: boolean) {
  if (ctx.role !== "exporter" && ctx.role !== "admin") throw new HttpError(403, "Only the exporter approves changes");
  const c = await cols();
  const issue = await c.issues.findOne({ _id: issueId, shipmentId: ctx.shipment._id });
  if (!issue?.proposedChange) throw new HttpError(404, "No proposed change");
  if (issue.proposedChange.status !== "pending") throw new HttpError(409, "Already decided");
  const pc = issue.proposedChange;
  if (approve) {
    if (!CHANGEABLE_FIELDS.has(pc.field)) throw new HttpError(400, `Field ${pc.field} cannot be changed this way`);
    await c.shipments.updateOne({ _id: ctx.shipment._id }, { $set: { [pc.field]: pc.to, updatedAt: new Date() } });
  }
  await c.issues.updateOne(
    { _id: issueId },
    {
      $set: {
        "proposedChange.status": approve ? "approved" : "rejected",
        "proposedChange.decidedBy": ctx.user._id,
        status: "resolved",
        resolvedAt: new Date(),
        resolvedBy: ctx.user._id,
      },
    },
  );
  await audit(ctx.shipment._id, userActor(ctx.user), approve ? "change.approved" : "change.rejected", {
    issueId,
    field: pc.field,
    from: pc.from,
    to: pc.to,
  });
  await publish(ctx.shipment._id, "issue.resolved", issueId);
  dispatch(ctx.shipment._id, { kind: "issue.resolved", ref: issueId, actorId: ctx.user._id });
}

/* ------------------------------------------------------------------ */
/* Health (Risk agent tool set_health_score)                           */
/* ------------------------------------------------------------------ */

export async function setHealth(shipmentId: string, actor: Actor, health: Omit<Health, "updatedAt">) {
  const c = await cols();
  const prev = await c.shipments.findOne({ _id: shipmentId }, { projection: { health: 1 } });
  await c.shipments.updateOne({ _id: shipmentId }, { $set: { health: { ...health, updatedAt: new Date() } } });
  if (prev?.health.band !== health.band || prev?.health.score !== health.score) {
    await audit(shipmentId, actor, "agent.health", { score: health.score, band: health.band, reasons: health.reasons });
    await publish(shipmentId, "health.updated");
  }
}

/** Gathers the inputs for computeHealth from the database. */
export async function gatherHealthInput(shipmentId: string, now = new Date()) {
  const c = await cols();
  const s = await c.shipments.findOne({ _id: shipmentId });
  if (!s) throw new HttpError(404, "Shipment not found");
  const [milestones, openTasks, openIssues, documents, pendingVersions] = await Promise.all([
    c.milestones.find({ shipmentId }).sort({ order: 1 }).toArray(),
    c.tasks.find({ shipmentId, status: "open" }, { projection: { dueAt: 1, escalatedAt: 1 } }).toArray(),
    c.issues.find({ shipmentId, status: "open" }, { projection: { severity: 1 } }).toArray(),
    c.documents.find({ shipmentId }, { projection: { shipmentId: 1, currentVersion: 1 } }).toArray(),
    c.versions.find({ shipmentId, "approval.status": "pending" }, { projection: { documentId: 1, version: 1 } }).toArray(),
  ]);
  const openIssuesHigh = openIssues.filter((issue) => issue.severity === "high").length;
  return {
    shipment: s,
    input: healthInputFromFacts(s.cutoff, now, {
      milestones,
      openTasks,
      openIssuesHigh,
      openIssuesOther: openIssues.length - openIssuesHigh,
      pendingApprovals: countCurrentPendingApprovals(documents, pendingVersions).get(shipmentId) ?? 0,
    }),
  };
}
