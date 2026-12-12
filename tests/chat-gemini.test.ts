import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerGeminiMention, projectGeminiRoom } from "@/agents/chat-gemini";
import { HttpError, type MemberContext } from "@/lib/access";
import { parseGeminiMention } from "@/lib/gemini-chat";
import { POST } from "@/app/api/shipments/[id]/messages/route";
import type { RoomData } from "@/server/room";

const deps = vi.hoisted(() => ({
  getRoom: vi.fn(),
  runToolLoop: vi.fn(),
  reportAgentError: vi.fn(),
  requireMember: vi.fn(),
  requireChatAccess: vi.fn(),
  postMessage: vi.fn(),
  env: { geminiKey: "fixture-key" },
}));

vi.mock("@/server/room", async (original) => ({
  ...await original<typeof import("@/server/room")>(),
  getRoom: deps.getRoom,
}));
vi.mock("@/lib/access", async (original) => ({
  ...await original<typeof import("@/lib/access")>(),
  requireMember: deps.requireMember,
}));
vi.mock("@/lib/room-codes", () => ({ requireChatAccess: deps.requireChatAccess }));
vi.mock("@/agents/ai", () => deps);
vi.mock("@/lib/env", () => ({ env: deps.env, modes: {} }));
vi.mock("@/lib/ops", () => ({ postMessage: deps.postMessage }));

const date = "2026-12-12T05:00:00.000Z";
const ctx = {
  shipment: { _id: "shipment1", invoiceValue: 78000, freightRate: 7160 },
  role: "exporter",
  user: { _id: "user1", name: "Exporter" },
} as MemberContext;

const room = {
  shipment: { code: "SHP-42", invoiceValue: 78000, freightRate: 7160, status: "active", cutoff: date, etd: date,
    health: { band: "amber", reasons: ["One task overdue"] } },
  documents: [{ type: "commercial_invoice", name: "private-filename", currentVersion: 1,
    versions: [{ version: 1, approval: { status: "approved" }, extracted: { invoice_value: 78000 } }] }],
  milestones: [{ key: "customs_cleared", label: "Customs clearance", ownerRole: "cha", status: "pending", dueAt: date, note: "private-note" }],
  tasks: [{ title: "File shipping bill", assigneeRole: "cha", status: "open", dueAt: date }],
  issues: [{ kind: "document_mismatch", severity: "high", status: "open", detail: "private-issue" }],
  members: [{ email: "private@example.com" }],
  messages: [{ body: "private-history" }],
} as unknown as RoomData;

function post(body: string) {
  return POST(new Request("http://localhost/api/shipments/shipment1/messages", {
    method: "POST", body: JSON.stringify({ body }),
  }), { params: Promise.resolve({ id: "shipment1" }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  deps.env.geminiKey = "fixture-key";
  deps.getRoom.mockResolvedValue(room);
  deps.requireMember.mockResolvedValue(ctx);
  // The messages route checks chat access: members go through requireMember.
  deps.requireChatAccess.mockImplementation(async (id: string) => {
    const member = await deps.requireMember(id);
    return { kind: "member", user: member.user, session: {}, shipment: member.shipment, ctx: member };
  });
  deps.postMessage.mockResolvedValue({ _id: "message1" });
});

describe("Gemini shipment chat", () => {
  it("matches explicit mentions and leaves emails, other handles and regular text alone", () => {
    expect(parseGeminiMention(" @Gemini,  show the milestones ")).toBe("show the milestones");
    expect(parseGeminiMention("@gemini")).toBe("");
    expect(parseGeminiMention("@gemini-team")).toBeNull();
    expect(parseGeminiMention("a@gemini.com")).toBeNull();
    expect(parseGeminiMention("Can @gemini help?")).toBeNull();
  });

  it("posts a named reply with the document checklist from the shared view", async () => {
    const response = await post("@gemini documents");
    expect(response.status).toBe(201);
    expect(deps.getRoom).toHaveBeenCalledWith(expect.objectContaining({ role: "transporter" }));
    expect(deps.postMessage).toHaveBeenCalledTimes(2);
    const [, author, reply] = deps.postMessage.mock.calls[1];
    expect(author).toMatchObject({ type: "agent", id: "agent:gemini", name: "Gemini" });
    expect(reply).toContain("Commercial invoice");
    expect(reply).toContain("Shipping bill");
    expect(deps.runToolLoop).not.toHaveBeenCalled();
  });

  it("uses Gemini for natural questions and includes only the public context", async () => {
    deps.runToolLoop.mockResolvedValue({ text: "File the shipping bill for customs clearance." });
    expect(await answerGeminiMention(ctx, "What should we do with the freight rate 7160?")).toContain("shipping bill");
    const input = deps.runToolLoop.mock.calls[0][0].user;
    expect(input).toContain("File shipping bill");
    expect(input).toContain("[restricted]");
    expect(input).not.toMatch(/78000|7160|private/);
    expect(JSON.stringify(projectGeminiRoom(room))).not.toMatch(/78000|7160|private/);
  });

  it("uses the configured Gemini provider for a greeting sent from chat", async () => {
    deps.runToolLoop.mockResolvedValue({ text: "Hello from Gemini!" });
    expect((await post("@gemini hello")).status).toBe(201);
    expect(deps.runToolLoop).toHaveBeenCalledWith(expect.objectContaining({
      user: expect.stringContaining('"question":"hello"'),
    }));
    expect(deps.postMessage.mock.calls[1][2]).toBe("Hello from Gemini!");
  });

  it("responds to greetings and common shipment questions when no key is set", async () => {
    deps.env.geminiKey = "";
    expect((await post("@gemini hello")).status).toBe(201);
    expect(deps.postMessage.mock.calls[1][2]).toMatch(/^Hi!.*aren’t configured/);
    expect(deps.getRoom).not.toHaveBeenCalled();
    const answer = await answerGeminiMention(ctx, "Which documents are on file?");
    expect(answer).toContain("Commercial invoice");
    expect(answer).toContain("aren’t configured");
    expect(deps.runToolLoop).not.toHaveBeenCalled();
  });

  it("provides a shipment answer and records an error if Gemini fails", async () => {
    const error = new Error("Gemini request failed (HTTP 429)");
    deps.runToolLoop.mockRejectedValue(error);
    const answer = await answerGeminiMention(ctx, "What is the shipment status?");
    expect(answer).toContain("SHP-42");
    expect(answer).toContain("couldn’t answer");
    expect(deps.reportAgentError).toHaveBeenCalledWith("shipment1", "gemini", "chat reply", error);
  });

  it("keeps the original message accepted if the reply cannot be saved and denies non-members", async () => {
    deps.postMessage.mockResolvedValueOnce({ _id: "message1" }).mockRejectedValueOnce(new Error("reply unavailable"));
    const sent = await post("@gemini");
    expect(sent.status).toBe(201);
    expect(await sent.json()).toEqual({ id: "message1", geminiReplied: false });
    deps.postMessage.mockClear();
    deps.requireMember.mockRejectedValueOnce(new HttpError(403, "You are not part of this shipment"));
    expect((await post("@gemini status")).status).toBe(403);
    expect(deps.postMessage).not.toHaveBeenCalled();
  });

  it("lets a chat-only guest ask Gemini from the shared, money-free view", async () => {
    const guest = { kind: "guest", user: { _id: "guest1", name: "Guest" }, session: { sid: null }, shipment: ctx.shipment };
    deps.requireChatAccess.mockResolvedValueOnce(guest);
    deps.runToolLoop.mockResolvedValue({ text: "Two documents are still missing." });
    const sent = await post("@gemini what is still missing?");
    expect(sent.status).toBe(201);
    expect(deps.postMessage.mock.calls[0][1]).toMatchObject({ type: "user", id: "guest1", role: "guest" });
    expect(deps.getRoom).toHaveBeenCalledWith(expect.objectContaining({ user: guest.user, member: null, role: "transporter" }));
    const prompt = deps.runToolLoop.mock.calls[0][0].user as string;
    expect(prompt).not.toContain("78000");
    expect(prompt).not.toContain("7160");
    expect(deps.postMessage.mock.calls[1][2]).toBe("Two documents are still missing.");
  });
});
