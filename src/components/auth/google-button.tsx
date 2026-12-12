import { modes } from "@/lib/env";

const MESSAGES: Record<string, string> = {
  google_unavailable: "Google sign-in is not set up on this server yet.",
  google_cancelled: "Google sign-in was cancelled. Try again, or use your email and password.",
  google_expired: "That Google sign-in took too long. Please try again.",
  google_failed: "Google sign-in did not complete. Please try again.",
  google_unverified: "Your Google account email is not verified, so it cannot be used here.",
  google_admin: "Admin accounts sign in with their password.",
  google_linked: "This email is already linked to a different Google account. Sign in with your password.",
  google_rate: "Too many sign-in attempts. Wait a few minutes and try again.",
};

/** Maps an `?error=` code from the Google callback to a message; unknown codes show nothing. */
export const googleErrorMessage = (code: string | string[] | undefined) =>
  typeof code === "string" ? (MESSAGES[code] ?? null) : null;

function GoogleMark() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 48 48">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/**
 * "Continue with Google". A plain link (not next/link) so nothing prefetches
 * the start route, which sets a cookie and redirects to Google. Hidden in
 * production until the OAuth client is configured; shown disabled in
 * development with a setup hint.
 */
export function GoogleButton({ intent, label }: { intent: "login" | "signup"; label: string }) {
  if (modes.google) {
    return (
      <a href={`/api/auth/google/start?intent=${intent}`} className="shipit-auth-google">
        <GoogleMark />
        {label}
      </a>
    );
  }
  if (process.env.NODE_ENV === "production") return null;
  return (
    <div className="flex flex-col gap-1.5">
      <span role="link" aria-disabled="true" className="shipit-auth-google" data-disabled="true">
        <GoogleMark />
        {label}
      </span>
      <p className="text-center text-xs text-muted">Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to turn this on.</p>
    </div>
  );
}
