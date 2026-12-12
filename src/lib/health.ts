import type { DocumentRec, DocumentVersion, Health, HealthBand, Milestone, Shipment, Task } from "./types";

/**
 * Shipment health score (AG-07, FR-17). Pure function so it can be unit
 * tested and reused by the Risk agent, the seed, and the dashboard.
 *
 * Inputs are plain numbers the Risk agent gathers from the database.
 */
export type HealthInput = {
  now: Date;
  cutoff: Date; // documentation / gate-in cutoff
  nextMilestoneLabel: string | null;
  nextMilestoneDueAt: Date | null;
  overdueTasks: number; // open tasks past dueAt
  escalatedTasks: number; // tasks the Coordinator escalated
  openIssuesHigh: number; // e.g. document mismatches
  openIssuesOther: number;
  pendingApprovals: number; // document versions waiting for exporter approval
  customsCleared: boolean;
};

export type HealthResult = {
  score: number; // 0..100, higher is healthier
  band: HealthBand;
  reasons: string[];
  suggestedAction: string | null;
};

type HealthFacts = Pick<HealthInput, "openIssuesHigh" | "openIssuesOther" | "pendingApprovals"> & {
  milestones: ReadonlyArray<Pick<Milestone, "key" | "label" | "status" | "dueAt">>;
  openTasks: ReadonlyArray<Pick<Task, "dueAt" | "escalatedAt">>;
};

/** Milestones are supplied in sequence order and tasks are already filtered to open. */
export function healthInputFromFacts(cutoff: Date, now: Date, facts: HealthFacts): HealthInput {
  const next = facts.milestones.find((milestone) => milestone.status === "pending");
  return {
    now,
    cutoff,
    nextMilestoneLabel: next?.label ?? null,
    nextMilestoneDueAt: next?.dueAt ?? null,
    overdueTasks: facts.openTasks.filter((task) => task.dueAt && task.dueAt < now).length,
    escalatedTasks: facts.openTasks.filter((task) => task.escalatedAt).length,
    openIssuesHigh: facts.openIssuesHigh,
    openIssuesOther: facts.openIssuesOther,
    pendingApprovals: facts.pendingApprovals,
    customsCleared: facts.milestones.some((milestone) => milestone.key === "customs_cleared" && milestone.status === "done"),
  };
}

/** Older versions can remain pending after a replacement is uploaded. */
export function countCurrentPendingApprovals(
  documents: ReadonlyArray<Pick<DocumentRec, "_id" | "shipmentId" | "currentVersion">>,
  pendingVersions: ReadonlyArray<Pick<DocumentVersion, "documentId" | "version">>,
): Map<string, number> {
  const documentsById = new Map(documents.map((document) => [document._id, document]));
  const counts = new Map<string, number>();
  for (const version of pendingVersions) {
    const document = documentsById.get(version.documentId);
    if (document?.currentVersion !== version.version) continue;
    counts.set(document.shipmentId, (counts.get(document.shipmentId) ?? 0) + 1);
  }
  return counts;
}

export function sameHealthAssessment(previous: HealthResult, current: HealthResult): boolean {
  return previous.band === current.band && previous.score === current.score &&
    previous.reasons.length === current.reasons.length &&
    previous.reasons.every((reason, index) => reason === current.reasons[index]);
}

/** Reassess elapsed deadlines for the view without changing the stored agent assessment. */
export function currentShipmentHealth(shipment: Pick<Shipment, "cutoff" | "health" | "status">, now: Date, facts: HealthFacts): Health {
  if (shipment.status === "closed") return shipment.health;
  const current = computeHealth(healthInputFromFacts(shipment.cutoff, now, facts));
  if (sameHealthAssessment(shipment.health, current)) return shipment.health;
  return { ...current, updatedAt: now };
}

const HOUR = 60 * 60 * 1000;

export function computeHealth(i: HealthInput): HealthResult {
  let score = 100;
  const reasons: string[] = [];
  const hoursToCutoff = (i.cutoff.getTime() - i.now.getTime()) / HOUR;

  if (i.openIssuesHigh > 0) {
    score -= 30 * i.openIssuesHigh;
    reasons.push(`${i.openIssuesHigh} high-severity issue(s) open`);
  }
  if (i.openIssuesOther > 0) {
    score -= 8 * i.openIssuesOther;
    reasons.push(`${i.openIssuesOther} other issue(s) open`);
  }
  if (i.overdueTasks > 0) {
    score -= 15 * i.overdueTasks;
    reasons.push(`${i.overdueTasks} task(s) overdue`);
  }
  if (i.escalatedTasks > 0) {
    score -= 10 * i.escalatedTasks;
    reasons.push(`${i.escalatedTasks} task(s) escalated`);
  }
  if (i.pendingApprovals > 0) {
    score -= 5 * i.pendingApprovals;
    reasons.push(`${i.pendingApprovals} document(s) awaiting approval`);
  }
  // Cutoff pressure only matters until customs is cleared.
  if (!i.customsCleared) {
    if (hoursToCutoff < 0) {
      score -= 40;
      reasons.push("Cutoff has passed before customs clearance");
    } else if (hoursToCutoff < 24) {
      score -= 20;
      reasons.push(`Cutoff in ${Math.round(hoursToCutoff)} h and customs not cleared`);
    } else if (hoursToCutoff < 48) {
      score -= 10;
      reasons.push(`Cutoff in ${Math.round(hoursToCutoff)} h`);
    }
  }
  if (i.nextMilestoneDueAt && i.nextMilestoneDueAt < i.now) {
    score -= 15;
    reasons.push(`"${i.nextMilestoneLabel}" is late`);
  }

  score = Math.max(0, Math.min(100, score));
  const band: HealthBand = score >= 75 ? "green" : score >= 45 ? "amber" : "red";
  return { score, band, reasons, suggestedAction: suggestAction(i, band) };
}

/** One concrete next step for the dashboard (acceptance check: amber + suggested action). */
function suggestAction(i: HealthInput, band: HealthBand): string | null {
  if (band === "green") return null;
  if (i.openIssuesHigh > 0) return "Resolve the document mismatch before the CHA files the shipping bill.";
  if (!i.customsCleared && i.cutoff < i.now) {
    return "Ask the freight forwarder for the next available cutoff and update the customs broker.";
  }
  if (i.escalatedTasks > 0) return "Call the owner of the escalated task; the Coordinator's nudges have not worked.";
  if (i.overdueTasks > 0) return "Chase the overdue task; the Coordinator nudges its owner automatically.";
  if (!i.customsCleared) return "Ask the CHA to file the shipping bill today to make the cutoff.";
  if (i.pendingApprovals > 0) return "Approve the pending documents so partners can proceed.";
  return "Review the shipment timeline with partners.";
}
