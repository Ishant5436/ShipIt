"use client";

import { useState, type FormEvent } from "react";
import { Check, Copy, LoaderCircle, UserPlus } from "lucide-react";
import { Button, ButtonLink, Card, CardTitle, Field, Input, Pill, SectionLabel, Select, cx } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { ShareRoom } from "./share-room";
import { Time } from "./time";

const INVITE_ROLES = ["forwarder", "cha", "transporter", "shipping_line", "warehouse"] as const;
type InviteRole = (typeof INVITE_ROLES)[number];

/** 06 / Partners: who is in the room, and for the exporter an invite form that returns a 72 h magic link. */
export function Partners({ workspace = false }: { workspace?: boolean } = {}) {
  const { room } = useRoom();
  return (
    <div>
      {workspace ? null : <SectionLabel index="06">Partners</SectionLabel>}
      {!room.isScoped && <ButtonLink className="my-3" href={`/services?shipment=${room.shipment.id}`}>
        {room.can.canInvite ? "Find providers & request quotes" : "Service directory & requests"}
      </ButtonLink>}
      {workspace && room.sharing ? <div className="mb-4"><ShareRoom /></div> : null}
      {workspace && room.can.canInvite ? <InviteForm workspace /> : null}
      <Card className={workspace && !room.can.canInvite ? "p-4" : "mt-4"}>
        {workspace ? <CardTitle>Shipment partners</CardTitle> : null}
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
      {!workspace && room.can.canInvite ? <InviteForm /> : null}
      {!workspace && room.sharing ? <div className="mt-4"><ShareRoom /></div> : null}
    </div>
  );
}

type InviteResult = { url: string; expiresAt: string; delivery: "sent" | "link_only" | "failed" };

function InviteForm({ workspace = false }: { workspace?: boolean } = {}) {
  const { room } = useRoom();
  const action = useAction();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [org, setOrg] = useState("");
  const [role, setRole] = useState<InviteRole | "">("");
  const [invite, setInvite] = useState<InviteResult | null>(null);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setCopied(null);
    const ok = await action.run("invite", async () => {
      const res = await apiPost<InviteResult>(`/api/shipments/${room.shipment.id}/invites`, {
        email: email.trim(),
        name: name.trim(),
        org: org.trim(),
        role,
      });
      setInvite(res);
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
    <Card className={workspace ? "p-4" : "mt-4"}>
      <CardTitle aside={<UserPlus className="size-4 text-[#24594b]" aria-hidden />}>Add partners</CardTitle>
      {room.sharing?.guests.filter(g => g.accessRequested).map(g => (
        <div key={g.id} className="mb-3 rounded-xl bg-cream p-3 text-sm">
          <strong>{g.name}</strong> requested partner access.
          <p className="break-all text-xs text-muted">{g.email}</p>
          <Button type="button" variant="secondary" className="mt-2" onClick={() => {
            setEmail(g.email); setOrg(g.org); setName(g.name); setRole(""); setInvite(null);
          }}>Fill invitation</Button>
        </div>
      ))}
      <form onSubmit={(e) => void submit(e)} className={cx("grid grid-cols-1 gap-3 [&>*]:min-w-0", !workspace && "sm:grid-cols-2")}>
        <Field label="Email">
          <Input type="email" maxLength={254} required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" autoComplete="off" />
        </Field>
        <Field label="Name">
          <Input maxLength={80} required value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoComplete="off" />
        </Field>
        <Field label="Organisation">
          <Input maxLength={120} required value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Company" autoComplete="off" />
        </Field>
        <Field label="Role">
          <Select value={role} required onChange={(e) => setRole(e.target.value as InviteRole)}>
            <option value="" disabled>Choose a partner role</option>
            {INVITE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <div className={cx(!workspace && "sm:col-span-2")}>
          <Button type="submit" disabled={action.busy} className={cx("w-full", workspace ? "shipit-chat-send" : "sm:w-auto")}>
            {action.busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
            {action.busy ? "Adding partner…" : "Add partner"}
          </Button>
          <ErrorLine message={action.error} />
        </div>
      </form>

      {invite ? (
        <div className="mt-4 rounded-xl border border-ok/40 bg-ok/5 p-3" aria-live="polite">
          <p className="text-sm font-medium text-ink">Partner added</p>
          <p className="mt-1 text-xs text-muted">
            {invite.delivery === "sent" ? "Invitation email sent. You can also share the link."
              : invite.delivery === "failed" ? "Email could not be sent. Copy and share the link below."
                : "Copy and share this invitation link."}
          </p>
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
          {copied === "failed" ? <p className="mt-2 text-xs text-danger">Copy was blocked by the browser. Select the link and copy it by hand.</p> : null}
          <LinkReach url={invite.url} />
        </div>
      ) : null}
    </Card>
  );
}

/** Says whether the partner's device can open the link (a localhost link only works on this computer). */
function LinkReach({ url }: { url: string }) {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  const local = host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.") || host === "[::1]";
  const lan = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  if (local) {
    return (
      <p className="mt-2 rounded-lg bg-[#fbe9e7] px-3 py-2 text-xs leading-relaxed text-danger">
        This link only opens on this computer. Connect this computer to Wi-Fi or set APP_URL to an address your partner can reach, then invite again.
      </p>
    );
  }
  return lan ? (
    <p className="mt-2 text-xs leading-relaxed text-muted">
      Opens on any device on the same Wi-Fi as this computer. Your partner lands straight in this shipment, chat included; no password or room code needed.
    </p>
  ) : null;
}
