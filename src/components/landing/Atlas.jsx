import { useRef, useState } from "react";
import { Package, Truck, FileCheck, Ship, Warehouse } from "lucide-react";

const roles = [
  {
    name: "Exporter",
    icon: Package,
    desc: "Create shipments and share commercial documents.",
  },
  {
    name: "Transporter",
    icon: Truck,
    desc: "Coordinate pickup and delivery to the port.",
  },
  {
    name: "Customs broker",
    icon: FileCheck,
    desc: "Review documents and coordinate customs clearance.",
  },
  {
    name: "Freight forwarder",
    icon: Ship,
    desc: "Arrange freight bookings and international cargo movement.",
  },
  {
    name: "Importer",
    icon: Warehouse,
    desc: "Receive shipment updates from export partners.",
  },
];

const waypoints = [
  [50, 210],
  [275, 85],
  [500, 180],
  [725, 85],
  [950, 150],
];

const routeLegs = [
  "C135 210 208 145 275 85",
  "C362 7 436 52 500 180",
  "C585 315 661 233 725 85",
  "C810 -54 893 -11 950 150",
];

function routeTo(waypoint) {
  return `M${waypoints[0].join(" ")} ${routeLegs.slice(0, waypoint).join(" ")}`;
}

const fullRoute = routeTo(routeLegs.length);

export default function Atlas() {
  const route = useRef(null);
  const partialRoutes = useRef([]);
  const [{ active, progress }, setSelection] = useState({
    active: 0,
    progress: 0,
  });
  const { name, desc, icon: Icon } = roles[active];

  function selectRole(index) {
    const distance = partialRoutes.current[index]?.getTotalLength() ?? 0;
    const total = route.current.getTotalLength();
    setSelection({
      active: index,
      progress: index === waypoints.length - 1 ? 1 : distance / total,
    });
  }

  return (
    <section className="atlas" id="ecosystem">
      <p className="eyebrow">THE CONNECTED ECOSYSTEM</p>
      <h2>
        One shipment.
        <br />
        <em>Every connection.</em>
      </h2>
      <p>Five perspectives. One shared workspace.</p>
      <div className="atlas-map">
        <svg id="atlas-route" viewBox="0 0 1000 300" aria-hidden="true">
          <defs>
            {waypoints.slice(1, -1).map(([x, y], i) => (
              <path
                key={`${x}-${y}`}
                ref={(node) => {
                  partialRoutes.current[i + 1] = node;
                }}
                d={routeTo(i + 1)}
              />
            ))}
          </defs>
          <path ref={route} className="atlas-route-preview" d={fullRoute} />
          <path
            className="atlas-route-selected"
            d={fullRoute}
            pathLength="1"
            style={{ strokeDashoffset: 1 - progress }}
          />
          {waypoints.map(([x, y], i) => (
            <circle
              key={roles[i].name}
              cx={x}
              cy={y}
              r={active === i ? 17 : 9}
              className="atlas-waypoint"
              data-state={active === i ? "current" : i < active ? "passed" : "upcoming"}
            />
          ))}
        </svg>
        <div className="role-buttons">
          {roles.map((r, i) => (
            <button
              type="button"
              key={r.name}
              aria-controls="atlas-route atlas-role-detail"
              aria-pressed={active === i}
              onClick={() => selectRole(i)}
            >
              {r.name}
            </button>
          ))}
        </div>
      </div>
      <div className="role-detail" id="atlas-role-detail" aria-live="polite">
        <Icon size={36} aria-hidden />
        <div>
          <h3>{name}</h3>
          <p>{desc}</p>
          {active > 0 && (
            <p className="atlas-route-caption">Example route from Exporter to {name}</p>
          )}
        </div>
      </div>
      <small>Illustrative shipment workflow</small>
    </section>
  );
}
