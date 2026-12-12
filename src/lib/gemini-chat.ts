export const GEMINI_MENTION = "@gemini";
export const GEMINI_SKILLS = [
  { command: "status", label: "Shipment status" },
  { command: "documents", label: "Document checklist" },
  { command: "tasks", label: "Open tasks" },
  { command: "milestones", label: "Milestone progress" },
  { command: "blockers", label: "What’s blocked" },
] as const;

export type GeminiSkill = (typeof GEMINI_SKILLS)[number]["command"];

/** Only an explicit mention at the start of a message invokes Gemini. */
export function parseGeminiMention(body: string): string | null {
  const match = /^\s*@gemini(?=$|[\s,:])[\s,:]*/i.exec(body);
  return match ? body.slice(match[0].length).trim() : null;
}
