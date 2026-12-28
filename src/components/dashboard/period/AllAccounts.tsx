import React, { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import type { Brand, LiveSession } from "../../../types";
import type { ChannelCard } from "../../../lib/performance/channelCard";
import { platformPace } from "../../../lib/performance/accountOverview";
import { lastDayOf, targetBridge, type LastDay, type TargetBridge } from "../../../lib/performance/targetBridge";
import { monthEndOf } from "../../../lib/performance/ceoBrief";
import type { ResolvedPeriod } from "../../../lib/performance/periodCompare";
import { platformOf, type ReportPlatform } from "../../../lib/reportPlatform";
import { platformText } from "../../../lib/metricGlossary";
import { BrandLogo } from "../../ui/BrandLogo";
import { PlatformChip } from "../../common/PlatformChip";
import { InfoDot } from "../../common/InfoDot";
import { TONE_VAR, toneOfPct } from "../../runrate/parts";
import { Card, chartColor, ddmm, money, pct } from "../shared";
import { BridgeLines, DifficultyCell } from "./bridgeParts";
import { CumChart } from "./periodCharts";
import { InsightNote } from "../DashboardNotes";

// Trang "Tất cả account" của Dashboard (đề xuất 06/12/2026, user chốt — thay hai tab Tổng quan account + Toàn sàn): dải số theo sàn
// (mỗi sàn tính riêng, không cộng chéo), bảng một dòng mỗi kênh brand × sàn, rồi luỹ kế các brand theo sàn. Mỗi cột trả lời một câu:
// đang ở đâu so với target tới nay · cuối tháng về đâu · đang thiếu vì đâu (ai xử lý) · target có cao hơn sức bán không · ngày gần nhất.
// Số đọc từ thẻ kênh (useChannelCards) + targetBridge; không có câu "hành động đề xuất" (Dashboard chỉ số, luật 25/10).

interface Row {
  card: ChannelCard;
  bridge: TargetBridge | null;
  last: LastDay | null;
  rank: number;
}

const COLS = "xl:grid-cols-[150px_minmax(0,.9fr)_minmax(0,.8fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,.9fr)_16px] 2xl:grid-cols-[150px_minmax(0,.9fr)_minmax(0,.8fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,.9fr)_minmax(0,1fr)_96px_16px]";

export const AllAccounts: React.FC<{
  cards: ChannelCard[];
  platforms: ReportPlatform[];
  brands: Brand[];
  sessions: LiveSession[];
  loading: boolean;
  month: string;
  today: string;
  periodOf: (p: ReportPlatform) => ResolvedPeriod;
  onOpen: (brandId: string, platform: ReportPlatform) => void;
}> = ({ cards, platforms, brands, sessions, loading, month, today, periodOf, onOpen }) => {
  const closed = today > monthEndOf(`${month}-01`);
  const rows: Row[] = useMemo(
    () =>
      cards
        .map((card): Row => {
          const ch = sessions.filter((s) => s.brandId === card.brandId && platformOf(s) === card.platform);
          const ok = card.rr && card.report && card.report.asOf;
          const rr = card.pace?.runRate ?? null;
          return {
            card,
            bridge: ok ? targetBridge(card.rr!, card.report!, ch) : null,
            last: card.report ? lastDayOf(card.report, ch) : null,
            rank: card.state === "off" ? 9 : rr == null ? 5 : rr
          };
        })
        .sort((a, b) => a.rank - b.rank),
    [cards, sessions]
  );
  const brandOf = new Map(brands.map((b) => [b.id, b]));

  return (
    <div className="space-y-5">
      <div className="grid gap-3 lg:grid-cols-2 items-start">
        {platforms.map((p) => <PlatformStrip key={p} platform={p} cards={cards.filter((c) => c.platform === p)} closed={closed} />)}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--text-muted)]">Đang dựng số từng account…</div>
      ) : (
        <div className="space-y-2">
          <div className={`hidden xl:grid ${COLS} gap-4 px-4 text-2xs font-semibold text-[var(--text-faint)] items-end`}>
            <span>Account</span>
            <Head info="Đã đạt ÷ target của các ca tới ngày có số liệu (cùng số với đồng hồ RUN-RATE ở trang Account).">Run-rate tới nay</Head>
            <Head info={closed ? "Đã đạt cả tháng ÷ target tháng." : "Dự báo của thẻ kênh: thực đạt + các ca còn trong lịch theo GMV/giờ gần đây."}>{closed ? "Kết quả tháng" : "Dự báo cuối tháng"}</Head>
            <Head info="Các phần cộng đúng bằng số đang thiếu so với target tới nay. Dòng đậm = phần thiếu lớn nhất. Số xanh (+) = phần đó đang bù lại. Rê chuột vào từng dòng để xem ai xử lý.">Nguyên nhân hụt target</Head>
            <Head info="GMV/giờ target cần trên cả lịch tháng so với GMV/giờ thực tế 28 ngày trước ngày 1 (ngày Campaign: 56 ngày). Biết ngay từ ngày chốt kế hoạch.">Target so với năng suất</Head>
            <span>Ngày gần nhất có số liệu</span>
            <span className="hidden 2xl:block">Giờ live</span>
            <span className="hidden 2xl:block">Xu hướng 5 tháng</span>
            <span />
          </div>
          {rows.map((r) => <AccountLine key={r.card.key} r={r} brand={brandOf.get(r.card.brandId)} closed={closed} onOpen={onOpen} />)}
          {rows.length === 0 && <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--text-muted)]">Chưa có kênh nào. Thêm kênh cho brand ở CRM.</div>}
          <InsightNote noteKey="all:table" label="các account" />
        </div>
      )}

      {!loading && platforms.map((p) => {
        const cs = cards.filter((c) => c.platform === p && c.state !== "off");
        const ids = new Set(cs.map((c) => c.brandId));
        const xs = sessions.filter((s) => platformOf(s) === p && ids.has(s.brandId));
        return cs.length ? <div key={p} className="space-y-2"><CumChart sessions={xs} P={periodOf(p)} cards={cs} title={`${platformText("GMV", p)} luỹ kế · các brand ${p}`} /><InsightNote noteKey={`all:cum:${p}`} label={`luỹ kế ${p}`} /></div> : null;
      })}
    </div>
  );
};

const Head: React.FC<{ info: string; children: React.ReactNode }> = ({ info, children }) => (
  <span className="inline-flex items-center gap-1">{children}<InfoDot>{info}</InfoDot></span>
);
const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className="xl:hidden block text-2xs font-semibold text-[var(--text-faint)] mb-0.5">{children}</span>;

const PlatformStrip: React.FC<{ platform: ReportPlatform; cards: ChannelCard[]; closed: boolean }> = ({ platform, cards, closed }) => {
  const sp = platformPace(cards);
  const withRr = cards.filter((c) => c.state !== "off" && c.pace?.runRate != null);
  const below = withRr.filter((c) => (c.pace!.runRate ?? 0) < 0.85).length;
  const rr = sp.targetToDate > 0 ? sp.actual / sp.targetToDate : null;
  const tile = (label: string, value: React.ReactNode, hint: React.ReactNode, color?: string) => (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-base)] px-3 py-2.5 min-w-0">
      <p className="text-2xs text-[var(--text-faint)] truncate">{label}</p>
      <p className="text-lg font-black tabular-nums leading-tight truncate" style={{ color: color ?? "var(--text)" }}>{value}</p>
      <p className="text-2xs text-[var(--text-faint)] truncate tabular-nums">{hint}</p>
    </div>
  );
  return (
    <Card className="!p-4">
      <PlatformChip platform={platform} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2.5">
        {tile("Đã đạt", money(sp.actual), sp.target ? `target ${money(sp.target)} · ${pct(sp.actual / sp.target)}` : "chưa có target")}
        {tile("Run-rate", pct(rr), sp.targetToDate > 0 ? `target tới nay ${money(sp.targetToDate)}` : "chưa có kế hoạch chốt", TONE_VAR[toneOfPct(rr)])}
        {closed ? tile("Kết quả tháng", sp.target ? pct(sp.actual / sp.target) : "—", "đã đạt ÷ target tháng") : tile("Dự báo cuối tháng", sp.target ? `~${money(sp.forecast)}` : "—", sp.target ? `${pct(sp.forecast / sp.target)} target` : "chưa có target")}
        {tile("Account dưới 85%", withRr.length ? `${below}/${withRr.length}` : "—", "theo run-rate", below > 0 ? "var(--danger)" : undefined)}
      </div>
      <InsightNote noteKey={`all:strip:${platform}`} label={`tổng ${platform}`} className="mt-3" />
    </Card>
  );
};

const AccountLine: React.FC<{ r: Row; brand: Brand | undefined; closed: boolean; onOpen: (brandId: string, platform: ReportPlatform) => void }> = ({ r, brand, closed, onOpen }) => {
  const c = r.card;
  const rr = c.pace?.runRate ?? null;
  const tone = c.state === "off" ? "none" : toneOfPct(rr);
  const off = c.state === "off";
  const noPlan = !off && !c.pace;
  const fc = c.forecast?.p50 ?? null;
  const h = c.commitment;
  return (
    <button type="button" onClick={() => onOpen(c.brandId, c.platform)}
      className={`w-full text-left rounded-2xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]/40 grid gap-x-4 gap-y-3 p-4 grid-cols-2 md:grid-cols-3 ${COLS} xl:items-center ${off ? "opacity-60" : ""}`}
      style={{ borderLeft: `3px solid ${TONE_VAR[tone]}` }}>
      <div className="flex items-center gap-2.5 min-w-0 col-span-2 md:col-span-3 xl:col-span-1">
        {brand ? <BrandLogo brand={brand} size="md" /> : null}
        <div className="min-w-0"><b className="block text-sm text-[var(--text)] truncate">{c.brandName}</b><PlatformChip platform={c.platform} className="mt-0.5" /></div>
      </div>

      <div className="min-w-0">
        <Label>Run-rate tới nay</Label>
        {off ? <span className="text-xs text-[var(--text-faint)]">không vận hành tháng này</span>
          : noPlan ? <span className="text-xs text-amber-300 font-bold">{c.planStatus === "draft" ? "Kế hoạch chưa chốt" : "Chưa lập kế hoạch"}</span>
          : <>
            <b className="block text-xl font-black tabular-nums leading-none" style={{ color: TONE_VAR[tone] }}>{pct(rr)}</b>
            <span className="relative block h-1.5 my-1.5 rounded-full bg-[var(--surface-base)]">
              <i className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${rr == null ? 0 : Math.min(100, (rr / 1.2) * 100)}%`, background: TONE_VAR[tone] }} />
              <b className="absolute -top-0.5 -bottom-0.5 w-px bg-[var(--text-muted)]" style={{ left: `${100 / 1.2}%` }} />
            </span>
            <span className="block text-2xs text-[var(--text-faint)] tabular-nums">đạt <b className="text-[var(--text-muted)]">{money(c.pace!.actual)}</b> / cần {money(c.pace!.targetToDate)}</span>
          </>}
      </div>

      <div className="min-w-0">
        <Label>{closed ? "Kết quả tháng" : "Dự báo cuối tháng"}</Label>
        {!c.target ? <span className="text-xs text-[var(--text-faint)]">{off ? "—" : "chưa có target"}</span>
          : closed ? <><b className="block text-[15px] font-black tabular-nums">{pct((c.pace?.actual ?? c.monthActual) / c.target)}</b><span className="block text-2xs text-[var(--text-faint)] tabular-nums">{money(c.pace?.actual ?? c.monthActual)} / target {money(c.target)}</span></>
          : fc != null ? <><b className="block text-[15px] font-black tabular-nums">~{money(fc)}</b><span className="block text-2xs text-[var(--text-faint)] tabular-nums">= {pct(fc / c.target)} target {money(c.target)}</span></>
          : <><b className="block text-[15px] text-[var(--text-muted)]">—</b><span className="block text-2xs text-[var(--text-faint)]">{c.newChannel ? "kênh mới, chưa dự báo" : "chưa đủ số liệu để dự báo"}</span></>}
      </div>

      <div className="min-w-0 col-span-2 md:col-span-1">
        <Label>Nguyên nhân hụt target</Label>
        {off || noPlan ? <span className="text-xs text-[var(--text-faint)]">—</span> : <BridgeLines b={r.bridge} />}
      </div>

      <div className="min-w-0">
        <Label>Target so với năng suất</Label>
        {off || noPlan ? <span className="text-xs text-[var(--text-faint)]">—</span> : <DifficultyCell b={r.bridge} />}
      </div>

      <div className="min-w-0">
        <Label>Ngày gần nhất có số liệu</Label>
        {r.last ? <>
          <b className="block text-[15px] font-black tabular-nums">{money(r.last.gmv)}</b>
          <span className="block text-2xs text-[var(--text-faint)] tabular-nums">{ddmm(r.last.date)} · {r.last.shifts} ca{r.last.target > 0 ? ` · đạt ${pct(r.last.gmv / r.last.target)} target ngày` : ""}</span>
        </> : <span className="text-xs text-[var(--text-faint)]">chưa có ca có số liệu</span>}
      </div>

      <div className="min-w-0 hidden 2xl:block">
        {h ? <>
          <span className="relative block h-2 rounded-full bg-[var(--surface-base)] border border-[var(--border)] overflow-hidden">
            <i className="absolute inset-y-0 left-0 bg-[var(--text)] opacity-55" style={{ width: `${Math.min(100, (h.deliveredHours / h.committedHours) * 100)}%` }} />
            <i className="absolute inset-y-0 bg-[var(--text)] opacity-20" style={{ left: `${Math.min(100, (h.deliveredHours / h.committedHours) * 100)}%`, width: `${Math.max(0, Math.min(100 - (h.deliveredHours / h.committedHours) * 100, (h.scheduledHours / h.committedHours) * 100))}%` }} />
          </span>
          <span className="block text-2xs text-[var(--text-faint)] tabular-nums mt-1">{Math.round(h.deliveredHours)}h đã live + {Math.round(h.scheduledHours)}h đã xếp / {Math.round(h.committedHours)}h cam kết</span>
        </> : <span className="text-2xs text-[var(--text-faint)]">không có cam kết giờ</span>}
      </div>

      <div className="min-w-0 hidden 2xl:block"><Spark values={c.trend.map((t) => t.gmvPerHour)} color={chartColor(c.brandName)} /></div>

      <ChevronRight className="hidden xl:block w-4 h-4 text-[var(--text-faint)]" aria-hidden="true" />
    </button>
  );
};

const Spark: React.FC<{ values: (number | null)[]; color: string }> = ({ values, color }) => {
  const xs = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (xs.length < 2) return <span className="text-2xs text-[var(--text-faint)]">chưa đủ tháng</span>;
  const W = 96, H = 30, max = Math.max(...xs.map((p) => p[1])), min = Math.min(...xs.map((p) => p[1]));
  const X = (i: number) => (i / Math.max(1, values.length - 1)) * (W - 6) + 3, Y = (v: number) => H - 4 - ((v - min) / Math.max(1, max - min)) * (H - 8);
  const last = xs[xs.length - 1];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`GMV/giờ gần nhất ${money(last[1])}`}>
      <polyline fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" points={xs.map(([i, v]) => `${X(i)},${Y(v)}`).join(" ")} />
      <circle cx={X(last[0])} cy={Y(last[1])} r={2.5} fill={color} />
    </svg>
  );
};
