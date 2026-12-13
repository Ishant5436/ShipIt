import { describe, expect, it } from "vitest";
import { inboxCounts, inboxOrder, requestView, type Bid, type ServiceRequest } from "@/lib/services";

const base = (bids: Bid[], extra: Partial<ServiceRequest> = {}): ServiceRequest => ({
  _id: "r" + Math.random(), shipmentId: "s", requester: "exporter", code: "SHP-1", route: "A → B",
  currency: "USD", service: "storage", brief: "brief", bids, createdAt: new Date(), winner: null, ...extra,
});
const bid = (providerId: string, status: Bid["status"]): Bid => ({ providerId, org: providerId, status, amount: status === "quoted" ? 100 : undefined });
const view = (r: ServiceRequest, user: string) => requestView(r, user)!;

describe("partner inbox", () => {
  it("counts each request once by the partner's own bid", () => {
    const me = "p1";
    const requests = [
      base([bid(me, "invited")]),
      base([bid(me, "quoted"), bid("p2", "quoted")]),
      base([bid(me, "quoted")], { winner: me }),
      base([bid(me, "quoted"), bid("p2", "quoted")], { winner: "p2" }),
      base([bid(me, "declined")]),
    ].map(r => view(r, me));
    expect(inboxCounts(requests, me)).toEqual({ toQuote: 1, quoted: 1, won: 1, notSelected: 1 });
  });

  it("closes a cancelled request and one where every partner declined or withdrew", () => {
    expect(view(base([bid("p1", "quoted")], { cancelledAt: new Date() }), "exporter")).toMatchObject({ closed: true, cancelled: true });
    expect(view(base([bid("p1", "declined"), bid("p2", "withdrawn")]), "exporter").closed).toBe(true);
    expect(view(base([bid("p1", "declined"), bid("p2", "quoted")]), "exporter").closed).toBe(false);
  });

  it("puts requests waiting on the user first and finished ones last", () => {
    const me = "p1";
    const waiting = view(base([bid(me, "invited")]), me);
    const sent = view(base([bid(me, "quoted")]), me);
    const done = view(base([bid(me, "quoted")], { winner: "p2" }), me);
    expect([done, sent, waiting].sort((a, b) => inboxOrder(a, me) - inboxOrder(b, me))).toEqual([waiting, sent, done]);
  });

  it("shows a partner only its own bid", () => {
    const r = view(base([bid("p1", "quoted"), bid("p2", "quoted")]), "p2");
    expect(r.bids.map(b => b.providerId)).toEqual(["p2"]);
  });
});
