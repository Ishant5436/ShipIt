import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check, CircleAlert, ClipboardCheck, FileText, PackageCheck, Ship, Truck } from "lucide-react";
import { Logo } from "@/components/ui";
import "./landing.css";

const HANDOFFS = [
  { icon: Ship, role: "Freight forwarder", step: "Confirm the booking", detail: "Share the vessel, container, and port cutoff." },
  { icon: Truck, role: "Transporter", step: "Collect and gate in", detail: "Update pickup and arrival from the phone." },
  { icon: ClipboardCheck, role: "Customs broker", step: "Prepare the filing", detail: "Review the current documents before clearance." },
] as const;

const LANDING_LINKS = [
  { label: "Handoff", id: "workflow" },
  { label: "Documents", id: "documents" },
  { label: "Clearance", id: "clearance" },
] as const;

export default function Home() {
  return (
    <div id="top" className="landing-home">
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <Link href="/" aria-label="ShipIt home" className="landing-logo">
            <span className="landing-logo-icon">
              <Ship size={19} aria-hidden />
            </span>
            <Logo className="text-sm tracking-[0.31em]" />
          </Link>
          <nav aria-label="Main navigation" className="landing-nav-links">
            <a href="#workflow" className="landing-nav-workflow">How it works</a>
            <Link href="/login" className="landing-sign-in">
              Sign in <ArrowRight size={16} aria-hidden />
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section aria-labelledby="hero-title" className="landing-hero">
          <div className="landing-hero-media" aria-hidden="true">
            <Image
              src="/shipit-container-port.webp"
              alt=""
              fill
              preload
              unoptimized
              sizes="100vw"
              className="landing-hero-image"
            />
          </div>
          <div className="landing-hero-inner">
            <div className="landing-hero-body">
              <p className="landing-eyebrow">Export logistics workspace</p>
              <h1 id="hero-title" className="landing-hero-title">
                <span>One shipment.</span>
                <em>One digital room.</em>
              </h1>
              <p className="landing-hero-copy">Give the exporter, forwarder, transporter and customs broker the same conversation, documents and next steps.</p>
              <div className="landing-hero-actions">
                <Link href="/chat" className="landing-primary">
                  Open ShipIt <ArrowRight size={18} aria-hidden />
                </Link>
                <a href="#workflow" className="landing-secondary">
                  Follow the shipment <ArrowDown size={16} aria-hidden />
                </a>
              </div>
            </div>

            <aside aria-label="Example shipment" className="landing-hero-card">
              <div className="landing-hero-card-header">
                <span>Example shipment</span>
                <span className="landing-shipment-code">SHP-2026-0042</span>
              </div>
              <p className="landing-hero-route">
                <span>Nhava Sheva</span>
                <ArrowRight size={16} aria-hidden />
                <span className="sr-only">to</span>
                <span>Rotterdam</span>
              </p>
              <ul className="landing-hero-updates">
                <li><Check size={16} aria-hidden /> Booking confirmed</li>
                <li><CircleAlert size={16} aria-hidden /> Invoice weight mismatch</li>
              </ul>
            </aside>
          </div>
          <nav aria-label="Shipment story" className="landing-story-nav">
            {LANDING_LINKS.map(({ label, id }) => (
              <a key={id} href={`#${id}`}>{label}<ArrowDown size={13} aria-hidden /></a>
            ))}
          </nav>
        </section>

        <section id="workflow" aria-labelledby="workflow-title" className="landing-workflow">
          <div className="landing-content">
            <div className="landing-section-intro landing-reveal">
              <p className="landing-eyebrow">Booking &amp; pickup</p>
              <h2 id="workflow-title" className="landing-heading">The shipment changes hands.<br /><em>The context stays.</em></h2>
              <p>Book the freight, confirm pickup, and get the cargo to the port. Every update lands in the same shipment thread.</p>
            </div>

            <div className="landing-workflow-grid">
              <figure className="landing-handoff-photo landing-reveal">
                <Image
                  src="/shipit-port-handoff.webp"
                  alt="A loaded container truck passing through a port terminal"
                  fill
                  sizes="(max-width: 900px) 92vw, 54vw"
                  unoptimized
                  className="landing-handoff-image"
                />
                <figcaption><Truck size={17} aria-hidden /> Container handoff at the port</figcaption>
              </figure>

              <ol aria-label="Shipment handoffs" className="landing-handoffs landing-reveal">
                {HANDOFFS.map(({ icon: Icon, role, step, detail }) => (
                  <li key={role} className="landing-handoff">
                    <span className="landing-handoff-icon"><Icon size={21} aria-hidden /></span>
                    <div>
                      <p className="landing-role">{role}</p>
                      <h3>{step}</h3>
                      <p>{detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section id="documents" aria-labelledby="documents-title" className="landing-documents">
          <div className="landing-content landing-document-grid">
            <div className="landing-section-intro landing-reveal">
              <p className="landing-eyebrow">Document review</p>
              <h2 id="documents-title" className="landing-heading">Catch the mismatch <em>before customs does.</em></h2>
              <p>The Document Auditor compares the invoice and packing list, then posts discrepancies in chat so the exporter can correct the source file.</p>
            </div>

            <figure className="landing-doc-review landing-reveal">
              <figcaption><FileText size={18} aria-hidden /> Gross weight on SHP-2026-0042</figcaption>
              <dl className="landing-doc-values">
                <div><dt>Commercial invoice</dt><dd>1,250 <span>kg</span></dd></div>
                <div><dt>Packing list</dt><dd>1,180 <span>kg</span></dd></div>
              </dl>
              <div className="landing-doc-alert">
                <CircleAlert size={21} aria-hidden />
                <div>
                  <p>70 kg mismatch</p>
                  <span>Exporter to confirm the gross weight and upload a corrected version.</span>
                </div>
              </div>
            </figure>
          </div>
        </section>

        <section id="clearance" aria-labelledby="clearance-title" className="landing-clearance">
          <div className="landing-content landing-clearance-grid">
            <div className="landing-section-intro landing-reveal">
              <p className="landing-eyebrow">Customs clearance</p>
              <h2 id="clearance-title" className="landing-heading">Make the next move <em>clear.</em></h2>
              <p>Once the broker has the right paperwork, they can complete clearance in the same workspace. The forwarder sees who acted and what comes next.</p>
              <Link href="/chat" className="landing-primary">
                Open ShipIt <ArrowRight size={18} aria-hidden />
              </Link>
            </div>

            <ol aria-label="Example clearance workflow" className="landing-clearance-steps landing-reveal">
              <li>
                <span><FileText size={20} aria-hidden /></span>
                <div><h3>File the shipping bill</h3><p>Customs broker</p></div>
              </li>
              <li>
                <span><Check size={20} aria-hidden /></span>
                <div><h3>Mark customs cleared</h3><p>Customs broker</p></div>
              </li>
              <li>
                <span><PackageCheck size={20} aria-hidden /></span>
                <div><h3>Confirm loaded on vessel</h3><p>Freight forwarder</p></div>
              </li>
            </ol>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <Logo />
          <span>Built for LogiTHON 3.0 · Digital Logistics Connectivity &amp; Collaboration</span>
          <a href="#top">Back to top</a>
        </div>
      </footer>
    </div>
  );
}
