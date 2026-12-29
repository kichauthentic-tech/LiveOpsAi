import React, { useMemo, useState } from "react";
import { Download, LayoutDashboard } from "lucide-react";
import type { Brand, BrandChannel, LiveSession, ShiftSlot, UserRole } from "../types";
import { monthEndOf, prevMonthOf } from "../lib/performance/ceoBrief";
import type { EngineParams } from "../lib/scheduling/engineParams";
import { LANDING_LABEL } from "../lib/performance/forecastCone";
import { runRateExportSheets, type ExportAccount } from "../lib/performance/runRateUpdate";
import { dataCoverage } from "../lib/performance/channelHealth";
import { resolvePeriod, shiftMonth, type ResolvedPeriod } from "../lib/performance/periodCompare";
import { brandPlatformKey, platformOf, type ReportPlatform } from "../lib/reportPlatform";
import { fmtMonth } from "../lib/format";
import { downloadSheetsAsXlsx, xlsxFailText } from "../lib/exportXlsx";
import { planStatusesRead } from "../lib/db/monthPlans";
import { commitmentsRead, contractsRead } from "../lib/db/brandContracts";
import { todayVn } from "../lib/performance/brandCommitment";
import type { TabPrefetchCtx } from "../lib/db/prefetch";
import { useToast } from "../hooks/useToast";
import { PageHeader } from "./common/PageHeader";
import { SectionNav } from "./common/SectionNav";
import { channelRefs, useChannelCards } from "./dashboard/useChannelCards";
import { ddmm, useTooltip } from "./dashboard/shared";
import { AllAccounts } from "./dashboard/period/AllAccounts";
import { BrandTab } from "./dashboard/period/BrandTab";
import { MonthlyResults } from "./dashboard/period/MonthlyResults";
import { DashboardNotesProvider, NoteWeekButton } from "./dashboard/DashboardNotes";
import { isoWeekStart } from "../lib/dateUtils";
import type { AccountVM } from "./runrate/types";

// Dashboard agency — 2 trang (đề xuất 06/12/2026, user chốt; thay 3 tab Tổng quan account / Toàn sàn / Brand):
//   - "Tất cả account": dải số theo sàn (không cộng chéo sàn), bảng một dòng mỗi kênh brand × sàn với Run-rate · Dự báo · Đang thiếu
//     vì đâu · Target so với sức bán · Ngày gần nhất, rồi luỹ kế các brand theo sàn (dashboard/period/AllAccounts.tsx).
//   - "Account": một kênh — run-rate, cầu "thiếu vì đâu" + phương án, 4 nút xem, khối Năng suất, khung giờ (BrandTab.tsx).
// Kỳ xem = một tháng (tháng đang chạy hoặc tháng đã qua); bộ chọn "7 ngày / Tự chọn / So với" bỏ cùng tab Toàn sàn. Mọi số đi qua
// MỘT lần tính thẻ kênh (useChannelCards → buildChannelCard) cho tháng đang chọn. Host / trợ live, Lên live trễ, Lãi gộp mỗi giờ
// không còn ở đây (Review Đội Live / Bảng Vận Hành / P&L).

type View = "all" | "history" | "account";
const FIRST_DATA = "2026-06-01";
const MONTH_BUTTONS = 4;

/** Kỳ của một tháng đã qua: cả tháng, so với cả tháng trước. */
function closedMonthPeriod(month: string): ResolvedPeriod {
  const start = `${month}-01`, prevStart = shiftMonth(start, -1);
  return { key: "prev", start, end: monthEndOf(start), prevStart, prevEnd: monthEndOf(prevStart), mode: "mom", cut: false, noBase: monthEndOf(prevStart) < FIRST_DATA, isCurrentMonth: false };
}

export interface AgencyDashboardProps {
  platform: ReportPlatform;
  today: string;
  /** Brand chạy sàn này. */
  brands: Brand[];
  brandChannels: BrandChannel[];
  sessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  engineParams: EngineParams;
  currentRole: UserRole;
  onOpenMonthPlan: (brandId: string, platform: ReportPlatform) => void;
  onNavigate: (tab: string) => void;
  /** Mọi sàn agency đang chạy + mọi brand — cho tab Tổng quan account (24/10). Thiếu = chỉ sàn đang chọn. */
  platforms?: ReportPlatform[];
  allBrands?: Brand[];
  /** Đổi sàn của thanh "Sàn" (App) — khi mở một account của sàn khác từ Tổng quan account. */
  onPickPlatform?: (p: ReportPlatform) => void;
  /** Workspace brand (ops): khoá vào một brand — chỉ tab Brand, không có hàng chọn brand. */
  lockBrandId?: string;
}

// Trạng thái kế hoạch tháng này, cam kết, hợp đồng (useChannelCards) — nạp trước trong lúc chờ đợt nạp chung.
export function prefetchAgencyDashboard(_ctx: TabPrefetchCtx): void {
  const month = todayVn().slice(0, 7);
  planStatusesRead.prefetch(month);
  commitmentsRead.prefetch();
  contractsRead.prefetch();
}

const toExport = (vm: AccountVM): ExportAccount => ({
  name: vm.name,
  platform: vm.platform,
  report: vm.report,
  missing: vm.report ? undefined : vm.planStatus === "locked" ? "no_data" : "no_plan",
  actualOnly: vm.actualOnly > 0 ? vm.actualOnly : undefined,
  forecast: vm.card?.forecast?.p50 ?? null,
  landing: vm.card?.landing ? `${LANDING_LABEL[vm.card.landing.key]} · ${Math.round(vm.card.landing.pHit * 100)}%` : null
});

export const AgencyDashboard: React.FC<AgencyDashboardProps> = (props) => {
  const { platform, today, brands, brandChannels, sessions, shiftSlots, engineParams, currentRole, onOpenMonthPlan, onNavigate, lockBrandId } = props;
  const { showToast } = useToast();
  const tooltip = useTooltip();
  const [viewPick, setView] = useState<View>("all");
  const [brandPick, setBrandId] = useState<string | null>(null);
  const view: View = lockBrandId ? "account" : viewPick;
  const brandId = lockBrandId ?? brandPick;
  const curMonth = today.slice(0, 7);
  const [month, setMonth] = useState(curMonth);
  const [noteWeek, setNoteWeek] = useState(() => isoWeekStart(today));
  const isCur = month === curMonth;
  const months = useMemo(() => {
    const out = [curMonth];
    while (out.length < MONTH_BUTTONS && prevMonthOf(out[out.length - 1]) >= FIRST_DATA.slice(0, 7)) out.push(prevMonthOf(out[out.length - 1]));
    return out;
  }, [curMonth]);

  const platSessions = useMemo(() => sessions.filter((s) => platformOf(s) === platform && brands.some((b) => b.id === s.brandId)), [sessions, platform, brands]);
  const allPlatforms = useMemo(() => (lockBrandId || !props.platforms?.length ? [platform] : props.platforms), [lockBrandId, props.platforms, platform]);
  const coverageOf = useMemo(
    () => new Map(allPlatforms.map((p) => [p, dataCoverage(sessions.filter((s) => platformOf(s) === p), today).completeThrough])),
    [allPlatforms, sessions, today]
  );
  const periods = useMemo(
    () => new Map(allPlatforms.map((p) => [p, isCur ? resolvePeriod({ key: "month", mode: "auto", completeEnd: coverageOf.get(p) ?? null, today, first: FIRST_DATA }) : closedMonthPeriod(month)])),
    [allPlatforms, isCur, coverageOf, today, month]
  );
  const periodOf = (p: ReportPlatform): ResolvedPeriod => periods.get(p) ?? closedMonthPeriod(month);

  // MỘT lần nạp thẻ kênh cho mọi sàn của tháng đang chọn; trang Account lọc lại theo sàn (không nạp hai lần).
  const allBrands = lockBrandId ? brands : props.allBrands ?? brands;
  const refs = useMemo(() => channelRefs(allBrands, brandChannels, allPlatforms), [allBrands, brandChannels, allPlatforms]);
  const { cards: allCards, loading, ledger } = useChannelCards({ month, today, refs, brandChannels, sessions, shiftSlots, engineParams, role: currentRole });
  const cards = useMemo(() => allCards.filter((c) => c.platform === platform), [allCards, platform]);
  const platRefs = useMemo(() => refs.filter((r) => r.platform === platform && brands.some((b) => b.id === r.brand.id)), [refs, platform, brands]);
  const brandOf = useMemo(() => new Map(allBrands.map((b) => [b.id, b])), [allBrands]);
  const vmOf = (c: (typeof allCards)[number]): AccountVM => ({
    key: c.key, brand: brandOf.get(c.brandId)!, platform: c.platform, name: c.name, planStatus: c.planStatus, report: c.report,
    actualOnly: c.monthActual, completeThrough: c.coverage.completeThrough, missingSessions: c.coverage.missingSessions,
    oldestMissing: c.coverage.oldestMissing, loading: false, card: c
  });
  const vms: AccountVM[] = useMemo(() => {
    if (loading || cards.length === 0)
      return platRefs.map((r) => ({
        key: brandPlatformKey(r.brand.id, r.platform), brand: brandOf.get(r.brand.id)!, platform: r.platform, name: r.brand.name,
        planStatus: "none", report: null, actualOnly: 0, completeThrough: null, missingSessions: 0, oldestMissing: null, loading: true
      }));
    return cards.map(vmOf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- vmOf chỉ đọc brandOf
  }, [loading, cards, platRefs, brandOf]);

  const pickedBrand = brands.find((b) => b.id === brandId) ?? brands[0] ?? null;
  const openBrand = (id: string) => { setBrandId(id); setView("account"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const openAccount = (id: string, p: ReportPlatform) => { if (p !== platform) props.onPickPlatform?.(p); openBrand(id); };
  const waitingOf = (p: ReportPlatform) => allCards.filter((c) => c.platform === p && c.state !== "off").reduce((a, c) => a + c.coverage.missingSessions, 0);
  const shown = view === "all" ? allPlatforms : [platform];
  const waiting = shown.map((p) => [p, waitingOf(p)] as const).filter(([, n]) => n > 0);

  const exportXlsx = () => {
    const list = view === "all" ? allCards : cards;
    downloadSheetsAsXlsx(runRateExportSheets(list.map(vmOf).map(toExport)), `Dashboard_${month}.xlsx`).catch((e) => showToast(xlsxFailText(e)));
  };

  const seg = (on: boolean) => `px-3 py-1.5 rounded-lg text-xs font-bold min-h-[30px] transition-colors whitespace-nowrap ${on ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`;

  return (
    <DashboardNotesProvider week={noteWeek} enabled={currentRole === "ceo" || currentRole === "operations" || currentRole === "admin"}>
    <div className="space-y-5" onMouseMove={tooltip.onMove} onMouseLeave={tooltip.onLeave}>
      <PageHeader icon={LayoutDashboard} title={lockBrandId && pickedBrand ? `Dashboard · ${pickedBrand.name}` : "Dashboard"} tabs={<>
          {!lockBrandId && <div className="flex gap-1 rounded-xl border border-[var(--border)] p-1" role="tablist" aria-label="Trang của Dashboard">
            {([["all", "Tất cả account"], ["history", "Qua các tháng"], ["account", "Account"]] as const).map(([v, l]) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`${seg(view === v)} !text-sm px-3.5 min-h-[32px]`}>{l}</button>
            ))}
          </div>}
          {view !== "history" && <div className="flex gap-1 rounded-xl border border-[var(--border)] p-1 overflow-x-auto" role="group" aria-label="Tháng">
            {months.map((m) => <button key={m} type="button" aria-pressed={month === m} onClick={() => setMonth(m)} className={seg(month === m)}>{m === curMonth ? "Tháng này" : `T${Number(m.slice(5))}`}</button>)}
          </div>}
          <NoteWeekButton week={noteWeek} onChange={setNoteWeek} today={today} />
          {view !== "history" && <button type="button" onClick={exportXlsx} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)] min-h-[32px]">
            <Download className="w-3.5 h-3.5" />Tải Excel
          </button>}
        </>}>
        {view === "history" ? <p role="status" className="text-xs text-[var(--text-faint)]">% KPI thực đạt của từng account qua các tháng · mỗi sàn tính riêng, không cộng chéo</p> : <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-faint)]">
          <span>Tháng <b className="text-[var(--text-muted)]">{fmtMonth(month)}</b>{isCur ? "" : " (đã qua)"}{view === "all" && allPlatforms.length > 1 ? " · mỗi sàn tính riêng, không cộng chéo" : ""}</span>
          {isCur && <span>· Số liệu đủ tới {shown.map((p) => `${shown.length > 1 ? `${p} ` : ""}${coverageOf.get(p) ? ddmm(coverageOf.get(p)!) : "—"}`).join(" · ")}</span>}
          {waiting.length > 0 && <button type="button" onClick={() => onNavigate("sessions")} className="min-h-[24px] font-bold text-amber-300 hover:underline">· ca chưa có số liệu: {waiting.map(([p, n]) => (shown.length > 1 ? `${p} ${n}` : String(n))).join(" · ")} →</button>}
        </p>}
      </PageHeader>
      <SectionNav />

      {view === "history" ? (
        <MonthlyResults platforms={allPlatforms} brands={allBrands} brandChannels={brandChannels} sessions={sessions} shiftSlots={shiftSlots} today={today} onOpen={openAccount} />
      ) : view === "all" ? (
        <AllAccounts cards={allCards} platforms={allPlatforms} brands={allBrands} sessions={sessions} loading={loading} month={month} today={today} periodOf={periodOf} onOpen={openAccount} />
      ) : brands.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--text-muted)]">Chưa có brand nào đang vận hành {platform}. Thêm kênh cho brand ở CRM.</div>
      ) : pickedBrand ? (
        <BrandTab
          brands={brands}
          platform={platform}
          today={today}
          onOpenMonthPlan={onOpenMonthPlan}
          onNavigate={onNavigate}
          brand={pickedBrand}
          locked={!!lockBrandId}
          ledger={ledger.get(brandPlatformKey(pickedBrand.id, platform))}
          onPickBrand={setBrandId}
          period={periodOf(platform)}
          platSessions={platSessions}
          vm={vms.find((v) => v.brand.id === pickedBrand.id) ?? null}
        />
      ) : null}
      {tooltip.node}
    </div>
    </DashboardNotesProvider>
  );
};
