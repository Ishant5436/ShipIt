import { formatCode, liveCode } from "@/lib/room-codes";
import { z } from "zod";
import { cols } from "@/lib/db";
import { HttpError, canSee, redactShipment, redactVersion, makeScrubber, type MemberContext } from "@/lib/access";
import {
  DOC_LABEL,
  DOC_TYPES,
  ROLES,
  ROLE_LABEL,
  type DocType,
  type ExtractedFields,
  type Role,
} from "@/lib/types";
import {
  canAskReread,
  milestoneBlocker,
  needsAuditorRecheck,
  nextActions,
  MILESTONE_DOC_GATES,
  rereadAllowed,
  typesWithRejectedCurrentVersion,
  uploadableTypes,
  wrongType,
  type FlowFacts,
} from "@/lib/flows";
import { estimateEta, greatCircleKm, greatCirclePoints, interpolate, parsePort, routeProgress } from "@/lib/geo";
import { countCurrentPendingApprovals, currentShipmentHealth } from "@/lib/health";

/**
 * Server side of the shipment room (imported by /s/[id]/page.tsx and the
 * GET /api/shipments/[id] route). getRoom() builds ONE plain JSON object with
 * everything the room shows, already redacted for the caller's role (NFR-07):
 * no storageKey, no restricted money values, no raw audit detail. Dates are
 * ISO strings so the server-rendered data and the refetched data are identical.
 */

/* ------------------------------------------------------------------ */
/* Small request helpers shared by the room routes                     */
/* ------------------------------------------------------------------ */

/** Reads a JSON body and validates it. Throws HttpError(400) so routes can use errorResponse(). */
export async function parseBody<S extends z.ZodType>(
  req: Request,
  schema: S,
  opts: { allowEmpty?: boolean } = {},
): Promise<z.output<S>> {
  const text = await req.text();
  let json: unknown = {};
  if (text.trim() !== "") {
    try {
      json = JSON.parse(text);
    } catch {
      throw new HttpError(400, "Request body must be JSON");
    }
  } else if (!opts.allowEmpty) {
    throw new HttpError(400, "Request body is empty");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    throw new HttpError(400, `${where}${issue?.message ?? "Invalid request"}`);
  }
  return parsed.data;
}

/* ------------------------------------------------------------------ */
/* Value helpers                                                       */
/* ------------------------------------------------------------------ */

const iso = (d: Date | string | null | undefined): string | null => {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
const isoReq = (d: Date | string): string => iso(d) ?? new Date(0).toISOString();

const str = (d: Record<string, unknown>, key: string): string => {
  const v = d[key];
  return typeof v === "string" ? v : "";
};
const num = (d: Record<string, unknown>, key: string): string => {
  const v = d[key];
  return typeof v === "number" ? String(v) : "?";
};

function roleLabel(r: string): string {
  return (ROLES as readonly string[]).includes(r) ? ROLE_LABEL[r as Role] : r || "a partner";
}
function docLabel(t: string): string {
  return (DOC_TYPES as readonly string[]).includes(t) ? DOC_LABEL[t as DocType] : t || "a document";
}

/** Plain text for a value an agent proposed to change (from/to are unknown). */
function showChange(field: string, v: unknown): string {
  if (v === null || v === undefined) return "-";
  if (field === "etd" || field === "cutoff") {
    const d = v instanceof Date ? v : new Date(String(v));
    if (!Number.isNaN(d.getTime())) return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString();
  return JSON.stringify(v);
}

/** One plain-words line per audit event. Raw `detail` never leaves the server. */
function auditSummary(action: string, d: Record<string, unknown>): string {
  switch (action) {
    case "shipment.created":
      return "created the shipment";
    case "share_code.created":
      return "created a new chat share code";
    case "share_code.revoked":
      return "turned off the chat share code";
    case "guest.joined":
      return "joined the chat as a guest with a share code";
    case "guest.removed":
      return `removed ${str(d, "name") || "a guest"} from the chat`;
    case "member.invited":
      return `invited a partner as ${roleLabel(str(d, "role"))}`;
    case "milestone.done": {
      const note = str(d, "note");
      return `marked "${str(d, "label")}" done${note ? ` (${note})` : ""}`;
    }
    case "document.uploaded":
      return `uploaded ${docLabel(str(d, "type"))} v${num(d, "version")}: ${str(d, "fileName")}`;
    case "document.approved":
      return "approved a document version";
    case "document.rejected":
      return "rejected a document version";
    case "document.extracted":
      return `read the fields of a document (${str(d, "status") || "done"})`;
    case "task.created":
      return `added task "${str(d, "title")}" for ${roleLabel(str(d, "assigneeRole"))}`;
    case "task.acknowledged":
      return `acknowledged task "${str(d, "title")}"`;
    case "task.done":
      return `completed task "${str(d, "title")}"`;
    case "agent.nudge":
      return `nudged: ${str(d, "text")}`;
    case "agent.escalate":
      return `escalated a task: ${str(d, "reason")}`;
    case "agent.health":
      return `set health to ${str(d, "band")} (score ${num(d, "score")})`;
    case "issue.flagged":
      return `flagged a ${str(d, "severity")} issue: ${str(d, "title")}`;
    case "issue.resolved":
      return `resolved the issue "${str(d, "title")}"`;
    case "change.approved":
      return `approved changing ${str(d, "field")} to ${showChange(str(d, "field"), d.to)}`;
    case "change.rejected":
      return `rejected changing ${str(d, "field")} to ${showChange(str(d, "field"), d.to)}`;
    case "document.fields_reviewed":
      return "confirmed the fields of a document";
    case "issue.auto_resolved":
      return `closed an issue: ${str(d, "note")}`;
    case "task.auto_closed":
      return `closed ${num(d, "count")} task(s) with the milestone`;
    // Quote amounts are freight data (NFR-07): summaries name the provider only.
    case "quote.posted":
      return `sent a freight quote (${str(d, "provider")}, ${num(d, "transitDays")} days)`;
    case "quote.accepted":
      return `accepted the freight quote from ${str(d, "provider")}`;
    default:
      return action.replace(/[._]/g, " ");
  }
}

function agentLabel(id: string): string {
  const rest = id.replace(/^agent:/, "");
  return rest ? `${rest.charAt(0).toUpperCase()}${rest.slice(1)} agent` : "AI agent";
}

const SEVERITY_RANK = { high: 0, medium: 1, low: 2 } as const;

/* ------------------------------------------------------------------ */
/* getRoom                                                             */
/* ------------------------------------------------------------------ */

export function roomRevision(ctx: MemberContext) {
  // Legacy rooms can also short-circuit idle polls before their first new write.
  return [ctx.shipment.roomRevision ?? ctx.shipment.updatedAt.getTime(), ctx.user._id,
    ctx.role, ctx.session.sid ? "scoped" : "full"].join(".");
}

export async function getRoom(ctx: MemberContext) {
  const c = await cols();
  const shipmentId = ctx.shipment._id;
  const role = ctx.role;
  const isBoss = role === "exporter" || role === "admin";

  const [memberRows, milestoneRows, documentRows, versionRows, taskRows, issueRows, messageRows, auditRows, quoteRows, shareCodeRow, guestRows] =
    await Promise.all([
      c.members.find({ shipmentId }).toArray(),
      c.milestones.find({ shipmentId }).sort({ order: 1 }).toArray(),
      c.documents.find({ shipmentId }).toArray(),
      c.versions.find({ shipmentId }).sort({ version: -1 }).toArray(),
      c.tasks.find({ shipmentId }).toArray(),
      c.issues.find({ shipmentId }).toArray(),
      c.messages.find({ shipmentId }).sort({ createdAt: -1 }).limit(100).toArray(),
      c.audit.find({ shipmentId }).sort({ at: -1 }).limit(50).toArray(),
      c.quotes.find({ shipmentId }).sort({ amount: 1 }).toArray(),
      isBoss ? liveCode(shipmentId) : Promise.resolve(null),
      isBoss ? c.guests.find({ shipmentId, removedAt: null }).sort({ joinedAt: -1 }).toArray() : Promise.resolve([]),
    ]);

  // One user lookup for every id we need a name for.
  const wanted = new Set<string>([ctx.user._id]);
  for (const m of memberRows) wanted.add(m.userId);
  for (const m of milestoneRows) if (m.doneBy) wanted.add(m.doneBy);
  for (const v of versionRows) {
    wanted.add(v.uploadedBy);
    if (v.approval.by) wanted.add(v.approval.by);
  }
  for (const g of guestRows) wanted.add(g.userId);
  for (const t of taskRows) {
    wanted.add(t.createdBy);
    if (t.acknowledgedBy) wanted.add(t.acknowledgedBy);
    if (t.assigneeId) wanted.add(t.assigneeId);
  }
  for (const i of issueRows) {
    wanted.add(i.source);
    if (i.resolvedBy) wanted.add(i.resolvedBy);
    if (i.proposedChange?.decidedBy) wanted.add(i.proposedChange.decidedBy);
  }
  const userRows = await c.users.find({ _id: { $in: [...wanted] } }).toArray();
  const users = new Map(userRows.map((u) => [u._id, u]));
  const nameOf = (id: string | null | undefined): string | null => {
    if (!id) return null;
    const u = users.get(id);
    if (u) return u.name;
    return id.startsWith("agent:") ? agentLabel(id) : null;
  };

  // NFR-07: scrub restricted numbers from free text the agents wrote.
  const hidden: number[] = [];
  const keep = (v: number | null | undefined) => {
    if (typeof v === "number" && Number.isFinite(v) && Math.abs(v) >= 100) hidden.push(v);
  };
  if (!canSee(role, "invoiceValue")) {
    keep(ctx.shipment.invoiceValue);
    for (const v of versionRows) keep(v.extracted_fields?.invoice_value);
  }
  if (!canSee(role, "freightRate")) keep(ctx.shipment.freightRate);
  const scrub = makeScrubber(hidden);

  const pendingVersions = versionRows.filter((version) => version.approval.status === "pending");
  const pendingApprovals = countCurrentPendingApprovals(documentRows, pendingVersions).get(shipmentId) ?? 0;
  const openIssues = issueRows.filter((issue) => issue.status === "open");
  const openIssuesHigh = openIssues.filter((issue) => issue.severity === "high").length;
  const health = currentShipmentHealth(ctx.shipment, new Date(), {
    milestones: milestoneRows,
    openTasks: taskRows.filter((task) => task.status === "open"),
    openIssuesHigh,
    openIssuesOther: openIssues.length - openIssuesHigh,
    pendingApprovals,
  });
  const s = redactShipment({ ...ctx.shipment, health }, role);
  const shipment = {
    id: s._id,
    code: s.code,
    title: s.title,
    origin: s.origin,
    destination: s.destination,
    mode: s.mode,
    incoterm: s.incoterm,
    cargo: s.cargo,
    etd: isoReq(s.etd),
    cutoff: isoReq(s.cutoff),
    status: s.status,
    invoiceValue: s.invoiceValue,
    freightRate: s.freightRate,
    currency: s.currency,
    health: {
      score: s.health.score,
      band: s.health.band,
      reasons: s.health.reasons.map(scrub),
      suggestedAction: s.health.suggestedAction ? scrub(s.health.suggestedAction) : null,
      updatedAt: isoReq(s.health.updatedAt),
    },
    updatedAt: isoReq(s.updatedAt),
  };

  const members = memberRows
    .map((m) => {
      const u = users.get(m.userId);
      return {
        id: m._id,
        userId: m.userId,
        name: u?.name ?? "Unknown",
        org: u?.org ?? "",
        email: u?.email ?? "",
        role: m.role,
        you: m.userId === ctx.user._id,
      };
    })
    .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name));

  const milestones = milestoneRows.map((m) => ({
    key: m.key,
    label: m.label,
    order: m.order,
    ownerRole: m.ownerRole,
    status: m.status,
    dueAt: iso(m.dueAt),
    doneAt: iso(m.doneAt),
    doneByName: nameOf(m.doneBy),
    note: m.note,
  }));

  // Versions are already newest first; group them under their document.
  const versionsByDoc = new Map<string, ReturnType<typeof toVersionView>[]>();
  const docById = new Map(documentRows.map((d) => [d._id, d]));
  const now = new Date();
  function toVersionView(v: (typeof versionRows)[number]) {
    const r = redactVersion(v, role);
    const doc = docById.get(v.documentId);
    const extracted: ExtractedFields | null = r.extracted_fields;
    return {
      id: r._id,
      version: r.version,
      fileName: r.fileName,
      mimeType: r.mimeType,
      size: r.size,
      extractionStatus: r.extraction_status,
      /** Set when the file looks like another document type than it was uploaded as. */
      looksLike: r.extraction_status !== "done" && doc && wrongType(doc.type, r.detected_type) ? r.detected_type : null,
      /** "Read again" is offered: latest version, a read that needs review, failed or was cut off, and a role allowed to ask. */
      canReread:
        ctx.shipment.status === "active" && !!doc && doc.currentVersion === r.version && canAskReread(role, doc.type) && rereadAllowed(r, now),
      extracted,
      confidence: r.extraction_confidence,
      approval: {
        status: r.approval.status,
        byName: nameOf(r.approval.by),
        at: iso(r.approval.at),
        note: r.approval.note,
      },
      uploadedByName: nameOf(r.uploadedBy) ?? "Unknown",
      createdAt: isoReq(r.createdAt),
    };
  }
  for (const v of versionRows) {
    if (v.version > (docById.get(v.documentId)?.currentVersion ?? 0)) continue;
    const list = versionsByDoc.get(v.documentId) ?? [];
    list.push(toVersionView(v));
    versionsByDoc.set(v.documentId, list);
  }
  const documents = documentRows
    .map((d) => ({
      id: d._id,
      type: d.type,
      name: d.name,
      currentVersion: d.currentVersion,
      updatedAt: isoReq(d.updatedAt),
      versions: versionsByDoc.get(d._id) ?? [],
    }))
    .sort((a, b) => DOC_TYPES.indexOf(a.type) - DOC_TYPES.indexOf(b.type));

  const tasks = taskRows
    .map((t) => ({
      id: t._id,
      title: scrub(t.title),
      assigneeRole: t.assigneeRole,
      assigneeName: nameOf(t.assigneeId),
      milestoneKey: t.milestoneKey ?? null,
      dueAt: iso(t.dueAt),
      status: t.status,
      nudgeCount: t.nudge_count,
      lastNudgedAt: iso(t.lastNudgedAt),
      escalated: t.escalatedAt !== null && t.escalatedAt !== undefined,
      createdByName: nameOf(t.createdBy),
      createdAt: isoReq(t.createdAt),
      completedAt: iso(t.completedAt),
      acknowledgedAt: iso(t.acknowledgedAt ?? null),
      acknowledgedBy: nameOf(t.acknowledgedBy ?? null),
      canAcknowledge: t.status === "open" && !t.acknowledgedAt && t.assigneeRole === role && (!t.assigneeId || t.assigneeId === ctx.user._id),
      canComplete: t.status === "open" && (isBoss || (t.assigneeRole === role && (!t.assigneeId || t.assigneeId === ctx.user._id))),
    }))
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "open" ? -1 : 1;
      if (a.dueAt && b.dueAt) return a.dueAt.localeCompare(b.dueAt);
      if (a.dueAt) return -1;
      if (b.dueAt) return 1;
      return a.createdAt.localeCompare(b.createdAt);
    });

  const issues = issueRows
    .map((i) => {
      const pc = i.proposedChange;
      return {
        id: i._id,
        kind: i.kind,
        severity: i.severity,
        title: scrub(i.title),
        detail: scrub(i.detail),
        status: i.status,
        sourceName: nameOf(i.source) ?? (i.source.startsWith("agent:") ? agentLabel(i.source) : "Partner"),
        fromAgent: i.source.startsWith("agent:"),
        needsAuditorRecheck: needsAuditorRecheck(i),
        proposal: pc
          ? {
              field: pc.field,
              from: scrub(showChange(pc.field, pc.from)),
              to: scrub(showChange(pc.field, pc.to)),
              status: pc.status,
              decidedByName: nameOf(pc.decidedBy),
            }
          : null,
        createdAt: isoReq(i.createdAt),
        resolvedAt: iso(i.resolvedAt),
        resolvedByName: nameOf(i.resolvedBy),
      };
    })
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "open" ? -1 : 1;
      if (SEVERITY_RANK[a.severity] !== SEVERITY_RANK[b.severity]) return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      return b.createdAt.localeCompare(a.createdAt);
    });

  const messages = messageRows
    .map((m) => ({
      id: m._id,
      type: m.author.type,
      authorId: m.author.id,
      name: m.author.name,
      role: m.author.role,
      body: m.body,
      createdAt: isoReq(m.createdAt),
    }))
    .reverse();

  const audit = auditRows.map((e) => ({
    id: e._id,
    actorType: e.actor.type,
    actorName: e.actor.name,
    action: e.action,
    summary: scrub(auditSummary(e.action, e.detail).slice(0, 240)),
    at: isoReq(e.at),
  }));

  // Per-actor flow: what this role may do now, and what it should do next.
  const docTypesOnFile = documentRows.map((d) => d.type);
  const rejectedDocTypes = typesWithRejectedCurrentVersion(documentRows, versionRows);
  const hasOpenMismatch = issues.some((i) => i.status === "open" && i.kind === "document_mismatch");
  const mismatchedTypes = new Set<string | null | undefined>(issueRows.filter(i => i.status === "open" && i.kind === "document_mismatch").map(i => i.against));
  const flowFacts: FlowFacts = {
    status: ctx.shipment.status,
    milestones: milestoneRows,
    docTypesOnFile,
    rejectedDocTypes,
    pendingApprovals,
    tasks: taskRows.map((t) => ({ id: t._id, title: t.title, assigneeRole: t.assigneeRole, assigneeId: t.assigneeId, status: t.status, dueAt: t.dueAt, milestoneKey: t.milestoneKey ?? null })),
    issues: issueRows.map((i) => ({
      id: i._id,
      title: i.title,
      severity: i.severity,
      status: i.status,
      kind: i.kind,
      proposalPending: i.proposedChange?.status === "pending",
      needsAuditorRecheck: needsAuditorRecheck(i),
      against: i.against ?? null,
    })),
    memberRoles: memberRows.map((m) => m.role),
    quotes: quoteRows.map((q) => ({ status: q.status, validUntil: q.validUntil })),
    now: new Date(),
  };
  const blockers: Record<string, string> = {};

  // NFR-07: quotes are freight prices, so only roles that may see the freight
  // rate receive them at all (the tab is hidden for everyone else).
  const serverNowMs = Date.now();
  const quotes = canSee(role, "freightRate")
    ? quoteRows.map((q) => ({
        id: q._id,
        provider: q.provider,
        amount: q.amount,
        currency: q.currency,
        transitDays: q.transitDays,
        validUntil: q.validUntil?.toISOString() ?? null,
        expired: q.status === "open" && (!q.validUntil || q.validUntil.getTime() <= serverNowMs),
        status: q.status,
        note: q.note,
        createdByName: nameOf(q.createdBy) ?? "Unknown",
        createdAt: q.createdAt.toISOString(),
      }))
    : [];
  const bookingPending = milestoneRows.some((m) => m.key === "booking_confirmed" && m.status === "pending");

  // Route and ETA. Transit days are not a price, so every role sees them.
  const originPort = parsePort(ctx.shipment.origin);
  const destPort = parsePort(ctx.shipment.destination);
  const distanceKm = originPort && destPort ? Math.round(greatCircleKm(originPort, destPort)) : null;
  const acceptedQuote = quoteRows.find((q) => q.status === "accepted") ?? null;
  const est = estimateEta({
    etd: ctx.shipment.etd,
    mode: ctx.shipment.mode,
    distanceKm,
    quotedTransitDays: acceptedQuote?.transitDays ?? null,
  });
  const progress = routeProgress({
    loaded: milestoneRows.some((m) => m.key === "loaded" && m.status === "done"),
    closed: ctx.shipment.status === "closed",
    etd: ctx.shipment.etd,
    eta: est?.eta ?? null,
    now: new Date(),
  });
  const route = {
    origin: originPort,
    destination: destPort,
    distanceKm,
    eta: est ? est.eta.toISOString() : null,
    etaBasis: est?.basis ?? null,
    transitDays: est?.transitDays ?? null,
    progress,
    position: originPort && destPort ? interpolate(originPort, destPort, progress) : null,
    points: originPort && destPort ? greatCirclePoints(originPort, destPort) : [],
  };
  for (const m of milestoneRows) {
    if (m.status !== "pending") continue;
    const gate = MILESTONE_DOC_GATES[m.key];
    const hasOpenTransportMismatch = !!gate && mismatchedTypes.has(gate);
    const why = milestoneBlocker(role, m.key, milestoneRows, docTypesOnFile, { rejectedDocTypes, hasOpenMismatch, hasOpenTransportMismatch });
    if (why) blockers[m.key] = why;
  }
  const actions = nextActions(role, flowFacts, ctx.user._id).map((a) => ({ ...a, title: scrub(a.title), detail: scrub(a.detail) }));
  // A partner who arrived by magic link and has no password yet is offered one.
  const isScoped = ctx.session.sid !== null;
  const hasPassword = isScoped ? Boolean(await c.credentials.findOne({ _id: ctx.user._id }, { projection: { _id: 1 } })) : true;

  return {
    revision: roomRevision(ctx),
    serverNow: new Date().toISOString(),
    shipment,
    role,
    me: { id: ctx.user._id, name: ctx.user.name, email: ctx.user.email },
    isScoped,
    needsPassword: isScoped && !hasPassword,
    nextActions: actions,
    members,
    milestones,
    documents,
    tasks,
    issues,
    messages,
    audit,
    quotes,
    route,
    /** Chat share code and guests: exporter and admin only. */
    sharing: isBoss
      ? {
          code: shareCodeRow ? formatCode(shareCodeRow.code) : null,
          expiresAt: shareCodeRow ? shareCodeRow.expiresAt.toISOString() : null,
          uses: shareCodeRow?.uses ?? 0,
          guests: guestRows.filter(g => !memberRows.some(m => m.userId === g.userId)).map((g) => ({
            accessRequested: !!g.accessRequestedAt,
            org: users.get(g.userId)?.org ?? "",
            id: g._id,
            name: users.get(g.userId)?.name ?? "Guest",
            email: users.get(g.userId)?.email ?? "",
            joinedAt: g.joinedAt.toISOString(),
          })),
        }
      : null,
        can: {
      canInvite: isBoss,
      canApprove: isBoss && s.status === "active",
      /** Quotes tab: visible to freight-rate roles; forwarders post while booking is open, the exporter accepts. */
      canSeeQuotes: canSee(role, "freightRate"),
      canPostQuote: (role === "forwarder" || role === "admin") && bookingPending && !acceptedQuote,
      canAcceptQuote: isBoss && bookingPending && !quoteRows.some((q) => q.status === "accepted"),
      canSeeInvoice: canSee(role, "invoiceValue"),
      canSeeFreight: canSee(role, "freightRate"),
      /** Keys of pending milestones this role may mark done right now (order + document gates applied). */
      milestoneKeys: milestoneRows.filter((m) => m.status === "pending" && !blockers[m.key]).map((m) => m.key),
      /** Why each other pending milestone cannot be marked yet, shown in the timeline. */
      blockers,
      /** Document types this role may upload. */
      uploadTypes: s.status === "active" ? uploadableTypes(role) : [],
    },
  };
}

export type RoomData = Awaited<ReturnType<typeof getRoom>>;
export type RoomMilestone = RoomData["milestones"][number];
export type RoomDocument = RoomData["documents"][number];
export type RoomVersion = RoomDocument["versions"][number];
export type RoomTask = RoomData["tasks"][number];
export type RoomIssue = RoomData["issues"][number];
export type RoomMessage = RoomData["messages"][number];
export type RoomAudit = RoomData["audit"][number];
export type RoomMember = RoomData["members"][number];
