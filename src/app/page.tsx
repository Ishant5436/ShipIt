import { DM_Sans, IBM_Plex_Mono, Manrope } from "next/font/google";
import { Landing } from "@/components/landing/landing";
import "./landing.css";

const body = DM_Sans({ variable: "--landing-body", subsets: ["latin"] });
const heading = Manrope({ variable: "--landing-heading", subsets: ["latin"] });
const mono = IBM_Plex_Mono({
  variable: "--landing-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export default function Home() {
  return (
    <Landing
      className={`${body.variable} ${heading.variable} ${mono.variable}`}
    />
  );
}
