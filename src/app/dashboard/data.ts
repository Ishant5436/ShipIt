import { cols } from "@/lib/db";
import { redactShipment } from "@/lib/access";
import { countCurrentPendingApprovals, currentShipmentHealth } from "@/lib/health";
import type { Session } from "@/lib/session";
import type { Role, Shipment, User } from "@/lib/types";
import { estimateEta, greatCircleKm, parsePort } from "@/lib/geo";

/** One dashboard row: a shipment already redacted for the viewer's role, plus progress facts. */
export type ShipmentRow = {
  shipment: Shipment;
  role: Role;
  /** One flag per milestone in sequence order; true when the milestone is done. */
  milestones: boolean[];
  /** Label of the first pending milestone, or null when all are done. */
  nextMilestone: string | null;
  openIssues: number;
  /** Estimated arrival (ISO), from the accepted quote's transit days or distance; null when ports are unknown. */
  eta: string | null;
};

/**
 * Shipments the user may see, newest first.
 * - admins see every shipment, everyone else only shipments they are a member of
 * - a magic-link session (session.sid set) sees only its own shipment (NFR-04)
 * - invoice value and freight rate are redacted per the viewer's role (NFR-07)
 * Used by the dashboard page and by GET /api/shipments so both follow the same rules.
 */
export async function listShipmentsFor(user: User, session: Pick<Session, "sid">): Promise<ShipmentRow[]> {
  const c = await cols();
  const memberRows = await c.members.find({ userId: user._id }).toArray();
  const roleByShipment = new Map<string, Role>(memberRows.map((m) => [m.shipmentId, m.role]));

  let ids: string[] | null = user.role === "admin" ? null : [...roleByShipment.keys()];
  if (session.sid) {
    const sid = session.sid;
    ids = ids === null || ids.includes(sid) ? [sid] : [];
  }
  if (ids !== null && ids.length === 0) return [];

  const shipments = await c.shipments
    .find(ids === null ? {} : { _id: { $in: ids } })
    .sort({ createdAt: -1 })
    .toArray();
  if (shipments.length === 0) return [];

  const shipmentIds = shipments.map((s) => s._id);
  const shipmentFilter = { shipmentId: { $in: shipmentIds } };
  const [milestoneDocs, openTasks, issueCounts, documents, pendingVersions, accepted] = await Promise.all([
    c.milestones.find(shipmentFilter).sort({ order: 1 }).toArray(),
    c.tasks.find({ ...shipmentFilter, status: "open" }, { projection: { shipmentId: 1, dueAt: 1, escalatedAt: 1 } }).toArray(),
    c.issues
      .aggregate<{ _id: string; total: number; high: number }>([
        { $match: { ...shipmentFilter, status: "open" } },
        { $group: { _id: "$shipmentId", total: { $sum: 1 }, high: { $sum: { $cond: [{ $eq: ["$severity", "high"] }, 1, 0] } } } },
      ])
      .toArray(),
    c.documents.find(shipmentFilter, { projection: { shipmentId: 1, currentVersion: 1 } }).toArray(),
    c.versions.find({ ...shipmentFilter, "approval.status": "pending" }, { projection: { documentId: 1, version: 1 } }).toArray(),
    // Transit days only (never the amount): they drive the ETA estimate.
    c.quotes
      .find({ ...shipmentFilter, status: "accepted" }, { projection: { shipmentId: 1, transitDays: 1 } })
      .toArray(),
  ]);
  const transitByShipment = new Map(accepted.map((q) => [q.shipmentId, q.transitDays]));
  const milestonesByShipment = groupByShipment(milestoneDocs);
  const tasksByShipment = groupByShipment(openTasks);
  const issuesByShipment = new Map(issueCounts.map((row) => [row._id, row]));
  const pendingByShipment = countCurrentPendingApprovals(documents, pendingVersions);
  const now = new Date();

  return shipments.map((s) => {
    const role: Role = roleByShipment.get(s._id) ?? "admin";
    const ms = milestonesByShipment.get(s._id) ?? [];
    const counts = issuesByShipment.get(s._id);
    const openIssues = counts?.total ?? 0;
    const openIssuesHigh = counts?.high ?? 0;
    const health = currentShipmentHealth(s, now, {
      milestones: ms,
      openTasks: tasksByShipment.get(s._id) ?? [],
      openIssuesHigh,
      openIssuesOther: openIssues - openIssuesHigh,
      pendingApprovals: pendingByShipment.get(s._id) ?? 0,
    });
    return {
      shipment: redactShipment({ ...s, health }, role),
      role,
      milestones: ms.map((m) => m.status === "done"),
      nextMilestone: ms.find((m) => m.status === "pending")?.label ?? null,
      openIssues,
      eta: etaFor(s, transitByShipment.get(s._id) ?? null),
    };
  });
}

function groupByShipment<T extends { shipmentId: string }>(rows: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.shipmentId);
    if (group) group.push(row);
    else groups.set(row.shipmentId, [row]);
  }
  return groups;
}

function etaFor(s: Shipment, quotedTransitDays: number | null): string | null {
  const o = parsePort(s.origin);
  const d = parsePort(s.destination);
  const est = estimateEta({ etd: s.etd, mode: s.mode, distanceKm: o && d ? greatCircleKm(o, d) : null, quotedTransitDays });
  return est ? est.eta.toISOString() : null;
}
