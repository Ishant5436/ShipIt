import { cols } from "./db";

/**
 * Allocates the next shipment code, SHP-YYYY-NNNN (FR-02).
 * findOneAndUpdate with $inc + upsert is a single atomic operation on the
 * server, so two exporters creating shipments at once never share a number.
 */
export async function nextShipmentCode(now = new Date()): Promise<string> {
  const year = now.getFullYear();
  const { counters } = await cols();
  const doc = await counters.findOneAndUpdate(
    { _id: `shipment-${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after" },
  );
  const seq = doc?.seq ?? 1;
  return formatShipmentCode(year, seq);
}

export function formatShipmentCode(year: number, seq: number): string {
  return `SHP-${year}-${String(seq).padStart(4, "0")}`;
}

/** Ensures the counter never re-issues a code that seed data already used. */
export async function bumpCounterTo(year: number, seq: number) {
  const { counters } = await cols();
  await counters.updateOne({ _id: `shipment-${year}` }, { $max: { seq } }, { upsert: true });
}
