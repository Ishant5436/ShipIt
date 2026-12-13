/**
 * Demo seed for ShipIt. Run with `pnpm seed` (needs mongod running).
 *
 * Re-runnable: it drops the demo database first. As a guard it refuses to do
 * that against a non-local MONGODB_URI unless you pass --reset.
 *
 * Creates the SRS section 10.4 demo state:
 *   SHP-2026-0041  green, customs cleared
 *   SHP-2026-0042  Nhava Sheva -> Rotterdam, invoice says 1,250 kg gross while the
 *                  packing list and draft bill of lading say 1,180 kg (the Auditor
 *                  flags it), plus an overdue pickup (milestone and task) for the
 *                  transporter (the Coordinator nudges it)
 *   SHP-2026-0043  cutoff in under a day, customs not cleared, CHA task overdue (amber)
 */
process.env.SHIPIT_DISPATCH = "off";

import { closeDb, cols, getDb, newId } from "@/lib/db";
import { env } from "@/lib/env";
import { bumpCounterTo } from "@/lib/ids";
import type { MemberContext } from "@/lib/access";
import {
  completeMilestone,
  createShipment,
  createTask,
  invitePartner,
  postMessage,
  postQuote,
  uploadDocument,
  userActor,
  type CreateShipmentInput,
} from "@/lib/ops";
import type { ExtractedFields, Role, Shipment, User } from "@/lib/types";
import { randomBytes } from "node:crypto";
import { setPassword } from "@/lib/auth-flows";
import { runAuditor } from "@/agents/auditor";
import { runCoordinator } from "@/agents/coordinator";
import { runRisk } from "@/agents/risk";

const HOUR = 60 * 60 * 1000;
const now = new Date();
const at = (hours: number) => new Date(now.getTime() + hours * HOUR);

const PEOPLE: Array<Omit<User, "_id" | "createdAt">> = [
  { name: "Asha Mehta", email: "asha@ashaexports.in", org: "Asha Exports Pvt Ltd", role: "exporter", phone: "+91 98200 11111" },
  { name: "Farhan Shaikh", email: "farhan@bluewave.in", org: "BlueWave Logistics", role: "forwarder", phone: "+91 98200 22222" },
  { name: "Kavita Rao", email: "kavita@raocustoms.in", org: "Rao Customs Brokers", role: "cha", phone: "+91 98200 33333" },
  { name: "Ravi Kumar", email: "ravi@kumartransport.in", org: "Kumar Transport", role: "transporter", phone: "+91 98200 44444" },
  { name: "Mira Rao", email: "mira@carrier.example", org: "West Coast Lines", role: "shipping_line" },
  { name: "Arun Roy", email: "arun@storage.example", org: "Harbour Storage", role: "warehouse" },
  { name: "ShipIt Admin", email: "admin@shipit.dev", org: "ShipIt", role: "admin" },
];

/** Smallest valid single-page PDF with the given text lines (Helvetica). */
function makePdf(lines: string[]): Uint8Array {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const stream = `BT /F1 11 Tf 56 790 Td 16 TL ${lines.map((l) => `(${esc(l)}) '`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

function ctxFor(user: User, shipment: Shipment, role: Role): MemberContext {
  return {
    user,
    session: { uid: user._id, sid: null, exp: Math.floor(now.getTime() / 1000) + 3600 },
    member: null,
    role,
    shipment,
  };
}

async function addMember(shipmentId: string, user: User, role: Role, addedBy: string) {
  const c = await cols();
  await c.members.updateOne(
    { shipmentId, userId: user._id },
    { $setOnInsert: { _id: newId(), shipmentId, userId: user._id, role, addedBy, createdAt: now } },
    { upsert: true },
  );
}

async function reset() {
  const local = /127\.0\.0\.1|localhost/.test(env.mongoUri);
  if (!local && !process.argv.includes("--reset")) {
    throw new Error(`Refusing to drop "${env.mongoDb}" on a non-local MONGODB_URI. Re-run with --reset if you mean it.`);
  }
  const db = await getDb();
  await db.dropDatabase();
  await closeDb(); // reconnect so indexes are recreated on the fresh database
}

async function main() {
  await reset();
  const c = await cols();

  const users: Record<Role, User> = {} as Record<Role, User>;
  for (const p of PEOPLE) {
    const u: User = { _id: newId(), createdAt: now, ...p };
    await c.users.insertOne(u);
    users[p.role] = u;
    if (p.role !== "admin" && p.role !== "exporter") {
      await c.providers.insertOne({
        _id: u._id, role: p.role, org: p.org, verified: p.role !== "warehouse",
        coverage: "Mundra, Nhava Sheva, Dubai", modes: ["sea", "road"], specialties: "Textiles and containers",
      });
    }
  }
  const { exporter: asha, forwarder: farhan, cha: kavita, transporter: ravi } = users;

  // Demo password: from DEMO_PASSWORD, otherwise random per run. Never hardcoded.
  const demoPassword = process.env.DEMO_PASSWORD || `demo-${randomBytes(9).toString("base64url")}`;
  for (const u of Object.values(users)) await setPassword(u._id, demoPassword);

  const base = (over: Partial<CreateShipmentInput>): CreateShipmentInput => ({
    title: "Cotton home textiles",
    origin: "Nhava Sheva (INNSA)",
    destination: "Rotterdam (NLRTM)",
    mode: "sea",
    incoterm: "FOB",
    cargo: "Cotton bed linen, 1x20ft container",
    etd: at(96),
    cutoff: at(72),
    invoiceValue: 48500,
    freightRate: 2150,
    currency: "USD",
    ...over,
  });

  /* ---------------- SHP-2026-0041: green ---------------- */
  const s41 = await createShipment(
    asha,
    base({
      title: "Hand-knotted rugs",
      origin: "Mundra (INMUN)",
      destination: "Hamburg (DEHAM)",
      cargo: "Wool rugs, 1x40ft container",
      incoterm: "CIF",
      etd: at(130),
      cutoff: at(110),
      invoiceValue: 91200,
      freightRate: 3400,
    }),
    { code: "SHP-2026-0041", now: at(-120) },
  );
  for (const [u, role] of [[farhan, "forwarder"], [kavita, "cha"], [ravi, "transporter"]] as const) {
    await addMember(s41._id, u, role, asha._id);
  }
  for (const [key, who, role] of [
    ["booking_confirmed", farhan, "forwarder"],
    ["picked_up", ravi, "transporter"],
    ["gate_in", ravi, "transporter"],
  ] as const) {
    await completeMilestone(ctxFor(who, s41, role), key, null);
  }
  // Customs clearance is gated on the shipping bill being on file (lib/flows).
  await uploadDocument(ctxFor(kavita, s41, "cha"), {
    type: "shipping_bill",
    fileName: "shipping-bill-SB-4471209.pdf",
    mimeType: "application/pdf",
    bytes: makePdf(["SHIPPING BILL 4471209", "Port: Mundra (INMUN)", "Shipment: SHP-2026-0041", "Status: Let export order granted"]),
    extracted: null,
  });
  await completeMilestone(ctxFor(kavita, s41, "cha"), "customs_cleared", "LEO granted on ICEGATE");

  /* ---------------- SHP-2026-0042: the demo shipment ---------------- */
  const s42 = await createShipment(asha, base({}), { code: "SHP-2026-0042", now: at(-30) });
  const asCtx = ctxFor(asha, s42, "exporter");
  const invites: Array<{ who: string; url: string }> = [];
  for (const [u, role] of [[farhan, "forwarder"], [kavita, "cha"], [ravi, "transporter"]] as const) {
    const { url } = await invitePartner(asCtx, { email: u.email, name: u.name, org: u.org, role });
    invites.push({ who: `${u.name} (${role})`, url });
  }
  await completeMilestone(ctxFor(farhan, s42, "forwarder"), "booking_confirmed", "Booking BWL-77812, MSC vessel, ETD as planned");
  await createTask(s42._id, userActor(asha), {
    title: "Pick up cargo from Asha Exports, Bhiwandi warehouse",
    assigneeRole: "transporter",
    assigneeId: ravi._id,
    dueAt: at(-3),
    milestoneKey: "picked_up",
  });
  await createTask(s42._id, userActor(asha), {
    title: "Share draft shipping bill for checking",
    assigneeRole: "cha",
    assigneeId: kavita._id,
    dueAt: at(20),
  });

  const common = { consignee: "Van Dijk Home BV, Rotterdam", hs_code: "630231", incoterm: "FOB", package_count: 120 };
  const invoiceFields: ExtractedFields = { ...common, gross_weight_kg: 1250, net_weight_kg: 1130, invoice_value: 48500 };
  const packingFields: ExtractedFields = { ...common, gross_weight_kg: 1180, net_weight_kg: 1130, invoice_value: null };
  const pdfLines = (title: string, gross: number, extra: string[]) => [
    title,
    "Exporter: Asha Exports Pvt Ltd, Bhiwandi, Maharashtra",
    `Consignee: ${common.consignee}`,
    `Shipment: SHP-2026-0042   Incoterm: FOB Nhava Sheva`,
    `HS code: ${common.hs_code}   Packages: ${common.package_count} cartons`,
    `Gross weight: ${gross.toLocaleString("en-US")} kg   Net weight: 1,130 kg`,
    ...extra,
  ];
  const inv = await uploadDocument(asCtx, {
    type: "commercial_invoice",
    fileName: "invoice-AE-2026-118.pdf",
    mimeType: "application/pdf",
    bytes: makePdf(pdfLines("COMMERCIAL INVOICE AE/2026/118", 1250, ["Invoice value: USD 48,500.00"])),
    extracted: invoiceFields,
  });
  const pl = await uploadDocument(asCtx, {
    type: "packing_list",
    fileName: "packing-list-AE-2026-118.pdf",
    mimeType: "application/pdf",
    bytes: makePdf(pdfLines("PACKING LIST AE/2026/118", 1180, ["120 cartons, 20ft container MSCU 448812-3"])),
    extracted: packingFields,
  });
  // The forwarder's draft bill of lading agrees with the packing list, so the invoice is the odd one out.
  await uploadDocument(ctxFor(farhan, s42, "forwarder"), {
    type: "bill_of_lading",
    fileName: "draft-bl-MSC-BWL77812.pdf",
    mimeType: "application/pdf",
    bytes: makePdf([
      "BILL OF LADING (DRAFT) MSC BWL-77812",
      "Shipper: Asha Exports Pvt Ltd, Bhiwandi, Maharashtra",
      `Consignee: ${common.consignee}`,
      "Port of loading: Nhava Sheva (INNSA)   Port of discharge: Rotterdam (NLRTM)",
      "Container: MSCU 448812-3 (1x20ft)   Seal: ML-2291044",
      `Packages: ${common.package_count} cartons   Gross weight: 1,180 kg`,
      "Freight: Collect   Draft for shipper approval",
    ]),
    extracted: { ...common, gross_weight_kg: 1180, net_weight_kg: null, invoice_value: null },
  });
  // Due times on the open milestones; pickup is already 3 hours late.
  for (const [key, hours] of [["picked_up", -3], ["gate_in", 48], ["customs_cleared", 60], ["loaded", 96], ["bl_issued", 120], ["closed", 24 * 30]] as const) {
    await c.milestones.updateOne({ shipmentId: s42._id, key }, { $set: { dueAt: at(hours) } });
  }
  const author = (u: User, role: Role) => ({ type: "user" as const, id: u._id, name: u.name, role });
  await postMessage(s42._id, author(asha, "exporter"), "Welcome all. Invoice and packing list are uploaded. Pickup is today from Bhiwandi.");
  await postMessage(s42._id, author(farhan, "forwarder"), "Booking confirmed with MSC. Gate cutoff is in 3 days. Draft BL is in the vault for checking.");
  // 0042 is already booked: the quote that set its freight rate, and the one it beat.
  const decided = { note: null, decidedAt: at(-28), createdBy: farhan._id, createdAt: at(-29), validUntil: at(48), currency: "USD" };
  await c.quotes.insertMany([
    { _id: newId(), shipmentId: s42._id, provider: "BlueWave Logistics (MSC direct)", amount: 2150, transitDays: 24, status: "accepted", ...decided },
    { _id: newId(), shipmentId: s42._id, provider: "Oceanic Freight (Maersk)", amount: 2290, transitDays: 22, status: "declined", ...decided },
  ]);

  /* ---------------- SHP-2026-0043: amber ---------------- */
  const s43 = await createShipment(
    asha,
    base({
      title: "Engineering castings",
      origin: "Chennai (INMAA)",
      destination: "Singapore (SGSIN)",
      cargo: "Cast iron valve bodies, 8 pallets",
      incoterm: "CFR",
      etd: at(40),
      cutoff: at(20),
      invoiceValue: 26800,
      freightRate: 980,
    }),
    { code: "SHP-2026-0043", now: at(-72) },
  );
  for (const [u, role] of [[farhan, "forwarder"], [kavita, "cha"], [ravi, "transporter"]] as const) {
    await addMember(s43._id, u, role, asha._id);
  }
  for (const [key, who, role] of [
    ["booking_confirmed", farhan, "forwarder"],
    ["picked_up", ravi, "transporter"],
    ["gate_in", ravi, "transporter"],
  ] as const) {
    await completeMilestone(ctxFor(who, s43, role), key, null);
  }
  await createTask(s43._id, userActor(asha), {
    title: "File shipping bill on ICEGATE",
    assigneeRole: "cha",
    assigneeId: kavita._id,
    dueAt: at(-1),
    milestoneKey: "customs_cleared",
  });

  /* ---------------- SHP-2026-0044: waiting on booking, two open quotes ---------------- */
  const s44 = await createShipment(
    asha,
    base({
      title: "Whole spices",
      origin: "Nhava Sheva (INNSA)",
      destination: "Jebel Ali (AEJEA)",
      cargo: "Cardamom and black pepper, 1x20ft reefer",
      incoterm: "CIF",
      etd: at(150),
      cutoff: at(130),
      invoiceValue: 31750,
      freightRate: null,
    }),
    { code: "SHP-2026-0044", now: at(-6) },
  );
  for (const [u, role] of [[farhan, "forwarder"], [kavita, "cha"], [ravi, "transporter"]] as const) {
    await addMember(s44._id, u, role, asha._id);
  }
  const farhan44 = ctxFor(farhan, s44, "forwarder");
  await postQuote(farhan44, { provider: "BlueWave Logistics (MSC)", amount: 1180, currency: "USD", transitDays: 9, validUntil: at(60), note: "Reefer plug-in included; 5 days free at Jebel Ali." });
  await postQuote(farhan44, { provider: "BlueWave Logistics (Hapag-Lloyd)", amount: 1095, currency: "USD", transitDays: 12, validUntil: at(36), note: "Transshipment at Salalah." });

  await bumpCounterTo(now.getFullYear(), 44);

  /* ---------------- Agents: audit documents, nudge pickup, score health ---------------- */
  await runAuditor(s42._id, inv.version._id);
  await runAuditor(s42._id, pl.version._id);
  await runCoordinator(s42._id, { kind: "tick" });
  for (const s of [s41, s42, s43, s44]) await runRisk(s._id);
  // Leave the current issue and the pickup reminder unread.
  await c.notifications.updateMany({ kind: { $nin: ["issue", "nudge"] }, readAt: null }, { $set: { readAt: new Date() } });

  const after = await c.shipments.find({}, { projection: { code: 1, health: 1 } }).sort({ code: 1 }).toArray();
  const issues = await c.issues.find({ status: "open" }).toArray();
  console.log("\nSeeded ShipIt demo data\n");
  for (const s of after) console.log(`  ${s.code}  ${s.health.band.padEnd(5)} ${s.health.score}  ${s.health.suggestedAction ?? ""}`);
  console.log(`\n  Open issues: ${issues.map((i) => i.title).join(" | ") || "none"}`);
  console.log("\n  Magic links for SHP-2026-0042 (also in /dev/outbox):");
  for (const i of invites) console.log(`    ${i.who}: ${i.url}`);
  console.log("\n  Sign in at /login, e.g. asha@ashaexports.in (exporter).");
  console.log(`  Password for every demo user: ${demoPassword}${process.env.DEMO_PASSWORD ? " (from DEMO_PASSWORD)" : " (random; set DEMO_PASSWORD to fix it)"}\n`);
}

main()
  .then(() => closeDb())
  .catch(async (err: unknown) => {
    console.error(err);
    await closeDb();
    process.exit(1);
  });
