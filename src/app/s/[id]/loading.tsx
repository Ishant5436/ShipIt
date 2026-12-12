import { Ship } from "lucide-react";
import { AppBar } from "@/components/ui";
import "./shipment-motion.css";

/** While ShipIt checks access and fetches the shipment room. */
export default function Loading() {
  return (
    <>
      <AppBar />
      <main className="shipit-room-skeleton mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-5 sm:px-6" aria-busy="true">
        <div role="status" className="relative flex min-h-44 items-center gap-3 overflow-hidden rounded-3xl border border-[#354555] bg-[#121f2d] px-5 text-[#fffaf7] sm:px-7">
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full border border-[#ffcab4]/35 bg-white/8 text-[#ffcab4]">
            <Ship className="size-5" />
          </span>
          <span className="font-display text-3xl">Opening shipment</span>
        </div>
        <div className="mt-5 grid gap-4 lg:grid-cols-2" aria-hidden>
          <div className="h-68 rounded-3xl border border-[#e7d9ce] bg-paper" />
          <div className="h-68 rounded-3xl border border-[#e7d9ce] bg-paper" />
        </div>
      </main>
    </>
  );
}
