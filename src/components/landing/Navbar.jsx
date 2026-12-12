import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Menu, X } from "lucide-react";

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const [light, setLight] = useState(false);

  useEffect(() => {
    const update = () => {
      const atlasTop = document
        .getElementById("ecosystem")
        ?.getBoundingClientRect().top;
      setLight(atlasTop !== undefined && atlasTop < 80);
    };

    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();

    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <header className={light ? "nav light" : "nav"}>
      <a className="logo" href="#home" aria-label="ShipIt home">
        shipit<span>.</span>
      </a>
      <button
        type="button"
        className="menu"
        aria-label="Toggle navigation"
        aria-controls="landing-navigation"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
      <nav
        id="landing-navigation"
        aria-label="Main navigation"
        className={open ? "open" : ""}
        onClick={() => setOpen(false)}
      >
        <a href="#home">Home</a>
        <a href="#ecosystem">Platform</a>
        <a href="#workflow">How it works</a>
        <Link className="nav-cta" href="/login">
          Sign in <ArrowUpRight size={16} aria-hidden />
        </Link>
      </nav>
    </header>
  );
}
