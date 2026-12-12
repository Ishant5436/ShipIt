import { useRef, useState } from "react";
import { ClipboardCheck, FileText, Pause, Play, Truck } from "lucide-react";
import ShipmentOverview from "./ShipmentOverview";
import "./workflow.css";

const steps = [
  {
    title: "Open a shipment room",
    body: "Add shipment details, invite partners and share the commercial documents.",
    icon: FileText,
  },
  {
    title: "Coordinate the handoffs",
    body: "Confirm the booking, assign pickup and keep document review in the same room.",
    icon: Truck,
  },
  {
    title: "Resolve issues early",
    body: "See which shipments need attention and follow up before the next cutoff.",
    icon: ClipboardCheck,
  },
];

const exampleRisk = { onTrack: 2, needsAttention: 2 };

const routes = [
  {
    destination: "New York",
    path: "M476 204 C364 364 236 315 149 145",
    duration: 8,
    begin: -3,
  },
  {
    destination: "Rotterdam",
    path: "M476 204 Q435 124 376 113",
    duration: 5,
    begin: -1,
  },
  {
    destination: "Shanghai",
    path: "M476 204 Q540 137 625 161",
    duration: 6,
    begin: -2,
  },
  {
    destination: "Sydney",
    path: "M476 204 Q539 316 655 316",
    duration: 7,
    begin: -4,
  },
];

const ports = [
  {
    name: "New York",
    x: 149,
    y: 145,
    labelX: 149,
    labelY: 130,
    anchor: "middle",
  },
  {
    name: "Rotterdam",
    x: 376,
    y: 113,
    labelX: 376,
    labelY: 95,
    anchor: "middle",
  },
  { name: "Mumbai", x: 476, y: 204, labelX: 490, labelY: 228, anchor: "start" },
  {
    name: "Shanghai",
    x: 625,
    y: 161,
    labelX: 634,
    labelY: 145,
    anchor: "start",
  },
  { name: "Sydney", x: 655, y: 316, labelX: 664, labelY: 340, anchor: "start" },
];

function ShipmentNetwork() {
  const map = useRef(null);
  const [paused, setPaused] = useState(false);

  function toggleMotion() {
    if (paused) map.current.unpauseAnimations();
    else map.current.pauseAnimations();
    setPaused(!paused);
  }

  return (
    <figure className="workflow-network">
      <div className="workflow-network-copy">
        <h3>Shipments in motion</h3>
        <p>Follow example routes from Mumbai to four destination ports.</p>
        <button
          type="button"
          className="workflow-motion-button"
          onClick={toggleMotion}
        >
          {paused ? (
            <Play size={16} aria-hidden />
          ) : (
            <Pause size={16} aria-hidden />
          )}
          {paused ? "Play routes" : "Pause routes"}
        </button>
      </div>
      <svg
        ref={map}
        className="workflow-map"
        viewBox="70 54 695 310"
        aria-hidden="true"
      >
        <g className="workflow-map-land">
          <path d="M88 91 142 68 214 81 249 114 228 143 197 155 177 185 142 169 134 142 105 123Z" />
          <path d="m179 184 41 8 34 30-13 43-28 28-15 46-28-43 5-40-12-29Z" />
          <path d="m341 107 39-26 91-10 77 18 60 1 54 26 41 44-25 29-47-10-25 21-29-15-28 39-30-26-30 37-23-30-32-29-51-15-22-20Z" />
          <path d="m355 160 43 7 35 27-7 30-25 50-24 14-30-36-24-44 6-31Z" />
          <path d="m582 274 45-20 48 15 25 28-19 36-41-7-40 12-24-32Z" />
        </g>
        {routes.map(({ destination, path, duration, begin }) => (
          <g key={destination}>
            <path className="workflow-map-route" d={path} />
            <circle className="workflow-map-marker" r="4">
              <animateMotion
                path={path}
                dur={`${duration}s`}
                begin={`${begin}s`}
                repeatCount="indefinite"
              />
              <animate
                attributeName="opacity"
                values="0;1;1;0"
                keyTimes="0;0.08;0.9;1"
                dur={`${duration}s`}
                begin={`${begin}s`}
                repeatCount="indefinite"
              />
            </circle>
          </g>
        ))}
        {ports.map(({ name, x, y, labelX, labelY, anchor }) => (
          <g key={name}>
            {name === "Mumbai" && (
              <circle className="workflow-map-hub" cx={x} cy={y} r="11" />
            )}
            <circle
              className="workflow-map-port"
              cx={x}
              cy={y}
              r={name === "Mumbai" ? 6 : 4}
            />
            <text x={labelX} y={labelY} textAnchor={anchor}>
              {name}
            </text>
          </g>
        ))}
      </svg>
      <figcaption>Illustrative shipping routes</figcaption>
    </figure>
  );
}

function RiskBreakdown() {
  const { onTrack, needsAttention } = exampleRisk;
  const total = onTrack + needsAttention;
  const onTrackShare = (onTrack / total) * 100;

  return (
    <figure className="workflow-chart">
      <figcaption>
        <h3>Risk breakdown</h3>
        <p>{total} example shipments by status</p>
      </figcaption>
      <div className="workflow-risk-meter" aria-hidden="true">
        <span style={{ width: `${onTrackShare}%` }} />
      </div>
      <ul className="workflow-risk-legend">
        <li>
          <span className="workflow-risk-dot" aria-hidden="true" />
          On track <strong>{onTrack}</strong>
        </li>
        <li>
          <span
            className="workflow-risk-dot"
            data-status="attention"
            aria-hidden="true"
          />
          Needs attention <strong>{needsAttention}</strong>
        </li>
      </ul>
    </figure>
  );
}

export default function Workflow() {
  return (
    <section
      className="shipit-workflow"
      id="workflow"
      aria-labelledby="workflow-title"
    >
      <div className="workflow-inner">
        <header className="workflow-header">
          <h2 id="workflow-title">How it works</h2>
          <p>
            Bring partners into one shipment room and see which handoffs,
            documents and issues need attention.
          </p>
        </header>
        <ol className="workflow-steps">
          {steps.map(({ title, body, icon: Icon }) => (
            <li key={title}>
              <Icon size={24} strokeWidth={1.6} aria-hidden />
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ol>
        <ShipmentNetwork />
        <ShipmentOverview />
        <RiskBreakdown />
      </div>
    </section>
  );
}
