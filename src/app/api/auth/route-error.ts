import { z } from "zod";
import { errorResponse } from "@/lib/access";

/**
 * Shared error mapping for the JSON route handlers in the sign-in, shipment and
 * invite endpoints. Validation problems become a 400 with a per-field message
 * map ({ error, fieldErrors }), bad JSON becomes a 400, and everything else
 * goes through errorResponse (HttpError status, or 500).
 */
export function routeError(err: unknown): Response {
  if (err instanceof z.ZodError) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!(key in fieldErrors)) fieldErrors[key] = issue.message;
    }
    return Response.json({ error: err.issues[0]?.message ?? "Invalid input", fieldErrors }, { status: 400 });
  }
  if (err instanceof SyntaxError) {
    return Response.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  return errorResponse(err);
}
