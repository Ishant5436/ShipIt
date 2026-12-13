/**
 * Old names, short codes and spellings that mean the same place. Shipments and
 * partner listings are free text, so "Bom", "Bombay" and "Mumbai" must compare
 * as one city when ranking partners and searching the directory.
 *
 * Longer phrases come first inside each pattern so "new delhi" is read whole.
 */
const PLACE_ALIASES: [RegExp, string][] = [
  [/\b(bom|bombay|mumbai)\b/g, "mumbai"],
  [/\b(nhava\s*sheva|jnpt|jnpa|jawaharlal\s+nehru(\s+port)?)\b/g, "nhavasheva"],
  [/\b(maa|madras|chennai)\b/g, "chennai"],
  [/\b(ccu|calcutta|kolkata)\b/g, "kolkata"],
  [/\b(blr|bangalore|bengaluru)\b/g, "bengaluru"],
  [/\b(new\s+delhi|delhi|del)\b/g, "delhi"],
  [/\b(amd|ahmedabad)\b/g, "ahmedabad"],
  [/\b(cok|cochin|kochi)\b/g, "kochi"],
  [/\b(tuticorin|thoothukudi)\b/g, "thoothukudi"],
  [/\b(vizag|visakhapatnam)\b/g, "visakhapatnam"],
  [/\b(rtm|rotterdam)\b/g, "rotterdam"],
  [/\b(dxb|dubai)\b/g, "dubai"],
  [/\b(sgsin|singapore)\b/g, "singapore"],
];

/** Lower-cases text and rewrites every known alias to one canonical place name. */
export function canonicalPlaces(text: string) {
  let out = text.toLowerCase();
  for (const [pattern, name] of PLACE_ALIASES) out = out.replace(pattern, name);
  return out;
}
