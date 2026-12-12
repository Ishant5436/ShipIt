"use client";

import { useEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import Navbar from "./Navbar";
import Hero from "./Hero";
import Atlas from "./Atlas";
import Workflow from "./Workflow";
import "lenis/dist/lenis.css";

gsap.registerPlugin(ScrollTrigger);

export function Landing({ className }) {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const lenis = new Lenis({ anchors: true });
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);

    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
    };
  }, []);

  return (
    <div className={`starter-home ${className}`}>
      <Navbar />
      <main>
        <Hero />
        <Atlas />
        <Workflow />
      </main>
      <footer>
        <span>ShipIt.</span>
        <span>One shipment. One digital platform.</span>
        <a href="#home">Back to top ↑</a>
      </footer>
    </div>
  );
}
