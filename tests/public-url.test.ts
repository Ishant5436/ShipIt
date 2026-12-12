import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Links sent to partners (invites, password resets) must open on the
 * partner's device. These cover the states an exporter's setup can be in.
 */
const nets: { value: Record<string, Array<{ family: string; address: string; internal: boolean }>> } = { value: {} };
vi.mock("node:os", () => ({ networkInterfaces: () => nets.value }));

const { env } = await import("../src/lib/env");
const { publicBaseUrl, isLoopbackHost, lanAddress } = await import("../src/lib/public-url");

const WIFI = { en0: [{ family: "IPv4", address: "192.168.22.119", internal: false }], lo0: [{ family: "IPv4", address: "127.0.0.1", internal: true }] };
const saved = { appUrl: env.appUrl, port: process.env.PORT, nodeEnv: process.env.NODE_ENV };

beforeEach(() => {
  nets.value = WIFI;
  env.appUrl = "http://localhost:3001"; // as in this project's .env.local
  process.env.PORT = "3000";
});
afterEach(() => {
  env.appUrl = saved.appUrl;
  process.env.PORT = saved.port;
  vi.unstubAllEnvs();
});

describe("links for partners on other devices", () => {
  it("exporter on localhost: the invite uses this Mac's Wi-Fi address and the port they are on", () => {
    expect(publicBaseUrl("http://localhost:3000")).toBe("http://192.168.22.119:3000");
    expect(publicBaseUrl("http://127.0.0.1:3000")).toBe("http://192.168.22.119:3000");
  });

  it("exporter already on the Wi-Fi address or a tunnel: that address is kept", () => {
    expect(publicBaseUrl("http://192.168.22.119:3000")).toBe("http://192.168.22.119:3000");
    expect(publicBaseUrl("https://shipit-demo.trycloudflare.com")).toBe("https://shipit-demo.trycloudflare.com");
  });

  it("no browser address (password reset email): APP_URL's wrong port is replaced by the server's real one", () => {
    expect(publicBaseUrl()).toBe("http://192.168.22.119:3000");
  });

  it("APP_URL set to a reachable address is used as is", () => {
    env.appUrl = "https://shipit.example.com/";
    expect(publicBaseUrl()).toBe("https://shipit.example.com");
  });

  it("no Wi-Fi: falls back to localhost on the real port rather than a broken one", () => {
    nets.value = { lo0: WIFI.lo0 };
    expect(lanAddress()).toBeNull();
    expect(publicBaseUrl()).toBe("http://localhost:3000");
  });

  it("production always uses APP_URL, whatever the request says", () => {
    vi.stubEnv("NODE_ENV", "production");
    env.appUrl = "https://shipit.example.com";
    expect(publicBaseUrl("http://localhost:3000")).toBe("https://shipit.example.com");
    expect(publicBaseUrl("https://evil.example")).toBe("https://shipit.example.com");
  });

  it("ignores values that are not web addresses", () => {
    expect(publicBaseUrl("javascript:alert(1)")).toBe("http://192.168.22.119:3000");
    expect(publicBaseUrl("not a url")).toBe("http://192.168.22.119:3000");
  });

  it("recognises loopback hosts", () => {
    for (const h of ["localhost", "app.localhost", "127.0.0.1", "127.1.2.3", "[::1]", "::1"]) expect(isLoopbackHost(h), h).toBe(true);
    for (const h of ["192.168.22.119", "shipit.example.com"]) expect(isLoopbackHost(h), h).toBe(false);
  });
});
