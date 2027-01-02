import React, { useMemo, useState } from "react";
import { Check, NotebookPen, Pencil, Trash2, X } from "lucide-react";
import type { LiveSession } from "../types";
import { PlatformChip } from "./common/PlatformChip";
import { ChipPicker } from "./ui/ChipChoice";
import { errorMessage } from "../lib/errorMessage";
import { fmtDateVn } from "../lib/format";
import { addShiftNotes, deleteShiftNote, replaceShopNotes, updateShiftNote } from "../lib/db/shiftNotes";
import { NOTE_KINDS, NOTE_KIND_DOT, NOTE_KIND_LABEL, NOTE_MAX, fmtNoteTime, groupNotes, noteChannels, notesFor, parseNotes, shopDataAt, type NoteChannel, type ShiftNote, type ShiftNoteKind } from "../lib/shiftNotes";

// Chỗ ghi "Lưu ý ca" của OPS và trainer (03/01/2027), nằm ở Bảng Vận Hành theo ngày đang xem: chọn kênh (có ca trong ngày đứng trước), dán tin
// Zalo hoặc nhập, mỗi dòng một ý. App nhận loại từng dòng, người ghi đổi được trước khi lưu. Bản lấy từ sàn (dòng đầu "SỐ TỪ SÀN | …") dán
// cùng ô này và thay hết dòng từ sàn cũ của kênh. Trợ live, host thấy ngay ở Ca của tôi.
/** Dòng từ sàn không ghi nguồn từng dòng: giờ lấy số nằm một chỗ ở cuối danh sách. */
const sourceText = (n: ShiftNote) => (n.source === "shop" ? "" : n.source === "team" ? `${n.byName} báo lúc ${fmtNoteTime(n.createdAt)}` : n.byName);

export const ShiftNotesDesk: React.FC<{
  sessions: LiveSession[];
  date: string;
  /** null = DB chưa có bảng ⇒ ẩn cả khối. */
  notes: ShiftNote[] | null | undefined;
  onChanged: () => Promise<void>;
}> = ({ sessions, date, notes, onChanged }) => {
  const channels = useMemo(() => noteChannels(sessions, notes ?? [], date), [sessions, notes, date]);

  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = channels.find((c) => c.key === openKey);
  if (notes === null || channels.length === 0) return null;
  const listOf = (c: NoteChannel) => notesFor(notes ?? [], c.brandId, c.platform, date);

  return (
    <section aria-label="Lưu ý ca" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-sm font-black text-[var(--text)] flex items-center gap-2"><NotebookPen className="w-4 h-4 text-[var(--accent-text)]" /> Lưu ý ca {fmtDateVn(date, false)}</h3>
        <div role="group" aria-label="Chọn kênh để ghi" className="flex flex-wrap gap-1.5">
          {channels.map((c) => {
            const list = listOf(c);
            const wrong = list.filter((n) => n.wrongByName !== null).length;
            return (
              <button
                key={c.key}
                type="button"
                aria-expanded={openKey === c.key}
                onClick={() => setOpenKey(openKey === c.key ? null : c.key)}
                className={`inline-flex items-center gap-1.5 min-h-8 px-2.5 rounded-lg border text-xs font-bold ${openKey === c.key ? "seg-on" : "border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)]"}`}
              >
                {c.brandName} <PlatformChip platform={c.platform} />
                <span className="font-medium tabular-nums opacity-80">{notes === undefined ? "…" : list.length || (c.hasShift ? "trống" : "không có ca")}</span>
                {wrong > 0 && <span className="px-1.5 rounded-full bg-amber-600 text-white text-2xs">{wrong} báo sai</span>}
              </button>
            );
          })}
        </div>
      </div>
      {open && <ChannelNotes key={`${open.key}|${date}`} channel={open} date={date} list={listOf(open)} onChanged={onChanged} />}
    </section>
  );
};

const ChannelNotes: React.FC<{ channel: NoteChannel; date: string; list: ShiftNote[]; onChanged: () => Promise<void> }> = ({ channel, date, list, onChanged }) => {
  const [text, setText] = useState("");
  const [until, setUntil] = useState(date);
  /** Loại người ghi đã đổi tay, theo nội dung dòng (sửa dòng khác không mất lựa chọn). */
  const [picked, setPicked] = useState<Record<string, ShiftNoteKind>>({});
  const [edit, setEdit] = useState<{ id: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const parsed = useMemo(() => parseNotes(text), [text]);
  const lines = parsed.lines.map((l) => ({ ...l, kind: picked[l.body] ?? l.kind }));
  const shop = parsed.shop;
  const wrongChannel = !!shop && (shop.platform !== channel.platform || shop.brandName.toLowerCase() !== channel.brandName.toLowerCase());
  const dataAt = shopDataAt(list);

  const run = async (fn: () => Promise<void>, ok: string, done: () => void) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      done();
      await onChanged();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(
      () => (shop ? replaceShopNotes(channel.brandId, channel.platform, shop.dataAt, lines) : addShiftNotes(channel.brandId, channel.platform, date, until < date ? date : until, lines)),
      `Đã lưu ${lines.length} dòng. Trợ live và host thấy ở Ca của tôi.`,
      () => { setText(""); setPicked({}); setUntil(date); }
    );

  return (
    <div className="grid gap-4 lg:grid-cols-2 border-t border-[var(--border-muted)] pt-3">
      <div className="space-y-2 min-w-0">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          aria-label="Nội dung lưu ý, mỗi dòng một ý"
          placeholder={"Nhập hoặc dán tin Zalo, mỗi dòng một ý\nHết hàng: M1016 Da đậm B80\nVoucher 30K từ 20:00"}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-base)] p-3 text-sm text-[var(--text)]"
        />
        {lines.length > 0 && (
          <ul aria-label="Xem trước" className="divide-y divide-[var(--border-muted)]">
            {lines.map((l, i) => (
              <li key={i} className="py-1.5 flex items-start gap-2">
                <ChipPicker options={NOTE_KINDS} value={l.kind} display={(k) => NOTE_KIND_LABEL[k]} label={`Loại của dòng ${i + 1}`} onChange={(k) => k && setPicked((p) => ({ ...p, [l.body]: k }))} />
                <span className="flex-1 min-w-0 pt-1 text-sm text-[var(--text)] break-words">{l.body}</span>
              </li>
            ))}
          </ul>
        )}
        {shop && !wrongChannel && <p className="text-xs text-[var(--text-muted)]">Số từ sàn lúc {fmtNoteTime(shop.dataAt)}. Lưu sẽ thay các dòng từ sàn cũ, giữ dòng ghi tay.</p>}
        {wrongChannel && <p role="alert" className="text-xs text-rose-300">Đoạn này là số của {shop.brandName} {shop.platform}. Chọn đúng kênh rồi dán lại.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void save()} disabled={busy || wrongChannel || lines.length === 0} className="min-h-9 px-4 rounded-lg bg-[var(--accent)] text-white text-xs font-bold disabled:opacity-50">
            {lines.length > 0 ? `Lưu ${lines.length} dòng` : "Lưu"}
          </button>
          {!shop && (
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              Hiện tới hết ngày
              <input type="date" value={until} min={date} onChange={(e) => e.target.value && setUntil(e.target.value)} className="min-h-9 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-xs text-[var(--text)]" />
            </label>
          )}
          {msg && <span role="status" className={`text-xs ${msg.ok ? "text-emerald-300" : "text-rose-300"}`}>{msg.text}</span>}
        </div>
      </div>

      <div className="space-y-3 min-w-0">
        {list.length === 0 && <p className="text-sm text-[var(--text-muted)]">Chưa có lưu ý nào cho kênh này.</p>}
        {groupNotes(list).map((g) => (
          <div key={g.kind} className="space-y-1">
            <p className="text-xs font-bold text-[var(--text-muted)] flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${NOTE_KIND_DOT[g.kind]}`} /> {NOTE_KIND_LABEL[g.kind]}</p>
            <ul className="divide-y divide-[var(--border-muted)]">
              {g.items.map((n) => (
                <li key={n.id} className="py-1.5 flex items-start gap-1">
                  {edit?.id === n.id ? (
                    <form className="flex flex-1 min-w-0 gap-1" onSubmit={(e) => { e.preventDefault(); void run(() => updateShiftNote(n.id, edit.body), "Đã sửa.", () => setEdit(null)); }}>
                      <input autoFocus value={edit.body} maxLength={NOTE_MAX} onChange={(e) => setEdit({ id: n.id, body: e.target.value })} aria-label="Sửa lưu ý" className="flex-1 min-w-0 min-h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-sm text-[var(--text)]" />
                      <button type="submit" disabled={busy || !edit.body.trim()} aria-label="Lưu dòng này" className="p-2 rounded-lg text-emerald-300 disabled:opacity-50"><Check className="w-4 h-4" /></button>
                      <button type="button" onClick={() => setEdit(null)} aria-label="Huỷ sửa" className="p-2 rounded-lg text-[var(--text-muted)]"><X className="w-4 h-4" /></button>
                    </form>
                  ) : (
                    <>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-[var(--text)] break-words">{n.body}</p>
                        <p className="text-2xs text-[var(--text-muted)] empty:hidden">{[sourceText(n), n.toDate > date && n.source === "manual" ? `tới hết ${fmtDateVn(n.toDate, false)}` : ""].filter(Boolean).join(" · ")}</p>
                        {n.wrongByName !== null && (
                          <p className="text-xs text-amber-300 flex flex-wrap items-center gap-2">
                            {n.wrongByName || "Có người"} báo chưa đúng
                            <button type="button" disabled={busy} onClick={() => void run(() => updateShiftNote(n.id, n.body), "Đã giữ dòng này.", () => undefined)} className="min-h-7 px-2 rounded-lg border border-[var(--border)] text-2xs font-bold text-[var(--text)]">Vẫn đúng, giữ lại</button>
                          </p>
                        )}
                      </div>
                      <button type="button" onClick={() => setEdit({ id: n.id, body: n.body })} aria-label={`Sửa: ${n.body}`} className="p-2 rounded-lg text-[var(--text-faint)] hover:text-[var(--text)]"><Pencil className="w-3.5 h-3.5" /></button>
                      <button type="button" disabled={busy} onClick={() => void run(() => deleteShiftNote(n.id), "Đã xoá.", () => undefined)} aria-label={`Xoá: ${n.body}`} className="p-2 rounded-lg text-[var(--text-faint)] hover:text-rose-300"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {dataAt && <p className="text-2xs text-[var(--text-faint)]">Số từ sàn lúc {fmtNoteTime(dataAt)}, hiện tới hết ngày kế tiếp.</p>}
      </div>
    </div>
  );
};
