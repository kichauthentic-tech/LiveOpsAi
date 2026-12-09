import React, { useContext, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowRight, CalendarRange, CheckCircle2, Download, Loader2, MinusCircle, Sparkles, TrendingDown, TrendingUp, Wrench, XCircle } from "lucide-react";
import type { Brand, BrandChannel, LiveSession, ShiftSlot, UserRole } from "../types";
import type { EngineParams } from "../lib/scheduling/engineParams";
import { fmtFixed, fmtVndFull, fmtVndShort } from "../lib/format";
import { CAMP_DAY_BUCKET_LABEL, type CampDayBucket } from "../lib/campaignDays";
import { addDays, isoWeekStart } from "../lib/dateUtils";
import { platformOf, type ReportPlatform } from "../lib/reportPlatform";
import { profileOf } from "../lib/platforms/profiles";
import { downloadSheetsAsXlsx, xlsxFailText } from "../lib/exportXlsx";
import { buildWeeklyChannel, weeklyBounds, WEEKLY_THRESHOLDS, type PaceLevel, type WeeklyChannel } from "../lib/performance/weeklyReport";
import {
  analyzeWeek, baseLabelOf, bucketShort, dayPartOf, WA, WEEK_SPEC, weekMetricDefs,
  type CampaignLine, type Finding, type GapBar, type MetricKind, type WeeklyAnalysis, type WeekSession
} from "../lib/performance/weeklyAnalysis";
import { channelRefs, useChannelCards } from "./dashboard/useChannelCards";
import { useToast } from "../hooks/useToast";
import { periodOf, WeeklyPeriodBar } from "./WeeklyPeriodBar";
import { useWeeklyPeriod } from "../lib/weeklyPeriodStore";
import { PlatformBlockContext } from "./common/PageHeader";
import { PageHeader } from "./common/PageHeader";
import { StatTile } from "./common/StatTile";
import { PlatformChip } from "./common/PlatformChip";
import { SectionNav } from "./common/SectionNav";
import { BrandLogo } from "./ui/BrandLogo";

// Báo Cáo Tuần (agency, viết lại 07/12/2026): đi từ TỔNG QUAN target/KPI các account → từng account (kỳ này đạt gì, run-rate
// tháng, run-rate campaign, key metrics, highlight / cần cải thiện + lý do, dự báo tuần sau) → chi tiết từng ca từng chỉ số.
// Logic đọc số là của Report Tháng (docs/performance-mastery/SO_TAY_CHI_SO.md): so CÙNG LOẠI NGÀY, cây GMV/giờ quy ra tiền,
// ngưỡng 10%. Số do lib/performance/weeklyReport.ts (target / thực đạt — cùng run-rate Dashboard) + weeklyAnalysis.ts dựng; trang chỉ vẽ.

// ---------- màu & nhãn ----------

const C = {
  actual: "var(--accent)",
  target: "var(--text-muted)",
  good: "var(--success)",
  warn: "var(--warning)",
  bad: "var(--danger)",
  grid: "var(--border)",
  faint: "var(--text-faint)"
} as const;

const CAMP_COLOR: Record<Exclude<CampDayBucket, "daily">, string> = { dday: "#e11d48", midmonth: "#f59e0b", payday: "#8b5cf6" };
const bucketColor = (b: CampDayBucket) => (b === "daily" ? C.faint : CAMP_COLOR[b]);

const LEVEL: Record<PaceLevel, { label: string; tone: string; bg: string; Icon: React.ComponentType<{ className?: string }> }> = {
  on: { label: "Đạt", tone: "text-[var(--success)]", bg: "bg-[var(--success)]/10 border-[var(--success)]/40", Icon: CheckCircle2 },
  near: { label: "Sát target", tone: "text-[var(--warning)]", bg: "bg-[var(--warning)]/10 border-[var(--warning)]/40", Icon: AlertTriangle },
  behind: { label: "Hụt", tone: "text-[var(--danger)]", bg: "bg-[var(--danger)]/10 border-[var(--danger)]/40", Icon: XCircle },
  none: { label: "Chưa có target", tone: "text-[var(--text-muted)]", bg: "bg-[var(--surface-elevated)] border-[var(--border)]", Icon: MinusCircle }
};
const levelOf = (pct: number | null): PaceLevel => (pct == null ? "none" : pct >= 1 ? "on" : pct >= WEEKLY_THRESHOLDS.near ? "near" : "behind");
const levelColor = (pct: number | null): string => (pct == null ? C.faint : pct >= 1 ? C.good : pct >= WEEKLY_THRESHOLDS.near ? C.warn : C.bad);
const toneClass = (pct: number | null) => (pct == null ? "text-[var(--text-muted)]" : pct >= 1 ? "text-[var(--success)]" : pct >= WEEKLY_THRESHOLDS.near ? "text-[var(--warning)]" : "text-[var(--danger)]");
const pctStr = (x: number | null | undefined) => (x == null ? "—" : `${fmtFixed(x * 100, 0)}%`);
const signed = (x: number | null | undefined) => (x == null ? "—" : `${x >= 0 ? "+" : "−"}${fmtFixed(Math.abs(x) * 100, 0)}%`);
const money = (x: number) => `${x >= 0 ? "+" : "−"}${fmtVndShort(Math.abs(x))}`;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const DOW = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const dowOf = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
const tooltipBox: React.CSSProperties = { background: "var(--surface-elevated)", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 10px", color: "var(--text)", fontSize: 12 };

function fmtMetric(kind: MetricKind, v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  switch (kind) {
    case "money": return fmtVndShort(v);
    case "int": return Math.round(v).toLocaleString("vi-VN");
    case "pct1": return `${fmtFixed(v, 1)}%`;
    case "pct2": return `${fmtFixed(v, 2)}%`;
    case "sec": return `${Math.round(v)}s`;
    case "hours": return `${fmtFixed(v, 1)}h`;
  }
}
/** Màu ô đổi % theo luật 10% của Report Tháng: tô khi |đổi| ≥ 10%, chiều tốt/xấu theo chỉ số. */
const changeColor = (change: number | null, goodWhenUp: boolean | null, big: boolean) =>
  change == null || goodWhenUp == null || !big ? "var(--text-muted)" : (change > 0) === goodWhenUp ? C.good : C.bad;

const LevelBadge: React.FC<{ pct: number | null; label?: string }> = ({ pct, label }) => {
  const L = LEVEL[levelOf(pct)];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-black ${L.bg} ${L.tone}`}>
      <L.Icon className="w-3.5 h-3.5" /> {label ?? L.label}{pct != null && ` · ${pctStr(pct)}`}
    </span>
  );
};

const Card: React.FC<{ title: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }> = ({ title, hint, children, className = "", id }) => (
  <div id={id} className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3 min-w-0 ${className}`}>
    <div>
      <h3 className="text-sm font-black text-[var(--text)]">{title}</h3>
      {hint && <p className="text-2xs text-[var(--text-faint)] mt-0.5">{hint}</p>}
    </div>
    {children}
  </div>
);

const Step: React.FC<{ n: number; title: string; line?: React.ReactNode }> = ({ n, title, line }) => (
  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pt-2">
    <h3 className="text-sm font-black text-[var(--text)]"><span className="text-[var(--accent-text)]">{n} ·</span> {title}</h3>
    {line && <p className="text-xs text-[var(--text-muted)]">{line}</p>}
  </div>
);

const Legend: React.FC<{ items: { swatch: string; label: string; dashed?: boolean; pill?: boolean }[] }> = ({ items }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-2xs text-[var(--text-muted)]">
    {items.map((i) => (
      <li key={i.label} className="flex items-center gap-1.5">
        <span className={i.dashed ? "w-4 border-t-2 border-dashed" : i.pill ? "w-4 h-1 rounded-full" : "w-2.5 h-2.5 rounded-sm"} style={i.dashed ? { borderColor: i.swatch } : { background: i.swatch }} />
        {i.label}
      </li>
    ))}
  </ul>
);

/** Thanh tiến độ: phần đã đạt (đậm) + phần dự báo thêm (nhạt), vạch 100% target. */
const ProgressBar: React.FC<{ actual: number; forecast?: number | null; target: number; label?: string }> = ({ actual, forecast, target, label }) => {
  const max = Math.max(target, forecast ?? 0, actual) * 1.08 || 1;
  const a = (actual / max) * 100, f = forecast != null ? (Math.max(0, forecast - actual) / max) * 100 : 0, t = (target / max) * 100;
  const color = levelColor(target > 0 ? (forecast ?? actual) / target : null);
  return (
    <div className="relative h-2.5 rounded-full bg-[var(--surface-elevated)] overflow-hidden" role="img" aria-label={label}>
      <div className="absolute inset-y-0 left-0 rounded-l-full" style={{ width: `${a}%`, background: color }} />
      {f > 0 && <div className="absolute inset-y-0" style={{ left: `${a}%`, width: `${f}%`, background: color, opacity: 0.3 }} />}
      {target > 0 && <div className="absolute inset-y-[-2px] w-0.5 bg-[var(--text)]" style={{ left: `calc(${t}% - 1px)` }} />}
    </div>
  );
};

// ---------- 1. Kỳ này: target vs thực đạt từng ngày + cây khoảng hụt ----------

interface DayTickProps { x?: number; y?: number; payload?: { value: string }; data: { date: string; bucket: CampDayBucket }[]; dense: boolean }
const DayTick: React.FC<DayTickProps> = ({ x = 0, y = 0, payload, data, dense }) => {
  const d = payload ? data.find((p) => p.date === payload.value) : undefined;
  if (!d) return null;
  return (
    <g transform={`translate(${x},${y})`}>
      {(!dense || Number(d.date.slice(8, 10)) % 2 === 1) && <text y={12} textAnchor="middle" fontSize={11} fill="var(--text-muted)">{dense ? Number(d.date.slice(8, 10)) : dm(d.date)}</text>}
      {!dense && <text y={25} textAnchor="middle" fontSize={11} fill="var(--text-faint)">{DOW[dowOf(d.date)]}</text>}
      {d.bucket !== "daily" && <rect x={-9} y={dense ? 16 : 30} width={18} height={4} rx={2} fill={bucketColor(d.bucket)} />}
    </g>
  );
};

const DailyChart: React.FC<{ w: WeeklyChannel }> = ({ w }) => {
  const dense = w.days.length > 14;
  const data = w.days.map((d) => ({ date: d.date, actual: d.state === "done" ? d.actual : null, target: d.target, pct: d.pct, state: d.state, bucket: d.bucket, sessions: d.sessions }));
  return (
    <div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid stroke={C.grid} strokeOpacity={0.5} vertical={false} />
            <XAxis
              dataKey="date" tickLine={false} axisLine={{ stroke: C.grid }} interval={0} height={dense ? 24 : 40}
              tick={<DayTick data={data} dense={dense} />}
            />
            <YAxis tickLine={false} axisLine={false} width={44} tick={{ fontSize: 11, fill: "var(--text-muted)" }} tickFormatter={(v: number) => fmtVndShort(v)} />
            <Tooltip
              cursor={{ fill: "var(--surface-hover)", opacity: 0.4 }}
              content={({ active, payload }) => {
                const d = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
                if (!d) return null;
                return (
                  <div style={tooltipBox}>
                    <p className="font-bold">{DOW[dowOf(d.date)]} {dm(d.date)}{d.bucket !== "daily" && <span style={{ color: bucketColor(d.bucket) }}> · {bucketShort(d.bucket)}</span>}</p>
                    <p>Target: <b>{fmtVndFull(d.target)}</b></p>
                    <p>Thực đạt: <b>{d.state === "done" ? fmtVndFull(d.actual ?? 0) : d.state === "waiting" ? "chưa có số" : "chưa tới ngày"}</b></p>
                    {d.pct != null && <p>Đạt: <b>{pctStr(d.pct)}</b> · {d.sessions} ca</p>}
                  </div>
                );
              }}
            />
            <Bar dataKey="actual" radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false}>
              {data.map((p) => <Cell key={p.date} fill={levelColor(p.pct)} />)}
            </Bar>
            <Line dataKey="target" type="stepAfter" stroke={C.target} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ swatch: C.good, label: "≥ 100%" }, { swatch: C.warn, label: "80–99%" }, { swatch: C.bad, label: "< 80%" }, { swatch: C.target, label: "Target ngày", dashed: true }]} />
    </div>
  );
};

/** Cây khoảng hụt: Target → ca không chạy → mức target → từng chỉ số → ca mở thêm → Thực đạt (cột nổi, cộng đúng). */
const GapChart: React.FC<{ gap: GapBar[] }> = ({ gap }) => {
  /** Số luỹ kế sau từng cột. */
  const after = gap.reduce<number[]>((acc, g) => [...acc, g.kind === "total" ? g.value : (acc[acc.length - 1] ?? 0) + g.value], []);
  const rows = gap.map((g, i) => {
    if (g.kind === "total") return { ...g, lo: 0, hi: g.value };
    const before = after[i - 1] ?? 0;
    return { ...g, lo: Math.min(before, after[i]), hi: Math.max(before, after[i]) };
  }).filter((g) => g.kind === "total" || Math.abs(g.value) > 0.5);
  const data = rows.map((r) => ({ name: r.label, base: r.lo, size: r.hi - r.lo, r }));
  const max = Math.max(...rows.map((r) => r.hi));
  // Trục bắt đầu gần phần biến động thấp nhất (không từ 0) để các cột chênh nhỏ còn đọc được; cột tổng bị cắt đầu — số ở bảng dưới.
  const lowDelta = Math.min(...rows.filter((r) => r.kind === "delta").map((r) => r.lo), ...rows.filter((r) => r.kind === "total").map((r) => r.hi));
  const min = Math.max(0, lowDelta - (max - lowDelta) * 0.6);
  return (
    <div>
      <div style={{ height: rows.length * 30 + 24 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 64, left: 4, bottom: 0 }} barCategoryGap={6}>
            <XAxis type="number" hide domain={[min, max * 1.01]} allowDataOverflow />
            <YAxis type="category" dataKey="name" width={130} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--text)" }} />
            <Tooltip
              cursor={{ fill: "var(--surface-hover)", opacity: 0.4 }}
              content={({ active, payload }) => {
                const p = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
                if (!p) return null;
                return <div style={tooltipBox}><p className="font-bold">{p.r.label}</p><p>{p.r.kind === "total" ? fmtVndFull(p.r.value) : `${p.r.value >= 0 ? "+" : "−"}${fmtVndFull(Math.abs(p.r.value))}`}</p>{p.r.note && <p className="text-[var(--text-muted)]">{p.r.note}</p>}</div>;
              }}
            />
            <Bar dataKey="base" stackId="g" fill="transparent" isAnimationActive={false} />
            <Bar dataKey="size" stackId="g" radius={3} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.name} fill={d.r.kind === "total" ? (d.r.key === "actual" ? C.actual : C.target) : d.r.value >= 0 ? C.good : C.bad} fillOpacity={d.r.kind === "total" && d.r.key === "target" ? 0.45 : 1} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-1 space-y-0.5">
        {rows.filter((r) => r.kind === "delta").map((r) => (
          <li key={r.key} className="flex justify-between gap-2 text-2xs border-b border-[var(--border-muted)] py-0.5">
            <span className="text-[var(--text-muted)]">{r.label}{r.note && <span className="text-[var(--text-faint)]"> · {r.note}</span>}</span>
            <b className="tabular-nums" style={{ color: r.value >= 0 ? C.good : C.bad }}>{money(r.value)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
};

// ---------- 2. Run-rate cả tháng ----------

const CumChart: React.FC<{ w: WeeklyChannel; forecast: number | null }> = ({ w, forecast }) => {
  const last = w.cum[w.cum.length - 1];
  const lastActual = [...w.cum].reverse().find((c) => c.cumActual != null);
  const data = w.cum.map((c) => ({
    date: c.date, cumTarget: c.cumTarget, cumActual: c.cumActual,
    // Đường dự báo nối từ điểm thực đạt cuối tới dự báo cuối tháng (đường thẳng — chỉ để nhìn hướng, số ở ô bên cạnh).
    fc: forecast != null && lastActual && last && c.date >= lastActual.date
      ? (lastActual.cumActual as number) + (forecast - (lastActual.cumActual as number)) * ((Date.parse(c.date) - Date.parse(lastActual.date)) / Math.max(1, Date.parse(last.date) - Date.parse(lastActual.date)))
      : null
  }));
  return (
    <div>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={C.grid} strokeOpacity={0.5} vertical={false} />
            <ReferenceArea x1={w.from} x2={w.to} fill="var(--accent)" fillOpacity={0.08} ifOverflow="hidden" />
            <XAxis dataKey="date" tickLine={false} axisLine={{ stroke: C.grid }} tick={{ fontSize: 11, fill: "var(--text-muted)" }} tickFormatter={(d: string) => Number(d.slice(8, 10)).toString()} interval={Math.max(0, Math.floor(data.length / 10) - 1)} />
            <YAxis tickLine={false} axisLine={false} width={44} tick={{ fontSize: 11, fill: "var(--text-muted)" }} tickFormatter={(v: number) => fmtVndShort(v)} />
            {w.today.slice(0, 7) === w.month && <ReferenceLine x={w.today} stroke={C.faint} strokeDasharray="2 3" />}
            <Tooltip contentStyle={tooltipBox} labelFormatter={(d) => `Luỹ kế tới ${dm(String(d))}`} formatter={(v, n) => [v == null ? "—" : fmtVndFull(Number(v)), n === "cumTarget" ? "Target luỹ kế" : n === "fc" ? "Hướng dự báo" : "Thực đạt luỹ kế"]} />
            <Line dataKey="cumTarget" type="monotone" stroke={C.target} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
            <Line dataKey="fc" type="linear" stroke={C.actual} strokeWidth={2} strokeDasharray="2 4" dot={false} connectNulls={false} isAnimationActive={false} />
            <Line dataKey="cumActual" type="monotone" stroke={C.actual} strokeWidth={3} dot={false} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ swatch: C.actual, label: "Thực đạt luỹ kế" }, { swatch: C.actual, label: "Hướng dự báo", dashed: true }, { swatch: C.target, label: "Target luỹ kế", dashed: true }, { swatch: "var(--accent)", label: "Kỳ đang xem", pill: true }]} />
    </div>
  );
};

// ---------- 3. Run-rate campaign ----------

const STATUS_TEXT: Record<CampaignLine["status"], string> = { done: "xong", live: "đang chạy", next: "sắp tới" };

const CampaignTable: React.FC<{ list: CampaignLine[]; month: string }> = ({ list, month }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-2xs text-[var(--text-faint)] border-b border-[var(--border)]">
          <th className="py-1.5 pr-3 font-medium">Đợt</th>
          <th className="py-1.5 pr-3 font-medium w-[30%]">Thực đạt · dự báo / target</th>
          <th className="py-1.5 pr-3 font-medium text-right">Target</th>
          <th className="py-1.5 pr-3 font-medium text-right">Thực đạt</th>
          <th className="py-1.5 pr-3 font-medium text-right">Dự báo</th>
          <th className="py-1.5 pr-3 font-medium text-right" title="Năng suất cần trên giờ còn lại trong lịch để đạt target, so với mức thường đạt ở cùng loại ngày">Cần / thường đạt (mỗi giờ)</th>
          <th className="py-1.5 font-medium text-right">Ca chưa host</th>
        </tr>
      </thead>
      <tbody>
        {list.map((c) => {
          const tight = c.needPerHour != null && c.usualPerHour != null && c.needPerHour > c.usualPerHour * 1.1;
          return (
            <tr key={c.key} className={`border-b border-[var(--border-muted)] ${c.inRange ? "" : "opacity-80"}`}>
              <td className="py-2 pr-3">
                <span className="flex items-center gap-1.5 font-bold text-[var(--text)]"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: bucketColor(c.bucket) }} />{c.label}</span>
                <span className="text-2xs text-[var(--text-faint)]">{STATUS_TEXT[c.status]}{c.remainingSlots > 0 && ` · còn ${c.remainingSlots} ca, ${fmtFixed(c.remainingHours, 0)}h`}</span>
              </td>
              <td className="py-2 pr-3"><ProgressBar actual={c.actual} forecast={c.status === "done" ? null : c.forecast} target={c.target} label={`${c.label}: đạt ${pctStr(c.pct)}, dự báo ${pctStr(c.forecastPct)}`} /></td>
              <td className="py-2 pr-3 text-right tabular-nums">{fmtVndShort(c.target)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{c.actual > 0 ? fmtVndShort(c.actual) : "—"}<span className={`block text-2xs ${toneClass(c.status === "next" ? null : c.pct)}`}>{c.status === "next" ? "" : pctStr(c.pct)}</span></td>
              <td className="py-2 pr-3 text-right tabular-nums">{c.status === "done" ? "—" : fmtVndShort(c.forecast)}<span className={`block text-2xs font-bold ${toneClass(c.status === "done" ? null : c.forecastPct)}`}>{c.status === "done" ? "" : pctStr(c.forecastPct)}</span></td>
              <td className="py-2 pr-3 text-right tabular-nums">
                {c.needPerHour == null ? "—" : <><b className={tight ? "text-[var(--danger)]" : "text-[var(--text)]"}>{fmtVndShort(c.needPerHour)}</b> / {fmtVndShort(c.usualPerHour)}</>}
              </td>
              <td className={`py-2 text-right tabular-nums ${c.noHost > 0 ? "text-[var(--warning)] font-bold" : "text-[var(--text-faint)]"}`}>{c.remainingSlots > 0 ? c.noHost : "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
    <p className="text-2xs text-[var(--text-faint)] mt-1">Dự báo = thực đạt + giờ ca còn trong lịch × GMV/giờ thường đạt cùng loại ngày ({baseLabelOf(month)}). Vạch đen = 100% target; phần nhạt = dự báo thêm. Số "cần" đỏ = cao hơn mức thường &gt; 10%.</p>
  </div>
);

// ---------- 4. Key metrics ----------

const MetricsTable: React.FC<{ a: WeeklyAnalysis }> = ({ a }) => {
  const M = a.metrics;
  const [gi, setGi] = useState(0);
  const g = Math.min(gi, M.groups.length - 1);
  return (
    <div className="space-y-2">
      {M.groups.length > 1 && (
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Nhóm ngày">
          {M.groups.map((x, i) => (
            <button key={x.key} role="tab" aria-selected={i === g} onClick={() => setGi(i)}
              className={`px-2.5 py-1 rounded-md text-xs font-bold border ${i === g ? "border-[var(--accent)] text-[var(--text)] bg-[var(--surface-hover)]" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              {x.label} <span className="font-normal">({x.sessions} ca)</span>
            </button>
          ))}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-2xs text-[var(--text-faint)] border-b border-[var(--border)]">
              <th className="py-1.5 pr-3 font-medium">Chỉ số</th>
              <th className="py-1.5 pr-3 font-medium text-right">Kỳ này <span className="font-normal">({M.groups[g].sessions} ca)</span></th>
              {M.cols.map((c, i) => (
                <th key={c.key} className={`py-1.5 px-3 font-medium text-right ${i === 0 ? "bg-[var(--surface-hover)]" : ""}`} title={`${dm(c.from)}–${dm(c.to)} · ${c.sessions} ca có số`}>
                  {c.label} <span className="font-normal">({c.sessions} ca)</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {M.rows.map((m) => {
              const row = m.byGroup[g];
              return (
                <tr key={m.key} className="border-b border-[var(--border-muted)]">
                  <td className="py-1.5 pr-3 font-bold text-[var(--text)]">{m.label}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums font-bold text-[var(--text)]">{fmtMetric(m.kind, row.cur)}</td>
                  {row.vals.map((v, i) => (
                    <td key={i} className={`py-1.5 px-3 text-right tabular-nums ${i === 0 ? "bg-[var(--surface-hover)]" : ""}`}>
                      {v.v == null ? <span className="text-[var(--text-faint)]">—</span> : (
                        <>
                          <span className="text-[var(--text-muted)]">{fmtMetric(m.kind, v.v)}{v.fallback ? "*" : ""}</span>
                          {v.change != null && <span className="block text-2xs font-bold" style={{ color: changeColor(v.change, m.goodWhenUp, v.big) }}>kỳ này {v.change >= 0 ? "+" : "−"}{fmtFixed(Math.abs(v.change), 0)}%</span>}
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-2xs text-[var(--text-faint)]">Mỗi cột tháng = năng suất của tháng đó <b>theo cùng loại ngày</b>, quy về đúng số giờ và cơ cấu ngày của kỳ này (tháng nhiều ngày sale không được cộng điểm). "Kỳ này ±%" = kỳ này so với cột đó; tô khi ≥ 10% (luật Report Tháng). GMV, Giờ live là số quy mô — không so. * = loại ngày đó trong tháng ấy chưa đủ {WA.minBase} ca, dùng mức chung của tháng.</p>
    </div>
  );
};

// ---------- 5. Highlight / cần cải thiện ----------

const FindingList: React.FC<{ list: Finding[]; tone: "good" | "bad" }> = ({ list, tone }) => {
  const color = tone === "good" ? C.good : C.bad;
  if (list.length === 0) return <p className="text-xs text-[var(--text-muted)]">{tone === "good" ? "Chưa có điểm nào vượt rõ mức thường." : "Không có điểm nào lệch xấu rõ so mức thường."}</p>;
  return (
    <ol className="space-y-2">
      {list.map((f, i) => (
        <li key={i} className="rounded-lg border border-[var(--border)] bg-[var(--surface-base)] p-3 space-y-1" style={{ borderLeft: `3px solid ${color}` }}>
          <p className="text-xs font-black text-[var(--text)]">{f.title}</p>
          {f.evidence && <p className="text-2xs text-[var(--text-muted)] tabular-nums">{f.evidence}</p>}
          {f.reason && <p className="text-2xs text-[var(--text)]"><span className="text-[var(--text-faint)]">Vì sao: </span>{f.reason}</p>}
          {f.action && <p className="text-2xs flex items-start gap-1" style={{ color }}><ArrowRight className="w-3 h-3 mt-0.5 shrink-0" />{f.action}</p>}
        </li>
      ))}
    </ol>
  );
};

// ---------- 6. Dự báo tuần sau ----------

const NextWeekBlock: React.FC<{ a: WeeklyAnalysis }> = ({ a }) => {
  const n = a.next;
  if (n.otherMonth) return <p className="text-xs text-[var(--text-muted)]">Tuần sau ({dm(n.from)}–{dm(n.to)}) thuộc tháng sau — chuyển kỳ sang tháng đó để xem kế hoạch và dự báo.</p>;
  if (n.slots === 0) return <p className="text-xs text-[var(--text-muted)]">{dm(n.from)}–{dm(n.to)}: chưa có ca trong Kế Hoạch Tháng.</p>;
  const pBase = n.base != null && n.target > 0 ? n.base / n.target : null;
  const pMom = n.momentum != null && n.target > 0 ? n.momentum / n.target : null;
  const data = n.byDay.map((d) => ({ ...d, label: `${DOW[dowOf(d.date)]} ${dm(d.date)}` }));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatTile frame="box" label="Target tuần sau" value={fmtVndShort(n.target)} hint={`${n.slots} ca · ${fmtFixed(n.hours, 0)}h${n.campDays.length ? ` · có ${n.campDays.map((c) => bucketShort(c.bucket)).join(", ")}` : ""}`} />
        <StatTile frame="box" label="Dự báo (mức thường)" value={fmtVndShort(n.base)} tone={toneClass(pBase)} hint={pBase != null ? `${pctStr(pBase)} target` : "chưa đủ ca để đo"} />
        <StatTile frame="box" label="Dự báo (phong độ kỳ này)" value={fmtVndShort(n.momentum)} tone={toneClass(pMom)} hint={n.momentumRatio != null ? `${pctStr(pMom)} target · năng suất ×${fmtFixed(n.momentumRatio, 2)}` : "—"} />
        <StatTile frame="box" label="Cần / thường đạt mỗi giờ" value={<span>{fmtVndShort(n.needPerHour)} <span className="text-[var(--text-faint)] text-sm">/ {fmtVndShort(n.usualPerHour)}</span></span>} tone={n.needPerHour != null && n.usualPerHour != null && n.needPerHour > n.usualPerHour * 1.1 ? "text-[var(--danger)]" : undefined} hint="target ÷ giờ lịch so mức thường" />
        <StatTile frame="box" label="Ca chưa có host" value={`${n.noHost}`} tone={n.noHost > 0 ? "text-[var(--warning)]" : undefined} hint={n.noHost > 0 ? "cần xếp trước khi chạy" : "đủ người"} />
      </div>
      <div className="h-40">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid stroke={C.grid} strokeOpacity={0.5} vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: C.grid }} tick={{ fontSize: 11, fill: "var(--text-muted)" }} />
            <YAxis tickLine={false} axisLine={false} width={44} tick={{ fontSize: 11, fill: "var(--text-muted)" }} tickFormatter={(v: number) => fmtVndShort(v)} />
            <Tooltip
              cursor={{ fill: "var(--surface-hover)", opacity: 0.4 }}
              content={({ active, payload }) => {
                const d = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
                if (!d) return null;
                return <div style={tooltipBox}><p className="font-bold">{d.label}{d.bucket !== "daily" && <span style={{ color: bucketColor(d.bucket) }}> · {bucketShort(d.bucket)}</span>}</p><p>Target: <b>{fmtVndFull(d.target)}</b></p><p>Dự báo mức thường: <b>{d.base == null ? "—" : fmtVndFull(d.base)}</b></p><p>{d.slots} ca{d.noHost ? ` · ${d.noHost} chưa host` : ""}</p></div>;
              }}
            />
            <Bar dataKey="target" fill={C.target} fillOpacity={0.35} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} />
            <Bar dataKey="base" radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.date} fill={d.bucket === "daily" ? C.actual : bucketColor(d.bucket)} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ swatch: C.target, label: "Target ngày" }, { swatch: C.actual, label: "Dự báo mức thường (Daily)" }, ...(n.campDays.length ? [{ swatch: "#e11d48", label: "Dự báo ngày campaign" }] : [])]} />
    </div>
  );
};

// ---------- 7. Chi tiết từng ca ----------

const VERDICT: Record<WeekSession["verdict"], { label: string; color: string; Icon: React.ComponentType<{ className?: string }> } | null> = {
  up: { label: "Phát huy", color: C.good, Icon: TrendingUp },
  down: { label: "Cần lưu ý", color: C.bad, Icon: TrendingDown },
  normal: null,
  nodata: { label: "Thiếu số", color: C.warn, Icon: AlertTriangle }
};

const SessionTable: React.FC<{ a: WeeklyAnalysis }> = ({ a }) => {
  const [onlyFlag, setOnlyFlag] = useState(false);
  const cols = WEEK_SPEC[a.platform].sessionCols;
  const defs = weekMetricDefs(a.platform).filter((m) => cols.includes(m.key));
  const rows = onlyFlag ? a.sessions.filter((r) => r.verdict !== "normal") : a.sessions;
  const flagged = a.sessions.filter((r) => r.verdict !== "normal").length;
  const N = profileOf(a.platform).names;
  return (
    <div className="space-y-2">
      <label className="inline-flex items-center gap-2 text-xs text-[var(--text-muted)]">
        <input type="checkbox" checked={onlyFlag} onChange={(e) => setOnlyFlag(e.target.checked)} /> Chỉ ca cần chú ý ({flagged}/{a.sessions.length})
      </label>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-2xs text-[var(--text-faint)] border-b border-[var(--border)]">
              <th className="py-1.5 pr-2 font-medium">Ca</th>
              <th className="py-1.5 pr-2 font-medium">Host</th>
              <th className="py-1.5 pr-2 font-medium text-right">{N.gmv} / target</th>
              <th className="py-1.5 pr-2 font-medium text-right" title="So mức thường cùng loại ngày">{N.gmvPerHour}</th>
              {defs.map((d) => <th key={d.key} className="py-1.5 pr-2 font-medium text-right">{d.label}</th>)}
              <th className="py-1.5 pr-2 font-medium">Đánh giá</th>
              <th className="py-1.5 font-medium min-w-64">Lý do · gợi ý</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const s = r.session;
              const v = VERDICT[r.verdict];
              return (
                <tr key={s.id} className="border-b border-[var(--border-muted)] align-top">
                  <td className="py-1.5 pr-2 whitespace-nowrap">
                    <span className="font-bold text-[var(--text)]">{DOW[dowOf(s.date)]} {dm(s.date)}</span> <span className="text-[var(--text-muted)]">{s.startTime?.slice(0, 5)}–{s.endTime?.slice(0, 5)}</span>
                    <span className="block text-2xs" style={{ color: r.bucket === "daily" ? "var(--text-faint)" : bucketColor(r.bucket) }}>{bucketShort(r.bucket)} · {dayPartOf(s)}{r.offPlan ? " · mở thêm" : ""}{r.fallback ? " · *" : ""}</span>
                  </td>
                  <td className="py-1.5 pr-2 text-[var(--text)] whitespace-nowrap">{s.hostName || "—"}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">
                    {r.state === "done" ? fmtVndShort(r.agg.gmv) : "—"}{r.target > 0 && <span className="text-[var(--text-faint)]"> / {fmtVndShort(r.target)}</span>}
                    {r.pct != null && <span className={`block text-2xs font-bold ${toneClass(r.pct)}`}>{pctStr(r.pct)}</span>}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">
                    {r.state === "done" ? fmtVndShort(r.hours > 0 ? r.agg.gmv / r.hours : null) : "—"}
                    {r.ratio != null && <span className="block text-2xs font-bold" style={{ color: changeColor(r.ratio - 1, true, Math.abs(r.ratio - 1) >= 0.1) }}>{signed(r.ratio - 1)}</span>}
                  </td>
                  {defs.map((d) => {
                    const ch = r.delta[d.key] ?? null;
                    const val = r.state === "done" ? weekValue(d.key, r) : null;
                    return (
                      <td key={d.key} className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">
                        <span className="text-[var(--text-muted)]">{fmtMetric(d.kind, val)}</span>
                        {ch != null && <span className="block text-2xs font-bold" style={{ color: changeColor(ch, true, Math.abs(ch) >= 0.1) }}>{signed(ch)}</span>}
                      </td>
                    );
                  })}
                  <td className="py-1.5 pr-2 whitespace-nowrap">{v ? <span className="inline-flex items-center gap-1 text-2xs font-black" style={{ color: v.color }}><v.Icon className="w-3 h-3" />{v.label}</span> : <span className="text-2xs text-[var(--text-faint)]">bình thường</span>}</td>
                  <td className="py-1.5 text-2xs">
                    {r.reason && <span className="text-[var(--text)]">{r.reason}</span>}
                    {r.action && <span className="block" style={{ color: v?.color ?? "var(--text-muted)" }}>→ {r.action}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-2xs text-[var(--text-faint)]">% dưới mỗi số = so mức thường cùng loại ngày (tô khi ≥ 10%). Phát huy / cần lưu ý = {N.gmvPerHour} lệch ≥ {WA.flag * 100}% mức thường, hoặc đạt &lt; {WA.lowPct * 100}% target. Lý do = chỉ số làm chênh nhiều tiền nhất trong cây {WEEK_SPEC[a.platform].formula} (thêm {N.liveHours}). * = loại ngày chưa đủ {WA.minBase} ca để so, dùng mức chung.</p>
    </div>
  );
};

/** Giá trị một chỉ số của một ca (đọc qua chính định nghĩa của bảng Key metrics). */
function weekValue(key: string, r: WeekSession): number | null {
  const a = r.agg;
  switch (key) {
    case "viewsPerHour": return a.hours > 0 ? a.views / a.hours : null;
    case "err": return a.impressions > 0 ? (a.views / a.impressions) * 100 : null;
    case "liveCtr": return a.views > 0 && a.clicks > 0 ? (a.clicks / a.views) * 100 : null;
    case "ctor": return a.clicks > 0 ? (a.orders / a.clicks) * 100 : null;
    case "ordersPerViewer": return a.views > 0 && a.orders > 0 ? (a.orders / a.views) * 100 : null;
    case "aov": return a.orders > 0 ? a.gmv / a.orders : null;
    default: return null;
  }
}

// ---------- tăng trưởng so cùng kỳ ----------

const growthText = (change: number | null | undefined) => (change == null ? "—" : `${change >= 0 ? "+" : "−"}${fmtFixed(Math.abs(change), 0)}%`);
const growthRow = (a: WeeklyAnalysis, key: string) => a.growth?.rows.find((r) => r.key === key);
const span = (from: string, to: string) => `${dm(from)}–${dm(to)}`;

const GrowthTable: React.FC<{ a: WeeklyAnalysis }> = ({ a }) => {
  const g = a.growth;
  if (!g) return <p className="text-xs text-[var(--text-muted)]">Kỳ này chưa ngày nào có số.</p>;
  const campDiff = g.windows.filter((w) => w.campDays !== g.campDays);
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-2xs text-[var(--text-faint)] border-b border-[var(--border)]">
              <th className="py-1.5 pr-3 font-medium">Chỉ số</th>
              <th className="py-1.5 pr-3 font-medium text-right">Kỳ này <span className="font-normal">({span(g.from, g.to)})</span></th>
              {g.windows.map((w, i) => (
                <th key={w.key} className={`py-1.5 px-3 font-medium text-right ${i === 0 ? "bg-[var(--surface-hover)]" : ""}`}>{w.label} <span className="font-normal">({span(w.from, w.to)})</span></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {g.rows.map((m) => (
              <tr key={m.key} className="border-b border-[var(--border-muted)]">
                <td className="py-1.5 pr-3 font-bold text-[var(--text)]">{m.label}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums font-bold text-[var(--text)]">{fmtMetric(m.kind, m.cur)}</td>
                {m.vals.map((v, i) => (
                  <td key={i} className={`py-1.5 px-3 text-right tabular-nums whitespace-nowrap ${i === 0 ? "bg-[var(--surface-hover)]" : ""}`}>
                    <span className="text-[var(--text-muted)]">{fmtMetric(m.kind, v.v)}</span>
                    <b className="inline-block min-w-14" style={{ color: changeColor(v.change, m.goodWhenUp, v.big) }}>{v.change == null ? "" : growthText(v.change)}</b>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-2xs text-[var(--text-faint)]">
        Số thực so số thực, tính các ca đã có số; % = kỳ này so với cột đó, tô khi ≥ 10%.
        {campDiff.map((w) => ` ${w.label} có ${w.campDays} ngày campaign, kỳ này ${g.campDays}.`).join("")}
      </p>
    </div>
  );
};

// ---------- một account ----------

interface Row { w: WeeklyChannel; a: WeeklyAnalysis }

const fcOf = (m: WeeklyAnalysis["month"]) => m.forecast?.p50 ?? m.keepPace;

export const ChannelSection: React.FC<{ row: Row; brand?: Pick<Brand, "name" | "logo"> }> = ({ row, brand }) => {
  const { w, a } = row;
  const r = w.range;
  const T = r.targetToDate;
  const pct = T > 0 ? r.actual / T : null;
  const m = a.month;
  const yoy = growthRow(a, "gmv")?.vals[0];
  const topGap = a.gap ? a.gap.filter((g) => g.kind === "delta").sort((x, y) => (pct != null && pct >= 1 ? y.value - x.value : x.value - y.value))[0] : null;
  return (
    <section id={`wk-${w.key}`} data-section={w.name} className="space-y-4 scroll-mt-24" aria-label={`Báo cáo ${w.name}`}>
      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-5">
        <BrandLogo brand={brand ?? { name: w.brandName, logo: w.brandLogo ?? "" }} size="md" />
        <h2 className="text-lg font-black text-[var(--text)]">{w.brandName}</h2>
        <PlatformChip platform={w.platform} />
        <LevelBadge pct={pct} label={pct == null ? undefined : `Kỳ này ${LEVEL[levelOf(pct)].label.toLowerCase()}`} />
        {m.landing && <span className="text-xs text-[var(--text-muted)]">Cả tháng: <b className={toneClass(m.forecastPct)}>{m.landing} · dự báo {pctStr(m.forecastPct)}</b></span>}
      </div>

      {/* 1 — kỳ này */}
      <Step n={1} title="Kỳ này đạt được gì" line={pct == null ? "Chưa có số để so target." : <>Tới {a.growth ? dm(a.growth.to) : "—"}: <b className="text-[var(--text)]">{fmtVndShort(r.actual)}</b> / {fmtVndShort(T)} target = <b className={toneClass(pct)}>{pctStr(pct)}</b>{yoy?.change != null && <> · {a.growth?.windows[0].label.replace("Cùng", "cùng")}: <b style={{ color: changeColor(yoy.change, true, yoy.big) }}>{growthText(yoy.change)}</b></>}{topGap && Math.abs(topGap.value) > T * WA.minShare && <> · lệch lớn nhất: <b>{topGap.label} {money(topGap.value)}</b></>}</>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile frame="card" label="Thực đạt / target" value={fmtVndShort(r.actual)} tone={toneClass(pct)} hint={T > 0 ? `${pctStr(pct)} của ${fmtVndShort(T)}` : "chưa có target"} />
        <StatTile frame="card" label={r.actual - T >= 0 ? "Vượt target" : "Còn thiếu"} value={T > 0 ? fmtVndShort(Math.abs(r.actual - T)) : "—"} tone={r.actual - T >= 0 ? "text-[var(--success)]" : "text-[var(--danger)]"} />
        <StatTile frame="card" label={profileOf(w.platform).names.gmvPerHour} value={fmtVndShort(r.gmvPerHour)} tone={a.productivity == null ? undefined : a.productivity >= 1.1 ? "text-[var(--success)]" : a.productivity <= 0.9 ? "text-[var(--danger)]" : undefined} hint={a.productivity != null ? `${pctStr(a.productivity)} mức thường cùng loại ngày` : "chưa đủ ca để so"} />
        <StatTile frame="card" label="Giờ live · ca" value={`${fmtFixed(r.hours, 1)}h`} hint={`${r.sessions} ca có số${r.waiting ? ` · ${r.waiting} chưa có số` : ""}${r.cancelled ? ` · ${r.cancelled} huỷ` : ""}`} />
      </div>
      <Card title="Tăng trưởng so cùng kỳ"><GrowthTable a={a} /></Card>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Target vs thực đạt từng ngày" hint="Gạch màu dưới ngày = ngày campaign."><DailyChart w={w} /></Card>
        <Card title="Vì sao lệch target — quy ra tiền" hint="Target → ca không chạy → mức target so năng suất thường → từng chỉ số phễu → ca mở thêm → thực đạt. Các phần cộng đúng bằng chênh lệch.">
          {a.gap ? <GapChart gap={a.gap} /> : <p className="text-xs text-[var(--text-muted)]">Chưa tách được: cần kế hoạch tháng đã chốt và ≥ {WA.minBase} ca có số trong {baseLabelOf(w.month)}.</p>}
        </Card>
      </div>

      {/* 2 — cả tháng */}
      <Step n={2} title="Run-rate cả tháng" line={m.target ? <>Tới nay {pctStr(m.runRate)} target tới nay · dự báo cuối tháng <b className={toneClass(m.forecastPct)}>{fmtVndShort(m.forecast?.p50 ?? m.keepPace)} / {fmtVndShort(m.target)} ({pctStr(m.forecastPct ?? (m.keepPace != null && m.target ? m.keepPace / m.target : null))})</b></> : "Chưa có target tháng."} />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-4">
        <div className="grid grid-cols-2 gap-3 content-start">
          <StatTile frame="card" label="Run-rate tới nay" value={pctStr(m.runRate)} tone={toneClass(m.runRate)} hint={`${fmtVndShort(m.actual)} / ${fmtVndShort(m.targetToDate)}${m.asOf ? ` · tới ${dm(m.asOf)}` : ""}`} />
          <StatTile frame="card" label="Target tháng" value={fmtVndShort(m.target)} hint={`còn ${fmtVndShort(m.remainingTarget)}`} />
          <StatTile frame="card" label="Dự báo cuối tháng" value={fmtVndShort(m.forecast?.p50 ?? m.keepPace)} tone={toneClass(m.forecastPct)} hint={<>{m.forecast ? `${fmtVndShort(m.forecast.lo)} – ${fmtVndShort(m.forecast.hi)}${m.landing ? ` · ${m.landing}` : ""}` : "kênh mới: giữ nhịp hiện tại"}{a.prevMonthGmv ? <span className="block">tháng trước {fmtVndShort(a.prevMonthGmv)} ({signed(fcOf(m) != null ? (fcOf(m) as number) / a.prevMonthGmv - 1 : null)})</span> : null}</>} />
          <StatTile frame="card" label="Cần / thường đạt mỗi giờ" value={<span>{fmtVndShort(m.needPerHour)} <span className="text-sm text-[var(--text-faint)]">/ {fmtVndShort(m.usualPerHour)}</span></span>} tone={m.needPerHour != null && m.usualPerHour != null && m.needPerHour > m.usualPerHour * 1.1 ? "text-[var(--danger)]" : undefined} hint={`${fmtFixed(m.remainingHours, 0)}h còn trong lịch`} />
        </div>
        <Card title="Luỹ kế tháng và hướng dự báo"><CumChart w={w} forecast={m.forecast?.p50 ?? m.keepPace} /></Card>
      </div>

      {/* 3 — campaign */}
      <Step n={3} title="Run-rate campaign" line="Mỗi đợt: đã đạt bao nhiêu, dự báo về đâu, giờ còn lại cần năng suất bao nhiêu." />
      <Card title="Theo đợt"><CampaignTable list={a.campaigns} month={w.month} /></Card>

      {/* 4 — key metrics */}
      <Step n={4} title="Key metrics các ca" line={WEEK_SPEC[a.platform].formula} />
      <Card title="Kỳ này so 3 tháng trước, cùng loại ngày"><MetricsTable a={a} /></Card>

      {/* 5 — highlight / cải thiện */}
      <Step n={5} title="Highlight và cần cải thiện" line="Xếp theo số tiền tác động; mỗi dòng: kết luận → số → vì sao → làm gì." />
      <div className="grid lg:grid-cols-2 gap-4">
        <Card title={<span className="flex items-center gap-1.5 text-[var(--success)]"><Sparkles className="w-4 h-4" /> Highlight — phát huy</span>}><FindingList list={a.highlights} tone="good" /></Card>
        <Card title={<span className="flex items-center gap-1.5 text-[var(--danger)]"><Wrench className="w-4 h-4" /> Cần cải thiện</span>}><FindingList list={a.improvements} tone="bad" /></Card>
      </div>

      {/* 6 — tuần sau */}
      <Step n={6} title={`Dự báo tuần sau · ${dm(a.next.from)}–${dm(a.next.to)}`} line="Giờ trong lịch × GMV/giờ thường đạt cùng loại ngày; bản thứ hai nhân thêm phong độ kỳ này." />
      <Card title="Lịch và dự báo"><NextWeekBlock a={a} /></Card>

      {/* 7 — từng ca */}
      <Step n={7} title="Chi tiết từng ca" line="Từng ca, từng chỉ số so mức thường cùng loại ngày." />
      <Card title="Bảng ca"><SessionTable a={a} /></Card>

      <p className="text-2xs text-[var(--text-faint)]">
        {w.targetSource === "plan" ? "Target: Kế Hoạch Tháng đã chốt (ca mở thêm target 0)." : w.targetSource === "sessions" ? "Kế hoạch tháng chưa chốt — target lấy từ target từng ca." : "Chưa có target."}
        {w.manualCount > 0 && ` ${w.manualCount} ca trong kỳ là số tự khai, chưa có file giao ca/đối soát — còn có thể lệch.`}
        {` Mức thường = ${baseLabelOf(w.month)} cùng loại ngày (${a.baseline.count.get("all") ?? 0} ca có số ${dm(a.baseline.from)}–${dm(a.baseline.to)}).`}
      </p>
    </section>
  );
};

// ---------- tổng quan account ----------

export const OverviewBlock: React.FC<{ rows: Row[] }> = ({ rows }) => {
  const sum = (f: (r: Row) => number) => rows.reduce((a, r) => a + f(r), 0);
  const T = sum((r) => r.w.range.targetToDate), A = sum((r) => r.w.range.actual);
  const mT = sum((r) => r.a.month.target ?? 0), mF = sum((r) => r.a.month.forecast?.p50 ?? r.a.month.keepPace ?? 0);
  const nT = sum((r) => r.a.next.target), nB = sum((r) => r.a.next.base ?? 0);
  // Cộng trong MỘT sàn; account tháng trước chưa chạy vẫn tính vào kỳ này (tăng trưởng của cả danh mục).
  const cm = sum((r) => growthRow(r.a, "gmv")?.cur ?? 0), pmGmv = sum((r) => growthRow(r.a, "gmv")?.vals[0].v ?? 0);
  const allYoy = pmGmv > 0 ? (cm / pmGmv - 1) * 100 : null;
  const yoyLabel = rows.find((r) => r.a.growth)?.a.growth?.windows[0].label ?? "Cùng kỳ";
  const sorted = [...rows].sort((a, b) => (a.a.month.forecastPct ?? 9) - (b.a.month.forecastPct ?? 9));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatTile frame="card" label="Kỳ này: thực đạt / target" value={fmtVndShort(A)} tone={toneClass(T > 0 ? A / T : null)} hint={T > 0 ? `${pctStr(A / T)} của ${fmtVndShort(T)}` : "—"} />
        <StatTile frame="card" label={`So ${yoyLabel.replace("Cùng", "cùng")}`} value={growthText(allYoy)} tone={allYoy == null || Math.abs(allYoy) < 10 ? undefined : allYoy > 0 ? "text-[var(--success)]" : "text-[var(--danger)]"} hint={pmGmv > 0 ? `${fmtVndShort(pmGmv)} → ${fmtVndShort(cm)}` : "tháng trước chưa chạy"} />
        <StatTile frame="card" label="Dự báo cuối tháng / target" value={fmtVndShort(mF)} tone={toneClass(mT > 0 ? mF / mT : null)} hint={mT > 0 ? `${pctStr(mF / mT)} của ${fmtVndShort(mT)}` : "—"} />
        <StatTile frame="card" label="Tuần sau: dự báo / target" value={fmtVndShort(nB)} tone={toneClass(nT > 0 ? nB / nT : null)} hint={nT > 0 ? `${pctStr(nB / nT)} của ${fmtVndShort(nT)}` : "chưa có lịch"} />
        <StatTile frame="card" label="Account theo dự báo tháng" value={`${rows.filter((r) => (r.a.month.forecastPct ?? 0) >= 1).length} đạt · ${rows.filter((r) => r.a.month.forecastPct != null && r.a.month.forecastPct < 1).length} hụt`} hint={`${rows.length} account`} />
      </div>
      <Card title="Từng account — từ kỳ này tới cuối tháng" hint="Xếp từ account rủi ro nhất (dự báo cuối tháng thấp nhất so target). Bấm tên để tới phần chi tiết.">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-2xs text-[var(--text-faint)] border-b border-[var(--border)]">
                <th className="py-1.5 pr-3 font-medium">Account</th>
                <th className="py-1.5 pr-3 font-medium text-right">Kỳ này</th>
                <th className="py-1.5 pr-3 font-medium text-right" title="GMV kỳ này so đúng những ngày đó của tháng trước">{yoyLabel}</th>
                <th className="py-1.5 pr-3 font-medium text-right" title="GMV kỳ này so kỳ liền trước cùng số ngày">Kỳ liền trước</th>
                <th className="py-1.5 pr-3 font-medium text-right" title="GMV/giờ so mức thường cùng loại ngày">Năng suất</th>
                <th className="py-1.5 pr-3 font-medium text-right">Run-rate tháng</th>
                <th className="py-1.5 pr-3 font-medium w-[18%]">Dự báo cuối tháng / target</th>
                <th className="py-1.5 pr-3 font-medium text-right">Campaign kế tiếp</th>
                <th className="py-1.5 pr-3 font-medium text-right">Tuần sau</th>
                <th className="py-1.5 font-medium">Điểm chính</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(({ w, a }) => {
                const t = w.range.targetToDate, p = t > 0 ? w.range.actual / t : null;
                const nextCamp = a.campaigns.find((c) => c.bucket !== "daily" && c.status !== "done");
                const fc = a.month.forecast?.p50 ?? a.month.keepPace;
                const gmv = growthRow(a, "gmv"), perH = growthRow(a, "gmvPerHour");
                const nP = a.next.base != null && a.next.target > 0 ? a.next.base / a.next.target : null;
                return (
                  <tr key={w.key} className="border-b border-[var(--border-muted)] align-top">
                    <td className="py-2 pr-3"><a href={`#wk-${w.key}`} className="font-bold text-[var(--text)] hover:underline">{w.name}</a></td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtVndShort(w.range.actual)}<span className={`block text-2xs font-bold ${toneClass(p)}`}>{pctStr(p)} target</span></td>
                    {[0, 1].map((i) => {
                      const v = gmv?.vals[i];
                      return (
                        <td key={i} className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">
                          <b style={{ color: changeColor(v?.change ?? null, true, v?.big ?? false) }}>{growthText(v?.change)}</b>
                          <span className="block text-2xs text-[var(--text-muted)]">{v?.v == null ? "chưa chạy" : `từ ${fmtVndShort(v.v)}`}</span>
                          {i === 0 && perH?.vals[0].change != null && <span className="block text-2xs text-[var(--text-faint)]">GMV/giờ {growthText(perH.vals[0].change)}</span>}
                        </td>
                      );
                    })}
                    <td className={`py-2 pr-3 text-right tabular-nums font-bold ${a.productivity == null ? "text-[var(--text-faint)]" : a.productivity >= 1.1 ? "text-[var(--success)]" : a.productivity <= 0.9 ? "text-[var(--danger)]" : "text-[var(--text)]"}`}>{pctStr(a.productivity)}</td>
                    <td className={`py-2 pr-3 text-right tabular-nums font-bold ${toneClass(a.month.runRate)}`}>{pctStr(a.month.runRate)}</td>
                    <td className="py-2 pr-3">
                      <ProgressBar actual={a.month.actual} forecast={fc} target={a.month.target ?? 0} label={`${w.name}: dự báo ${pctStr(a.month.forecastPct)}`} />
                      <span className="text-2xs text-[var(--text-muted)] tabular-nums">{fmtVndShort(fc)} / {fmtVndShort(a.month.target)} · <b className={toneClass(a.month.forecastPct)}>{pctStr(a.month.forecastPct ?? (fc != null && a.month.target ? fc / a.month.target : null))}</b>{a.month.landing && ` · ${a.month.landing}`}</span>
                      {a.prevMonthGmv && fc != null ? <span className="block text-2xs text-[var(--text-faint)] tabular-nums">so cả tháng trước {signed(fc / a.prevMonthGmv - 1)}</span> : null}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{nextCamp ? <>{nextCamp.label}<span className={`block text-2xs font-bold ${toneClass(nextCamp.forecastPct)}`}>dự báo {pctStr(nextCamp.forecastPct)}</span></> : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{a.next.target > 0 ? <>{fmtVndShort(a.next.target)}<span className={`block text-2xs font-bold ${toneClass(nP)}`}>dự báo {pctStr(nP)}</span></> : "—"}</td>
                    <td className="py-2 text-2xs text-[var(--text)] min-w-48">{a.oneLine}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

// ---------- khối của một sàn ----------

interface WeeklyReportProps {
  platform: ReportPlatform;
  today: string;
  brands: Brand[];
  brandChannels: BrandChannel[];
  sessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  engineParams: EngineParams;
  currentRole: UserRole;
}

/** "Tuần sau" của kỳ đang xem: tuần ISO liền sau kỳ (chế độ tuần) hoặc tuần đang chạy (chế độ cả tháng), cắt theo tháng. */
function nextRange(mode: "week" | "mtd", to: string, today: string) {
  const anchor = mode === "week" ? addDays(to, 1) : today;
  const b = weeklyBounds("week", anchor, isoWeekStart);
  return { from: b.from, to: b.to };
}

export const WeeklyReport: React.FC<WeeklyReportProps> = ({ platform, today, brands, brandChannels, sessions, shiftSlots, engineParams, currentRole }) => {
  const { showToast } = useToast();
  const [period, setPeriod] = useWeeklyPeriod(today);
  const block = useContext(PlatformBlockContext);
  const bounds = useMemo(() => periodOf(period), [period]);
  const refs = useMemo(() => channelRefs(brands, brandChannels, [platform]), [brands, brandChannels, platform]);
  const { cards, loading } = useChannelCards({ month: bounds.month, today, refs, brandChannels, sessions, shiftSlots, engineParams, role: currentRole });
  const next = useMemo(() => nextRange(period.mode, bounds.to, today), [period.mode, bounds.to, today]);

  const rows: Row[] = useMemo(
    () =>
      cards
        .filter((c) => c.state !== "off")
        .map((card) => {
          const own = sessions.filter((s) => s.brandId === card.brandId && platformOf(s) === card.platform && !s.excludedFromReports);
          const w = buildWeeklyChannel({ card, sessions: own, from: bounds.from, to: bounds.to, today });
          return { w, a: analyzeWeek({ w, card, sessions: own, next }) };
        })
        .sort((a, b) => b.w.range.target - a.w.range.target || b.w.range.actual - a.w.range.actual),
    [cards, sessions, bounds, today, next]
  );
  const brandOf = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);

  const exportXlsx = () => {
    const num = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? "" : Math.round(v * 1000) / 1000);
    downloadSheetsAsXlsx(
      [
        { name: "Tong quan", rows: rows.map(({ w, a }) => ({ Account: w.name, "Sàn": w.platform, "Từ": w.from, "Đến": w.to, "Target tới nay": w.range.targetToDate, "Thực đạt": w.range.actual, "% target": num(w.range.targetToDate > 0 ? w.range.actual / w.range.targetToDate : null), "Cùng kỳ tháng trước": num(growthRow(a, "gmv")?.vals[0].v), "% so cùng kỳ": num(growthRow(a, "gmv")?.vals[0].change != null ? (growthRow(a, "gmv")!.vals[0].change as number) / 100 : null), "Kỳ liền trước": num(growthRow(a, "gmv")?.vals[1].v), "% so kỳ liền trước": num(growthRow(a, "gmv")?.vals[1].change != null ? (growthRow(a, "gmv")!.vals[1].change as number) / 100 : null), "Cả tháng trước": num(a.prevMonthGmv), "Năng suất so mức thường": num(a.productivity), "Giờ live": num(w.range.hours), "GMV/giờ": num(w.range.gmvPerHour), "Target tháng": a.month.target ?? "", "Run-rate tháng": num(a.month.runRate), "Dự báo cuối tháng": num(a.month.forecast?.p50 ?? a.month.keepPace), "Dự báo / target": num(a.month.forecastPct), "Target tuần sau": a.next.target, "Dự báo tuần sau": num(a.next.base), "Điểm chính": a.oneLine })) },
        { name: "Tang truong", rows: rows.flatMap(({ w, a }) => (a.growth ? a.growth.rows.map((m) => ({ Account: w.name, "Chỉ số": m.label, "Kỳ này": num(m.cur), ...Object.fromEntries(a.growth!.windows.flatMap((x, i) => [[x.label, num(m.vals[i].v)], [`% so ${x.label}`, num(m.vals[i].change)]])) })) : [])) },
        { name: "Highlight - cai thien", rows: rows.flatMap(({ w, a }) => [...a.highlights, ...a.improvements].map((f) => ({ Account: w.name, Loại: f.tone === "good" ? "Highlight" : "Cần cải thiện", "Kết luận": f.title, "Số": f.evidence, "Vì sao": f.reason ?? "", "Làm gì": f.action ?? "", "Tiền tác động": num(f.amount) }))) },
        { name: "Campaign", rows: rows.flatMap(({ w, a }) => a.campaigns.map((c) => ({ Account: w.name, "Đợt": c.label, "Trạng thái": STATUS_TEXT[c.status], Target: c.target, "Thực đạt": c.actual, "% target": num(c.pct), "Dự báo": num(c.forecast), "Dự báo / target": num(c.forecastPct), "Cần GMV/giờ": num(c.needPerHour), "Thường đạt GMV/giờ": num(c.usualPerHour), "Ca chưa host": c.noHost }))) },
        { name: "Key metrics 3 thang", rows: rows.flatMap(({ w, a }) => a.metrics.rows.flatMap((m) => a.metrics.groups.map((g, gi) => ({ Account: w.name, "Chỉ số": m.label, "Nhóm ngày": g.label, "Kỳ này": num(m.byGroup[gi].cur), ...Object.fromEntries(a.metrics.cols.flatMap((c, ci) => [[c.label, num(m.byGroup[gi].vals[ci].v)], [`% so ${c.label}`, num(m.byGroup[gi].vals[ci].change)]])) })))) },
        { name: "Tung ca", rows: rows.flatMap(({ w, a }) => a.sessions.map((r) => ({ Account: w.name, "Ngày": r.session.date, "Giờ": `${r.session.startTime?.slice(0, 5)}-${r.session.endTime?.slice(0, 5)}`, "Loại ngày": CAMP_DAY_BUCKET_LABEL[r.bucket], Host: r.session.hostName ?? "", Target: r.target, GMV: r.state === "done" ? r.agg.gmv : "", "% target": num(r.pct), "Giờ live": num(r.hours), "GMV/giờ so mức thường": num(r.ratio), "Đánh giá": r.verdict === "up" ? "Phát huy" : r.verdict === "down" ? "Cần lưu ý" : r.verdict === "nodata" ? "Thiếu số" : "", "Lý do": r.reason ?? "", "Gợi ý": r.action ?? "" }))) },
        { name: "Tuan sau", rows: rows.flatMap(({ w, a }) => a.next.byDay.map((d) => ({ Account: w.name, "Ngày": d.date, "Loại ngày": CAMP_DAY_BUCKET_LABEL[d.bucket], "Số ca": d.slots, Target: d.target, "Dự báo mức thường": num(d.base), "Ca chưa host": d.noHost }))) }
      ],
      `BaoCaoTuan_${platform}_${bounds.from}_${bounds.to}.xlsx`
    ).catch((e) => showToast(xlsxFailText(e)));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CalendarRange}
        title="Báo Cáo Tuần"
        description={<>Từ tổng quan các account tới từng ca: kỳ này đạt gì, run-rate tháng và campaign, key metrics, điểm phát huy / cần cải thiện kèm lý do, dự báo tuần sau. Mọi so sánh là so <b>mức thường = trung bình 3 tháng trước, cùng loại ngày</b> như Report Tháng.</>}
        actions={
          <button onClick={exportXlsx} disabled={rows.length === 0} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40">
            <Download className="w-3.5 h-3.5" /> Tải Excel
          </button>
        }
      />
      {(!block || block.first) && <WeeklyPeriodBar value={period} today={today} onChange={setPeriod} />}
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-[var(--text-muted)]"><Loader2 className="w-4 h-4 animate-spin" /> Đang tải kế hoạch tháng…</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--text-muted)]">Không có kênh {platform} nào có ca hoặc kế hoạch trong tháng này.</p>
      ) : (
        <>
          <SectionNav />
          <OverviewBlock rows={rows} />
          {rows.map((row) => <ChannelSection key={row.w.key} row={row} brand={brandOf.get(row.w.brandId)} />)}
        </>
      )}
    </div>
  );
};
