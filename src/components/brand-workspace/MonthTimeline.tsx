import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChartNoAxesGantt } from "lucide-react";
import type { LiveSession } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { errorMessage } from "../../lib/errorMessage";
import { normalizeSkuName } from "../../lib/dataraw/monthlyProductSlice";
import { fetchTimelineNotes, saveTimelineNote } from "../../lib/db/timelineNotes";
import { profileOf } from "../../lib/platforms/profiles";
import { platformOf } from "../../lib/reportPlatform";
import { todayVn } from "../../lib/performance/brandCommitment";
import { shiftMonth } from "../../lib/performance/teamReview";
import { addDays } from "../../lib/dateUtils";
import { monthEndIso } from "../../lib/refundStatus";
import { asLiveBasis, between, buildFindings, buildStages, campBars, changePoints, compareAround, headline, isLiveOnly, mean, productTable, runsThrough } from "../../lib/timeline/build";
import { dm, mil, span, vn } from "../../lib/timeline/dates";
import { loadTimeline, type SourceInfo, type TimelineData } from "../../lib/timeline/load";
import type { NumLane, SourceSpec, TimelineSpec } from "../../lib/timeline/spec";
import { pickBars } from "../../lib/timeline/promos";
import { liveDays } from "../../lib/timeline/sessions";
import { productStocks, stockBars, stockCoverage } from "../../lib/timeline/stock";
import type { LaneKey, TimelineBar, TimelineDay } from "../../lib/timeline/types";
import { barColor, LANES, TimelineChart, type LaneNote, type Pick } from "./timeline/TimelineChart";
import "./timeline/timeline.css";

// Toàn Cảnh Tháng (26/12/2026): GMV và mọi thứ thay đổi trên cùng một trục ngày, để đọc "cái gì đổi thì GMV đổi ra sao".
// Chỉ ceo/admin/operations (có Ads, tồn kho, ghi chú nội bộ). Dữ liệu do skill cap-nhat-so-lieu-thang tải lên Dữ Liệu Gốc.

interface Props {
  brandId: string;
  brandName: string;
  platform: "TikTok" | "Shopee";
  sessions: LiveSession[];
  onOpenDataRaw: () => void;
}

const MAX_BARS: Partial<Record<LaneKey, number>> = { price: 5, voucher: 5, combo: 3, gift: 5, flash: 2 };
const WEEKDAY = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const TABLE_LANES = LANES.filter((l) => l.key === "price" || l.key === "voucher" || l.key === "combo" || l.key === "gift");
const numText = (l: NumLane, v: number): string => (l.unit === "pct" ? `${vn(v, v < 1 ? 2 : v < 10 ? 1 : 0)}%` : l.unit === "count" ? vn(v) : mil(v));

const gone = (s: SourceSpec, month: string, today: string): boolean => !!s.keepDays && monthEndIso(month) < addDays(today, -s.keepDays);
/** "Total GMV, khuyến mãi (tháng 12)": nguồn nào chưa có file ở tháng nào. */
function missingText(spec: TimelineSpec, data: TimelineData, today: string): string {
  const by = new Map<string, string[]>();
  for (const s of spec.sources) {
    const ms = (data.sources[s.key]?.months ?? []).filter((m) => !m.until && !gone(s, m.month, today)).map((m) => +m.month.slice(5));
    if (ms.length) by.set(ms.join(", "), [...(by.get(ms.join(", ")) ?? []), s.short]);
  }
  return [...by].map(([ms, names]) => `${names.join(", ")} (tháng ${ms})`).join("; ");
}

const Li: React.FC<{ color: string; children: string }> = ({ color, children }) => (
  <div className="tl-li"><i style={{ background: color }} /><span title={children}>{children}</span></div>
);
const Items: React.FC<{ items: { color: string; text: string }[]; empty: string; max?: number }> = ({ items, empty, max = 4 }) =>
  items.length === 0 ? <span className="text-xs text-[var(--text-muted)]">{empty}</span> : (
    <>
      {items.slice(0, max).map((x, i) => <Li key={i} color={x.color}>{x.text}</Li>)}
      {items.length > max && <div className="text-xs text-[var(--text-muted)]">và {items.length - max} mục khác</div>}
    </>
  );

type Sel = { title: string; sub: string; start: string; end: string; color: string; bar?: TimelineBar; point?: boolean };

export const MonthTimeline: React.FC<Props> = ({ brandId, brandName, platform, sessions, onOpenDataRaw }) => {
  const today = todayVn();
  const spec = profileOf(platform).monthTimeline;
  const thisMonth = today.slice(0, 7);
  // Đầu tháng thì tháng vừa xong mới là tháng cần đọc.
  const [month, setMonth] = useState(+today.slice(8) <= 10 ? shiftMonth(thisMonth, -1) : thisMonth);
  const [wide, setWide] = useState(false);
  const months = useMemo(() => (wide ? [shiftMonth(thisMonth, -2), shiftMonth(thisMonth, -1), thisMonth] : [month]), [wide, month, thisMonth]);
  const loadKey = `${brandId}|${platform}|${months.join(",")}`;
  const [loaded, setLoaded] = useState<{ key: string; data: TimelineData | null; notes: Record<string, string>; error: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([loadTimeline(spec.loader, brandId, months), fetchTimelineNotes(brandId, platform, months).catch(() => ({}))])
      .then(([data, notes]) => alive && setLoaded({ key: loadKey, data, notes, error: null }))
      .catch((e) => alive && setLoaded({ key: loadKey, data: null, notes: {}, error: errorMessage(e, "Không đọc được số liệu") }));
    return () => { alive = false; };
  }, [brandId, platform, spec, months, loadKey]);
  const ready = loaded?.key === loadKey ? loaded : null;
  const data = ready?.data ?? null;
  const notes = ready?.notes;

  const view = useMemo(() => {
    if (!data || !notes) return null;
    const start = data.days[0].date, monthLast = data.days[data.days.length - 1].date;
    // Tháng đang chạy: vẽ tới hôm qua, không để nửa biểu đồ trống như thể không bán được.
    const yesterday = addDays(today, -1);
    const end = monthLast > yesterday && yesterday > start ? yesterday : monthLast;
    const live = liveDays(sessions.filter((s) => s.brandId === brandId && platformOf(s) === platform), start, end);
    const days: TimelineDay[] = data.days.filter((d) => d.date <= end).map((d) => {
      const l = live.get(d.date);
      return { ...d, hours: l?.hours ?? 0, zeroHours: l?.zeroHours ?? 0, liveGmv: l ? l.liveGmv : null };
    });
    const camps = campBars(start, end, (d) => data.camps[d.slice(0, 7)]);
    const products = productStocks(data.stock, brandName);
    const stock = stockBars(products, data.sellers, wide ? 10 : 8, normalizeSkuName);
    const lanes: Partial<Record<LaneKey, LaneNote>> = { camp: { empty: "Không có đợt nào" } };
    const shown: TimelineBar[] = [...camps];
    const noFile = (k: LaneKey) => (data.sources[k === "voucher" && data.sources.voucher ? "voucher" : "promo"]?.months ?? []).every((m) => !m.until);
    for (const l of LANES) {
      const max = MAX_BARS[l.key];
      if (!max) continue;
      const all = data.promos.bars.filter((b) => b.lane === l.key && b.start <= end);
      if (l.key === "flash" && !all.some((b) => b.orders)) continue;
      const p = pickBars(all, max);
      shown.push(...p.shown);
      lanes[l.key] = { sub: p.hidden.length ? `+${p.hidden.length} loại khác` : undefined, empty: noFile(l.key) ? "Chưa có file" : "Không chương trình nào ra đơn" };
    }
    const cov = stockCoverage(data.stock);
    // Sàn không có lịch sử kho thì không vẽ làn Hàng.
    if (spec.sources.some((s) => s.key === "stock")) lanes.stock = { sub: cov ? `từ ${dm(cov.start)}` : undefined, empty: cov ? "Không có hàng nào hết" : "Chưa có file tồn kho" };
    shown.push(...stock);
    const noteBars = Object.entries(notes).filter(([d]) => d >= start && d <= end).sort().map(([d, text]): TimelineBar => ({ id: `n${d}`, lane: "note", name: text, start: d, end: d, orders: null, gmv: null }));
    if (noteBars.length) { lanes.note = { empty: "" }; shown.push(...noteBars); }
    const liveOnly = isLiveOnly(days), basis = liveOnly ? asLiveBasis(days) : days;
    const stages = buildStages(basis, camps);
    const nums = spec.numLanes;
    return { days, basis, liveOnly, nums, bars: shown, lanes, stages, points: changePoints(basis, shown), findings: buildFindings(basis, shown, stages, { liveOnly, nums, spec, noPromo: new Set((data.sources.promo?.months ?? []).filter((m) => !m.until).map((m) => m.month)) }), table: productTable(products, stages), title: headline(basis, stages, liveOnly, spec.words), missing: missingText(spec, data, today) };
  }, [data, notes, sessions, brandId, brandName, platform, spec, today, wide]);

  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const show = (m: string | null) => { setHover(null); setPinned(null); setSel(null); setWide(m === null); if (m) setMonth(m); };
  useEffect(() => {
    if (!sel) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setSel(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [sel]);
  const chartRef = useRef<HTMLDivElement>(null);
  const best = useMemo(() => view?.days.reduce<TimelineDay | null>((a, d) => ((d.gmv ?? d.liveGmv ?? 0) > (a?.gmv ?? a?.liveGmv ?? -1) ? d : a), null)?.date ?? null, [view]);

  const onDay = useCallback((d: string) => { setSel(null); setPinned(d); }, []);
  const onPick = useCallback((p: Pick) => {
    if ("bar" in p) setSel({ title: p.bar.name, sub: `${LANES.find((l) => l.key === p.bar.lane)!.label}, ${dm(p.bar.start)} đến ${p.bar.endEstimated ? "khoảng " : ""}${dm(p.bar.end)}`, start: p.bar.start, end: p.bar.end, color: barColor(p.bar), bar: p.bar });
    else if ("point" in p) setSel({ title: p.point.text, sub: `Mốc ${dm(p.point.date)}`, start: p.point.date, end: addDays(p.point.date, 6), color: "var(--accent)", point: true });
    else setSel({ title: p.stage.label, sub: `Giai đoạn ${dm(p.stage.start)} đến ${dm(p.stage.end)}`, start: p.stage.start, end: p.stage.end, color: "var(--accent)" });
  }, []);
  const focus = (title: string, start: string, end: string) => {
    setSel({ title, sub: `${dm(start)} đến ${dm(end)}`, start, end, color: "var(--accent)" });
    chartRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const onNote = async (date: string, text: string) => {
    await saveTimelineNote(brandId, platform, date, text);
    setLoaded((l) => {
      if (!l) return l;
      const next = { ...l.notes };
      if (text.trim()) next[date] = text.trim(); else delete next[date];
      return { ...l, notes: next };
    });
  };
  const range = useMemo(() => (sel ? { start: sel.start, end: sel.end, color: sel.color } : null), [sel]);

  const seg = (on: boolean) => `text-xs font-bold px-3 py-1.5 rounded-xl border whitespace-nowrap ${on ? "seg-on" : "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--surface-hover)]"}`;
  const header = (
    <PageHeader
      icon={ChartNoAxesGantt}
      title={`Toàn Cảnh Tháng — ${brandName}`}
      description={`${spec.words.gmv} mỗi ngày và mọi thứ thay đổi trong tháng trên cùng một trục. Rê chuột để xem từng ngày, bấm một thanh hoặc một mốc để so trước và sau.`}
      tabs={(
        <div className="flex gap-1.5 overflow-x-auto">
          {[-3, -2, -1, 0].map((k) => shiftMonth(thisMonth, k)).map((m) => (
            <button key={m} aria-pressed={!wide && m === month} onClick={() => show(m)} className={seg(!wide && m === month)}>Tháng {+m.slice(5)}</button>
          ))}
          <button aria-pressed={wide} onClick={() => show(null)} className={seg(wide)}>3 tháng</button>
        </div>
      )}
    />
  );
  const box = (children: React.ReactNode) => <div className="space-y-4">{header}<div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 text-sm text-[var(--text-muted)]">{children}</div></div>;
  if (!ready) return box("Đang tải số liệu…");
  if (ready.error || !view || !data) return box(ready.error ?? "Không có số liệu.");

  const shownDay = hover ?? pinned ?? best ?? view.days[view.days.length - 1].date;
  // Cột chưa có số ở giai đoạn nào thì không vẽ.
  const cols = {
    orders: view.stages.some((s) => s.ordersPerDay != null),
    nums: view.nums.filter((l) => !l.noTable && view.stages.some((s) => s.nums[l.key] != null)),
    lanes: TABLE_LANES.filter((l) => view.bars.some((b) => b.lane === l.key && view.stages.some((s) => runsThrough(b, s)))),
    short: view.bars.some((b) => b.lane === "stock" && b.tone === "bad")
  };
  const top = Math.max(...view.stages.map((s) => s.gmvPerDay ?? 0), 1);
  return (
    <div className="space-y-4 tl">
      {header}
      <div>
        <p className="tl-head">{view.title}</p>
        {view.missing && <p className="tl-miss"><span>Chưa có: {view.missing}. Nhắn “cập nhật số liệu {brandName} {platform}” để điền.</span><button className="tl-btn" onClick={onOpenDataRaw}>Mở Dữ Liệu Gốc</button></p>}
      </div>
      <div ref={chartRef}>
        <div className="tl-strip" aria-live="polite">
          {sel ? <SelStrip spec={spec} days={view.basis} liveOnly={view.liveOnly} bars={view.bars} sel={sel} onClose={() => setSel(null)} /> : <DayStrip key={shownDay === pinned ? `p${pinned}` : "h"} spec={spec} nums={view.nums} days={view.days} bars={view.bars} date={shownDay} note={notes?.[shownDay]} canNote={!hover || hover === pinned} onNote={onNote} />}
        </div>
        <TimelineChart spec={spec} days={view.days} stages={view.stages} bars={view.bars} points={view.points} lanes={view.lanes} nums={view.nums} range={range} onHover={setHover} onDay={onDay} onPick={onPick} />
      </div>
      <div className="tl-key">
        {view.days.some((d) => d.gmv == null && d.liveGmv != null) && <span>Cột nhạt: chỉ có số livestream</span>}
        {view.bars.some((b) => b.endEstimated) && <span>Thanh mờ dần: bị tắt sớm, không rõ ngày</span>}
      </div>

      {view.findings.length > 0 && (
        <section className="space-y-3 pt-5">
          <h2>Đọc được gì</h2>
          <div className="tl-rd">
            {view.findings.map((f) => <button key={f.title} onClick={() => focus(f.title, f.start, f.end)}><h3>{f.title}</h3><p>{f.body}</p></button>)}
          </div>
        </section>
      )}

      <section className="space-y-3 pt-5">
        <h2>Từng giai đoạn có gì, bán ra sao</h2>
        <div className="overflow-x-auto">
          <table className="tl-tb" style={{ minWidth: 760 }}>
            <thead><tr><th>Giai đoạn</th><th>{view.liveOnly ? spec.words.live : spec.words.gmv}<br />mỗi ngày</th>{cols.orders && <th>Đơn<br />mỗi ngày</th>}<th>Giờ live<br />mỗi ngày</th><th>{spec.words.live}<br />mỗi giờ</th>{cols.nums.map((l) => <th key={l.key}>{l.short}{l.unit !== "pct" && <><br />mỗi ngày</>}</th>)}{cols.lanes.map((l) => <th key={l.key}>{spec.laneLabels?.[l.key] ?? l.label}</th>)}{cols.short && <th>Hàng thiếu</th>}</tr></thead>
            <tbody>
              {view.stages.map((s) => {
                const out = view.bars.filter((b) => b.lane === "stock" && b.tone === "bad" && runsThrough(b, s));
                const dash = <span className="text-[var(--text-faint)]">–</span>;
                return (
                  <tr key={s.start} className={s.tone} role="button" tabIndex={0} onClick={() => focus(s.label, s.start, s.end)} onKeyDown={(e) => { if (e.key === "Enter") focus(s.label, s.start, s.end); }}>
                    <td><b>{span(s.start, s.end)}</b><div className="text-xs text-[var(--text-muted)]">{s.label}</div></td>
                    <td>{s.gmvPerDay == null ? dash : <div className="tl-bar"><u style={{ width: `${(s.gmvPerDay / top) * 100}%`, background: s.tone === "high" ? "var(--accent)" : s.tone === "low" ? "var(--danger)" : "var(--tl-rest)" }} /><b>{mil(s.gmvPerDay)}</b></div>}</td>
                    {cols.orders && <td>{s.ordersPerDay == null ? dash : vn(s.ordersPerDay, s.ordersPerDay < 100 ? 1 : 0)}</td>}
                    <td>{vn(s.hoursPerDay, 1)}</td>
                    <td>{s.liveGmvPerHour == null ? dash : mil(s.liveGmvPerHour)}</td>
                    {cols.nums.map((l) => { const v = s.nums[l.key]; return <td key={l.key}>{v == null ? dash : numText(l, v)}</td>; })}
                    {cols.lanes.map((l) => <td key={l.key}>{view.bars.some((b) => b.lane === l.key && runsThrough(b, s)) ? <i className="tl-dot" role="img" aria-label="Có" style={{ background: l.color }} /> : dash}</td>)}
                    {cols.short && <td>{out.length ? <span className="text-[var(--danger)]" title={out.map((b) => b.name).join("; ")}>{out[0].item}{out.length > 1 ? ` và ${out.length - 1} hàng khác` : ""}</span> : dash}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {view.table.length > 0 && (
        <section className="space-y-3 pt-5">
          <h2>Hàng bán được bao nhiêu cái mỗi giai đoạn</h2>
          <div className="tl-key"><span><i className="tl-out" />Hết hàng hơn nửa giai đoạn</span></div>
          <div className="overflow-x-auto">
            <table className="tl-tb">
              <thead><tr><th>Sản phẩm</th>{view.stages.map((s) => <th key={s.start}>{span(s.start, s.end)}</th>)}<th>Còn lại</th></tr></thead>
              <tbody>{view.table.map((r) => <tr key={r.product}><td>{r.product}</td>{r.stageSold.map((v, i) => <td key={i} className={r.stageOut[i] ? "tl-out" : ""}>{v == null ? "–" : vn(v)}</td>)}<td><b>{vn(r.stockEnd)}</b></td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-3 pt-5">
        <h2>Số lấy từ đâu</h2>
        <div className="overflow-x-auto">
          <table className="tl-tb">
            <thead><tr><th>Dòng trên biểu đồ</th><th>Nguồn trên Seller Center</th><th>Có số tới ngày</th></tr></thead>
            <tbody>
              {spec.sources.map((s) => { const info = data.sources[s.key]; return <tr key={s.key}><td><b>{s.label}</b></td><td>{s.from}</td><td>{info && <Coverage info={info} gone={(m) => gone(s, m, today)} />}</td></tr>; })}
              <tr><td><b>Giờ live, doanh số phiên</b></td><td>Sổ Ca trong app</td><td>Tự cập nhật</td></tr>
              <tr><td><b>Chiến dịch</b></td><td>Kế Hoạch Tháng trong app</td><td>Tự cập nhật</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const Coverage: React.FC<{ info: SourceInfo; gone: (month: string) => boolean }> = ({ info, gone: lost }) => {
  if (info.error) return <span className="text-[var(--danger)]">Không đọc được</span>;
  return <>{info.months.map((m) => <span key={m.month} className="inline-block mr-4">{m.until ? dm(m.until) : lost(m.month) ? `Tháng ${+m.month.slice(5)} sàn không còn giữ` : <span className="text-[var(--danger)]">Tháng {+m.month.slice(5)} chưa có</span>}</span>)}</>;
};

/** Dải trên biểu đồ khi rê / ghim một ngày. */
const DayStrip: React.FC<{ spec: TimelineSpec; nums: NumLane[]; days: TimelineDay[]; bars: TimelineBar[]; date: string; note?: string; canNote: boolean; onNote: (date: string, text: string) => Promise<void> }> = ({ spec, nums, days, bars, date, note, canNote, onNote }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const d = days.find((x) => x.date === date)!;
  const prev = mean(between(days, addDays(date, -7), addDays(date, -1)), "gmv");
  const first = days[0].date;
  const changes = [
    ...bars.filter((b) => b.start === date && b.start !== first && !b.undated).map((b) => ({ color: barColor(b), text: b.lane === "stock" || b.lane === "note" ? b.name : b.lane === "camp" ? `Mở ${b.name}` : `Bật ${b.name}` })),
    ...bars.filter((b) => addDays(b.end, 1) === date && b.lane !== "stock" && b.lane !== "note" && !b.undated).map((b) => ({ color: "var(--tl-rest)", text: `${b.endEstimated ? "Tắt khoảng ngày này: " : "Hết "}${b.name}` }))
  ];
  const run = bars.filter((b) => b.start <= date && b.end >= date && b.orders !== 0 && b.lane !== "note").map((b) => ({ color: barColor(b), text: b.name }));
  const ratio = d.gmv != null && prev ? d.gmv / prev : null;
  const save = async () => { try { await onNote(date, draft ?? ""); setDraft(null); } catch (e) { setErr(errorMessage(e, "Chưa lưu được")); } };
  const kv = spec.segments.length + nums.length;
  return (
    <div className={kv > 6 ? "wide" : undefined}>
      <div>
        <h3>{WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]}, {dm(date)}</h3>
        <div className="tl-big">{d.gmv != null ? mil(d.gmv) : d.liveGmv != null ? mil(d.liveGmv) : "–"}</div>
        <div className="text-xs">
          {d.gmv == null ? "Chỉ có số livestream" : ratio == null ? "" : ratio >= 1.15 ? <span className="text-[var(--success)]">Cao hơn 7 ngày trước {vn(ratio, 1)} lần</span> : ratio <= 0.85 ? <span className="text-[var(--danger)]">Thấp hơn 7 ngày trước {vn((1 - ratio) * 100)}%</span> : "Ngang 7 ngày trước"}
        </div>
        {d.orders != null && <div className="text-xs text-[var(--text-muted)]">{vn(d.orders)} đơn, {vn(d.visitors ?? 0)} {spec.words.visit}</div>}
        {draft != null ? (
          <div className="flex gap-1.5 mt-1.5">
            <input autoFocus aria-label={`Ghi chú ngày ${dm(date)}`} value={draft} maxLength={160} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") setDraft(null); }} className="min-w-0 flex-1 text-xs rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-1" />
            <button className="tl-btn" onClick={() => void save()}>Lưu</button>
          </div>
        ) : canNote && <button className="tl-btn mt-1.5" onClick={() => { setErr(null); setDraft(note ?? ""); }}>{note ? "Sửa ghi chú" : "Ghi chú ngày này"}</button>}
        {err && <div className="text-xs text-[var(--danger)]">{err}</div>}
      </div>
      <div><h3>Đổi trong ngày</h3><Items items={changes} empty="Không có gì mới" /></div>
      <div><h3>Đang chạy</h3><Items items={run} empty="Không có chương trình" /></div>
      <div>
        <h3>Số khác</h3>
        <div className={`tl-kvs${kv > 6 ? " two" : ""}`}>
        {spec.segments.map((g) => <div key={g.key} className="tl-kv"><span>{g.label}</span><b>{g.key === "live" ? (d.live == null && !d.hours ? "Không live" : `${mil(d.live ?? d.liveGmv ?? 0)}${d.hours ? `, ${vn(d.hours, 1)} giờ` : ""}`) : d[g.key] != null ? mil(d[g.key]!) : "–"}</b></div>)}
        {nums.map((l) => { const v = d[l.key]; return <div key={l.key} className="tl-kv"><span>{l.short}</span><b>{v != null ? numText(l, v) : "Chưa có số"}</b></div>; })}
        </div>
      </div>
    </div>
  );
};

/** Dải trên biểu đồ khi chọn một thanh / mốc / giai đoạn: so 7 ngày trước, trong lúc này, 7 ngày sau. */
const SelStrip: React.FC<{ spec: TimelineSpec; liveOnly: boolean; days: TimelineDay[]; bars: TimelineBar[]; sel: Sel; onClose: () => void }> = ({ spec, liveOnly, days, bars, sel, onClose }) => {
  const c = compareAround(days, bars, sel.start, sel.end, sel.bar);
  const rows = [{ t: "7 ngày trước", v: c.before }, { t: sel.point ? "7 ngày từ mốc" : "Trong lúc này", v: c.during }, ...(sel.point ? [] : [{ t: "7 ngày sau", v: c.after }])];
  const top = Math.max(...rows.map((r) => r.v.gmv ?? 0), 1);
  const near = c.near.map((x) => ({ color: x.kind === "off" ? "var(--tl-rest)" : barColor(x.bar), text: x.kind === "short" ? `Đang thiếu: ${x.bar.item}` : x.kind === "off" ? `Hết ${x.bar.name}` : x.bar.lane === "stock" ? x.bar.name : x.bar.lane === "camp" ? `Mở ${x.bar.name}` : `Bật ${x.bar.name}` }));
  const h = (v: number | null) => (v == null ? "–" : `${vn(v, 1)} giờ`);
  return (
    <div className="sel">
      <div><h3>{sel.sub}</h3><b className="block text-[15px] leading-tight line-clamp-4" title={sel.title}>{sel.title}</b><button className="tl-btn mt-1.5" onClick={onClose}>Bỏ chọn</button></div>
      <div><h3>{liveOnly ? spec.words.live : spec.words.gmv} mỗi ngày</h3><div className="tl-cmp">{rows.map((r, i) => <div key={r.t}><span>{r.t}</span><u style={{ width: `${((r.v.gmv ?? 0) / top) * 100}%`, background: i === 1 ? "var(--accent)" : "var(--tl-rest)" }} /><b>{r.v.gmv == null ? "–" : mil(r.v.gmv)}</b></div>)}</div></div>
      <div><h3>Cùng đổi trong 2 ngày quanh đó</h3><Items items={near} empty="Không có gì khác" /></div>
      <div>
        {sel.bar?.orders != null ? (
          <><h3>Theo file khuyến mãi</h3><div className="tl-kv"><span>{spec.words.gmv} có dùng</span><b>{mil(sel.bar.gmv ?? 0)}</b></div><div className="tl-kv"><span>Đơn có dùng</span><b>{vn(sel.bar.orders)}</b></div><div className="text-xs text-[var(--text-muted)]">{sel.bar.lifetime ? "Tính từ lúc bật" : "Trong kỳ đang xem"}, một đơn có thể dùng nhiều chương trình</div></>
        ) : (
          <><h3>Giờ live mỗi ngày</h3><div className="tl-kv"><span>7 ngày trước</span><b>{h(c.before.hours)}</b></div><div className="tl-kv"><span>{sel.point ? "7 ngày từ mốc" : "Trong lúc này"}</span><b>{h(c.during.hours)}</b></div>{sel.bar?.detail && <div className="text-xs text-[var(--text-muted)] mt-1">{sel.bar.detail}</div>}{!sel.bar && near.length > 1 && <div className="text-xs text-[var(--text-muted)] mt-1">Nhiều thứ đổi cùng lúc, chưa tách riêng được</div>}</>
        )}
      </div>
    </div>
  );
};
