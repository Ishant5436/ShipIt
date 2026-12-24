import { afterEach, describe, expect, it, vi } from "vitest";

async function loadModes(vars: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(vars)) vi.stubEnv(key, value);
  return (await import("@/lib/env")).modes;
}

const SUPABASE = {
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-fixture",
  SUPABASE_SERVICE_ROLE_KEY: "service-fixture",
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Supabase modes", () => {
  it("turns on Supabase Auth by default when the URL and anon key are set", async () => {
    const modes = await loadModes({ ...SUPABASE, SUPABASE_AUTH: undefined });
    expect(modes.supabase).toBe(true);
    expect(modes.supabaseAuth).toBe(true);
  });

  it("keeps ShipIt password sign-in with SUPABASE_AUTH=off while Storage and Realtime stay on", async () => {
    for (const value of ["off", " OFF "]) {
      const modes = await loadModes({ ...SUPABASE, SUPABASE_AUTH: value });
      expect(modes.supabase).toBe(true);
      expect(modes.supabaseAuth).toBe(false);
    }
  });

  it("needs the anon key for Supabase Auth", async () => {
    const modes = await loadModes({ ...SUPABASE, NEXT_PUBLIC_SUPABASE_ANON_KEY: "", SUPABASE_AUTH: undefined });
    expect(modes.supabase).toBe(true);
    expect(modes.supabaseAuth).toBe(false);
  });
});
