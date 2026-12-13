import { routeError } from "@/app/api/auth/route-error";
import { hashToken } from "@/lib/access";
import { assertSameOrigin } from "@/lib/security";
import { account, importShipment, parseShipments, requireCreator } from "@/server/integrations";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await account();
    requireCreator(user);
    const inputs = parseShipments(await req.text());
    const batch = hashToken(JSON.stringify(inputs));
    const codes = [];
    for (const input of inputs) {
      try {
        codes.push((await importShipment(user, input, `csv:${batch}:${codes.length}`)).code);
      } catch (err) {
        console.error("CSV import stopped", err);
        return Response.json({ error: `Stopped at row ${codes.length + 2}. Retry with the same file to resume. Completed ${codes.join(", ") || "none"}.` }, { status: 500 });
      }
    }
    return Response.json({ codes }, { status: 201 });
  } catch (err) {
    return routeError(err);
  }
}
