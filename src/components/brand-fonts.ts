import { Geist, Geist_Mono } from "next/font/google";

/**
 * ShipIt's one type family, used on the home page, sign-in and every page
 * after sign-in: Geist for all text and headings, Geist Mono for codes,
 * reference numbers and small uppercase labels. Accent words in headings use
 * the same family at a lighter weight in teal (see `.shipit-accent`).
 *
 * The CSS variable names are kept from the first design so every stylesheet
 * picks the new fonts up without changes. Add `brandFonts` to a root
 * element's className to expose them below it.
 */
const body = Geist({ variable: "--landing-body", subsets: ["latin"] });
const heading = Geist({ variable: "--landing-heading", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--landing-mono", subsets: ["latin"], weight: ["400", "500", "600"] });

export const brandFonts = `${body.variable} ${heading.variable} ${mono.variable}`;
