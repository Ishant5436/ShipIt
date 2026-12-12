import { Landing } from "@/components/landing/landing";
import { brandFonts } from "@/components/brand-fonts";
import "./landing.css";

export default function Home() {
  return <Landing className={brandFonts} />;
}
