import { describe, expect, it } from "vitest";
import { computeHealth, countCurrentPendingApprovals, currentShipmentHealth, type HealthInput } from "@/lib/health";

const HOUR = 60 * 60 * 1000;
const now = new Date("2026-03-10T09:00:00Z");

const base: HealthInput = {
  now,
  cutoff: new Date(now.getTime() + 120 * HOUR),
  nextMilestoneLabel: "Cargo picked up",
  nextMilestoneDueAt: null,
  overdueTasks: 0,
  escalatedTasks: 0,
  openIssuesHigh: 0,
  openIssuesOther: 0,
  pendingApprovals: 0,
  customsCleared: false,
};

describe("computeHealth", () => {
  it("scores a clean shipment green with no suggested action", () => {
    const h = computeHealth(base);
    expect(h.score).toBe(100);
    expect(h.band).toBe("green");
    expect(h.reasons).toEqual([]);
    expect(h.suggestedAction).toBeNull();
  });

  it("goes amber with a suggested action when the cutoff is 20 h away, customs is open and one task is overdue", () => {
    const h = computeHealth({
      ...base,
      cutoff: new Date(now.getTime() + 20 * HOUR),
      overdueTasks: 1,
    });
    expect(h.score).toBe(65);
    expect(h.band).toBe("amber");
    expect(h.suggestedAction).toBeTruthy();
    expect(h.reasons.join(" ")).toContain("task(s) overdue");
    expect(h.reasons.join(" ")).toContain("customs not cleared");
  });

  it("goes red when the cutoff has passed and a high-severity issue is open", () => {
    const h = computeHealth({
      ...base,
      cutoff: new Date(now.getTime() - 2 * HOUR),
      openIssuesHigh: 1,
    });
    expect(h.score).toBe(30);
    expect(h.band).toBe("red");
    expect(h.suggestedAction).toContain("document mismatch");
  });

  it("ignores cutoff pressure once customs is cleared", () => {
    const h = computeHealth({
      ...base,
      cutoff: new Date(now.getTime() - 2 * HOUR),
      customsCleared: true,
    });
    expect(h.score).toBe(100);
    expect(h.band).toBe("green");
  });

  it("never returns a score outside 0..100", () => {
    const h = computeHealth({ ...base, openIssuesHigh: 9, overdueTasks: 9, escalatedTasks: 9 });
    expect(h.score).toBe(0);
    expect(h.band).toBe("red");
  });

  it("penalises a late next milestone", () => {
    const h = computeHealth({ ...base, nextMilestoneDueAt: new Date(now.getTime() - HOUR) });
    expect(h.score).toBe(85);
    expect(h.reasons).toContain('"Cargo picked up" is late');
  });
});

describe("current shipment health", () => {
  const facts = { milestones: [], openTasks: [], openIssuesHigh: 0, openIssuesOther: 0, pendingApprovals: 0 };

  it("shows the missed cutoff even when the last agent assessment was green", () => {
    const cutoff = new Date(now.getTime() - 72 * HOUR);
    const updatedAt = new Date(cutoff.getTime() - 72 * HOUR);
    const health = { ...computeHealth({ ...base, now: updatedAt, cutoff }), updatedAt };

    const view = currentShipmentHealth({ status: "active", cutoff, health }, now, facts);

    expect(health.band).toBe("green");
    expect(view.band).toBe("amber");
    expect(view.score).toBe(60);
    expect(view.reasons).toContain("Cutoff has passed before customs clearance");
    expect(view.suggestedAction).toContain("next available cutoff");
  });

  it("keeps agent guidance while its assessment still applies", () => {
    const health = {
      ...computeHealth({ ...base, openIssuesHigh: 1 }),
      suggestedAction: "Asha: reconcile the weights before handing the file to Kavita.",
      updatedAt: now,
    };

    expect(currentShipmentHealth({ status: "active", cutoff: base.cutoff, health }, now, { ...facts, openIssuesHigh: 1 })).toBe(health);
  });

  it("counts pending approvals independently and ignores superseded versions", () => {
    const docs = [
      { _id: "invoice", shipmentId: "a", currentVersion: 2 },
      { _id: "packing", shipmentId: "a", currentVersion: 3 },
      { _id: "bill", shipmentId: "b", currentVersion: 1 },
    ];
    const pending = [
      { documentId: "invoice", version: 1 },
      { documentId: "packing", version: 3 },
      { documentId: "bill", version: 1 },
    ];

    expect(countCurrentPendingApprovals(docs, pending)).toEqual(new Map([["a", 1], ["b", 1]]));
  });
});
