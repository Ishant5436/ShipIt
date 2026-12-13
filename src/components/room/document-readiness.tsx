"use client";

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { documentReadiness } from "@/lib/analytics";
import { DOC_LABEL, ROLE_LABEL, type DocType } from "@/lib/types";
import { DOC_UPLOADERS } from "@/lib/flows";
import { useRoom } from "./room-context";

const categories = [
  { key: "approved", label: "Approved", color: "#287f8e" },
  { key: "pending", label: "Pending", color: "#cb862e" },
  { key: "rejected", label: "Rejected", color: "#b4463d" },
  { key: "missing", label: "Missing", color: "#c3c7bf" },
] as const;

export function DocumentReadiness({ onOpen }: { onOpen: (id: string | undefined, type: DocType) => void }) {
  const { room } = useRoom();
  const [filter, setFilter] = useState<(typeof categories)[number]["key"] | null>(null);
  const files = documentReadiness(room.documents, room.milestones);
  const groups = categories.map(group => ({ ...group, files: files.filter(f => f.status === group.key) }));
  const selected = groups.find(g => g.key === filter && g.files.length);
  return (
    <section aria-label="Document readiness" className="rounded-2xl border border-rose bg-paper p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="text-sm font-semibold">Document readiness</h3>
        <span className="text-xs font-medium tabular-nums">{groups[0].files.length} of {files.length} approved</span>
      </div>
      <div className="mt-2 flex gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {groups.filter(g => g.files.length).map(g =>
          <span key={g.key} className="h-2.5" style={{ flex: g.files.length, background: g.color, opacity: selected && selected.key !== g.key ? 0.35 : 1 }} />)}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1">
        {groups.map(g => <button key={g.key} type="button" disabled={!g.files.length} aria-pressed={selected?.key === g.key}
          onClick={() => setFilter(selected?.key === g.key ? null : g.key)}
          className="flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs enabled:hover:bg-cream/60 disabled:text-muted aria-pressed:bg-cream">
          <span className="size-2.5 shrink-0 rounded-full" style={{ background: g.color }} />{g.label}
          <strong className="ml-auto tabular-nums">{g.files.length}</strong>
        </button>)}
      </div>
      {selected ? <ul className="mt-2 divide-y divide-rose border-t border-rose text-sm">
        {selected.files.map(file => <li key={file.type}>
          {file.id || room.can.uploadTypes.includes(file.type) ?
            <button type="button" className="flex min-h-10 w-full items-center justify-between gap-2 py-1 text-left font-medium text-brand"
              onClick={() => onOpen(file.id, file.type)}>
              {file.id ? "" : "Upload "}{DOC_LABEL[file.type]}<ArrowUpRight aria-hidden className="size-4 shrink-0" />
            </button> :
            <p className="py-2">{DOC_LABEL[file.type]} · {DOC_UPLOADERS[file.type].map(r => ROLE_LABEL[r]).join(" / ")}</p>}
        </li>)}
      </ul> : <p className="mt-1 text-xs leading-relaxed text-muted">Includes required documents and other uploaded files. Select a status to see the list.</p>}
    </section>
  );
}
