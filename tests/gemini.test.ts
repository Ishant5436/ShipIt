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

  it("retries a rate limit after the wait Google asks for, but not a daily quota", async () => {
    const { runToolLoop } = await import("@/agents/ai");
    const limited = (delay: string) =>
      Response.json({ error: { code: 429, details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: delay }] } }, { status: 429 });
    const ok = () => Response.json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: "Read." }] } }] });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(limited("0.01s")).mockResolvedValueOnce(ok());
    vi.stubGlobal("fetch", fetchMock);
    await expect(runToolLoop({ system: "s", user: "u", retries: 2 })).resolves.toMatchObject({ text: "Read." });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const daily = vi.fn<typeof fetch>().mockResolvedValue(limited("3600s"));
    vi.stubGlobal("fetch", daily);
    await expect(runToolLoop({ system: "s", user: "u", retries: 2 })).rejects.toThrow(/HTTP 429/);
    expect(daily).toHaveBeenCalledTimes(1);

    const noRetry = vi.fn<typeof fetch>().mockResolvedValueOnce(limited("0.01s"));
    vi.stubGlobal("fetch", noRetry);
    await expect(runToolLoop({ system: "s", user: "u" })).rejects.toThrow(/HTTP 429/);
    expect(noRetry).toHaveBeenCalledTimes(1);
  });

  it("stops after the tool call when stopWhen says so, without a second request", async () => {
    const { defineTool, runToolLoop, toolkit } = await import("@/agents/ai");
    let got: unknown = null;
    const record = defineTool({
      name: "record",
      description: "Record",
      properties: { n: { type: "number" } },
      required: ["n"],
      schema: z.object({ n: z.number() }),
      run: (input) => {
        got = input;
        return { ok: true };
      },
    });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ functionCall: { name: "record", args: { n: 3480 } } }] } }],
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(runToolLoop({ system: "s", user: "u", ...toolkit(record), stopWhen: () => got !== null })).resolves.toMatchObject({ toolCalls: 1 });
    expect(got).toEqual({ n: 3480 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("names the finish reason when a reply is cut off", async () => {
    const { runToolLoop } = await import("@/agents/ai");
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      candidates: [{ finishReason: "MALFORMED_FUNCTION_CALL", content: { role: "model", parts: [] } }],
    })));
    await expect(runToolLoop({ system: "s", user: "u" })).rejects.toThrow("Gemini did not complete its response (MALFORMED_FUNCTION_CALL)");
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
