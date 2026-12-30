import { METRIC_SHOPEE as SM } from "../../lib/metricGlossary";
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { BrandMonthlyReport, BrandMonthPlan, BrandMonthPlanSlot, ShiftSlot, LiveSession } from "../../types";
import { fmtFixed, fmtVndFull, fmtVndShort } from "../../lib/format";
import { METRIC } from "../../lib/metricGlossary";
import { PAL, alpha, SECTIONS, type ReportSectionId } from "./report/theme";
import { fmtInt } from "./report/format";
import { PageHead, PagePager, PageRail, type PageMetric } from "./report/ui";
import { MonthChangesPage, changeSheets } from "./report/MonthChangesPage";
import type { BoardInput, DailyLiveMetrics } from "../../lib/report/monthBoard";
import { DemoHead as WhyHead, DemoInsight, factorCells, peakHeadline, peakNote, withPeaks, type DemoKpi as WhyKpi } from "./report/DemoShopWhy";
import { DemoHead, DemoLegend, DemoPage, DemoPanel, DemoStack, DemoTable, Html } from "./report/DemoBlocks";
import { ShopeeAdsPage, shopeeAdsMetrics } from "./report/ShopeeAdsPage";
import { hasShopeeAds } from "../../lib/dataraw/shopeeAds";
import { SHOPEE_SHOP } from "../../lib/metricGlossary";
import { CH_COLOR, SummaryDemoPage } from "./report/DemoSummaryPages";
import { ShopeeChannelsPage, ShopeeGrowthPage, ShopeePromoPage, ShopeeShopAdsPanel, ShopeeShopProductsPanel, ShopeeShopTrendPanel, shopeeShopHeadlines } from "./report/ShopeeShopPages";
import { shopeeShopSourcesThrough, shopeeShopSplitThrough, shopeeShopTrend } from "../../lib/report/shopeeShopReport";
import { ProductsPageBody, productsKpis, skuExtras, type ProductsPageData } from "./report/ProductsPage";
import { HostPageBody, hostKpis, type HostPageData, MIN_RANK_SESSIONS } from "./report/HostPage";
import { NextLivePlanPanel, LIVE_TARGET_MANUAL_KEY, decodeLiveTarget, encodeLiveTarget } from "./report/NextMonthPanels";
import { fmtM, fmtP, hbars, heat, tbl, waterfall, type TableRow } from "./report/demoCharts";
import { saveMonthlyReportActionPlan, saveMonthlyReportSectionNote } from "../../lib/db/monthlyReports";
import { fetchMonthPlan } from "../../lib/db/monthPlans";
import { downloadSheetsAsXlsx, xlsxFailText } from "../../lib/exportXlsx";
import { useToast } from "../../hooks/useToast";
import { effectiveCamp, resolveCampBucketType, type CampDayBucket } from "../../lib/campaignDays";
import { planCampAllocation, planSlotTargetSum } from "../../lib/report/monthlyReportInsights";
import { planGaps, planSums } from "../../lib/report/nextMonthPlan";
import { changeTone } from "../../lib/report/brandReport";
import { isBigChange } from "../../lib/report/changeThreshold";
import { type ScatterPoint } from "../../lib/report/reportVisuals";
import { hostReliability, isBorderline, reliabilityText } from "../../lib/report/deepAnalysis";
import { distinctSkuLabels, hostVsPeer, type HostInsightRow } from "../../lib/report/sectionInsights";
import { byHost, byHostDayType, dayTypeTeamTotals, dayTypeMetrics, sumDayTypeParts, dataQuality, filterSessions, splitUnassignedHost } from "../../lib/performance/hostPerformance";
import { platformOf } from "../../lib/reportPlatform";
import { cancelledPlan } from "../../lib/performance/planRunRate";
import { todayVn } from "../../lib/performance/brandCommitment";
import { platformName } from "../../lib/platforms/enNames";
import { PLATFORM_PROFILES } from "../../lib/platforms/profiles";
import type { ReportScope } from "../../lib/report/reportScope";
import { pageNoteKey, type InsightBlocks } from "../../lib/report/pageInsights";
import { shopeeNotes, type ShopeeReportSnapshot } from "../../lib/report/shopeeSnapshot";
import {
  shopeeDailyPeakRows,
  OUTSIDE_YFB_LABEL_SHARE,
  SHOPEE_BUCKETS,
  SHOPEE_FACTOR_LABEL,
  SHOPEE_KM_GROUPS,
  SHOPEE_TABS,
  SHOPEE_TAB_LABEL,
  bucketOfDate,
  fmtShopeeKm,
  monthShortLabel,
  pctChange,
  shortName,
  shopeeCancelMonths,
  CANCEL_MIN_ORDERS,
  shopeeCounts,
  shopeeHeadlines,
  shopeeInsights,
  shopeeOutsideYfb,
  shopeePageModel,
  shopeePlanHours,
  shopeeScoreRows,
  shopeeNoLive,
  shopeeSkuMoves,
  shopeeSkuSlices,
  shopeeSlots,
  shopeeSpans,
  shopeeSpread,
  shopeeTargetBridge,
  shopeeTopSessions,
  streamsOf,
  type ShopeeFactor,
  type ShopeeInsightPage,
  type ShopeeKmKey,
  type ShopeeTab
} from "../../lib/report/shopeePages";
import { OrdersPage } from "./report/OrdersPage";
import { TrafficPage } from "./report/TrafficPage";
import { trafficSheets } from "./traffic/TrafficPanels";
import { AffiliateSalesPage, affSalesSheets } from "./report/AffiliateSales";
import { orderSheets } from "./orders/OrderPanels";
import { cancelView } from "../../lib/orders/orderView";
import { moneyLeft } from "../../lib/report/monthChanges";
import { flowNav, FlowPage, flowPageOf, FlowPart, isClassicReport, type FlowPageId, type PageId } from "./report/flow";
import { SlotsPage } from "./report/SlotsPage";
import { NextActions } from "./report/NextActions";
import "./report/demo.css";
import { byLang, enCount, monthLong, numLocale, t as tr } from "../../lib/displayLang";

// Report Tháng SHOPEE (migration 0139) — từ tối 29/10/2026 DÙNG CHUNG trang của report TikTok: Tổng quan & KPI (SummaryDemoPage),
// Sản phẩm & khuyến mãi (ProductsPageBody), Host & khung giờ (HostPageBody, đọc ca Shopee trong app như TikTok đọc ca TikTok);
// Key Metrics / Đơn huỷ / Nguyên nhân dựng cùng khung và cùng thứ tự khối với KeyMetricsDemoPage / NmvDemoPage / DemoWhyPage.
// Insight + tiêu đề kết luận dùng chung hàm của TikTok (pageInsights.ts / pageHeadlines.ts) qua lib/report/shopeePages.ts.
// Trang Quảng cáo theo phạm vi dịch vụ (0190) như TikTok. TÊN CHỈ SỐ: cột file Shopee (Viewers, ATC, Sales (Confirmed Order)…) qua
// METRIC, GMV Shopee = Sales(Placed Order) (user chốt 06/10). Chữ gửi brand: "phiên", "YFB".

// 3 trang CẢ SHOP (bản 7, 0193): growth / channels / promo — không có hàm Insight tự động (chỉ khối Insight sửa tay của trang có sẵn).
type ShopeeShopPageId = "growth" | "channels" | "promo" | "changes" | "orders" | "traffic" | "affiliate";
type ShopeePageId = Exclude<ShopeeInsightPage, "slots"> | ShopeeShopPageId;
// Thứ tự trang: Tổng quan, Tăng trưởng & khách, Kênh bán, Key Metrics LIVE, Nguyên nhân, Khuyến mãi & voucher, Sản phẩm, Quảng cáo, Đơn huỷ, Host, Kế hoạch tháng sau.
const SHOPEE_PAGE_IDS: ShopeePageId[] = ["summary", "growth", "channels", "keymetrics", "why", "promo", "changes", "orders", "traffic", "products", "ads", "nmv", "people", "affiliate", "next"];
const sectionMeta = (id: ReportSectionId) => { const { label, title } = SECTIONS.find((x) => x.id === id)!; return { label, title }; };
const SHOP_PAGE_META: Record<ShopeeShopPageId, { label: string; title: string }> = byLang(() => ({
  growth: { label: tr("Tăng trưởng & khách", "Growth & customers"), title: tr("Tăng trưởng & khách hàng", "Growth & customers") },
  channels: { label: tr("Kênh bán", "Sales channels"), title: tr("Kênh bán", "Sales channels") },
  promo: { label: tr("Khuyến mãi & voucher", "Promotions & vouchers"), title: tr("Khuyến mãi & voucher", "Promotions & vouchers") },
  changes: sectionMeta("changes"),
  orders: sectionMeta("orders"),
  traffic: sectionMeta("traffic"),
  affiliate: sectionMeta("affiliate")
}));
const noInsight = (id: ShopeePageId): id is ShopeeShopPageId => id in SHOP_PAGE_META;
// Nhãn/tiêu đề lấy từ SECTIONS của TikTok; riêng trang "nmv": Shopee không có Refund rate/NMV mà có Sales (Confirmed Order).
const PAGES: { id: ShopeePageId; label: string; title: string }[] = byLang(
  () =>
    SHOPEE_PAGE_IDS.map((id) =>
      noInsight(id)
        ? { id, ...SHOP_PAGE_META[id] }
        : id === "nmv"
          ? { id, label: tr("Đơn huỷ", "Cancellations"), title: tr(`Đơn huỷ & ${METRIC.salesConfirmed}`, `Cancellations & ${METRIC.salesConfirmed}`) }
          : { id, label: SECTIONS.find((x) => x.id === id)!.label, title: SECTIONS.find((x) => x.id === id)!.title }
    ),
  []
);
// Chỉ các trang có Insight tự động (3 trang cả shop không có) — shopeeHeadlines duyệt theo khoá của bảng này.
const PAGE_LABEL = byLang(() => Object.fromEntries([...PAGES.filter((p) => !noInsight(p.id)), { id: "slots", label: tr("Khung giờ", "Time slots") }].map((p) => [p.id, p.label])) as Record<ShopeeInsightPage, string>);
const SHOPEE = PLATFORM_PROFILES.Shopee.id;

const TAB_CLS: Record<string, string> = { daily: "g-daily", dday: "g-dday", midmonth: "g-mm", payday: "g-pd" };
const pct = (v: number | null | undefined, d = 1) => (v == null ? "—" : `${fmtFixed(v, d)}%`);
const sgnP = (v: number | null | undefined) => (v == null ? "—" : fmtP(v, 0));
const signedM = (v: number) => (v >= 0 ? "+" : "") + fmtM(v);
const nf = (v: number) => Math.round(v).toLocaleString(numLocale());
const durLabel = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}m${String(Math.round(sec % 60)).padStart(2, "0")}s` : `${Math.round(sec)}s`);
const nextMonthOf = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const prevMonthOf = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const lastDayOf = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo, 0).getDate();
};

/** Trục cầu GMV: đáy thấp hơn bước thấp nhất ~0,7 biên độ, làm tròn theo bậc của số (Shopee có brand vài chục triệu/tháng). */
function bridgeAxis(from: number, steps: number[]) {
  const runs = [from];
  for (const s of steps) runs.push(runs[runs.length - 1] + s);
  const lo = Math.min(...runs), hi = Math.max(...runs), span = Math.max(hi - lo, from * 0.05, 1);
  const unit = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(hi, 1))) - 1));
  return { min: Math.max(0, Math.floor((lo - 0.7 * span) / unit) * unit), max: Math.ceil((hi + 0.33 * span) / unit) * unit };
}

/** Phễu theo phiên (Live List): Viewers → ATC → Orders, cùng hai cách xem với Phễu LIVE của TikTok. */
const FunnelPanel: React.FC<{ stages: { label: string; prev: number; cur: number }[]; ratios: { n: string; d: string; p: number | null; c: number | null }[]; prevShort: string }> = ({ stages, ratios, prevShort }) => {
  const chg = (p: number, c: number) => (p > 0 ? (c / p - 1) * 100 : null);
  const rch = ratios.map((r) => (r.p != null && r.c != null && r.p > 0 ? (r.c / r.p - 1) * 100 : null));
  const sig = isBigChange;
  // 27/11: bỏ kiểu xem "Chỉ số hoá" (cùng TikTok).
  const cls = (v: number | null) => (v == null || !sig(v) ? "nt" : v > 0 ? "up" : "dn");
  return (
    <div className="pn">
      <div className="pnh">{tr("Phễu của phiên live", "Live session funnel")}</div>
      <div className="pns">{tr("Live List theo phiên. Chuỗi chuyển đổi: số tuyệt đối của từng bậc và tỷ lệ giữa các bậc, so với tháng trước.", "Live List by session. Conversion chain: absolute numbers per step and the rates between steps, vs last month.")}</div>
        <div className="pipe" style={{ display: "flex" }}>
          {stages.map((s, i) => {
            const r = ratios[i];
            const rc = rch[i] ?? null;
            return (
              <React.Fragment key={s.label}>
                <div className="stg">
                  <div className="n">{s.label}</div>
                  <div className="v">{nf(s.cur)}</div>
                  <div className="p">{prevShort}: {nf(s.prev)}</div>
                  <div className="nt" style={{ marginTop: 6, fontSize: 12 }}>{sgnP(chg(s.prev, s.cur))}</div>
                </div>
                {r && (
                  <div className={`arw${sig(rc) ? " sig" : ""}`}>
                    <div className="n" style={{ fontWeight: 700 }}>{r.n}</div>
                    <div className="rt">{pct(r.c, 2)}</div>
                    <div className="ar">→</div>
                    <div>{prevShort}: {pct(r.p, 2)}</div>
                    <div className={cls(rc)} style={{ fontWeight: 700 }}>{sgnP(rc)}</div>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      <DemoTable
        html={tbl(
          [tr("Tỷ lệ", "Rate"), prevShort, tr("Tháng này", "This month"), "±"],
          ratios.map((r, i) => [`${r.n} (${r.d})`, pct(r.p, 2), { t: pct(r.c, 2), c: cls(rch[i]) }, { t: sgnP(rch[i]), c: cls(rch[i]) }])
        )}
      />
    </div>
  );
};

interface Props {
  brandId: string;
  brandName: string;
  month: string;
  snapshot: ShopeeReportSnapshot;
  report: BrandMonthlyReport | null;
  canManage: boolean;
  onReportChange: (r: BrandMonthlyReport) => void;
  /** Ca trong app (mọi sàn) — trang Host đọc ca Shopee trực tiếp như report TikTok đọc ca TikTok. */
  liveSessions: LiveSession[];
  /** Ca chờ đăng ký sống — để Kế Hoạch Tháng sau biết ca nào đã huỷ. */
  shiftSlots?: ShiftSlot[];
  /** Phạm vi dịch vụ brand × Shopee (0190): Ads ngoài phạm vi ⇒ không có trang Quảng cáo; brand tự live ⇒ nhãn số tổng
   *  "gồm phiên brand tự live" khi Live List có ≥3% GMV ngoài ca YFB. Shopee chưa có trang Affiliate nên công tắc đó chỉ hiện ở dòng phạm vi. */
  scope: ReportScope;
  /** Bản xuất gửi brand: hiện đủ trang trong một DOM (file HTML/PDF tách trang bằng `section#mr-*`). */
  showAll?: boolean;
}

export const ShopeeMonthlyReportTabs: React.FC<Props> = ({ brandId, brandName, month, snapshot: s, report, canManage, onReportChange, liveSessions, shiftSlots = [], scope, showAll = false }) => {
  const h = s.headline;
  const o = s.overview;
  const { showToast } = useToast();
  const [pickedKmTab, setPickedKmTab] = useState<ShopeeTab>("all");
  const pm = useMemo(() => shopeePageModel(s), [s]);
  const kmTabs: ShopeeTab[] = (["all", ...SHOPEE_BUCKETS] as ShopeeTab[]).filter((k) => k === "all" || pm.km[k].sessions.some((n) => n > 0));
  const kmTab: ShopeeTab = kmTabs.includes(pickedKmTab) ? pickedKmTab : "all";
  // Ads ngoài phạm vi dịch vụ (0190) ⇒ bỏ lời nhắc thiếu file Ads.
  const opsNotes = useMemo(() => (canManage ? shopeeNotes(s, "ops").filter((t) => scope.ads || !/file Ads/.test(t)) : []), [canManage, s, scope.ads]);
  const months = pm.model.months;
  const lastIdx = months.length - 1;
  const cut = pm.model.cutDay;
  const prevMonth = prevMonthOf(month);
  const kmRow = (key: ShopeeKmKey, tab: ShopeeTab = "all") => pm.km[tab].rows.find((r) => r.def.key === key);
  const kmVal = (key: ShopeeKmKey) => kmRow(key)?.values[lastIdx] ?? null;
  const kmChg = (key: ShopeeKmKey) => kmRow(key)?.changes[lastIdx] ?? null;
  const scoreAll = pm.score.find((r) => r.key === "all");

  // ---- Kế hoạch tháng sau: đọc thẳng Kế Hoạch Tháng Shopee (nguồn duy nhất), như report TikTok — không vào bản chụp.
  const nextMonth = nextMonthOf(month);
  const [nextPlan, setNextPlan] = useState<{ plan: BrandMonthPlan; slots: BrandMonthPlanSlot[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchMonthPlan(brandId, nextMonth, "Shopee")
      .then((r) => !cancelled && setNextPlan(r))
      .catch(() => !cancelled && setNextPlan(null));
    return () => {
      cancelled = true;
    };
  }, [brandId, nextMonth]);
  const nextCancelled = useMemo(
    () => cancelledPlan(nextMonth, nextPlan?.slots ?? [], shiftSlots, liveSessions.filter((x) => x.brandId === brandId && platformOf(x) === SHOPEE), todayVn()),
    [nextPlan, nextMonth, shiftSlots, liveSessions, brandId]
  );
  const nextAlloc = useMemo(() => (nextPlan && nextPlan.slots.length > 0 ? planCampAllocation(nextPlan.slots, "Shopee", effectiveCamp(nextPlan.plan.campRanges), nextCancelled.ids) : null), [nextPlan, nextCancelled]);

  // Hàng của bảng Kế hoạch Target Live — khối Insight trang Tháng sau đọc đúng các hàng này.
  const nextRows = useMemo(() => SHOPEE_BUCKETS.map((key) => {
    const a = nextAlloc?.find((x) => x.key === key);
    const c = pm.score.find((r) => r.key === key);
    return { key, name: SHOPEE_TAB_LABEL[key], achieved: c?.gmvPerHour ?? null, sessionsCur: c?.sessions ?? 0, plan: a && (a.slots > 0 || a.target > 0) ? { hours: a.hours, target: a.target, slots: a.slots } : undefined };
  }), [nextAlloc, pm.score]);
  const nextTotal = useMemo(() => ({ key: "all", name: tr("Cả tháng", "Whole month"), achieved: scoreAll?.gmvPerHour ?? null, sessionsCur: scoreAll?.sessions ?? 0 }), [scoreAll]);

  // ---- Host: ca Shopee của brand trong app (cùng các hàm của report TikTok), loại ngày theo khung camp của từng tháng trong bản chụp.
  const bucketAny = useMemo(() => {
    const byMonth = new Map(months.map((m) => [m.month, m]));
    return (d: string): CampDayBucket => {
      const m = byMonth.get(d.slice(0, 7));
      return m ? bucketOfDate(m, d) : resolveCampBucketType(d, "Shopee");
    };
  }, [months]);
  const shopeeSessions = useMemo(
    () => filterSessions(liveSessions.filter((x) => x.brandId === brandId && platformOf(x) === SHOPEE && x.status === "Completed"), {}),
    [liveSessions, brandId]
  );
  const completed = useMemo(() => {
    const end = cut != null ? `${month}-${String(cut).padStart(2, "0")}` : `${month}-31`;
    return shopeeSessions.filter((x) => x.date >= `${month}-01` && x.date <= end);
  }, [shopeeSessions, month, cut]);
  const hostDayType = useMemo(() => byHostDayType(completed, bucketAny), [completed, bucketAny]);

  // ---- Phiên Live List ngoài ca YFB (30/10): Live List là mọi phiên của tài khoản shop ⇒ đo phần không trùng ca YFB nào.
  // Mọi ca Shopee của brand trừ ca huỷ (ca chưa bấm Hoàn thành vẫn là giờ YFB đứng live).
  const outside = useMemo(
    () => shopeeOutsideYfb(s.streams, liveSessions.filter((x) => x.brandId === brandId && platformOf(x) === SHOPEE)),
    [s.streams, liveSessions, brandId]
  );
  const outsideBig = outside.share != null && outside.share >= OUTSIDE_YFB_LABEL_SHARE;
  const gmvLabel = scope.inhouseLive && outsideBig ? `${SM.gmv} ${tr("(gồm phiên brand tự live)", "(incl. brand in-house sessions)")}` : SM.gmv;
  const scopeLine = [
    [!scope.ads && "Ads", !scope.affiliate && "Affiliate"].some(Boolean) ? `ngoài phạm vi YFB: ${[!scope.ads && "Ads", !scope.affiliate && "Affiliate"].filter(Boolean).join(", ")}` : null,
    scope.inhouseLive ? "brand có tự live cùng tài khoản" : null
  ].filter(Boolean).join(" · ");
  const outsideLine =
    outside.total > 0
      ? `Live List tháng này: ${outside.streams}/${outside.total} phiên ngoài ca YFB${outside.gmv > 0 || outside.hours > 0 ? ` (${outside.hours.toLocaleString(numLocale(), { maximumFractionDigits: 1 })} giờ, ${fmtM(outside.gmv)}${outside.share != null ? `, ${fmtP(outside.share, 1, false)} ${SM.gmv}` : ""})` : ""}${
          scope.inhouseLive
            ? outsideBig
              ? ` — số tổng ghi "gồm phiên brand tự live".`
              : ` — dưới ${OUTSIDE_YFB_LABEL_SHARE}% nên giữ nhãn ${SM.gmv}.`
            : outsideBig
              ? ` — nếu là brand tự live, bật "Brand có tự live cùng tài khoản" ở CRM → Hợp đồng & giá; nếu là ca YFB thiếu, thêm ca.`
              : "."
        }`
      : null;
  const hostTeam = useMemo(() => dayTypeTeamTotals(hostDayType, { sessions: completed, bucketOf: bucketAny }), [hostDayType, completed, bucketAny]);
  const hostPeer = useMemo(() => {
    const rows = new Map<string, HostInsightRow>();
    for (const b of SHOPEE_BUCKETS) {
      for (const r of splitUnassignedHost(byHost(completed.filter((x) => bucketAny(x.date) === b))).ranked) {
        const cur = rows.get(r.key) ?? { name: r.label, gmv: 0, hours: 0, byBucket: {} };
        cur.gmv += r.gmv;
        cur.hours += r.hours;
        cur.byBucket[b] = { gmv: r.gmv, hours: r.hours };
        rows.set(r.key, cur);
      }
    }
    const keys = [...rows.keys()];
    const list = [...rows.values()];
    const peer = hostVsPeer(list);
    return { rows: list, vsPeer: new Map(keys.map((k, i) => [k, peer[i].vsPeer])) };
  }, [completed, bucketAny]);
  const reliability = useMemo(() => hostReliability(shopeeSessions, bucketAny), [shopeeSessions, bucketAny]);
  const relMonths = useMemo(() => new Set(shopeeSessions.map((x) => x.date.slice(0, 7))).size, [shopeeSessions]);
  const unassigned = useMemo(() => splitUnassignedHost(byHost(completed)).unassigned, [completed]);
  const hostQuality = useMemo(() => dataQuality(completed), [completed]);
  const slots = useMemo(() => shopeeSlots(pm), [pm]);
  // Tháng trước cùng cửa sổ ngày: GMV/giờ từng host và cả team (±% ở trang Host). Chưa có trung vị tháng trước nên ô đó không so.
  const hostPrev = useMemo<HostPageData["prev"]>(() => {
    const end = `${prevMonth}-${String(Math.min(cut ?? 31, lastDayOf(prevMonth))).padStart(2, "0")}`;
    const prevSessions = shopeeSessions.filter((x) => x.date >= `${prevMonth}-01` && x.date <= end && x.status === "Completed");
    if (prevSessions.length === 0) return undefined;
    const rows = byHostDayType(prevSessions, bucketAny);
    return {
      // Host dưới 5 phiên tháng trước: số tháng trước quá nhiễu để so (audit 29/11: Thiện +121% từ vài phiên T10) ⇒ không so.
      gphByHost: new Map(rows.map((r) => { const m = dayTypeMetrics(sumDayTypeParts(r.byBucket)); return [r.key, m.sessions >= MIN_RANK_SESSIONS ? m.gmvPerHour : null]; })),
      teamGph: dayTypeMetrics(sumDayTypeParts(dayTypeTeamTotals(rows, { sessions: prevSessions, bucketOf: bucketAny }))).gmvPerHour,
      medianGph: null
    };
  }, [shopeeSessions, prevMonth, cut, bucketAny]);
  const hostShortName = (name: string) => {
    const w = (n: string, k: number) => n.trim().split(/\s+/).slice(-k).join(" ");
    return hostDayType.filter((r) => w(r.name, 1) === w(name, 1)).length > 1 ? w(name, 2) : w(name, 1);
  };
  const periodOf = (m: string) => (cut != null ? `1–${Math.min(cut, lastDayOf(m))}/${m.slice(5)}` : monthShortLabel(m));
  const hostData: HostPageData = {
    rows: hostDayType,
    team: hostTeam,
    vsPeer: hostPeer.vsPeer,
    reliability: new Map(reliability.map((r) => [r.key, r])),
    relMonths,
    prev: hostPrev,
    shortName: hostShortName,
    slots: slots.map((r) => {
      const c = pctChange(r.prev.gmvPerHour, r.cur.gmvPerHour);
      return { label: r.label, prevN: r.prev.n, curN: r.cur.n, prev: r.prev.gmvPerHour, cur: r.cur.gmvPerHour, change: c, tone: changeTone(c, true) as "up" | "down" | "flat" };
    }),
    spread: shopeeSpread(s),
    top: shopeeTopSessions(s),
    prevPeriod: periodOf(prevMonth),
    curPeriod: periodOf(month),
    prevMonthLabel: monthShortLabel(prevMonth),
    curMonthLabel: monthShortLabel(month),
    variant: "shopee"
  };

  // ---- Sản phẩm: Product List → bảng Top SKU của TikTok (hạng so với tháng trước).
  const sku = useMemo(() => shopeeSkuMoves(s, cut), [s, cut]);
  const skuPoints = useMemo<ScatterPoint[]>(() => {
    const rows = sku?.rows ?? [];
    const byName = new Map(s.products.top.map((x) => [x.name, x]));
    const clicks = rows.reduce((a, r) => a + (byName.get(r.name)?.clicks ?? 0), 0);
    const kept = rows.filter((r) => r.ctor != null && (byName.get(r.name)?.clicks ?? 0) > 0 && clicks > 0);
    const labels = distinctSkuLabels(kept.map((r) => r.name));
    return kept
      .map((r, i) => ({ key: r.name, label: labels[i], full: r.name, x: ((byName.get(r.name)!.clicks) / clicks) * 100, y: r.ctor!, size: r.gmv, tone: r.prevRank == null ? "flat" : r.rank < r.prevRank ? "up" : r.rank > r.prevRank ? "down" : "flat" }));
  }, [sku, s.products.top]);
  const skuCur = useMemo(() => shopeeSkuSlices(s, cut).cur, [s, cut]);
  const productsData: ProductsPageData = {
    sku,
    skuRank: skuCur,
    gift: null,
    giftSlice: null,
    giftByMonth: [],
    giftMonthLabels: [],
    giftPeriodLabel: "",
    giftMaxPriceLabel: "",
    promo: null,
    prevMonthNo: Number(prevMonth.slice(5)),
    points: skuPoints,
    variant: "shopee"
  };

  const classic = isClassicReport(report);
  // ---- Insight 4 khối + tiêu đề kết luận (khoá pg_<trang>, sàn Shopee) — chung hàm với TikTok.
  const relByName = useMemo(() => new Map(reliability.map((r) => [r.name, r])), [reliability]);
  const auto: Record<ShopeeInsightPage, InsightBlocks> = useMemo(
    () =>
      shopeeInsights(s, pm, {
        hosts: hostPeer.rows
          .filter((x) => x.hours > 0 && x.gmv > 0)
          .flatMap((x) => {
            const r = relByName.get(x.name);
            return r ? [{ name: x.name, verdict: r.verdict, ci: reliabilityText(r), sessions: r.sessions, borderline: isBorderline(r) }] : [];
          }),
        relMonths,
        nextLabel: monthLong(nextMonth),
        hasNextPlan: !!nextPlan && planSlotTargetSum(nextPlan.slots) > 0,
        nextGaps: planGaps(nextRows, nextTotal),
        nextUnpriced: nextPlan && planSlotTargetSum(nextPlan.slots) <= 0 && nextPlan.slots.length > nextCancelled.count ? { sessions: nextPlan.slots.length - nextCancelled.count, hours: planSums(nextRows).hours, achieved: scoreAll?.gmvPerHour ?? null } : null,
        withAds: scope.ads,
        splitHours: !classic
      }),
    [s, pm, hostPeer, relByName, relMonths, nextMonth, nextPlan, nextRows, nextTotal, nextCancelled.count, scoreAll?.gmvPerHour, scope.ads, classic]
  );
  const heads = useMemo(() => shopeeHeadlines(s, pm, auto, PAGE_LABEL), [s, pm, auto]);
  const insight = (page: ShopeeInsightPage) => (
    <DemoInsight
      auto={auto[page]}
      label={PAGE_LABEL[page]}
      note={report?.sectionNotes?.[pageNoteKey(page)]}
      computedAt={s.computedAt}
      canManage={canManage}
      onSave={async (text) => onReportChange(await saveMonthlyReportSectionNote(brandId, `${month}-01`, pageNoteKey(page), text, "Shopee"))}
    />
  );

  // ---- Trang hiện (cùng luật report TikTok): trang không có số thì ẩn với brand, ops vẫn thấy kèm lời nhắc tải file.
  const cancel = useMemo(() => shopeeCancelMonths(pm), [pm]);
  const fullAds = hasShopeeAds(s.adsSuite) && !!(s.adsSuite!.shop || s.adsSuite!.product);
  const missingAds = [!s.adsSuite?.live && !s.ads && "Livestream Ads", !s.adsSuite?.shop && "Shop+ Ads", !s.adsSuite?.product && "Product Ads"].filter(Boolean) as string[];
  const shop = s.shop ?? null;
  const shopPrev = s.shopPrev ?? null;
  const shopHeads = shopeeShopHeadlines(shop, shopPrev);
  const trend = shopeeShopTrend(shop, month, s.shopHistory);
  const shopProps = { shop, prev: shopPrev, trend, prevLabel: monthLong(prevMonth), monthDays: lastDayOf(month), canManage };
  const shown: Record<ShopeePageId, boolean> = {
    summary: true,
    // 3 trang cả shop luôn có (user chốt 31/10: report luôn đủ trang dù brand chưa tải file; thiếu file thì khung báo cần file nào).
    growth: true,
    channels: true,
    promo: true,
    changes: canManage || !!s.changes?.days.length,
    orders: canManage || !!s.orders?.cur,
    traffic: canManage || !!s.traffic?.cur,
    affiliate: scope.affiliate && (canManage || !!s.affiliate?.cur),
    keymetrics: true,
    nmv: canManage || cancel.some((c) => c.cancelRate != null),
    why: true,
    products: canManage || s.products.count > 0 || !!s.promo || !!shop?.products,
    people: true,
    ads: scope.ads && (canManage || !!s.ads || hasShopeeAds(s.adsSuite)),
    next: true
  };
  const visible = PAGES.filter((p) => shown[p.id]);
  const hasPromo = !!shop && !!(shop.discount || shop.voucher || trend.some((m) => m.discountSales != null || m.voucherSales != null));
  const nav = flowNav({
    summary: true, changes: shown.changes, people: true, slots: canManage || hostData.slots.some((x) => x.cur != null) || !!s.orders?.cur, products: shown.products || hasPromo,
    customers: !!shop || shown.orders || shown.traffic || shown.nmv, ads: shown.ads, affiliate: shown.affiliate, next: true, keymetrics: true
  });
  const pages: { id: ShopeePageId | FlowPageId; label: string }[] = classic ? visible : nav.pages;
  const ids = pages.map((p) => p.id);
  const hashPage = () => {
    const m = typeof window === "undefined" ? null : /^#mr-(\w+)/.exec(window.location.hash);
    const id = m && (classic ? m[1] : flowPageOf(m[1]));
    return id && (ids as string[]).includes(id) ? (id as ShopeePageId | FlowPageId) : null;
  };
  const [pageState, setPageState] = useState<ShopeePageId | FlowPageId>(() => (showAll ? "summary" : hashPage() ?? "summary"));
  const curPage: ShopeePageId | FlowPageId = ids.includes(pageState) ? pageState : ids[0];
  const curIdx = ids.indexOf(curPage);
  const topRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const goPage = (id: PageId) => {
    setPageState(id as ShopeePageId | FlowPageId);
    if (!showAll) window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#mr-${id}`);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start" }));
  };
  useEffect(() => {
    if (showAll) return;
    const onHash = () => {
      const id = hashPage();
      if (id) setPageState(id);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  });
  const secStyle = (id: ShopeePageId | FlowPageId): React.CSSProperties => ({ display: showAll || id === curPage ? undefined : "none" });
  const secNo = (id: ShopeePageId) => (classic ? String(ids.indexOf(id) + 1) : nav.no(id));
  const secTitle = (id: ShopeePageId) => (classic ? PAGES.find((p) => p.id === id)!.title : nav.title(id));
  const rail = pages.map((p) => ({ id: p.id as PageId, label: p.label }));
  const fileHint = (what: string) => (canManage ? `Chưa có file ${what} của tháng này — tải lên ở ${what.startsWith("Live List") ? "Chốt số ca" : "Dữ Liệu Gốc"}.` : tr("Chưa có số liệu cho phần này trong tháng.", "No data for this section this month yet."));
  const warnBox = (children: React.ReactNode) => (
    <div className="rounded-xl px-3 py-2 text-[12px]" style={{ background: `${alpha(PAL.gold, 8)}`, color: PAL.gold, border: `1px solid ${alpha(PAL.gold, 27)}` }} data-export-hide>
      {children}
    </div>
  );
  const winNote = cut != null ? `1–${cut}` : null;
  const liveByDate = useMemo(() => {
    const m = new Map<string, { hours: number; liveGmv: number }>();
    for (const x of s.streams) {
      const d = m.get(x.date) ?? { hours: 0, liveGmv: 0 };
      m.set(x.date, { hours: d.hours + x.hours, liveGmv: d.liveGmv + x.gmv });
    }
    if (!m.size) for (const [d, hours, liveGmv] of s.changes?.live ?? []) m.set(d, { hours, liveGmv });
    return m;
  }, [s.streams, s.changes]);
  const liveMetricsByDate = useMemo(() => {
    const acc = new Map<string, { gmv: number; hours: number; orders: number; views: number }>();
    for (const x of s.streams) {
      const cur = acc.get(x.date) ?? { gmv: 0, hours: 0, orders: 0, views: 0 };
      cur.gmv += x.gmv;
      cur.hours += x.hours;
      cur.orders += x.orders;
      cur.views += x.viewers;
      acc.set(x.date, cur);
    }
    const out = new Map<string, DailyLiveMetrics>();
    for (const [d, v] of acc) {
      out.set(d, {
        gmv: v.gmv,
        hours: v.hours,
        gmvPerHour: v.hours > 0 ? v.gmv / v.hours : null,
        viewsPerHour: v.hours > 0 && v.views > 0 ? v.views / v.hours : null,
        err: null,
        liveCtr: null,
        ctor: null,
        aov: v.orders > 0 ? v.gmv / v.orders : null
      });
    }
    return out;
  }, [s.streams]);
  // Cột từng ngày đã trừ đơn hủy ⇒ phần live lấy Sales(Confirmed Order) cho cùng cách tính. Các kênh khác Shopee không cho số đã trừ hủy theo ngày.
  const showAds = shown.ads;
  const boardInput = (): BoardInput => {
    const spent = (s.changes?.days ?? []).filter((d) => d.ads != null);
    return {
      parts: s.days.length ? [{ key: "live", label: "Livestream", color: CH_COLOR.sellerLive, daily: new Map(s.days.map((d) => [d.date, d.salesConfirmed])) }] : [],
      ads: showAds && spent.length ? new Map(spent.map((d) => [d.date, d.ads!])) : null,
      book: s.orders?.cur ?? null
    };
  };

  // ======================= 2 · Key Metrics (cùng khung KeyMetricsDemoPage) =======================
  const kmTable = pm.km[kmTab];
  const kmRows: TableRow[] = [];
  for (const g of SHOPEE_KM_GROUPS) {
    const rs = kmTable.rows.filter((r) => r.def.group === g.group);
    if (!rs.length) continue;
    kmRows.push({ grp: g.label });
    for (const r of rs) {
      kmRows.push([
        r.def.label,
        ...r.values.map((v) => fmtShopeeKm(r.def.kind, v)),
        ...r.changes.slice(1).map((c, i) => (c == null ? "—" : { t: fmtP(c, 0), c: r.tones[i + 1] === "up" ? "up" : r.tones[i + 1] === "down" ? "dn" : r.tones[i + 1] === "neutral" && isBigChange(c) ? (c > 0 ? "up" : "dn") : "nt" }))
      ]);
    }
  }
  const kmHead = [tr("Chỉ số", "Metric"), ...months.map((m) => monthShortLabel(m.month)), ...months.slice(1).map((m, i) => `${monthShortLabel(m.month)} ${tr("so với", "vs")} ${monthShortLabel(months[i].month)}`)];

  // ======================= 3 · Đơn huỷ =======================
  const cancelCur = cancel[cancel.length - 1];
  const cancelPrev = cancel.length >= 2 ? cancel[cancel.length - 2] : null;
  const cancelMax = Math.max(...cancel.map((c) => c.gmv), 1);
  const cancelBars = hbars(
    cancel.map((c) => ({
      name: monthLong(c.month),
      sub: `${SM.gmv} ${fmtM(c.gmv)} · ${tr("huỷ", "cancelled")} ${c.cancelRate != null ? pct(c.cancelRate, 1) : "—"}`,
      value: c.confirmed / 1e6,
      mark: c.gmv / 1e6,
      text: `${fmtM(c.confirmed)} / ${fmtM(c.gmv)}`
    })),
    Math.ceil((cancelMax * 1.1) / 1e6)
  );
  const cancelDayHtml = tbl(
    [tr("Loại ngày", "Day type"), ...cancel.map((c) => monthShortLabel(c.month)), "±"],
    SHOPEE_BUCKETS.filter((b) => cancel.some((c) => c.byBucket[b].gmv > 0)).map((b) => {
      const rate = (c: (typeof cancel)[number]) => (c.byBucket[b].gmv > 0 && c.byBucket[b].confirmed > 0 ? (1 - c.byBucket[b].confirmed / c.byBucket[b].gmv) * 100 : null);
      const a = cancelPrev ? rate(cancelPrev) : null;
      const z = rate(cancelCur);
      return [
        `${SHOPEE_TAB_LABEL[b]}<br><span class="nt" style="font-size:11px">${cancelCur.byBucket[b].sessions} ${tr("phiên", "sessions")} · ${cancelCur.byBucket[b].orders ?? 0} ${tr("đơn", "orders")}</span>`,
        ...cancel.map((c) => pct(rate(c), 1)),
        a != null && z != null ? { t: `${z - a >= 0 ? "+" : "−"}${fmtFixed(Math.abs(z - a), 1)} ${tr("điểm", "pts")}`, c: "nt" } : "—"
      ];
    })
  );

  // ======================= 4 · Nguyên nhân (cùng khung DemoWhyPage) =======================
  const d = pm.drivers;
  let bridgeHtml = "";
  if (d) {
    const ax = bridgeAxis(d.from, d.parts.map((p) => p.value));
    bridgeHtml = waterfall(
      [
        { l: pm.prevLabel ?? "", v: d.from, t: "total", txt: fmtM(d.from) },
        ...d.parts.map((p) => ({ l: SHOPEE_FACTOR_LABEL[p.key], v: p.value, t: "delta", txt: signedM(p.value) })),
        { l: pm.curLabel, v: d.to, t: "total", txt: fmtM(d.to) }
      ],
      { min: ax.min, max: ax.max, h: 290, pct: true }
    );
  }
  const whyKpis: WhyKpi[] = [
    { key: "gmvPerHour" as const, label: SM.gmvPerHour },
    { key: "viewersPerHour" as const, label: METRIC.viewersPerHour },
    { key: "atcRate" as const, label: METRIC.atcRate },
    { key: "gmvPerAtc" as const, label: SM.gmvPerAtc }
  ].map(({ key, label }) => {
    const r = kmRow(key);
    const c = kmChg(key);
    return {
      label,
      value: r ? fmtShopeeKm(r.def.kind, kmVal(key)) : "—",
      note: `${sgnP(c)} ${tr("so với", "vs")} ${pm.prevLabel ?? tr("tháng trước", "last month")}`,
      color: c == null || !isBigChange(c) ? undefined : c < 0 ? ("red" as const) : ("green" as const)
    };
  });
  const factorCols: ShopeeFactor[] = d && d.parts.some((p) => p.key === "atcRate") ? ["hours", "viewersPerHour", "atcRate", "gmvPerAtc"] : ["hours", "viewersPerHour"];
  const peakRows = classic ? [] : shopeeDailyPeakRows(pm.model);
  const dayNote = peakNote(peakRows, SM.gmvPerHour);
  const dayFactorHtml = pm.dayFactors.length
    ? tbl(
        [tr("Loại ngày", "Day type"), ...factorCols.map((f) => SHOPEE_FACTOR_LABEL[f]), SM.gmvPerHour, tr("Đánh giá", "Assessment")],
        withPeaks(pm.dayFactors, peakRows).map((r) => factorCells(r, SHOPEE_TAB_LABEL[r.key], [...factorCols, "gmvPerHour" as const].map((f) => r.change[f]), r.change.gmvPerHour)),
        [factorCols.length + 2]
      )
    : "";
  // Số đo từng loại ngày (bảng .vt của TikTok): mỗi loại ngày một nhóm cột các tháng, ô tô màu theo thay đổi so với tháng liền trước.
  const absKeys: ShopeeKmKey[] = ["gmv", "hours", "gmvPerHour", "viewersPerHour", "atcRate", "ordersPerAtc", "gmvPerAtc", "abs"];
  const absTabs = SHOPEE_BUCKETS.filter((t) => pm.km[t].sessions.some((n) => n > 0));
  const absHtml =
    months.length >= 2 && absTabs.length
      ? `<thead><tr><th rowspan="2">${tr("Chỉ số", "Metric")}</th>${absTabs.map((t) => `<th class="grpH gs ${TAB_CLS[t]}" colspan="${months.length}">${SHOPEE_TAB_LABEL[t]}</th>`).join("")}</tr><tr>${absTabs
          .map((t) => months.map((m, i) => `<th class="sub${i === 0 ? " gs" : ""} ${TAB_CLS[t]}">${monthShortLabel(m.month)}</th>`).join(""))
          .join("")}</tr></thead><tbody>` +
        absKeys
          .map((k) => {
            const def = pm.km.all.rows.find((r) => r.def.key === k)?.def;
            if (!def) return "";
            return `<tr><td><b>${def.label}</b></td>${absTabs
              .map((t) => {
                const r = kmRow(k, t);
                return months
                  .map((_, i) => {
                    const v = r?.values[i] ?? null;
                    const txt = fmtShopeeKm(def.kind, v);
                    if (i === 0) return `<td class="cellc base gs ${TAB_CLS[t]}">${txt}</td>`;
                    const c = r?.changes[i] ?? null;
                    const tone = r?.tones[i];
                    const st = c == null || !isBigChange(c) ? "" : heat(c, 30) + (tone === "up" || tone === "down" ? ";box-shadow:inset 0 0 0 1.5px var(--cream);font-weight:800" : "");
                    return `<td class="cellc" style="${st}">${txt}${c != null ? `<small>${fmtP(c)}</small>` : ""}</td>`;
                  })
                  .join("");
              })
              .join("")}</tr>`;
          })
          .join("") +
        "</tbody>"
      : "";
  const funnel = useMemo(() => {
    if (months.length < 2) return null;
    const a = shopeeCounts(streamsOf(months[lastIdx - 1], "all", cut));
    const b = shopeeCounts(streamsOf(months[lastIdx], "all", cut));
    if (!(a.rich.atc > 0 && b.rich.atc > 0)) return null;
    return {
      stages: [
        { label: METRIC.viewers, prev: a.rich.viewers, cur: b.rich.viewers },
        { label: METRIC.atc, prev: a.rich.atc, cur: b.rich.atc },
        { label: `${METRIC.orders} (Placed Order)`, prev: a.rich.orders, cur: b.rich.orders }
      ],
      ratios: [
        { n: METRIC.atcRate, d: `${METRIC.atc} ÷ ${METRIC.viewers}`, p: (a.rich.atc / a.rich.viewers) * 100, c: (b.rich.atc / b.rich.viewers) * 100 },
        { n: `${METRIC.orders}/${METRIC.atc}`, d: `${METRIC.orders} ÷ ${METRIC.atc}`, p: (a.rich.orders / a.rich.atc) * 100, c: (b.rich.orders / b.rich.atc) * 100 }
      ]
    };
  }, [months, lastIdx, cut]);
  // Phễu overview: số lượng + tỷ lệ từng bước. Có overview tháng trước ⇒ thêm cột ±%: số lượng chỉ so khi tháng báo cáo đủ ngày
  // (file overview là số cả kỳ, tháng còn dở so với tháng đủ là sai), tỷ lệ so luôn được.
  const overviewRows = (x: NonNullable<typeof o>): [string, number, number | null, string][] => [
    [METRIC.viewers, x.viewers, null, ""],
    [METRIC.engagedViewers, x.engaged, x.viewers > 0 ? (x.engaged / x.viewers) * 100 : null, `÷ ${METRIC.viewers}`],
    ["Product Impressions", x.productImpressions, null, ""],
    ["Product Clicks", x.productClicks, x.productImpressions > 0 ? (x.productClicks / x.productImpressions) * 100 : null, "÷ Product Impressions (CTR)"],
    [METRIC.atc, x.atc, x.viewers > 0 ? (x.atc / x.viewers) * 100 : null, `÷ ${METRIC.viewers} (${METRIC.atcRate})`],
    [`${METRIC.orders} (Placed Order)`, x.ordersPlaced, x.atc > 0 ? (x.ordersPlaced / x.atc) * 100 : null, `÷ ${METRIC.atc}`]
  ];
  const overviewPrevRows = o && s.overviewPrev ? overviewRows(s.overviewPrev) : null;
  const ovCountCmp = overviewPrevRows != null && cut == null;
  const ovChg = (p: number | null | undefined, v: number | null | undefined): { t: string; c: string } | string => {
    if (p == null || v == null || !(p > 0)) return "—";
    const c = (v / p - 1) * 100;
    return { t: `${c < 0 ? "−" : "+"}${fmtFixed(Math.abs(c), 0)}%`, c: !isBigChange(c) ? "nt" : c > 0 ? "up" : "dn" };
  };
  const overviewHtml = o
    ? tbl(
        [tr("Bước", "Step"), tr("Số lượng", "Count"), ...(ovCountCmp ? [`± ${monthShortLabel(prevMonth)}`] : []), tr("Tỷ lệ", "Rate"), ...(overviewPrevRows ? [`± ${monthShortLabel(prevMonth)}`] : []), tr("Cách tính", "Formula")],
        // ATC trên Shopee bấm được từ nhiều chỗ (giỏ hàng nổi, ghim sản phẩm) nên có thể lớn hơn Product Clicks — tỷ lệ ATC tính trên Viewers.
        overviewRows(o).map(([l, v, r, how], i) => [
          `<b>${l}</b>`,
          fmtInt(v),
          ...(ovCountCmp ? [ovChg(overviewPrevRows![i][1], v)] : []),
          r != null ? pct(r, 2) : "—",
          ...(overviewPrevRows ? [r != null ? ovChg(overviewPrevRows[i][2], r) : "—"] : []),
          { t: how, c: "nt" }
        ])
      )
    : "";
  const sourcesHtml = o && o.sources.length
    ? tbl(
        ["Traffic Source", METRIC.salesRatio, "Sales (Placed Order)", METRIC.liveViewers, METRIC.engagedViewers],
        [...o.sources].filter((x) => x.salesPlaced > 0 || x.viewers > 0).sort((a, b) => b.salesPlaced - a.salesPlaced).map((x) => [`<b>${platformName(x.key)}</b>`, pct(x.salesRatioPct, 0), fmtM(x.salesPlaced), fmtInt(x.viewers), fmtInt(x.engaged)])
      )
    : "";

  // ======================= Đầu trang Sản phẩm / Host / Ads / Tháng sau (PageHead như TikTok) =======================
  // Tên Product List của Shopee dài cả câu ⇒ ô Top 1 cắt ở ranh giới từ.
  const productMetrics: PageMetric[] = [...productsKpis(productsData).slice(0, 3).map((m, i) => (i === 0 && sku?.rows[0] ? { ...m, label: `Top 1 · ${shortName(sku.rows[0].name, 44)}` } : m)), ...(s.promo && s.promo.coins > 0 ? [{ label: METRIC.coinsClaimed, value: fmtInt(s.promo.coins), note: `≈ ${fmtVndShort(s.promo.coins)}${h.gmv > 0 ? ` (${pct((s.promo.coins / h.gmv) * 100, 2)} Sales)` : ""}` }] : [])];

  // ======================= Xuất Excel =======================
  const handleExcel = () => {
    const n = (v: number | null | undefined) => (v == null ? "" : Math.round(v * 100) / 100);
    void downloadSheetsAsXlsx(
      [
        { name: "1 Target theo loai ngay", rows: pm.score.map((r) => ({ "Loại ngày": SHOPEE_TAB_LABEL[r.key], Target: n(r.target), "Target tới nay": n(r.targetToDate), Sales: n(r.actual), "% Target": n(r.pct), "Giờ kế hoạch": n(r.planHours), "Giờ live": n(r.hours), Phiên: r.sessions, "Sales/giờ kế hoạch": n(r.requiredPerHour), "Sales/giờ": n(r.gmvPerHour) })) },
        ...SHOPEE_TABS.filter((t) => pm.km[t].rows.length).map((t) => ({
          name: `2 Key Metrics ${SHOPEE_TAB_LABEL[t]}`,
          rows: pm.km[t].rows.map((r) => ({ "Chỉ số": r.def.label, ...Object.fromEntries(months.map((m, i) => [monthShortLabel(m.month), n(r.values[i])])) }))
        })),
        { name: "3 Don huy", rows: cancel.map((c) => ({ Tháng: monthShortLabel(c.month), Sales: n(c.gmv), "Sales (Confirmed Order)": n(c.confirmed), "% huỷ": n(c.cancelRate) })) },
        { name: "4 Nguyen nhan", rows: (d?.parts ?? []).map((p) => ({ "Yếu tố": SHOPEE_FACTOR_LABEL[p.key], "% đổi": n(p.change), "Đóng góp Sales": n(p.value) })) },
        { name: "5 San pham", rows: s.products.top.map((x, i) => ({ "#": i + 1, "Product(s)": x.name, "Sales(Placed Order)": x.salesPlaced, Orders: x.ordersPlaced, "Product Clicks": x.clicks, ATC: x.atc })) },
        ...changeSheets(s.changes ?? null),
        ...orderSheets(s.orders?.cur ?? null),
        ...trafficSheets(s.traffic?.cur ?? null),
        ...(scope.affiliate ? affSalesSheets(s.affiliate?.cur ?? null) : []),
        { name: "6 Host", rows: hostPeer.rows.map((x) => ({ Host: x.name, "Giờ live": n(x.hours), Sales: n(x.gmv), "Sales/giờ": n(x.hours > 0 ? x.gmv / x.hours : null) })) },
        { name: "6 Khung gio", rows: slots.map((x) => ({ "Khung giờ": x.label, [`Phiên ${monthShortLabel(prevMonth)}`]: x.prev.n, [`Sales/giờ ${monthShortLabel(prevMonth)}`]: n(x.prev.gmvPerHour), [`Phiên ${monthShortLabel(month)}`]: x.cur.n, [`Sales/giờ ${monthShortLabel(month)}`]: n(x.cur.gmvPerHour) })) }
      ],
      `ReportThang_Shopee_${brandName}_${month}.xlsx`.replace(/\s+/g, "_")
    ).catch((e) => showToast(xlsxFailText(e)));
  };

  const extras = skuExtras(sku, s.orders?.cur ?? null, s.changes ?? null);
  const kept = s.changes ? moneyLeft(s.changes) : null;
  // Hai tỷ lệ hủy khác phạm vi và cách tính (số đơn cả shop, giá trị riêng livestream): nói cạnh nhau để không đọc thành hai số chỏi nhau.
  const shopCancel = s.orders?.cur ? cancelView(s.orders.cur) : null;
  const cancelNote = shopCancel && cancelCur?.cancelRate != null
    ? tr(`Toàn shop huỷ ${pct(shopCancel.rate, 0)} số đơn; riêng livestream, phần huỷ bằng ${pct(cancelCur.cancelRate, 0)} giá trị đơn đặt`, `Whole shop: ${pct(shopCancel.rate, 0)} of orders cancelled; livestream only: ${pct(cancelCur.cancelRate, 0)} of placed value cancelled`)
    : null;
  // Từng phần của report. Bố cục cũ: mỗi phần một trang. Flow 7 trang: ghép lại ở `flowBody` bên dưới (cùng khung với TikTok).
  const node: Record<ShopeePageId, () => React.ReactNode> = {
    summary: () => (
      <>
          <SummaryDemoPage
            platform="Shopee"
            no={secNo("summary")}
            title={secTitle("summary")}
            headline={heads.summary}
            month={month}
            partial={cut != null}
            curEndDay={cut ?? lastDayOf(month)}
            prevMonthShort={monthShortLabel(prevMonth)}
            prevEndDay={cut != null ? Math.min(cut, lastDayOf(prevMonth)) : lastDayOf(prevMonth)}
            liveActual={scoreAll?.actual ?? h.gmv}
            noLive={shopeeNoLive(s)}
            liveTargetMonth={scoreAll?.target ?? null}
            liveTargetToDate={scoreAll?.targetToDate ?? null}
            liveProjected={null}
            shop={null}
            gmvPerHour={scoreAll?.gmvPerHour ?? null}
            gmvPerHourChange={kmChg("gmvPerHour")}
            hoursChange={kmChg("hours")}
            gmvChange={kmChg("gmv")}
            scoreChange={Object.fromEntries(SHOPEE_TABS.map((k) => [k, kmRow("gmv", k)?.changes[lastIdx] ?? null]))}
            prevGph={Object.fromEntries(SHOPEE_TABS.map((k) => [k, lastIdx > 0 ? (kmRow("gmvPerHour", k)?.values[lastIdx - 1] ?? null) : null]))}
            bridge={shopeeTargetBridge(pm)}
            score={shopeeScoreRows(pm)}
            spans={shopeeSpans(s)}
            planHours={shopeePlanHours(s, pm)}
            planToDate={scoreAll?.targetToDate != null && scoreAll.planHoursToDate ? { target: scoreAll.targetToDate, hours: scoreAll.planHoursToDate } : null}
            actualHours={Object.fromEntries(pm.score.filter((r) => r.key !== "all").map((r) => [r.key, r.hours]))}
            gmvLabel={gmvLabel}
            channelTable={!(shown.channels && shop?.channels)}
            channelNames={{ total: SHOPEE_SHOP.totalSales, live: "Livestream", sellerLive: SHOPEE_SHOP.sellerLive, affiliateLive: SHOPEE_SHOP.affiliateLive, video: tr("Video (người bán + Affiliate Video)", "Video (seller + Affiliate Video)"), card: SHOPEE_SHOP.productCard }}
            channels={shop?.channels ? { throughDay: shop.throughDay, giftCut: shop.gift?.sales, cur: shopeeShopSplitThrough(shop, shop.throughDay), prev: shopPrev ? shopeeShopSplitThrough(shopPrev, Math.min(shop.throughDay, shopPrev.throughDay)) : null } : undefined}
            insight={insight("summary")}
            kept={!classic && kept ? { left: kept.left, cancel: kept.cancel, refund: kept.refund } : null}
          />
          <ShopeeShopTrendPanel trend={trend} />
          {opsNotes.length > 0 && warnBox(<ul style={{ paddingLeft: 16, listStyle: "disc", margin: 0 }}>{opsNotes.map((t, i) => <li key={i}>Chỉ OPS thấy: {t}</li>)}</ul>)}
      </>
    ),
    growth: () => (
      <>
          <ShopeeGrowthPage no={secNo("growth")} title={secTitle("growth")} headline={shopHeads.growth} {...shopProps} />
      </>
    ),
    channels: () => (
      <>
          <ShopeeChannelsPage no={secNo("channels")} title={secTitle("channels")} headline={shopHeads.channels} {...shopProps} adsElsewhere={shown.ads} />
      </>
    ),
    keymetrics: () => (
      <>
          <DemoPage>
            <DemoHead no={secNo("keymetrics")} title={secTitle("keymetrics")} headline={heads.keymetrics} />
            {s.streams.length === 0 ? (
              <DemoPanel title="Key Metrics"><p className="pns">{fileHint("Live List (…live_stream_list…xlsx)")}</p></DemoPanel>
            ) : (
              <DemoPanel
                title={tr(`${pm.km.all.rows.length} chỉ số qua ${months.length} tháng, ${winNote ? `cùng kỳ ${winNote}` : "tính cả tháng"}`, `${pm.km.all.rows.length} metrics over ${enCount(months.length, "month")}, ${winNote ? `same period ${winNote}` : "full month"}`)}
                sub={tr(
                  `Màu xanh (tốt lên) / đỏ (xấu đi) khi thay đổi từ 10% trở lên so với tháng liền trước. ${METRIC.liveHours} và chỉ số quy mô đi theo giờ (${SM.gmv}, ${METRIC.orders}, ${METRIC.itemsSoldShopee}, ${METRIC.viewers}, ${METRIC.atc}) tô theo chiều: tăng xanh, giảm đỏ.`,
                  `Green (better) / red (worse) when a metric changes 10% or more vs the month before. ${METRIC.liveHours} and volume metrics that follow hours (${SM.gmv}, ${METRIC.orders}, ${METRIC.itemsSoldShopee}, ${METRIC.viewers}, ${METRIC.atc}) are coloured by direction: green up, red down.`
                )}
              >
                {kmTabs.length > 1 && (
                  <div className="tabs" role="tablist" aria-label={tr("Loại ngày", "Day type")} data-export-hide>
                    {kmTabs.map((k) => (
                      <button key={k} type="button" role="tab" aria-selected={k === kmTab} className={k === kmTab ? "on" : undefined} onClick={() => setPickedKmTab(k)}>
                        {k === "all" ? tr("Toàn tháng", "Full month") : SHOPEE_TAB_LABEL[k]}
                      </button>
                    ))}
                  </div>
                )}
                <DemoTable html={tbl(kmHead, kmRows)} id="km" />
                <DemoLegend>
                  <span>
                    {tr(
                      `Số theo phiên trong Live List của Shopee; ${SM.gmv} = Sales(Placed Order) (doanh số đơn đã đặt). Tỷ lệ tự tính: ${METRIC.atcRate} = ATC ÷ Viewers; ${METRIC.orders}/${METRIC.atc} = Orders ÷ ATC; ${SM.gmvPerAtc} = Sales ÷ ATC.`,
                      `Per-session figures from the Shopee Live List; ${SM.gmv} = Sales(Placed Order). Calculated rates: ${METRIC.atcRate} = ATC ÷ Viewers; ${METRIC.orders}/${METRIC.atc} = Orders ÷ ATC; ${SM.gmvPerAtc} = Sales ÷ ATC.`
                    )}
                  </span>
                  <span>
                    {winNote ? tr(`Cùng kỳ ${winNote} mỗi tháng`, `Same period ${winNote} each month`) : tr("Cả tháng", "Full month")} · {tr("số phiên", "sessions")} {months.map((m) => monthShortLabel(m.month)).join(" → ")}: {kmTable.sessions.join(" → ")} {tr("phiên", "sessions")}
                  </span>
                </DemoLegend>
              </DemoPanel>
            )}
            {!classic && dayFactorHtml && (
              <div className="pn">
                <div className="pnh">{tr("Thay đổi các yếu tố theo loại ngày", "Factor changes by day type")}</div>
                <div className="pns">{tr("% thay đổi tháng này so với tháng trước; mỗi loại ngày so với chính nó theo lịch Campaign. Chỉ tô ô thay đổi từ 10% trở lên.", "% change this month vs last month; each day type compared with itself per the Campaign calendar. Only changes of 10% or more are coloured.")}</div>
                {dayNote && <p className="pns"><b>{dayNote}</b></p>}
                <DemoTable html={dayFactorHtml} />
                <div className="legend"><span>{tr(`Màu xanh: tăng · màu đỏ: giảm. ${METRIC.liveHours} do lịch quyết định nên đọc kèm số giờ, không coi là tốt hay xấu.`, `Green: up · red: down. ${METRIC.liveHours} are set by the schedule, so read it alongside the hours, not as good or bad.`)}</span></div>
              </div>
            )}
            {insight("keymetrics")}
          </DemoPage>
      </>
    ),
    why: () => (
      <>
          <WhyHead no={secNo("why")} title={secTitle("why")} headline={peakHeadline(peakRows, SM.gmvPerHour, kmChg("gmvPerHour")) ?? heads.why} kpis={whyKpis} />
          <div className="stk">
            <div className="pn">
              <div className="pnh">{tr(`Đóng góp của từng yếu tố vào thay đổi ${SM.gmv}`, `Each factor's contribution to the ${SM.gmv} change`)}</div>
              <div className="pns">
                Sales = {d ? d.parts.map((p) => SHOPEE_FACTOR_LABEL[p.key]).join(" × ") : `${METRIC.liveHours} × ${METRIC.viewersPerHour} × ${METRIC.atcRate} × ${SM.gmvPerAtc}`} · {pm.prevLabel ?? tr("tháng trước", "last month")} {tr("so với", "vs")} {pm.curLabel} ·{" "}
                {tr(`${d ? d.parts.length : 4} phần cộng đúng mức thay đổi.`, `the ${d ? d.parts.length : 4} parts add up exactly to the change.`)}
              </div>
              {bridgeHtml ? <Html html={bridgeHtml} /> : <p className="pns">{tr("Chưa đủ số liệu của cả 2 kỳ (Giờ live, Viewers, ATC trong Live List) để tách nguyên nhân.", "Not enough data in both periods (live hours, Viewers, ATC in the Live List) to separate causes.")}</p>}
            </div>
            {classic && funnel && <FunnelPanel stages={funnel.stages} ratios={funnel.ratios} prevShort={monthLong(prevMonth)} />}
          </div>
          {classic && dayFactorHtml && (
            <div className="pn">
              <div className="pnh">{tr("Thay đổi các yếu tố theo loại ngày", "Factor changes by day type")}</div>
              <div className="pns">{tr("% thay đổi tháng này so với tháng trước; mỗi loại ngày so với chính nó theo lịch Campaign. Chỉ tô ô thay đổi từ 10% trở lên.", "% change this month vs last month; each day type compared with itself per the Campaign calendar. Only changes of 10% or more are coloured.")}</div>
              {dayNote && <p className="pns"><b>{dayNote}</b></p>}
              <DemoTable html={dayFactorHtml} />
              <div className="legend"><span>{tr(`Màu xanh: tăng · màu đỏ: giảm. ${METRIC.liveHours} do lịch quyết định nên đọc kèm số giờ, không coi là tốt hay xấu.`, `Green: up · red: down. ${METRIC.liveHours} are set by the schedule, so read it alongside the hours, not as good or bad.`)}</span></div>
            </div>
          )}
          {classic && absHtml && (
            <div className="pn">
              <div className="pnh">{tr("Số đo từng loại ngày", "Measures by day type")}</div>
              <div className="pns">
                {tr(
                  `Ô thay đổi từ 10% trở lên so với tháng trước được tô (xanh tăng, đỏ giảm, đậm hơn khi thay đổi lớn). Mỗi loại ngày là một nhóm cột ${months.map((m) => monthShortLabel(m.month)).join(", ")} cùng màu nhận diện.`,
                  `Cells that changed 10% or more vs last month are coloured (green up, red down, darker for larger changes). Each day type is a group of ${months.map((m) => monthShortLabel(m.month)).join(", ")} columns in its own colour.`
                )}
              </div>
              <div className="tw"><table id="dayAbs" className="vt" dangerouslySetInnerHTML={{ __html: absHtml }} /></div>
              <div className="legend"><span>{tr(`${monthShortLabel(months[0].month)} là mốc, không tô · chỉ tô khi thay đổi từ 10% trở lên · xanh tăng, đỏ giảm`, `${monthShortLabel(months[0].month)} is the baseline, not coloured · coloured only from 10% · blue = ${METRIC.liveHours}`)}</span></div>
            </div>
          )}
          {o ? (
            <div className="stk">
              {classic && <div className="pn">
                <div className="pnh">{tr("Phễu chuyển đổi của live (file overview, cả tháng)", "Live conversion funnel (overview file, full month)")}</div>
                <div className="pns">{tr("Shopee chỉ cung cấp Product Impressions / Product Clicks ở cấp cả tháng, không theo phiên.", "Shopee only provides Product Impressions / Product Clicks for the whole month, not per session.")}</div>
                <DemoTable html={overviewHtml} />
                <div className="legend"><span>{METRIC.gpm} {o.gpmPlaced > 0 ? fmtM(o.gpmPlaced) : "—"} · {METRIC.avgViewingDuration} {o.avgViewSec > 0 ? durLabel(o.avgViewSec) : "—"} · {METRIC.pcu} {fmtInt(o.pcu)} · {METRIC.liveNewFollowers} {fmtInt(o.newFollowers)}</span></div>
              </div>}
              {sourcesHtml && (
                <div className="pn">
                  <div className="pnh">{tr("Nguồn traffic của live", "Live traffic sources")}</div>
                  <div className="pns">{tr("Sales và người xem theo Traffic Source dẫn vào phiên live (file overview).", "Sales and viewers by the Traffic Source leading into live sessions (overview file).")}</div>
                  <DemoTable html={sourcesHtml} />
                </div>
              )}
            </div>
          ) : (
            canManage && warnBox(<>Chỉ OPS thấy · Chưa có file overview (overview-v2…csv) của tháng — {classic ? "phễu Product Impressions → Clicks → ATC → Orders và nguồn traffic" : "nguồn traffic của live"} sẽ hiện khi tải lên ở Dữ Liệu Gốc.</>)
          )}
          {insight("why")}
      </>
    ),
    promo: () => (
      <>
          <ShopeePromoPage no={secNo("promo")} title={secTitle("promo")} headline={shopHeads.promo} {...shopProps} />
      </>
    ),
    changes: () => (
      <>
            <MonthChangesPage no={secNo("changes")} title={secTitle("changes")} platform="Shopee" changes={s.changes ?? null} live={liveByDate} canManage={canManage} board={boardInput()} liveMetrics={liveMetricsByDate} />
      </>
    ),
    orders: () => (
      <>
            <OrdersPage no={secNo("orders")} title={secTitle("orders")} platform="Shopee" book={s.orders?.cur ?? null} prev={s.orders?.prev ?? null} camps={s.changes?.camps ?? null} canManage={canManage} {...(classic ? {} : { parts: s.affiliate?.cur ? ["pay"] : ["pay", "creators"], hideItems: !!extras.cancel, note: cancelNote })} />
      </>
    ),
    traffic: () => (
      <>
            <TrafficPage no={secNo("traffic")} title={secTitle("traffic")} platform="Shopee" book={s.traffic?.cur ?? null} prev={s.traffic?.prev ?? null} canManage={canManage} />
      </>
    ),
    products: () => (
      <>
            <PageHead no={secNo("products")} title={secTitle("products")} headline={heads.products} metrics={productMetrics} />
            <ProductsPageBody
              data={productsData}
              canManage={canManage}
              curDaysLabel={cut != null ? ` (1–${cut}/${month.slice(5)})` : ""}
              prevMonthLabel={prevMonth.slice(5)}
              extras={classic ? undefined : extras}
              empty={<p className="text-sm text-center py-6" style={{ color: PAL.muted }}>{fileHint("Product List (…live_product_list…xlsx)")}</p>}
            />
            <ShopeeShopProductsPanel shop={shop} canManage={canManage} />
            {classic && s.promo && (
              <DemoPanel title={tr("Khuyến mãi đã nhận", "Promotions claimed")} sub={tr("File overview: Shopee chỉ cung cấp số lượng đã nhận; 1 xu quy ra 1 đồng, chưa biết xu do shop hay Shopee tài trợ.", "Overview file: Shopee only gives claimed counts; coins are counted at face value and it is not known whether the shop or Shopee funded them.")}>
                <DemoTable html={tbl([METRIC.coinsClaimed, METRIC.shopVoucherClaimed, METRIC.specialLiveVoucherClaimed], [[fmtInt(s.promo.coins), fmtInt(s.promo.vouchers), fmtInt(s.promo.liveVouchers)]])} />
              </DemoPanel>
            )}
            {classic && insight("products")}
      </>
    ),
    ads: () => (
      <>
            <PageHead
              no={secNo("ads")}
              title={secTitle("ads")}
              headline={heads.ads}
              metrics={
                fullAds
                  ? shopeeAdsMetrics(s.adsSuite!, s.adsSuitePrev && hasShopeeAds(s.adsSuitePrev) ? { suite: s.adsSuitePrev, label: monthShortLabel(prevMonth), comparable: cut == null } : null)
                  : s.ads
                  ? [
                      { label: METRIC.expense, value: fmtVndShort(s.ads.expense), note: tr(`${s.ads.campaigns} chiến dịch Live Ads`, `${s.ads.campaigns} Live Ads campaigns`) },
                      { label: METRIC.roas, value: s.ads.roas != null ? `${fmtFixed(s.ads.roas, 1)}x` : "—", note: `${tr("Sales từ Ads", "Sales from Ads")} ${fmtVndShort(s.ads.gmv)}` },
                      { label: `${METRIC.expense}/${METRIC.orders}`, value: s.ads.costPerOrder != null ? fmtVndShort(s.ads.costPerOrder) : "—", note: `${fmtInt(s.ads.orders)} ${METRIC.orders} ${tr("trong file Ads", "in the Ads file")}` }
                    ]
                  : []
              }
            />
            {fullAds ? (
              <>
                <ShopeeAdsPage ads={s.adsSuite!} prev={s.adsSuitePrev && hasShopeeAds(s.adsSuitePrev) ? { suite: s.adsSuitePrev, label: monthShortLabel(prevMonth), curLabel: monthShortLabel(month), comparable: cut == null } : null} />
                {canManage && missingAds.length > 0 && warnBox(<>Chưa có file {missingAds.join(", ")} của tháng trong bản số liệu này. Brand có chạy loại Ads đó: tải ở Nhập Ads (sàn Shopee) rồi bấm Cập nhật số liệu.</>)}
              </>
            ) : s.ads ? (
              <DemoPanel title={tr("Shopee Live Ads (cả tháng)", "Shopee Live Ads (full month)")} sub={tr("File Livestream Ads — tổng cả tháng theo chiến dịch. Shopee không cung cấp số liệu theo ngày nên chưa tách ROAS theo loại ngày.", "Livestream Ads file — full-month totals by campaign. Shopee gives no daily figures, so ROAS is not split by day type.")}>
                <DemoTable
                  html={tbl(
                    [METRIC.expense, tr("Sales từ Ads", "Sales from Ads"), tr("% Sales live", "% of Live Sales"), METRIC.roas, METRIC.orders, `${METRIC.expense}/${METRIC.orders}`],
                    [[fmtVndFull(s.ads.expense), fmtVndFull(s.ads.gmv), h.gmv > 0 ? pct((s.ads.gmv / h.gmv) * 100) : "—", s.ads.roas != null ? `${fmtFixed(s.ads.roas, 1)}x` : "—", fmtInt(s.ads.orders), s.ads.costPerOrder != null ? fmtVndFull(s.ads.costPerOrder) : "—"]]
                  )}
                />
                {canManage && missingAds.length > 0 && warnBox(<>Bản số liệu này chỉ có file Livestream Ads. Nếu brand còn chạy {missingAds.join(", ")}: tải ở Nhập Ads (sàn Shopee) rồi bấm Cập nhật số liệu.</>)}
              </DemoPanel>
            ) : (
              canManage && warnBox(<>Chưa có file Ads Shopee tháng {month.slice(5)}/{month.slice(0, 4)} trong bản số liệu này. Brand có chạy Ads: tải file ở Nhập Ads (sàn Shopee) rồi bấm Cập nhật số liệu. Không chạy Ads thì bỏ qua — brand không thấy dòng này.</>)
            )}
            {/* Gộp trùng 29/11: đủ file Ads (Shop+ / Product) thì ô "Doanh số từ Ads … ROAS" ở đầu trang đã là cùng số. */}
            {!fullAds && <ShopeeShopAdsPanel shop={shop} />}
            {insight("ads")}
      </>
    ),
    nmv: () => (
      <>
            <DemoPage>
              <DemoHead no={secNo("nmv")} title={secTitle("nmv")} headline={heads.nmv} />
              {cancelCur?.cancelRate == null ? (
                <DemoPanel title={`${SM.gmv} ${tr("và", "and")} ${METRIC.salesConfirmed}`}><p className="pns">{fileHint("Live List có cột Sales(Confirmed Order)")}</p></DemoPanel>
              ) : (
                <DemoStack>
                  <DemoPanel
                    title={classic ? tr(`${SM.gmv} tách thành ${METRIC.salesConfirmed} và phần đơn huỷ`, `${SM.gmv} split into ${METRIC.salesConfirmed} and cancellations`) : tr("Riêng livestream: giá trị đơn đặt còn lại sau huỷ", "Livestream only: placed value kept after cancellations")}
                    sub={tr(
                      `${winNote ? `Cùng kỳ ${winNote} mỗi tháng` : "Cả tháng"} · thanh = ${METRIC.salesConfirmed}, vạch dọc = Sales (Placed Order) · số xác nhận tính tới lúc tải Live List.`,
                      `${winNote ? `Same period ${winNote} each month` : "Full month"} · bar = ${METRIC.salesConfirmed}, vertical line = Sales (Placed Order) · confirmed figures as of the Live List download.`
                    )}
                  >
                    <Html className="hb" html={cancelBars} />
                  </DemoPanel>
                  {classic && <DemoPanel
                    title={tr("Tỷ lệ đơn huỷ theo loại ngày", "Cancellation rate by day type")}
                    sub={tr(`% giá trị đặt không thành đơn xác nhận = 1 − ${METRIC.salesConfirmed} ÷ ${SM.gmv}; mỗi tháng theo khung campaign của chính tháng đó. Dưới ${CANCEL_MIN_ORDERS} đơn: chỉ tham khảo.`, `% of placed value not confirmed = 1 − ${METRIC.salesConfirmed} ÷ ${SM.gmv}; each month uses its own campaign windows. Under ${CANCEL_MIN_ORDERS} orders: reference only.`)}
                  >
                    <DemoTable html={cancelDayHtml} />
                  </DemoPanel>}
                </DemoStack>
              )}
              {insight("nmv")}
            </DemoPage>
      </>
    ),
    people: () => (
      <>
          <PageHead no={secNo("people")} title={secTitle("people")} headline={heads.people} metrics={hostKpis(hostData)} />
          <HostPageBody data={hostData}>
            {canManage && hostQuality.reconciled < hostQuality.total && (
              <div className="mb-3">
                {warnBox(
                  <>
                    {hostQuality.total} phiên Shopee: {hostQuality.reconciled} đã đối soát bằng Live List
                    {hostQuality.manual > 0 ? `, ${hostQuality.manual} số tạm tính` : ""}. Đối soát ở Chốt số ca trước khi phát hành report.
                  </>
                )}
              </div>
            )}
            {canManage && unassigned && (
              <div className="mb-3">{warnBox(<>{unassigned.sessionCount} ca Shopee chưa gán host ({fmtVndShort(unassigned.gmv)} · {fmtFixed(unassigned.hours, 1)}h) không nằm trong bảng này — gán host cho ca để số về đúng người.</>)}</div>
            )}
          </HostPageBody>
          {insight("people")}
      </>
    ),
    affiliate: () => (
      <>
            <AffiliateSalesPage no={secNo("affiliate")} title={secTitle("affiliate")} platform="Shopee" yfb={s.yfb} m={s.affiliate?.cur ?? null} prev={s.affiliate?.prev ?? null} camps={s.changes?.camps ?? null} canManage={canManage} channelSales={shown.channels && shop?.channels ? shopeeShopSourcesThrough(shop, shop.throughDay).affiliate : null} />
      </>
    ),
    next: () => (
      <>
          <PageHead no={secNo("next")} title={secTitle("next")} headline={heads.next} sub={tr(`Hành động tháng ${Number(nextMonth.slice(5))} + kế hoạch từ Kế Hoạch Tháng (sàn Shopee)`, `${monthLong(nextMonth)} actions + plan from the Shopee month plan`)} />
          <NextLivePlanPanel
            platform="Shopee"
            nextMonth={nextMonth}
            curLabel={String(Number(month.slice(5)))}
            nextLabel={String(Number(nextMonth.slice(5)))}
            rows={nextRows}
            total={nextTotal}
            cancelled={nextCancelled}
            saved={decodeLiveTarget(report?.sectionNotes?.[LIVE_TARGET_MANUAL_KEY]?.text)}
            canEdit={canManage}
            onSave={async (m) => onReportChange(await saveMonthlyReportSectionNote(brandId, `${month}-01`, LIVE_TARGET_MANUAL_KEY, encodeLiveTarget(m), "Shopee"))}
          />
          {!classic && <NextActions items={report?.actionPlan?.items ?? []} canManage={canManage} onSave={async (items) => onReportChange(await saveMonthlyReportActionPlan(brandId, `${month}-01`, items, "Shopee"))} />}
          {insight("next")}
      </>
    )
  };
  const bodyClass = (id: ShopeePageId) => (id === "why" ? "pg on" : id === "changes" || id === "orders" || id === "traffic" || id === "affiliate" ? "" : "space-y-4");
  /** Một phần dẫn đầu trang, hoặc phần con với tiêu đề riêng (null = không có tiêu đề). */
  const lead = (id: ShopeePageId) => <div className={bodyClass(id)}>{node[id]()}</div>;
  const part = (id: ShopeePageId, title: string | null, opts: { kpis?: boolean; insight?: boolean } = {}) => shown[id] && <FlowPart title={title} {...opts}>{lead(id)}</FlowPart>;
  // Trang Khách: phần nào có số thì đứng đầu, các phần sau có tiêu đề riêng.
  const customerParts = ([
    ["growth", !!shop, tr("Khách mua", "Who buys")],
    ["traffic", !!s.traffic?.cur, tr("Nguồn khách", "Traffic sources")],
    ["orders", !!s.orders?.cur, tr("ABS và đơn huỷ", "ABS and cancellations")],
    ["nmv", true, shown.orders ? null : tr("Đơn huỷ của livestream", "Livestream cancellations")]
  ] as [ShopeePageId, boolean, string | null][]).filter(([id, has]) => shown[id] && (has || (canManage && id !== "growth")));
  const customerLead = (customerParts.find(([, has]) => has) ?? customerParts[0])?.[0];
  const flowBody: Record<FlowPageId, () => React.ReactNode> = {
    summary: () => <>{lead("summary")}{shop?.channels && part("channels", null)}</>,
    changes: () => lead("changes"),
    people: () => lead("people"),
    slots: () => <SlotsPage no={nav.no("slots")} title={nav.title("slots")} platform="Shopee" data={hostData} book={s.orders?.cur ?? null} prev={s.orders?.prev ?? null} camps={s.changes?.camps ?? null} canManage={canManage} insight={insight("slots")} />,
    products: () => <>{shown.products ? lead("products") : <PageHead no={secNo("products")} title={secTitle("products")} headline={shopHeads.promo} />}{hasPromo && part("promo", SHOP_PAGE_META.promo.title, { kpis: true })}{shown.products && insight("products")}</>,
    customers: () => <>{customerLead && lead(customerLead)}{customerParts.filter(([id]) => id !== customerLead).map(([id, , title]) => <React.Fragment key={id}>{part(id, title, { kpis: id !== "traffic" && id !== "nmv" })}</React.Fragment>)}</>,
    ads: () => lead("ads"),
    affiliate: () => lead("affiliate"),
    next: () => lead("next"),
    keymetrics: () => <>{lead("keymetrics")}{part("why", tr("Nguyên nhân doanh số live tăng, giảm", "What drove live sales"), { insight: true })}</>
  };

  return (
    <div className="rt rounded-2xl" style={{ background: PAL.bg }} ref={topRef} aria-label={tr(`Report Shopee tháng ${Number(month.slice(5))}/${month.slice(0, 4)} ${brandName}`, `Shopee report ${Number(month.slice(5))}/${month.slice(0, 4)} ${brandName}`)}>
      <PageRail ref={railRef} items={rail} current={curPage as PageId} onSelect={goPage} onExcel={handleExcel} />
      <div className="p-5 flex flex-col gap-8">
        {canManage && s.version < 6 && warnBox(<>Số liệu này chốt trước khi report Shopee dùng chung trang với TikTok (hạng sản phẩm so tháng trước) — bấm &quot;Cập nhật số liệu&quot; ở trên để có đủ các trang.</>)}
        {canManage && (scopeLine || outsideLine) && (
          <p data-export-hide className="text-2xs" style={{ color: outsideBig && !scope.inhouseLive ? PAL.gold : PAL.muted }}>
            {scopeLine && <>Phạm vi dịch vụ (CRM → Hợp đồng & giá): {scopeLine}.</>}
            {scopeLine && outsideLine && " "}
            {outsideLine && <>Chỉ OPS thấy · {outsideLine}</>}
          </p>
        )}

        {classic
          ? visible.map((x) => (
              <section key={x.id} id={`mr-${x.id}`} className={`${bodyClass(x.id)} scroll-mt-16`} style={secStyle(x.id)}>{node[x.id]()}</section>
            ))
          : nav.pages.map((x) => (
              <section key={x.id} id={`mr-${x.id}`} className="scroll-mt-16" style={secStyle(x.id)}><FlowPage>{flowBody[x.id]()}</FlowPage></section>
            ))}

        {!showAll && <PagePager prev={curIdx > 0 ? rail[curIdx - 1] : null} next={curIdx < rail.length - 1 ? rail[curIdx + 1] : null} onSelect={goPage} />}
      </div>
    </div>
  );
};
