/** Option lists shared by the create-shipment form (client) and its zod schema (server). */
export const INCOTERMS = ["FOB", "CIF", "EXW", "CFR", "DAP", "DDP"] as const;
export const MODES = ["sea", "air", "road"] as const;
