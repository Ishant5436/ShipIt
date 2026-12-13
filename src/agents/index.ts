import type { AgentName } from "@/lib/audit";
import { cols } from "@/lib/db";
import type { AgentTrigger } from "@/lib/ops";
import { reportAgentError } from "./ai";
import { recoverStaleReads, runAuditor } from "./auditor";
import { runCoordinator } from "./coordinator";
import { runRisk } from "./risk";

export { runAuditor } from "./auditor";
export { runRisk } from "./risk";

/**
 * Agent entry point. ops.dispatch() calls this after each write (via after()),
 * and /api/agents/tick calls it for every active shipment every 30 minutes.
 *
 * Order: Document Auditor (only for uploads), then Coordinator, then Risk last,
 * so the health score sees the issues and tasks the first two have created.
 * Each agent runs in its own guard: one failure is logged and audited as
 * "agent.error" and does not stop the others.
 *
 * AG-09 guardrails, enforced by what these modules import from ops: agents never
 * complete milestones, never delete anything and never change roles or members.
 * Data changes can only be raised as an issue with a proposedChange, which the
 * exporter approves through ops.decideProposedChange.
 */
async function guarded(shipmentId: string, agent: AgentName, where: string, fn: () => Promise<void>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (err) {
    await reportAgentError(shipmentId, agent, where, err);
    return false;
  }
}

export async function runAgents(shipmentId: string, trigger: AgentTrigger): Promise<void> {
  const { shipments } = await cols();
  const shipment = await shipments.findOne({ _id: shipmentId }, { projection: { status: 1 } });
  if (!shipment) return;
  if (shipment.status === "closed") {
    // A queued upload may have finished saving just as the shipment closed.
    if (trigger.kind === "document.uploaded" || trigger.kind === "document.reread") {
      const { versions } = await cols();
      await versions.updateOne({ shipmentId, _id: trigger.ref, extraction_status: "pending" },
        { $set: { extraction_status: "failed" } });
    }
    return;
  }

  // A new upload, a read asked for again, or a person confirming a version's fields, sends the Auditor in.
  const readsVersion = trigger.kind === "document.uploaded" || trigger.kind === "document.reread" || trigger.kind === "document.reviewed";
  const versionId = readsVersion ? trigger.ref : undefined;
  const read = !versionId || await guarded(shipmentId, "auditor", "runAuditor", () => runAuditor(shipmentId, versionId));
  // Any activity on the shipment (and the 30-minute tick) also restarts reads cut off by a restart.
  const recovery = await guarded(shipmentId, "auditor", "recoverStaleReads", async () => {
    await recoverStaleReads(shipmentId);
  });
  const coordinated = await guarded(shipmentId, "coordinator", "runCoordinator", () => runCoordinator(shipmentId, trigger));
  const risk = await guarded(shipmentId, "risk", "runRisk", () => runRisk(shipmentId));
  if (trigger.kind === "tick" && !(read && recovery && coordinated && risk)) {
    throw new Error("One or more agents failed. See the shipment audit.");
  }
}
