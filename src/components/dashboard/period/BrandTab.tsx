import { platformText } from "../../../lib/metricGlossary";
import React, { useMemo, useState } from "react";
import { AlertTriangle, BarChart3, CalendarDays, Clapperboard, Megaphone, RotateCcw, Send } from "lucide-react";
import type { Brand, LiveSession } from "../../../types";
import type { CampDayBucket } from "../../../lib/campaignDays";
import { resolveCampBucketType } from "../../../lib/campaignDays";
import { lensScope, waveRows, weekRows, type Lens, type LensPick, type LensRow, type LensScope } from "../../../lib/performance/brandLens";
import { ranIn, type ResolvedPeriod } from "../../../lib/performance/periodCompare";
import { isCountable, sessionHours } from "../../../lib/performance/hostPerformance";
import { profileOf, type MetricDefView } from "../../../lib/platforms/profiles";
import { estimateFunnelCv, MIN_COMPARE_SESSIONS, WAVE_NAME, type FunnelView } from "../../../lib/performance/channelHealth";
import { LiveFunnel } from "../LiveFunnel";
import type { ReportPlatform } from "../../../lib/reportPlatform";
import { BrandLogo } from "../../ui/BrandLogo";
import { PlatformChip } from "../../common/PlatformChip";
import { CardPill, TONE_FILL } from "../ChannelCardView";
import { LANDING_LABEL } from "../../../lib/performance/forecastCone";
import { InsightNote } from "../DashboardNotes";
import { Card, chartColor, ddmm, money, pct, WEEKDAY, weekdayIdx } from "../shared";
import { CumulativeChart, CumulativeLegend, DayBars, DayBarsLegend, RunRateGauge, TONE_VAR, toneOfPct } from "../../runrate/parts";
import { SHIFT_STATE_LABEL } from "../../../lib/performance/runRateUpdate";
import type { AccountVM } from "../../runrate/types";
import { CampTable, CumChart } from "./periodCharts";
import { SlotTable } from "./SlotTable";
import { useBrandFiles } from "./useBrandFiles";
import { ForecastHistory, SlotSuggestions, TreeSection } from "./brandExtras";
import type { ForecastSnapshot } from "../../../lib/db/forecastSnapshots";
import { BulletinComposer } from "../../brand-workspace/BulletinComposer";
import { BlockHead, rangeLabel, TD, Table } from "./ui";

// Trang "Account" của Dashboard (tab Brand cũ, demo duyệt 22/10/2026; gọn lại theo đề xuất 06/12/2026 user chốt). Từ trên xuống:
//   ① đồng hồ RUN-RATE + 4 ô (giữ bố cục 22/10) · ② 4 nút xem Tháng · Đợt campaign · Ngày · Ca (lib/performance/brandLens.ts) — "Dự báo qua từng ngày"
//   là nút bật trong nút Tháng, "So theo loại ngày" nằm ở nút Đợt · ③ Năng suất = Key Metrics + Phễu LIVE + Phân rã GMV/giờ trong MỘT
//   khối · ④ Khung giờ + Đề xuất tối ưu. Host / trợ live đã chuyển sang màn Review Đội Live. Tháng đã qua có kế hoạch chốt vẫn xem
//   đủ như tháng đang chạy (trừ bản tin); không có kế hoạch thì chỉ còn luỹ kế + so theo loại ngày. Số = thẻ kênh.

const LENSES: { id: Lens; label: string; icon: React.ReactNode }[] = [
  { id: "month", label: "Tháng", icon: <CalendarDays className="w-4 h-4" /> },
  { id: "wave", label: "Đợt campaign", icon: <Megaphone className="w-4 h-4" /> },
  { id: "day", label: "Ngày", icon: <BarChart3 className="w-4 h-4" /> },
  { id: "shift", label: "Ca", icon: <Clapperboard className="w-4 h-4" /> }
];

export const BrandTab: React.FC<{
  brand: Brand;
  brands: Brand[];
  onPickBrand: (id: string) => void;
  platform: ReportPlatform;
  period: ResolvedPeriod;
  platSessions: LiveSession[];
  vm: AccountVM | null;
  today: string;
  onOpenMonthPlan: (brandId: string, platform: ReportPlatform) => void;
  onNavigate: (tab: string) => void;
  /** Sổ dự báo của kênh (0163) — biểu đồ dự báo qua từng ngày. */
  ledger?: ForecastSnapshot[];
  /** Mở từ workspace brand: một brand, không có hàng chọn brand. */
  locked?: boolean;
}> = ({ brand, brands, onPickBrand, platform, period: P, platSessions, vm, today, onOpenMonthPlan, onNavigate, locked, ledger }) => {
  const sessions = useMemo(() => platSessions.filter((s) => s.brandId === brand.id), [platSessions, brand.id]);
  const card = vm?.card ?? null;
  const r = vm?.report ?? null;
  const live = !!r && r.asOf != null;
  const isCur = card ? card.month === today.slice(0, 7) : P.isCurrentMonth;
  const [showFc, setShowFc] = useState(false);
  const [pick, setPick] = useState<LensPick>({ lens: "month", week: null, wave: "dday", day: null, shiftId: null });
  const [analysisTab, setAnalysisTab] = useState<"metrics" | "tree" | "slots">("metrics");
  const lens: Lens = live ? pick.lens : "month";
  const hasTree = live && lens === "month" && !!card;
  const hasSlots = lens === "month" || lens === "wave";
  const activeAnalysisTab: "metrics" | "tree" | "slots" =
    analysisTab === "tree" && !hasTree ? "metrics" : analysisTab === "slots" && !hasSlots ? "metrics" : analysisTab;
  const isFilteredScope = live && (lens !== "month" || pick.week != null);
  const resetScope = () => setPick({ lens: "month", week: null, wave: "dday", day: null, shiftId: null });
  const files = useBrandFiles(brand.id, platform, P.end.slice(0, 7));
  const weeks = useMemo(() => (r ? weekRows(r) : null), [r]);
  const waves = useMemo(() => (r ? waveRows(r) : null), [r]);
  const bucketOf = useMemo(() => card?.bucketOf ?? ((d: string) => resolveCampBucketType(d, platform)), [card, platform]);

  // Phạm vi Key Metrics / đội live / khung giờ.
  const ran = useMemo(() => sessions.filter((s) => s.status === "Completed"), [sessions]);
  const scope: LensScope = useMemo(() => {
    if (live && r?.asOf && weeks) {
      const wave = waves?.rows.some((w) => w.bucket === pick.wave) ? pick.wave : (waves?.rows[0]?.bucket ?? "daily");
      return lensScope({ sessions: ran, month: r.month, asOf: r.asOf, pick: { ...pick, wave }, bucketOf, weeks: weeks.rows });
    }
    return { by: "Kỳ ở thanh trên", label: rangeLabel(P.start, P.end), baseLabel: P.noBase ? "—" : rangeLabel(P.prevStart, P.prevEnd), cur: ranIn(sessions, P.start, P.end), base: P.noBase ? [] : ranIn(sessions, P.prevStart, P.prevEnd), unit: null };
  }, [live, r, weeks, waves, pick, ran, bucketOf, P, sessions]);

  const nk = `acc:${brand.id}:${platform}`;
  const set = (p: Partial<LensPick>) => setPick((x) => ({ ...x, ...p }));
  const slotScope = { cur: scope.cur, prev: scope.base.length || P.noBase ? scope.base : null, label: scope.label, prevLabel: scope.baseLabel };

  return (
    <div className="space-y-5">
      {!locked && <div className="flex flex-wrap items-center gap-2">
        {brands.map((b) => (
          <button key={b.id} type="button" aria-pressed={b.id === brand.id} onClick={() => onPickBrand(b.id)} className={`px-3 py-1.5 rounded-xl text-sm font-bold min-h-[34px] border ${b.id === brand.id ? "seg-on border-transparent" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}>{b.name}</button>
        ))}
      </div>}

      {r || isCur ? (
        <>
          {r ? <RunRateHead vm={vm!} isCur={isCur} onNavigate={onNavigate} /> : <NoPlan vm={vm} brand={brand} platform={platform} onOpenMonthPlan={onOpenMonthPlan} />}
          <InsightNote noteKey={`${nk}:head`} label="tiến độ & dự báo" />
        </>
      ) : (
        <>
          <CumChart sessions={sessions} P={P} cards={[]} title={`${platformText("GMV", platform)} · ${brand.name} ${platform}`} />
          <CampTable platform={platform} sessions={sessions} P={P} />
        </>
      )}

      {live && r && weeks && waves && (
        <>
          <div role="tablist" aria-label="Xem theo" className="flex gap-1 p-1 rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-x-auto">
            {LENSES.map((l) => (
              <button key={l.id} type="button" role="tab" aria-selected={lens === l.id} onClick={() => set({ lens: l.id })}
                className={`flex-1 min-w-[88px] inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap min-h-[44px] transition-colors ${lens === l.id ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]/40"}`}>
                {l.icon}{l.label}
              </button>
            ))}
          </div>
          {lens === "month" && (
            <Card>
              <BlockHead
                nav="Luỹ kế"
                title="Đã đạt so với target, luỹ kế theo ngày"
                sub={`Nét liền dừng ở ngày có dữ liệu cuối (${ddmm(r.asOf!)})`}
                info="Target tuần = target các ca đã xếp, cộng phần target tháng chưa xếp vào ca (chia theo tỷ lệ), nên các tuần cộng lại đúng bằng dòng cả tháng. Key Metrics của một tuần so với cùng ngày tháng trước."
                right={isCur && ledger && card ? <button type="button" aria-pressed={showFc} onClick={() => setShowFc((x) => !x)} className={`text-xs font-bold px-3 py-1.5 rounded-lg border min-h-[30px] ${showFc ? "seg-on border-transparent" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}>Dự báo qua từng ngày</button> : undefined}
              />
              <CumulativeChart r={r} color={chartColor(brand.name)} showPace={false} forecastEnd={card?.forecast?.p50 ?? null} />
              <CumulativeLegend color={chartColor(brand.name)} showPace={false} forecast={card?.forecast != null} />
              <RowsTable kind="Tuần" rows={weeks.rows} total={weeks.total} selected={pick.week ?? ""} onPick={(id) => set({ week: id && id !== pick.week ? id : null })} card={card} lastHead="Target cả kỳ"
                foot="Bấm một tuần để xem Key Metrics của tuần đó." />
            </Card>
          )}
          {lens === "month" && showFc && isCur && card && ledger && <ForecastHistory card={card} rows={ledger} />}
          {lens === "wave" && (
            <Card>
              <BlockHead title="Theo loại ngày Campaign" sub={`Tính đến ngày có dữ liệu cuối (${ddmm(r.asOf!)})`} info="Bấm một dòng: Key Metrics và nhân sự live bên dưới đổi theo loại ngày đó." />
              <RowsTable kind="Loại ngày" rows={waves.rows} total={waves.total} selected={scope.wave ?? ""} onPick={(id) => id && set({ wave: id as CampDayBucket })} card={card} lastHead="Target còn lại" remaining totalClickable={false} wholePeriod />
            </Card>
          )}
          {lens === "wave" && <CampTable platform={platform} sessions={sessions} P={P} />}
          {lens === "day" && (
            <Card>
              <BlockHead title="Từng ngày" sub="Cột = đã đạt · vạch = target ngày" info="Bấm một ngày: Key Metrics bên dưới đổi theo ngày đó."
                right={<button type="button" onClick={() => set({ lens: "shift" })} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] min-h-[30px]">Xem các ca ngày {ddmm(pick.day ?? r.asOf!)} →</button>} />
              <DayBars r={r} color={chartColor(brand.name)} pickDay={pick.day ?? r.asOf} onPick={(d) => set({ day: d, shiftId: null })} />
              <DayBarsLegend />
            </Card>
          )}
          {lens === "shift" && <ShiftPicker r={r} day={pick.day ?? r.asOf!} shiftId={pick.shiftId} sessions={ran} onDay={(d) => set({ day: d, shiftId: null })} onShift={(id) => set({ shiftId: id })} />}
          <InsightNote noteKey={`${nk}:lens:${lens}`} label={`tiến độ · ${LENSES.find((l) => l.id === lens)?.label ?? ""}`.replace(/ · $/, "")} />
        </>
      )}

      {isFilteredScope && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3.5 py-2 text-xs">
          <span className="text-[var(--text)]">
            Đang lọc phân tích theo <b className="text-[var(--accent-text)]">{scope.by.toLowerCase().includes(scope.label.toLowerCase()) ? scope.by : `${scope.by} · ${scope.label}`}</b>
            <span className="text-[var(--text-muted)]"> (so với {scope.baseLabel})</span>
          </span>
          <button
            type="button"
            onClick={resetScope}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-xs text-[var(--accent-text)] hover:bg-[var(--accent)]/15 min-h-[26px]"
          >
            <RotateCcw className="w-3 h-3" />Xem lại cả tháng
          </button>
        </div>
      )}

      <KeyMetrics platform={platform} scope={scope}
        tabs={
          (hasTree || hasSlots) ? (
            <div className="flex flex-wrap gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1" role="tablist" aria-label="Phân tích chuyên sâu">
              <button
                type="button"
                role="tab"
                aria-selected={activeAnalysisTab === "metrics"}
                onClick={() => setAnalysisTab("metrics")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold min-h-[30px] transition-colors ${activeAnalysisTab === "metrics" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
              >
                Chỉ số &amp; Phễu
              </button>
              {hasTree && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeAnalysisTab === "tree"}
                  onClick={() => setAnalysisTab("tree")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold min-h-[30px] transition-colors ${activeAnalysisTab === "tree" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                >
                  Phân rã GMV/giờ
                </button>
              )}
              {hasSlots && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeAnalysisTab === "slots"}
                  onClick={() => setAnalysisTab("slots")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold min-h-[30px] transition-colors ${activeAnalysisTab === "slots" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                >
                  Khung giờ &amp; Đề xuất
                </button>
              )}
            </div>
          ) : undefined
        }
        showDetailGroups={activeAnalysisTab === "metrics"}
      >
        {activeAnalysisTab === "metrics" && <ScopeFunnel platform={platform} scope={scope} sessions={sessions} />}
        {activeAnalysisTab === "tree" && hasTree && card && <TreeSection card={card} sessions={sessions} platform={platform} files={files} />}
        {activeAnalysisTab === "slots" && hasSlots && (
          <div className="space-y-4">
            <SlotTable s={slotScope} within={lens === "wave" ? "đợt" : "kỳ"} />
            {lens === "month" && card && <SlotSuggestions card={card} sessions={sessions} />}
          </div>
        )}
      </KeyMetrics>
      <InsightNote noteKey={`${nk}:${activeAnalysisTab === "slots" ? "slots" : "metrics"}`} label={activeAnalysisTab === "slots" ? "khung giờ" : "Năng suất"} />
    </div>
  );
};

// ---------------------------------------------------------------------------
// Đầu tab: Hero gọn 2 cột — trái: đồng hồ % TARGET + trạng thái + tốc độ cần; phải: 4 ô KPI 2×2
// ---------------------------------------------------------------------------

const RunRateHead: React.FC<{ vm: AccountVM; isCur: boolean; onNavigate: (tab: string) => void }> = ({ vm, isCur, onNavigate }) => {
  const [showBulletin, setShowBulletin] = useState(false);
  const r = vm.report!, t = r.total, card = vm.card;
  const ahead = (t.gap ?? 0) >= 0, gap = Math.abs(t.gap ?? 0);
  const fill = card?.landing ? TONE_FILL[card.landing.key] : "var(--text-faint)";
  const rrColor = TONE_VAR[toneOfPct(t.runRate)];
  const fc = card?.forecast ?? null;
  const pM = t.target ? t.actual / t.target : null, pF = fc && t.target ? fc.p50 / t.target : null;
  const tentative = r.tail.shifts > 0;
  const canBulletin = isCur && !!card && card.state !== "off";
  const cmt = card?.commitment ?? null;
  const needOk = card?.need && card.need.blended != null ? card.need.blended >= card.need.perHour : null;

  return (
    <div className="relative rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 shadow-sm overflow-hidden space-y-4">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.10]" style={{ background: `radial-gradient(800px 240px at 0% 0%, ${chartColor(vm.brand.name)}, transparent 70%)` }} />

      {/* Header row */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-muted)]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <BrandLogo brand={vm.brand} size="sm" />
          <h3 className="text-base sm:text-lg font-black text-[var(--text)] truncate">{vm.brand.name}</h3>
          <PlatformChip platform={vm.platform} />
          <span className="text-xs text-[var(--text-faint)]">Tháng {Number(r.month.slice(5))}/{r.month.slice(0, 4)}{r.asOf ? ` · dữ liệu đến ${ddmm(r.asOf)}` : ""}</span>
        </div>
        {canBulletin && (
          <button
            type="button"
            onClick={() => setShowBulletin((v) => !v)}
            aria-expanded={showBulletin}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border min-h-[30px] transition-colors ${showBulletin ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text)]" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)]"}`}
          >
            <Send className="w-3.5 h-3.5" />{showBulletin ? "Ẩn bản tin" : "Gửi bản tin"}
          </button>
        )}
      </div>

      {/* Main 2-column grid */}
      <div className="relative grid gap-5 md:grid-cols-[220px_minmax(0,1fr)] items-center">
        {/* Left: % Target gauge + landing badge + required pace */}
        <div className="flex flex-col items-center gap-2 text-center">
          <RunRateGauge value={pM} tone={toneOfPct(pM)} size={152} caption="% target" color={fill} />
          {card && <CardPill card={card} />}
          {card?.need && (
            <div className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-base)] px-3 py-2 text-2xs space-y-0.5 tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-faint)]">Cần ({Math.round(card.need.hours)}h còn)</span>
                <b className="text-[var(--text)]">{money(card.need.perHour)}/h</b>
              </div>
              {card.need.blended != null && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-faint)]">Hiện đạt</span>
                  <b style={{ color: needOk ? "var(--success)" : "var(--danger)" }}>{money(card.need.blended)}/h</b>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: 2x2 balanced KPI tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
          {/* 1. Đã đạt / Target tháng */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-3.5 space-y-1.5 min-w-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-muted)]">Đã đạt / Target tháng</span>
              <span className="text-2xs text-[var(--text-faint)] tabular-nums">{t.elapsedDays} ngày đã tính</span>
            </div>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <b className="text-xl font-black text-[var(--text)] leading-none">{money(t.actual)}</b>
              <span className="text-xs text-[var(--text-faint)]">/ {money(t.target)}</span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
              <div className="h-full rounded-full transition-all" style={{ width: `${pM == null ? 0 : Math.min(100, pM * 100)}%`, background: fill }} />
            </div>
          </div>

          {/* 2. Run-rate tới nay */}
          <div
            className="rounded-2xl border p-4 space-y-1.5 min-w-0"
            style={{
              borderColor: t.runRate != null ? `color-mix(in srgb, ${rrColor} 30%, var(--border))` : "var(--border)",
              background: t.runRate != null ? `color-mix(in srgb, ${rrColor} 7%, var(--surface-base))` : "var(--surface-base)"
            }}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-muted)]">Run-rate tới nay</span>
              {t.runRate != null && (
                <b className="text-xs tabular-nums" style={{ color: ahead ? "var(--success)" : rrColor }}>{ahead ? "+" : "−"}{money(gap)}</b>
              )}
            </div>
            <div className="flex items-baseline gap-2 tabular-nums">
              <b className="text-xl font-black leading-none" style={{ color: t.runRate != null ? rrColor : "var(--text-faint)" }}>{t.runRate != null ? pct(t.runRate) : "—"}</b>
              <span className="text-2xs text-[var(--text-faint)] truncate">target luỹ kế {money(t.targetToDate)}</span>
            </div>
            <p className="text-2xs text-[var(--text-faint)] truncate">
              {t.runRate == null ? "Chưa có ca có số liệu" : r.offPlan.length > 0 ? `${r.offPlan.length} ca ngoài kế hoạch: ${money(r.offPlanActual)}` : ahead ? "Đang vượt tiến độ kế hoạch" : "Đang chậm hơn tiến độ kế hoạch"}
            </p>
          </div>

          {/* 3. Dự báo cuối tháng */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-3.5 space-y-1.5 min-w-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-muted)]">Dự báo cuối tháng</span>
              {pF != null && <b className="text-xs tabular-nums" style={{ color: fill }}>{pct(pF)} target</b>}
            </div>
            <div className="flex items-baseline gap-2 tabular-nums">
              <b className="text-xl font-black leading-none" style={{ color: fc ? "var(--text)" : "var(--text-faint)" }}>{fc ? `~${money(fc.p50)}` : "—"}</b>
              {fc && card?.landing && (
                <span className="text-2xs text-[var(--text-faint)] truncate">{LANDING_LABEL[card.landing.key]}</span>
              )}
            </div>
            <p className="text-2xs text-[var(--text-faint)] truncate tabular-nums">
              {fc ? `Khoảng ${money(Math.max(0, fc.lo))} – ${money(fc.hi)}` : card?.newChannel ? "Kênh mới (< 15 ca lịch sử)" : "Chưa đủ số để dự báo"}
            </p>
          </div>

          {/* 4. Giờ live cam kết */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-3.5 space-y-1.5 min-w-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-muted)]">Giờ live cam kết</span>
              {cmt && cmt.committedHours > 0 && (
                <span className="text-2xs text-[var(--text-faint)] tabular-nums">{Math.round((cmt.deliveredHours / cmt.committedHours) * 100)}%</span>
              )}
            </div>
            {cmt ? (
              <>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <b className="text-xl font-black text-[var(--text)] leading-none">{Math.round(cmt.deliveredHours)}h</b>
                  <span className="text-xs text-[var(--text-faint)]">/ {Math.round(cmt.committedHours)}h</span>
                  <span className="text-2xs text-[var(--text-faint)] ml-auto truncate">+{Math.round(cmt.scheduledHours)}h đã xếp</span>
                </div>
                <div className="relative h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
                  <div className="absolute inset-y-0 left-0 bg-[var(--accent)]" style={{ width: `${Math.min(100, (cmt.deliveredHours / Math.max(1, cmt.committedHours)) * 100)}%` }} />
                  <div className="absolute inset-y-0 bg-[var(--accent)] opacity-30" style={{ left: `${Math.min(100, (cmt.deliveredHours / Math.max(1, cmt.committedHours)) * 100)}%`, width: `${Math.max(0, Math.min(100 - (cmt.deliveredHours / Math.max(1, cmt.committedHours)) * 100, (cmt.scheduledHours / Math.max(1, cmt.committedHours)) * 100))}%` }} />
                </div>
                {cmt.gapHours > 0.5 && <p className="text-2xs font-bold text-amber-300">Thiếu {Math.round(cmt.gapHours)} giờ chưa xếp lịch</p>}
              </>
            ) : (
              <>
                <b className="block text-xl font-black text-[var(--text-faint)] leading-none">—</b>
                <p className="text-2xs text-[var(--text-faint)]">Chưa đặt cam kết giờ tháng này</p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible BulletinComposer */}
      {showBulletin && canBulletin && card && (
        <div className="relative pt-1">
          <BulletinComposer card={card} />
        </div>
      )}

      {/* Warning banner */}
      {(tentative || vm.missingSessions > 0) && (
        <div className="relative flex flex-wrap items-start gap-x-3 gap-y-1 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 leading-snug">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-px text-amber-300" />
          <div className="flex-1 min-w-0 space-y-0.5">
            {tentative && <p>Run-rate gồm {r.tail.shifts} ca sau ngày đủ số liệu{vm.completeThrough ? ` (${ddmm(vm.completeThrough)})` : ""}{r.tail.lastShift ? `, tới ca ${r.tail.lastShift.startTime}–${r.tail.lastShift.endTime} ${ddmm(r.tail.lastShift.date)}` : ""}{r.tail.unreconciled > 0 ? `; ${r.tail.unreconciled} ca chưa đối soát` : ""}.</p>}
            {vm.missingSessions > 0 && <p>{vm.missingSessions} ca đã live chưa có số liệu{vm.oldestMissing ? `, cũ nhất ${ddmm(vm.oldestMissing)}` : ""}.</p>}
          </div>
          {vm.missingSessions > 0 && <button type="button" onClick={() => onNavigate("sessions")} className="font-bold underline underline-offset-2 hover:text-amber-100 min-h-[24px]">Mở Sổ Ca</button>}
        </div>
      )}
    </div>
  );
};

const NoPlan: React.FC<{ vm: AccountVM | null; brand: Brand; platform: ReportPlatform; onOpenMonthPlan: (brandId: string, platform: ReportPlatform) => void }> = ({ vm, brand, platform, onOpenMonthPlan }) => {
  const off = vm?.card?.state === "off";
  return (
    <Card>
      <p className="text-sm font-bold text-[var(--text)]">{vm?.loading ? "Đang đọc kế hoạch…" : off ? `${brand.name} ${platform} không có ca nào tháng này.` : vm?.planStatus === "draft" ? "Kế hoạch tháng còn nháp, chưa chốt." : `${brand.name} ${platform} chưa lập Kế Hoạch Tháng.`}</p>
      {!vm?.loading && <p className="text-sm text-[var(--text-muted)] mt-1">Run-rate và dự báo cần target của các ca đã chốt. Key Metrics, shop, đội live bên dưới vẫn xem được.</p>}
      {!vm?.loading && <button type="button" onClick={() => onOpenMonthPlan(brand.id, platform)} className="mt-3 text-xs font-bold px-3 py-2 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] min-h-[32px]">Mở Kế Hoạch Tháng →</button>}
    </Card>
  );
};

// ---------------------------------------------------------------------------
// Bảng tuần / loại ngày, dòng cuối "Cả tháng tới nay"
// ---------------------------------------------------------------------------

const RowsTable: React.FC<{ kind: string; rows: LensRow[]; total: LensRow; selected: string; onPick: (id: string) => void; card: AccountVM["card"] | null; lastHead: string; remaining?: boolean; totalClickable?: boolean; foot?: string; wholePeriod?: boolean }> = ({ kind, rows, total, selected, onPick, card, lastHead, remaining, totalClickable = true, foot, wholePeriod }) => {
  const fcLine = card?.forecast && card.target ? `dự báo ~${money(card.forecast.p50)} · ${pct(card.forecast.p50 / card.target)}` : "";
  return (
    <div className="mt-3">
      <Table head={[kind, "Đã đạt", wholePeriod ? "Target cả kỳ" : "Target tới nay", wholePeriod ? "Run-rate cả kỳ" : "Run-rate", lastHead]}>
        {[...rows, total].map((w) => {
          const isTot = w.id === "", fut = !isTot && w.status === "next" && w.targetToDate === 0;
          const on = (selected || "") === w.id;
          const clickable = !fut && (!isTot || totalClickable);
          const rr = wholePeriod ? (w.target > 0 ? w.actual / w.target : null) : w.runRate;
          const tone = toneOfPct(rr);
          const last = remaining ? w.target - w.targetToDate : w.target;
          return (
            <tr key={w.id || "tot"} onClick={clickable ? () => onPick(w.id) : undefined} aria-selected={on}
              className={`${clickable ? "cursor-pointer hover:bg-[var(--surface-hover)]/40" : ""} ${on ? "bg-[var(--accent)]/10" : ""} ${isTot ? "border-t-2 border-[var(--border)] font-bold" : ""} ${fut ? "opacity-60" : ""}`}>
              <td className={TD}><b className="text-[var(--text)]">{w.name}</b><span className="block text-2xs font-normal text-[var(--text-faint)]">{w.when}{!isTot && w.status === "live" && kind === "Tuần" ? " · đang chạy" : !isTot && w.status === "done" && kind === "Tuần" ? " · đã xong" : ""}</span></td>
              <td className={TD}>{fut ? "—" : money(w.actual)}</td>
              <td className={TD}>{fut ? <span className="text-[var(--text-faint)]">chưa tới</span> : money(wholePeriod ? w.target : w.targetToDate)}</td>
              <td className={TD}>
                <span className="inline-flex items-center gap-2 justify-end">
                  <span className="relative w-20 h-2 rounded-full bg-[var(--surface-base)] hidden sm:inline-block"><i className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${fut || rr == null ? 0 : Math.min(100, (rr / 1.2) * 100)}%`, background: TONE_VAR[tone] }} /><b className="absolute -top-0.5 -bottom-0.5 w-px bg-[var(--text-faint)]" style={{ left: `${100 / 1.2}%` }} /></span>
                  <b className="tabular-nums" style={{ color: TONE_VAR[tone] }}>{fut ? "—" : pct(rr)}</b>
                </span>
              </td>
              <td className={TD}>{last > 0 ? money(last) : "—"}{isTot && fcLine && <span className="block text-2xs font-normal text-[var(--text-faint)]">{fcLine}</span>}</td>
            </tr>
          );
        })}
      </Table>
      {foot && <p className="text-xs text-[var(--text-faint)] mt-3 leading-snug">{foot}</p>}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Ca: chọn ngày rồi bấm một ca
// ---------------------------------------------------------------------------

const ShiftPicker: React.FC<{ r: NonNullable<AccountVM["report"]>; day: string; shiftId: string | null; sessions: LiveSession[]; onDay: (d: string) => void; onShift: (id: string) => void }> = ({ r, day, shiftId, sessions, onDay, onShift }) => {
  const days = r.days.filter((d) => d.shifts > 0 || d.actual > 0);
  const d = days.find((x) => x.date === day) ?? days[days.length - 1];
  const shifts = r.shifts.filter((s) => s.date === d?.date);
  const ranToday = sessions.filter((s) => s.date === d?.date);
  const selId = shiftId ?? ranToday.find(isCountable)?.id ?? null;
  return (
    <Card>
      <BlockHead title="Từng ca" sub="chọn ngày rồi bấm một ca" info="Key Metrics bên dưới đổi theo ca đang chọn." />
      <div className="flex gap-1.5 overflow-x-auto pb-1.5 -mx-1 px-1">
        {days.map((x) => {
          const active = x.date === d?.date;
          const pctDay = x.withData && x.target > 0 ? x.actual / x.target : null;
          const dotColor = x.withData < x.shifts && x.state !== "future" ? "var(--warning)" : pctDay != null ? TONE_VAR[toneOfPct(pctDay)] : "transparent";
          return (
            <button key={x.date} type="button" aria-pressed={active} onClick={() => onDay(x.date)}
              className={`shrink-0 min-w-[54px] rounded-2xl border px-2 py-2 text-center min-h-[54px] transition-all flex flex-col items-center justify-center gap-0.5 ${active ? "border-[var(--accent)] bg-[var(--accent)]/12 shadow-sm" : x.withData < x.shifts && x.state !== "future" ? "border-amber-500/40 bg-[var(--surface-base)]" : "border-[var(--border-muted)] bg-[var(--surface-base)]/60 hover:border-[var(--border)]"}`}>
              <span className="block text-2xs text-[var(--text-faint)] leading-none">{WEEKDAY[weekdayIdx(x.date)]}</span>
              <b className="block text-sm font-black text-[var(--text)] tabular-nums leading-tight">{x.date.slice(8, 10)}</b>
              <i className="w-1.5 h-1.5 rounded-full" style={{ background: dotColor }} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      {d && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-3 rounded-2xl border border-[var(--border-muted)] bg-[var(--surface-base)] px-3.5 py-2.5 text-sm">
            <b className="text-[var(--text)]">Ngày {ddmm(d.date)} · {WEEKDAY[weekdayIdx(d.date)]}</b>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border-muted)] text-[var(--text-muted)]">{d.bucket === "daily" ? "Daily" : WAVE_NAME[d.bucket]}</span>
            <span className="text-xs text-[var(--text-faint)] tabular-nums">{d.withData}/{d.shifts} ca có số</span>
            <span className="sm:ml-auto text-xs sm:text-sm text-[var(--text-muted)] tabular-nums">Đạt <b className="text-[var(--text)]">{d.withData ? money(d.actual) : "—"}</b> / target <b className="text-[var(--text)]">{money(d.target)}</b>{d.withData && d.target ? <> · <b style={{ color: TONE_VAR[toneOfPct(d.actual / d.target)] }}>{pct(d.actual / d.target)}</b></> : null}</span>
          </div>
          <div className="mt-2.5 space-y-1.5">
            {shifts.map((s) => {
              const ses = ranToday.find((x) => x.startTime.slice(0, 5) === s.startTime.slice(0, 5));
              const on = !!ses && ses.id === selId;
              const tone = toneOfPct(s.pctTarget);
              const tColor = TONE_VAR[tone];
              return (
                <button key={s.id} type="button" disabled={!ses} onClick={() => ses && onShift(ses.id)} aria-pressed={on}
                  className={`w-full grid grid-cols-[auto_minmax(0,1fr)_auto] sm:grid-cols-[104px_minmax(0,1fr)_110px_minmax(0,200px)_64px] gap-x-3 gap-y-0.5 items-center py-2.5 px-3 text-left text-sm rounded-2xl border transition-all ${on ? "border-[var(--accent)] bg-[var(--accent)]/10 shadow-sm" : ses ? "border-[var(--border-muted)] bg-[var(--surface-base)]/50 hover:border-[var(--border)] hover:bg-[var(--surface-hover)]/40" : "border-transparent opacity-60"}`}>
                  <span className="tabular-nums font-bold text-[var(--text)]">{on ? "▸ " : ""}{s.startTime}–{s.endTime}</span>
                  <span className="truncate text-[var(--text-muted)]">{[s.hostName, s.assistantName].filter(Boolean).join(" + ") || "Chưa có người"}</span>
                  <span className="text-2xs text-[var(--text-faint)] hidden sm:block">{SHIFT_STATE_LABEL[s.state]}</span>
                  <span className="tabular-nums text-[var(--text)] col-span-2 sm:col-span-1 font-semibold">{s.state === "done" ? money(s.actual) : s.state === "no_data" ? "Chưa có số liệu" : "Chưa tới giờ"}<span className="font-normal text-[var(--text-faint)]"> / {money(s.target)}</span></span>
                  <span className="text-right">
                    {s.pctTarget != null && (
                      <b className="inline-block px-2 py-0.5 rounded-full text-xs tabular-nums" style={{ color: tColor, background: `color-mix(in srgb, ${tColor} 12%, transparent)` }}>{pct(s.pctTarget)}</b>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
};

// ---------------------------------------------------------------------------
// Key Metrics theo phạm vi đang chọn
// ---------------------------------------------------------------------------

const VOLUME = new Set(["gmv", "itemsSold", "orders", "productImpressions", "productClicks", "views", "impressions", "hours", "items", "viewers", "atc", "skuOrders"]);

/** Phễu LIVE theo ĐÚNG phạm vi đang chọn ở trang (tháng/tuần/ngày/đợt/ca/7 ngày + kỳ so sánh); ngưỡng báo tính theo số ca của hai vế. Cùng hàm và cùng cách đọc với phễu trên thẻ kênh. */
const ScopeFunnel: React.FC<{ platform: ReportPlatform; scope: LensScope; sessions: LiveSession[] }> = ({ platform, scope, sessions }) => {
  const views = useMemo((): FunnelView[] => {
    const l = { pairs: new Map<string, string>(), cur: scope.cur.filter(isCountable), prev: scope.base.filter(isCountable) };
    const funnel = profileOf(platform).liveFunnel(l, estimateFunnelCv(sessions));
    const empty = `Mới ${l.cur.length} ca kỳ này và ${l.prev.length} ca kỳ so — cần ≥ ${MIN_COMPARE_SESSIONS} ca có số liệu ở mỗi kỳ.`;
    return [{ key: "mtd", tab: scope.by, sub: `${scope.label} so với ${scope.baseLabel}`, funnel: funnel ? { ...funnel, windowTab: scope.label } : null, empty: funnel ? null : empty, note: null }];
  }, [platform, scope, sessions]);
  return (
    <div>
      <p className="text-xs font-bold text-[var(--text-muted)] mb-2">Phễu LIVE</p>
      <LiveFunnel views={views} />
    </div>
  );
};

/** Khối "Năng suất" (gộp 5 KPI kết quả chính luôn hiện + 3 sub-tab: Chỉ số & Phễu · Phân rã GMV/giờ · Khung giờ & Đề xuất). */
const KeyMetrics: React.FC<{ platform: ReportPlatform; scope: LensScope; tabs?: React.ReactNode; showDetailGroups?: boolean; children?: React.ReactNode }> = ({ platform, scope, tabs, showDetailGroups = true, children }) => {
  const prof = profileOf(platform);
  const curGot = scope.cur.filter(isCountable), baseGot = scope.base.filter(isCountable);
  const c = prof.metrics.ofSessions(curGot, sessionHours), b = prof.metrics.ofSessions(baseGot, sessionHours);
  const units = (xs: LiveSession[]) => (scope.unit === "ca" ? xs.length : new Set(xs.map((s) => s.date)).size);
  const kc = scope.unit ? Math.max(1, units(curGot)) : 1, kb = scope.unit ? Math.max(1, units(baseGot)) : 1;
  const norm = kc > 1 || kb > 1;
  const weak = baseGot.length === 0 || baseGot.length < 5 || (!scope.unit && curGot.length < 5);
  const cell = (d: MetricDefView, big: boolean) => {
    const cv = prof.metrics.value(c, d.key), bv = baseGot.length ? prof.metrics.value(b, d.key) : null;
    const vol = VOLUME.has(d.key);
    const cn = vol && cv != null ? cv / kc : cv, bn = vol && bv != null ? bv / kb : bv;
    const ch = bn && cn != null ? cn / bn - 1 : null;
    const cls = ch == null || d.goodWhenUp == null || Math.abs(ch) < 0.02 || weak
      ? "text-[var(--text-faint)] bg-[var(--surface)]"
      : ch > 0 === d.goodWhenUp
        ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/12"
        : "text-rose-600 dark:text-rose-400 bg-rose-500/12";
    return (
      <div key={d.key} className={`min-w-0 ${big ? "h-full rounded-2xl border border-[var(--border)] bg-[var(--surface-base)] p-3.5 space-y-1" : "py-1.5"}`}>
        <p className="text-xs font-medium text-[var(--text-muted)] truncate">{d.label}</p>
        <p className={`${big ? "text-xl" : "text-sm"} font-black tracking-tight tabular-nums text-[var(--text)] leading-tight`}>{prof.metrics.fmt(d, cv)}</p>
        <p className="text-2xs truncate flex items-center gap-1.5 flex-wrap">
          {ch == null ? (
            <span className="text-[var(--text-faint)]">{baseGot.length ? "—" : "chưa có kỳ so"}</span>
          ) : (
            <>
              <span className={`inline-flex px-1.5 py-px rounded-md font-bold tabular-nums ${cls}`}>{ch >= 0 ? "+" : "−"}{(Math.abs(ch) * 100).toLocaleString("vi-VN", { maximumFractionDigits: Math.abs(ch) < 0.1 ? 1 : 0 })}%</span>
              <span className="text-[var(--text-faint)] tabular-nums">({prof.metrics.fmt(d, bn)}{vol && norm ? `/${scope.unit}` : ""})</span>
            </>
          )}
        </p>
      </div>
    );
  };
  return (
    <Card>
      <BlockHead nav="Năng suất" title={`Năng suất · ${scope.label}`} sub={<><span className="inline-block px-2 py-0.5 rounded-full bg-[var(--surface-base)] text-[var(--text-muted)] mr-1.5">theo: {scope.by}</span>% thay đổi so với {scope.baseLabel}, số trong ngoặc là giá trị kỳ so sánh{norm ? ` (chỉ số tổng quy về trung bình mỗi ${scope.unit})` : ""} · {curGot.length} ca có số liệu</>} right={tabs} />
      {curGot.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">Không có ca có số liệu trong {scope.label}. Chọn ngày, đợt hoặc ca khác.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2.5">{prof.metrics.defs.filter((d) => d.group === "result").map((d) => cell(d, true))}</div>
          {showDetailGroups && (
            <div className="grid gap-3 md:grid-cols-2">
              {prof.metrics.groups.filter((g) => g.group !== "result").map((g) => (
                <div key={g.group} className="rounded-2xl border border-[var(--border-muted)] bg-[var(--surface-base)]/60 p-3.5 space-y-2">
                  <p className="text-xs font-extrabold text-[var(--text)]" title={g.hint}>{g.label}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">{prof.metrics.defs.filter((d) => d.group === g.group).map((d) => cell(d, false))}</div>
                </div>
              ))}
            </div>
          )}
          {showDetailGroups && weak && baseGot.length > 0 && <p className="text-xs text-[var(--text-faint)]">Dưới 5 ca ở một bên: % thay đổi hiển thị mờ, chưa kết luận.</p>}
          {showDetailGroups && prof.metrics.coverageNotes(c).map((n) => <p key={n.text} className={`text-xs ${n.tone === "warn" ? "text-amber-300" : "text-[var(--text-faint)]"}`}>{n.text}</p>)}
        </div>
      )}
      {children && <div className="mt-4 pt-4 border-t border-[var(--border-muted)] space-y-5">{children}</div>}
    </Card>
  );
};
