import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { snapshotQuery, startPolling } from "@/lib/polling";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("navigator", { onLine: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps active chat responsive and slows down an idle room", () => {
  const refresh = vi.fn();
  const stop = startPolling("room", refresh);
  vi.advanceTimersByTime(60_000);
  expect(refresh).toHaveBeenCalledTimes(12);
  vi.advanceTimersByTime(30_000);
  expect(refresh).toHaveBeenCalledTimes(14);
  window.dispatchEvent(new Event("keydown"));
  vi.advanceTimersByTime(5_000);
  expect(refresh).toHaveBeenCalledTimes(15);
  stop();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["*", "user:123"])("limits %s to two scheduled refreshes per minute", topic => {
  const refresh = vi.fn();
  const stop = startPolling(topic, refresh);
  vi.advanceTimersByTime(60_000);
  expect(refresh).toHaveBeenCalledTimes(2);
  stop();
});

it("pauses hidden or offline tabs, catches up and cleans up listeners", () => {
  const refresh = vi.fn();
  const stop = startPolling("room", refresh);
  Object.assign(document, { visibilityState: "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(60_000);
  expect(refresh).not.toHaveBeenCalled();
  Object.assign(document, { visibilityState: "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
  Object.assign(navigator, { onLine: false });
  window.dispatchEvent(new Event("offline"));
  vi.advanceTimersByTime(60_000);
  expect(refresh).toHaveBeenCalledTimes(1);
  Object.assign(navigator, { onLine: true });
  window.dispatchEvent(new Event("online"));
  expect(refresh).toHaveBeenCalledTimes(2);
  stop();
  window.dispatchEvent(new Event("online"));
  expect(vi.getTimerCount()).toBe(0);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("uses revision checks from the first poll and keeps manual and periodic full reads", () => {
  expect(snapshotQuery(true, "a/b", 100, 5100)).toBe("?since=a%2Fb");
  expect(snapshotQuery(false, "a/b", 100, 5100)).toBe("");
  expect(snapshotQuery(true, "a/b", 100, 60100)).toBe("");
  expect(snapshotQuery(true, "a/b", 100, 50)).toBe("");
});
