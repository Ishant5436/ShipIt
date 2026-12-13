import { parse } from "csv-parse/sync";
import { ShipmentInput } from "@/app/shipments/new/schema";
import { hashToken, HttpError, requireUser } from "@/lib/access";
import { cols, newId } from "@/lib/db";
import { createShipment, type CreateShipmentInput } from "@/lib/ops";
import type { User } from "@/lib/types";

export async function account() {
  const { user, session } = await requireUser();
  if (session.sid) throw new HttpError(403, "Sign in with a full account");
  return user;
}

export function requireCreator(user: User) {
  if (user.role !== "exporter" && user.role !== "admin") throw new HttpError(403, "Exporter access required");
}

export async function apiUser(req: Request) {
  const auth = req.headers.get("authorization")?.match(/^Bearer (shipit_[A-Za-z0-9_-]{43})$/i);
  if (!auth) throw new HttpError(401, "API key required");
  const c = await cols();
  const key = await c.apiKeys.findOne({ hash: hashToken(auth[1]) });
  const user = key && await c.users.findOne({ _id: key._id });
  if (!user) throw new HttpError(401, "Invalid API key");
  return user;
}

/** One durable reservation per account and operation, including unfinished imports. */
export async function importShipment(user: User, input: CreateShipmentInput, operation: string) {
  const c = await cols();
  const _id = hashToken(JSON.stringify([user._id, operation]));
  const fingerprint = hashToken(JSON.stringify(input));
  const reservation = await c.imports.findOneAndUpdate({ _id },
    { $setOnInsert: { fingerprint, shipmentId: newId(), ready: false } },
    { upsert: true, returnDocument: "after" });
  if (!reservation || reservation.fingerprint !== fingerprint) {
    throw new HttpError(409, "This import key was used for different shipment details");
  }
  if (reservation.ready) {
    const saved = await c.shipments.findOne({ _id: reservation.shipmentId });
    if (!saved) throw new HttpError(409, "The previously imported shipment is unavailable");
    return saved;
  }
  const shipment = await createShipment(user, input, { importId: reservation.shipmentId });
  await c.imports.updateOne({ _id }, { $set: { ready: true } });
  return shipment;
}

export const columns = ["title", "origin", "destination", "mode", "incoterm", "cargo", "etd", "cutoff", "currency"];

export function parseShipments(csv: string) {
  if (Buffer.byteLength(csv) > 256_000) throw new HttpError(413, "CSV exceeds 256 KB");
  let rows: string[][];
  try {
    rows = parse(csv, { bom: true, trim: true, record_delimiter: ["\r\n", "\n", "\r"], skip_empty_lines: true, max_record_size: 4096 });
  } catch {
    throw new HttpError(400, "Invalid CSV. Check the column count and quotes.");
  }
  const headers = rows.shift() ?? [];
  if (headers.length !== columns.length || !columns.every(k => headers.includes(k))) {
    throw new HttpError(400, "Expected CSV headers " + columns.join(","));
  }
  if (!rows.length || rows.length > 25) throw new HttpError(400, "Import 1 to 25 shipments at a time");
  return rows.map((row, index) => {
    const result = ShipmentInput.safeParse(Object.fromEntries(headers.map((h, i) => [h, row[i]])));
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new HttpError(400, `Row ${index + 2}, ${issue.path.join(".")} — ${issue.message}`);
    }
    return result.data;
  });
}
