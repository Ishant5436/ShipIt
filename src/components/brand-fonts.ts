import { DM_Sans, IBM_Plex_Mono, Instrument_Serif, Manrope } from "next/font/google";

/**
 * The landing hero's typefaces, shared by sign-in, dashboard and chat:
 * Manrope for headings, DM Sans for text, IBM Plex Mono for codes and
 * Instrument Serif italic for the accent words. Add `brandFonts` to a root
 * element's className to expose the CSS variables below it.
 */
const body = DM_Sans({ variable: "--landing-body", subsets: ["latin"] });
const heading = Manrope({ variable: "--landing-heading", subsets: ["latin"] });
const mono = IBM_Plex_Mono({ variable: "--landing-mono", subsets: ["latin"], weight: ["400", "500"] });
const serif = Instrument_Serif({ variable: "--brand-serif", subsets: ["latin"], weight: "400", style: "italic" });

export const brandFonts = `${body.variable} ${heading.variable} ${mono.variable} ${serif.variable}`;
