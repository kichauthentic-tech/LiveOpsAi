import React, { useMemo } from "react";
import { Card, WEEKDAY, money } from "../dashboard/shared";
import { CAMP_DAY_BUCKET_LABEL } from "../../lib/campaignDays";
import { daysInMonth, filterRows, rowSpan, type PnlData, type PnlFilter, type PnlRow } from "../../lib/pnlDashboard";
import { netProfit } from "../../lib/pnlOverhead";
import { CANCEL, Dot, HATCH, Legend, Slip, Swatch, accColor, accShort, tone } from "./ui";

// Tab Lịch: lịch tháng tô theo lãi ngày → bấm ngày ra timeline các ca theo account → bấm ca ra phiếu P&L.

const CAMP_SHORT: Record<string, string> = { dday: "D-Day", midmonth: "Mid", payday: "Pay" };

export const PnlCalendar: React.FC<{
  data: PnlData;
  f: PnlFilter;
  day: number;
  onDay: (d: number) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
}> = ({ data, f, day, onDay, selected, onSelect }) => {
  const nd = daysInMonth(f.month);
  const rows = useMemo(() => filterRows(data.rows, f), [data.rows, f]);
  const byDay = useMemo(() => {
    const by: PnlRow[][] = Array.from({ length: nd + 1 }, () => []);
    for (const r of rows) by[+r.date.slice(8)].push(r);
    return by;
  }, [rows, nd]);
  const dayProfit = (a: PnlRow[]) => a.filter((r) => r.state !== "cancelled").reduce((t, r) => t + r.profit, 0);
  const mx = Math.max(1, ...byDay.map((a) => Math.abs(dayProfit(a))));
  const first = (new Date(`${f.month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const ds = `${f.month}-${String(day).padStart(2, "0")}`;
  const today = byDay[day] ?? [];
  const sel = rows.find((r) => r.id === selected && r.date === ds) ?? null;
  // Mỗi ngày đúng một nhãn camp (theo ca đầu tiên; ca khác account có thể theo khung camp riêng của Kế Hoạch Tháng).
  const campOfDay = (a: PnlRow[]) => a.find((r) => r.camp !== "daily")?.camp;

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] [&>*]:min-w-0">
      <Card>
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAY.map((w) => (
            <div key={w} className="text-center text-2xs text-[var(--text-faint)]">{w}</div>
          ))}
          {Array.from({ length: first }, (_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: nd }, (_, i) => {
            const d = i + 1;
            const a = [...byDay[d]].sort((x, y) => x.start.localeCompare(y.start));
            const v = dayProfit(a);
            const done = a.some((r) => r.state === "done");
            const isUp = !done && a.some((r) => r.state === "upcoming");
            const camp = campOfDay(a);
            const tint = a.length && !isUp ? { background: `color-mix(in srgb, ${v < 0 ? "var(--danger)" : "var(--success)"} ${Math.round(6 + (Math.abs(v) / mx) * 34)}%, var(--surface))` } : undefined;
            return (
              <button
                key={d}
                type="button"
                onClick={() => { onDay(d); onSelect(null); }}
                aria-pressed={d === day}
                className={`flex flex-col gap-0.5 min-h-[58px] sm:min-h-[78px] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 sm:p-1.5 text-left min-w-0 ${d === day ? "outline-2 outline-[var(--accent)] outline-offset-1" : ""} ${camp ? "border-t-[3px] border-t-[var(--accent)] sm:border-t" : ""}`}
                style={tint}
              >
                <span className="flex justify-between gap-0.5 text-2xs text-[var(--text-muted)]">
                  {d}
                  {camp && <em className="hidden sm:inline not-italic font-black text-[var(--accent-text)] truncate">{CAMP_SHORT[camp]}</em>}
                </span>
                <span className={`text-2xs sm:text-xs font-black tabular-nums truncate ${v < 0 ? "text-[var(--danger)]" : ""}`}>{a.length ? `${isUp ? "~" : ""}${money(v)}` : ""}</span>
                <span className="mt-auto flex flex-wrap gap-0.5">
                  {a.map((r) => (
                    <i
                      key={r.id}
                      className="block w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-[2px]"
                      style={r.state === "upcoming" ? HATCH : r.state === "cancelled" ? CANCEL : { background: netProfit(r, data.overheads) < 0 ? "var(--danger)" : "var(--success)" }}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <Legend>
          <Swatch style={{ background: "var(--success)" }} label="ca lãi" />
          <Swatch style={{ background: "var(--danger)" }} label={data.overheads?.has(f.month) ? "ca lỗ · số trên ca đã trừ phí quản lý account" : "ca lỗ"} />
          <Swatch style={HATCH} label="ca chưa live (dự báo)" />
          <Swatch style={CANCEL} label="ca huỷ" />
        </Legend>
      </Card>
      <Card>
        <h3 className="text-base font-black mb-2 flex flex-wrap items-center gap-2">
          Ngày {day}/{+f.month.slice(5)}
          {campOfDay(today) && <span className="text-2xs font-bold px-2 py-0.5 rounded-full seg-on">{CAMP_DAY_BUCKET_LABEL[campOfDay(today)!]}</span>}
          <span className={tone(dayProfit(today))}>{money(dayProfit(today))}</span>
          <span className="text-xs font-medium text-[var(--text-faint)]">{today.length} ca</span>
        </h3>
        {today.length ? <DayGantt data={data} rows={today} selected={selected} onSelect={onSelect} /> : <p className="text-sm text-[var(--text-faint)]">Không có ca.</p>}
        {sel ? <Slip row={sel} data={data} /> : today.length > 0 && <p className="text-xs text-[var(--text-faint)] mt-3">Bấm một ca để mở phiếu P&amp;L.</p>}
      </Card>
    </div>
  );
};

/** Timeline một ngày: mỗi account một (hoặc vài) làn, ca không chồng nhau thì nằm cùng làn. */
const DayGantt: React.FC<{ data: PnlData; rows: PnlRow[]; selected: string | null; onSelect: (id: string) => void }> = ({ data, rows, selected, onSelect }) => {
  const sorted = [...rows].sort((x, y) => x.key.localeCompare(y.key) || x.start.localeCompare(y.start));
  const spans = sorted.map((r) => [r, ...rowSpan(r)] as const);
  const t0 = Math.min(8, ...spans.map(([, s]) => Math.floor(s)));
  const t1 = Math.max(24, ...spans.map(([, , e]) => Math.ceil(e)));
  const X = (v: number) => ((v - t0) / (t1 - t0)) * 100;
  const lanes: { key: string; end: number; items: (typeof spans)[number][] }[] = [];
  for (const it of spans) {
    const [r, s, e] = it;
    let ln = lanes.find((l) => l.key === r.key && l.end <= s + 0.01);
    if (!ln) lanes.push((ln = { key: r.key, end: 0, items: [] }));
    ln.items.push(it);
    ln.end = e;
  }
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / 2) * 2; t <= t1; t += t1 - t0 > 14 ? 4 : 2) ticks.push(t);
  return (
    <div>
      {lanes.map((ln, i) => {
        const a = data.accounts.get(ln.key);
        return (
          <div key={i} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-1.5 items-center text-xs my-1">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate"><Dot color={accColor(a)} />{accShort(a)}</span>
            <div className="relative h-7 rounded-md bg-[var(--surface-base)]">
              {ln.items.map(([r, s, e]) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelect(r.id)}
                  aria-label={`${r.start}–${r.end}`}
                  className={`absolute top-0.5 bottom-0.5 rounded-[5px] text-2xs font-black overflow-hidden whitespace-nowrap px-0.5 ${selected === r.id ? "outline-2 outline-[var(--text)]" : ""}`}
                  style={{
                    left: `${X(s)}%`,
                    width: `${X(e) - X(s)}%`,
                    color: r.state === "done" ? "#0b0b0d" : "var(--text)",
                    ...(r.state === "upcoming" ? HATCH : r.state === "cancelled" ? CANCEL : { background: netProfit(r, data.overheads) < 0 ? "var(--danger)" : "var(--success)" })
                  }}
                >
                  {r.state === "cancelled" ? "huỷ" : money(netProfit(r, data.overheads))}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <div className="relative h-4 ml-[7rem] text-2xs text-[var(--text-faint)]">
        {ticks.map((t) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: `${X(t)}%` }}>{t % 24}h</span>
        ))}
      </div>
    </div>
  );
};
