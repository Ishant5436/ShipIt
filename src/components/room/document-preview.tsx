"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Eye, LoaderCircle, X } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { Button } from "@/components/ui";

export function FilePreview({ url, fileName, mimeType }: { url: string; fileName: string; mimeType: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const source = `${url}?preview=1`;

  function showPreview() {
    if (!dialog.current) return;
    dialog.current.showModal();
    setOpen(true);
  }

  return (
    <>
      <Button type="button" variant="secondary" aria-label={`Preview ${fileName}`} onClick={showPreview}>
        <Eye className="size-4" aria-hidden /> Preview
      </Button>
      <dialog
        ref={dialog}
        aria-label={`Preview of ${fileName}`}
        onClose={() => setOpen(false)}
        className="shipit-file-preview fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] max-w-4xl overflow-hidden rounded-2xl border border-rose bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/65"
      >
        <header className="shipit-file-preview-bar flex items-center justify-between gap-2 border-b border-rose px-4 py-2">
          <p className="min-w-0 break-all text-sm font-semibold">{fileName}</p>
          <div className="flex shrink-0 items-center gap-1">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Download file"
              className="shipit-file-preview-action grid size-10 place-items-center rounded-full text-brand hover:bg-cream"
            >
              <Download className="size-4" aria-hidden />
            </a>
            <form method="dialog">
              <Button type="submit" variant="ghost" aria-label="Close preview" className="shipit-file-preview-action px-3">
                <X className="size-5" aria-hidden />
              </Button>
            </form>
          </div>
        </header>
        {open && (mimeType === "application/pdf" ? <PdfPreview url={source} /> : <ImagePreview url={source} fileName={fileName} />)}
      </dialog>
    </>
  );
}

function ImagePreview({ url, fileName }: { url: string; fileName: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) return <PreviewError message="This image could not be previewed." />;
  return (
    <div className="relative h-[min(72dvh,43rem)] bg-cream">
      <Image src={url} alt={fileName} unoptimized fill className="object-contain" onError={() => setFailed(true)} />
    </div>
  );
}

function PdfPreview({ url }: { url: string }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let disposed = false;
    let port: Worker | undefined;
    let loading: PDFDocumentLoadingTask | undefined;

    async function load() {
      try {
        const { getDocument, PDFWorker } = await import("pdfjs-dist");
        if (disposed) return;
        port = new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" });
        port.onerror = () => {
          if (!disposed) setFailure("The PDF preview could not start.");
        };
        const worker = PDFWorker.create({ port });
        loading = getDocument({ url, worker, isEvalSupported: false, useWasm: false, maxImageSize: 20_000_000, disableRange: true });
        loading.onPassword = () => setFailure("This PDF is password-protected.");
        const loaded = await loading.promise;
        if (!disposed) setDocument(loaded);
      } catch {
        if (!disposed) setFailure("This PDF could not be previewed.");
      }
    }

    void load();
    return () => {
      disposed = true;
      if (loading) void loading.destroy().catch(() => undefined).finally(() => port?.terminate());
      else port?.terminate();
    };
  }, [url]);

  if (failure) return <PreviewError message={failure} />;
  if (!document) return <PreviewLoading label="Loading PDF" />;

  return (
    <>
      <div className="h-[min(65dvh,40rem)] overflow-auto bg-[#ede9e4] p-3 sm:p-5">
        <PdfPage key={page} document={document} page={page} />
      </div>
      {document.numPages > 1 ? (
        <div className="flex items-center justify-center gap-4 border-t border-rose px-3 py-2">
          <Button type="button" variant="secondary" aria-label="Previous page" disabled={page === 1} onClick={() => setPage((number) => number - 1)}>
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <p aria-live="polite" className="text-sm tabular-nums text-ink-2">Page {page} of {document.numPages}</p>
          <Button type="button" variant="secondary" aria-label="Next page" disabled={page === document.numPages} onClick={() => setPage((number) => number + 1)}>
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      ) : null}
    </>
  );
}

function PdfPage({ document, page }: { document: PDFDocumentProxy; page: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let disposed = false;
    let rendering: RenderTask | undefined;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pageCanvas = canvas;

    async function draw() {
      try {
        const pdfPage = await document.getPage(page);
        if (disposed) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const scale = Math.min(2, 1800 / Math.max(base.width, base.height));
        const viewport = pdfPage.getViewport({ scale });
        pageCanvas.width = Math.ceil(viewport.width);
        pageCanvas.height = Math.ceil(viewport.height);
        // This preview renders the page itself without interactive PDF annotations.
        rendering = pdfPage.render({ canvas: pageCanvas, viewport, annotationMode: 0 });
        await rendering.promise;
        if (!disposed) setState("ready");
      } catch {
        if (!disposed) setState("failed");
      }
    }

    void draw();
    return () => {
      disposed = true;
      rendering?.cancel();
    };
  }, [document, page]);

  return (
    <>
      {state === "loading" ? <PreviewLoading label={`Rendering page ${page}`} /> : null}
      {state === "failed" ? <PreviewError message="This page could not be rendered." /> : null}
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`PDF page ${page}`}
        hidden={state !== "ready"}
        className="mx-auto h-auto max-w-full bg-white shadow-sm"
      />
    </>
  );
}

function PreviewLoading({ label }: { label: string }) {
  return (
    <p role="status" className="flex min-h-36 items-center justify-center gap-2 px-4 text-sm text-muted">
      <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden /> {label}
    </p>
  );
}

function PreviewError({ message }: { message: string }) {
  return <p role="alert" className="px-4 py-10 text-center text-sm text-ink-2">{message} Use the download button to open the file.</p>;
}
