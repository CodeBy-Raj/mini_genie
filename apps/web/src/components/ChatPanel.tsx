import { useRef, useState, type FormEvent } from "react";
import {
  streamGenieChat,
  type ChatMessage,
  type ToolTraceItem,
} from "../lib/api";

const STARTER_PROMPTS = [
  "Order something spicy under ₹300, no peanuts",
  "Get me a light Jain lunch",
  "Something nice",
  "Kuch teekha ₹300 ke andar, no peanuts",
  "Halka Jain lunch bhejo",
];

function ToolTraceChip({ trace }: { trace: ToolTraceItem }) {
  const [expanded, setExpanded] = useState(false);

  const badgeClass =
    trace.status === "running"
      ? "bg-stone-200 text-stone-700"
      : trace.status === "ok"
        ? "bg-emerald-100 text-emerald-800"
        : "bg-amber-100 text-amber-800";

  const badgeLabel =
    trace.status === "running"
      ? "Running"
      : trace.status === "ok"
        ? "OK"
        : "Blocked";

  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 text-xs">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-stone-100"
      >
        <div className="flex items-center gap-2 font-mono text-stone-700">
          <span>{trace.toolName}</span>
          <span
            className={`rounded-full px-2 py-0.5 font-sans text-[11px] font-medium ${badgeClass}`}
          >
            {badgeLabel}
          </span>
        </div>
        <span className="text-[11px] text-stone-400">
          {expanded ? "Hide" : "Details"}
        </span>
      </button>
      {expanded && (
        <div className="space-y-2 border-t border-stone-200 bg-white p-2.5 font-mono text-[11px] text-stone-700">
          <div>
            <div className="mb-0.5 font-sans font-semibold text-stone-500">
              Arguments
            </div>
            <pre className="max-h-36 overflow-auto rounded bg-stone-50 p-2">
              {JSON.stringify(trace.args ?? {}, null, 2)}
            </pre>
          </div>
          {trace.result !== undefined && (
            <div>
              <div className="mb-0.5 font-sans font-semibold text-stone-500">
                Result
              </div>
              <pre className="max-h-48 overflow-auto rounded bg-stone-50 p-2">
                {typeof trace.result === "string"
                  ? trace.result
                  : JSON.stringify(trace.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ChatPanel({ onCartUpdated }: { onCartUpdated: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
    };
    const assistantId = crypto.randomUUID();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      toolTraces: [],
    };

    const historyForApi = [...messages, userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput("");
    setStreaming(true);

    try {
      await streamGenieChat(historyForApi, {
        onText: (delta) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: m.content + delta }
                : m,
            ),
          );
          bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        },
        onToolCall: ({ toolCallId, toolName, args }) => {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              const existing = m.toolTraces ?? [];
              return {
                ...m,
                toolTraces: [
                  ...existing,
                  {
                    toolCallId,
                    toolName,
                    args,
                    status: "running",
                  },
                ],
              };
            }),
          );
        },
        onToolResult: ({ toolCallId, toolName, result, isError }) => {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              const traces = m.toolTraces ?? [];
              const idx = traces.findIndex((t) => t.toolCallId === toolCallId);
              const updatedTrace: ToolTraceItem = {
                toolCallId,
                toolName,
                args: idx >= 0 ? traces[idx].args : {},
                result,
                isError,
                status: isError ? "blocked" : "ok",
              };
              if (idx === -1) {
                return { ...m, toolTraces: [...traces, updatedTrace] };
              }
              const next = [...traces];
              next[idx] = updatedTrace;
              return { ...m, toolTraces: next };
            }),
          );
        },
        onCartUpdated,
        onError: (msg) => {
          setError(msg);
        },
        onDone: () => {
          bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to stream response");
    } finally {
      setStreaming(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="flex h-[calc(100vh-8.5rem)] flex-col rounded-2xl border border-stone-200 bg-white shadow-xs">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-stone-900">
              Ask Genie
            </h2>
            <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-medium text-orange-700 border border-orange-200">
              English • Hinglish
            </span>
          </div>
          <p className="text-xs text-stone-500">
            Diet & allergen guardrails enforced on every tool call
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            disabled={streaming}
            onClick={() => {
              setMessages([]);
              setError(null);
            }}
            className="rounded-lg px-2.5 py-1 text-xs font-medium text-stone-500 hover:bg-stone-100 disabled:opacity-50"
          >
            New Chat
          </button>
        )}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-100 text-lg font-bold text-orange-600">
              G
            </div>
            <h3 className="text-base font-semibold text-stone-900">
              What are you craving today?
            </h3>
            <p className="mt-1 max-w-sm text-xs text-stone-500">
              Genie searches restaurants in your city, checks your diet &
              allergens, and previews your order before placing it.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1.5 text-xs font-medium text-orange-800 transition hover:bg-orange-100"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${
                msg.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              <div
                className={`max-w-[85%] space-y-2 rounded-2xl px-4 py-2.5 text-sm ${
                  msg.role === "user"
                    ? "bg-orange-500 text-white"
                    : "border border-stone-200 bg-stone-50/70 text-stone-800"
                }`}
              >
                {msg.toolTraces && msg.toolTraces.length > 0 && (
                  <div className="space-y-1.5">
                    {msg.toolTraces.map((trace) => (
                      <ToolTraceChip key={trace.toolCallId} trace={trace} />
                    ))}
                  </div>
                )}

                {msg.content ? (
                  <div className="whitespace-pre-wrap leading-relaxed">
                    {msg.content}
                  </div>
                ) : (
                  msg.role === "assistant" &&
                  streaming && (
                    <div className="flex items-center gap-1.5 text-xs text-stone-400">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-400" />
                      <span>Genie is thinking...</span>
                    </div>
                  )
                )}
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mx-4 mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-stone-200 p-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={streaming}
          placeholder="Ask Genie to find dishes, edit your cart, or place an order..."
          className="flex-1 rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-orange-500 focus:outline-none disabled:bg-stone-50"
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-orange-600 disabled:opacity-50"
        >
          {streaming ? "..." : "Send"}
        </button>
      </form>
    </div>
  );
}
