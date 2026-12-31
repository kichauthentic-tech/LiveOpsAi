import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2, MessageSquareText, Minimize2, RotateCcw, Send, Sparkles, X, Zap } from "lucide-react";
import { authedFetch } from "../../../lib/authedFetch";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  text: string;
  modelLabel?: string;
}

type AiMode = "fast" | "deep";

interface Props {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  brandName: string;
  platform: "TikTok" | "Shopee";
  periodLabel: string;
  periodKey: string;
  suggestedQuestions: string[];
  evidence: Record<string, unknown>;
  initialQuestion?: string | null;
  onConsumedInitialQuestion?: () => void;
}

/** Render inline markdown (**bold**, *italic*, `code`) thành JSX an toàn, không dùng innerHTML. */
function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) {
      return <strong key={i}>{p.slice(2, -2)}</strong>;
    }
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2) {
      return <code key={i}>{p.slice(1, -1)}</code>;
    }
    if (p.startsWith("*") && p.endsWith("*") && p.length > 2) {
      return <em key={i}>{p.slice(1, -1)}</em>;
    }
    return <React.Fragment key={i}>{p}</React.Fragment>;
  });
}

/** Render block markdown (heading, list, paragraph, hr) gọn gàng dễ đọc trong hộp chat. */
const MarkdownMessage: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let listType: "ul" | "ol" | null = null;
  let listItems: React.ReactNode[] = [];

  const flushList = () => {
    if (!listType || !listItems.length) return;
    if (listType === "ul") blocks.push(<ul key={`l-${blocks.length}`}>{listItems}</ul>);
    else blocks.push(<ol key={`l-${blocks.length}`}>{listItems}</ol>);
    listType = null;
    listItems = [];
  };

  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) {
      flushList();
      return;
    }
    if (/^-{3,}$|^\*{3,}$/.test(line)) {
      flushList();
      blocks.push(<hr key={`hr-${idx}`} />);
      return;
    }
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      flushList();
      const level = hMatch[1].length;
      const content = renderInline(hMatch[2]);
      if (level <= 3) blocks.push(<h4 key={`h-${idx}`}>{content}</h4>);
      else blocks.push(<h5 key={`h-${idx}`}>{content}</h5>);
      return;
    }
    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== "ul") {
        flushList();
        listType = "ul";
      }
      listItems.push(<li key={`li-${idx}`}>{renderInline(ulMatch[1])}</li>);
      return;
    }
    const olMatch = line.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (listType !== "ol") {
        flushList();
        listType = "ol";
      }
      listItems.push(<li key={`li-${idx}`}>{renderInline(olMatch[1])}</li>);
      return;
    }
    flushList();
    blocks.push(<p key={`p-${idx}`}>{renderInline(line)}</p>);
  });
  flushList();

  return <div className="ov-md">{blocks}</div>;
};

export const AnalyticsInvestigatorDrawer: React.FC<Props> = ({
  open,
  onOpen,
  onClose,
  brandName,
  platform,
  periodLabel,
  periodKey,
  suggestedQuestions,
  evidence,
  initialQuestion,
  onConsumedInitialQuestion
}) => {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<AiMode>("deep");
  const [loading, setLoading] = useState(false);
  const [unreadDone, setUnreadDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (open) setUnreadDone(false);
  }, [open]);

  useEffect(() => {
    setMessages([]);
    setError(null);
    setUnreadDone(false);
  }, [periodKey]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, onClose]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  const ask = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loading) return;
    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: "user", text: q };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setError(null);
    setLoading(true);
    try {
      const res = await authedFetch("/api/gemini/analytics-investigate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          mode,
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          evidence
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success || !json?.answer) {
        setError(json?.error ?? "Không nhận được câu trả lời từ AI lúc này.");
        return;
      }
      setMessages([
        ...nextHistory,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: String(json.answer),
          modelLabel: json.modelLabel ? String(json.modelLabel) : undefined
        }
      ]);
      if (!openRef.current) setUnreadDone(true);
    } catch {
      setError("Không kết nối được tới máy chủ AI — thử lại sau ít phút.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && initialQuestion) {
      onConsumedInitialQuestion?.();
      void ask(initialQuestion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialQuestion]);

  const copyMsg = async (m: ChatMsg) => {
    try {
      await navigator.clipboard.writeText(m.text);
      setCopiedId(m.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!open) {
    if (!loading && !unreadDone && messages.length === 0) return null;
    return (
      <button
        type="button"
        onClick={onOpen}
        className={`ov-float-pill ${unreadDone ? "ready" : ""}`}
        title="Mở lại hộp thoại AI Điều tra"
      >
        {loading ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
            <span>AI đang điều tra ngầm… · Mở lại</span>
          </>
        ) : unreadDone ? (
          <>
            <span className="ov-pill-dot" />
            <span>AI đã trả lời xong · Xem ngay</span>
          </>
        ) : (
          <>
            <MessageSquareText className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Hộp thoại AI ({messages.length}) · Mở lại</span>
          </>
        )}
      </button>
    );
  }

  return (
    <div className="ov-drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="ov-drawer"
        role="dialog"
        aria-label="AI Điều tra nguyên nhân gốc rễ"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ov-drawer-head">
          <div>
            <h3>
              <Sparkles className="w-4 h-4 inline mr-1.5 -mt-0.5 text-[var(--accent)]" />
              AI Điều tra nguyên nhân
            </h3>
            <p>
              {brandName} · {platform} · {periodLabel}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <button
                type="button"
                className="tl-btn inline-flex items-center gap-1"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                  setUnreadDone(false);
                }}
                title="Bắt đầu cuộc điều tra mới"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Mới
              </button>
            )}
            <button
              type="button"
              className="tl-btn inline-flex items-center gap-1"
              onClick={onClose}
              title="Ẩn hộp thoại để xem tiếp trang Analytics (AI vẫn chạy ngầm)"
            >
              {loading ? <Minimize2 className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
              {loading ? "Ẩn chạy ngầm" : "Ẩn"}
            </button>
          </div>
        </div>

        <div className="ov-mode-bar" role="group" aria-label="Chế độ phân tích AI">
          <button
            type="button"
            aria-pressed={mode === "deep"}
            onClick={() => setMode("deep")}
            className={`ov-mode-btn ${mode === "deep" ? "on" : ""}`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Chuyên sâu (Pro / Claude)
          </button>
          <button
            type="button"
            aria-pressed={mode === "fast"}
            onClick={() => setMode("fast")}
            className={`ov-mode-btn ${mode === "fast" ? "on" : ""}`}
          >
            <Zap className="w-3.5 h-3.5" />
            Nhanh (Flash)
          </button>
        </div>

        <div className="ov-drawer-body" ref={listRef}>
          {messages.length === 0 && (
            <div className="space-y-3">
              <div className="ov-drawer-intro">
                <MessageSquareText className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                <div>
                  <b>Suy luận trên dữ liệu thật của {brandName}</b>
                  <p>
                    Đặt câu hỏi về bất kỳ biến động nào (phễu phòng live, host, Ads, giá/trợ giá, SKU, tồn kho, ngày đột biến...). AI chỉ đọc đúng số liệu đã kiểm chứng và sẽ nói rõ nếu thiếu dữ liệu.
                  </p>
                </div>
              </div>
              {suggestedQuestions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[var(--text-muted)]">Gợi ý theo triệu chứng kỳ này</div>
                  <div className="flex flex-col gap-1.5">
                    {suggestedQuestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={loading}
                        onClick={() => void ask(q)}
                        className="ov-q-chip"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`ov-msg ${m.role}`}>
              {m.role === "assistant" ? (
                <MarkdownMessage text={m.text} />
              ) : (
                <div>{m.text}</div>
              )}
              {m.role === "assistant" && (
                <div className="mt-2.5 pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">{m.modelLabel ?? ""}</span>
                  <button
                    type="button"
                    className="tl-btn inline-flex items-center gap-1"
                    onClick={() => void copyMsg(m)}
                  >
                    {copiedId === m.id ? <Check className="w-3 h-3 text-[var(--success)]" /> : <Copy className="w-3 h-3" />}
                    {copiedId === m.id ? "Đã copy" : "Copy"}
                  </button>
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="ov-msg assistant flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
              {mode === "deep"
                ? "Đang suy luận chuyên sâu và đối chiếu giả thuyết…"
                : "Đang đối chiếu số liệu…"}
            </div>
          )}

          {error && <div className="ov-ai-err">{error}</div>}
        </div>

        <form
          className="ov-drawer-foot"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Nhập câu hỏi cần điều tra (vd: Vì sao ngày 14/12 tụt mạnh?)…"
            disabled={loading}
          />
          <button type="submit" disabled={loading || !input.trim()} className="ov-ai-btn">
            <Send className="w-3.5 h-3.5" />
            Hỏi
          </button>
        </form>
      </aside>
    </div>
  );
};
