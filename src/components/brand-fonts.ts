import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";

/**
 * ShipIt's type family, used on the home page, sign-in and every page after
 * sign-in: IBM Plex Sans for all text and headings (a sober, corporate face
 * made for enterprise software), IBM Plex Mono for codes, reference numbers
 * and small uppercase labels. Accent words in headings keep the heading's
 * weight and only change colour (see `.shipit-accent`).
 *
 * The CSS variable names are kept from the first design so every stylesheet
 * picks the fonts up without changes. Add `brandFonts` to a root element's
 * className to expose them below it.
 */
const body = IBM_Plex_Sans({ variable: "--landing-body", subsets: ["latin"] });
const heading = IBM_Plex_Sans({ variable: "--landing-heading", subsets: ["latin"] });
const mono = IBM_Plex_Mono({ variable: "--landing-mono", subsets: ["latin"], weight: ["400", "500", "600"] });

export const brandFonts = `${body.variable} ${heading.variable} ${mono.variable}`;
