import { METRIC_SHOPEE as SM } from "../../lib/metricGlossary";
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { BrandMonthlyReport, BrandMonthPlan, BrandMonthPlanSlot, ShiftSlot, LiveSession } from "../../types";
import { fmtFixed, fmtVndFull, fmtVndShort } from "../../lib/format";
import { METRIC } from "../../lib/metricGlossary";
import { PAL, alpha, SECTIONS, type ReportSectionId } from "./report/theme";
import { fmtInt } from "./report/format";
import { PageHead, PagePager, PageRail, type PageMetric } from "./report/ui";
import { DemoHead as WhyHead, DemoInsight, type DemoKpi as WhyKpi } from "./report/DemoShopWhy";
import { DemoHead, DemoLegend, DemoPage, DemoPanel, DemoStack, DemoTable, Html } from "./report/DemoBlocks";
import { ShopeeAdsPage, shopeeAdsMetrics } from "./report/ShopeeAdsPage";
import { hasShopeeAds } from "../../lib/dataraw/shopeeAds";
import { SHOPEE_SHOP } from "../../lib/metricGlossary";
import { SummaryDemoPage } from "./report/DemoSummaryPages";
import { ShopeeChannelsPage, ShopeeGrowthPage, ShopeePromoPage, ShopeeShopAdsPanel, ShopeeShopCancelPanel, ShopeeShopProductsPanel, ShopeeShopTrendPanel, shopeeShopHeadlines } from "./report/ShopeeShopPages";
import { shopeeShopMonthThrough, shopeeShopSplitThrough, shopeeShopTrend } from "../../lib/report/shopeeShopReport";
import { ProductsPageBody, productsKpis, type ProductsPageData } from "./report/ProductsPage";
import { HostPageBody, hostKpis, type HostPageData, MIN_RANK_SESSIONS } from "./report/HostPage";
import { NextLivePlanPanel, LIVE_TARGET_MANUAL_KEY, decodeLiveTarget, encodeLiveTarget } from "./report/NextMonthPanels";
import { fmtM, fmtP, hbars, heat, pill, tbl, W, waterfall, type TableRow } from "./report/demoCharts";
import { saveMonthlyReportSectionNote } from "../../lib/db/monthlyReports";
import { fetchMonthPlan } from "../../lib/db/monthPlans";
import { downloadSheetsAsXlsx, xlsxFailText } from "../../lib/exportXlsx";
import { useToast } from "../../hooks/useToast";
import { effectiveCamp, resolveCampBucketType, type CampDayBucket } from "../../lib/campaignDays";
import { planCampAllocation, planSlotTargetSum } from "../../lib/report/monthlyReportInsights";
import { planGaps, planSums } from "../../lib/report/nextMonthPlan";
import { changeTone } from "../../lib/report/brandReport";
import { isBigChange } from "../../lib/report/changeThreshold";
import { skuImageKey, type ScatterPoint } from "../../lib/report/reportVisuals";
import { hostReliability, isBorderline, reliabilityText } from "../../lib/report/deepAnalysis";
import { distinctSkuLabels, hostVsPeer, type HostInsightRow } from "../../lib/report/sectionInsights";
import { byHost, byHostDayType, dayTypeTeamTotals, dayTypeMetrics, sumDayTypeParts, dataQuality, filterSessions, splitUnassignedHost } from "../../lib/performance/hostPerformance";
import { platformOf } from "../../lib/reportPlatform";
import { cancelledPlan } from "../../lib/performance/planRunRate";
import { todayVn } from "../../lib/performance/brandCommitment";
import { PLATFORM_PROFILES } from "../../lib/platforms/profiles";
import type { ReportScope } from "../../lib/report/reportScope";
import { decodeEdits, pageNoteKey, shownBlocks, type InsightBlocks } from "../../lib/report/pageInsights";
import { shopeeNotes, type ShopeeReportSnapshot } from "../../lib/report/shopeeSnapshot";
import {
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
import "./report/demo.css";
import { ItemPage, PlanNeedPanel, ReasonPage, ResultPage, SourcePage, itemHeadline } from "./report/StoryPages";
import type { DemoKpi } from "./report/DemoBlocks";
import { channelDeltas, channelSentence, mixSentence, skuDeltas, whyChain, whyHeadline, type WhyChain } from "../../lib/report/story";
import { pct as pctOf } from "../../lib/dataraw/productFunnel";
import { shopeeSourceEn } from "../../lib/dataraw/shopeeEnglish";
import { SHOPEE_WORDS, shopeeDroppedIssue, shopeePushIssue, shopeeFunnelAnswer, shopeeFunnelHeadline, shopeeFunnelIssue } from "../../lib/report/funnelInsight";
import { AnswersPage, HighlightsPage, type AnswerRow } from "./report/CompactPages";
import { ANALYSIS_PAGES, ANALYSIS_PAGE_META, BRAND_PAGES, BRAND_PAGE_META, type CompactPageId, type ReportLayout } from "../../lib/report/reportLayout";
import { AudiencePanel } from "./report/AudiencePanel";
import { kolIssue, kolMoves, kolSentence } from "../../lib/report/shopeeKol";
import { cancelIssue, withoutHighCancel } from "../../lib/report/shopeeCancel";
import { CancelPanel } from "./report/CancelPanel";
import { KolPanel } from "./report/KolPanel";
import { AUDIENCE_KEY, audienceIssue, audienceSentence, decodeAudience } from "../../lib/report/audience";
import { FACTOR_FIX, autoHighlights, highlightsKey } from "../../lib/report/brandHighlights";
import { byLang, monthLong, numLocale, t as tr } from "../../lib/displayLang";

// Report Tháng SHOPEE (migration 0139) — từ tối 29/10/2026 DÙNG CHUNG trang của report TikTok: Tổng quan & KPI (SummaryDemoPage),
// Sản phẩm & khuyến mãi (ProductsPageBody), Host & khung giờ (HostPageBody, đọc ca Shopee trong app như TikTok đọc ca TikTok);
// Key Metrics / Đơn huỷ / Nguyên nhân dựng cùng khung và cùng thứ tự khối với KeyMetricsDemoPage / NmvDemoPage / DemoWhyPage.
// Insight + tiêu đề kết luận dùng chung hàm của TikTok (pageInsights.ts / pageHeadlines.ts) qua lib/report/shopeePages.ts.
// Trang Quảng cáo theo phạm vi dịch vụ (0190) như TikTok. TÊN CHỈ SỐ: cột file Shopee (Viewers, ATC, Sales (Confirmed Order)…) qua
// METRIC, GMV Shopee = Sales(Placed Order) (user chốt 06/10). Chữ gửi brand: "phiên", "YFB".

// 3 trang CẢ SHOP (bản 7, 0193): growth / channels / promo — không có hàm Insight tự động (chỉ khối Insight sửa tay của trang có sẵn).
type ShopeeShopPageId = "growth" | "channels" | "promo";
/** Trang riêng của mẫu gọn / màn Phân tích (23/12). */
type ShopeePageId = ShopeeInsightPage | ShopeeShopPageId | CompactPageId;
// Thứ tự trang: Tổng quan, Tăng trưởng & khách, Kênh bán, Key Metrics LIVE, Nguyên nhân, Khuyến mãi & voucher, Sản phẩm, Quảng cáo, Đơn huỷ, Host, Kế hoạch tháng sau.
const SHOPEE_PAGE_IDS: (ShopeeInsightPage | ShopeeShopPageId)[] = ["summary", "growth", "channels", "keymetrics", "why", "promo", "products", "ads", "nmv", "people", "next"];
const SHOP_PAGE_META: Record<ShopeeShopPageId, { label: string; title: string }> = byLang(() => ({
  growth: { label: tr("Tăng trưởng & khách", "Growth & customers"), title: tr("Tăng trưởng & khách hàng", "Growth & customers") },
  channels: { label: tr("Kênh bán", "Sales channels"), title: tr("Kênh bán", "Sales channels") },
  promo: { label: tr("Khuyến mãi & voucher", "Promotions & vouchers"), title: tr("Khuyến mãi & voucher", "Promotions & vouchers") }
}));
// Nhãn/tiêu đề lấy từ SECTIONS của TikTok; riêng trang "nmv": Shopee không có Refund rate/NMV mà có Sales (Confirmed Order).
const PAGES: { id: ShopeePageId; label: string; title: string }[] = byLang(
  () =>
    SHOPEE_PAGE_IDS.map((id) =>
      id === "growth" || id === "channels" || id === "promo"
        ? { id, ...SHOP_PAGE_META[id] }
        : id === "nmv"
          ? { id, label: tr("Đơn huỷ", "Cancellations"), title: tr(`Đơn huỷ & ${METRIC.salesConfirmed}`, `Cancellations & ${METRIC.salesConfirmed}`) }
          : { id, label: SECTIONS.find((x) => x.id === id)!.label, title: SECTIONS.find((x) => x.id === id)!.title }
    ),
  []
);
// Chỉ các trang có Insight tự động (3 trang cả shop không có) — shopeeHeadlines duyệt theo khoá của bảng này.
const PAGE_LABEL = Object.fromEntries(PAGES.filter((p) => p.id !== "growth" && p.id !== "channels" && p.id !== "promo").map((p) => [p.id, p.label])) as Record<ShopeeInsightPage, string>;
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
  /** Mẫu report (lib/report/reportLayout.ts). Vắng = mẫu đầy đủ như trước 23/12. */
  layout?: ReportLayout;
}

export const ShopeeMonthlyReportTabs: React.FC<Props> = ({ brandId, brandName, month, snapshot: s, report, canManage, onReportChange, liveSessions, shiftSlots = [], scope, showAll = false, layout: layoutProp = "full" }) => {
  // Phân tích chỉ cho vai nội bộ — truyền nhầm từ đâu thì brand vẫn chỉ thấy bản gửi brand.
  const layout: ReportLayout = layoutProp === "analysis" && !canManage ? "brand" : layoutProp;
  const h = s.headline;
  const o = s.overview;
  const { showToast } = useToast();
  // Audit 27/11 (cùng TikTok): Key Metrics chỉ "Cả tháng" — tab loại ngày trùng bảng "Số đo từng loại ngày" ở trang Nguyên nhân.
  const kmTab: ShopeeTab = "all";
  const pm = useMemo(() => shopeePageModel(s), [s]);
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
  const nextAlloc = useMemo(() => (nextPlan && nextPlan.slots.length > 0 ? planCampAllocation(nextPlan.slots, effectiveCamp(nextPlan.plan.campRanges), nextCancelled.ids) : null), [nextPlan, nextCancelled]);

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
      return m ? bucketOfDate(m, d) : resolveCampBucketType(d);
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

  // ---- Sản phẩm: Product List → bảng Top SKU của TikTok (hạng so với tháng trước, ảnh sản phẩm lưu cùng report Shopee).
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
        withAds: scope.ads
      }),
    [s, pm, hostPeer, relByName, relMonths, nextMonth, nextPlan, nextRows, nextTotal, nextCancelled.count, scoreAll?.gmvPerHour, scope.ads]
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
  const funnelData = shop?.funnel ? { ...shop.funnel, hidden: withoutHighCancel(shop.funnel.hidden, shop.cancel) } : null;
  const prevConvOf = (name: string) => { const x = shopPrev?.funnel?.clicked[name]; return x && x[0] >= 50 ? pctOf(x[1], x[0]) : null; };
  const shopHeads = shopeeShopHeadlines(shop, shopPrev);
  const trend = shopeeShopTrend(shop, month, s.shopHistory);
  const shopProps = { shop, prev: shopPrev, trend, prevLabel: monthLong(prevMonth), monthDays: lastDayOf(month), canManage };
  const fullShown: Partial<Record<ShopeePageId, boolean>> = {
    summary: true,
    // 3 trang cả shop luôn có (user chốt 31/10: report luôn đủ trang dù brand chưa tải file; thiếu file thì khung báo cần file nào).
    growth: true,
    channels: true,
    promo: true,
    keymetrics: true,
    nmv: canManage || !!shop || cancel.some((c) => c.cancelRate != null),
    why: true,
    products: canManage || s.products.count > 0 || !!s.promo || !!shop?.products,
    people: true,
    ads: scope.ads && (canManage || !!s.ads || hasShopeeAds(s.adsSuite)),
    next: true
  };

  // ===== Mẫu câu chuyện gửi brand + màn Phân tích (lib/report/reportLayout.ts) — đọc lại đúng các số đã tính ở trên =====
  const prevShort = monthShortLabel(prevMonth);
  const kmPrev = (key: ShopeeKmKey) => (lastIdx > 0 ? (kmRow(key)?.values[lastIdx - 1] ?? null) : null);
  const kmText = (key: ShopeeKmKey, v: number | null) => { const r = kmRow(key); return r && v != null ? fmtShopeeKm(r.def.kind, v) : ""; };
  // Hai tháng cắt cùng số ngày (file Shop Stats có thể thiếu những ngày cuối).
  const shopDay = shop && shopPrev ? Math.min(shop.throughDay, shopPrev.throughDay) : null;
  const dayTotals = (x: NonNullable<typeof shop>, day: number) => x.days.filter((d) => d.d <= day).reduce((a, d) => ({ gmv: a.gmv + d.placed, orders: a.orders + d.orders, visits: a.visits + d.visits }), { gmv: 0, orders: 0, visits: 0 });
  const [totNow, totBefore] = shop && shopPrev && shopDay != null ? [dayTotals(shop, shopDay), dayTotals(shopPrev, shopDay)] : [null, null];
  const shopStory = totNow && totBefore
    ? whyChain(totBefore.gmv, totNow.gmv, [
        { key: "visits", label: tr("Lượt khách vào shop", "Shop visits"), prev: totBefore.visits, cur: totNow.visits, fmt: nf },
        { key: "orderRate", label: tr("Đơn trên 100 lượt khách", "Orders per 100 visits"), prev: pctOf(totBefore.orders, totBefore.visits), cur: pctOf(totNow.orders, totNow.visits), fmt: (v) => fmtFixed(v, 2) },
        { key: "orderValue", label: tr("Giá trị mỗi đơn", "Order value"), prev: totBefore.orders ? totBefore.gmv / totBefore.orders : null, cur: totNow.orders ? totNow.gmv / totNow.orders : null, fmt: fmtVndShort }
      ])
    : null;
  const liveStory: WhyChain | null = pm.drivers && {
    from: pm.drivers.from, to: pm.drivers.to, delta: pm.drivers.delta,
    factors: pm.drivers.parts.map((p) => {
      const k = p.key === "gmvPerAtc" || p.key === "gmvPerViewer" ? null : p.key;
      return { key: p.key, label: SHOPEE_FACTOR_LABEL[p.key], prev: k ? kmText(k, kmPrev(k)) : "", cur: k ? kmText(k, kmVal(k)) : "", change: p.change, money: p.value };
    })
  };
  const splitNow = shop && shopDay != null ? shopeeShopSplitThrough(shop, shopDay) : null;
  const splitBefore = shopPrev && shopDay != null ? shopeeShopSplitThrough(shopPrev, shopDay) : null;
  const channelStory = channelDeltas(([["liveLinked", SHOPEE_SHOP.sellerLive], ["affiliate", SHOPEE_SHOP.affiliateLive], ["video", tr("Video (người bán + Affiliate Video)", "Video (seller + Affiliate Video)")], ["card", SHOPEE_SHOP.productCard]] as const).map(([k, label]) => ({ key: k, label, prev: splitBefore?.[k], cur: splitNow?.[k] })));
  // Không có file tháng trước vẫn cho xem kênh nào mang về bao nhiêu.
  const mixNow = shop ? shopeeShopSplitThrough(shop, shopDay ?? shop.throughDay) : null;
  const channelMix = mixNow
    ? ([["card", SHOPEE_SHOP.productCard], ["liveLinked", SHOPEE_SHOP.sellerLive], ["video", tr("Video (người bán + Affiliate Video)", "Video (seller + Affiliate Video)")], ["affiliate", SHOPEE_SHOP.affiliateLive]] as const)
        .map(([k, name]) => ({ name, gmv: mixNow[k] })).filter((m) => m.gmv > 0).sort((a, b) => b.gmv - a.gmv)
    : [];
  const channelLine = channelSentence(channelStory, prevShort) ?? mixSentence(channelMix);
  const skuPair = shopeeSkuSlices(s, cut);
  const itemMoves = skuDeltas(skuPair.cur, skuPair.prev);
  const steps = funnelData?.steps ?? null;
  const prevSteps = shopPrev?.funnel?.steps ?? null;
  const cardOrigins = (shop?.sources ?? []).filter((x) => x.block === "card" && x.share < 100 && x.sales > 0).sort((a, b) => b.sales - a.sales).slice(0, 6).map((x) => ({ name: tr(x.source, shopeeSourceEn(x.source)), gmv: x.sales, share: x.share }));
  const promoRows = scope.shopOps ? (shop?.discount?.programs ?? []).filter((p) => p.sales > 0).map((p) => ({ name: p.name || p.type, gmv: p.sales, orders: p.orders })) : [];
  const wholePair = !!shop && !!shopPrev && shop.throughDay >= lastDayOf(month) && shopPrev.throughDay >= lastDayOf(prevMonth);
  const vsPrev = (a: number | null | undefined, b: number | null | undefined) => { const c = pctChange(a, b); return c == null ? null : tr(`${fmtP(c, 0)} so với ${prevShort}`, `${fmtP(c, 0)} vs ${prevShort}`); };
  const liveTarget = scoreAll?.targetToDate ?? scoreAll?.target ?? null;
  const liveActual = scoreAll?.actual ?? h.gmv;
  const liveName = `${gmvLabel} livestream`;
  const shopLine = vsPrev(totBefore?.gmv, totNow?.gmv);
  const resultKpis: DemoKpi[] = [
    ...(shop ? [{ lab: SHOPEE_SHOP.totalSales, val: fmtVndShort(shop.placed), note: vsPrev(totBefore?.gmv, totNow?.gmv) ?? undefined }] : []),
    { lab: liveName, val: fmtVndShort(liveActual), tone: liveTarget && liveActual < liveTarget * 0.9 ? "red" as const : undefined, note: [liveTarget ? tr(`${Math.round((liveActual / liveTarget) * 100)}% target`, `${Math.round((liveActual / liveTarget) * 100)}% of target`) : null, vsPrev(kmPrev("gmv"), kmVal("gmv"))].filter(Boolean).join(" · ") },
    { lab: SM.gmvPerHour, val: kmVal("gmvPerHour") != null ? fmtVndShort(kmVal("gmvPerHour")!) : "—", note: vsPrev(kmPrev("gmvPerHour"), kmVal("gmvPerHour")) ?? undefined },
    ...(shop && shop.orders > 0 ? [{ lab: SHOPEE_SHOP.cancelledOrders, val: pct((shop.cancelOrders / shop.orders) * 100), note: tr(`${nf(shop.cancelOrders)} trên ${nf(shop.orders)} đơn`, `${nf(shop.cancelOrders)} of ${nf(shop.orders)} orders`) }] : [])
  ];
  const resultMonths = (() => {
    const day = trend.length ? trend[trend.length - 1].throughDay : 31;
    const total = new Map(trend.map((m) => [m.month, shopeeShopMonthThrough(m, day).placed]));
    return months.map((m, i) => ({ label: cut != null ? `1–${Math.min(cut, lastDayOf(m.month))}/${m.month.slice(5)}` : monthShortLabel(m.month), total: total.get(m.month) || null, live: kmRow("gmv")?.values[i] ?? null }));
  })();
  const outsideLive = useMemo(() => {
    if (!shop?.channels || !shopPrev?.channels) return [];
    // File Shop Stats có thể thiếu những ngày cuối ⇒ cắt hai tháng cùng số ngày.
    const day = Math.min(shop.throughDay, shopPrev.throughDay);
    const [now, before] = [shopeeShopSplitThrough(shop, day), shopeeShopSplitThrough(shopPrev, day)];
    return ([["affiliate", SHOPEE_SHOP.affiliate], ["video", SHOPEE_SHOP.sellerVideo], ["card", SHOPEE_SHOP.productCard]] as const)
      .map(([k, label]) => ({ label, cur: now[k], prev: before[k], owned: scope.shopOps || (k === "affiliate" && scope.affiliate), card: k === "card" }))
      .filter((c) => c.cur > 0 && c.prev > 0);
  }, [shop, shopPrev, scope.shopOps, scope.affiliate]);
  const kol = shop?.kol ?? null;
  const kolMove = kolMoves(kol, shopPrev?.kol);
  const audience = decodeAudience(report?.sectionNotes?.[AUDIENCE_KEY]?.text);
  const highlightsAuto = autoHighlights({
    gphLabel: SM.gmvPerHour,
    prevLabel: monthShortLabel(prevMonth),
    days: pm.score.filter((r) => r.key !== "all").map((r) => ({
      label: SHOPEE_TAB_LABEL[r.key],
      actual: r.actual,
      target: r.targetToDate ?? r.target,
      hoursPct: r.planHoursToDate ? (r.hours / r.planHoursToDate) * 100 : null,
      hours: r.hours
    })),
    slots: slots.map((r) => ({ label: r.label.toLowerCase(), n: r.cur.n, index: r.cur.index ?? null })),
    liveGmv: { label: kmRow("gmv")?.def.label ?? "", cur: kmVal("gmv"), prev: lastIdx > 0 ? (kmRow("gmv")?.values[lastIdx - 1] ?? null) : null },
    gmvPerHour: { cur: kmVal("gmvPerHour"), prev: lastIdx > 0 ? (kmRow("gmvPerHour")?.values[lastIdx - 1] ?? null) : null, hours: kmVal("hours") ?? 0 },
    factors: ([["viewersPerHour", "traffic"], ["atcRate", "click"], ["ordersPerAtc", "close"], ["abs", "basket"]] as const).map(([k, fix]) => ({ label: kmRow(k)?.def.label ?? "", change: kmChg(k), prevText: kmText(k, kmPrev(k)) || undefined, fix: FACTOR_FIX[fix] })),
    channels: outsideLive,
    ads: null,
    affiliate: null,
    product: shopeeFunnelIssue(funnelData, prevConvOf),
    extra: [shopeeDroppedIssue(funnelData, prevConvOf, prevShort), shopeePushIssue(funnelData), audienceIssue(audience, shop?.placed ?? 0), kolIssue(kolMove, monthShortLabel(prevMonth), scope.affiliate), cancelIssue(shop?.cancel ?? null)]
  });
  const hasSources = channelStory.length > 0 || channelMix.length > 0 || !!steps || cardOrigins.length > 0 || !!kol;
  const hasItems = !!itemMoves || !!funnelData?.leaks.length || !!funnelData?.hidden.length || promoRows.length > 0;
  // Trang không đủ số thì ẩn với MỌI người xem (ops thấy đúng cái brand sẽ nhận); ops được báo một dòng ở đầu trang.
  const storyHas: Partial<Record<ShopeePageId, boolean>> = { result: true, reasons: !!shopStory || !!liveStory || !!audience || !!shop?.cancel, sources: hasSources, items: hasItems, plan: true };
  // Shopee không có trang đối chứng "livestream hay cả shop" ⇒ bỏ khỏi màn Phân tích.
  const pageMeta: { id: ShopeePageId; label: string; title: string }[] =
    layout === "brand"
      ? BRAND_PAGES.map((id) => ({ id, ...BRAND_PAGE_META[id], ...(id === "reasons" ? { title: tr("Vì sao doanh số đổi", "Why sales changed") } : {}) }))
      : layout === "analysis"
        ? ANALYSIS_PAGES.flatMap((id) => (id === "shop" ? [] : [{ id, ...ANALYSIS_PAGE_META[id], ...(id === "sources" ? { title: "Kênh nào kéo, khách rơi ở bước nào?" } : {}) }]))
        : PAGES;
  const visible = pageMeta.filter((p) => (layout === "brand" ? storyHas[p.id] : layout === "analysis" ? storyHas[p.id] ?? true : fullShown[p.id]));
  const hiddenBrandPages = layout === "brand" ? pageMeta.filter((p) => !storyHas[p.id]).map((p) => p.label) : [];
  const shown = (id: ShopeePageId) => visible.some((p) => p.id === id);
  const ids = visible.map((p) => p.id);
  const hashPage = () => {
    const m = typeof window === "undefined" ? null : /^#mr-(\w+)/.exec(window.location.hash);
    return m && (ids as string[]).includes(m[1]) ? (m[1] as ShopeePageId) : null;
  };
  const [pageState, setPageState] = useState<ShopeePageId>(() => (showAll ? ids[0] : hashPage() ?? ids[0]));
  const curPage: ShopeePageId = ids.includes(pageState) ? pageState : ids[0];
  const curIdx = ids.indexOf(curPage);
  const topRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const goPage = (id: ReportSectionId) => {
    setPageState(id as ShopeePageId);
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
  // Mẫu gọn / Phân tích xếp trang khác thứ tự JSX ⇒ dùng CSS order; mẫu đầy đủ giữ thứ tự JSX như cũ.
  const secStyle = (id: ShopeePageId): React.CSSProperties => ({ order: layout === "full" ? undefined : pageMeta.findIndex((p) => p.id === id) + 1, display: showAll || id === curPage ? undefined : "none" });
  const secNo = (id: ShopeePageId) => String(ids.indexOf(id) + 1);
  const secTitle = (id: ShopeePageId) => pageMeta.find((p) => p.id === id)!.title;
  const rail = visible.map((p) => ({ id: p.id as ReportSectionId, label: p.label }));
  const fileHint = (what: string) => (canManage ? `Chưa có file ${what} của tháng này — tải lên ở Dữ Liệu Gốc.` : tr("Chưa có số liệu cho phần này trong tháng.", "No data for this section this month yet."));
  const warnBox = (children: React.ReactNode) => (
    <div className="rounded-xl px-3 py-2 text-[12px]" style={{ background: `${alpha(PAL.gold, 8)}`, color: PAL.gold, border: `1px solid ${alpha(PAL.gold, 27)}` }} data-export-hide>
      {children}
    </div>
  );
  const winNote = cut != null ? `1–${cut}` : null;
  // Màn Phân tích: câu kết luận = tiêu đề trang, việc = khối Đề xuất (bản ops sửa thắng bản tự sinh).
  const answerRows: AnswerRow[] =
    layout === "analysis"
      ? ([["why", ANALYSIS_PAGE_META.why.title], ["people", ANALYSIS_PAGE_META.people.title], ["products", ANALYSIS_PAGE_META.products.title], ...(scope.ads && (s.ads || hasShopeeAds(s.adsSuite)) ? [["ads", "Ads chi đúng ngày chưa?"]] : [])] as [ShopeeInsightPage, string][]).map(([id, question]) => ({
          key: id,
          question,
          answer: heads[id],
          action: shownBlocks(auto[id], decodeEdits(report?.sectionNotes?.[pageNoteKey(id)]?.text)).advise,
          hasPage: shown(id)
        }))
      : [];

  if (layout === "analysis" && hasSources) answerRows.push({ key: "sources", question: secTitle("sources"), answer: channelLine ?? (funnelData ? `${shopeeFunnelHeadline(funnelData)}.` : ""), action: "", hasPage: true });
  if (layout === "analysis" && funnelData && hasItems) answerRows.push({ key: "items", question: ANALYSIS_PAGE_META.items.title, ...shopeeFunnelAnswer(funnelData, prevConvOf), hasPage: true });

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
  const kmHead = [tr("Chỉ số", "Metric"), ...months.map((m) => monthShortLabel(m.month)), ...months.slice(1).map((m, i) => `${monthShortLabel(m.month)} ${tr("so", "vs")} ${monthShortLabel(months[i].month)}`)];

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
  const dayFactorHtml = pm.dayFactors.length
    ? tbl(
        [tr("Loại ngày", "Day type"), ...factorCols.map((f) => SHOPEE_FACTOR_LABEL[f]), SM.gmvPerHour, tr("Đánh giá", "Assessment")],
        pm.dayFactors.map((r) => {
          const gp = r.change.gmvPerHour;
          const [t, k] =
            r.sessionsPrev === 0 || r.sessionsCur === 0
              ? [tr("chưa đủ phiên", "not enough sessions"), "m"]
              : r.significant
                ? [(gp ?? 0) < 0 ? tr("giảm từ 10%", "down 10% or more") : tr("tăng từ 10%", "up 10% or more"), (gp ?? 0) < 0 ? "r" : "g"]
                : [tr("đổi dưới 10%", "changed under 10%"), "m"];
          return [
            `${SHOPEE_TAB_LABEL[r.key]}<br><span class="nt" style="font-size:11px">${r.sessionsPrev} → ${r.sessionsCur} ${tr("phiên", "sessions")}</span>`,
            ...[...factorCols, "gmvPerHour" as const].map((f, i) => {
              const v = r.change[f];
              if (v == null) return "—";
              return { t: fmtP(v), c: "hm", s: !isBigChange(v) ? "" : i === 0 ? heat(v, 30) : heat(v, 30) + ";box-shadow:inset 0 0 0 1.5px var(--cream);font-weight:800" };
            }),
            W(pill(t, k))
          ];
        }),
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
        [...o.sources].filter((x) => x.salesPlaced > 0 || x.viewers > 0).sort((a, b) => b.salesPlaced - a.salesPlaced).map((x) => [`<b>${x.key}</b>`, pct(x.salesRatioPct, 0), fmtM(x.salesPlaced), fmtInt(x.viewers), fmtInt(x.engaged)])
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
        { name: "6 Host", rows: hostPeer.rows.map((x) => ({ Host: x.name, "Giờ live": n(x.hours), Sales: n(x.gmv), "Sales/giờ": n(x.hours > 0 ? x.gmv / x.hours : null) })) },
        { name: "6 Khung gio", rows: slots.map((x) => ({ "Khung giờ": x.label, [`Phiên ${monthShortLabel(prevMonth)}`]: x.prev.n, [`Sales/giờ ${monthShortLabel(prevMonth)}`]: n(x.prev.gmvPerHour), [`Phiên ${monthShortLabel(month)}`]: x.cur.n, [`Sales/giờ ${monthShortLabel(month)}`]: n(x.cur.gmvPerHour) })) }
      ],
      `ReportThang_Shopee_${brandName}_${month}.xlsx`.replace(/\s+/g, "_")
    ).catch((e) => showToast(xlsxFailText(e)));
  };

  return (
    <div className="rt rounded-2xl" style={{ background: PAL.bg }} ref={topRef} aria-label={tr(`Report Shopee tháng ${Number(month.slice(5))}/${month.slice(0, 4)} ${brandName}`, `Shopee report ${Number(month.slice(5))}/${month.slice(0, 4)} ${brandName}`)}>
      <PageRail ref={railRef} items={rail} current={curPage as ReportSectionId} onSelect={goPage} onExcel={layout !== "brand" || canManage ? handleExcel : undefined} />
      <div className="p-5 flex flex-col gap-8">
        {canManage && s.version < 6 && warnBox(<>Số liệu này chốt trước khi report Shopee dùng chung trang với TikTok (hạng sản phẩm so tháng trước) — bấm &quot;Cập nhật số liệu&quot; ở trên để có đủ các trang.</>)}
        {canManage && (scopeLine || outsideLine) && (
          <p data-export-hide className="text-2xs" style={{ color: outsideBig && !scope.inhouseLive ? PAL.gold : PAL.muted }}>
            {scopeLine && <>Phạm vi dịch vụ (CRM → Hợp đồng & giá): {scopeLine}.</>}
            {scopeLine && outsideLine && " "}
            {outsideLine && <>Chỉ OPS thấy · {outsideLine}</>}
          </p>
        )}

        {canManage && hiddenBrandPages.length > 0 && (
          <p data-export-hide className="text-2xs" style={{ color: PAL.gold }}>
            Trang ẩn vì tháng này chưa có số liệu: {hiddenBrandPages.join(", ")}.
          </p>
        )}

        {/* ===== Trang riêng của mẫu gọn / màn Phân tích ===== */}
        {shown("answers") && (
          <section id="mr-answers" className="scroll-mt-16" style={secStyle("answers")}>
            <AnswersPage no={secNo("answers")} title="Kết luận và việc" headline={secTitle("answers")} rows={answerRows} onOpen={(k) => goPage(k as ReportSectionId)} />
          </section>
        )}
        {shown("result") && (
          <section id="mr-result" className="scroll-mt-16" style={secStyle("result")}>
            <ResultPage
              no={secNo("result")}
              title={secTitle("result")}
              headline={liveTarget || !shop ? heads.summary : [`${SHOPEE_SHOP.totalSales} ${fmtVndShort(shop.placed)}`, shopLine].filter(Boolean).join(", ")}
              kpis={resultKpis}
              months={resultMonths}
              totalName={SHOPEE_SHOP.totalSales}
              liveName={liveName}
              monthNote={winNote ? tr(`Mỗi tháng tính ngày ${winNote}.`, `Days ${winNote} of each month.`) : null}
              days={pm.score.filter((r) => r.key !== "all").map((r) => ({ label: SHOPEE_TAB_LABEL[r.key], actual: r.actual, target: r.targetToDate ?? r.target }))}
            />
          </section>
        )}
        {shown("reasons") && (
          <section id="mr-reasons" className="scroll-mt-16" style={secStyle("reasons")}>
            <ReasonPage
              no={secNo("reasons")}
              title={secTitle("reasons")}
              headline={shopStory ? whyHeadline(SHOPEE_SHOP.totalSales, shopStory) : liveStory ? whyHeadline(liveName, liveStory) : audience ? audienceSentence(audience) : secTitle("reasons")}
              prevLabel={prevShort}
              shop={shopStory && { name: SHOPEE_SHOP.totalSales, chain: shopStory }}
              live={liveStory && { name: liveName, chain: liveStory }}
              buyers={shop && { newNow: shop.newBuyers, oldNow: shop.oldBuyers, newPrev: wholePair ? shopPrev!.newBuyers : null, oldPrev: wholePair ? shopPrev!.oldBuyers : null }}
            >
              {shop?.cancel && <CancelPanel cancel={shop.cancel} prev={shopPrev?.cancel} prevLabel={prevShort} />}
              <AudiencePanel
                key={month}
                saved={audience}
                canEdit={canManage}
                onSave={async (text) => onReportChange(await saveMonthlyReportSectionNote(brandId, `${month}-01`, AUDIENCE_KEY, text, "Shopee"))}
              />
            </ReasonPage>
          </section>
        )}
        {shown("sources") && (
          <section id="mr-sources" className="scroll-mt-16" style={secStyle("sources")}>
            <SourcePage
              no={secNo("sources")}
              title={secTitle("sources")}
              headline={channelLine ?? (funnelData ? shopeeFunnelHeadline(funnelData) : kol ? kolSentence(kol, kolMove, prevShort) : secTitle("sources"))}
              prevLabel={prevShort}
              deltas={channelStory}
              mix={channelMix}
              walk={steps && {
                title: tr("Từ xem sản phẩm đến đơn xác nhận", "From product view to confirmed order"),
                sentence: `${shopeeFunnelHeadline(funnelData!)}.`,
                steps: [
                  { name: tr("Xem sản phẩm", "View a product"), cur: steps.visitors, prev: prevSteps?.visitors ?? null },
                  { name: "ATC", cur: steps.cartVisitors, prev: prevSteps?.cartVisitors ?? null },
                  { name: tr("Đặt mua", "Place an order"), cur: steps.buyers, prev: prevSteps?.buyers ?? null },
                  { name: tr("Đơn xác nhận", "Order confirmed"), cur: steps.buyersConfirmed, prev: prevSteps?.buyersConfirmed ?? null }
                ]
              }}
              origins={cardOrigins}
              originsTitle={`${SHOPEE_SHOP.productCard}: ${tr("khách tìm thấy sản phẩm từ đâu", "where shoppers find products")}`}
            >
              {kol && <KolPanel kol={kol} moves={kolMove} prevLabel={prevShort} />}
            </SourcePage>
            {scope.ads && s.adsSuite && hasShopeeAds(s.adsSuite) && <ShopeeShopAdsPanel shop={shop} />}
          </section>
        )}
        {shown("items") && (
          <section id="mr-items" className="scroll-mt-16" style={secStyle("items")}>
            <ItemPage
              no={secNo("items")}
              title={secTitle("items")}
              headline={itemHeadline(itemMoves, funnelData?.leaks ?? [], prevShort, secTitle("items"), true, prevConvOf)}
              prevLabel={prevShort}
              moves={itemMoves}
              liveOnly
              leaks={funnelData?.leaks ?? []}
              hidden={funnelData?.hidden ?? []}
              words={SHOPEE_WORDS()}
              cartRate={funnelData?.cartRate ?? null}
              prevOf={prevConvOf}
              internal={layout === "analysis" && canManage}
              priceAlerts={funnelData?.priceAlerts}
              promos={promoRows}
            />
          </section>
        )}
        {shown("plan") && (
          <section id="mr-plan" className="scroll-mt-16" style={secStyle("plan")}>
            <HighlightsPage
              no={secNo("plan")}
              title={secTitle("plan")}
              auto={highlightsAuto}
              note={report?.sectionNotes?.[highlightsKey()]}
              computedAt={s.computedAt}
              canManage={canManage}
              onSave={async (text) => onReportChange(await saveMonthlyReportSectionNote(brandId, `${month}-01`, highlightsKey(), text, "Shopee"))}
            >
              <PlanNeedPanel rows={nextRows} gphName={SM.gmvPerHour} monthLabel={monthLong(nextMonth)} />
            </HighlightsPage>
          </section>
        )}

        {/* ===== 1 · Tổng quan & KPI ===== */}
        {shown("summary") && (
        <section id="mr-summary" className="space-y-4 scroll-mt-16" style={secStyle("summary")}>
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
            channelTable={!(shown("channels") && shop?.channels)}
            channelNames={{ total: SHOPEE_SHOP.totalSales, live: "Livestream", sellerLive: SHOPEE_SHOP.sellerLive, affiliateLive: SHOPEE_SHOP.affiliateLive, video: tr("Video (người bán + Affiliate Video)", "Video (seller + Affiliate Video)"), card: SHOPEE_SHOP.productCard }}
            channels={shop?.channels ? { throughDay: shop.throughDay, cur: shopeeShopSplitThrough(shop, shop.throughDay), prev: shopPrev ? shopeeShopSplitThrough(shopPrev, Math.min(shop.throughDay, shopPrev.throughDay)) : null } : undefined}
            insight={layout === "brand" ? null : insight("summary")}
          />
          {layout !== "brand" && <ShopeeShopTrendPanel trend={trend} />}
          {opsNotes.length > 0 && warnBox(<ul style={{ paddingLeft: 16, listStyle: "disc", margin: 0 }}>{opsNotes.map((t, i) => <li key={i}>Chỉ OPS thấy: {t}</li>)}</ul>)}
        </section>
        )}

        {/* ===== cả shop · growth ===== */}
        {shown("growth") && layout === "full" && (
        <section id="mr-growth" className="space-y-4 scroll-mt-16" style={secStyle("growth")}>
          <ShopeeGrowthPage no={secNo("growth")} title={secTitle("growth")} headline={shopHeads.growth} {...shopProps} />
        </section>
        )}

        {/* ===== cả shop · channels ===== */}
        {shown("channels") && (
        <section id="mr-channels" className="space-y-4 scroll-mt-16" style={secStyle("channels")}>
          <ShopeeChannelsPage no={secNo("channels")} title={secTitle("channels")} headline={shopHeads.channels} {...shopProps} adsElsewhere={shown("ads")} />
        </section>
        )}

        {/* ===== 2 · Key Metrics ===== */}
        {shown("keymetrics") && (
        <section id="mr-keymetrics" className="space-y-4 scroll-mt-16" style={secStyle("keymetrics")}>
          <DemoPage>
            <DemoHead no={secNo("keymetrics")} title={secTitle("keymetrics")} headline={heads.keymetrics} />
            {s.streams.length === 0 ? (
              <DemoPanel title="Key Metrics"><p className="pns">{fileHint("Live List (…live_stream_list…xlsx)")}</p></DemoPanel>
            ) : (
              <DemoPanel
                title={tr(`${pm.km.all.rows.length} chỉ số, ${months.length === 3 ? "ba" : months.length} tháng ${winNote ? `cùng kỳ ${winNote}` : "cả tháng"}`, `${pm.km.all.rows.length} metrics, ${months.length} months, ${winNote ? `same period ${winNote}` : "full month"}`)}
                sub={tr(
                  `Màu xanh (tốt lên) / đỏ (xấu đi) khi đổi từ 10% trở lên so với tháng liền trước. ${METRIC.liveHours} và chỉ số quy mô đi theo giờ (${SM.gmv}, ${METRIC.orders}, ${METRIC.itemsSoldShopee}, ${METRIC.viewers}, ${METRIC.atc}) tô theo chiều: tăng xanh, giảm đỏ.`,
                  `Green (better) / red (worse) when a metric changes 10% or more vs the month before. ${METRIC.liveHours} and volume metrics that follow hours (${SM.gmv}, ${METRIC.orders}, ${METRIC.itemsSoldShopee}, ${METRIC.viewers}, ${METRIC.atc}) are coloured by direction: green up, red down.`
                )}
              >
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
            {insight("keymetrics")}
          </DemoPage>
        </section>
        )}

        {/* ===== 4 · Nguyên nhân ===== */}
        {shown("why") && (
        <section id="mr-why" className="pg on scroll-mt-16" style={secStyle("why")}>
          <WhyHead no={secNo("why")} title={secTitle("why")} headline={heads.why} kpis={whyKpis} />
          <div className="stk">
            <div className="pn">
              <div className="pnh">{tr(`Đóng góp của từng yếu tố vào thay đổi ${SM.gmv}`, `Each factor's contribution to the ${SM.gmv} change`)}</div>
              <div className="pns">
                Sales = {d ? d.parts.map((p) => SHOPEE_FACTOR_LABEL[p.key]).join(" × ") : `${METRIC.liveHours} × ${METRIC.viewersPerHour} × ${METRIC.atcRate} × ${SM.gmvPerAtc}`} · {pm.prevLabel ?? tr("tháng trước", "last month")} {tr("so với", "vs")} {pm.curLabel} ·{" "}
                {tr(`${d ? d.parts.length : 4} phần cộng đúng mức thay đổi.`, `the ${d ? d.parts.length : 4} parts add up exactly to the change.`)}
              </div>
              {bridgeHtml ? <Html html={bridgeHtml} /> : <p className="pns">{tr("Chưa đủ số của cả 2 kỳ (Giờ live, Viewers, ATC trong Live List) để tách nguyên nhân.", "Not enough data in both periods (live hours, Viewers, ATC in the Live List) to separate causes.")}</p>}
            </div>
            {funnel && <FunnelPanel stages={funnel.stages} ratios={funnel.ratios} prevShort={monthLong(prevMonth)} />}
          </div>
          {dayFactorHtml && (
            <div className="pn">
              <div className="pnh">{tr("Thay đổi các yếu tố theo loại ngày", "Factor changes by day type")}</div>
              <div className="pns">{tr("% thay đổi tháng này so với tháng trước; mỗi loại ngày so với chính nó theo lịch Campaign. Chỉ tô ô đổi từ 10% trở lên.", "% change this month vs last month; each day type compared with itself per the Campaign calendar. Only changes of 10% or more are coloured.")}</div>
              <DemoTable html={dayFactorHtml} />
              <div className="legend"><span>{tr(`Màu xanh: tăng · màu đỏ: giảm. ${METRIC.liveHours} do lịch quyết định nên đọc kèm số giờ, không coi là tốt hay xấu.`, `Green: up · red: down. ${METRIC.liveHours} is set by the schedule, so read it alongside the hours, not as good or bad.`)}</span></div>
            </div>
          )}
          {absHtml && (
            <div className="pn">
              <div className="pnh">{tr("Số đo từng loại ngày", "Measures by day type")}</div>
              <div className="pns">
                {tr(
                  `Ô đổi từ 10% trở lên so với tháng trước được tô (xanh tăng, đỏ giảm, đậm hơn khi thay đổi lớn). Mỗi loại ngày là một nhóm cột ${months.map((m) => monthShortLabel(m.month)).join(", ")} cùng màu nhận diện.`,
                  `Cells that changed 10% or more vs last month are coloured (green up, red down, darker for larger changes). Each day type is a group of ${months.map((m) => monthShortLabel(m.month)).join(", ")} columns in its own colour.`
                )}
              </div>
              <div className="tw"><table id="dayAbs" className="vt" dangerouslySetInnerHTML={{ __html: absHtml }} /></div>
              <div className="legend"><span>{tr(`${monthShortLabel(months[0].month)} là mốc, không tô · chỉ tô khi đổi từ 10% · xanh tăng, đỏ giảm`, `${monthShortLabel(months[0].month)} is the baseline, not coloured · coloured only from 10% · blue = ${METRIC.liveHours}`)}</span></div>
            </div>
          )}
          {o ? (
            <div className="stk">
              <div className="pn">
                <div className="pnh">{tr("Phễu chuyển đổi của live (file overview, cả tháng)", "Live conversion funnel (overview file, full month)")}</div>
                <div className="pns">{tr("Shopee chỉ cho Product Impressions / Product Clicks ở cấp cả tháng, không theo phiên.", "Shopee only provides Product Impressions / Product Clicks for the whole month, not per session.")}</div>
                <DemoTable html={overviewHtml} />
                <div className="legend"><span>{METRIC.gpm} {o.gpmPlaced > 0 ? fmtM(o.gpmPlaced) : "—"} · {METRIC.avgViewingDuration} {o.avgViewSec > 0 ? durLabel(o.avgViewSec) : "—"} · {METRIC.pcu} {fmtInt(o.pcu)} · {METRIC.liveNewFollowers} {fmtInt(o.newFollowers)}</span></div>
              </div>
              {sourcesHtml && (
                <div className="pn">
                  <div className="pnh">{tr("Nguồn traffic của live", "Live traffic sources")}</div>
                  <div className="pns">{tr("Sales và người xem theo Traffic Source dẫn vào phiên live (file overview).", "Sales and viewers by the Traffic Source leading into live sessions (overview file).")}</div>
                  <DemoTable html={sourcesHtml} />
                </div>
              )}
            </div>
          ) : (
            canManage && warnBox(<>Chỉ OPS thấy · Chưa có file overview (overview-v2…csv) của tháng — phễu Product Impressions → Clicks → ATC → Orders và nguồn traffic sẽ hiện khi tải lên ở Dữ Liệu Gốc.</>)
          )}
          {insight("why")}
        </section>
        )}

        {/* ===== cả shop · promo ===== */}
        {shown("promo") && (
        <section id="mr-promo" className="space-y-4 scroll-mt-16" style={secStyle("promo")}>
          <ShopeePromoPage no={secNo("promo")} title={secTitle("promo")} headline={shopHeads.promo} {...shopProps} />
        </section>
        )}

        {/* ===== 5 · Sản phẩm & khuyến mãi ===== */}
        {shown("products") && (
          <section id="mr-products" className="space-y-4 scroll-mt-16" style={secStyle("products")}>
            <PageHead no={secNo("products")} title={secTitle("products")} headline={heads.products} metrics={productMetrics} />
            <ProductsPageBody
              data={productsData}
              images={(name) => report?.sectionNotes?.[skuImageKey(name)]?.text}
              canManage={canManage}
              onSaveImage={async (name, dataUrl) => onReportChange(await saveMonthlyReportSectionNote(brandId, `${month}-01`, skuImageKey(name), dataUrl, "Shopee"))}
              curDaysLabel={cut != null ? ` (1–${cut}/${month.slice(5)})` : ""}
              prevMonthLabel={prevMonth.slice(5)}
              empty={<p className="text-sm text-center py-6" style={{ color: PAL.muted }}>{fileHint("Product List (…live_product_list…xlsx)")}</p>}
            />
            <ShopeeShopProductsPanel shop={shop} canManage={canManage} />
            {s.promo && (
              <DemoPanel title={tr("Khuyến mãi đã nhận", "Promotions claimed")} sub={tr("File overview: Shopee chỉ cho số lượng đã nhận; 1 xu quy ra 1 đồng, chưa biết xu do shop hay Shopee tài trợ.", "Overview file: Shopee only gives claimed counts; coins are counted at face value and it is not known whether the shop or Shopee funded them.")}>
                <DemoTable html={tbl([METRIC.coinsClaimed, METRIC.shopVoucherClaimed, METRIC.specialLiveVoucherClaimed], [[fmtInt(s.promo.coins), fmtInt(s.promo.vouchers), fmtInt(s.promo.liveVouchers)]])} />
              </DemoPanel>
            )}
            {insight("products")}
          </section>
        )}

        {/* ===== 7 · Quảng cáo (theo phạm vi dịch vụ) ===== */}
        {shown("ads") && (
          <section id="mr-ads" className="space-y-4 scroll-mt-16" style={secStyle("ads")}>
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
                {canManage && missingAds.length > 0 && warnBox(<>Chưa có file {missingAds.join(", ")} của tháng trong bản chụp này. Brand có chạy loại Ads đó: tải ở Nhập Ads (sàn Shopee) rồi bấm Cập nhật số liệu.</>)}
              </>
            ) : s.ads ? (
              <DemoPanel title={tr("Shopee Live Ads (cả tháng)", "Shopee Live Ads (full month)")} sub={tr("File Livestream Ads — tổng cả tháng theo chiến dịch. Shopee không cho số theo ngày nên chưa tách ROAS theo loại ngày.", "Livestream Ads file — full-month totals by campaign. Shopee gives no daily figures, so ROAS is not split by day type.")}>
                <DemoTable
                  html={tbl(
                    [METRIC.expense, tr("Sales từ Ads", "Sales from Ads"), tr("% Sales live", "% of Live Sales"), METRIC.roas, METRIC.orders, `${METRIC.expense}/${METRIC.orders}`],
                    [[fmtVndFull(s.ads.expense), fmtVndFull(s.ads.gmv), h.gmv > 0 ? pct((s.ads.gmv / h.gmv) * 100) : "—", s.ads.roas != null ? `${fmtFixed(s.ads.roas, 1)}x` : "—", fmtInt(s.ads.orders), s.ads.costPerOrder != null ? fmtVndFull(s.ads.costPerOrder) : "—"]]
                  )}
                />
                {canManage && missingAds.length > 0 && warnBox(<>Bản chụp chỉ có file Livestream Ads. Nếu brand còn chạy {missingAds.join(", ")}: tải ở Nhập Ads (sàn Shopee) rồi bấm Cập nhật số liệu.</>)}
              </DemoPanel>
            ) : (
              canManage && warnBox(<>Chưa có file Ads Shopee tháng {month.slice(5)}/{month.slice(0, 4)} trong bản chụp này. Brand có chạy Ads: tải file ở Nhập Ads (sàn Shopee) rồi bấm Cập nhật số liệu. Không chạy Ads thì bỏ qua — brand không thấy dòng này.</>)
            )}
            {/* Gộp trùng 29/11: đủ file Ads (Shop+ / Product) thì ô "Doanh số từ Ads … ROAS" ở đầu trang đã là cùng số. */}
            {!fullAds && <ShopeeShopAdsPanel shop={shop} />}
            {insight("ads")}
          </section>
        )}

        {/* ===== 3 · Đơn huỷ (vị trí trang NMV của TikTok) ===== */}
        {shown("nmv") && (
          <section id="mr-nmv" className="space-y-4 scroll-mt-16" style={secStyle("nmv")}>
            <DemoPage>
              <DemoHead no={secNo("nmv")} title={secTitle("nmv")} headline={heads.nmv} />
              {cancelCur?.cancelRate == null ? (
                <DemoPanel title={`${SM.gmv} ${tr("và", "and")} ${METRIC.salesConfirmed}`}><p className="pns">{fileHint("Live List có cột Sales(Confirmed Order)")}</p></DemoPanel>
              ) : (
                <DemoStack>
                  <DemoPanel
                    title={tr(`${SM.gmv} tách thành ${METRIC.salesConfirmed} và phần đơn huỷ`, `${SM.gmv} split into ${METRIC.salesConfirmed} and cancellations`)}
                    sub={tr(
                      `${winNote ? `Cùng kỳ ${winNote} mỗi tháng` : "Cả tháng"} · thanh = ${METRIC.salesConfirmed}, vạch dọc = ${SM.gmv} (Sales(Placed Order)) · số xác nhận tính tới lúc tải Live List.`,
                      `${winNote ? `Same period ${winNote} each month` : "Full month"} · bar = ${METRIC.salesConfirmed}, vertical line = ${SM.gmv} (Sales(Placed Order)) · confirmed figures as of the Live List download.`
                    )}
                  >
                    <Html className="hb" html={cancelBars} />
                  </DemoPanel>
                  <DemoPanel
                    title={tr("Tỷ lệ đơn huỷ theo loại ngày", "Cancellation rate by day type")}
                    sub={tr(`% giá trị đặt không thành đơn xác nhận = 1 − ${METRIC.salesConfirmed} ÷ ${SM.gmv}; mỗi tháng theo khung campaign của chính tháng đó. Dưới ${CANCEL_MIN_ORDERS} đơn: chỉ tham khảo.`, `% of placed value not confirmed = 1 − ${METRIC.salesConfirmed} ÷ ${SM.gmv}; each month uses its own campaign windows. Under ${CANCEL_MIN_ORDERS} orders: reference only.`)}
                  >
                    <DemoTable html={cancelDayHtml} />
                  </DemoPanel>
                </DemoStack>
              )}
              <ShopeeShopCancelPanel shop={shop} liveGmv={h.gmv} liveConfirmed={h.confirmed} canManage={canManage} trend={trend} />
              {insight("nmv")}
            </DemoPage>
          </section>
        )}

        {/* ===== 6 · Host & khung giờ ===== */}
        {shown("people") && (
        <section id="mr-people" className="space-y-4 scroll-mt-16" style={secStyle("people")}>
          <PageHead no={secNo("people")} title={secTitle("people")} headline={heads.people} metrics={hostKpis(hostData)} />
          <HostPageBody data={hostData}>
            {canManage && hostQuality.reconciled < hostQuality.total && (
              <div className="mb-3">
                {warnBox(
                  <>
                    {hostQuality.total} phiên Shopee: {hostQuality.reconciled} đã đối soát bằng Live List
                    {hostQuality.manual > 0 ? `, ${hostQuality.manual} số tạm tính` : ""}. Đối soát ở &quot;Vận Hành Live → Đối Soát Số Liệu&quot; trước khi phát hành report.
                  </>
                )}
              </div>
            )}
            {canManage && unassigned && (
              <div className="mb-3">{warnBox(<>{unassigned.sessionCount} ca Shopee chưa gán host ({fmtVndShort(unassigned.gmv)} · {fmtFixed(unassigned.hours, 1)}h) không nằm trong bảng này — gán host cho ca để số về đúng người.</>)}</div>
            )}
          </HostPageBody>
          {insight("people")}
        </section>
        )}

        {/* ===== 8 · Kế hoạch tháng sau ===== */}
        {shown("next") && (
        <section id="mr-next" className="space-y-4 scroll-mt-16" style={secStyle("next")}>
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
          {insight("next")}
        </section>
        )}

        {!showAll && <div style={{ order: layout === "full" ? undefined : 99 }}><PagePager prev={curIdx > 0 ? rail[curIdx - 1] : null} next={curIdx < rail.length - 1 ? rail[curIdx + 1] : null} onSelect={goPage} /></div>}
      </div>
    </div>
  );
};
