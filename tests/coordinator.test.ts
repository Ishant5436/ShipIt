import { describe, expect, it } from "vitest";
import { decideCoordinatorAction, nextTaskForMilestone } from "@/agents/rules";
import type { Task } from "@/lib/types";

const HOUR = 60 * 60 * 1000;
const t0 = new Date("2026-03-10T08:00:00Z");

type TaskState = Pick<Task, "status" | "dueAt" | "nudge_count" | "lastNudgedAt" | "escalatedAt">;

const overdue = (over: Partial<TaskState> = {}): TaskState => ({
  status: "open",
  dueAt: new Date(t0.getTime() - HOUR),
  nudge_count: 0,
  lastNudgedAt: null,
  escalatedAt: null,
  ...over,
});

const at = (hours: number) => new Date(t0.getTime() + hours * HOUR);

describe("decideCoordinatorAction", () => {
  it("runs the nudge, wait, nudge, escalate sequence for an overdue task", () => {
    // t0: first nudge as soon as the task is late
    expect(decideCoordinatorAction(overdue(), at(0))).toBe("nudge");

    // 1 h later: still inside the 2 h gap
    const afterFirst = overdue({ nudge_count: 1, lastNudgedAt: at(0) });
    expect(decideCoordinatorAction(afterFirst, at(1))).toBe("none");

    // 2 h later: second nudge
    expect(decideCoordinatorAction(afterFirst, at(2))).toBe("nudge");

    // after the second nudge: wait 2 h more, then escalate (two nudges inside 4 h)
    const afterSecond = overdue({ nudge_count: 2, lastNudgedAt: at(2) });
    expect(decideCoordinatorAction(afterSecond, at(3))).toBe("none");
    expect(decideCoordinatorAction(afterSecond, at(4))).toBe("escalate");

    // already escalated: leave it alone
    const escalated = overdue({ nudge_count: 2, lastNudgedAt: at(2), escalatedAt: at(4) });
    expect(decideCoordinatorAction(escalated, at(10))).toBe("none");
  });

  it("ignores tasks that are not past their due date", () => {
    expect(decideCoordinatorAction(overdue({ dueAt: at(3) }), at(0))).toBe("none");
    expect(decideCoordinatorAction(overdue({ dueAt: null }), at(0))).toBe("none");
    expect(decideCoordinatorAction(overdue({ dueAt: at(0) }), at(0))).toBe("none");
  });

  it("ignores completed tasks", () => {
    expect(decideCoordinatorAction(overdue({ status: "done" }), at(0))).toBe("none");
  });

  it("treats a missing lastNudgedAt on a nudged task as long ago", () => {
    expect(decideCoordinatorAction(overdue({ nudge_count: 1, lastNudgedAt: null }), at(0))).toBe("nudge");
  });
});

describe("nextTaskForMilestone", () => {
  it("creates the next milestone's task for its owner role", () => {
    const next = nextTaskForMilestone("booking_confirmed");
    expect(next).not.toBeNull();
    expect(next?.assigneeRole).toBe("transporter");
    expect(next?.dueInHours).toBeGreaterThan(0);
    expect(next?.title.length).toBeGreaterThan(0);
  });

  it("follows the fixed milestone order and owners", () => {
    expect(nextTaskForMilestone("created")?.assigneeRole).toBe("forwarder");
    expect(nextTaskForMilestone("gate_in")?.assigneeRole).toBe("cha");
    expect(nextTaskForMilestone("bl_issued")?.assigneeRole).toBe("exporter");
  });

  it("returns a stable title so the Coordinator can skip duplicates", () => {
    expect(nextTaskForMilestone("picked_up")?.title).toBe(nextTaskForMilestone("picked_up")?.title);
  });

  it("returns null after the last milestone and for unknown keys", () => {
    expect(nextTaskForMilestone("closed")).toBeNull();
    expect(nextTaskForMilestone("nope")).toBeNull();
  });
});
