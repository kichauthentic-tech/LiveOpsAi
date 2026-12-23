import React, { useMemo, useState } from "react";
import { Card, money } from "../dashboard/shared";
import {
  accountRows, cumulativeProfit, daysInMonth, filterRows, monthCumulativeSeries, prevMonthOf, profitBridge, weeklySeries,
  type LineMetric, type PnlData, type PnlFilter
} from "../../lib/pnlDashboard";
import { overheadOn } from "../../lib/pnlOverhead";
import { AccLabel, Delta, HATCH, Legend, Seg, Swatch, accColor, accFull, accShort, needOfRow, niceTicks, pctText, r1, signed, tone, useSize } from "./ui";
import { fmtNum } from "../../lib/format";

// Tab Tổng quan của P&L: so sánh account (line), lãi luỹ kế + dự báo ±12%, cầu lãi, bảng account.

/** Sai số dự báo cả tháng đo lại T10–T11 (cắt ngày 8/15/22): ~12%. Dải dự báo vẽ theo số này. */
export const FORECAST_ERR = 0.12;
const tLabel = (m: string) => `T${+m.slice(5)}`;

const fmtMetric = (v: number | null, m: LineMetric) => (v == null ? "—" : m === "margin" ? pctText(v, 1) : money(v));

const LineCompare: React.FC<{ data: PnlData; f: PnlFilter }> = ({ data, f }) => {
  const [metric, setMetric] = useState<LineMetric>("profit");
  const [range, setRange] = useState<"week" | "month">("week");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<number | null>(null);
  const [ref, { w: W, h: H }] = useSize<HTMLDivElement>();
  const months = useMemo(() => {
    const i = data.months.indexOf(f.month);
    return data.months.slice(Math.max(0, i - 2), i + 1);
  }, [data.months, f.month]);
  const line = useMemo(
    () => (range === "week" ? weeklySeries(data, months, f, metric) : monthCumulativeSeries(data, f, metric)),
    [data, months, f, metric, range]
  );
  const acc = (k: string) => data.accounts.get(k);
  const series = line.series.filter((s) => !hidden.has(s.key)).sort((a, b) => (acc(a.key)?.brandName ?? "").localeCompare(acc(b.key)?.brandName ?? ""));
  const n = line.labels.length;
  const narrow = W < 560;
  const L = narrow ? 40 : 56, R = narrow ? 10 : 118, T = 12, B = 26;
  const vals = series.flatMap((s) => s.values).filter((v): v is number => v != null);
  const t = niceTicks(Math.min(0, ...vals), Math.max(metric === "margin" ? 0.1 : 1, ...vals));
  const X = (k: number) => L + (n <= 1 ? 0 : k / (n - 1)) * (W - L - R);
  const Y = (v: number) => T + ((t.hi - v) / (t.hi - t.lo || 1)) * (H - T - B);
  const fc = line.forecastFrom;
  const every = Math.ceil(n / (narrow ? 5 : range === "week" ? 14 : 8));
  const path = (vals: (number | null)[], a: number, b: number) => {
    let d = "";
    let pen = false;
    for (let k = a; k <= b; k++) {
      const v = vals[k];
      if (v == null) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${r1(X(k))},${r1(Y(v))}`;
      pen = true;
    }
    return d;
  };
  const ends = series
    .map((s) => {
      let j = n - 1;
      while (j >= 0 && s.values[j] == null) j -= 1;
      return j >= 0 && (f.key == null || f.key === s.key) ? { key: s.key, y: Y(s.values[j]!), v: s.values[j]! } : null;
    })
    .filter((e): e is { key: string; y: number; v: number } => !!e)
    .sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 14) ends[k].y = ends[k - 1].y + 14;
  const ticks: number[] = [];
  for (let v = t.lo; v <= t.hi + t.step / 2; v += t.step) ticks.push(v);
  const onMove = (e: React.PointerEvent) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    if (x < L - 4 || x > W - R + 4) return setHover(null);
    setHover(Math.max(0, Math.min(n - 1, Math.round((x - L) / ((W - L - R) / (n - 1 || 1))))));
  };
  const tipRows = hover == null ? [] : series.filter((s) => s.values[hover] != null).sort((a, b) => b.values[hover]! - a.values[hover]!);
  const title = metric === "profit" ? (range === "week" ? "Lãi" : "Lãi luỹ kế") : metric === "perHour" ? "Lãi mỗi giờ" : "Biên lãi";

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="text-base font-black mr-auto">
          {title} từng account · {range === "week" ? `theo tuần ${tLabel(months[0])}→${tLabel(months[months.length - 1])}` : tLabel(f.month)}
        </h3>
        <Seg label="Chỉ số" value={metric} onChange={setMetric} options={[["profit", "Lãi"], ["perHour", "Lãi mỗi giờ"], ["margin", "Biên lãi"]] as const} />
        <Seg label="Phạm vi" value={range} onChange={setRange} options={[["week", "Theo tuần"], ["month", "Trong tháng"]] as const} />
      </div>
      <div ref={ref} className="relative h-[340px]" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label="Lãi từng account theo thời gian" className="absolute inset-0">
            {ticks.map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke={v === 0 && t.lo < 0 ? "var(--text-muted)" : "var(--border)"} />
                <text x={L - 6} y={Y(v) + 4} fontSize={11} textAnchor="end" fill="var(--text-faint)">{fmtMetric(v, metric)}</text>
              </g>
            ))}
            {line.labels.map((x, k) =>
              (k % every === 0 && n - 1 - k >= every * 0.6) || k === n - 1 ? (
                <text key={k} x={X(k)} y={H - 7} fontSize={11} textAnchor={k === 0 ? "start" : k === n - 1 ? "end" : "middle"} fill="var(--text-faint)">{x}</text>
              ) : null
            )}
            {fc != null && fc < n - 1 && (
              <g>
                <rect x={X(fc)} y={T} width={X(n - 1) - X(fc)} height={H - T - B} fill="var(--surface-base)" opacity={0.7} />
                <text x={X(fc) + 6} y={T + 14} fontSize={11} fill="var(--text-faint)">dự báo</text>
              </g>
            )}
            {line.marks.map((m) => (
              <g key={m.label}>
                <line x1={X(m.index)} x2={X(m.index)} y1={T} y2={H - B} stroke="var(--border)" strokeDasharray="2 3" />
                <text x={X(m.index) + 4} y={H - B - 6} fontSize={11} fill="var(--text-faint)">{m.label}</text>
              </g>
            ))}
            {series.map((s) => {
              const dim = f.key != null && f.key !== s.key;
              const c = accColor(acc(s.key));
              const end = fc ?? n - 1;
              const common = { fill: "none", stroke: c, strokeWidth: f.key === s.key ? 3.5 : 2.2, strokeOpacity: dim ? 0.18 : 1, strokeLinejoin: "round" as const };
              return (
                <g key={s.key}>
                  <path d={path(s.values, 0, end)} {...common} />
                  {fc != null && <path d={path(s.values, end, n - 1)} {...common} strokeDasharray="5 4" />}
                  {s.values.map((v, k) => (v != null && k <= end ? <circle key={k} cx={X(k)} cy={Y(v)} r={range === "week" ? 2.6 : 1.6} fill={c} fillOpacity={dim ? 0.18 : 1} /> : null))}
                </g>
              );
            })}
            {!narrow &&
              ends.map((e) => (
                <text key={e.key} x={W - R + 6} y={e.y + 4} fontSize={12} fontWeight={700} fill={accColor(acc(e.key))}>
                  {accShort(acc(e.key))} <tspan fill="var(--text)">{fmtMetric(e.v, metric)}</tspan>
                </text>
              ))}
            {hover != null && <line x1={X(hover)} x2={X(hover)} y1={T} y2={H - B} stroke="var(--text-muted)" strokeDasharray="3 3" />}
          </svg>
        )}
        {hover != null && tipRows.length > 0 && (
          <div
            className="absolute z-10 pointer-events-none min-w-[170px] rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs shadow-2xl"
            style={{ top: 12, left: X(hover) + 190 > W ? X(hover) - 184 : X(hover) + 14 }}
          >
            <b>{range === "week" ? `Tuần từ ${line.labels[hover]}` : line.labels[hover]}{fc != null && hover > fc ? " · dự báo" : ""}</b>
            {tipRows.map((s) => (
              <div key={s.key} className="flex justify-between gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: accColor(acc(s.key)) }} />{accShort(acc(s.key))}</span>
                <b>{fmtMetric(s.values[hover]!, metric)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        {line.series.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={!hidden.has(s.key)}
            onClick={() => setHidden((h) => { const x = new Set(h); if (x.has(s.key)) x.delete(s.key); else x.add(s.key); return x; })}
            className={`inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 min-h-[28px] text-xs ${hidden.has(s.key) ? "opacity-40 line-through" : ""}`}
          >
            <span className="w-2 h-2 rounded-full" style={{ background: accColor(acc(s.key)) }} />
            {accFull(acc(s.key))}
          </button>
        ))}
        <span className="text-2xs text-[var(--text-faint)]">nét đứt = dự báo theo lịch ca · bấm tên để ẩn/hiện</span>
      </div>
    </Card>
  );
};

const CumChart: React.FC<{ data: PnlData; f: PnlFilter }> = ({ data, f }) => {
  const [ref, { w: W, h: H }] = useSize<HTMLDivElement>();
  const c = useMemo(() => cumulativeProfit(data, f), [data, f]);
  const live = f.month === data.liveMonth;
  const nd = daysInMonth(f.month);
  const fEnd = c.forecast.length ? c.forecast[c.forecast.length - 1][1] : 0;
  const f0 = c.forecast[0]?.[1] ?? 0;
  const span = fEnd - f0;
  const top = Math.max(...c.actual, ...c.prev, fEnd * (1 + FORECAST_ERR), 1);
  const bot = Math.min(0, ...c.actual, ...c.prev);
  const t = niceTicks(bot, top, 4);
  const nr = W < 520;
  const L = nr ? 36 : 48, R = nr ? 8 : 70, T = 10, B = 24;
  const X = (d: number) => L + ((d - 1) / (nd - 1)) * (W - L - R);
  const Y = (v: number) => T + ((t.hi - v) / (t.hi - t.lo || 1)) * (H - T - B);
  const path = (a: number[]) => a.map((v, i) => `${i ? "L" : "M"}${r1(X(i + 1))},${r1(Y(v))}`).join("");
  const band = (sg: number) => c.forecast.map(([d, v]) => `${r1(X(d))},${r1(Y(v + sg * fEnd * FORECAST_ERR * (span ? (v - f0) / span : 0)))}`);
  const pm = prevMonthOf(f.month);
  const ticks: number[] = [];
  for (let v = t.lo; v <= t.hi + t.step / 2; v += t.step) ticks.push(v);
  const last = c.actual[c.actual.length - 1] ?? 0;
  return (
    <Card>
      <h3 className="text-base font-black mb-2">Lãi luỹ kế{f.key ? "" : " cả agency"}{live ? " · thực tế + dự báo" : ""}</h3>
      <div ref={ref} className="relative h-[280px]">
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label="Lãi luỹ kế theo ngày" className="absolute inset-0">
            <defs>
              <pattern id="pnl-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="6" stroke="var(--success)" strokeWidth="2" opacity=".45" />
              </pattern>
            </defs>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="var(--border)" />
                <text x={L - 6} y={Y(v) + 4} fontSize={11} textAnchor="end" fill="var(--text-faint)">{money(v)}</text>
              </g>
            ))}
            {[1, 8, 15, 22, nd].map((d) => (
              <text key={d} x={X(d)} y={H - 6} fontSize={11} textAnchor={d === 1 ? "start" : d === nd ? "end" : "middle"} fill="var(--text-faint)">{d}/{+f.month.slice(5)}</text>
            ))}
            {c.prev.length > 0 && (
              <g>
                <path d={path(c.prev.slice(0, nd))} fill="none" stroke="var(--text-faint)" strokeWidth={2} />
                {!nr && <text x={X(nd) + 6} y={Y(c.prev[Math.min(c.prev.length, nd) - 1]) + 4} fontSize={12} fill="var(--text-muted)">{tLabel(pm)} {money(c.prev[c.prev.length - 1])}</text>}
              </g>
            )}
            {live && c.forecast.length > 1 && (
              <g>
                <polygon points={`${band(1).join(" ")} ${band(-1).reverse().join(" ")}`} fill="url(#pnl-hatch)" stroke="var(--success)" strokeOpacity={0.4} />
                <path d={c.forecast.map(([d, v], k) => `${k ? "L" : "M"}${r1(X(d))},${r1(Y(v))}`).join("")} fill="none" stroke="var(--success)" strokeWidth={2} strokeDasharray="5 4" />
                {!nr && <text x={X(nd) + 6} y={Y(fEnd) - 6} fontSize={12} fontWeight={800} fill="var(--success)">{money(fEnd)}</text>}
              </g>
            )}
            {c.actual.length > 0 && (
              <g>
                <path d={path(c.actual)} fill="none" stroke="var(--success)" strokeWidth={3} />
                <circle cx={X(c.actual.length)} cy={Y(last)} r={4} fill="var(--success)" />
                {!live && !nr && <text x={X(nd) + 6} y={Y(last) - 6} fontSize={12} fontWeight={800} fill="var(--success)">{tLabel(f.month)} {money(last)}</text>}
              </g>
            )}
          </svg>
        )}
      </div>
      <Legend>
        <Swatch style={{ background: "var(--success)" }} label="Thực tế" />
        <Swatch style={{ background: "var(--text-faint)" }} label="Tháng trước" />
        {live && <Swatch style={HATCH} label={`Dự báo ± ${FORECAST_ERR * 100}%`} />}
      </Legend>
    </Card>
  );
};

const Bridge: React.FC<{ data: PnlData; f: PnlFilter }> = ({ data, f }) => {
  const steps = useMemo(() => profitBridge(data, f), [data, f]);
  const live = f.month === data.liveMonth;
  const lo = Math.min(0, ...steps.flatMap((s) => [s.from, s.to]));
  const hi = Math.max(1, ...steps.flatMap((s) => [s.from, s.to]));
  const P = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const pm = prevMonthOf(f.month);
  return (
    <Card>
      <h3 className="text-base font-black mb-3">{data.byMonth.has(pm) ? `Cầu lãi ${tLabel(pm)} → ${tLabel(f.month)}${live ? " dự báo" : ""}` : `Từ doanh thu tới lãi · ${tLabel(f.month)}`}</h3>
      <div className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_4.8rem] gap-x-2 gap-y-1.5 items-center text-sm">
        {steps.map((s, i) => {
          const total = s.kind === "total" || s.kind === "forecast";
          return (
            <React.Fragment key={i}>
              <span className={`min-w-0 truncate ${total ? "font-bold" : ""}`}>{s.key ? accShort(data.accounts.get(s.key)) : s.label}</span>
              <div className="relative h-[18px]">
                <div
                  className="absolute top-0.5 bottom-0.5 rounded-sm"
                  style={{
                    left: `${P(Math.min(s.from, s.to))}%`,
                    width: `${Math.max(0.6, Math.abs(P(s.to) - P(s.from)))}%`,
                    ...(s.kind === "forecast" ? HATCH : { background: s.kind === "total" ? "var(--text)" : s.kind === "up" ? "var(--success)" : "var(--danger)", opacity: s.kind === "total" ? 0.75 : 1 })
                  }}
                />
              </div>
              <span className={`text-right font-bold tabular-nums whitespace-nowrap ${s.kind === "up" ? "text-[var(--success)]" : s.kind === "down" && !total ? "text-[var(--danger)]" : ""}`}>
                {total ? money(s.to) : signed(s.to - s.from)}
              </span>
            </React.Fragment>
          );
        })}
      </div>
    </Card>
  );
};

const AccountTable: React.FC<{ data: PnlData; f: PnlFilter; onPick: (key: string) => void }> = ({ data, f, onPick }) => {
  const live = f.month === data.liveMonth;
  const pm = prevMonthOf(f.month);
  const hasPrev = data.byMonth.has(pm);
  const cur = useMemo(() => accountRows(data, { ...f, key: null }).sort((a, b) => (live ? b.forecast - a.forecast : b.profit - a.profit)), [data, f, live]);
  const prev = useMemo(() => (hasPrev ? accountRows(data, { ...f, key: null }, pm) : []), [data, f, pm, hasPrev]);
  const stats = data.byMonth.get(f.month)?.stats ?? [];
  const ov = data.overheads?.get(f.month);
  const done = filterRows(data.rows, { ...f, key: null }).filter((r) => r.state === "done");
  // Phần phí quản lý account mà các ca đã live của dòng này gánh (giờ lịch × phí/giờ của account).
  const netOf = (a: { key: string; profit: number }) => a.profit - overheadOn(done.filter((r) => r.key === a.key), data.overheads);
  // Mỗi cặp host + trợ cần một mức khác nhau ⇒ hiện KHOẢNG thấp nhất–cao nhất của các ca đã live, không lấy trung bình.
  const gate = (a: { key: string; gmv: number; hours: number; profit: number }) => {
    const needs = done.filter((r) => r.key === a.key).map((r) => needOfRow(data, r)).filter((x): x is number => x != null);
    if (!needs.length) return <span className="text-[var(--text-faint)]">{data.accounts.get(a.key)?.model === "hourly" ? "thu theo giờ" : "—"}</span>;
    const lo = money(Math.min(...needs)), hi = money(Math.max(...needs));
    return <><b className={netOf(a) >= 0 ? "text-[var(--success)]" : "text-[var(--danger)]"}>{money(a.gmv / a.hours)}</b> / {lo === hi ? lo : `${lo}–${hi}`}</>;
  };
  const sum = (k: "sessions" | "revenue" | "cost" | "profit" | "hours" | "loss" | "forecast") => cur.reduce((t, a) => t + a[k], 0);
  const th = "px-2 py-2 text-right text-xs font-semibold text-[var(--text-muted)] whitespace-nowrap";
  const td = "px-2 py-2 text-right tabular-nums whitespace-nowrap";
  const fee = (key: string) => {
    const a = data.accounts.get(key);
    if (!a) return "—";
    return a.model === "hourly" ? `${money(a.ratePerHour)}/giờ` : a.pct ? `${fmtNum(a.pct, 1)}% NMV` : "chưa có giá";
  };
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h3 className="text-base font-black">Theo account</h3>
        <span className="text-2xs text-[var(--text-faint)]">bấm một dòng để lọc account đó</span>
      </div>
      <div className="overflow-x-auto -mx-1">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th className={`${th} text-left`}>Account</th>
              <th className={`${th} text-left`}>Thu phí</th>
              <th className={th}>Ca</th>
              <th className={th}>Doanh thu</th>
              <th className={th}>Công</th>
              <th className={th}>Lãi</th>
              {ov && <th className={th}>Sau phí quản lý</th>}
              {ov && <th className={th}>GMV/giờ · hoà vốn (tuỳ cặp)</th>}
              <th className={th}>Biên</th>
              <th className={th}>Lãi/giờ</th>
              <th className={th}>Ca lỗ</th>
              <th className={th}>{hasPrev ? `${live ? "Dự báo" : "Lãi"} so ${tLabel(pm)}` : "Δ lãi"}</th>
              {live && <th className={th}>Dự báo cả tháng</th>}
            </tr>
          </thead>
          <tbody>
            {cur.map((a) => {
              const b = prev.find((x) => x.key === a.key);
              const mg = a.revenue ? a.profit / a.revenue : null;
              const miss = stats.find((s) => s.account.key === a.key)?.account.missing ?? 0;
              return (
                <tr
                  key={a.key}
                  onClick={() => onPick(a.key)}
                  className={`border-b border-[var(--border)] cursor-pointer hover:bg-[var(--surface-hover)] ${f.key === a.key ? "bg-[var(--surface-base)]" : ""}`}
                >
                  <td className="px-2 py-2"><AccLabel a={data.accounts.get(a.key)} /></td>
                  <td className="px-2 py-2 text-[var(--text-muted)] whitespace-nowrap">{fee(a.key)}</td>
                  <td className={td}>{a.sessions}{miss > 0 && <span className="text-[var(--danger)]"> +{miss}</span>}</td>
                  <td className={td}>{money(a.revenue)}</td>
                  <td className={td}>{money(a.cost)}</td>
                  <td className={`${td} font-black ${tone(a.profit)}`}>{money(a.profit)}</td>
                  {ov && <td className={`${td} font-black ${tone(netOf(a))}`}>{money(netOf(a))}</td>}
                  {ov && <td className={td}>{gate(a)}</td>}
                  <td className={`${td} ${mg != null && mg < 0.5 ? "text-[var(--danger)]" : ""}`}>{pctText(mg)}</td>
                  <td className={td}>{a.hours ? money(a.profit / a.hours) : "—"}</td>
                  <td className={`${td} ${a.loss ? "text-[var(--danger)]" : "text-[var(--text-faint)]"}`}>{a.loss ? `${a.loss}/${a.sessions}` : "0"}</td>
                  <td className={td}>{b ? <Delta cur={live ? a.forecast : a.profit} prev={b.profit} /> : <span className="text-[var(--text-faint)]">—</span>}</td>
                  {live && <td className={`${td} font-black text-[var(--success)]`}>{money(a.forecast)} <span className="text-2xs font-medium text-[var(--text-faint)]">+{a.upcoming} ca</span></td>}
                </tr>
              );
            })}
            <tr className="font-black">
              <td className="px-2 py-2">Cả agency</td>
              <td />
              <td className={td}>{sum("sessions")}</td>
              <td className={td}>{money(sum("revenue"))}</td>
              <td className={td}>{money(sum("cost"))}</td>
              <td className={`${td} ${tone(sum("profit"))}`}>{money(sum("profit"))}</td>
              {ov && <td className={`${td} ${tone(sum("profit") - overheadOn(done, data.overheads))}`}>{money(sum("profit") - overheadOn(done, data.overheads))}</td>}
              {ov && <td />}
              <td className={td}>{pctText(sum("revenue") ? sum("profit") / sum("revenue") : null)}</td>
              <td className={td}>{sum("hours") ? money(sum("profit") / sum("hours")) : "—"}</td>
              <td className={td}>{sum("loss")}/{sum("sessions")}</td>
              <td className={td}>{hasPrev ? <Delta cur={live ? sum("forecast") : sum("profit")} prev={prev.reduce((t, a) => t + a.profit, 0)} /> : null}</td>
              {live && <td className={`${td} text-[var(--success)]`}>{money(sum("forecast"))}</td>}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
};

export const PnlOverview: React.FC<{ data: PnlData; f: PnlFilter; onPick: (key: string) => void }> = ({ data, f, onPick }) => (
  <div className="space-y-3">
    <LineCompare data={data} f={f} />
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] [&>*]:min-w-0">
      <CumChart data={data} f={f} />
      <Bridge data={data} f={f} />
    </div>
    <AccountTable data={data} f={f} onPick={onPick} />
  </div>
);
