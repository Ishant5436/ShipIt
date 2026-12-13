import { describe, expect, it } from "vitest";
import { addToQueue, fileProblem, MAX_BYTES, MAX_FILES, repeatedTypes, sendable, type QueuedFile } from "@/components/room/upload-queue";

const pdf = (name: string, size = 2000, lastModified = 1) =>
  new File([new Uint8Array(size)], name, { type: "application/pdf", lastModified });
let n = 0;
const id = () => `q${++n}`;

describe("upload queue", () => {
  it("queues several files with the chosen default type", () => {
    const { queue, dropped } = addToQueue([], [pdf("a.pdf"), pdf("b.pdf")], "packing_list", id);
    expect(dropped).toBe(0);
    expect(queue.map((q) => [q.file.name, q.type, q.status])).toEqual([
      ["a.pdf", "packing_list", "ready"],
      ["b.pdf", "packing_list", "ready"],
    ]);
  });

  it("ignores a file that is already queued", () => {
    const first = addToQueue([], [pdf("a.pdf")], "other", id).queue;
    expect(addToQueue(first, [pdf("a.pdf")], "other", id).queue).toHaveLength(1);
  });

  it("keeps invalid files visible with the reason, and never sends them", () => {
    const big = pdf("big.pdf", MAX_BYTES + 1);
    const text = new File(["x"], "notes.txt", { type: "text/plain" });
    const { queue } = addToQueue([], [big, text, pdf("ok.pdf")], "other", id);
    expect(queue.map((q) => q.error)).toEqual(["Larger than 4 MB.", "Only PDF, PNG or JPEG files are accepted.", null]);
    expect(sendable(queue).map((q) => q.file.name)).toEqual(["ok.pdf"]);
  });

  it("caps a batch at MAX_FILES and reports how many were left out", () => {
    const files = Array.from({ length: MAX_FILES + 3 }, (_, i) => pdf(`f${i}.pdf`, 100, i));
    const { queue, dropped } = addToQueue([], files, "other", id);
    expect(queue).toHaveLength(MAX_FILES);
    expect(dropped).toBe(3);
  });

  it("retries files whose upload failed, but not files that are invalid", () => {
    const queue: QueuedFile[] = [
      { id: "1", file: pdf("net.pdf"), type: "other", status: "failed", progress: 40, error: "Network error while uploading" },
      { id: "2", file: pdf("done.pdf"), type: "other", status: "done", progress: 100, error: null },
    ];
    expect(sendable(queue).map((q) => q.id)).toEqual(["1"]);
  });

  it("flags types that two files share, since the later one becomes a new version", () => {
    const { queue } = addToQueue([], [pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf")], "packing_list", id);
    queue[2].type = "commercial_invoice";
    expect(repeatedTypes(queue)).toEqual(["packing_list"]);
  });

  it("prefills permitted batch types without overriding a single selection", () => {
    const files = [pdf("commercial-invoice.pdf"), pdf("Packing List_123.pdf"), pdf("shipping-bill.pdf")];
    const allowed = ["commercial_invoice", "packing_list", "other"] as const;
    expect(addToQueue([], files, "other", id, allowed).queue.map(f => f.type))
      .toEqual(["commercial_invoice", "packing_list", "other"]);
    expect(addToQueue([], [files[0]], "other", id, allowed).queue[0].type).toBe("other");
  });

  it("rejects empty files", () => {
    expect(fileProblem(pdf("empty.pdf", 0))).toBe("The file is empty.");
  });
});
