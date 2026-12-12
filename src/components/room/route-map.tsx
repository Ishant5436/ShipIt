"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { Navigation } from "lucide-react";
import { Card, fmtDate } from "@/components/ui";
import { useRoom } from "./room-context";

const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION = process.env.NEXT_PUBLIC_MAP_TILE_ATTRIBUTION ?? "&copy; OpenStreetMap contributors";

/** Keeps a line continuous across the antimeridian (no jump from +179 to -179). */
function unwrap(points: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [lat, lon] of points) {
    const prev = out[out.length - 1];
    let l = lon;
    if (prev) while (l - prev[1] > 180) l -= 360;
    if (prev) while (prev[1] - l > 180) l += 360;
    out.push([lat, l]);
  }
  return out;
}

/**
 * Route card: origin, destination, a straight-line (great-circle) view and an
 * estimated ETA. There is no vessel tracking feed, so the marker shows
 * progress estimated from milestones and the ETD..ETA window, and the card
 * says so. Tiles need the internet; if they fail, the text still works.
 */
export function RouteMap() {
  const { room } = useRoom();
  const r = room.route;
  const el = useRef<HTMLDivElement>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const pos = r.position;
  // Realtime refetches create new arrays each time; compare by value so the
  // map is rebuilt only when the route or marker actually changes.
  const routeJson = JSON.stringify({ origin: r.origin, destination: r.destination, points: r.points, pos });

  useEffect(() => {
    const g = JSON.parse(routeJson) as {
      origin: { lat: number; lon: number; name: string } | null;
      destination: { lat: number; lon: number; name: string } | null;
      points: Array<[number, number]>;
      pos: [number, number] | null;
    };
    const origin = g.origin;
    const destination = g.destination;
    if (!origin || !destination || !el.current) return;
    let cancelled = false;
    let map: import("leaflet").Map | null = null;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { zoomControl: false, scrollWheelZoom: false, attributionControl: true });
      let errors = 0;
      L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 8 })
        .on("tileerror", () => {
          errors += 1;
          if (errors >= 3) setTilesFailed(true);
        })
        .addTo(map);
      const line = L.polyline(unwrap(g.points), { color: "#287f8e", weight: 2, dashArray: "6 6", opacity: 0.9 }).addTo(map);
      // Circle markers instead of the default image icons, which break under bundlers.
      L.circleMarker([origin.lat, origin.lon], { radius: 6, color: "#102f3d", fillColor: "#fffaf7", fillOpacity: 1, weight: 2 })
        .bindTooltip(origin.name)
        .addTo(map);
      L.circleMarker([destination.lat, destination.lon], { radius: 6, color: "#287f8e", fillColor: "#287f8e", fillOpacity: 1, weight: 2 })
        .bindTooltip(destination.name)
        .addTo(map);
      if (g.pos) {
        L.circleMarker(g.pos, { radius: 8, color: "#102f3d", fillColor: "#ffffff", fillOpacity: 1, weight: 3 })
          .bindTooltip("Shipment (estimated)")
          .addTo(map);
      }
      map.fitBounds(line.getBounds(), { padding: [28, 28] });
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [routeJson]);

  const pct = Math.round(r.progress * 100);
  return (
    <Card className="mt-5 overflow-hidden p-0">
      {r.origin && r.destination ? (
        <div ref={el} className="h-48 w-full bg-cream sm:h-56" role="img" aria-label={`Map from ${r.origin.name} to ${r.destination.name}`} />
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-ok">Route</p>
          <p className="mt-1 break-words text-[15px] font-semibold text-ink">
            {r.origin?.name ?? room.shipment.origin} <span className="text-ok">-&gt;</span> {r.destination?.name ?? room.shipment.destination}
            {r.distanceKm ? <span className="text-muted"> - about {r.distanceKm.toLocaleString("en-US")} km straight line</span> : null}
          </p>
          <p className="mt-1 text-xs text-muted">
            {r.origin && r.destination
              ? `Straight-line view, not the sea route. Marker is estimated from milestones (${pct}% of the way).`
              : "No map: these ports are not in ShipIt's port list."}
            {tilesFailed ? " Map tiles could not load (offline?)." : ""}
          </p>
        </div>
        {r.eta ? (
          <div className="text-right">
            <p className="inline-flex items-center gap-1 font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-ok">
              <Navigation className="h-3.5 w-3.5" aria-hidden />
              ETA (estimate)
            </p>
            <p className="font-display text-2xl leading-tight text-ink">{fmtDate(r.eta, false)}</p>
            <p className="text-xs text-muted">
              {r.transitDays} days from ETD, {r.etaBasis === "quote" ? "from the accepted quote" : "from distance"}
            </p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
