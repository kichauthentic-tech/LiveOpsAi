import React, { useEffect, useRef, useState } from "react";
import { Bot, Loader2, Minus, RotateCcw, Send } from "lucide-react";
import { Answer } from "../control-room/AskPanel";
import { authedFetch } from "../../lib/authedFetch";
import { askRosterChat, RosterChatError, type ChatTurn } from "../../lib/roster/chat/client";
import type { RosterChatData } from "../../lib/roster/chat/tools";
import type { RosterChatModel } from "../../lib/roster/chat/toolSpecs";
import type { ProposalRow } from "../../lib/roster/chat/proposal";
import type { RuleProposalRow } from "../../lib/roster/chat/ruleProposal";

// Bong bóng trợ lý lịch của Điều Phối Lịch Live (Đợt 1, 02/12/2026): chỉ ĐỌC + phân tích + đề xuất; không ghi nháp, không ghi luật.
// Dữ liệu lấy lười (`getData`) đúng lúc bấm gửi — không dựng gì khi chưa ai hỏi. Vòng lặp công cụ ở lib/roster/chat/client.ts.

interface Msg {
  role: "user" | "assistant";
  text: string;
  error?: boolean;
  meta?: string;
  shown?: { key: string; date: string; label: string }[];
  proposal?: ProposalRow[];
  /** Dòng đề xuất đang tick (theo `key|role`) và kết quả sau khi bấm Áp dụng. */
  ticked?: string[];
  applied?: string;
  rules?: RuleProposalRow[];
  rTicked?: string[];
  rApplied?: string;
}

const rowId = (r: ProposalRow) => `${r.key}|${r.role}`;
const ruleId = (r: RuleProposalRow) => `${r.talentId}|${r.role}`;

const MODEL_KEY = "roster-chat-model";
const MODEL_LABEL: Record<RosterChatModel, string> = { sonnet: "Claude Sonnet (nhanh, tiết kiệm)", opus: "Claude Opus (kỹ, đắt gấp đôi)", flash_lite: "Gemini Flash-Lite (miễn phí)", flash: "Gemini 3.5 Flash (khá hơn Flash-Lite)" };
const SUGGEST = ["Ca nào còn thiếu người?", "Giờ các host có công bằng không?", "Ai đăng ký nhiều mà được xếp ít?"];

/** Model đã chọn lần trước; chưa có thì null (sẽ chọn theo khoá server có). */
function readModel(): RosterChatModel | null {
  try {
    const v = localStorage.getItem(MODEL_KEY);
    return v && v in MODEL_LABEL ? (v as RosterChatModel) : null;
  } catch {
    return null;
  }
}

const usdLabel = (n: number) => `≈ $${n.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface ApplyResult {
  applied: number;
  rejected: string[];
}

export const RosterChat: React.FC<{ getData: () => RosterChatData; onOpenShift: (key: string, date: string) => void; onApply?: (rows: ProposalRow[]) => Promise<ApplyResult>; onApplyRules?: (rows: RuleProposalRow[]) => Promise<ApplyResult>; hideFab?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void }> = ({ getData, onOpenShift, onApply, onApplyRules, hideFab, open: controlledOpen, onOpenChange }) => {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : innerOpen;
  const setOpen = (v: boolean) => {
    setInnerOpen(v);
    onOpenChange?.(v);
  };
  const [stored] = useState(readModel);
  const [model, setModel] = useState<RosterChatModel>(stored ?? "sonnet");
  // Chưa chọn lần nào: server có khoá Claude thì Sonnet, chỉ có Gemini thì Flash-Lite.
  useEffect(() => {
    if (stored || !open) return;
    authedFetch("/api/ai/roster-chat/status")
      .then((r) => r.json())
      .then((b) => {
        if (b?.success && !b.claude && b.gemini) setModel("flash_lite");
      })
      .catch(() => undefined);
  }, [stored, open]);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  // Thu nhỏ khi đang chờ: câu hỏi vẫn chạy; trả lời về lúc đang ẩn ⇒ nút tròn báo "Có trả lời".
  const openRef = useRef(open);
  openRef.current = open;
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (open) {
      setUnread(0);
      boxRef.current?.focus();
    }
  }, [open]);
  // Ngoặc nhọn bắt buộc (scrollIntoView có thể trả Promise ⇒ React coi là hàm dọn dẹp).
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy, step, open]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const reset = () => {
    abortRef.current?.abort();
    setMsgs([]);
    setBusy(false);
    setStep("");
  };

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    const history: ChatTurn[] = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, { role: "user", text }]);
    setQ("");
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const data = getData();
      const a = await askRosterChat({ question: text, history, model, data, signal: ac.signal, onStep: setStep });
      const shown = a.shownKeys.flatMap((key) => {
        const s = data.shifts.find((x) => x.key === key);
        return s ? [{ key, date: s.date, label: `${s.brandName} ${s.date.slice(8)}/${s.date.slice(5, 7)} ${s.startTime}` }] : [];
      });
      const meta = [a.usd > 0 ? usdLabel(a.usd) : "", `${a.rounds} lượt`, a.model, ...a.notes].filter(Boolean).join(" · ");
      if (!openRef.current) setUnread((n) => n + 1);
      setMsgs((m) => [...m, { role: "assistant", text: a.text, meta, shown, proposal: a.proposal, ticked: a.proposal.filter((r) => r.warnings.length === 0).map(rowId), rules: a.rules, rTicked: a.rules.filter((r) => r.warnings.length === 0).map(ruleId) }]);
    } catch (e) {
      if (ac.signal.aborted) return;
      const why = e instanceof RosterChatError ? e.message : "Không gọi được server — tải lại trang rồi hỏi lại.";
      if (!openRef.current) setUnread((n) => n + 1);
      setMsgs((m) => [...m, { role: "assistant", text: why, error: true }]);
    } finally {
      if (abortRef.current === ac) {
        setBusy(false);
        setStep("");
      }
    }
  };

  const toggle = (i: number, id: string) => setMsgs((all) => all.map((m, k) => (k === i && m.ticked ? { ...m, ticked: m.ticked.includes(id) ? m.ticked.filter((x) => x !== id) : [...m.ticked, id] } : m)));
  const toggleRule = (i: number, id: string) => setMsgs((all) => all.map((m, k) => (k === i && m.rTicked ? { ...m, rTicked: m.rTicked.includes(id) ? m.rTicked.filter((x) => x !== id) : [...m.rTicked, id] } : m)));
  const applyRules = async (i: number) => {
    const m = msgs[i];
    if (!onApplyRules || !m.rules || m.rApplied || busy) return;
    const rows = m.rules.filter((r) => m.rTicked?.includes(ruleId(r)));
    if (rows.length === 0) return;
    setBusy(true);
    try {
      const res = await onApplyRules(rows);
      const note = `Đã lưu ${res.applied} luật${res.rejected.length ? `; bỏ ${res.rejected.length}: ${res.rejected.join("; ")}` : ""}.`;
      setMsgs((all) => all.map((x, k) => (k === i ? { ...x, rApplied: note } : x)));
    } catch (e) {
      setMsgs((all) => all.map((x, k) => (k === i ? { ...x, rApplied: `Chưa lưu được: ${e instanceof Error ? e.message : "lỗi"}` } : x)));
    } finally {
      setBusy(false);
    }
  };
  const apply = async (i: number) => {
    const m = msgs[i];
    if (!onApply || !m.proposal || m.applied || busy) return;
    const rows = m.proposal.filter((r) => m.ticked?.includes(rowId(r)));
    if (rows.length === 0) return;
    setBusy(true);
    try {
      const res = await onApply(rows);
      const note = `Đã ghi ${res.applied} nháp${res.rejected.length ? `; bỏ ${res.rejected.length} dòng: ${res.rejected.join("; ")}` : ""}.`;
      setMsgs((all) => all.map((x, k) => (k === i ? { ...x, applied: note } : x)));
    } catch (e) {
      setMsgs((all) => all.map((x, k) => (k === i ? { ...x, applied: `Chưa ghi được: ${e instanceof Error ? e.message : "lỗi"}` } : x)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!open && !hideFab && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={unread > 0 ? `Mở trợ lý lịch — ${unread} trả lời mới` : "Mở trợ lý lịch"}
          title={busy ? "Đang trả lời — bấm để xem" : "Hỏi về lịch đang xem"}
          className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 px-4 min-h-[44px] rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] font-bold text-sm shadow-lg"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
          {busy ? "Đang trả lời…" : unread > 0 ? "Có trả lời" : "Trợ lý lịch"}
          {unread > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-600 text-white text-2xs font-black leading-5 text-center ring-2 ring-[var(--surface)]" aria-hidden>
              {unread}
            </span>
          )}
        </button>
      )}
      {open && (
        <div role="dialog" aria-label="Trợ lý lịch" className="fixed bottom-4 right-4 z-50 w-[min(420px,calc(100vw-2rem))] h-[min(640px,calc(100vh-2rem))] flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl">
          <div className="flex items-start justify-between gap-2 p-3 border-b border-[var(--border)]">
            <div>
              <h3 className="font-black text-[var(--text)] flex items-center gap-2"><Bot className="w-4 h-4 text-[var(--accent-text)]" />Trợ lý lịch</h3>
              <p className="text-xs text-[var(--text-faint)]">Chỉ đọc và đề xuất, không tự xếp lịch.</p>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={reset} disabled={msgs.length === 0 && !busy} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30 min-h-[32px]" aria-label="Hỏi lại từ đầu" title="Hỏi lại từ đầu"><RotateCcw className="w-4 h-4" /></button>
              <button type="button" onClick={() => setOpen(false)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] min-h-[32px]" aria-label="Thu nhỏ" title="Thu nhỏ — câu đang hỏi vẫn chạy tiếp"><Minus className="w-4 h-4" /></button>
            </div>
          </div>
          <div className="px-3 py-2 border-b border-[var(--border)] flex items-center gap-2 text-xs">
            <span className="text-[var(--text-faint)]">Model</span>
            <select aria-label="Model" value={model} onChange={(e) => {
                const v = e.target.value as RosterChatModel;
                setModel(v);
                try {
                  localStorage.setItem(MODEL_KEY, v);
                } catch {
                  /* bỏ qua */
                }
              }} className="bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text)] min-h-[28px]">
              {(Object.keys(MODEL_LABEL) as RosterChatModel[]).map((k) => <option key={k} value={k}>{MODEL_LABEL[k]}</option>)}
            </select>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {msgs.length === 0 && (
              <div className="flex flex-wrap gap-1.5">
                {SUGGEST.map((s) => (
                  <button key={s} type="button" onClick={() => void ask(s)} className="text-left px-2.5 py-1.5 rounded-xl text-xs border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)] min-h-[28px]">{s}</button>
                ))}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={m.role === "user" ? "ml-8 rounded-xl bg-[var(--surface-muted)] px-3 py-2 text-sm text-[var(--text)] whitespace-pre-wrap" : "text-sm leading-relaxed"}>
                <div className={m.error ? "text-[var(--danger)]" : "text-[var(--text)]"}>{m.role === "assistant" && !m.error ? <Answer text={m.text} /> : m.text}</div>
                {m.shown && m.shown.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.shown.map((s) => (
                      <button key={s.key} type="button" onClick={() => { onOpenShift(s.key, s.date); setOpen(false); }} className="px-2 py-1 rounded-lg text-xs font-bold border border-[var(--accent)] text-[var(--accent-text)] hover:bg-[var(--accent)]/15 min-h-[28px]">Mở ca {s.label}</button>
                    ))}
                  </div>
                )}
                {m.proposal && m.proposal.length > 0 && (
                  <div className="mt-2 rounded-xl border border-[var(--border)] p-2 space-y-1.5">
                    {m.proposal.map((r) => (
                      <label key={rowId(r)} className="flex items-start gap-2 text-xs">
                        <input type="checkbox" className="mt-0.5 accent-[var(--accent)]" disabled={!!m.applied || !onApply} checked={!!m.ticked?.includes(rowId(r))} onChange={() => toggle(i, rowId(r))} />
                        <span>
                          <b>{r.label}</b> · {r.role === "host" ? "host" : "trợ"} <b>{r.talentName}</b>
                          {r.replaces ? ` (thay ${r.replaces})` : ""} · tuần {r.weekHoursAfter}h
                          {r.reason && <span className="block text-[var(--text-muted)]">{r.reason}</span>}
                          {r.warnings.length > 0 && <span className="block text-[var(--warning)]">{r.warnings.join("; ")}</span>}
                        </span>
                      </label>
                    ))}
                    {m.applied ? (
                      <div className="text-xs text-[var(--text-muted)]">{m.applied}</div>
                    ) : onApply ? (
                      <button type="button" disabled={busy || !m.ticked?.length} onClick={() => void apply(i)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--accent)] text-[var(--accent-contrast)] disabled:opacity-40 min-h-[32px]">Áp dụng {m.ticked?.length ?? 0} nháp</button>
                    ) : null}
                  </div>
                )}
                {m.rules && m.rules.length > 0 && (
                  <div className="mt-2 rounded-xl border border-[var(--border)] p-2 space-y-1.5">
                    {m.rules.map((r) => (
                      <label key={ruleId(r)} className="flex items-start gap-2 text-xs">
                        <input type="checkbox" className="mt-0.5 accent-[var(--accent)]" disabled={!!m.rApplied || !onApplyRules} checked={!!m.rTicked?.includes(ruleId(r))} onChange={() => toggleRule(i, ruleId(r))} />
                        <span>
                          <b>{r.talentName}</b> · {r.role === "host" ? "host" : "trợ"}
                          <span className="block text-[var(--text-muted)]">{r.before} → <b className="text-[var(--text)]">{r.after}</b></span>
                          {r.reason && <span className="block text-[var(--text-muted)]">{r.reason}</span>}
                          {r.warnings.length > 0 && <span className="block text-[var(--warning)]">{r.warnings.join("; ")}</span>}
                        </span>
                      </label>
                    ))}
                    {m.rApplied ? (
                      <div className="text-xs text-[var(--text-muted)]">{m.rApplied}</div>
                    ) : onApplyRules ? (
                      <button type="button" disabled={busy || !m.rTicked?.length} onClick={() => void applyRules(i)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--accent)] text-[var(--accent-contrast)] disabled:opacity-40 min-h-[32px]">Lưu {m.rTicked?.length ?? 0} luật</button>
                    ) : null}
                  </div>
                )}
                {m.meta && <div className="mt-1 text-2xs text-[var(--text-faint)]">{m.meta}</div>}
              </div>
            ))}
            {busy && <div className="flex items-center gap-2 text-xs text-[var(--text-faint)]"><Loader2 className="w-3.5 h-3.5 animate-spin" />{step || "Đang đọc"}…</div>}
            <div ref={endRef} />
          </div>
          <form className="p-2 border-t border-[var(--border)] flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
            <textarea
              ref={boxRef}
              aria-label="Câu hỏi"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(q); } }}
              rows={2}
              placeholder="Hỏi về lịch…"
              className="flex-1 resize-none bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text)]"
            />
            <button type="submit" disabled={busy || !q.trim()} className="self-end inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] disabled:opacity-40" aria-label="Gửi câu hỏi"><Send className="w-4 h-4" /></button>
          </form>
        </div>
      )}
    </>
  );
};
