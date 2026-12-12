import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, CircleAlert, LayoutDashboard, MessageSquare, Plane, Plus, Ship, Truck } from "lucide-react";
import { NotificationBell } from "@/components/notification-bell";
import { ButtonLink, Logo, cx } from "@/components/ui";
import { HttpError, requireMember } from "@/lib/access";
import { getSessionUser } from "@/lib/auth";
import { getRoom } from "@/server/room";
import { listShipmentsFor, type ShipmentRow } from "../dashboard/data";
import { SignOutButton } from "../dashboard/sign-out-button";
import { Conversation } from "./conversation";
import { ConversationLinkStatus } from "./conversation-link-status";
import "./workspace.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shipment chat - ShipIt" };

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ shipment?: string | string[] }>;
}) {
  const auth = await getSessionUser();
  if (!auth) redirect("/login");
  const { user, session } = auth;
  if (session.sid) redirect(`/s/${session.sid}`);

  const [rows, { shipment }] = await Promise.all([listShipmentsFor(user, session), searchParams]);
  rows.sort(compareConversations);
  const selected = typeof shipment === "string"
    ? rows.find((row) => row.shipment._id === shipment)
    : rows[0];
  if (shipment !== undefined && !selected) redirect("/chat");

  const room = selected ? await loadConversation(selected.shipment._id) : null;
  const canCreate = user.role === "exporter" || user.role === "admin";

  return (
    <div className="shipit-chat flex min-h-dvh flex-col bg-[#faf7f3] lg:grid lg:h-dvh lg:min-h-0 lg:shrink-0 lg:grid-rows-[auto_minmax(0,1fr)] lg:overflow-hidden">
      <header className="relative z-10 shrink-0 border-b border-[#dad3ce] bg-[#faf7f3]">
        <div className="mx-auto flex min-h-16 w-full max-w-[100rem] items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-4">
            <Link href="/chat" aria-label="ShipIt conversations" className="inline-flex min-h-11 shrink-0 items-center gap-2.5 sm:gap-3">
              <span aria-hidden className="grid size-8 place-items-center rounded-full bg-ink text-white sm:size-10">
                <Ship className="size-4 text-white sm:size-5" strokeWidth={1.8} />
              </span>
              <Logo className="tracking-[0.38em]!" />
            </Link>
            <span className="hidden border-l border-[#dad3ce] pl-4 text-sm font-medium text-ink-2 md:inline">Shipment workspace</span>
          </div>
          <div className="flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-2">
            <Link href="/dashboard" aria-label="Dashboard" title="Dashboard" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-transparent px-2 text-sm font-medium text-ink-2 motion-safe:transition-colors hover:border-[#dad3ce] hover:bg-white sm:px-3">
              <LayoutDashboard aria-hidden className="size-4" />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>
            <NotificationBell userId={user._id} />
            <span className="hidden max-w-32 truncate border-l border-[#dad3ce] pl-3 text-sm font-medium text-ink-2 lg:inline">{user.name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[100rem] min-w-0 flex-1 flex-col lg:grid lg:min-h-0 lg:grid-cols-[minmax(13.5rem,17rem)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        <aside className="flex min-w-0 shrink-0 flex-col border-b border-white/12 bg-[#121f2d] text-[#fffaf7] lg:min-h-0 lg:border-r lg:border-b-0" aria-labelledby="conversations-title">
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-4 pb-3 sm:px-6 lg:px-5 lg:pt-7 lg:pb-5">
            <div className="min-w-0">
              <h2 id="conversations-title" className="font-display text-[1.8rem] leading-none tracking-[-0.02em] text-[#fffaf7] lg:text-[2.2rem]">Conversations</h2>
              <p className="mt-1.5 hidden text-xs text-[#bdc2ca] lg:block">{rows.length} {rows.length === 1 ? "shipment" : "shipments"}</p>
            </div>
            {canCreate ? (
              <Link
                href="/shipments/new"
                aria-label="New shipment"
                title="New shipment"
                className="grid size-10 shrink-0 place-items-center rounded-full border border-white/20 text-[#ffcab4] motion-safe:transition-colors hover:border-[#ffcab4] hover:bg-white/8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffcab4]"
              >
                <Plus aria-hidden className="size-4" />
              </Link>
            ) : null}
          </div>
          {rows.length > 0 ? (
            <nav aria-label="Shipment conversations" className="min-w-0 overflow-x-auto [scrollbar-color:#65717d_transparent] lg:min-h-0 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain">
              <ul className="flex min-w-0 gap-2 px-4 pb-3 sm:px-6 lg:flex-col lg:gap-1.5 lg:px-3.5 lg:pb-5">
                {rows.map((row) => (
                  <ConversationLink key={row.shipment._id} row={row} selected={row.shipment._id === room?.shipment.id} />
                ))}
              </ul>
            </nav>
          ) : null}
        </aside>
        {room ? (
          <Conversation key={room.shipment.id} initial={room} />
        ) : (
          <section className="grid min-h-72 place-items-center bg-[#faf7f3] px-6 py-12 text-center">
            <div className="max-w-sm">
              <div aria-hidden className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-[#ffe4d8] text-ink">
                <MessageSquare className="size-5" />
              </div>
              <h1 className="font-display text-4xl leading-tight text-ink">No shipment conversations</h1>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                {canCreate
                  ? "Create a shipment to start a conversation with your logistics partners."
                  : "Your conversations will appear here after a shipment partner adds you to a room."}
              </p>
              {canCreate ? <ButtonLink href="/shipments/new" className="mt-5">Create shipment</ButtonLink> : null}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

async function loadConversation(id: string) {
  try {
    return await getRoom(await requireMember(id));
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    if (error.status === 401) redirect("/login");
    if (error.status === 403 || error.status === 404) notFound();
    throw error;
  }
}

function compareConversations(a: ShipmentRow, b: ShipmentRow) {
  const activeFirst = Number(b.shipment.status === "active") - Number(a.shipment.status === "active");
  return activeFirst || b.openIssues - a.openIssues || b.shipment.updatedAt.getTime() - a.shipment.updatedAt.getTime();
}

const TRANSPORT_ICON = { sea: Ship, air: Plane, road: Truck };

function ConversationLink({ row, selected }: { row: ShipmentRow; selected: boolean }) {
  const { shipment, openIssues } = row;
  const destination = shipment.destination.replace(/\s*\([A-Z0-9]+\)$/, "");
  const TransportIcon = TRANSPORT_ICON[shipment.mode];

  return (
    <li className="w-48 shrink-0 sm:w-52 lg:w-auto">
      <Link
        href={`/chat?shipment=${encodeURIComponent(shipment._id)}`}
        aria-current={selected ? "page" : undefined}
        prefetch={false}
        scroll={false}
        className={cx(
          "relative flex min-h-[4.8rem] w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left outline-offset-[-2px] motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-[#ffcab4] sm:gap-3",
          selected
            ? "border-[#ffcab4]/45 bg-[#243241] shadow-[0_3px_12px_#09131f50]"
            : "border-white/8 bg-white/3 hover:border-white/22 hover:bg-white/8",
        )}
      >
        <span
          aria-hidden
          className={cx(
            "absolute inset-y-3 left-0 w-0.5 rounded-r-full bg-[#ffcab4] motion-safe:transition-opacity",
            selected ? "opacity-100" : "opacity-0",
          )}
        />
        <span aria-hidden className={cx(
          "relative mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg motion-safe:transition-colors lg:size-8",
          selected ? "bg-[#ffcab4] text-[#121f2d]" : "border border-white/10 bg-white/8 text-[#f4d8cc]",
        )}>
          <TransportIcon className="size-4" strokeWidth={1.75} />
          <ConversationLinkStatus />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cx("block truncate text-[0.8125rem] leading-5 text-[#fffaf7]", selected ? "font-semibold" : "font-medium")}>{shipment.title}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-[#c8cad0]">
            <ArrowRight className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{destination}</span>
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-2 text-[10px] text-[#bdc2ca]">
            <span className="truncate font-mono tracking-wide">{shipment.code}</span>
            {shipment.status === "closed" ? <span className="shrink-0">Closed</span> : null}
          </span>
        </span>
        {openIssues > 0 ? (
          <span title={`${openIssues} open ${openIssues === 1 ? "issue" : "issues"}`} className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ffcab4]/12 px-1.5 py-1 text-[10px] font-semibold leading-none text-[#ffcab4]">
            <CircleAlert aria-hidden className="size-3" />
            <span aria-hidden>{openIssues}</span>
            <span className="sr-only">{openIssues === 1 ? "1 open issue" : `${openIssues} open issues`}</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
}
