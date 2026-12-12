import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("GEMINI_API_KEY", "fixture-key");
  vi.stubEnv("GEMINI_MODEL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Gemini agent provider", () => {
  it("validates tool calls and sends their results with the original signed parts", async () => {
    const { defineTool, runToolLoop, toolkit } = await import("@/agents/ai");
    const readSection = vi.fn(() => ["Customs cleared"]);
    const lookup = defineTool({
      name: "lookup",
      description: "Read one shipment section",
      properties: { section: { type: "string" } },
      required: ["section"],
      schema: z.object({ section: z.string() }),
      run: readSection,
    });
    const parts = [
      { functionCall: { name: "lookup", args: { section: "milestones" }, id: "valid" }, thoughtSignature: "signed-part" },
      { functionCall: { name: "lookup", args: { section: 2 }, id: "invalid" } },
    ];
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts } }] }))
      .mockResolvedValueOnce(Response.json({
        candidates: [{ finishReason: "STOP", content: { role: "model", parts: [
          { thought: true, text: "Internal reasoning" },
          { text: "Customs has cle" },
          { text: "ared." },
        ] } }],
      }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await runToolLoop({ system: "Use shipment tools", user: "Is customs clear?", ...toolkit(lookup) });

    expect(result).toEqual({ text: "Customs has cleared.", turns: 2, toolCalls: 2 });
    expect(readSection).toHaveBeenCalledExactlyOnceWith({ section: "milestones" });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    );
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("x-goog-api-key")).toBe("fixture-key");
    const second = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(second.contents[1]).toEqual({ role: "model", parts });
    expect(second.contents[2]).toEqual({ role: "user", parts: [
      { functionResponse: { name: "lookup", id: "valid", response: { output: ["Customs cleared"] } } },
      { functionResponse: { name: "lookup", id: "invalid", response: { error: expect.any(String) } } },
    ] });
    expect(second.tools[0].functionDeclarations[0].parametersJsonSchema.required).toEqual(["section"]);
  });

  it("translates PDF input to inline data and keeps provider error bodies out of errors", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-custom");
    const { runToolLoop } = await import("@/agents/ai");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("private provider details", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(runToolLoop({
      system: "Read the invoice",
      user: [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: "cGRm" } }],
    })).rejects.toThrow(/^Gemini request failed \(HTTP 429\)$/);

    expect(String(fetchMock.mock.calls[0][0])).toContain("/gemini-custom:generateContent");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).contents[0].parts).toEqual([
      { inlineData: { mimeType: "application/pdf", data: "cGRm" } },
    ]);
  });

  it("keeps rules mode available with neither provider configured", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const { aiAvailable, tryAi } = await import("@/agents/ai");
    const modelStep = vi.fn();
    expect(aiAvailable()).toBe(false);
    await expect(tryAi("shipment", "ask", "answer", modelStep)).resolves.toBeNull();
    expect(modelStep).not.toHaveBeenCalled();
  });
});
