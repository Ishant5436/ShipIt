/** Serverless fallback only. Realtime broadcasts still arrive immediately. */
function pollDelay(topic: string, idleMs: number) {
  if (topic === "*" || topic.startsWith("user:")) return 30_000;
  return idleMs < 60_000 ? 5_000 : 15_000;
}

/** Use the server-rendered snapshot for the first poll too. Periodically
 * reload all fields for time-sensitive changes that don't bump a revision. */
export function snapshotQuery(poll: boolean, revision: string, lastFull: number, now: number) {
  const age = now - lastFull;
  return poll && age >= 0 && age < 60_000 ? `?since=${encodeURIComponent(revision)}` : "";
}

/** Pause background tabs, then check once on return and restart the timer. */
export function startPolling(shipmentId: string, refresh: () => void) {
  let lastActivity = Date.now();
  let timer: ReturnType<typeof setTimeout>;
  function schedule() {
    clearTimeout(timer);
    if (document.visibilityState !== "visible" || !navigator.onLine) return false;
    timer = setTimeout(tick, pollDelay(shipmentId, Date.now() - lastActivity));
    return true;
  }
  function tick() {
    if (schedule()) refresh();
  }
  const activity = () => {
    const priorDelay = pollDelay(shipmentId, Date.now() - lastActivity);
    lastActivity = Date.now();
    if (priorDelay > pollDelay(shipmentId, 0)) schedule();
  };
  const catchUp = () => {
    lastActivity = Date.now();
    tick();
  };
  schedule();
  window.addEventListener("pointerdown", activity);
  window.addEventListener("keydown", activity);
  document.addEventListener("visibilitychange", catchUp);
  window.addEventListener("online", catchUp);
  window.addEventListener("offline", schedule);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("pointerdown", activity);
    window.removeEventListener("keydown", activity);
    document.removeEventListener("visibilitychange", catchUp);
    window.removeEventListener("online", catchUp);
    window.removeEventListener("offline", schedule);
  };
}
