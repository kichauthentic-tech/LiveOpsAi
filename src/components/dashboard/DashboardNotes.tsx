import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, NotebookPen, Pencil, Plus, Trash2, X } from "lucide-react";
import { addDays, isoWeekNumber, isoWeekStart } from "../../lib/dateUtils";
import { fetchDashboardNotes, saveDashboardNote, type DashboardNotes } from "../../lib/db/dashboardNotes";
import { useToast } from "../../hooks/useToast";
import { useEscapeKey } from "../../hooks/useEscapeKey";

// Ghi chú insight dưới từng phần của Dashboard (20/12/2026, user: "dưới mỗi phần có một phần note phân tích insight có thể chỉnh sửa
// để làm report tuần", rồi "giữ theo tuần"). Một ghi chú = (tuần đang chọn thứ Hai→Chủ nhật, khoá phần); tuần sau không đè tuần trước.
// Tuần chọn ở thanh <NoteWeekBar>, độc lập với bộ chọn tháng của Dashboard. Khoá phần đặt tại chỗ dùng:
//   all:strip:<sàn> · all:table · all:cum:<sàn>            — trang "Tất cả account"
//   hist:<sàn>                                              — trang "Qua các tháng"
//   acc:<brandId>:<sàn>:head|lens|metrics|slots             — trang "Account"
// Chỉ ceo/operations/admin thấy và sửa (cùng RLS 0260); vai khác không có Provider ⇒ <InsightNote> không hiện gì.

interface Ctx {
  notes: DashboardNotes;
  /** Ghi chú cùng phần của tuần liền trước — cho nút "Chép từ tuần trước". */
  prev: DashboardNotes;
  shared: boolean;
  ready: boolean;
  save: (key: string, text: string | null) => Promise<void>;
}
const NotesCtx = createContext<Ctx | null>(null);

/** week = ngày thứ Hai của tuần ghi chú. */
export const DashboardNotesProvider: React.FC<{ week: string; enabled: boolean; children: React.ReactNode }> = ({ week, enabled, children }) => {
  const [state, setState] = useState<{ week: string; notes: DashboardNotes; prev: DashboardNotes; shared: boolean } | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetchDashboardNotes(week)
      .then((r) => { if (alive) setState({ week, notes: r.notes, prev: r.prev, shared: r.shared }); })
      .catch(() => { if (alive) { setState({ week, notes: {}, prev: {}, shared: false }); showToast("Chưa đọc được ghi chú Dashboard, thử tải lại trang."); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- showToast đổi mỗi lần render
  }, [week, enabled]);

  const save = useCallback(async (key: string, text: string | null) => {
    const shared = state?.shared ?? false;
    const saved = await saveDashboardNote(week, key, text, shared);
    setState((s) => {
      if (!s || s.week !== week) return s;
      const notes = { ...s.notes };
      if (saved) notes[key] = saved; else delete notes[key];
      return { ...s, notes };
    });
  }, [week, state?.shared]);

  const value = useMemo<Ctx | null>(() => {
    if (!enabled) return null;
    const cur = state && state.week === week ? state : null;
    return { notes: cur?.notes ?? {}, prev: cur?.prev ?? {}, shared: cur?.shared ?? true, ready: !!cur, save };
  }, [enabled, state, week, save]);

  return <NotesCtx.Provider value={value}>{children}</NotesCtx.Provider>;
};

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** "Tuần 51 · 14/12–20/12" */
export const weekLabel = (week: string) => `Tuần ${isoWeekNumber(week).week} · ${dm(week)}–${dm(addDays(week, 6))}`;

/** Nút chọn tuần ghi chú insight dạng popover gọn (đặt ngay trên hàng công cụ PageHeader). */
export const NoteWeekButton: React.FC<{ week: string; onChange: (w: string) => void; today: string }> = ({ week, onChange, today }) => {
  const ctx = useContext(NotesCtx);
  const [open, setOpen] = useState(false);
  useEscapeKey(open, () => setOpen(false));
  if (!ctx) return null;
  const thisWeek = isoWeekStart(today);
  const wNum = isoWeekNumber(week).week;
  const count = Object.keys(ctx.notes).length;
  const btn = "inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-30 disabled:hover:border-[var(--border)]";
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border min-h-[32px] transition-colors ${open || week !== thisWeek ? "border-[var(--accent)] text-[var(--text)] bg-[var(--accent)]/10" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)]"}`}
        title={`Ghi chú insight · ${weekLabel(week)}`}
      >
        <NotebookPen className="w-3.5 h-3.5" />
        <span>Ghi chú T{wNum}</span>
        {count > 0 && <span className="px-1.5 py-px rounded-full text-2xs bg-[var(--accent)]/20 text-[var(--accent-text)] tabular-nums">{count}</span>}
        <ChevronDown className="w-3 h-3 opacity-70" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden="true" />
          <div role="dialog" aria-label="Chọn tuần ghi chú insight" className="absolute right-0 top-full mt-2 z-40 w-72 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-xl space-y-2.5">
            <p className="text-2xs font-semibold text-[var(--text-faint)]">Tuần ghi chú insight (lưu riêng từng tuần)</p>
            <div className="flex items-center justify-between gap-1.5">
              <button type="button" className={btn} aria-label="Tuần trước" onClick={() => onChange(addDays(week, -7))}><ChevronLeft className="w-4 h-4" /></button>
              <b className="text-xs text-[var(--text)] tabular-nums text-center flex-1">{weekLabel(week)}{week === thisWeek ? " (tuần này)" : ""}</b>
              <button type="button" className={btn} aria-label="Tuần sau" disabled={week >= thisWeek} onClick={() => onChange(addDays(week, 7))}><ChevronRight className="w-4 h-4" /></button>
            </div>
            {week !== thisWeek && (
              <button type="button" onClick={() => onChange(thisWeek)} className="w-full text-center text-xs font-bold text-[var(--accent-text)] hover:underline py-1">Về tuần này</button>
            )}
          </div>
        </>
      )}
    </div>
  );
};

/** Thanh chọn tuần cho ghi chú; chỉ hiện khi có Provider (vai được ghi chú). Không cho chọn tuần tương lai. */
export const NoteWeekBar: React.FC<{ week: string; onChange: (w: string) => void; today: string }> = ({ week, onChange, today }) => {
  const ctx = useContext(NotesCtx);
  if (!ctx) return null;
  const thisWeek = isoWeekStart(today);
  const btn = "inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-30 disabled:hover:border-[var(--border)]";
  return (
    <div className="flex flex-wrap items-center justify-end gap-2" role="group" aria-label="Tuần của ghi chú insight">
      <span className="text-xs text-[var(--text-faint)]">Ghi chú insight cho</span>
      <button type="button" className={btn} aria-label="Tuần trước" onClick={() => onChange(addDays(week, -7))}><ChevronLeft className="w-4 h-4" /></button>
      <b className="text-xs text-[var(--text)] tabular-nums min-w-[150px] text-center">{weekLabel(week)}{week === thisWeek ? " (tuần này)" : ""}</b>
      <button type="button" className={btn} aria-label="Tuần sau" disabled={week >= thisWeek} onClick={() => onChange(addDays(week, 7))}><ChevronRight className="w-4 h-4" /></button>
      {week !== thisWeek && <button type="button" onClick={() => onChange(thisWeek)} className="text-xs font-bold text-[var(--accent)] hover:underline min-h-[30px]">Về tuần này</button>}
    </div>
  );
};

const when = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Ô ghi chú insight sửa được, đặt ngay dưới một phần của Dashboard. */
export const InsightNote: React.FC<{ noteKey: string; label?: string; className?: string }> = ({ noteKey, label, className = "" }) => {
  const ctx = useContext(NotesCtx);
  const { showToast } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  if (!ctx) return null;
  const note = ctx.notes[noteKey];
  const title = label ? `Insight · ${label}` : "Insight";

  const open = () => { setDraft(note?.text ?? ""); setEditing(true); };
  const commit = async (text: string | null) => {
    setBusy(true);
    try { await ctx.save(noteKey, text); setEditing(false); }
    catch (e) { showToast(e instanceof Error ? e.message : "Chưa lưu được ghi chú, thử lại."); }
    finally { setBusy(false); }
  };

  const frame = `rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-base)] px-3.5 py-2.5 ${className}`;

  if (editing) {
    return (
      <div className={frame} data-insight-note={noteKey}>
        <label className="block text-2xs font-semibold text-[var(--text-faint)] mb-1.5" htmlFor={`note-${noteKey}`}>{title}</label>
        <textarea id={`note-${noteKey}`} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={Math.min(12, Math.max(4, draft.split("\n").length + 1))}
          placeholder="Phân tích, nguyên nhân, việc cần làm… (dùng cho báo cáo tuần)"
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm leading-relaxed text-[var(--text)] resize-y focus:outline-none focus:border-[var(--accent)]" />
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <button type="button" disabled={busy} onClick={() => commit(draft)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold seg-on min-h-[30px] disabled:opacity-50"><Check className="w-3.5 h-3.5" />Lưu</button>
          <button type="button" disabled={busy} onClick={() => setEditing(false)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] min-h-[30px]"><X className="w-3.5 h-3.5" />Huỷ</button>
          {ctx.prev[noteKey] && draft.trim() === "" && <button type="button" disabled={busy} onClick={() => setDraft(ctx.prev[noteKey].text)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] min-h-[30px]"><Copy className="w-3.5 h-3.5" />Chép từ tuần trước</button>}
          {note && <button type="button" disabled={busy} onClick={() => commit(null)} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-[var(--text-faint)] hover:text-[var(--danger)] min-h-[30px]"><Trash2 className="w-3.5 h-3.5" />Xoá ghi chú</button>}
        </div>
      </div>
    );
  }

  if (!note) {
    return (
      <div className={`flex justify-end ${className}`}>
        <button type="button" onClick={open} disabled={!ctx.ready} data-insight-note={noteKey}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-2xs font-semibold text-[var(--text-faint)] hover:text-[var(--text)] hover:bg-[var(--surface-elevated)] transition-colors min-h-[28px] disabled:opacity-50">
          <Plus className="w-3 h-3" />Insight{label ? ` · ${label}` : ""}
        </button>
      </div>
    );
  }

  return (
    <div className={frame} data-insight-note={noteKey}>
      <div className="flex items-center justify-between gap-3 mb-1">
        <span className="text-2xs font-semibold text-[var(--text-faint)]">{title} <span className="font-normal">· cập nhật {when(note.updatedAt)}{ctx.shared ? "" : " · chỉ lưu trên máy này"}</span></span>
        <button type="button" onClick={open} className="inline-flex items-center gap-1 text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)] min-h-[26px]"><Pencil className="w-3 h-3" />Sửa</button>
      </div>
      <p className="text-sm leading-relaxed text-[var(--text)] whitespace-pre-wrap break-words">{note.text}</p>
    </div>
  );
};
