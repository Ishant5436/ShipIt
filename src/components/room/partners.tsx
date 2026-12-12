"use client";

import { useState, type FormEvent } from "react";
import { Check, Copy, LoaderCircle, UserPlus } from "lucide-react";
import { Button, Card, CardTitle, Field, Input, Pill, SectionLabel, Select } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { Time } from "./time";

const INVITE_ROLES = ["forwarder", "cha", "transporter"] as const;
type InviteRole = (typeof INVITE_ROLES)[number];

/** 06 / Partners: who is in the room, and for the exporter an invite form that returns a 72 h magic link. */
export function Partners() {
  const { room } = useRoom();
  return (
    <div>
      <SectionLabel index="06">Partners</SectionLabel>
      <Card className="mt-4">
        <ul className="divide-y divide-rose/60">
          {room.members.map((m) => (
            <li key={m.id} className="flex min-w-0 items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-ink">
                  {m.name}
                  {m.you ? <span className="ml-2 text-xs font-normal text-muted">(you)</span> : null}
                </p>
                <p className="break-all text-xs text-muted">
                  {m.org ? `${m.org} - ` : ""}
                  {m.email}
                </p>
              </div>
              <Pill tone={m.role === "exporter" ? "brand" : "muted"} className="shrink-0">
                {ROLE_LABEL[m.role]}
              </Pill>
            </li>
          ))}
        </ul>
      </Card>
      {room.can.canInvite ? <InviteForm /> : null}
    </div>
  );
}

function InviteForm() {
  const { room } = useRoom();
  const action = useAction();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [org, setOrg] = useState("");
  const [role, setRole] = useState<InviteRole>("transporter");
  const [invite, setInvite] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setCopied(null);
    const ok = await action.run("invite", async () => {
      const res = await apiPost<{ url: string; expiresAt: string }>(`/api/shipments/${room.shipment.id}/invites`, {
        email: email.trim(),
        name: name.trim(),
        org: org.trim(),
        role,
      });
      setInvite({ url: res.url, expiresAt: res.expiresAt });
    });
    if (ok) {
      setEmail("");
      setName("");
      setOrg("");
    }
  };

  const copy = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <Card className="mt-4">
      <CardTitle aside={<UserPlus className="h-4 w-4 text-brand" aria-hidden />}>Invite a partner</CardTitle>
      <form onSubmit={(e) => void submit(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:min-w-0">
        <Field label="Email">
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" autoComplete="off" />
        </Field>
        <Field label="Name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoComplete="off" />
        </Field>
        <Field label="Organisation">
          <Input required value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Company" autoComplete="off" />
        </Field>
        <Field label="Role">
          <Select value={role} onChange={(e) => setRole(e.target.value as InviteRole)}>
            {INVITE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={action.busy} className="w-full sm:w-auto">
            {action.busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
            Create magic link
          </Button>
          <ErrorLine message={action.error} />
        </div>
      </form>

      {invite ? (
        <div className="mt-4 rounded-xl border border-ok/40 bg-ok/5 p-3" aria-live="polite">
          <p className="text-sm font-medium text-ink">Magic link ready</p>
          <p className="mt-1 break-all rounded-lg border border-rose bg-white px-3 py-2 font-mono text-xs text-ink">{invite.url}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button type="button" variant="secondary" onClick={() => void copy()}>
              {copied === "yes" ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {copied === "yes" ? "Copied" : "Copy link"}
            </Button>
            <span className="text-xs text-muted">
              Valid 72 h, until <Time iso={invite.expiresAt} />
            </span>
          </div>
          {copied === "failed" ? <p className="mt-2 text-xs text-brand">Copy was blocked by the browser. Select the link and copy it by hand.</p> : null}
        </div>
      ) : null}
    </Card>
  );
}
