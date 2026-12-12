import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowDown, ArrowUpRight } from "lucide-react";

gsap.registerPlugin(ScrollTrigger);

const motionQuery = "(prefers-reduced-motion: reduce)";

function watchMotionPreference(update) {
  const preference = window.matchMedia(motionQuery);
  preference.addEventListener("change", update);
  return () => preference.removeEventListener("change", update);
}

export default function Hero() {
  const root = useRef(null);

  const reducedMotion = useSyncExternalStore(
    watchMotionPreference,
    () => window.matchMedia(motionQuery).matches,
    () => true,
  );

  useLayoutEffect(() => {
    if (reducedMotion) return;

    const ctx = gsap.context(() => {
      // Hero entrance animation
      gsap.from(".hero-copy > *", {
        y: 24,
        opacity: 0,
        stagger: 0.12,
        duration: 0.85,
        ease: "power3.out",
      });

      // Ocean-to-atlas scroll transition
      gsap
        .timeline({
          scrollTrigger: {
            trigger: root.current,
            start: "top top",
            end: "bottom bottom",
            scrub: true,
          },
        })
        .to(".hero-copy", { autoAlpha: 0, y: -45 }, 0)
        .to(".ocean-media", { scale: 1.12, opacity: 0.15 }, 0)
        .to(".chart-overlay", { opacity: 1 }, 0)
        .to(".hero-stage", { backgroundColor: "#E9DFCC" }, 0)
        .to(".hero-meta", { autoAlpha: 0 }, 0);
    }, root);

    return () => ctx.revert();
  }, [reducedMotion]);

  return (
    <section id="home" ref={root} className="hero-scroll">
      <div className="hero-stage">
        <div className="ocean-media" aria-hidden="true">
          <div className="ocean-water" />
          <div className="ocean-ship" />
        </div>

        {/* Gradient overlay */}
        <div className="hero-shade" />

        {/* Nautical chart overlay */}
        <div className="chart-overlay" aria-hidden="true">
          <svg viewBox="0 0 1000 600" preserveAspectRatio="xMidYMid slice">
            <defs>
              <pattern
                id="grid"
                width="55"
                height="55"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M55 0H0V55"
                  fill="none"
                  stroke="#287F8E"
                  opacity=".25"
                />
              </pattern>
            </defs>

            <rect width="1000" height="600" fill="url(#grid)" />

            {/* Nautical contour lines */}
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                d={`M-50 ${i * 55} Q250 ${
                  i * 55 - 150
                } 500 ${i * 55} T1050 ${i * 55}`}
                fill="none"
                stroke="#287F8E"
                opacity=".45"
              />
            ))}

            {/* Shipping route */}
            <path
              d="M150 450 Q450 50 850 180"
              stroke="#102F3D"
              strokeWidth="2"
              strokeDasharray="8 8"
              fill="none"
            />
          </svg>
        </div>

        {/* Main hero content */}
        <div className="hero-copy">
          <p className="eyebrow">THE CONNECTED LOGISTICS PLATFORM</p>

          <h1>
            The world moves
            <br />
            <em>better together.</em>
          </h1>

          <p className="intro">
            Every partner. Every process. Every shipment.
            <br />
            Connected through one digital platform.
          </p>

          <a className="primary" href="#ecosystem">
            Explore ShipIt
            <ArrowUpRight size={18} aria-hidden />
          </a>
        </div>

        {/* Bottom navigation and coordinates */}
        <div className="hero-meta">
          <span>19°04′ N / 72°52′ E</span>

          <a href="#ecosystem">
            Scroll to explore
            <ArrowDown size={16} aria-hidden />
          </a>

          <span>ONE SHIPMENT / ONE PLATFORM</span>
        </div>
      </div>
    </section>
  );
}
