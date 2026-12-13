import { cols } from "@/lib/db";
import { scrubForRole } from "@/lib/access";
import { needsAuditorRecheck, nextActions, typesWithRejectedCurrentVersion, type FlowFacts, type NextAction } from "@/lib/flows";
import type { Role } from "@/lib/types";

/**
 * Loads the facts nextActions() needs, for many shipments in a few queries
 * (one per collection, not one per shipment).
 */
export async function loadFlowFacts(shipmentIds: string[], now = new Date()): Promise<Map<string, FlowFacts>> {
  const c = await cols();
  const ids = { $in: shipmentIds };
  const [ships, milestones, docs, reviewVersions, tasks, issues, members, quotes] = await Promise.all([
    c.shipments.find({ _id: ids }, { projection: { status: 1 } }).toArray(),
    c.milestones.find({ shipmentId: ids }).toArray(),
    c.documents.find({ shipmentId: ids }, { projection: { shipmentId: 1, type: 1, currentVersion: 1 } }).toArray(),
    c.versions.find({ shipmentId: ids, "approval.status": { $in: ["pending", "rejected"] } }, { projection: { shipmentId: 1, documentId: 1, version: 1, "approval.status": 1 } }).toArray(),
    c.tasks.find({ shipmentId: ids, status: "open" }).toArray(),
    c.issues.find({ shipmentId: ids, status: "open" }).toArray(),
    c.members.find({ shipmentId: ids }, { projection: { shipmentId: 1, role: 1 } }).toArray(),
    c.quotes.find({ shipmentId: ids }, { projection: { shipmentId: 1, status: 1, validUntil: 1 } }).toArray(),
  ]);
  // Only the current version of each document counts as "awaiting approval".
  const currentVersion = new Map(docs.map((d) => [d._id, d.currentVersion]));

  const out = new Map<string, FlowFacts>();
  for (const s of ships) {
    const shipmentDocs = docs.filter((d) => d.shipmentId === s._id);
    const shipmentVersions = reviewVersions.filter((v) => v.shipmentId === s._id);
    out.set(s._id, {
      status: s.status,
      milestones: milestones.filter((m) => m.shipmentId === s._id),
      docTypesOnFile: shipmentDocs.map((d) => d.type),
      rejectedDocTypes: typesWithRejectedCurrentVersion(shipmentDocs, shipmentVersions),
      pendingApprovals: shipmentVersions.filter((v) => v.approval.status === "pending" && currentVersion.get(v.documentId) === v.version).length,
      tasks: tasks
        .filter((t) => t.shipmentId === s._id)
        .map((t) => ({ id: t._id, title: t.title, assigneeRole: t.assigneeRole, assigneeId: t.assigneeId, status: t.status, dueAt: t.dueAt, milestoneKey: t.milestoneKey ?? null })),
      issues: issues
        .filter((i) => i.shipmentId === s._id)
        .map((i) => ({
          id: i._id,
          title: i.title,
          severity: i.severity,
          status: i.status,
          kind: i.kind,
          against: i.against ?? null,
          proposalPending: i.proposedChange?.status === "pending",
          needsAuditorRecheck: needsAuditorRecheck(i),
        })),
      memberRoles: members.filter((m) => m.shipmentId === s._id).map((m) => m.role),
      quotes: quotes.filter((q) => q.shipmentId === s._id).map((q) => ({ status: q.status, validUntil: q.validUntil })),
      now,
    });
  }
  return out;
}

export type InboxItem = NextAction & { shipmentId: string; code: string; title_: string };

/**
 * The dashboard's "Your next steps": every actionable step for this user
 * across their active shipments, urgent first. "wait" entries are dropped.
 */
export async function inboxFor(rows: Array<{ id: string; code: string; title: string; role: Role }>, viewerId: string): Promise<InboxItem[]> {
  if (!rows.length) return [];
  const facts = await loadFlowFacts(rows.map((r) => r.id));
  // NFR-07: action text can quote issue titles; scrub per the viewer's role on each shipment.
  const c = await cols();
  const values = new Map(
    (await c.shipments.find({ _id: { $in: rows.map((r) => r.id) } }, { projection: { invoiceValue: 1, freightRate: 1 } }).toArray()).map(
      (s) => [s._id, s],
    ),
  );
  const items: InboxItem[] = [];
  for (const r of rows) {
    const f = facts.get(r.id);
    if (!f || f.status === "closed") continue;
    for (const a of nextActions(r.role, f, viewerId)) {
      if (a.kind === "wait" || a.kind === "done") continue;
      // Admins oversee every shipment: show them only what is urgent, not each exporter's routine to-dos.
      if (r.role === "admin" && !a.urgent) continue;
      const v = values.get(r.id);
      const scrub = (t: string) => (v ? scrubForRole(t, v, r.role) : t);
      items.push({ ...a, title: scrub(a.title), detail: scrub(a.detail), shipmentId: r.id, code: r.code, title_: r.title });
    }
  }
  return items.sort((a, b) => Number(b.urgent) - Number(a.urgent)).slice(0, 12);
}
