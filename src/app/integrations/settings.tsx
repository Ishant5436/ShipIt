"use client";

import { useState } from "react";
import { Button, Card, CardTitle, Field, Input } from "@/components/ui";
import { apiPost } from "@/components/room/api";

export function Settings({ hasKey, canCreate, webhook }: { hasKey: boolean; canCreate: boolean; webhook: boolean }) {
  const [active, setActive] = useState(hasKey);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await fn(); }
    catch (err) { setMessage(err instanceof Error ? err.message : "Request failed"); }
    finally { setBusy(false); }
  }

  function changeKey(action: "generate" | "revoke") {
    if (active && !window.confirm("The current key will stop working immediately. Continue?")) return;
    void run(async () => {
      const result = await apiPost<{ key: string | null }>("/api/integrations/key", { action });
      setKey(result.key);
      setActive(!!result.key);
      setMessage(result.key ? "Copy the new key now. It will only be shown once." : "API key revoked.");
    });
  }

  return <>
    {message && <p role="status" className="rounded-xl bg-cream p-4">{message}</p>}
    {canCreate && <Card>
      <CardTitle>Import shipments</CardTitle>
      <form className="space-y-3" onSubmit={e => {
        e.preventDefault();
        const form = e.currentTarget;
        const file = new FormData(form).get("file");
        if (!(file instanceof File)) return;
        void run(async () => {
          if (file.size > 256000) throw new Error("CSV exceeds 256 KB");
          const res = await fetch("/api/shipments/import", { method: "POST", body: await file.text(), headers: { "Content-Type": "text/csv" } });
          const result = await res.json();
          if (!res.ok) throw new Error(result.error || "Import failed");
          setMessage("Imported or matched " + result.codes.join(", "));
          form.reset();
        });
      }}>
        <a href="/shipments-template.csv" download className="text-sm font-semibold text-teal underline">Download CSV template</a>
        <Field label="CSV file" hint="1–25 rows, up to 256 KB. Use ISO dates with a time zone. Repeat the same file to resume without duplicates.">
          <Input type="file" name="file" required accept=".csv,text/csv" />
        </Field>
        <Button disabled={busy}>Import shipments</Button>
      </form>
    </Card>}
    <Card className="space-y-3 text-sm">
      <CardTitle>Shipment API · {active ? "Key active" : "No key"}</CardTitle>
      <p>Use <code>Authorization: Bearer &lt;key&gt;</code> from your server. Keep this key private.</p>
      <p><code>GET /api/v1/shipments</code> lists shipment status and milestones visible to your account.</p>
      {canCreate && <p><code>POST /api/v1/shipments</code> creates a shipment. Send the CSV fields as JSON and reuse an Idempotency-Key header for retries.</p>}
      {key && <Input aria-label="New API key" value={key} readOnly onFocus={e => e.target.select()} />}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => changeKey("generate")}>{active ? "Replace key" : "Generate API key"}</Button>
        {active && <Button disabled={busy} variant="danger" onClick={() => changeKey("revoke")}>Revoke key</Button>}
      </div>
    </Card>
    <Card>
      <CardTitle>Signed webhooks · {webhook ? "Configured" : "Disabled"}</CardTitle>
      <p className="text-sm">The installation administrator can configure an HTTPS receiver for shipment events. Each signed event contains the event ID, shipment ID, action and timestamp.</p>
    </Card>
  </>;
}
