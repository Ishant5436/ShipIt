import { randomBytes } from "node:crypto";
import { z } from "zod";
import { hashToken } from "@/lib/access";
import { cols } from "@/lib/db";
import { assertSameOrigin } from "@/lib/security";
import { account } from "@/server/integrations";
import { routeError } from "../../auth/route-error";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await account();
    const { action } = z.object({ action: z.enum(["generate", "revoke"]) }).parse(await req.json());
    const { apiKeys } = await cols();
    if (action === "revoke") {
      await apiKeys.deleteOne({ _id: user._id });
      return Response.json({ key: null });
    }
    const key = "shipit_" + randomBytes(32).toString("base64url");
    await apiKeys.updateOne({ _id: user._id }, { $set: { hash: hashToken(key), createdAt: new Date() } }, { upsert: true });
    return Response.json({ key }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return routeError(err);
  }
}
