/**
 * Route geometry and ETA estimates. Pure module (no database, no Next), so
 * it is unit tested and safe to import from server and client code.
 *
 * Honesty rules: ShipIt has no vessel tracking feed. The line on the map is
 * the straight (great-circle) line between ports, not the sea route, and the
 * ETA is an estimate from the accepted quote's transit days or, failing that,
 * from distance. The UI labels both accordingly.
 */
export type Port = { code: string; name: string; lat: number; lon: number };

/** Common ports for Indian export lanes, keyed by UN/LOCODE. Coordinates are approximate. */
export const PORTS: Record<string, Omit<Port, "code">> = {
  INNSA: { name: "Nhava Sheva", lat: 18.95, lon: 72.95 },
  INMUN: { name: "Mundra", lat: 22.74, lon: 69.72 },
  INMAA: { name: "Chennai", lat: 13.1, lon: 80.3 },
  INCOK: { name: "Kochi", lat: 9.97, lon: 76.27 },
  INTUT: { name: "Tuticorin", lat: 8.76, lon: 78.2 },
  INVTZ: { name: "Visakhapatnam", lat: 17.69, lon: 83.29 },
  INCCU: { name: "Kolkata", lat: 22.55, lon: 88.32 },
  INHZA: { name: "Hazira", lat: 21.08, lon: 72.64 },
  INPAV: { name: "Pipavav", lat: 20.91, lon: 71.51 },
  INDEL: { name: "Delhi", lat: 28.56, lon: 77.1 },
  INBOM: { name: "Mumbai", lat: 19.09, lon: 72.87 },
  NLRTM: { name: "Rotterdam", lat: 51.95, lon: 4.14 },
  DEHAM: { name: "Hamburg", lat: 53.54, lon: 9.97 },
  BEANR: { name: "Antwerp", lat: 51.27, lon: 4.33 },
  GBFXT: { name: "Felixstowe", lat: 51.96, lon: 1.33 },
  FRLEH: { name: "Le Havre", lat: 49.48, lon: 0.11 },
  ESVLC: { name: "Valencia", lat: 39.44, lon: -0.32 },
  ITGOA: { name: "Genoa", lat: 44.4, lon: 8.92 },
  EGPSD: { name: "Port Said", lat: 31.26, lon: 32.3 },
  SAJED: { name: "Jeddah", lat: 21.48, lon: 39.17 },
  AEJEA: { name: "Jebel Ali", lat: 25.01, lon: 55.06 },
  OMSLL: { name: "Salalah", lat: 16.94, lon: 54.0 },
  LKCMB: { name: "Colombo", lat: 6.95, lon: 79.84 },
  SGSIN: { name: "Singapore", lat: 1.26, lon: 103.84 },
  MYPKG: { name: "Port Klang", lat: 3.0, lon: 101.39 },
  THLCH: { name: "Laem Chabang", lat: 13.08, lon: 100.88 },
  VNSGN: { name: "Ho Chi Minh City", lat: 10.77, lon: 106.71 },
  CNSHA: { name: "Shanghai", lat: 31.36, lon: 121.62 },
  HKHKG: { name: "Hong Kong", lat: 22.3, lon: 114.17 },
  KRPUS: { name: "Busan", lat: 35.1, lon: 129.04 },
  JPTYO: { name: "Tokyo", lat: 35.62, lon: 139.78 },
  AUSYD: { name: "Sydney", lat: -33.97, lon: 151.21 },
  ZADUR: { name: "Durban", lat: -29.87, lon: 31.03 },
  USNYC: { name: "New York", lat: 40.67, lon: -74.04 },
  USSAV: { name: "Savannah", lat: 32.08, lon: -81.09 },
  USLAX: { name: "Los Angeles", lat: 33.74, lon: -118.27 },
};

/**
 * Finds the port in free text such as "Nhava Sheva (INNSA)": the UN/LOCODE in
 * parentheses wins, otherwise a port name match. Unknown ports return null
 * (the map is then hidden; nothing throws).
 */
export function parsePort(text: string): Port | null {
  const code = /\(([A-Z]{2}[A-Z0-9]{3})\)/.exec(text)?.[1];
  if (code && PORTS[code]) return { code, ...PORTS[code] };
  const lower = text.toLowerCase();
  const hit = Object.entries(PORTS).find(([, p]) => lower.includes(p.name.toLowerCase()));
  return hit ? { code: hit[0], ...hit[1] } : null;
}

const R_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function greatCircleKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point at fraction t (0..1) along the great circle from a to b. */
export function interpolate(a: { lat: number; lon: number }, b: { lat: number; lon: number }, t: number): [number, number] {
  const f = Math.max(0, Math.min(1, t));
  const d = greatCircleKm(a, b) / R_KM;
  if (d === 0) return [a.lat, a.lon];
  const A = Math.sin((1 - f) * d) / Math.sin(d);
  const B = Math.sin(f * d) / Math.sin(d);
  const [la1, lo1, la2, lo2] = [rad(a.lat), rad(a.lon), rad(b.lat), rad(b.lon)];
  const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
  const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
  const z = A * Math.sin(la1) + B * Math.sin(la2);
  return [deg(Math.atan2(z, Math.sqrt(x * x + y * y))), deg(Math.atan2(y, x))];
}

export function greatCirclePoints(a: { lat: number; lon: number }, b: { lat: number; lon: number }, n = 48): Array<[number, number]> {
  return Array.from({ length: n + 1 }, (_, i) => interpolate(a, b, i / n));
}

const DAY_MS = 24 * 3600_000;
export type EtaBasis = "quote" | "distance";

/**
 * ETA estimate. With an accepted quote, ETD + its transit days. Otherwise a
 * distance rule of thumb: sea at about 16 knots on a route about 30% longer
 * than the straight line, plus 3 days in port; air 2 days; road 500 km a day.
 */
export function estimateEta(input: {
  etd: Date;
  mode: "sea" | "air" | "road";
  distanceKm: number | null;
  quotedTransitDays: number | null;
}): { eta: Date; transitDays: number; basis: EtaBasis } | null {
  if (input.quotedTransitDays && input.quotedTransitDays > 0) {
    return { eta: new Date(input.etd.getTime() + input.quotedTransitDays * DAY_MS), transitDays: input.quotedTransitDays, basis: "quote" };
  }
  if (input.distanceKm === null) return null;
  const days =
    input.mode === "air"
      ? 2
      : input.mode === "road"
        ? Math.ceil(input.distanceKm / 500) + 1
        : Math.ceil((input.distanceKm * 1.3) / (16 * 1.852 * 24)) + 3;
  return { eta: new Date(input.etd.getTime() + days * DAY_MS), transitDays: days, basis: "distance" };
}

/**
 * Where to draw the shipment marker, from milestones and time: at origin until
 * "Loaded on vessel", then the share of ETD..ETA elapsed (capped below 1 until
 * the shipment closes), and at destination once closed.
 */
export function routeProgress(input: { loaded: boolean; closed: boolean; etd: Date; eta: Date | null; now: Date }): number {
  if (input.closed) return 1;
  if (!input.loaded || !input.eta) return 0;
  const span = input.eta.getTime() - input.etd.getTime();
  if (span <= 0) return 0.95;
  return Math.max(0, Math.min(0.95, (input.now.getTime() - input.etd.getTime()) / span));
}
