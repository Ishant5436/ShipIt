"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowDown, Bot, LoaderCircle, MessagesSquare, Paperclip, Send, Sparkles } from "lucide-react";
import { Button, Card, CardTitle, Input, Pill, SectionLabel, Textarea, cx } from "@/components/ui";
import { GEMINI_MENTION, GEMINI_SKILLS, parseGeminiMention, type GeminiSkill } from "@/lib/gemini-chat";
import { ROLES, ROLE_LABEL, type Role } from "@/lib/types";
import type { RoomMessage } from "@/server/room";
import { apiPost } from "./api";
import { ErrorLine, useAction, useRoom } from "./room-context";
import { Time } from "./time";

function roleText(role: string | null): string | null {
  if (role === "guest") return "Guest";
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

export function ChatThread({ visible, workspace = false, onDocuments }: {
  visible: boolean;
  workspace?: boolean;
  onDocuments?: (trigger: HTMLButtonElement) => void;
}) {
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
      workspace ? "flex min-h-0 flex-1 flex-col" : "mt-4 rounded-2xl border border-rose bg-paper",
    )}>
      <div className={workspace ? "shipit-chat-wallpaper relative flex min-h-0 flex-1 flex-col" : undefined}>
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
              ? "flex min-h-0 flex-1 flex-col outline-offset-[-2px] focus-visible:outline-2"
              : "max-h-[55vh] min-h-40 p-4 lg:max-h-[30rem]",
          )}
          role={workspace ? "log" : undefined}
          aria-label={workspace ? "Shipment messages" : undefined}
          tabIndex={workspace ? 0 : undefined}
        >
          {room.messages.length === 0 ? (
            workspace ? (
              <div className="m-auto w-full max-w-xs px-5 py-10 text-center">
                <span aria-hidden className="mx-auto mb-3 grid size-11 place-items-center rounded-[0.9rem] bg-[#e9dfcc] text-[#1f6773]">
                  <MessagesSquare className="size-5" strokeWidth={1.75} />
                </span>
                <p className="text-lg leading-tight font-bold text-[#102f3d]">Start the conversation</p>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">Send a message to the partners on this shipment.</p>
              </div>
            ) : (
              <p className="px-4 py-8 text-center text-sm text-muted">No messages yet. Start the conversation with your shipment partners.</p>
            )
          ) : (
            <ul className={cx("space-y-3", workspace && "mx-auto mt-auto w-full max-w-4xl space-y-3.5 px-4 py-5 sm:px-6 sm:py-6")}>
              {room.messages.map((m) => (
                <MessageItem key={m.id} message={m} mine={m.type === "user" && m.authorId === room.me.id} workspace={workspace} />
              ))}
            </ul>
          )}
        </div>
        {workspace && showLatest ? (
          <button
            type="button"
            className="shipit-chat-latest absolute right-3 bottom-3 inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-sm sm:right-5"
            onClick={() => {
              const list = listRef.current;
              if (!list) return;
              list.focus({ preventScroll: true });
              list.scrollTop = list.scrollHeight;
            }}
          >
            <ArrowDown className="size-3.5" aria-hidden />
            Latest messages
          </button>
        ) : null}
      </div>
      <Composer workspace={workspace} onDocuments={onDocuments} />
    </div>
  );
}

function WorkspaceMessage({ message: m, mine }: { message: RoomMessage; mine: boolean }) {
  if (m.type === "system") {
    return (
      <li className="shipit-chat-marker mx-auto w-fit max-w-full rounded-full px-3 py-1.5 text-center text-xs leading-relaxed break-words">
        {m.body} <span aria-hidden className="px-0.5">·</span> <Time iso={m.createdAt} />
      </li>
    );
  }

  const agent = m.type === "agent";
  const gemini = agent && m.authorId === "agent:gemini";
  const role = roleText(m.role);
  const initials = m.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  return (
    <li className={cx("flex min-w-0 items-end gap-2.5", mine && "justify-end")}>
      {mine ? null : (
        <span aria-hidden className="shipit-chat-sender-avatar grid size-7 shrink-0 place-items-center rounded-full text-[10px] font-bold sm:size-8">
          {gemini ? <Sparkles className="size-4" /> : agent ? <Bot className="size-4" /> : initials}
        </span>
      )}
      <div className="shipit-chat-bubble min-w-0 px-3 py-2 sm:px-3.5" data-kind={gemini ? "gemini" : agent ? "agent" : mine ? "outgoing" : "incoming"}>
        <div className={cx("flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs", mine && "sr-only")}>
          <span className="shipit-chat-sender font-bold">{mine ? "You" : m.name}</span>
          {agent || role ? <span className="shipit-chat-meta text-[11px]">{gemini ? GEMINI_MENTION : agent ? "Agent update" : role}</span> : null}
        </div>
        <p className={cx("text-sm leading-[1.45] break-words whitespace-pre-wrap", !mine && "mt-1")}>{m.body}</p>
        <div className="shipit-chat-meta mt-1 text-right text-[10px] leading-tight tabular-nums">
          <Time iso={m.createdAt} />
        </div>
      </div>
    </li>
  );
}

function MessageItem({ message: m, mine, workspace }: { message: RoomMessage; mine: boolean; workspace: boolean }) {
  if (workspace) return <WorkspaceMessage message={m} mine={mine} />;
  if (m.type === "system") {
    return (
      <li className="break-words text-center text-xs text-muted">
        {m.body} - <Time iso={m.createdAt} />
      </li>
    );
  }
  if (m.type === "agent") {
    return (
      <li className="flex min-w-0 gap-2">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-ink text-cream" aria-hidden>
          <Bot className="size-4" />
        </span>
        <div className="min-w-0 max-w-[88%] rounded-2xl border border-brand/30 bg-white p-3 shadow-[0_1px_0_rgba(16,47,61,0.06)]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="font-semibold text-ink">{m.name}</span>
            <Pill tone="ink">AI agent</Pill>
            <span className="text-muted"><Time iso={m.createdAt} /></span>
          </div>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-ink">{m.body}</p>
        </div>
      </li>
    );
  }
  const role = roleText(m.role);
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

function Composer({ workspace, onDocuments }: {
  workspace: boolean;
  onDocuments?: (trigger: HTMLButtonElement) => void;
}) {
  const { room } = useRoom();
  const action = useAction();
  const [text, setText] = useState("");
  const [showGemini, setShowGemini] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const geminiId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mention = parseGeminiMention(text);
  const canPickSkill = !text.trim() || mention === "" || GEMINI_SKILLS.some(({ command }) => command === mention);

  function prepareGemini(skill?: GeminiSkill) {
    setText((draft) => {
      if (skill) return GEMINI_MENTION + " " + skill;
      if (parseGeminiMention(draft) !== null) return draft;
      return GEMINI_MENTION + " " + draft.trimStart();
    });
    setShowGemini(false);
    inputRef.current?.focus();
  }

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const draft = text;
    const body = draft.trim();
    if (!body || action.busy) return;
    setNotice(null);
    setShowGemini(false);
    const ok = await action.run(mention !== null ? "gemini" : "send", async () => {
      const result = await apiPost<{ geminiReplied?: boolean }>("/api/shipments/" + room.shipment.id + "/messages", { body });
      if (result.geminiReplied === false) setNotice("Your message was sent, but Gemini’s reply could not be posted.");
    });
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
        "shrink-0 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        workspace ? "shipit-chat-composer sm:px-6" : "sticky bottom-0 z-[5] rounded-b-2xl border-t border-rose bg-paper/95 backdrop-blur",
      )}
    >
      {workspace ? (
        <div id={geminiId} hidden={!showGemini} className="shipit-gemini-menu mx-auto mb-2 max-w-4xl rounded-2xl border px-3 py-2">
          <div className="mb-1 flex items-center gap-2 text-xs font-bold">
            <Sparkles className="size-4" aria-hidden /> Ask Gemini in this chat
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => prepareGemini()} className="shipit-gemini-chip min-h-9 rounded-full px-2.5 text-xs font-semibold">
              Type a question
            </button>
            {canPickSkill ? GEMINI_SKILLS.map(({ command, label }) => (
              <button key={command} type="button" onClick={() => prepareGemini(command)}
                className="shipit-gemini-chip min-h-9 rounded-full px-2.5 text-xs font-semibold">
                {label}
              </button>
            )) : null}
          </div>
        </div>
      ) : null}
      <div role="status" className={cx(
        "mx-auto max-w-4xl px-1 text-xs text-ink-2",
        action.pending === "gemini" || notice ? "mb-1" : "sr-only",
      )}>
        {action.pending === "gemini" ? "Gemini is working on a reply…" : notice}
      </div>
      <div className={cx("flex items-end gap-2", workspace && "mx-auto max-w-4xl")}>
        <div className={cx("flex min-w-0 flex-1 items-end", workspace && "shipit-chat-entry rounded-[1.65rem] py-0.5 pr-1 pl-1")}>
          {onDocuments ? (
            <button
              type="button"
              aria-label="Open shipment documents"
              title="Shipment documents"
              onClick={(event) => onDocuments(event.currentTarget)}
              className="shipit-chat-attach grid size-11 shrink-0 place-items-center rounded-full"
            >
              <Paperclip className="size-[18px]" aria-hidden />
            </button>
          ) : null}
          <Textarea
            ref={inputRef}
            aria-label="Message"
            rows={1}
            maxLength={4000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={workspace ? "Message shipment partners" : "Write to the room"}
            className={cx(
              "max-h-32 min-h-11 min-w-0 flex-1 resize-none",
              workspace && "border-none! bg-transparent! py-2.5 text-base! focus:ring-0! sm:text-sm! [field-sizing:content]",
            )}
          />
          {workspace ? (
            <button type="button" aria-label="Gemini commands" aria-expanded={showGemini} aria-controls={geminiId}
              title="Gemini commands" onClick={() => setShowGemini((open) => !open)}
              className="shipit-gemini-toggle inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5">
              <Sparkles className="size-4" aria-hidden />
              <span className="hidden text-xs font-semibold xl:inline">{GEMINI_MENTION}</span>
            </button>
          ) : null}
        </div>
        <Button type="submit" aria-label="Send message" disabled={!text.trim() || action.busy}
          className={cx("size-11 shrink-0 px-0", workspace && "shipit-chat-send ring-offset-2")}>
          {action.busy ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden /> : <Send className="size-[17px]" aria-hidden />}
        </Button>
      </div>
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
    <Card className={workspace ? "border-[#e9dfcc]! bg-white! p-4" : "mt-4"}>
      <CardTitle aside={<Sparkles className={cx("size-4", workspace ? "text-[#1f6773]" : "text-brand")} aria-hidden />}>Ask ShipIt</CardTitle>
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
        <Button type="submit" disabled={busy || !question.trim()} className={cx("shrink-0", workspace && "shipit-chat-send")}>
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
              workspace ? "border-[#e9dfcc] bg-[#faf8f3] hover:border-[#a3b3b8] hover:text-[#1f6773]" : "border-rose hover:border-brand hover:text-brand",
            )}
          >
            {s}
          </button>
        ))}
      </div>
      <ErrorLine message={error} />
      <div aria-live="polite">
        {result ? (
          <div className={cx("mt-3 rounded-xl border p-3", workspace ? "border-[#e9dfcc] bg-[#faf8f3]" : "border-rose bg-cream/60")}>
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
