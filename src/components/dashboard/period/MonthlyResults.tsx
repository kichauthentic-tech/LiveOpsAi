import React, { useMemo } from "react";
import type { Brand, LiveSession, ShiftSlot } from "../../../types";
import type { MonthResult } from "../../../lib/performance/monthlyResults";
import { prevMonthOf } from "../../../lib/performance/ceoBrief";
import type { ReportPlatform } from "../../../lib/reportPlatform";
import { BrandLogo } from "../../ui/BrandLogo";
import { PlatformChip } from "../../common/PlatformChip";
import { InfoDot } from "../../common/InfoDot";
import { TONE_VAR, toneOfPct } from "../../runrate/parts";
import { Card, money, pct } from "../shared";
import { channelRefs, type ChannelRef } from "../useChannelCards";
import { resultKey, useMonthlyResults } from "../useMonthlyResults";
import { InsightNote } from "../DashboardNotes";
import type { BrandChannel } from "../../../types";

// Trang "Qua các tháng" của Dashboard (yêu cầu 19/12/2026): % KPI thực đạt của từng account qua từng tháng, mỗi sàn một bảng
// (không cộng chéo sàn). % = GMV thực đạt ÷ target cả tháng của Kế Hoạch Tháng đã chốt — cùng số với cột "Kết quả tháng" ở
// "Tất cả account". Tháng đang chạy hiện run-rate tới nay (đạt ÷ target tới nay) vì % cả tháng chưa hết nên chưa so được.

const FIRST_MONTH = "2026-06";
const MAX_MONTHS = 6;
const tMonth = (m: string) => `T${Number(m.slice(5))}`;

export const MonthlyResults: React.FC<{
  platforms: ReportPlatform[];
  brands: Brand[];
  brandChannels: BrandChannel[];
  sessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  today: string;
  onOpen: (brandId: string, platform: ReportPlatform) => void;
}> = ({ platforms, brands, brandChannels, sessions, shiftSlots, today, onOpen }) => {
  const cur = today.slice(0, 7);
  const months = useMemo(() => {
    const out = [cur];
    while (out.length < MAX_MONTHS && prevMonthOf(out[out.length - 1]) >= FIRST_MONTH) out.push(prevMonthOf(out[out.length - 1]));
    return out.reverse();
  }, [cur]);
  const refs = useMemo(() => channelRefs(brands, brandChannels, platforms), [brands, brandChannels, platforms]);
  const { results, loading } = useMonthlyResults({ months, today, refs, sessions, shiftSlots });

  if (loading) return <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--text-muted)]">Đang dựng KPI các tháng…</div>;

  return (
    <div className="space-y-5">
      {platforms.map((p) => <PlatformTable key={p} platform={p} refs={refs.filter((r) => r.platform === p)} months={months} cur={cur} results={results} brands={brands} onOpen={onOpen} />)}
      <p className="px-1 text-2xs text-[var(--text-faint)]">
        % = GMV thực đạt ÷ target cả tháng của Kế Hoạch Tháng đã chốt. Màu theo ngưỡng chung của app: từ 95% xanh, 85–95% vàng, dưới 85% đỏ. Dấu "—" = tháng đó không có kế hoạch chốt (không có target để so).
      </p>
    </div>
  );
};

const PlatformTable: React.FC<{
  platform: ReportPlatform;
  refs: ChannelRef[];
  months: string[];
  cur: string;
  results: Map<string, MonthResult>;
  brands: Brand[];
  onOpen: (brandId: string, platform: ReportPlatform) => void;
}> = ({ platform, refs, months, cur, results, brands, onOpen }) => {
  const get = (r: ChannelRef, m: string) => results.get(resultKey(r.brand.id, r.platform, m));
  // Bỏ kênh chưa từng có kế hoạch chốt trong các tháng hiện ra, và tháng nào không kênh nào có số.
  const rows = refs.filter((r) => months.some((m) => get(r, m)?.target != null));
  const shownMonths = months.filter((m) => rows.some((r) => get(r, m)?.target != null));
  if (rows.length === 0) return null;
  const grid = { gridTemplateColumns: `minmax(130px,1.1fr) repeat(${shownMonths.length}, minmax(96px,1fr))` };
  const brandOf = new Map(brands.map((b) => [b.id, b]));

  // Cả sàn: Σ đạt ÷ Σ target của các kênh có target trong tháng đó.
  const total = (m: string) => {
    const xs = rows.map((r) => get(r, m)).filter((x): x is MonthResult => !!x && x.target != null);
    const t = xs.reduce((a, x) => a + (x.target ?? 0), 0), a = xs.reduce((s, x) => s + x.actual, 0);
    const td = xs.reduce((s, x) => s + x.targetToDate, 0);
    return { target: t, actual: a, targetToDate: td, pct: t > 0 ? a / t : null, runRate: td > 0 ? a / td : null, running: m === cur };
  };

  return (
    <Card className="!p-5 rounded-3xl shadow-sm overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2.5"><PlatformChip platform={platform} /><span className="text-sm font-bold text-[var(--text)]">% KPI thực đạt mỗi tháng</span></div>
        <span className="text-2xs font-semibold text-[var(--text-faint)] tabular-nums">{rows.length} account · {shownMonths.length} tháng</span>
      </div>
      <div className="min-w-[560px] space-y-2">
        <div className="grid gap-3 px-3 text-2xs font-semibold text-[var(--text-faint)]" style={grid}>
          <span>Account</span>
          {shownMonths.map((m) => (
            <span key={m} className="text-center">{tMonth(m)}{m === cur && " · tới nay"}{m === cur && <InfoDot>Tháng đang chạy: hiện run-rate tới nay (đạt ÷ target tới nay), chưa phải kết quả cả tháng.</InfoDot>}</span>
          ))}
        </div>
        {rows.map((r) => {
          const b = brandOf.get(r.brand.id);
          return (
            <button key={r.brand.id} type="button" onClick={() => onOpen(r.brand.id, r.platform)} className="w-full grid gap-3 items-center px-3 py-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] hover:shadow-sm transition-all text-left" style={grid}>
              <span className="flex items-center gap-2.5 min-w-0">{b ? <BrandLogo brand={b} size="sm" /> : null}<b className="text-sm font-bold text-[var(--text)] truncate">{r.brand.name}</b></span>
              {shownMonths.map((m) => <Cell key={m} x={get(r, m)} running={m === cur} />)}
            </button>
          );
        })}
        {rows.length > 1 && (
          <div className="grid gap-3 items-center px-3 pt-3 mt-1 border-t border-[var(--border)]" style={grid}>
            <b className="text-xs font-extrabold text-[var(--text-muted)]">Cả sàn {platform}</b>
            {shownMonths.map((m) => { const t = total(m); return <Cell key={m} x={{ month: m, state: t.running ? "running" : "closed", target: t.target, actual: t.actual, pct: t.pct, targetToDate: t.targetToDate, runRate: t.runRate }} running={t.running} total />; })}
          </div>
        )}
      </div>
      <InsightNote noteKey={`hist:${platform}`} label={`KPI qua các tháng ${platform}`} className="mt-3" />
    </Card>
  );
};

const Cell: React.FC<{ x: MonthResult | undefined; running: boolean; total?: boolean }> = ({ x, running, total }) => {
  if (!x || x.target == null || x.pct == null) return <span className="text-center text-sm text-[var(--text-faint)]">—</span>;
  const v = running ? x.runRate : x.pct;
  const tone = toneOfPct(v);
  const color = TONE_VAR[tone];
  return (
    <span
      className="block min-w-0 rounded-xl px-2.5 py-2 border"
      style={{
        borderColor: `color-mix(in srgb, ${color} 28%, var(--border))`,
        background: `color-mix(in srgb, ${color} ${total ? 12 : 8}%, var(--surface-base))`
      }}
      title={running ? `Run-rate tới nay · đạt ${money(x.actual)} / target tới nay ${money(x.targetToDate)} · mới ${pct(x.pct)} target cả tháng ${money(x.target)}` : `Kết quả tháng · đạt ${money(x.actual)} / target ${money(x.target)}`}
    >
      <b className={`block text-center font-black tabular-nums leading-none ${total ? "text-base" : "text-lg"}`} style={{ color }}>{pct(v)}</b>
      <span className="block text-center text-2xs text-[var(--text-muted)] tabular-nums truncate mt-1">{money(x.actual)} / {money(running ? x.targetToDate : x.target)}</span>
    </span>
  );
};
