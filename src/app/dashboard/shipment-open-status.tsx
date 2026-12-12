"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import { useLinkStatus } from "next/link";

export function ShipmentOpenStatus() {
  const { pending } = useLinkStatus();

  return (
    <span aria-hidden className="grid size-4 shrink-0 place-items-center">
      {pending ? (
        <LoaderCircle className="size-4 motion-safe:animate-spin" />
      ) : (
        <ArrowRight className="shipit-shipment-open-arrow size-4" />
      )}
    </span>
  );
}
