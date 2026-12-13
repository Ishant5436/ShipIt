import { DOC_LABEL, DOC_TYPES, ROLE_LABEL, type DocType, type DocumentRec, type DocumentVersion, type Issue, type Role } from "./types";

/**
 * Who does what, and in which order: the per-actor flow rules.
 * Pure module (no database, no Next), shared by ops (enforcement), the room
 * and dashboard (guidance) and the unit tests, so UI and API never disagree.
 *
 *   exporter    creates the shipment, invites partners, uploads invoice /
 *               packing list / certificate of origin, approves documents and
 *               agent-proposed changes, closes the shipment
 *   forwarder   confirms booking, uploads the bill of lading, marks loaded and BL issued
 *   cha         uploads the shipping bill, marks customs cleared
 *   transporter marks cargo picked up and gate-in at port
 *   admin       oversees every shipment and can act for anyone
 */

/** Which roles may upload each document type. "other" is open to everyone. */
export const DOC_UPLOADERS: Record<DocType, readonly Role[]> = {
  commercial_invoice: ["exporter"],
  packing_list: ["exporter"],
  certificate_of_origin: ["exporter"],
  shipping_bill: ["cha"],
  bill_of_lading: ["forwarder", "shipping_line"],
  air_waybill: ["forwarder"],
  road_waybill: ["transporter"],
  shipping_instructions: ["exporter", "forwarder", "shipping_line"],
  other: ["exporter", "forwarder", "cha", "transporter", "shipping_line", "warehouse"],
};

/* Reading a document again ------------------------------------------ */

/** A read with no result after this long can be started again by hand. */
export const MANUAL_REREAD_AFTER_MS = 2 * 60 * 1000;
/** A read with no result after this long was cut off (a restart); the agents start it again. */
export const STALE_READ_AFTER_MS = 10 * 60 * 1000;
/** Reads started for one version before it is marked failed and handed to a person. */
export const MAX_READ_ATTEMPTS = 3;

type ReadState = { extraction_status: string; readStartedAt?: Date | null; createdAt: Date };

/** When the current read started (older versions only have createdAt). */
export const readStartedAt = (v: ReadState): Date => v.readStartedAt ?? v.createdAt;

/**
 * Whether a version may be read again by hand: a read that needs review or
 * failed, or one still "pending" well past any real read time. A version whose
 * fields were read or confirmed is corrected with Edit fields instead.
 */
export function rereadAllowed(v: ReadState, now: Date): boolean {
  if (v.extraction_status === "needs_review" || v.extraction_status === "failed") return true;
  return v.extraction_status === "pending" && now.getTime() - readStartedAt(v).getTime() >= MANUAL_REREAD_AFTER_MS;
}

/** The exporter (or admin) and the role that uploads this type may ask for a read again. */
export const canAskReread = (role: Role, type: DocType): boolean =>
  role === "exporter" || role === "admin" || (type !== "other" && canUpload(role, type));

/**
 * The reader's judgement of the file's type differs from the type it was
 * uploaded as ("other" on either side is never a mismatch).
 */
export function wrongType(uploadedAs: DocType, detected: DocType | null | undefined): detected is DocType {
  return !!detected && detected !== "other" && uploadedAs !== "other" && detected !== uploadedAs;
}

export function canUpload(role: Role, type: DocType): boolean {
  return role === "admin" || DOC_UPLOADERS[type].includes(role);
}

export function uploadableTypes(role: Role): DocType[] {
  return DOC_TYPES.filter((t) => canUpload(role, t));
}

/** A milestone cannot be marked done until this document is on file. */
export const MILESTONE_DOC_GATES: Partial<Record<string, DocType>> = {
  customs_cleared: "shipping_bill",
  bl_issued: "bill_of_lading",
  awb_issued: "air_waybill",
  road_waybill_issued: "road_waybill",
};

/** Documents the exporter is expected to provide on every shipment. */
export const EXPORTER_REQUIRED_DOCS: DocType[] = ["commercial_invoice", "packing_list"];

export type FlowMilestone = { key: string; label: string; order: number; ownerRole: Role; status: "pending" | "done" };

export function nextPendingMilestone<M extends FlowMilestone>(milestones: M[]): M | null {
  return [...milestones].sort((a, b) => a.order - b.order).find((m) => m.status === "pending") ?? null;
}

type DocumentGateState = {
  rejectedDocTypes?: readonly DocType[];
  /** Any open document mismatch: blocks customs clearance. */
  hasOpenMismatch?: boolean;
  /** Open mismatch for the transport document required at this step. */
  hasOpenTransportMismatch?: boolean;
};
type DocumentBlocker = { kind: "mismatch" | "transport_mismatch" } | { kind: "missing" | "rejected"; type: DocType };

export function typesWithRejectedCurrentVersion(
  documents: readonly Pick<DocumentRec, "_id" | "type" | "currentVersion">[],
  versions: readonly Pick<DocumentVersion, "documentId" | "version" | "approval">[],
): DocType[] {
  const rejected = new Set(versions.filter((v) => v.approval.status === "rejected").map((v) => `${v.documentId}:${v.version}`));
  return documents.filter((d) => rejected.has(`${d._id}:${d.currentVersion}`)).map((d) => d.type);
}

export function needsAuditorRecheck(issue: Pick<Issue, "kind" | "source" | "field">): boolean {
  return issue.kind === "document_mismatch" && issue.source === "agent:auditor" && Boolean(issue.field);
}

function documentBlocker(key: string, docTypesOnFile: readonly DocType[], state: DocumentGateState): DocumentBlocker | null {
  if (key === "customs_cleared" && state.hasOpenMismatch) return { kind: "mismatch" };
  const type = MILESTONE_DOC_GATES[key];
  if (!type) return null;
  if (type !== "shipping_bill" && state.hasOpenTransportMismatch) return { kind: "transport_mismatch" };
  if (!docTypesOnFile.includes(type)) return { kind: "missing", type };
  if (state.rejectedDocTypes?.includes(type)) return { kind: "rejected", type };
  return null;
}

/**
 * Why `role` cannot mark `key` done right now, or null when it can.
 * Rules: milestones go strictly in order; the owner role marks its own
 * milestone, the exporter (or admin) may mark any milestone on someone's
 * behalf; document gates must be satisfied.
 */
export function milestoneBlocker(
  role: Role,
  key: string,
  milestones: FlowMilestone[],
  docTypesOnFile: readonly DocType[],
  state: DocumentGateState = {},
): string | null {
  const m = milestones.find((x) => x.key === key);
  if (!m) return "Unknown milestone";
  if (m.status === "done") return "Already done";
  if (role !== m.ownerRole && role !== "exporter" && role !== "admin") {
    return `Marked by the ${ROLE_LABEL[m.ownerRole]}`;
  }
  const next = nextPendingMilestone(milestones);
  if (next && next.key !== key) return `Waiting for "${next.label}" first`;
  const blocker = documentBlocker(key, docTypesOnFile, state);
  if (blocker?.kind === "mismatch") return "Resolve the document mismatch before clearing customs";
  if (blocker?.kind === "transport_mismatch") return `Resolve the ${DOC_LABEL[MILESTONE_DOC_GATES[key]!].toLowerCase()} mismatch with the invoice first`;
  if (blocker?.kind === "rejected") return `Replace the rejected ${DOC_LABEL[blocker.type]} first`;
  if (blocker?.kind === "missing") return `Needs the ${DOC_LABEL[blocker.type]} uploaded first`;
  return null;
}

/* ------------------------------------------------------------------ */
/* Next actions: "what should I do now?" for each role                 */
/* ------------------------------------------------------------------ */

export type FlowFacts = {
  status: "active" | "closed";
  milestones: FlowMilestone[];
  docTypesOnFile: DocType[];
  rejectedDocTypes?: DocType[];
  pendingApprovals: number;
  tasks: Array<{ id: string; title: string; assigneeRole: Role; assigneeId?: string | null; status: "open" | "done"; dueAt: Date | null; milestoneKey?: string | null }>;
  issues: Array<{ id: string; title: string; severity: "low" | "medium" | "high"; status: "open" | "resolved"; kind: string; proposalPending: boolean; needsAuditorRecheck?: boolean; against?: string | null }>;
  memberRoles: Role[];
  /** Freight quotes (status only; amounts never enter flow guidance). */
  quotes?: Array<{ status: "open" | "accepted" | "declined"; validUntil: Date | null }>;
  now: Date;
};

export type FlowSection = "timeline" | "documents" | "tasks" | "chat" | "partners" | "activity" | "quotes";

export type NextAction = {
  kind: "milestone" | "upload" | "task" | "approve" | "change" | "issue" | "invite" | "quote" | "wait" | "done";
  title: string;
  detail: string;
  section: FlowSection;
  urgent: boolean;
  ref?: string;
};

const PARTNER_ROLES: Role[] = ["forwarder", "cha", "transporter"];
const MAX_ACTIONS = 4;

export function nextActions(role: Role, f: FlowFacts, viewerId?: string): NextAction[] {
  if (f.status === "closed") {
    return [{ kind: "done", title: "Shipment closed", detail: "Every milestone is done. Nothing left to do here.", section: "timeline", urgent: false }];
  }
  const out: NextAction[] = [];
  const boss = role === "exporter" || role === "admin";
  const next = nextPendingMilestone(f.milestones);
  const openMismatches = f.issues.filter((i) => i.status === "open" && i.kind === "document_mismatch");
  const mismatch = openMismatches[0];
  const gate = next && MILESTONE_DOC_GATES[next.key];
  const transportMismatch = gate && openMismatches.find(i => i.against === gate);

  // Shipment-level decisions only the exporter can take come first.
  if (boss) {
    for (const i of f.issues.filter((x) => x.status === "open" && x.proposalPending)) {
      out.push({ kind: "change", title: "Decide on a proposed change", detail: i.title, section: "tasks", urgent: true, ref: i.id });
    }
    for (const i of openMismatches) {
      out.push({
        kind: "issue",
        title: "Fix the document mismatch",
        detail: `${i.title}. ${i.needsAuditorRecheck ? "Upload the corrected document and confirm its fields for the Auditor to recheck." : "Upload a corrected document, then resolve the issue."}`,
        section: "documents",
        urgent: i.severity === "high",
        ref: i.id,
      });
    }
  }

  // A task that exists only to get my next milestone done is folded into
  // that milestone action below, so the same work is not listed twice.
  const myNextKey = next && next.ownerRole === role ? next.key : null;
  const assigned = f.tasks.filter(t => t.status === "open" && t.assigneeRole === role &&
    (!t.assigneeId || t.assigneeId === viewerId));
  const linked = assigned.find(t => myNextKey !== null && t.milestoneKey === myNextKey);

  // My own open tasks, overdue first.
  const mine = assigned
    .filter(t => t !== linked)
    .sort((a, b) => (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity));
  for (const t of mine) {
    const overdue = t.dueAt !== null && t.dueAt < f.now;
    out.push({
      kind: "task",
      title: t.title,
      detail: overdue ? "Overdue. Complete it or tell the room what is blocking you." : "Assigned to you.",
      section: "tasks",
      urgent: overdue,
      ref: t.id,
    });
  }

  // The next milestone, if it is mine (owner), with its document gate.
  if (next && next.ownerRole === role) {
    const blocker = documentBlocker(next.key, f.docTypesOnFile, {
      rejectedDocTypes: f.rejectedDocTypes,
      hasOpenMismatch: Boolean(mismatch),
      hasOpenTransportMismatch: Boolean(transportMismatch),
    });
    if (blocker?.kind === "mismatch") {
      out.unshift({ kind: "issue", title: "Hold customs clearance", detail: mismatch.title, section: "documents", urgent: true, ref: mismatch.id });
    } else if (blocker?.kind === "transport_mismatch" && transportMismatch) {
      out.unshift({ kind: "issue", title: `Hold the ${DOC_LABEL[gate!].toLowerCase()}`, detail: transportMismatch.title, section: "documents", urgent: true, ref: transportMismatch.id });
    } else if (blocker && "type" in blocker) {
      out.push({
        kind: "upload",
        title: blocker.kind === "rejected" ? `Replace the rejected ${DOC_LABEL[blocker.type]}` : `Upload the ${DOC_LABEL[blocker.type]}`,
        detail: `"${next.label}" can be marked done once it is on file.`,
        section: "documents",
        urgent: true,
      });
    } else {
      const late = linked?.dueAt != null && linked.dueAt < f.now;
      out.push({
        kind: "milestone",
        title: `Mark "${next.label}" done`,
        detail: linked
          ? `${linked.title}${late ? " is overdue" : ""}. Marking the milestone also closes that task.`
          : "You are the next step on this shipment.",
        section: "timeline",
        urgent: true,
        ref: next.key,
      });
    }
  }

  if (boss) {
    const missing = PARTNER_ROLES.filter((r) => !f.memberRoles.includes(r));
    if (missing.length) {
      out.push({
        kind: "invite",
        title: "Invite your partners",
        detail: `No ${missing.map((r) => ROLE_LABEL[r]).join(", ")} yet. Each gets a 72-hour magic link.`,
        section: "partners",
        urgent: false,
      });
    }
    for (const d of EXPORTER_REQUIRED_DOCS.filter((t) => !f.docTypesOnFile.includes(t))) {
      out.push({ kind: "upload", title: `Upload the ${DOC_LABEL[d]}`, detail: "Partners and the Document Auditor need it.", section: "documents", urgent: false });
    }
    if (f.pendingApprovals > 0) {
      out.push({
        kind: "approve",
        title: `Review ${f.pendingApprovals} document${f.pendingApprovals === 1 ? "" : "s"}`,
        detail: "Approve or reject so partners know which version to use.",
        section: "documents",
        urgent: false,
      });
    }
  }

  // Freight quotes run while "Booking confirmed" is still pending.
  const bookingPending = f.milestones.some((m) => m.key === "booking_confirmed" && m.status === "pending");
  if (bookingPending && f.quotes) {
    const live = f.quotes.filter((q) => q.status === "open" && q.validUntil && q.validUntil > f.now);
    const accepted = f.quotes.some((q) => q.status === "accepted");
    if (boss && !accepted && live.length > 0) {
      out.push({
        kind: "quote",
        title: `Choose a freight quote (${live.length} open)`,
        detail: "Accepting one sets the freight rate; the forwarder can then confirm the booking.",
        section: "quotes",
        urgent: false,
      });
    }
    if (role === "forwarder" && !accepted && live.length === 0) {
      out.push({ kind: "quote", title: "Send the exporter a freight quote", detail: "Price, transit time and validity.", section: "quotes", urgent: false });
    }
  }

  if (role === "cha" && mismatch && next?.key !== "customs_cleared") {
    out.push({ kind: "issue", title: "Review the document mismatch", detail: mismatch.title, section: "documents", urgent: false, ref: mismatch.id });
  }

  if (out.length === 0) {
    out.push({
      kind: "wait",
      title: "Nothing for you right now",
      detail: next ? `Next up: "${next.label}" by the ${ROLE_LABEL[next.ownerRole]}. You will be notified here.` : "All milestones are done.",
      section: "timeline",
      urgent: false,
    });
  }

  // Urgent first, keep the order above within each group.
  return out
    .map((a, i) => ({ a, i }))
    .sort((x, y) => Number(y.a.urgent) - Number(x.a.urgent) || x.i - y.i)
    .slice(0, MAX_ACTIONS)
    .map((x) => x.a);
}
