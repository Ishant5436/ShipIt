/**
 * Single place that decides which adapter each external service uses.
 * Every service has a local mode that works with no accounts, so the demo
 * runs fully offline; setting the env var switches to the hosted service.
 */
export const env = {
  mongoUri: process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017",
  mongoDb: process.env.MONGODB_DB ?? "shipit",
  appUrl: process.env.APP_URL ?? "http://localhost:3000",
  sessionSecret: process.env.SESSION_SECRET ?? "dev-only-secret-change-me",
  cronSecret: process.env.CRON_SECRET ?? "dev-cron-secret",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  supabaseBucket: process.env.SUPABASE_BUCKET ?? "shipment-docs",
  resendKey: process.env.RESEND_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM ?? "ShipIt <onboarding@resend.dev>",
  geminiKey: process.env.GEMINI_API_KEY?.trim() ?? "",
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  aiModel: process.env.ANTHROPIC_MODEL ?? "",
};

const INSECURE_SECRETS = new Set([
  "dev-only-secret-change-me",
  "dev-cron-secret",
  "change-me",
  "change-me-to-a-long-random-string",
]);

/**
 * Returns a signing secret, refusing known defaults in production. Called
 * lazily (when a cookie is signed or the tick is checked), not at import, so
 * `next build` works without production secrets present.
 */
export function secret(name: "SESSION_SECRET" | "CRON_SECRET"): string {
  const value = name === "SESSION_SECRET" ? env.sessionSecret : env.cronSecret;
  if (process.env.NODE_ENV === "production" && (INSECURE_SECRETS.has(value) || value.length < 32)) {
    throw new Error(`${name} must be a random value of at least 32 characters in production`);
  }
  return value;
}

export const modes = {
  /**
   * Click-to-sign-in demo picker. Off unless DEMO_LOGIN=on, because it lets
   * a visitor sign in as whichever user they pick. Never enable it publicly.
   */
  demoLogin: process.env.DEMO_LOGIN === "on",
  /** Supabase Storage + Realtime need the URL and the service key. */
  supabase: Boolean(env.supabaseUrl && env.supabaseServiceKey),
  /**
   * Supabase Auth takes over sign-in, sign-up and password reset. The anon key
   * also powers browser Realtime, so SUPABASE_AUTH=off keeps ShipIt's own
   * password sign-in while Storage and Realtime still use Supabase.
   */
  supabaseAuth: Boolean(
    env.supabaseUrl && env.supabaseAnonKey && process.env.SUPABASE_AUTH?.trim().toLowerCase() !== "off",
  ),
  resend: Boolean(env.resendKey),
  /** Gemini takes precedence when configured. Anthropic also requires its model ID. */
  ai: Boolean(env.geminiKey || (env.anthropicKey && env.aiModel)),
  /** "Continue with Google" needs an OAuth web client (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET). */
  google: Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()),
};
