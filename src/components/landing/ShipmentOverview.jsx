import { useState } from "react";

const nodes = [
  { label: "Exporter", x: 360, y: 72 },
  { label: "Forwarder", x: 585, y: 181 },
  { label: "Customs", x: 585, y: 385 },
  { label: "Transporter", x: 360, y: 494 },
  { label: "Documents", x: 135, y: 385 },
  { label: "Importer", x: 135, y: 181 },
];

const hub = { x: 360, y: 283 };
const comparisons = [
  {
    label: "Without ShipIt",
    summary:
      "Partners exchange shipment details across separate channels. Updates and documents are spread across multiple places.",
  },
  {
    label: "With ShipIt",
    summary:
      "Partners share one shipment room for updates, documents and next steps.",
  },
];

function ShipmentDiagram({ connected }) {
  return (
    <div className="shipment-overview-diagram" id="shipment-overview-network">
      <svg viewBox="0 0 720 566" aria-hidden="true">
        {connected ? (
          <>
            <circle
              className="shipment-overview-orbit"
              cx={hub.x}
              cy={hub.y}
              r="214"
            />
            <g className="shipment-overview-spokes">
              {nodes.map(({ label, x, y }) => (
                <line key={label} x1={hub.x} y1={hub.y} x2={x} y2={y} />
              ))}
            </g>
            <circle
              className="shipment-overview-ring"
              cx={hub.x}
              cy={hub.y}
              r="86"
            />
            <circle
              className="shipment-overview-hub"
              cx={hub.x}
              cy={hub.y}
              r="69"
            />
            <text className="shipment-overview-brand" x={hub.x} y={hub.y}>
              ShipIt.
            </text>
          </>
        ) : (
          <>
            <g className="shipment-overview-separate">
              <path d="M360 72 Q211 63 135 181" />
              <path d="M585 181 Q631 283 585 385" />
              <path d="M135 385 Q215 499 360 494" />
            </g>
            <text className="shipment-overview-fragmented" x={hub.x} y={hub.y}>
              Separate channels
            </text>
          </>
        )}
        {nodes.map(({ label, x, y }) => (
          <g
            key={label}
            className="shipment-overview-node"
            transform={`translate(${x} ${y})`}
          >
            <rect x="-91" y="-26" width="182" height="52" rx="7" />
            <text>{label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function ShipmentOverview() {
  const [view, setView] = useState(1);

  return (
    <section
      className="shipment-overview"
      aria-labelledby="shipment-overview-title"
    >
      <div className="shipment-overview-copy">
        <p className="eyebrow">Example shipment overview</p>
        <h3 id="shipment-overview-title">
          From fragmented <em>to connected.</em>
        </h3>
        <p className="shipment-overview-summary" aria-live="polite">
          {comparisons[view].summary}
        </p>
        <div
          className="shipment-overview-switch"
          role="group"
          aria-label="Compare shipment workflows"
        >
          {comparisons.map(({ label }, index) => (
            <button
              key={label}
              type="button"
              aria-pressed={view === index}
              aria-controls="shipment-overview-network"
              onClick={() => setView(index)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ShipmentDiagram connected={view === 1} />
    </section>
  );
}
