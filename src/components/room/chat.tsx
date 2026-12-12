"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowDown, Bot, LoaderCircle, MessagesSquare, Send, Sparkles } from "lucide-react";
import { Button, Card, CardTitle, Input, Pill, SectionLabel, Textarea, cx } from "@/components/ui";
import { ROLES, ROLE_LABEL, type Role } from "@/lib/types";
import type { RoomMessage } from "@/server/room";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { Time } from "./time";

function roleText(role: string | null): string | null {
  return role && (ROLES as readonly string[]).includes(role) ? ROLE_LABEL[role as Role] : null;
}

/** Chat panel in the shipment room. */
export function Chat({ visible }: { visible: boolean }) {
  return (
    <div>
      <SectionLabel index="05">Chat</SectionLabel>
      <ChatThread visible={visible} />
      <AskBox />
    </div>
  );
}

export function ChatThread({ visible, workspace = false }: { visible: boolean; workspace?: boolean }) {
  const { room } = useRoom();
  const listRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const latest = room.messages.at(-1);
  const lastId = latest?.id;
  const sentByMe = latest?.type === "user" && latest.authorId === room.me.id;

  useEffect(() => {
    const list = listRef.current;
    if (list && (!workspace || followLatest.current || sentByMe)) list.scrollTop = list.scrollHeight;
  }, [lastId, visible, workspace, sentByMe]);

  return (
    <div className={cx(
      "min-w-0",
      workspace ? "flex min-h-0 flex-1 flex-col bg-[#faf7f3]" : "mt-4 rounded-2xl border border-rose bg-paper",
    )}>
      <div className={workspace ? "relative flex min-h-0 flex-1 flex-col" : undefined}>
        <div
          ref={listRef}
          onScroll={(event) => {
            const list = event.currentTarget;
            followLatest.current = list.scrollHeight - list.scrollTop - list.clientHeight < 72;
            if (workspace) setShowLatest(!followLatest.current);
          }}
          className={cx(
            "overflow-y-auto overscroll-contain",
            workspace
              ? "flex max-h-[53dvh] min-h-52 flex-1 flex-col outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-brand lg:max-h-none lg:min-h-0"
              : "max-h-[55vh] min-h-40 p-4 lg:max-h-[30rem]",
          )}
          role={workspace ? "log" : undefined}
          aria-label={workspace ? "Shipment messages" : undefined}
          tabIndex={workspace ? 0 : undefined}
        >
          {room.messages.length === 0 ? (
            workspace ? (
              <div className="m-auto w-full max-w-xs px-5 py-10 text-center">
                <span aria-hidden className="mx-auto mb-3 grid size-11 place-items-center rounded-2xl bg-[#121f2d] text-[#ffcab4]">
                  <MessagesSquare className="size-5" strokeWidth={1.75} />
                </span>
                <p className="font-display text-[1.7rem] leading-tight text-ink">Start the conversation</p>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">Send a message to the partners on this shipment.</p>
              </div>
            ) : (
              <p className="px-4 py-8 text-center text-sm text-muted">No messages yet. Start the conversation with your shipment partners.</p>
            )
          ) : (
            <ul className={cx("space-y-3", workspace && "mx-auto mt-auto w-full max-w-4xl space-y-4 px-4 py-5 sm:px-6 sm:py-6")}>
              {room.messages.map((m) => (
                <MessageItem key={m.id} message={m} mine={m.type === "user" && m.authorId === room.me.id} workspace={workspace} />
              ))}
            </ul>
          )}
        </div>
        {workspace && showLatest ? (
          <button
            type="button"
            className="absolute right-3 bottom-3 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#121f2d] px-3 text-xs font-semibold text-[#fffaf7] shadow-sm hover:bg-[#24374a] sm:right-5"
            onClick={() => {
              const list = listRef.current;
              if (!list) return;
              list.focus({ preventScroll: true });
              list.scrollTop = list.scrollHeight;
            }}
          >
            <ArrowDown className="size-3.5 text-[#ffcab4]" aria-hidden />
            Latest messages
          </button>
        ) : null}
      </div>
      <Composer workspace={workspace} />
    </div>
  );
}

function MessageItem({ message: m, mine, workspace }: { message: RoomMessage; mine: boolean; workspace: boolean }) {
  if (m.type === "system") {
    return (
      <li className={cx("break-words text-center text-xs text-muted", workspace && "mx-auto w-fit max-w-full rounded-full border border-[#e4d9cf] bg-[#f2ebe4] px-3 py-1.5 leading-relaxed")}>
        {m.body} {workspace ? <span aria-hidden className="px-0.5">·</span> : "-"} <Time iso={m.createdAt} />
      </li>
    );
  }
  if (m.type === "agent") {
    return (
      <li className="flex min-w-0 gap-2">
        <span className={cx("mt-0.5 grid size-8 shrink-0 place-items-center bg-ink text-cream", workspace ? "rounded-xl bg-[#121f2d]! text-[#ffcab4]!" : "rounded-full")} aria-hidden>
          <Bot className="size-4" />
        </span>
        <div className={cx(
          "min-w-0 max-w-[88%] rounded-2xl border p-3",
          workspace ? "rounded-tl-md border-[#ead4c7] bg-[#fff6ef] shadow-[0_2px_6px_#211a1308]" : "border-brand/30 bg-white shadow-[0_1px_0_rgba(168,20,31,0.06)]",
        )}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="font-semibold text-ink">{m.name}</span>
            {workspace ? <span className="rounded-full bg-[#fce3d6] px-2 py-0.5 text-[10px] font-semibold text-[#872930]">Agent update</span> : <Pill tone="ink">AI agent</Pill>}
            <span className="text-muted">
              <Time iso={m.createdAt} />
            </span>
          </div>
          <p className={cx("mt-1.5 whitespace-pre-wrap break-words text-sm text-ink", workspace && "leading-relaxed")}>{m.body}</p>
        </div>
      </li>
    );
  }
  const role = roleText(m.role);
  if (workspace) {
    const initials = m.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
    return (
      <li className={cx("flex min-w-0 items-end gap-2", mine && "justify-end")}>
        {mine ? null : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-xl border border-[#e2d7cc] bg-[#f2ebe4] text-[11px] font-semibold text-[#304153]">{initials}</span>}
        <div className={cx("min-w-0 max-w-[86%] rounded-2xl border px-3.5 py-2.5", mine ? "rounded-br-md border-[#121f2d] bg-[#121f2d] text-[#fffaf7]" : "rounded-bl-md border-[#e4d9cf] bg-[#fffdfb] text-ink")}>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
            <span className="font-semibold">{mine ? "You" : m.name}</span>
            {role ? <span className={mine ? "text-[#ffcab4]" : "text-brand"}>{role}</span> : null}
            <span className={mine ? "text-white/70" : "text-muted"}><Time iso={m.createdAt} /></span>
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{m.body}</p>
        </div>
      </li>
    );
  }
  return (
    <li className={cx("flex min-w-0", mine && "justify-end")}>
      <div className={cx("min-w-0 max-w-[88%] rounded-2xl px-3 py-2", mine ? "bg-ink text-cream" : "border border-rose bg-cream/60 text-ink")}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-semibold">{mine ? "You" : m.name}</span>
          {role ? <span className={cx("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider", mine ? "bg-cream/15 text-cream" : "bg-rose/60 text-ink-2")}>{role}</span> : null}
          <span className={mine ? "text-cream/70" : "text-muted"}>
            <Time iso={m.createdAt} />
          </span>
        </div>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.body}</p>
      </div>
    </li>
  );
}

function Composer({ workspace }: { workspace: boolean }) {
  const { room } = useRoom();
  const action = useAction();
  const [text, setText] = useState("");

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const draft = text;
    const body = draft.trim();
    if (!body || action.busy) return;
    const ok = await action.run("send", () => apiPost(`/api/shipments/${room.shipment.id}/messages`, { body }));
    if (ok) setText((current) => current === draft ? "" : current);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <form
      onSubmit={(e) => void send(e)}
      className={cx(
        "shrink-0 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        workspace ? "border-[#e4d9cf] bg-[#faf7f3] sm:px-6 sm:py-3" : "sticky bottom-0 z-[5] rounded-b-2xl border-rose bg-paper/95 backdrop-blur",
      )}
    >
      <div className={cx(
        "flex items-end gap-2",
        workspace && "mx-auto max-w-4xl rounded-2xl border border-[#e2d7cc] bg-[#fffdfb] p-1.5 shadow-[0_1px_3px_#211a130b] focus-within:border-[#825f50] focus-within:ring-2 focus-within:ring-[#ffcab4]/50",
      )}>
        <Textarea
          aria-label="Message"
          rows={1}
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={workspace ? "Message shipment partners" : "Write to the room"}
          className={cx(
            "max-h-32 min-h-11 min-w-0 flex-1 resize-none",
            workspace && "border-none! bg-transparent! pt-3 focus:ring-0! [field-sizing:content]",
          )}
        />
        <Button type="submit" aria-label="Send message" disabled={!text.trim() || action.busy} className={cx("h-11 shrink-0 px-0", workspace ? "w-11 rounded-xl border-[#efb5a0]! bg-[#ffcab4]! text-[#121f2d]! hover:bg-[#f5b79f]! sm:w-auto sm:px-3.5" : "w-11")}>
          {action.busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
          {workspace ? <span className="hidden text-xs font-semibold sm:inline">Send</span> : null}
        </Button>
      </div>
      {workspace && !action.error ? <p className="mx-auto mt-1.5 hidden max-w-4xl px-1 text-[11px] text-muted md:block">Enter to send · Shift+Enter for a new line</p> : null}
      <ErrorLine message={action.error} />
    </form>
  );
}

const SUGGESTIONS = ["What are the open issues?", "Who is waiting on whom?", "Which documents are on file?"];

export function AskBox({ workspace = false }: { workspace?: boolean }) {
  const { room } = useRoom();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ question: string; answer: string; mode: "ai" | "rules" } | null>(null);

  const ask = async (q: string) => {
    const text = q.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost<{ answer: string; mode: "ai" | "rules" }>(`/api/shipments/${room.shipment.id}/ask`, { question: text });
      setResult({ question: text, answer: res.answer, mode: res.mode });
      setQuestion("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not get an answer");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className={workspace ? "border-[#e4d9cf]! bg-[#fffdfb]! p-4" : "mt-4"}>
      <CardTitle aside={<Sparkles className={cx("size-4", workspace ? "text-[#92463e]" : "text-brand")} aria-hidden />}>Ask ShipIt</CardTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
        className="flex gap-2"
      >
        <Input
          aria-label="Question about this shipment"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={500}
          placeholder="Ask about this shipment"
          className="min-w-0 flex-1"
        />
        <Button type="submit" disabled={busy || !question.trim()} className={cx("shrink-0", workspace && "border-[#121f2d]! bg-[#121f2d]! hover:bg-[#24374a]!")}>
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : null}
          Ask
        </Button>
      </form>
      <div className="mt-2 flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy}
            onClick={() => void ask(s)}
            className={cx(
              "min-h-10 rounded-full border px-3 text-xs text-ink-2 disabled:opacity-50",
              workspace ? "border-[#e4d9cf] bg-[#faf7f3] hover:border-[#925249] hover:text-[#872930]" : "border-rose hover:border-brand hover:text-brand",
            )}
          >
            {s}
          </button>
        ))}
      </div>
      <ErrorLine message={error} />
      <div aria-live="polite">
        {result ? (
          <div className={cx("mt-3 rounded-xl border p-3", workspace ? "border-[#ead4c7] bg-[#fff6ef]" : "border-rose bg-cream/60")}>
            <p className="break-words text-xs text-muted">You asked: {result.question}</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink">{result.answer}</p>
            <div className="mt-2">
              <Pill tone={result.mode === "ai" ? "ink" : "muted"}>{result.mode === "ai" ? "Answered by the AI model" : "Answered by rules"}</Pill>
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
