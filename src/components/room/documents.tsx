"use client";

import { useRef, useState, type FormEvent } from "react";
import { Check, Download, FileText, Lock, LoaderCircle, RotateCw, TriangleExclamationPoint, Upload, X } from "lucide-react";
import { Button, Card, CardTitle, EmptyState, Field, Input, Pill, SectionLabel, Select, cx, fmtMoney } from "@/components/ui";
import { DOC_LABEL, EXTRACTED_FIELDS, type DocType, type ExtractedFieldKey } from "@/lib/types";
import { DocumentReadiness } from "./document-readiness";
import { FieldsReview } from "./fields-review";
import { FilePreview } from "./document-preview";
import type { RoomDocument, RoomVersion } from "@/server/room";
import { apiPost, uploadWithProgress } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { addToQueue, ALLOWED_MIME, MAX_FILES, repeatedTypes, sendable, type QueuedFile } from "./upload-queue";
import { Time } from "./time";


const FIELD_LABEL: Record<ExtractedFieldKey, string> = {
  consignee: "Consignee",
  hs_code: "HS code",
  gross_weight_kg: "Gross weight",
  net_weight_kg: "Net weight",
  package_count: "Packages",
  incoterm: "Incoterm",
  invoice_value: "Invoice value",
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatField(key: ExtractedFieldKey, value: string | number, currency: string): string {
  if (typeof value === "number") {
    if (key === "invoice_value") return fmtMoney(value, currency);
    if (key === "gross_weight_kg" || key === "net_weight_kg") return `${value.toLocaleString("en-US")} kg`;
    return value.toLocaleString("en-US");
  }
  return value;
}

/** 02 / Documents: upload, mismatch alerts, and every version with its extracted fields. */
type UploadSelection = { defaultType: DocType; setDefaultType: (type: DocType) => void };

export function Documents({ workspace = false, selection }: { workspace?: boolean; selection?: UploadSelection } = {}) {
  const { room } = useRoom();
  const [defaultType, setDefaultType] = useState<DocType>(room.can.uploadTypes[0] ?? "other");
  const uploadProps = selection ?? { defaultType, setDefaultType };
  const mismatches = room.issues.filter((i) => i.kind === "document_mismatch" && i.status === "open");

  return (
    <div>
      {!workspace && <SectionLabel index="02">Documents</SectionLabel>}
      <div className={cx("mb-3", !workspace && "mt-4")}>
        <DocumentReadiness onOpen={(id, type) => {
          if (!id) uploadProps.setDefaultType(type);
          const target = document.getElementById(id ? `room-document-${id}` : "room-document-file");
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: "center" });
        }} />
      </div>
      {room.shipment.status === "closed" ? (
        <p className="text-sm text-muted">Shipment closed. Documents are read-only.</p>
      ) : workspace ? (
        <div className="mb-4 rounded-2xl border border-rose bg-paper px-3 pt-3">
          <CardTitle>Upload documents</CardTitle>
          <UploadForm workspace {...uploadProps} />
        </div>
      ) : (
        <UploadForm {...uploadProps} />
      )}

      {mismatches.length > 0 ? (
        <Card className={cx("border-danger/35!", !workspace && "mt-4")}>
          <div className="mb-3 flex items-center gap-2">
            <TriangleExclamationPoint className="h-4 w-4 shrink-0 text-danger" aria-hidden />
            <h3 className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-danger">
              {mismatches.length === 1 ? "Document mismatch" : `${mismatches.length} document mismatches`}
            </h3>
          </div>
          <ul className="space-y-3">
            {mismatches.map((i) => (
              <li key={i.id} className="min-w-0">
                <p className="break-words font-medium text-ink">{i.title}</p>
                <p className="mt-0.5 break-words text-sm text-ink-2">{i.detail}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className={cx("space-y-3", (mismatches.length > 0 || !workspace) && "mt-4")}>
        {room.documents.length === 0 ? (
          <EmptyState title="No documents yet">Upload the commercial invoice or packing list to start.</EmptyState>
        ) : (
          room.documents.map((d) => <DocumentCard key={d.id} doc={d} workspace={workspace} />)
        )}
      </div>

    </div>
  );
}

function UploadForm({ workspace = false, defaultType, setDefaultType }: UploadSelection & { workspace?: boolean }) {
  const { room, refresh } = useRoom();
  // Each role only gets the document types it is responsible for (lib/flows DOC_UPLOADERS).
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const toSend = sendable(queue);
  const repeated = repeatedTypes(queue);
  const update = (id: string, patch: Partial<QueuedFile>) =>
    setQueue((q) => q.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const pick = (files: FileList | null) => {
    const { queue: next, dropped } = addToQueue(queue, [...(files ?? [])], defaultType, () => crypto.randomUUID(), room.can.uploadTypes);
    setQueue(next);
    setNotice(dropped > 0 ? `Only ${MAX_FILES} files fit in one batch; ${dropped} left out.` : null);
    // Clear the input so picking the same file again after removing it still fires onChange.
    if (inputRef.current) inputRef.current.value = "";
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || toSend.length === 0) return;
    setBusy(true);
    setNotice(null);
    let failed = 0;
    // One request per file: the host caps each request at 4.5 MB, and one bad
    // file must not stop the rest.
    for (const item of toSend) {
      update(item.id, { status: "uploading", progress: 0, error: null });
      try {
        const form = new FormData();
        form.set("type", item.type);
        form.set("file", item.file);
        await uploadWithProgress(`/api/shipments/${room.shipment.id}/documents`, form, (progress) =>
          update(item.id, { progress }),
        );
        update(item.id, { status: "done", progress: 100 });
      } catch (err) {
        failed++;
        update(item.id, { status: "failed", error: err instanceof Error ? err.message : "Upload failed" });
      }
    }
    await refresh();
    // Uploaded files now show in the list below, so only failures stay queued.
    setQueue((q) => q.filter((item) => item.status !== "done"));
    if (failed > 0) setNotice(`${failed} of ${toSend.length} files did not upload. Fix or remove them, then try again.`);
    setBusy(false);
  };

  const form = (
    <form onSubmit={(e) => void submit(e)} className={cx("grid grid-cols-1 gap-3 [&>*]:min-w-0", workspace ? "pb-4" : "sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]")}>
      <Field label="Type for new files">
        <Select value={defaultType} onChange={(e) => setDefaultType(e.target.value as DocType)} disabled={busy}>
          {room.can.uploadTypes.map((t) => (
            <option key={t} value={t}>
              {DOC_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Files" hint={`PDF, PNG or JPEG, up to 4 MB each, ${MAX_FILES} at a time. Check suggested types before uploading. Repeated types become versions.`}>
        <Input
          id="room-document-file"
          ref={inputRef}
          type="file"
          multiple
          accept="application/pdf,image/png,image/jpeg"
          disabled={busy}
          onChange={(e) => pick(e.target.files)}
          className="file:mr-3 file:rounded-full file:border-0 file:bg-cream file:px-3 file:py-1 file:text-sm file:font-medium file:text-ink-2"
        />
      </Field>

      {queue.length > 0 ? (
        <ul className={cx("space-y-2", !workspace && "sm:col-span-2")} aria-label="Files to upload">
          {queue.map((item) => (
            <li key={item.id} className="rounded-xl border border-rose bg-paper px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-brand" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={item.file.name}>
                  {item.file.name}
                </span>
                <span className="shrink-0 font-mono text-xs text-muted">{formatSize(item.file.size)}</span>
              </div>
              <div className="mt-2 flex min-w-0 items-center gap-2">
                <Select
                  aria-label={`Document type for ${item.file.name}`}
                  value={item.type}
                  onChange={(e) => update(item.id, { type: e.target.value as DocType })}
                  disabled={busy || item.status === "done"}
                  className="min-w-0 flex-1 py-1.5"
                >
                  {room.can.uploadTypes.map((t) => (
                    <option key={t} value={t}>
                      {DOC_LABEL[t]}
                    </option>
                  ))}
                </Select>
                {item.status === "done" ? (
                  <Check className="h-4 w-4 shrink-0 text-ok" aria-label="Uploaded" />
                ) : (
                  <button
                    type="button"
                    onClick={() => setQueue((q) => q.filter((x) => x.id !== item.id))}
                    disabled={busy}
                    className="grid size-8 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-cream hover:text-danger disabled:opacity-40"
                    aria-label={`Remove ${item.file.name}`}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
              {item.status === "uploading" ? (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-rose/60" aria-live="polite">
                  <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${item.progress}%` }} />
                </div>
              ) : null}
              {item.error ? <p className="mt-1 text-xs text-danger">{item.error}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className={workspace ? undefined : "sm:col-span-2"}>
        {repeated.length > 0 ? (
          <p className="mb-2 text-xs text-ink-2">
            {repeated.map((t) => DOC_LABEL[t]).join(", ")}: more than one file is set to this type, so the later file
            becomes the newest version.
          </p>
        ) : null}
        <Button type="submit" disabled={busy || toSend.length === 0} className="w-full sm:w-auto">
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
          {busy
            ? "Uploading"
            : toSend.length > 1
              ? `Upload ${toSend.length} files`
              : "Upload"}
        </Button>
        <ErrorLine message={notice} />
      </div>
    </form>
  );

  return workspace ? form : (
    <Card className="mt-4">
      <CardTitle>Upload documents</CardTitle>
      {form}
    </Card>
  );
}

function DocumentCard({ doc, workspace }: { doc: RoomDocument; workspace: boolean }) {
  const latest = doc.versions.find(v => v.version === doc.currentVersion);
  const earlier = doc.versions.filter(v => v.version < doc.currentVersion);
  return (
    <Card id={`room-document-${doc.id}`} tabIndex={-1} className={workspace ? "scroll-mt-3 p-3 sm:p-4" : undefined}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <FileText className="h-4 w-4 shrink-0 text-brand" aria-hidden />
        <h3 className="text-sm font-semibold text-ink">{DOC_LABEL[doc.type]}</h3>
        <Pill tone="muted">{doc.versions.length === 1 ? "1 version" : `${doc.versions.length} versions`}</Pill>
      </div>
      {latest ? <VersionRow doc={doc} version={latest} isLatest /> : <p className="text-sm text-muted">No file uploaded.</p>}
      {earlier.length > 0 ? (
        <details className="mt-3">
          <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium text-ink-2 hover:text-brand">
            Earlier versions ({earlier.length})
          </summary>
          <div className="mt-2 space-y-3">
            {earlier.map((v) => (
              <VersionRow key={v.id} doc={doc} version={v} isLatest={false} />
            ))}
          </div>
        </details>
      ) : null}
    </Card>
  );
}

function ExtractionPill({ status }: { status: RoomVersion["extractionStatus"] }) {
  if (status === "done") return <Pill tone="green">Fields read</Pill>;
  if (status === "needs_review") return <Pill tone="amber">Needs review</Pill>;
  if (status === "failed") return <Pill tone="red">Extraction failed</Pill>;
  return <Pill tone="muted">Reading file</Pill>;
}

/** Starts the read again after "Needs review", a failed read, or a read cut off mid-way. */
function RereadButton({ versionId }: { versionId: string }) {
  const { room } = useRoom();
  const action = useAction();
  return (
    <div>
      <button
        type="button"
        disabled={action.busy}
        onClick={() => void action.run("reread", () => apiPost(`/api/shipments/${room.shipment.id}/versions/${versionId}/reread`, {}))}
        className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-ink-2 hover:text-brand disabled:opacity-60"
      >
        {action.busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCw className="h-4 w-4" aria-hidden />}
        Read again
      </button>
      <ErrorLine message={action.error} />
    </div>
  );
}

function ApprovalPill({ status }: { status: RoomVersion["approval"]["status"] }) {
  if (status === "approved") return <Pill tone="green">Approved</Pill>;
  if (status === "rejected") return <Pill tone="red">Rejected</Pill>;
  return <Pill tone="muted">Awaiting approval</Pill>;
}

function VersionRow({ doc, version: v, isLatest }: { doc: RoomDocument; version: RoomVersion; isLatest: boolean }) {
  const { room } = useRoom();
  const action = useAction();
  const [note, setNote] = useState("");
  const canDecide = room.can.canApprove && isLatest && v.approval.status === "pending";
  const canReadFile = doc.type !== "commercial_invoice" || room.can.canSeeInvoice;
  const url = `/api/shipments/${room.shipment.id}/versions/${v.id}/download`;

  const decide = (decision: "approved" | "rejected") =>
    action.run(decision, () =>
      apiPost(`/api/shipments/${room.shipment.id}/versions/${v.id}/decision`, { decision, note: note.trim() || undefined }),
    );

  return (
    <div className="min-w-0 rounded-xl border border-rose bg-white/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={isLatest ? "brand" : "muted"}>v{v.version}</Pill>
        <ApprovalPill status={v.approval.status} />
        <ExtractionPill status={v.extractionStatus} />
      </div>
      <p className="mt-2 break-all text-sm font-medium text-ink">{v.fileName}</p>
      <p className="mt-0.5 break-words text-xs text-muted">
        {formatSize(v.size)} - uploaded by {v.uploadedByName}, <Time iso={v.createdAt} />
      </p>
      {v.approval.status !== "pending" ? (
        <p className="mt-0.5 break-words text-xs text-muted">
          {v.approval.status === "approved" ? "Approved" : "Rejected"}
          {v.approval.byName ? ` by ${v.approval.byName}` : ""}
          {v.approval.at ? (
            <>
              {", "}
              <Time iso={v.approval.at} />
            </>
          ) : null}
          {v.approval.note ? ` - ${v.approval.note}` : ""}
        </p>
      ) : null}
      {canReadFile ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {ALLOWED_MIME.has(v.mimeType) ? <FilePreview url={url} fileName={v.fileName} mimeType={v.mimeType} /> : null}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-brand hover:underline"
          >
            <Download className="size-4" aria-hidden />
            Download
          </a>
        </div>
      ) : (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
          <Lock className="size-3.5" aria-hidden /> Invoice file restricted to authorized roles.
        </p>
      )}

      {v.looksLike ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-warn">
          <TriangleExclamationPoint className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            This file looks like a {DOC_LABEL[v.looksLike]}, not a {DOC_LABEL[doc.type]}. Upload the right file, or confirm its fields if it
            is correct. Until then it is not compared with the other documents.
          </span>
        </p>
      ) : null}
      <FieldsTable doc={doc} version={v} />
      {v.canReread ? <RereadButton versionId={v.id} /> : null}
      {isLatest ? <FieldsReview key={`${v.id}-${v.extractionStatus}`} doc={doc} version={v} /> : null}

      {canDecide ? (
        <div className="mt-3 border-t border-rose/60 pt-3">
          <Input
            aria-label="Decision note"
            placeholder="Note (optional)"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mb-2"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="flex-1" disabled={action.busy} onClick={() => void decide("approved")}>
              {action.pending === "approved" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
              Approve
            </Button>
            <Button type="button" variant="danger" className="flex-1" disabled={action.busy} onClick={() => void decide("rejected")}>
              {action.pending === "rejected" ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
              Reject
            </Button>
          </div>
          <ErrorLine message={action.error} />
        </div>
      ) : null}
    </div>
  );
}

function FieldsTable({ doc, version: v }: { doc: RoomDocument; version: RoomVersion }) {
  const { room } = useRoom();
  const ex = v.extracted;
  if (!ex) {
    return (
      <p className="mt-2 text-xs text-muted">
        {v.extractionStatus === "failed" ? "The fields could not be read from this file." : "Extracted fields appear here once the Document Auditor has read the file."}
      </p>
    );
  }
  const rows = EXTRACTED_FIELDS.flatMap((key) => {
    if (key === "invoice_value" && !room.can.canSeeInvoice) return doc.type === "commercial_invoice" ? [{ key, restricted: true, text: "" }] : [];
    const value = ex[key];
    if (value === null || value === undefined) return [];
    return [{ key, restricted: false, text: formatField(key, value, room.shipment.currency) }];
  });
  if (rows.length === 0) return <p className="mt-2 text-xs text-muted">No fields were found in this file.</p>;
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full table-fixed text-sm">
        <tbody>
          {rows.map((r) => {
            const confidence = v.confidence?.[r.key];
            return (
              <tr key={r.key} className="border-t border-rose/60 first:border-t-0">
                <th scope="row" className="break-words py-1.5 pr-2 text-left text-xs font-medium text-ink-2">
                  {FIELD_LABEL[r.key]}
                </th>
                <td className="[overflow-wrap:anywhere] py-1.5 font-mono text-ink">
                  {r.restricted ? (
                    <span className="inline-flex items-center gap-1 font-sans text-muted">
                      <Lock className="h-3.5 w-3.5" aria-hidden />
                      Restricted
                    </span>
                  ) : (
                    r.text
                  )}
                  {typeof confidence === "number" ? (
                    <span className={confidence < 0.7 ? "ml-2 font-sans text-xs text-warn" : "ml-2 font-sans text-xs text-muted"}>
                      {Math.round(confidence * 100)}% sure
                    </span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
