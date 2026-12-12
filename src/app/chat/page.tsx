import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, CircleAlert, LayoutDashboard, MessageSquare, Plane, Plus, Ship, Truck } from "lucide-react";
import { NotificationBell } from "@/components/notification-bell";
import { ButtonLink, Logo, cx } from "@/components/ui";
import { HttpError, requireMember } from "@/lib/access";
import { getSessionUser } from "@/lib/auth";
import { guestShipmentsFor, requireChatAccess } from "@/lib/room-codes";
import type { Shipment } from "@/lib/types";
import { getGuestChat } from "@/server/guest-chat";
import { getRoom } from "@/server/room";
import { listShipmentsFor, type ShipmentRow } from "../dashboard/data";
import { SignOutButton } from "../dashboard/sign-out-button";
import { Conversation } from "./conversation";
import { ConversationLinkStatus } from "./conversation-link-status";
import { GuestConversation } from "./guest-conversation";
import { JoinRoomButton, JoinRoomForm } from "./join-room";
import { brandFonts } from "@/components/brand-fonts";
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

  const [rows, guestRooms, { shipment }] = await Promise.all([listShipmentsFor(user, session), guestShipmentsFor(user, session), searchParams]);
  rows.sort(compareConversations);
  const memberIds = new Set(rows.map((row) => row.shipment._id));
  const guestOnly = guestRooms.filter((s) => !memberIds.has(s._id));
  const selected = typeof shipment === "string"
    ? rows.find((row) => row.shipment._id === shipment)
    : rows[0];
  const guestSelected = typeof shipment === "string" && !selected ? guestOnly.find((s) => s._id === shipment) : undefined;
  if (shipment !== undefined && !selected && !guestSelected) redirect("/chat");

  const room = selected ? await loadConversation(selected.shipment._id) : null;
  const guestChat = guestSelected ? await loadGuestChat(guestSelected._id) : null;
  const total = rows.length + guestOnly.length;
  const canCreate = user.role === "exporter" || user.role === "admin";

  return (
    <div className={`shipit-chat ${brandFonts} flex h-dvh min-h-0 flex-col overflow-hidden lg:grid lg:shrink-0 lg:grid-rows-[auto_minmax(0,1fr)]`}>
      <header className="shipit-chat-topbar relative z-10 shrink-0">
        <div className="mx-auto flex min-h-14 w-full max-w-[100rem] items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-4">
            <Link href="/chat" aria-label="ShipIt conversations" className="inline-flex min-h-11 shrink-0 items-center gap-2.5 sm:gap-3">
              <span aria-hidden className="grid size-8 place-items-center rounded-full bg-[#102f3d] text-[#e9dfcc] sm:size-10">
                <Ship className="size-4 sm:size-5" strokeWidth={1.8} />
              </span>
              <Logo className="tracking-[0.38em]!" />
            </Link>
            <span className="hidden border-l border-[#e9dfcc] pl-4 text-sm font-medium text-[#50676f] md:inline">Shipment chat</span>
          </div>
          <div className="flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-2">
            <Link href="/dashboard" aria-label="Dashboard" title="Dashboard" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-transparent px-2 text-sm font-medium text-ink-2 motion-safe:transition-colors hover:border-[#e9dfcc] hover:bg-white sm:px-3">
              <LayoutDashboard aria-hidden className="size-4" />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>
            <NotificationBell userId={user._id} />
            <span className="hidden max-w-32 truncate border-l border-[#e9dfcc] pl-3 text-sm font-medium text-ink-2 lg:inline">{user.name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto flex min-h-0 w-full max-w-[100rem] min-w-0 flex-1 flex-col lg:grid lg:min-h-0 lg:grid-cols-[minmax(14rem,17.75rem)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        <aside className="shipit-chat-inbox flex min-w-0 shrink-0 flex-col lg:min-h-0" aria-labelledby="conversations-title">
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-2 sm:px-6 lg:px-5 lg:pt-6 lg:pb-5">
            <div className="min-w-0">
              <h2 id="conversations-title" className="truncate font-display text-[1.5rem] leading-none text-[#102f3d] lg:text-[1.3rem]">Conversations</h2>
              <p className="mt-1.5 hidden text-xs text-[#50676f] lg:block">{total} {total === 1 ? "conversation" : "conversations"}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
            <JoinRoomButton compact />
            {canCreate ? (
              <Link
                href="/shipments/new"
                aria-label="New shipment"
                title="New shipment"
                className="shipit-chat-new grid size-11 shrink-0 place-items-center rounded-[0.85rem]"
              >
                <Plus aria-hidden className="size-4" />
              </Link>
            ) : null}
            </div>
          </div>
          {total > 0 ? (
            <nav aria-label="Shipment conversations" className="min-w-0 overflow-x-auto [scrollbar-color:#9db4cb_transparent] lg:min-h-0 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain">
              <ul className="flex min-w-0 gap-2 px-4 pb-3 sm:px-6 lg:flex-col lg:gap-1.5 lg:px-3 lg:pb-5">
                {rows.map((row) => (
                  <ConversationLink key={row.shipment._id} row={row} selected={row.shipment._id === room?.shipment.id} />
                ))}
                {guestOnly.map((s) => (
                  <GuestConversationLink key={s._id} shipment={s} selected={s._id === guestChat?.shipment.id} />
                ))}
              </ul>
            </nav>
          ) : null}
        </aside>
        {room ? (
          <Conversation key={room.shipment.id} initial={room} />
        ) : guestChat ? (
          <GuestConversation key={guestChat.shipment.id} initial={guestChat} />
        ) : (
          <section className="grid min-h-72 place-items-center shipit-chat-wallpaper px-6 py-12 text-center">
            <div className="max-w-sm">
              <div aria-hidden className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-[#e9dfcc] text-[#1f6773]">
                <MessageSquare className="size-5" />
              </div>
              <h1 className="font-display text-4xl leading-tight text-ink">No shipment conversations</h1>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                {canCreate
                  ? "Create a shipment to start a conversation with your logistics partners."
                  : "Your conversations will appear here after a shipment partner adds you to a room, or when you join one with a code."}
              </p>
              {canCreate ? <ButtonLink href="/shipments/new" className="mt-5">Create shipment</ButtonLink> : null}
              <div className="mt-8 rounded-[1.25rem] border border-[#e9dfcc] bg-white p-5 text-left">
                <h2 className="mb-4 text-center text-base font-bold text-[#102f3d]">Have a room code?</h2>
                <JoinRoomForm />
              </div>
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

async function loadGuestChat(id: string) {
  try {
    return await getGuestChat(await requireChatAccess(id));
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    if (error.status === 401) redirect("/login");
    if (error.status === 403 || error.status === 404) redirect("/chat");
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
        className="shipit-chat-link relative flex min-h-[4.5rem] w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left sm:gap-3"
      >
        <span aria-hidden className="shipit-chat-avatar shipit-chat-avatar-list relative" data-mode={shipment.mode}>
          <TransportIcon className="size-4" strokeWidth={1.75} />
          <ConversationLinkStatus />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cx("block truncate text-[0.8125rem] leading-5 text-[#102f3d]", selected ? "font-bold" : "font-semibold")}>{shipment.title}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-[#50676f]">
            <ArrowRight className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{destination}</span>
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-2 text-[10px] text-[#50676f]">
            <span className="truncate font-mono tracking-wide">{shipment.code}</span>
            {shipment.status === "closed" ? <span className="shrink-0">Closed</span> : null}
            {openIssues > 0 ? (
              <span title={`${openIssues} open ${openIssues === 1 ? "issue" : "issues"}`} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#faead6] px-1.5 py-1 text-[10px] font-semibold leading-none text-[#764718]">
                <CircleAlert aria-hidden className="size-3" />
                <span aria-hidden>{openIssues}</span>
                <span className="sr-only">{openIssues === 1 ? "1 open issue" : `${openIssues} open issues`}</span>
              </span>
            ) : null}
          </span>
        </span>

      </Link>
    </li>
  );
}

function GuestConversationLink({ shipment, selected }: { shipment: Shipment; selected: boolean }) {
  const destination = shipment.destination.replace(/\s*\([A-Z0-9]+\)$/, "");
  const TransportIcon = TRANSPORT_ICON[shipment.mode];
  return (
    <li className="w-48 shrink-0 sm:w-52 lg:w-auto">
      <Link
        href={`/chat?shipment=${encodeURIComponent(shipment._id)}`}
        aria-current={selected ? "page" : undefined}
        prefetch={false}
        scroll={false}
        className="shipit-chat-link relative flex min-h-[4.5rem] w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left sm:gap-3"
      >
        <span aria-hidden className="shipit-chat-avatar shipit-chat-avatar-list relative" data-mode={shipment.mode}>
          <TransportIcon className="size-4" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cx("block truncate text-[0.8125rem] leading-5 text-[#102f3d]", selected ? "font-bold" : "font-semibold")}>{shipment.title}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-[#50676f]">
            <ArrowRight className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{destination}</span>
          </span>
          <span className="mt-1 inline-flex rounded-full bg-[#f3ede1] px-1.5 py-0.5 text-[10px] font-semibold text-[#1f6773]">Guest · chat only</span>
        </span>
      </Link>
    </li>
  );
}
