/**
 * Password policy, shared by the server (authoritative) and the reset form
 * (live hints). No Node imports, so it is safe to bundle for the browser.
 *
 * Follows NIST SP 800-63B: length over composition rules, block obvious and
 * personal passwords, allow spaces and any characters (passphrases welcome).
 */
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128; // hashing huge inputs is a cheap DoS

const COMMON = [
  "password",
  "passw0rd",
  "qwerty",
  "letmein",
  "welcome",
  "iloveyou",
  "admin",
  "shipit",
  "123456",
  "abc123",
  "monkey",
  "dragon",
];

/** Returns human-readable problems; an empty list means the password is OK. */
export function validatePassword(password: string, who: { email: string; name?: string }): string[] {
  const problems: string[] = [];
  const lower = password.toLowerCase();
  if (password.length < MIN_PASSWORD_LENGTH) problems.push(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (password.length > MAX_PASSWORD_LENGTH) problems.push(`Use at most ${MAX_PASSWORD_LENGTH} characters.`);
  if (new Set(password).size < 5) problems.push("Use more varied characters.");
  if (COMMON.some((w) => lower.includes(w))) problems.push("Avoid common words like \"password\" or \"qwerty\".");
  const local = who.email.split("@")[0]?.toLowerCase() ?? "";
  const nameParts = (who.name ?? "").toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
  if ((local.length >= 3 && lower.includes(local)) || nameParts.some((p) => lower.includes(p))) {
    problems.push("Do not include your name or email.");
  }
  return problems;
}
