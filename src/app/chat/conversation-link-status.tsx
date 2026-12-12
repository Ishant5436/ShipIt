"use client";

import { useLinkStatus } from "next/link";
import { LoaderCircle } from "lucide-react";

export function ConversationLinkStatus() {
  const { pending } = useLinkStatus();
  if (!pending) return null;

  return (
    <span
      aria-hidden
      className="shipit-chat-route-pending pointer-events-none absolute inset-0 grid place-items-center rounded-[inherit] bg-[#164a40] text-white"
    >
      <LoaderCircle className="size-4 motion-safe:animate-spin" />
    </span>
  );
}
