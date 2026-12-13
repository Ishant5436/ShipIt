import { z } from "zod";
import { INCOTERMS, MODES } from "./options";

/** An ISO date-time string from the browser, coerced to a Date. Rejects empty and unparsable input. */
const dateTime = z
  .string({ error: "Required" })
  .min(1, "Required")
  .pipe(z.coerce.date({ error: "Enter a valid date and time" }));

const money = z.number({ error: "Enter a number" }).nonnegative("Must be zero or more").nullable().default(null);

/** Body of POST /api/shipments. Numbers are null when the field is left empty. */
export const ShipmentInput = z.object({
  title: z.string().trim().min(3, "Title needs at least 3 characters").max(120, "Title is too long"),
  origin: z.string().trim().min(2, "Origin is required").max(80, "Origin is too long"),
  destination: z.string().trim().min(2, "Destination is required").max(80, "Destination is too long"),
  mode: z.enum(MODES, { error: "Choose sea, air or road" }),
  incoterm: z.enum(INCOTERMS, { error: "Choose an incoterm" }),
  cargo: z.string().trim().min(3, "Describe the cargo").max(500, "Cargo description is too long"),
  etd: dateTime,
  cutoff: dateTime,
  invoiceValue: money,
  freightRate: money,
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "Use a 3-letter currency code")
    .transform((v) => v.toUpperCase()),
});
export type ShipmentInput = z.infer<typeof ShipmentInput>;

/** Body of POST /api/shipments/[id]/invites. */
export const InviteInput = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  name: z.string().trim().min(1, "Name is required").max(80, "Name is too long"),
  org: z.string().trim().min(1, "Organisation is required").max(120, "Organisation is too long"),
  role: z.enum(["forwarder", "cha", "transporter", "shipping_line", "warehouse"], { error: "Choose a provider role" }),
});
export type InviteInput = z.infer<typeof InviteInput>;
