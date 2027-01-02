import React, { useState } from "react";
import { PackageX } from "lucide-react";
import { PlatformChip } from "../common/PlatformChip";
import { errorMessage } from "../../lib/errorMessage";
import { flagShiftNote, reportOutOfStock } from "../../lib/db/shiftNotes";
import { NOTE_KIND_DOT, NOTE_KIND_LABEL, NOTE_MAX, fmtNoteTime, groupNotes, notesFor, shiftDay, shopDataAt, type NoteChannel, type ShiftNote } from "../../lib/shiftNotes";
import { fmtDateVn } from "../../lib/format";

// Bản tin "Lưu ý ca" cạnh thẻ Ca kế tiếp (03/01/2027): trợ live, host đọc hết hàng / cần đẩy / CTKM / lưu ý của MỌI kênh, chọn kênh và
// ngày. Ca của mình chỉ là lựa chọn mở sẵn, vì lịch trên app có lúc chưa đổi kịp người live thật (user 03/01). Báo được hàng vừa hết và
// dòng chưa đúng. Ghi và sửa ở Bảng Vận Hành (ShiftNotesDesk).
export const ShiftNotesBoard: React.FC<{
  /** Lưu ý của mọi kênh trong ngày `date`. undefined = đang tải. */
  notes: ShiftNote[] | undefined;
  failed: boolean;
  channels: NoteChannel[];
  /** Kênh của ca đang live / ca tới, mở sẵn khi chưa chọn gì. */
  defaultKey?: string;
  date: string;
  today: string;
  onDate: (date: string) => void;
  onChanged: () => Promise<void>;
}> = ({ notes: all, failed, channels, defaultKey, date, today, onDate, onChanged }) => {
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [text, setText] = useState("");
  const [askId, setAskId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (fn: () => Promise<void>, done: () => void) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      done();
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const channel = channels.find((c) => c.key === (pickedKey ?? defaultKey)) ?? channels[0];
  if (!channel) return null;
  const { brandId, platform } = channel;
  const notes = all && notesFor(all, brandId, platform, date);
  const dataAt = notes ? shopDataAt(notes) : null;
  const tomorrow = shiftDay(today, 1);
  const yesterday = shiftDay(today, -1);
  const pick = (key: string) => {
    setPickedKey(key);
    setReporting(false);
    setAskId(null);
    setError("");
  };

  return (
    <section aria-label="Lưu ý ca" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black text-[var(--text)]">Lưu ý ca</h3>
        <div role="group" aria-label="Chọn ngày" className="flex flex-wrap items-center gap-1">
          {[[today, "Hôm nay"], [tomorrow, "Ngày mai"]].map(([d, label]) => (
            <button key={d} type="button" aria-pressed={date === d} onClick={() => onDate(d)} className={`min-h-8 px-2.5 rounded-lg border text-xs font-bold ${date === d ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              {label}
            </button>
          ))}
          <input
            type="date"
            aria-label="Ngày khác"
            value={date}
            onChange={(e) => e.target.value && onDate(e.target.value)}
            className={`min-h-8 px-2 rounded-lg border text-xs text-[var(--text)] bg-[var(--surface-base)] ${date === today || date === tomorrow ? "border-[var(--border)]" : "border-[var(--accent)]"}`}
          />
        </div>
      </div>

      <div role="group" aria-label="Chọn kênh" className="flex flex-wrap gap-1.5">
        {channels.map((c) => {
          const n = all ? notesFor(all, c.brandId, c.platform, date).length : 0;
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={c.key === channel.key}
              onClick={() => pick(c.key)}
              className={`inline-flex items-center gap-1.5 min-h-8 px-2 rounded-lg border text-xs font-bold ${c.key === channel.key ? "seg-on" : "border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)]"}`}
            >
              {c.brandName} <PlatformChip platform={c.platform} />
              {n > 0 && <span className="tabular-nums font-medium opacity-80">{n}</span>}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 min-h-8">
        <p className="text-xs text-[var(--text-muted)]">
          <b className="text-[var(--text)]">{channel.brandName} {platform}</b> · {fmtDateVn(date, false)}
          {channel.mine ? " · có ca của bạn" : !channel.hasShift && " · không có ca trên lịch"}
        </p>
        {/* DB nhận báo hết của hôm nay và hôm qua (ca qua đêm). */}
        {date <= today && date >= yesterday && (
          <button
            type="button"
            onClick={() => setReporting((v) => !v)}
            aria-expanded={reporting}
            className="inline-flex items-center gap-1.5 min-h-8 px-2.5 rounded-lg border border-[var(--border)] text-xs font-bold text-[var(--text)] hover:border-[var(--accent)]"
          >
            <PackageX className="w-3.5 h-3.5" /> Báo hết hàng
          </button>
        )}
      </div>

      {reporting && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => reportOutOfStock(brandId, platform, date, text.trim()), () => { setText(""); setReporting(false); });
          }}
        >
          <input
            autoFocus
            value={text}
            maxLength={NOTE_MAX}
            onChange={(e) => setText(e.target.value)}
            aria-label="Mã, màu, size đã hết"
            placeholder="Mã, màu, size đã hết"
            className="flex-1 basis-40 min-w-0 min-h-9 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-sm text-[var(--text)]"
          />
          <button type="submit" disabled={busy || !text.trim()} className="min-h-9 px-4 rounded-lg bg-[var(--accent)] text-white text-xs font-bold disabled:opacity-50">Gửi</button>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}

      {notes === undefined ? (
        <p className="text-xs text-[var(--text-muted)]">{failed ? "Chưa tải được lưu ý. Kiểm tra mạng rồi mở lại trang." : "Đang tải…"}</p>
      ) : notes.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">{date > today ? "Chưa có. OPS ghi khi gần tới ngày live." : "Chưa có lưu ý nào cho kênh này."}</p>
      ) : (
        groupNotes(notes).map((g) => (
          <div key={g.kind} className="space-y-1">
            <p className="text-xs font-bold text-[var(--text-muted)] flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${NOTE_KIND_DOT[g.kind]}`} /> {NOTE_KIND_LABEL[g.kind]}
            </p>
            <ul className="divide-y divide-[var(--border-muted)]">
              {g.items.map((n) => (
                <li key={n.id} className="py-1.5 flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm break-words ${n.wrongByName !== null ? "text-[var(--text-faint)] line-through" : "text-[var(--text)]"}`}>{n.body}</p>
                    {n.wrongByName !== null ? (
                      <p className="text-2xs text-amber-300">{n.wrongByName || "Có người"} báo chưa đúng, chờ OPS xem</p>
                    ) : (
                      n.source === "team" && <p className="text-2xs text-[var(--text-muted)]">{n.byName} báo lúc {fmtNoteTime(n.createdAt)}</p>
                    )}
                  </div>
                  {n.wrongByName === null &&
                    (askId === n.id ? (
                      <span className="flex gap-1 shrink-0">
                        <button type="button" disabled={busy} onClick={() => void run(() => flagShiftNote(n.id), () => setAskId(null))} className="min-h-7 px-2 rounded-lg bg-amber-600 text-white text-2xs font-bold disabled:opacity-50">Báo chưa đúng</button>
                        <button type="button" onClick={() => setAskId(null)} className="min-h-7 px-2 rounded-lg border border-[var(--border)] text-2xs font-bold text-[var(--text-muted)]">Huỷ</button>
                      </span>
                    ) : (
                      <button type="button" onClick={() => setAskId(n.id)} aria-label={`Báo chưa đúng: ${n.body}`} className="shrink-0 -my-1 min-h-7 px-2 rounded-lg text-2xs font-bold text-[var(--text-faint)] hover:text-[var(--text)]">Sai?</button>
                    ))}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {dataAt && <p className="text-2xs text-[var(--text-faint)]">Số từ sàn lúc {fmtNoteTime(dataAt)}</p>}
    </section>
  );
};
