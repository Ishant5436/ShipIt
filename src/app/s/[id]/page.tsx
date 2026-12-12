import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, MessagesSquare } from "lucide-react";
import { AppBar } from "@/components/ui";
import { NoAccess } from "@/components/room/no-access";
import { NotificationBell } from "@/components/notification-bell";
import { RoomClient } from "@/components/room/room-client";
import { HttpError, requireMember, type MemberContext } from "@/lib/access";
import type { FlowSection } from "@/lib/flows";
import { getRoom } from "@/server/room";
import { brandFonts } from "@/components/brand-fonts";
import "./shipment-motion.css";
import "./room.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shipment room - ShipIt" };

/**
 * The shared shipment room. The access check runs here too, not only in the
 * API: signed-out visitors go to /login, non-members see a "no access" panel.
 */
export default async function RoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ section?: string | string[] }>;
}) {
  const [{ id }, { section }] = await Promise.all([params, searchParams]);

  let ctx: MemberContext;
  try {
    ctx = await requireMember(id);
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    if (err.status === 401) redirect("/login");
    return (
      <div className={`shipit-room ${brandFonts}`}>
        <NoAccess status={err.status} message={err.message} />
      </div>
    );
  }

  const room = await getRoom(ctx);
  const sections: FlowSection[] = ["timeline", "documents", "tasks", "chat", "partners", "activity"];
  if (room.can.canSeeQuotes) sections.push("quotes");
  const initialSection = sections.find((id) => id === section);
  // A magic-link session cannot open the dashboard, so it gets no back link.
  const scoped = room.isScoped;

  return (
    <div className={`shipit-room ${brandFonts}`}>
      <AppBar
        homeHref={scoped ? `/s/${id}` : "/chat"}
        left={
          <>
            {scoped ? null : (
              <Link href={`/chat?shipment=${encodeURIComponent(id)}`} className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#102f3d26] px-3.5 font-[family-name:var(--landing-heading)] text-sm font-semibold text-[#102f3d] hover:border-[#287f8e] hover:text-[#1f6773]">
                <ArrowLeft className="h-4 w-4" aria-hidden />
                <MessagesSquare className="h-4 w-4" aria-hidden />
                <span>Chat</span>
              </Link>
            )}
            <span className="truncate font-mono text-xs tracking-wider text-muted">{room.shipment.code}</span>
          </>
        }
        right={
          <span className="flex items-center gap-1">
            <span className="hidden max-w-40 truncate text-sm text-ink-2 sm:inline">{room.me.name}</span>
            <NotificationBell userId={room.me.id} />
          </span>
        }
      />
      <RoomClient key={`${id}:${initialSection ?? ""}`} initial={room} initialSection={initialSection} />
    </div>
  );
}
