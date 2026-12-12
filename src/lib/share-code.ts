/**
 * Share code format, shared by the server (lib/room-codes.ts) and the join
 * form in the browser, so both read a typed code the same way.
 *
 * New codes use ISSUE_ALPHABET: 21 characters with no look-alike pairs
 * (no 0/O/Q, 1/I/L, 2/Z, 5/S, 8/B, 6/G or U/V), so a code read off a screen
 * or said over the phone is typed the way it was shown. 21^6 is about 85
 * million codes; join attempts are rate limited, so guessing is impractical.
 *
 * Codes issued before this change used the wider CODE_ALPHABET and stay
 * valid until they expire, so input is checked against that one.
 */
export const CODE_LENGTH = 6;
export const ISSUE_ALPHABET = "34679ACDEFHJKMNPRTWXY";
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Characters that never appear in any code, with what the person probably meant. */
const NEVER_USED: Record<string, string> = { "0": "0", O: "O", "1": "1", I: "I", L: "L" };

export type TypedCode =
  | { ok: true; code: string }
  | { ok: false; reason: "empty" | "short" | "long" | "invalid_char"; chars?: string[] };

/**
 * Reads what someone typed or pasted: case, spaces, dashes of any kind, dots
 * and other punctuation are ignored ("th4 usn", "TH4–USN", "TH4.USN").
 */
export function readTypedCode(raw: unknown): TypedCode {
  if (typeof raw !== "string" || raw.length > 64) return { ok: false, reason: "invalid_char" };
  const letters = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!letters) return { ok: false, reason: "empty" };
  const bad = [...new Set([...letters].filter((ch) => !CODE_ALPHABET.includes(ch)))];
  if (bad.length) return { ok: false, reason: "invalid_char", chars: bad.map((ch) => NEVER_USED[ch] ?? ch) };
  if (letters.length < CODE_LENGTH) return { ok: false, reason: "short" };
  if (letters.length > CODE_LENGTH) return { ok: false, reason: "long" };
  return { ok: true, code: letters };
}

/** Accepts "k7q-4mx", "K7Q 4MX" and similar; returns the canonical code or null. */
export function normalizeCode(raw: unknown): string | null {
  const read = readTypedCode(raw);
  return read.ok ? read.code : null;
}

/** "K7Q4MX" -> "K7Q-4MX" for display. Partial codes format as they grow. */
export const formatCode = (code: string) => (code.length > 3 ? `${code.slice(0, 3)}-${code.slice(3)}` : code);
