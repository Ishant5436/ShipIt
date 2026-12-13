import { redirect } from "next/navigation";
import { AppBar, ButtonLink, Display } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { cols } from "@/lib/db";
import { webhookEnabled } from "@/lib/webhook";
import { Settings } from "./settings";

export default async function IntegrationsPage() {
  const auth = await getSessionUser();
  if (!auth) redirect("/login");
  if (auth.session.sid) redirect(`/s/${auth.session.sid}`);
  const { apiKeys } = await cols();
  const key = await apiKeys.findOne({ _id: auth.user._id }, { projection: { _id: 1 } });
  return <>
    <AppBar left={<ButtonLink href="/dashboard" variant="secondary">Dashboard</ButtonLink>} />
    <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-8">
      <Display>Integrations</Display>
      <Settings hasKey={!!key} canCreate={["admin", "exporter"].includes(auth.user.role)} webhook={webhookEnabled()} />
    </main>
  </>;
}
