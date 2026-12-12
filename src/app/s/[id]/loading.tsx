import { Ship } from "lucide-react";
import { brandFonts } from "@/components/brand-fonts";
import { AppBar } from "@/components/ui";
import "./shipment-motion.css";
import "./room.css";

/** While ShipIt checks access and fetches the shipment room. */
export default function Loading() {
  return (
    <div className={`shipit-room ${brandFonts}`}>
      <AppBar />
      <main className="shipit-room-skeleton mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-5 sm:px-6" aria-busy="true">
        <div className="h-28 rounded-3xl border border-[#102f3d1a] bg-white" aria-hidden />
        <div role="status" className="shipit-room-hero mt-5 flex min-h-44 items-center gap-3 px-5 sm:px-7">
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full border border-[#e9dfcc59] bg-white/8 text-[#e9dfcc]">
            <Ship className="size-5" />
          </span>
          <span className="font-display text-3xl">Opening shipment</span>
        </div>
        <div className="mt-5 grid gap-4 lg:grid-cols-2" aria-hidden>
          <div className="h-68 rounded-3xl border border-[#102f3d1a] bg-white" />
          <div className="h-68 rounded-3xl border border-[#102f3d1a] bg-white" />
        </div>
      </main>
    </div>
  );
}
