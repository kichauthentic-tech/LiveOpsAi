// "Đọc hiệu suất" (15/12, bản chạy thử): đọc ngày / đợt campaign / 7 ngày của một kênh từ số giao ca đã có trong app — không nhập
// thêm gì. Code tính hết số (lib/liveReading/performanceReading); nút "AI đọc giúp" gửi bản tóm tắt cho đường "Hỏi số liệu".
import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ClipboardCopy, Loader2, ScanSearch, Sparkles, X } from "lucide-react";
import { authedFetch } from "../../lib/authedFetch";
import { resolveCampBucketType } from "../../lib/campaignDays";
import { addDays } from "../../lib/dateUtils";
import { fmtDateVn, fmtNum, fmtVndShort } from "../../lib/format";
import { actionsOf, lastCampWindow, liveDays, NOTABLE, readDay, readPerformance, type ChannelSessions } from "../../lib/liveReading/performanceReading";
import type { ProductReading } from "../../lib/liveReading/productReading";
import { AI_QUESTION, aiContext, factorValue, followLine, noActionLine, signalValue, signed, spanOf, streakLine, teamText, verdictOf } from "../../lib/liveReading/readingText";
import { Answer } from "./AskPanel";
import { ChannelChips } from "./Panels";
import type { RoomChannel } from "./types";

type Mode = "day" | "camp" | "week";
const MODES: { id: Mode; label: string }[] = [
  { id: "day", label: "Ngày" },
  { id: "camp", label: "Đợt campaign" },
  { id: "week", label: "7 ngày" }
];
const chip = (on: boolean) => `px-2.5 py-1 rounded-full text-xs font-bold border min-h-[28px] ${on ? "border-[var(--accent)] text-[var(--text)] bg-[var(--accent)]/15" : "border-[var(--border)] text-[var(--text-muted)]"}`;
const tone = (change: number) => (change >= NOTABLE ? "text-emerald-400" : change <= -NOTABLE ? "text-rose-400" : "text-[var(--text-muted)]");

interface Props {
  open: boolean;
  onClose: () => void;
  channels: RoomChannel[];
  today: string;
  /** Kết quả đọc file sản phẩm (bảng "Ca sau đẩy gì"), nếu đã chọn file trong phiên làm việc này. */
  products: ProductReading | null;
}

export const PerformanceReadingPanel: React.FC<Props> = ({ open, onClose, channels, today, products }) => {
  const withData = useMemo(() => (open ? channels.filter((c) => liveDays(c.sessions).some((d) => d <= today)) : []), [open, channels, today]);
  const [picked, setPicked] = useState("");
  const [mode, setMode] = useState<Mode>("day");
  const [date, setDate] = useState("");
  const [shiftId, setShiftId] = useState("");
  const [ai, setAi] = useState<{ key: string; busy: boolean; text: string; meta: string } | null>(null);
  const [copied, setCopied] = useState("");

  // Mặc định mở kênh vừa có số mới nhất; cùng ngày thì kênh bán nhiều nhất hôm đó.
  const channel =
    withData.find((c) => c.key === picked) ??
    withData
      .map((c) => {
        const last = liveDays(c.sessions).filter((d) => d <= today).at(-1) ?? "";
        return { c, last, gmv: c.sessions.filter((s) => s.date === last).reduce((n, s) => Math.max(n, s.actualGmv ?? 0), 0) };
      })
      .sort((a, b) => b.last.localeCompare(a.last) || b.gmv - a.gmv)[0]?.c;
  const data = useMemo(() => {
    if (!channel) return null;
    const month = today.slice(0, 7);
    // Khung camp của Kế Hoạch Tháng chỉ áp cho tháng này; tháng cũ theo lịch cố định (cùng cách Cả tháng xếp loại ngày).
    const ch: ChannelSessions = { sessions: channel.sessions, platform: channel.platform, bucketOf: (d) => (d.startsWith(month) ? channel.bucketOf(d) : resolveCampBucketType(d)) };
    const days = liveDays(ch.sessions).filter((d) => d <= today);
    const day = days.includes(date) ? date : days[days.length - 1];
    const camp = lastCampWindow(ch);
    const dayReading = mode === "day" && day ? readDay(ch, day) : null;
    const period =
      mode === "day" ? (dayReading?.reading ?? null)
      : mode === "week" ? readPerformance(ch, addDays(days[days.length - 1], -6), days[days.length - 1])
      : camp ? readPerformance(ch, camp.from, camp.to) : null;
    // Bấm một ca ⇒ cả bảng đọc riêng ca đó; danh sách ca vẫn là của kỳ đang xem.
    const one = period && shiftId && period.shifts.some((s) => s.id === shiftId) ? readPerformance(ch, period.from, period.to, shiftId) : null;
    const reading = one ?? period;
    const earlier = reading ? days.filter((d) => d < reading.from).slice(-5).reverse().map((d) => readPerformance(ch, d, d)!) : [];
    return { ch, days, day, camp, dayReading: one ? null : dayReading, period, one, reading, earlier };
  }, [channel, mode, date, today, shiftId]);

  if (!open) return null;
  const reading = data?.reading ?? null;
  const oneShift = data?.one?.shifts[0];
  const oneLabel = oneShift ? `ca ${oneShift.time}` : "";
  const key = `${channel?.key}|${mode}|${reading?.from}|${reading?.to}|${oneShift?.id ?? ""}`;
  const mine = ai?.key === key ? ai : null;
  // Chỉ ghép file sản phẩm khi tên tài khoản của file chứa tên brand đang xem.
  const matched = products && channel && products.account.toLowerCase().includes(channel.brand.name.toLowerCase().split(/\s+/)[0]) ? products : null;
  const actions = reading ? actionsOf(reading) : [];
  const maxMoney = Math.max(1, ...(reading?.factors.map((f) => Math.abs(f.money)) ?? []));
  const step = (by: number) => {
    if (!data?.day) return;
    const next = data.days[data.days.indexOf(data.day) + by];
    if (next) setDate(next);
  };

  const askAi = async () => {
    if (!reading || !channel || !data) return;
    setAi({ key, busy: true, text: "", meta: "" });
    try {
      const context = aiContext(oneLabel ? `${channel.name}, riêng ${oneLabel}` : channel.name, reading, data.dayReading, data.earlier, matched);
      const send = async (extra: { prefer: "claude" | "gemini"; model?: string }) => {
        const res = await authedFetch("/api/ai/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: AI_QUESTION, history: [], context, fallback: true, ...extra })
        });
        const body = await res.json().catch(() => ({}));
        return { ok: res.ok && body.success, body };
      };
      let out = await send({ prefer: "claude" });
      // Model mặc định quá tải hoặc quá 25 giây ⇒ thử lại một lần bằng bản Gemini nhẹ.
      if (!out.ok && out.body.code === "ai_all_failed") out = await send({ prefer: "gemini", model: "gemini-flash-lite-latest" });
      const { ok, body } = out;
      setAi({ key, busy: false, text: ok ? String(body.text) : body.code === "ai_not_configured" ? "Server chưa có khoá API của Claude lẫn Gemini." : String(body.error || "AI chưa trả lời được, thử lại sau."), meta: ok ? `Trả lời bởi ${body.provider === "gemini" ? "Gemini" : "Claude"}` : "" });
    } catch {
      setAi({ key, busy: false, text: "Không gọi được server của app, tải lại trang rồi thử lại.", meta: "" });
    }
  };
  const copy = async () => {
    if (!reading || !channel) return;
    try {
      await navigator.clipboard.writeText(teamText(oneLabel ? `${channel.name} · ${oneLabel}` : channel.name, reading, data?.dayReading ?? null));
      setCopied(key);
    } catch {
      setCopied("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Đọc hiệu suất">
      <button type="button" aria-label="Đóng" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-2xl h-full bg-[var(--surface)] border-l border-[var(--border)] flex flex-col">
        <div className="flex items-start justify-between gap-2 p-4 border-b border-[var(--border)]">
          <div>
            <h3 className="font-black text-[var(--text)] flex items-center gap-2"><ScanSearch className="w-4 h-4 text-[var(--accent-text)]" />Đọc hiệu suất</h3>
            <p className="text-xs text-[var(--text-faint)]">Bản chạy thử · từ số giao ca đã có trong app. Mức thường = cùng loại ngày, cùng giai đoạn, 3 tháng trước.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] min-h-[32px]" aria-label="Đóng"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!channel && <p className="text-sm text-[var(--text-muted)]">Chưa kênh nào có ca đã có số.</p>}
          {channel && <ChannelChips channels={withData} value={channel.key} onChange={(k) => { setPicked(k); setDate(""); }} />}
          {channel && (
            <div className="flex flex-wrap items-center gap-1.5">
              {MODES.map((m) => <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)} className={chip(mode === m.id)}>{m.label}</button>)}
              {mode === "day" && data?.day && (
                <span className="ml-auto inline-flex items-center gap-1 text-sm font-bold text-[var(--text)]">
                  <button type="button" aria-label="Ngày live trước" onClick={() => step(-1)} className="p-1.5 min-h-[28px]"><ChevronLeft className="w-4 h-4" /></button>
                  {fmtDateVn(data.day)}
                  <button type="button" aria-label="Ngày live sau" onClick={() => step(1)} className="p-1.5 min-h-[28px]"><ChevronRight className="w-4 h-4" /></button>
                </span>
              )}
            </div>
          )}
          {mode === "camp" && channel && !reading && <p className="text-sm text-[var(--text-muted)]">Chưa có đợt campaign nào có số.</p>}

          {reading && channel && (
            <>
              <section className="space-y-1">
                {oneShift && (
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-[var(--accent-text)]">
                    Riêng {oneLabel} · {oneShift.host || "chưa có host"}
                    <button type="button" onClick={() => setShiftId("")} className={chip(false)}>Xem lại cả kỳ</button>
                  </p>
                )}
                <p className="text-xs text-[var(--text-faint)]">{spanOf(reading)} · {reading.phase} · {reading.shifts.length} ca · {fmtNum(reading.hours)}h · {fmtNum(reading.orders, 0)} đơn</p>
                <p className="text-2xl font-black text-[var(--text)]">{fmtVndShort(reading.gmv)}</p>
                <p className="text-sm text-[var(--text)]">{verdictOf(reading)}</p>
                {reading.missing.count > 0 && <p className="text-xs text-amber-400">{reading.missing.count} ca huỷ hoặc chưa có số{reading.missing.target > 0 ? `, target ${fmtVndShort(reading.missing.target)}` : ""}, chưa tính ở trên.</p>}
                {!reading.enough && <p className="text-xs text-amber-400">Mới {reading.orders} đơn, coi là gợi ý.</p>}
              </section>

              {reading.factors.length > 0 && (
                <section className="space-y-1.5">
                  <h4 className="text-sm font-black text-[var(--text)]">GMV lệch mức thường do đâu</h4>
                  {reading.factors.map((f) => (
                    <div key={f.key} className="grid grid-cols-[7.5rem_1fr_4.5rem] items-center gap-2 text-xs">
                      <span className="text-[var(--text-muted)]">{f.label}</span>
                      <span className="relative h-4 rounded bg-[var(--border)]/40">
                        <span className={`absolute top-0 h-4 rounded ${f.money >= 0 ? "bg-emerald-500 left-1/2" : "bg-rose-500 right-1/2"}`} style={{ width: `${(Math.abs(f.money) / maxMoney) * 50}%` }} />
                        <span className="absolute top-0 left-1/2 h-4 w-px bg-[var(--text-faint)]" />
                      </span>
                      <span className={`text-right font-bold ${tone(f.change)}`}>{f.money >= 0 ? "+" : "−"}{fmtVndShort(Math.abs(f.money))}</span>
                      {Math.abs(f.change) >= NOTABLE && (
                        <span className="col-span-3 text-[var(--text-faint)] -mt-1">{signed(f.change)} ({factorValue(f.key, f.now)}, thường {factorValue(f.key, f.usual)}): {f.reason}</span>
                      )}
                    </div>
                  ))}
                </section>
              )}

              <section className="space-y-1.5">
                <h4 className="text-sm font-black text-[var(--text)]">Việc cho phiên sau</h4>
                {data?.dayReading && followLine(data.dayReading) && <p className="text-xs text-[var(--text-muted)]">{followLine(data.dayReading)}</p>}
                {data?.dayReading && streakLine(data.dayReading) && <p className="text-xs text-rose-400">{streakLine(data.dayReading)}</p>}
                {actions.length === 0 && <p className="text-sm text-[var(--text-muted)]">{noActionLine(reading)}</p>}
                <ol className="space-y-1.5">
                  {actions.map((a) => (
                    <li key={a.key} className="rounded-xl border border-[var(--border)] px-3 py-2">
                      <div className="text-sm font-bold text-[var(--text)]">{a.action}</div>
                      {a.passAt != null && <div className="text-xs text-[var(--text-muted)]">Đạt nếu {a.label} từ {factorValue(a.key, a.passAt)} trở lên, vừa rồi {factorValue(a.key, a.now)}</div>}
                    </li>
                  ))}
                </ol>
              </section>

              {reading.signals.length > 0 && (
                <section className="space-y-1.5">
                  <h4 className="text-sm font-black text-[var(--text)]">Khán giả</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {reading.signals.map((s) => (
                      <div key={s.key} className="rounded-xl border border-[var(--border)] px-3 py-2">
                        <div className="text-xs text-[var(--text-faint)]">{s.label}</div>
                        <div className="text-sm font-bold text-[var(--text)]">{signalValue(s, s.now)} <span className={`text-xs ${tone(s.change)}`}>{signed(s.change)}</span></div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="space-y-1.5">
                <h4 className="text-sm font-black text-[var(--text)]">Từng ca <span className="font-normal text-xs text-[var(--text-faint)]">bấm để đọc riêng</span></h4>
                <ul className="divide-y divide-[var(--border)]">
                  {data!.period!.shifts.map((s) => (
                    <li key={s.id}>
                      <button type="button" aria-pressed={s.id === oneShift?.id} onClick={() => setShiftId(s.id === oneShift?.id ? "" : s.id)} className={`w-full text-left py-1.5 px-1 rounded-lg flex flex-wrap items-baseline justify-between gap-x-3 text-xs ${s.id === oneShift?.id ? "bg-[var(--accent)]/15" : ""}`}>
                      <span className="text-[var(--text-muted)]">{data!.period!.from === data!.period!.to ? "" : `${fmtDateVn(s.date, false)} · `}{s.time} · {s.host || "chưa có host"}{s.target > 0 ? ` · target ${fmtVndShort(s.target)}` : ""}</span>
                      <span className="font-bold text-[var(--text)]">
                        {fmtVndShort(s.gmv)}
                        {s.usual ? <span className={`ml-2 ${tone(s.gmv / s.usual - 1)}`}>{signed(s.gmv / s.usual - 1)}</span> : null}
                      </span>
                      {s.worst && <span className="w-full text-[var(--text-faint)]">Yếu nhất: {s.worst.label} {signed(s.worst.change)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={askAi} disabled={mine?.busy} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold border border-[var(--accent)] text-[var(--accent-text)] min-h-[40px]">
                    {mine?.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}AI đọc giúp
                  </button>
                  <button type="button" onClick={copy} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold border border-[var(--border)] text-[var(--text-muted)] min-h-[40px]">
                    <ClipboardCopy className="w-4 h-4" />{copied === key ? "Đã chép" : "Chép gửi team"}
                  </button>
                </div>
                <p className="text-xs text-[var(--text-faint)]">AI đọc nhận số của kênh (không có tên người), {matched ? "kèm kết quả file sản phẩm đã chọn." : "chưa kèm sản phẩm: chọn file ở “Ca sau đẩy gì” trước nếu muốn."}</p>
                {mine && !mine.busy && (
                  <div className="rounded-xl border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]">
                    <Answer text={mine.text} />
                    {mine.meta && <p className="mt-1 text-xs text-[var(--text-faint)]">{mine.meta}</p>}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
