import type { CustomerBook } from "../customers/customerBook";
import { normalizeSkuName } from "../dataraw/monthlyProductSlice";
import { addDays } from "../dateUtils";
import { cancelView, ownHandles, priceAll, type OrderBook, type OrderFile } from "../orders/orderView";
import type { AnalyticsTab } from "../routes";
import { byOrders, trafficMoves, weakSource, type TrafficBook } from "../traffic/trafficBook";
import { between, mean } from "./build";
import { daysBetween, dm, mil, span, vn } from "./dates";
import type {
  CreatorMatrixResult,
  DayTypeMixCheck,
  HalfMonthCompare,
  HostSlotCheck,
  LiveFunnelCheck,
  SkuDropRow,
  StockPlanResult,
  SubsidyPriceCheck,
  VariantOosRow
} from "./diagnostics";
import type { NumLane, TimelineSpec } from "./spec";
import type { ProductStock } from "./stock";
import type { Finding, GiftSales, LaneKey, NumKey, SegKey, Stage, TimelineBar, TimelineDay } from "./types";

// Tầng phân tích Toàn cảnh thông minh:
//  1. Gom theo tuần, tách nền ngày Daily vs Campaign để không bị ảo giác tăng/giảm khi lệch lịch sale.
//  2. Tính 6 KPI cốt lõi so kỳ trước & target, kèm Dự báo chốt tháng (Landing Forecast) theo trọng số ngày còn lại.
//  3. Phân rã biến động GMV theo Kênh và theo Phễu (Traffic × CR × AOV) quy ra tiền (± triệu VNĐ).
//  4. Xếp hạng Động lực vs Điểm rò rỉ GMV: quy đổi thiệt hại hết hàng Hero SKU ra VNĐ, cảnh báo CIR Ads phình, Creator trụ cột.
//  5. Lọc nhiễu biểu đồ trục ngày và xuất payload cho AI Executive Brief / Copy báo cáo nhanh.
// Thuần, không gọi DB.

export interface PlanTarget {
  shopTargetGmv: number;
  liveTargetGmv: number;
  adsBudget: number;
}

export interface WeekBucket {
  id: string;
  label: string;
  rangeLabel: string;
  start: string;
  end: string;
  days: number;
  knownDays: number;
  campDays: number;
  dailyDays: number;
  gmv: number;
  gmvPerDay: number | null;
  dailyGmvPerDay: number | null;
  campGmvPerDay: number | null;
  orders: number;
  traffic: number;
  cr: number | null;
  aov: number | null;
  ads: number;
  cir: number | null;
  liveGmv: number;
  liveHours: number;
  liveGmvPerHour: number | null;
  /** % chênh GMV/ngày tổng so với tuần liền trước. */
  vsPrevPct: number | null;
  /** % chênh GMV/ngày riêng ngày Daily so với tuần liền trước (tránh nhiễu ngày Campaign). */
  vsPrevDailyPct: number | null;
}

export interface OverviewKpi {
  key: string;
  label: string;
  value: string;
  sub: string;
  delta?: { text: string; tone: "up" | "dn" | "nt" };
  targetNote?: string;
}

export interface ChannelBridgeRow {
  key: SegKey;
  label: string;
  color: string;
  cur: number;
  prev: number;
  delta: number;
  sharePct: number;
}

export interface FunnelBridgeItem {
  key: "traffic" | "cr" | "aov";
  label: string;
  curText: string;
  prevText: string;
  pctChange: number;
  /** Mức đóng góp quy ra tiền (VNĐ), cộng 3 yếu tố đúng bằng chênh lệch GMV. */
  moneyImpact: number;
}

export interface DailyBasisSummary {
  curPerDay: number | null;
  prevPerDay: number | null;
  deltaPct: number | null;
  campCurPerDay: number | null;
}

export interface MonthForecastSummary {
  targetGmv: number;
  actualGmv: number;
  actualPct: number;
  projectedGmv: number;
  projectedPct: number;
  gapToTarget: number;
  remainingDays: number;
  remainingCampDays: number;
  needPerDay: number;
  currentDailyAvg: number;
}

export interface OverviewSummary {
  compareLabel: string | null;
  totalGmv: number;
  prevGmv: number | null;
  gmvDelta: number | null;
  gmvDeltaPct: number | null;
  adsTotal: number;
  prevAdsTotal: number | null;
  cir: number | null;
  prevCir: number | null;
  knownDays: number;
  dailyBasis: DailyBasisSummary;
  forecast: MonthForecastSummary | null;
  kpis: OverviewKpi[];
  channelBridge: ChannelBridgeRow[];
  funnelBridge: FunnelBridgeItem[];
}

export interface ImpactCard {
  id: string;
  kind: "driver" | "leak";
  tag: string;
  title: string;
  body: string;
  /** Độ lớn tác động ước tính (VNĐ) dùng để xếp hạng ưu tiên. */
  score: number;
  badge?: string;
  /** Mức độ bằng chứng: verified = đủ số đối chứng; check = mới có dấu hiệu / cần kiểm tra thêm. */
  confidence?: "verified" | "check";
  action: { type: "focus"; start: string; end: string } | { type: "tab"; tab: AnalyticsTab };
}

export interface SmartFilterResult<L> {
  bars: TimelineBar[];
  lanes: Partial<Record<LaneKey, L>>;
  nums: NumLane[];
  hiddenBars: number;
  hiddenLanes: number;
  hiddenNums: number;
}

export interface AiBriefResult {
  verdict: string;
  highlights: string[];
  actions: { priority: string; title: string; detail: string }[];
}

const sumBy = (days: TimelineDay[], fn: (d: TimelineDay) => number | null | undefined): number =>
  days.reduce((a, d) => a + (fn(d) ?? 0), 0);

const trafficOf = (d: TimelineDay, spec: TimelineSpec): number =>
  spec.loader === "shopee" ? (d.clicks ?? 0) : (d.visitors ?? 0);

const hasTraffic = (days: TimelineDay[], spec: TimelineSpec): boolean =>
  days.some((d) => (spec.loader === "shopee" ? d.clicks != null : d.visitors != null));

const fmtPct = (v: number, digits = 1): string => `${vn(v, digits)}%`;
const fmtSignedMil = (v: number): string => `${v >= 0 ? "+" : "−"}${mil(Math.abs(v))}`;
const fmtSignedPct = (v: number): string => `${v >= 0 ? "+" : "−"}${vn(Math.abs(v), Math.abs(v) < 10 ? 1 : 0)}%`;
const fmtAov = (v: number): string => (v >= 1e6 ? `${vn(v / 1e6, 2)}M` : `${vn(Math.round(v / 1e3))}K`);

/** Gom chuỗi ngày thành từng tuần (Thứ 2 → Chủ nhật, giữ gọn trong biên kỳ), tách riêng nền Daily & Campaign. */
export function buildWeekBuckets(
  days: TimelineDay[],
  spec: TimelineSpec,
  isCamp: (date: string) => boolean
): WeekBucket[] {
  if (!days.length) return [];
  const groups: TimelineDay[][] = [];
  for (const d of days) {
    const wd = new Date(`${d.date}T00:00:00Z`).getUTCDay(); // 0=CN, 1=T2
    const last = groups[groups.length - 1];
    if (!last || wd === 1) groups.push([d]);
    else last.push(d);
  }
  const out: WeekBucket[] = [];
  groups.forEach((ds, idx) => {
    const known = ds.filter((d) => d.gmv != null);
    const usual = known.filter((d) => !d.bigOrders);
    const dailyKnown = (usual.length ? usual : known).filter((d) => !isCamp(d.date));
    const campKnown = (usual.length ? usual : known).filter((d) => isCamp(d.date));
    const gmv = sumBy(known, (d) => d.gmv);
    const gmvPerDay = mean(usual.length ? usual : known, "gmv");
    const dailyGmvPerDay = mean(dailyKnown, "gmv");
    const campGmvPerDay = mean(campKnown, "gmv");
    const orders = sumBy(known, (d) => d.orders);
    const traffic = sumBy(known, (d) => trafficOf(d, spec));
    const ads = sumBy(ds, (d) => d.ads);
    const liveGmv = sumBy(ds, (d) => d.live ?? d.liveGmv ?? 0);
    const liveHours = sumBy(ds, (d) => d.hours);
    const prev = out[idx - 1];
    const vsPrevPct =
      prev?.gmvPerDay && prev.gmvPerDay > 0 && gmvPerDay != null
        ? ((gmvPerDay - prev.gmvPerDay) / prev.gmvPerDay) * 100
        : null;
    const vsPrevDailyPct =
      prev?.dailyGmvPerDay && prev.dailyGmvPerDay > 0 && dailyGmvPerDay != null
        ? ((dailyGmvPerDay - prev.dailyGmvPerDay) / prev.dailyGmvPerDay) * 100
        : null;
    const start = ds[0].date;
    const end = ds[ds.length - 1].date;
    out.push({
      id: `${start}_${end}`,
      label: `Tuần ${idx + 1}`,
      rangeLabel: span(start, end),
      start,
      end,
      days: ds.length,
      knownDays: known.length,
      campDays: ds.filter((d) => isCamp(d.date)).length,
      dailyDays: ds.filter((d) => !isCamp(d.date)).length,
      gmv,
      gmvPerDay,
      dailyGmvPerDay,
      campGmvPerDay,
      orders,
      traffic,
      cr: traffic > 0 && orders > 0 ? (orders / traffic) * 100 : null,
      aov: orders > 0 && gmv > 0 ? gmv / orders : null,
      ads,
      cir: gmv > 0 && ads > 0 ? (ads / gmv) * 100 : null,
      liveGmv,
      liveHours,
      liveGmvPerHour: liveHours > 0 ? liveGmv / liveHours : null,
      vsPrevPct,
      vsPrevDailyPct
    });
  });
  return out;
}

/** Dự báo chốt tháng khi đang xem tháng chưa kết thúc và có Target shop, có tính trọng số ngày Campaign còn lại. */
export function buildMonthForecast(input: {
  days: TimelineDay[];
  monthLastDate: string;
  targetGmv: number;
  isCamp: (date: string) => boolean;
}): MonthForecastSummary | null {
  const { days, monthLastDate, targetGmv, isCamp } = input;
  if (targetGmv <= 0 || !days.length) return null;
  const known = days.filter((d) => d.gmv != null);
  if (known.length < 3) return null;
  const lastKnownDate = known[known.length - 1].date;
  if (lastKnownDate >= monthLastDate) return null;

  const remainingDates = daysBetween(addDays(lastKnownDate, 1), monthLastDate);
  if (!remainingDates.length) return null;

  const actualGmv = sumBy(known, (d) => d.gmv);
  const usual = known.filter((d) => !d.bigOrders);
  const pool = usual.length >= 3 ? usual : known;
  const dailyPool = pool.filter((d) => !isCamp(d.date));
  const campPool = pool.filter((d) => isCamp(d.date));

  const overallAvg = mean(pool, "gmv") ?? actualGmv / known.length;
  const dailyAvg = mean(dailyPool, "gmv") ?? overallAvg;
  const campAvg = mean(campPool, "gmv") ?? dailyAvg * 2.2;

  const remainingCampDays = remainingDates.filter((d) => isCamp(d)).length;
  const remainingDailyDays = remainingDates.length - remainingCampDays;
  const projectedGmv = actualGmv + remainingDailyDays * dailyAvg + remainingCampDays * campAvg;
  const needPerDay = Math.max(0, targetGmv - actualGmv) / remainingDates.length;

  return {
    targetGmv,
    actualGmv,
    actualPct: (actualGmv / targetGmv) * 100,
    projectedGmv,
    projectedPct: (projectedGmv / targetGmv) * 100,
    gapToTarget: projectedGmv - targetGmv,
    remainingDays: remainingDates.length,
    remainingCampDays,
    needPerDay,
    currentDailyAvg: dailyAvg
  };
}

/** Tách chênh lệch GMV thành 3 yếu tố (Traffic, CR, AOV) theo tỷ trọng log để tổng cộng đúng bằng delta GMV. */
export function buildFunnelBridge(
  curDays: TimelineDay[],
  prevDays: TimelineDay[],
  spec: TimelineSpec
): FunnelBridgeItem[] {
  const cur = curDays.filter((d) => d.gmv != null && !d.bigOrders);
  const prev = prevDays.filter((d) => d.gmv != null && !d.bigOrders);
  if (!cur.length || !prev.length || !hasTraffic(cur, spec) || !hasTraffic(prev, spec)) return [];

  const curGmv = sumBy(cur, (d) => d.gmv);
  const prevGmv = sumBy(prev, (d) => d.gmv);
  const curOrders = sumBy(cur, (d) => d.orders);
  const prevOrders = sumBy(prev, (d) => d.orders);
  const curTraffic = sumBy(cur, (d) => trafficOf(d, spec));
  const prevTraffic = sumBy(prev, (d) => trafficOf(d, spec));

  if (curGmv <= 0 || prevGmv <= 0 || curOrders <= 0 || prevOrders <= 0 || curTraffic <= 0 || prevTraffic <= 0) {
    return [];
  }

  // Quy về cùng mức mỗi ngày nếu số ngày hai kỳ lệch nhau (ví dụ tuần đầu tháng ngắn hơn tuần sau).
  const scalePrev = cur.length / prev.length;
  const pGmv = prevGmv * scalePrev;
  const pTraffic = prevTraffic * scalePrev;
  const pOrders = prevOrders * scalePrev;

  const curCr = (curOrders / curTraffic) * 100;
  const prevCr = (pOrders / pTraffic) * 100;
  const curAov = curGmv / curOrders;
  const prevAov = pGmv / pOrders;

  const lTraffic = Math.log(curTraffic / pTraffic);
  const lCr = Math.log(curCr / prevCr);
  const lAov = Math.log(curAov / prevAov);
  const lTotal = lTraffic + lCr + lAov;
  const deltaGmv = curGmv - pGmv;

  const toMoney = (l: number) => (Math.abs(lTotal) > 1e-6 ? (deltaGmv * l) / lTotal : 0);

  const trafficLabel = spec.loader === "shopee" ? "Lượt nhấp sản phẩm" : "Lượt truy cập shop";
  return [
    {
      key: "traffic",
      label: trafficLabel,
      curText: vn(curTraffic),
      prevText: vn(Math.round(pTraffic)),
      pctChange: ((curTraffic - pTraffic) / pTraffic) * 100,
      moneyImpact: toMoney(lTraffic)
    },
    {
      key: "cr",
      label: "Tỷ lệ chuyển đổi (CR)",
      curText: fmtPct(curCr, curCr < 1 ? 2 : 1),
      prevText: fmtPct(prevCr, prevCr < 1 ? 2 : 1),
      pctChange: ((curCr - prevCr) / prevCr) * 100,
      moneyImpact: toMoney(lCr)
    },
    {
      key: "aov",
      label: "AOV",
      curText: fmtAov(curAov),
      prevText: fmtAov(prevAov),
      pctChange: ((curAov - prevAov) / prevAov) * 100,
      moneyImpact: toMoney(lAov)
    }
  ];
}

/** Tổng hợp 6 KPI sống còn, nền ngày Daily, dự báo chốt tháng và bảng phân rã GMV. */
export function buildOverviewSummary(input: {
  days: TimelineDay[];
  prevDays: TimelineDay[];
  compareLabel: string | null;
  spec: TimelineSpec;
  isCamp?: (date: string) => boolean;
  monthLastDate?: string;
  target?: PlanTarget | null;
  orders?: { cur: OrderBook; prev: OrderBook | null } | null;
  gifts?: GiftSales[];
  isWholeMonth?: boolean;
}): OverviewSummary {
  const {
    days,
    prevDays,
    compareLabel,
    spec,
    isCamp = () => false,
    monthLastDate,
    target,
    orders,
    gifts = [],
    isWholeMonth = true
  } = input;
  const known = days.filter((d) => d.gmv != null);
  const prevKnown = prevDays.filter((d) => d.gmv != null);
  const totalGmv = sumBy(known, (d) => d.gmv);
  const scalePrev = known.length > 0 && prevKnown.length > 0 ? known.length / prevKnown.length : 1;
  const prevGmv = prevKnown.length > 0 ? sumBy(prevKnown, (d) => d.gmv) * scalePrev : null;
  const gmvDelta = prevGmv != null ? totalGmv - prevGmv : null;
  const gmvDeltaPct = prevGmv != null && prevGmv > 0 ? ((totalGmv - prevGmv) / prevGmv) * 100 : null;

  // Tách nền ngày Daily vs ngày Campaign
  const curUsual = known.filter((d) => !d.bigOrders);
  const prevUsual = prevKnown.filter((d) => !d.bigOrders);
  const curDailyPerDay = mean(curUsual.filter((d) => !isCamp(d.date)), "gmv");
  const prevDailyPerDay = mean(prevUsual.filter((d) => !isCamp(d.date)), "gmv");
  const campCurPerDay = mean(curUsual.filter((d) => isCamp(d.date)), "gmv");
  const dailyBasis: DailyBasisSummary = {
    curPerDay: curDailyPerDay,
    prevPerDay: prevDailyPerDay,
    deltaPct:
      curDailyPerDay != null && prevDailyPerDay != null && prevDailyPerDay > 0
        ? ((curDailyPerDay - prevDailyPerDay) / prevDailyPerDay) * 100
        : null,
    campCurPerDay
  };

  const ordersCount = sumBy(known, (d) => d.orders);
  const prevOrders = prevKnown.length > 0 ? sumBy(prevKnown, (d) => d.orders) * scalePrev : null;
  const aov = ordersCount > 0 ? totalGmv / ordersCount : null;
  const prevAov = prevOrders && prevOrders > 0 && prevGmv != null ? prevGmv / prevOrders : null;
  const paidView = isWholeMonth && orders ? priceAll(orders.cur) : null;

  const traffic = sumBy(known, (d) => trafficOf(d, spec));
  const prevTraffic = prevKnown.length > 0 ? sumBy(prevKnown, (d) => trafficOf(d, spec)) * scalePrev : null;
  const cr = traffic > 0 && ordersCount > 0 ? (ordersCount / traffic) * 100 : null;
  const prevCr = prevTraffic && prevTraffic > 0 && prevOrders ? (prevOrders / prevTraffic) * 100 : null;

  const ads = sumBy(days, (d) => d.ads);
  const prevAds = prevDays.length > 0 ? sumBy(prevDays, (d) => d.ads) * scalePrev : null;
  const adsSales = sumBy(days, (d) => d.adsSales);
  const cir = totalGmv > 0 && ads > 0 ? (ads / totalGmv) * 100 : null;
  const prevCir = prevGmv && prevGmv > 0 && prevAds && prevAds > 0 ? (prevAds / prevGmv) * 100 : null;
  const roas = ads > 0 && adsSales > 0 ? adsSales / ads : null;

  const liveGmv = sumBy(days, (d) => d.live ?? d.liveGmv ?? 0);
  const liveHours = sumBy(days, (d) => d.hours);
  const liveRate = liveHours > 0 ? liveGmv / liveHours : null;
  const prevLiveGmv = prevDays.length > 0 ? sumBy(prevDays, (d) => d.live ?? d.liveGmv ?? 0) : null;
  const prevLiveHours = prevDays.length > 0 ? sumBy(prevDays, (d) => d.hours) : 0;
  const prevLiveRate = prevLiveHours > 0 && prevLiveGmv != null ? prevLiveGmv / prevLiveHours : null;

  const cancel = isWholeMonth && orders ? cancelView(orders.cur) : null;
  const prevCancel = isWholeMonth && orders?.prev ? cancelView(orders.prev) : null;
  const dayPlaced = sumBy(days, (d) => d.placed);
  const dayCancelled = sumBy(days, (d) => d.stacks?.placed?.x);
  const cancelRate = cancel ? cancel.rate : dayPlaced > 0 ? (dayCancelled / dayPlaced) * 100 : null;

  const giftTotal = gifts.reduce((a, g) => a + g.sales, 0);
  const deltaBadge = (pct: number | null, goodWhenUp = true): OverviewKpi["delta"] | undefined => {
    if (pct == null || !Number.isFinite(pct)) return undefined;
    const tone: "up" | "dn" | "nt" =
      Math.abs(pct) < 3 ? "nt" : (pct > 0) === goodWhenUp ? "up" : "dn";
    return { text: fmtSignedPct(pct), tone };
  };

  const dailyNote =
    curDailyPerDay != null && campCurPerDay != null
      ? ` · Daily ${mil(curDailyPerDay)}/ngày${dailyBasis.deltaPct != null ? ` (${fmtSignedPct(dailyBasis.deltaPct)})` : ""}`
      : "";

  const kpis: OverviewKpi[] = [
    {
      key: "gmv",
      label: spec.words.gmv,
      value: known.length ? mil(totalGmv) : liveGmv > 0 ? mil(liveGmv) : "–",
      sub: known.length
        ? `${mil(totalGmv / known.length)}/ngày${dailyNote}${giftTotal >= totalGmv * 0.05 ? ` · gồm ${mil(giftTotal)} quà tặng` : ""}`
        : "Chỉ có số liệu livestream",
      delta: deltaBadge(gmvDeltaPct, true),
      targetNote:
        isWholeMonth && target && target.shopTargetGmv > 0 && totalGmv > 0
          ? `Đạt ${vn((totalGmv / target.shopTargetGmv) * 100)}% target (${mil(target.shopTargetGmv)})`
          : undefined
    },
    {
      key: "orders",
      label: "Đơn & AOV",
      value: ordersCount > 0 ? `${vn(ordersCount)} đơn` : "–",
      sub:
        aov != null
          ? `AOV ${fmtAov(aov)}${paidView ? ` · thực trả ${fmtAov(paidView.paid)}` : ""}`
          : "Chưa có số liệu đơn",
      delta: deltaBadge(prevAov && aov ? ((aov - prevAov) / prevAov) * 100 : null, true)
    },
    {
      key: "funnel",
      label: spec.loader === "shopee" ? "Nhấp & Chuyển đổi" : "Truy cập & Chuyển đổi",
      value: cr != null ? fmtPct(cr, cr < 1 ? 2 : 1) : "–",
      sub: traffic > 0 ? `${vn(traffic)} ${spec.loader === "shopee" ? "lượt nhấp" : "khách truy cập"}` : "Chưa có số liệu traffic",
      delta: deltaBadge(prevCr && cr ? ((cr - prevCr) / prevCr) * 100 : null, true)
    },
    {
      key: "ads",
      label: "Ads cost & CIR",
      value: ads > 0 ? mil(ads) : "–",
      sub:
        cir != null
          ? `CIR ${fmtPct(cir, 1)}${prevCir != null ? ` (kỳ trước ${fmtPct(prevCir, 1)})` : ""}${roas != null ? ` · ROAS ${vn(roas, 1)}×` : ""}`
          : "Chưa có số liệu Ads",
      delta: deltaBadge(prevAds && prevAds > 0 && ads > 0 ? ((ads - prevAds) / prevAds) * 100 : null, false),
      targetNote:
        isWholeMonth && target && target.adsBudget > 0 && ads > 0
          ? `${vn((ads / target.adsBudget) * 100)}% ngân sách (${mil(target.adsBudget)})`
          : undefined
    },
    {
      key: "live",
      label: spec.words.live,
      value: liveRate != null ? `${mil(liveRate)}/giờ` : liveGmv > 0 ? mil(liveGmv) : "–",
      sub:
        liveHours > 0
          ? `${mil(liveGmv)} · ${vn(liveHours, 1)} giờ live`
          : "Không có phiên live trong kỳ",
      delta: deltaBadge(prevLiveRate && liveRate ? ((liveRate - prevLiveRate) / prevLiveRate) * 100 : null, true),
      targetNote:
        isWholeMonth && target && target.liveTargetGmv > 0 && liveGmv > 0
          ? `Đạt ${vn((liveGmv / target.liveTargetGmv) * 100)}% target live`
          : undefined
    },
    {
      key: "cancel",
      label: "Tỷ lệ huỷ đơn",
      value: cancelRate != null ? fmtPct(cancelRate, 1) : "–",
      sub: cancel
        ? `${vn(cancel.n)} đơn huỷ · ${mil(cancel.value)}`
        : dayPlaced > 0
          ? `${vn(dayCancelled)}/${vn(dayPlaced)} đơn đặt`
          : "Chưa có file đơn hàng",
      delta:
        cancel && prevCancel
          ? {
              text: `${cancel.rate - prevCancel.rate >= 0 ? "+" : "−"}${vn(Math.abs(cancel.rate - prevCancel.rate), 1)} điểm %`,
              tone: Math.abs(cancel.rate - prevCancel.rate) < 1.5 ? "nt" : cancel.rate < prevCancel.rate ? "up" : "dn"
            }
          : undefined
    }
  ];

  // Phân rã biến động theo Kênh
  const channelBridge: ChannelBridgeRow[] = spec.segments
    .map((g) => {
      const cur = sumBy(known, (d) => d[g.key]);
      const prev = prevKnown.length > 0 ? sumBy(prevKnown, (d) => d[g.key]) * scalePrev : 0;
      return {
        key: g.key,
        label: g.label,
        color: g.color,
        cur,
        prev,
        delta: prevKnown.length > 0 ? cur - prev : 0,
        sharePct: totalGmv > 0 ? (cur / totalGmv) * 100 : 0
      };
    })
    .filter((r) => r.cur > 0 || r.prev > 0)
    .sort((a, b) => (prevKnown.length > 0 ? Math.abs(b.delta) - Math.abs(a.delta) : b.cur - a.cur));

  const funnelBridge = buildFunnelBridge(days, prevDays, spec);
  const forecast =
    isWholeMonth && monthLastDate && target && target.shopTargetGmv > 0
      ? buildMonthForecast({ days, monthLastDate, targetGmv: target.shopTargetGmv, isCamp })
      : null;

  return {
    compareLabel,
    totalGmv,
    prevGmv,
    gmvDelta,
    gmvDeltaPct,
    adsTotal: ads,
    prevAdsTotal: prevAds,
    cir,
    prevCir,
    knownDays: known.length,
    dailyBasis,
    forecast,
    kpis,
    channelBridge,
    funnelBridge
  };
}

/** Đếm đơn của từng Creator ngoài shop từ file đơn hàng (TikTok). */
function creatorOrderCounts(files: OrderFile[], shopHandles: (string | null | undefined)[]): { total: number; byCreator: Map<string, number> } {
  const own = new Set(files.flatMap((f) => [...ownHandles(f.rows, shopHandles)]));
  const byCreator = new Map<string, number>();
  let total = 0;
  for (const f of files) {
    for (const r of f.rows) {
      if (r.t !== "cell") continue;
      const n = Number(r.n) || 0;
      total += n;
      const who = String(r.who ?? "");
      if (!who || who === "*" || own.has(who)) continue;
      byCreator.set(who, (byCreator.get(who) ?? 0) + n);
    }
  }
  return { total, byCreator };
}

/** Xây 2 danh sách Động lực GMV (Drivers) & Điểm rò rỉ GMV (Leaks), xếp hạng theo mức ảnh hưởng tiền. */
export function buildImpactCards(input: {
  days: TimelineDay[];
  bars: TimelineBar[];
  stages: Stage[];
  findings: Finding[];
  summary: OverviewSummary;
  spec: TimelineSpec;
  stockProducts: ProductStock[];
  skuPrices?: Record<string, number>;
  orders?: { cur: OrderBook; prev: OrderBook | null } | null;
  orderFiles?: OrderFile[];
  orderFileBefore?: OrderFile | null;
  shopHandles?: (string | null | undefined)[];
  traffic?: { cur: TrafficBook; prev: TrafficBook | null } | null;
  customers?: { cur: CustomerBook; prev: CustomerBook | null } | null;
  /** Kết quả kiểm chứng ngầm từ Diagnostic Engine — CHỈ nổi lên khi triệu chứng thực sự xảy ra ở brand này. */
  creatorMatrix?: CreatorMatrixResult | null;
  halfMonth?: HalfMonthCompare | null;
  variantOos?: VariantOosRow[];
  liveFunnel?: LiveFunnelCheck | null;
  hostSlot?: HostSlotCheck | null;
  subsidyPrice?: SubsidyPriceCheck | null;
  skuDrops?: SkuDropRow[];
  dayTypeMix?: DayTypeMixCheck | null;
  isWholeMonth?: boolean;
}): { drivers: ImpactCard[]; leaks: ImpactCard[] } {
  const {
    days,
    bars,
    findings,
    summary,
    spec,
    stockProducts,
    skuPrices = {},
    orders,
    orderFiles = [],
    orderFileBefore = null,
    shopHandles = [],
    traffic,
    customers,
    creatorMatrix = null,
    halfMonth = null,
    variantOos = [],
    liveFunnel = null,
    hostSlot = null,
    subsidyPrice = null,
    skuDrops = [],
    dayTypeMix = null,
    isWholeMonth = true
  } = input;
  const drivers: ImpactCard[] = [];
  const leaks: ImpactCard[] = [];
  const start = days[0]?.date ?? "";
  const end = days[days.length - 1]?.date ?? "";
  const gmvBase = Math.max(summary.totalGmv, 1);
  const known = days.filter((d) => d.gmv != null);
  const shopAov = sumBy(known, (d) => d.orders) > 0 ? summary.totalGmv / sumBy(known, (d) => d.orders) : 0;

  // 1. Kênh tăng mạnh nhất & tụt mạnh nhất so với kỳ trước
  if (summary.prevGmv != null) {
    const upCh = summary.channelBridge.filter((c) => c.delta >= gmvBase * 0.04).sort((a, b) => b.delta - a.delta)[0];
    if (upCh) {
      drivers.push({
        id: `ch-up-${upCh.key}`,
        kind: "driver",
        tag: "Kênh bán",
        title: `${upCh.label} kéo tăng ${mil(upCh.delta)} ${spec.words.gmv}`,
        body: `Đạt ${mil(upCh.cur)} (${vn(upCh.sharePct)}% toàn shop), kỳ trước ${mil(upCh.prev)}.`,
        score: upCh.delta,
        badge: fmtSignedMil(upCh.delta),
        action: { type: "focus", start, end }
      });
    }
    const dnCh = summary.channelBridge.filter((c) => c.delta <= -gmvBase * 0.04).sort((a, b) => a.delta - b.delta)[0];
    if (dnCh) {
      leaks.push({
        id: `ch-dn-${dnCh.key}`,
        kind: "leak",
        tag: "Kênh bán",
        title: `${dnCh.label} hụt ${mil(Math.abs(dnCh.delta))} so với kỳ trước`,
        body: `Còn ${mil(dnCh.cur)} (${vn(dnCh.sharePct)}% toàn shop), kỳ trước ${mil(dnCh.prev)}.`,
        score: Math.abs(dnCh.delta),
        badge: fmtSignedMil(dnCh.delta),
        action: { type: "focus", start, end }
      });
    }
  }

  // 2. Yếu tố phễu (Traffic / CR / AOV) tác động mạnh nhất
  const topFunnelUp = summary.funnelBridge.filter((f) => f.moneyImpact >= gmvBase * 0.04).sort((a, b) => b.moneyImpact - a.moneyImpact)[0];
  if (topFunnelUp) {
    drivers.push({
      id: `fn-up-${topFunnelUp.key}`,
      kind: "driver",
      tag: "Phễu GMV",
      title: `${topFunnelUp.label} tăng ${vn(topFunnelUp.pctChange, 0)}%`,
      body: `Từ ${topFunnelUp.prevText} lên ${topFunnelUp.curText}, đóng góp khoảng ${mil(topFunnelUp.moneyImpact)}.`,
      score: topFunnelUp.moneyImpact,
      badge: fmtSignedMil(topFunnelUp.moneyImpact),
      action: { type: "focus", start, end }
    });
  }
  const topFunnelDn = summary.funnelBridge.filter((f) => f.moneyImpact <= -gmvBase * 0.04).sort((a, b) => a.moneyImpact - b.moneyImpact)[0];
  if (topFunnelDn) {
    leaks.push({
      id: `fn-dn-${topFunnelDn.key}`,
      kind: "leak",
      tag: "Phễu GMV",
      title: `${topFunnelDn.label} giảm ${vn(Math.abs(topFunnelDn.pctChange), 0)}%`,
      body: `Từ ${topFunnelDn.prevText} xuống ${topFunnelDn.curText}, làm giảm khoảng ${mil(Math.abs(topFunnelDn.moneyImpact))}.`,
      score: Math.abs(topFunnelDn.moneyImpact),
      badge: fmtSignedMil(topFunnelDn.moneyImpact),
      action: { type: "focus", start, end }
    });
  }

  // 3. Biên lợi nhuận Ads (CIR phình to hay cải thiện rõ rệt so với kỳ trước)
  if (summary.cir != null && summary.prevCir != null && summary.prevAdsTotal && summary.prevAdsTotal > 0 && summary.gmvDeltaPct != null) {
    const cirDiff = summary.cir - summary.prevCir;
    const adsPct = ((summary.adsTotal - summary.prevAdsTotal) / summary.prevAdsTotal) * 100;
    const extraAdsCost = Math.max(0, summary.adsTotal - (summary.prevCir / 100) * summary.totalGmv);
    if (cirDiff >= 3 && adsPct - summary.gmvDeltaPct >= 15) {
      leaks.push({
        id: "ads-cir-up",
        kind: "leak",
        tag: "Ads & Biên",
        title: `CIR Ads tăng từ ${fmtPct(summary.prevCir, 1)} lên ${fmtPct(summary.cir, 1)}`,
        body: `Ads cost tăng ${fmtSignedPct(adsPct)} trong khi ${spec.words.gmv} chỉ biến động ${fmtSignedPct(summary.gmvDeltaPct)} — tăng thêm khoảng ${mil(extraAdsCost)} chi phí Ads trên cùng quy mô doanh số.`,
        score: extraAdsCost || gmvBase * 0.07,
        badge: `+${vn(cirDiff, 1)} điểm %`,
        action: { type: "focus", start, end }
      });
    } else if (cirDiff <= -2.5 && summary.gmvDeltaPct >= -5) {
      const savedAds = Math.max(0, (summary.prevCir / 100) * summary.totalGmv - summary.adsTotal);
      drivers.push({
        id: "ads-cir-down",
        kind: "driver",
        tag: "Ads & Biên",
        title: `Hiệu quả Ads cải thiện: CIR giảm từ ${fmtPct(summary.prevCir, 1)} xuống ${fmtPct(summary.cir, 1)}`,
        body: `Tiết kiệm khoảng ${mil(savedAds)} Ads cost so với tỷ lệ kỳ trước trong khi vẫn giữ được ${spec.words.gmv}.`,
        score: savedAds || gmvBase * 0.05,
        badge: `−${vn(Math.abs(cirDiff), 1)} điểm %`,
        action: { type: "focus", start, end }
      });
    }
  }

  // 4. Hết hàng Hero SKU: quy đổi chính xác sang VNĐ bằng đơn giá thực tế của từng SKU
  for (const b of bars.filter((x) => x.lane === "stock" && x.tone === "bad").slice(0, 2)) {
    const outDays = daysBetween(b.start, b.end).length;
    const prod = stockProducts.find((p) => p.short === b.item || p.product === b.item);
    let lostText = "";
    let estScore = gmvBase * 0.08;
    let badge = `${outDays} ngày`;
    if (prod && prod.totalSold > 0) {
      const inStockDays = [...prod.stock.entries()].filter(([, st]) => st > 2).length;
      if (inStockDays >= 3) {
        const ratePerDay = prod.totalSold / inStockDays;
        const estUnits = Math.round(ratePerDay * outDays);
        const unitPrice = skuPrices[normalizeSkuName(prod.product)] ?? 0;
        if (estUnits >= 3) {
          if (unitPrice > 0) {
            const estLostGmv = estUnits * unitPrice;
            lostText = ` Tốc độ ${vn(ratePerDay, 1)} món/ngày × đơn giá ~${fmtAov(unitPrice)} → ước tính mất ~${mil(estLostGmv)} (${vn(estUnits)} món).`;
            estScore = estLostGmv;
            badge = `Mất ~${mil(estLostGmv)}`;
          } else {
            lostText = ` Tốc độ bình thường ${vn(ratePerDay, 1)} món/ngày, ước tính hụt khoảng ${vn(estUnits)} món.`;
            if (shopAov > 0) estScore = estUnits * shopAov * 0.8;
          }
        }
      }
    }
    leaks.push({
      id: `stock-${b.id}`,
      kind: "leak",
      tag: "Tồn kho",
      title: `${b.name} (${outDays} ngày)`,
      body: `Từ ${dm(b.start)} đến ${dm(b.end)}.${b.detail ? ` ${b.detail}.` : ""}${lostText}`,
      score: estScore,
      badge,
      action: { type: "focus", start: b.start, end: b.end }
    });
  }

  // 5. Creator / KOL trụ cột (từ file đơn hàng)
  if (isWholeMonth && orderFiles.length) {
    const curC = creatorOrderCounts(orderFiles, shopHandles);
    const prevC = orderFileBefore ? creatorOrderCounts([orderFileBefore], shopHandles) : null;
    if (curC.total >= 20) {
      const topCur = [...curC.byCreator.entries()].sort((a, b) => b[1] - a[1])[0];
      if (topCur && topCur[1] >= Math.max(10, curC.total * 0.08)) {
        const [name, n] = topCur;
        const share = (n / curC.total) * 100;
        const prevN = prevC?.byCreator.get(name) ?? 0;
        drivers.push({
          id: `creator-top-${name}`,
          kind: "driver",
          tag: "Creator / KOL",
          title: `Creator @${name} đóng góp ${vn(n)} đơn (${vn(share)}% toàn shop)`,
          body: prevN > 0 ? `Tháng trước @${name} có ${vn(prevN)} đơn.` : "Là creator đóng góp nhiều đơn nhất trong kỳ.",
          score: n * (shopAov || 300_000),
          badge: `${vn(share)}% đơn`,
          action: { type: "focus", start, end }
        });
      }
    }
    if (prevC && prevC.total >= 20) {
      const missingKey = [...prevC.byCreator.entries()]
        .filter(([, pn]) => pn >= Math.max(15, prevC.total * 0.08))
        .map(([name, pn]) => ({ name, pn, cn: curC.byCreator.get(name) ?? 0 }))
        .filter((x) => x.cn <= x.pn * 0.3)
        .sort((a, b) => b.pn - a.pn)[0];
      if (missingKey) {
        const dropOrders = missingKey.pn - missingKey.cn;
        leaks.push({
          id: `creator-drop-${missingKey.name}`,
          kind: "leak",
          tag: "Creator / KOL",
          title: `Creator trụ cột @${missingKey.name} giảm mạnh (${vn(missingKey.pn)} → ${vn(missingKey.cn)} đơn)`,
          body: `Tháng trước chiếm ${vn((missingKey.pn / prevC.total) * 100)}% đơn toàn shop nhưng kỳ này gần như không có đơn.`,
          score: dropOrders * (shopAov || 300_000),
          badge: `−${vn(dropOrders)} đơn`,
          action: { type: "focus", start, end }
        });
      }
    }
  }

  // 6. Tín hiệu từ 3 tab con (chỉ kéo lên khi thực sự ảnh hưởng GMV)
  if (isWholeMonth && orders) {
    const cv = cancelView(orders.cur);
    const prevCv = orders.prev ? cancelView(orders.prev) : null;
    if (cv && (cv.rate >= 12 || (prevCv && cv.rate - prevCv.rate >= 3))) {
      leaks.push({
        id: "tab-cancel",
        kind: "leak",
        tag: "Đơn hàng",
        title: `Tỷ lệ huỷ đơn ở mức ${fmtPct(cv.rate, 1)} (${mil(cv.value)})`,
        body: prevCv
          ? `Tăng từ ${fmtPct(prevCv.rate, 1)} tháng trước. Tổng ${vn(cv.n)} đơn huỷ — xem chi tiết lý do và khung giờ huỷ ở tab Đơn hàng.`
          : `Tổng ${vn(cv.n)} đơn bị huỷ trong kỳ — xem lý do huỷ chi tiết ở tab Đơn hàng.`,
        score: cv.value || gmvBase * 0.06,
        badge: fmtPct(cv.rate, 1),
        action: { type: "tab", tab: "orders" }
      });
    }
  }

  if (isWholeMonth && traffic) {
    const weak = weakSource(traffic.cur.card);
    if (weak) {
      const gapOrders = Math.max(0, Math.round(weak.expected - weak.orders));
      leaks.push({
        id: `tab-traffic-weak-${weak.name}`,
        kind: "leak",
        tag: "Nguồn khách",
        title: `Nguồn "${weak.name}" nhiều lượt nhấp nhưng ít đơn`,
        body: `${vn(weak.clicks)} lượt nhấp chỉ tạo ${vn(weak.orders)} đơn (mức chung khoảng ${vn(weak.expected)} đơn, hụt ~${vn(gapOrders)} đơn).`,
        score: gapOrders * (shopAov || 300_000),
        badge: `−${vn(gapOrders)} đơn`,
        action: { type: "tab", tab: "traffic" }
      });
    }
    if (traffic.prev) {
      const by = byOrders(traffic.cur) || byOrders(traffic.prev) ? "orders" : "gmv";
      const moves = trafficMoves(traffic.cur, traffic.prev, by);
      const topUp = moves.find((m) => m.value > m.valueBefore && m.value - m.valueBefore >= (by === "gmv" ? gmvBase * 0.04 : 15));
      if (topUp) {
        const diff = topUp.value - topUp.valueBefore;
        drivers.push({
          id: `tab-traffic-up-${topUp.name}`,
          kind: "driver",
          tag: "Nguồn khách",
          title: `Nguồn "${topUp.name}" tăng mạnh nhất`,
          body: by === "gmv"
            ? `Tăng ${mil(diff)} so với tháng trước (${mil(topUp.valueBefore)} → ${mil(topUp.value)}).`
            : `Tăng ${vn(diff)} đơn so với tháng trước (${vn(topUp.valueBefore)} → ${vn(topUp.value)} đơn).`,
          score: by === "gmv" ? diff : diff * (shopAov || 300_000),
          badge: by === "gmv" ? fmtSignedMil(diff) : `+${vn(diff)} đơn`,
          action: { type: "tab", tab: "traffic" }
        });
      }
    }
  }

  if (isWholeMonth && customers?.prev) {
    const curNew = customers.cur.fresh.n;
    const prevNew = customers.prev.fresh.n * (customers.cur.days / Math.max(1, customers.prev.days));
    if (prevNew >= 20) {
      const pct = ((curNew - prevNew) / prevNew) * 100;
      if (pct <= -15) {
        leaks.push({
          id: "tab-cust-drop",
          kind: "leak",
          tag: "Khách hàng",
          title: `Khách mới giảm ${vn(Math.abs(pct), 0)}% so với tháng trước`,
          body: `Còn ${vn(curNew)} khách mới (cùng số ngày tháng trước khoảng ${vn(Math.round(prevNew))} khách).`,
          score: Math.abs(curNew - prevNew) * (shopAov || 300_000),
          badge: fmtSignedPct(pct),
          action: { type: "tab", tab: "customers" }
        });
      } else if (pct >= 20) {
        drivers.push({
          id: "tab-cust-up",
          kind: "driver",
          tag: "Khách hàng",
          title: `Khách mới tăng ${vn(pct, 0)}% so với tháng trước`,
          body: `Đạt ${vn(curNew)} khách mới (cùng số ngày tháng trước khoảng ${vn(Math.round(prevNew))} khách).`,
          score: (curNew - prevNew) * (shopAov || 300_000),
          badge: fmtSignedPct(pct),
          action: { type: "tab", tab: "customers" }
        });
      }
    }
  }

  // 6b. Kiểm chứng giả thuyết ngầm theo triệu chứng (chỉ nổi lên khi brand này thực sự có bất thường đó!)
  if (isWholeMonth && halfMonth && halfMonth.brandLiveRatePct != null && halfMonth.brandLiveRatePct <= -20) {
    const midDate = `${days[0].date.slice(0, 8)}16`;
    leaks.push({
      id: "hyp-half-month-drop",
      kind: "leak",
      tag: "Chẩn đoán",
      title: `Nửa sau tháng giảm ${vn(Math.abs(halfMonth.brandLiveRatePct))}% GMV/giờ Brand Live`,
      body: halfMonth.verdict,
      score: gmvBase * 0.12,
      badge: `${vn(halfMonth.brandLiveRatePct)}%`,
      confidence: "verified",
      action: { type: "focus", start: midDate, end }
    });
  }

  if (isWholeMonth && creatorMatrix) {
    const brandCh = summary.channelBridge.find((c) => c.key === "live");
    const cWith = creatorMatrix.cells.find((c) => c.key === "camp_with");
    const cWithout = creatorMatrix.cells.find((c) => c.key === "camp_without");
    const dWith = creatorMatrix.cells.find((c) => c.key === "daily_with");
    const dWithout = creatorMatrix.cells.find((c) => c.key === "daily_without");
    const campDiff =
      cWith?.brandLivePerHour && cWithout?.brandLivePerHour
        ? ((cWith.brandLivePerHour - cWithout.brandLivePerHour) / cWithout.brandLivePerHour) * 100
        : null;
    const dailyDiff =
      dWith?.brandLivePerHour && dWithout?.brandLivePerHour
        ? ((dWith.brandLivePerHour - dWithout.brandLivePerHour) / dWithout.brandLivePerHour) * 100
        : null;
    // Chỉ nổi lên khi thực sự có xung đột kênh (Brand Live giảm trong khi toàn shop tăng, hoặc lệch hiệu suất >= 20%)
    const diverging = summary.gmvDelta != null && summary.gmvDelta > 0 && brandCh != null && brandCh.delta < -gmvBase * 0.03;
    if (diverging || (campDiff != null && Math.abs(campDiff) >= 20) || (dailyDiff != null && dailyDiff <= -20)) {
      leaks.push({
        id: "hyp-creator-compare",
        kind: "leak",
        tag: "Đối chứng kênh",
        title: diverging
          ? "Toàn shop tăng nhưng Brand Live giảm — đối chứng Creator"
          : "Biến động hiệu suất Brand Live quanh ngày có Creator lớn",
        body: creatorMatrix.verdict,
        score: Math.abs(brandCh?.delta ?? 0) || gmvBase * 0.09,
        badge: "Đã đối chứng",
        confidence: "verified",
        action: { type: "focus", start, end }
      });
    }
  }

  if (variantOos.length > 0) {
    const worstOos = variantOos
      .filter((r) => r.variants >= 3 && r.everOos / r.variants >= 0.35)
      .sort((a, b) => b.totalSold - a.totalSold)[0];
    if (worstOos) {
      const restockNote = worstOos.restocks.length
        ? ` Đợt restock gần nhất: ${worstOos.restocks.map((x) => `${dm(x.date)} (+${vn(x.qty)})`).join(", ")}.`
        : "";
      const focusDate = worstOos.restocks[0]?.date ?? end;
      leaks.push({
        id: `hyp-variant-oos-${worstOos.short}`,
        kind: "leak",
        tag: "Lủng size",
        title: `${worstOos.short} từng hết ${worstOos.everOos}/${worstOos.variants} phân loại`,
        body: `Hiện cuối kỳ còn hết ${worstOos.endOos}/${worstOos.variants} phân loại (tồn tổng ${vn(worstOos.endStock)}).${restockNote}`,
        score: gmvBase * 0.07,
        badge: `${worstOos.everOos}/${worstOos.variants} size`,
        confidence: "verified",
        action: { type: "focus", start: focusDate, end: focusDate }
      });
    }
  }

  // 6c. 5 phép kiểm chứng ngầm cho Livestream & Giá/SKU (chỉ nổi lên khi thực sự có bất thường)
  if (liveFunnel && Math.abs(liveFunnel.rateChangePct) >= 15 && liveFunnel.mainDriver) {
    const md = liveFunnel.mainDriver;
    const isDrop = liveFunnel.rateChangePct < 0;
    const card: ImpactCard = {
      id: `hyp-live-funnel-${md.key}`,
      kind: isDrop ? "leak" : "driver",
      tag: "Phễu phòng Live",
      title: `Hiệu suất phòng Live ${isDrop ? "giảm" : "tăng"} ${vn(Math.abs(liveFunnel.rateChangePct))}%/giờ — chính do ${md.label}`,
      body: `GMV/giờ ${mil(liveFunnel.prevGmvPerHour)} → ${mil(liveFunnel.curGmvPerHour)}. Yếu tố lệch mạnh nhất: ${md.label} (${md.prevText} → ${md.curText}, ${fmtSignedPct(md.pctChange)}).`,
      score: gmvBase * 0.11,
      badge: fmtSignedPct(liveFunnel.rateChangePct),
      confidence: "verified",
      action: { type: "focus", start, end }
    };
    if (isDrop) leaks.push(card);
    else drivers.push(card);
  }

  if (hostSlot?.droppedHost) {
    const h = hostSlot.droppedHost;
    leaks.push({
      id: `hyp-host-drop-${h.name}`,
      kind: "leak",
      tag: "Nhân sự Live",
      title: `Host trụ cột ${h.name} giảm giờ live (${vn(h.prevHours, 1)}h → ${vn(h.curHours, 1)}h)`,
      body: `Kỳ trước ${h.name} đảm nhận ${vn(h.prevSharePct)}% tổng giờ live — cần kiểm tra ảnh hưởng lên hiệu suất phòng live.`,
      score: gmvBase * 0.08,
      badge: `${vn(h.curHours - h.prevHours, 1)}h`,
      confidence: "verified",
      action: { type: "focus", start, end }
    });
  }

  if (hostSlot?.primeTimeShift && hostSlot.primeTimeShift.diffPts <= -12) {
    const pt = hostSlot.primeTimeShift;
    leaks.push({
      id: "hyp-prime-slot-drop",
      kind: "leak",
      tag: "Khung giờ Live",
      title: `Tỷ trọng khung giờ tối (18h–24h) giảm ${vn(Math.abs(pt.diffPts))} điểm %`,
      body: `Từ ${vn(pt.prevPct)}% kỳ trước xuống ${vn(pt.curPct)}% kỳ này — lệch khung giờ vàng thường kéo giảm GMV/giờ.`,
      score: gmvBase * 0.07,
      badge: `−${vn(Math.abs(pt.diffPts))} điểm %`,
      confidence: "verified",
      action: { type: "focus", start, end }
    });
  }

  if (subsidyPrice?.subsidyDrop) {
    const sub = subsidyPrice.subsidyDrop;
    leaks.push({
      id: "hyp-subsidy-drop",
      kind: "leak",
      tag: "Trợ giá sàn",
      title: `Trợ giá sàn giảm từ ${vn(sub.prevPct, 1)}% xuống ${vn(sub.curPct, 1)}%`,
      body: `Giảm ${vn(Math.abs(sub.diffPts), 1)} điểm % so với kỳ trước — khách phải trả cao hơn, dễ ảnh hưởng tỷ lệ chuyển đổi.`,
      score: gmvBase * 0.08,
      badge: `−${vn(Math.abs(sub.diffPts), 1)} điểm %`,
      confidence: "verified",
      action: { type: "focus", start, end }
    });
  }

  if (skuDrops.length > 0) {
    const topDrop = skuDrops[0];
    const lost = topDrop.prevGmv - topDrop.curGmv;
    leaks.push({
      id: `hyp-sku-drop-${topDrop.name}`,
      kind: "leak",
      tag: "Hero SKU",
      title: `${topDrop.name.slice(0, 42)} tụt ${vn(Math.abs(topDrop.dropPct))}% dù còn hàng`,
      body: `Giảm từ ${mil(topDrop.prevGmv)} xuống ${mil(topDrop.curGmv)} so với tháng trước${topDrop.endStock != null ? ` (tồn cuối kỳ vẫn còn ${vn(topDrop.endStock)})` : ""} — cần kiểm tra lại giá bán, đối thủ hoặc vị trí ghim giỏ live.`,
      score: lost,
      badge: `−${mil(lost)}`,
      confidence: "verified",
      action: { type: "focus", start, end }
    });
  }

  if (dayTypeMix && Math.abs(dayTypeMix.mixImpactPerDay) >= Math.abs(dayTypeMix.deltaPerDay) * 0.45 && Math.abs(dayTypeMix.deltaPerDay) >= (gmvBase / Math.max(1, known.length)) * 0.1) {
    const mixDown = dayTypeMix.mixImpactPerDay < 0;
    const card: ImpactCard = {
      id: "hyp-daytype-mix",
      kind: mixDown ? "leak" : "driver",
      tag: "Lịch Campaign",
      title: mixDown
        ? "Giảm một phần do ít ngày Campaign hơn kỳ trước"
        : "Tăng một phần nhờ tỷ trọng ngày Campaign cao hơn",
      body: `Chênh ${fmtSignedMil(dayTypeMix.deltaPerDay)}/ngày: trong đó ${fmtSignedMil(dayTypeMix.mixImpactPerDay)}/ngày do cơ cấu lịch (${vn(dayTypeMix.prevCampSharePct)}% → ${vn(dayTypeMix.curCampSharePct)}% ngày Campaign), còn lại ${fmtSignedMil(dayTypeMix.perfImpactPerDay)}/ngày do hiệu suất bán thực tế.`,
      score: Math.abs(dayTypeMix.mixImpactPerDay) * Math.max(1, known.length) * 0.5,
      badge: fmtSignedMil(dayTypeMix.mixImpactPerDay) + "/ngày",
      confidence: "verified",
      action: { type: "focus", start, end }
    };
    if (mixDown) leaks.push(card);
    else drivers.push(card);
  }

  // 7. Gộp các nhận định từ timeline engine (tránh trùng hàng hết đã tách ở trên)
  for (const f of findings) {
    if (/hết hàng|hết các phân loại/i.test(f.title)) continue;
    const isLeak = /yếu nhất|giảm|gần như tắt|không có đơn|hết sản phẩm|chưa xác nhận|quà tặng|Ads .* chi/i.test(f.title);
    const card: ImpactCard = {
      id: `f-${f.title}`,
      kind: isLeak ? "leak" : "driver",
      tag: /Ads/i.test(f.title)
        ? "Ads"
        : /live/i.test(f.title)
          ? "Livestream"
          : /Voucher|Flash|campaign/i.test(f.title)
            ? "Campaign"
            : "Diễn biến",
      title: f.title,
      body: f.body,
      score: gmvBase * (isLeak ? 0.05 : 0.06),
      action: { type: "focus", start: f.start, end: f.end }
    };
    if (isLeak) leaks.push(card);
    else drivers.push(card);
  }

  // Giữ top 5 mỗi cột, ưu tiên thẻ tác động tiền lớn nhất
  const dedupe = (list: ImpactCard[]) => {
    const seen = new Set<string>();
    return list
      .sort((a, b) => b.score - a.score)
      .filter((x) => {
        if (seen.has(x.title)) return false;
        seen.add(x.title);
        return true;
      })
      .slice(0, 5);
  };

  return { drivers: dedupe(drivers), leaks: dedupe(leaks) };
}

const CORE_NUM_KEYS = new Set<NumKey>(["clicks", "conv", "ads", "platformPct"]);

/** Lọc bớt làn phụ và chương trình nhỏ lẻ / 0 đơn khi bật chế độ "Tập trung GMV". */
export function filterSmartTimeline<L>(input: {
  days: TimelineDay[];
  bars: TimelineBar[];
  lanes: Partial<Record<LaneKey, L>>;
  nums: NumLane[];
  focused: boolean;
}): SmartFilterResult<L> {
  const { days, bars, lanes, nums, focused } = input;
  if (!focused) return { bars, lanes, nums, hiddenBars: 0, hiddenLanes: 0, hiddenNums: 0 };

  const totalOrders = sumBy(days, (d) => d.orders);
  const totalGmv = sumBy(days, (d) => d.gmv);
  const minOrders = Math.max(5, totalOrders * 0.05);
  const minGmv = totalGmv * 0.05;

  const alwaysKeep = (b: TimelineBar) =>
    b.lane === "camp" || b.lane === "note" || (b.lane === "stock" && b.tone === "bad");

  const promoCandidates = bars.filter((b) => !alwaysKeep(b) && !b.idle && b.orders !== 0 && b.lane !== "stock");
  const strongPromos = promoCandidates.filter(
    (b) => (b.orders != null && b.orders >= minOrders) || (b.gmv != null && b.gmv >= minGmv)
  );
  // Nếu không chương trình nào vượt ngưỡng 5%, vẫn giữ tối đa 3 chương trình lớn nhất có đơn để trục thời gian không quá trống.
  const keptPromoSet = new Set(
    (strongPromos.length
      ? strongPromos
      : [...promoCandidates].sort((a, b) => (b.gmv ?? b.orders ?? 0) - (a.gmv ?? a.orders ?? 0)).slice(0, 3)
    ).map((b) => b.id)
  );

  const keptBars = bars.filter((b) => alwaysKeep(b) || keptPromoSet.has(b.id));
  const keptLaneKeys = new Set(keptBars.map((b) => b.lane));
  // Luôn giữ làn Chiến dịch để biết khung Campaign, ẩn các làn trống khác
  keptLaneKeys.add("camp");

  const keptLanes: Partial<Record<LaneKey, L>> = {};
  let hiddenLanes = 0;
  for (const [k, v] of Object.entries(lanes) as [LaneKey, L][]) {
    if (keptLaneKeys.has(k)) keptLanes[k] = v;
    else hiddenLanes++;
  }

  const keptNums = nums.filter((n) => CORE_NUM_KEYS.has(n.key));
  return {
    bars: keptBars,
    lanes: keptLanes,
    nums: keptNums,
    hiddenBars: bars.length - keptBars.length,
    hiddenLanes,
    hiddenNums: nums.length - keptNums.length
  };
}

/** Cắt mảng ngày của tháng liền trước về cùng số ngày để so sánh công bằng khi tháng đang chạy dở. */
export function alignPrevDays(curDays: TimelineDay[], prevMonthDays: TimelineDay[]): TimelineDay[] {
  const knownCur = curDays.filter((d) => d.gmv != null);
  if (!knownCur.length || !prevMonthDays.length) return [];
  const lastDayOfMonth = +knownCur[knownCur.length - 1].date.slice(8);
  const cutoff = prevMonthDays[0].date.slice(0, 8) + String(Math.min(lastDayOfMonth, prevMonthDays.length)).padStart(2, "0");
  return between(prevMonthDays, prevMonthDays[0].date, cutoff);
}

/** Dựng bản text sạch để Copy nhanh gửi nhóm / Brand (dùng AI Brief nếu đã tạo, hoặc bản tóm tắt chuẩn từ số liệu). */
export function formatOverviewCopyText(input: {
  brandName: string;
  platform: string;
  periodLabel: string;
  summary: OverviewSummary;
  drivers: ImpactCard[];
  leaks: ImpactCard[];
  aiBrief?: AiBriefResult | null;
}): string {
  const { brandName, platform, periodLabel, summary, drivers, leaks, aiBrief } = input;
  const lines: string[] = [
    `[Toàn cảnh ${brandName} · ${platform} — ${periodLabel}]`,
    ""
  ];
  if (aiBrief) {
    lines.push(`Kết luận: ${aiBrief.verdict}`, "");
    if (aiBrief.highlights.length) {
      lines.push("Điểm chính:");
      aiBrief.highlights.forEach((h) => lines.push(`• ${h}`));
      lines.push("");
    }
    if (aiBrief.actions.length) {
      lines.push("Hành động ưu tiên:");
      aiBrief.actions.forEach((a, i) => lines.push(`${i + 1}. [${a.priority}] ${a.title}: ${a.detail}`));
      lines.push("");
    }
  }
  lines.push("Chỉ số cốt lõi:");
  summary.kpis.forEach((k) => {
    const delta = k.delta ? ` (${k.delta.text})` : "";
    const tgt = k.targetNote ? ` · ${k.targetNote}` : "";
    lines.push(`• ${k.label}: ${k.value}${delta} — ${k.sub}${tgt}`);
  });
  if (summary.forecast) {
    const f = summary.forecast;
    lines.push(
      `• Dự báo chốt tháng: ${mil(f.projectedGmv)} (${vn(f.projectedPct)}% target, ${f.gapToTarget >= 0 ? "vượt" : "thiếu"} ${mil(Math.abs(f.gapToTarget))}) · Cần ${mil(f.needPerDay)}/ngày trong ${f.remainingDays} ngày còn lại.`
    );
  }
  if (!aiBrief) {
    if (drivers.length) {
      lines.push("", "Động lực chính:");
      drivers.slice(0, 3).forEach((d) => lines.push(`• ${d.title} — ${d.body}`));
    }
    if (leaks.length) {
      lines.push("", "Cần ưu tiên xử lý:");
      leaks.slice(0, 3).forEach((l) => lines.push(`• ${l.title} — ${l.body}`));
    }
  }
  return lines.join("\n");
}

/** Tự sinh 3–4 câu hỏi điều tra bám đúng triệu chứng thực sự xuất hiện ở brand này, kỳ này. */
export function buildSuggestedQuestions(input: {
  brandName: string;
  spec: TimelineSpec;
  summary: OverviewSummary;
  leaks: ImpactCard[];
  halfMonth: HalfMonthCompare | null;
  stockPlan: StockPlanResult;
  pinnedDate: string | null;
}): string[] {
  const { brandName, spec, summary, leaks, halfMonth, stockPlan, pinnedDate } = input;
  const qs: string[] = [];

  if (pinnedDate) {
    qs.push(`Giải phẫu ngày ${dm(pinnedDate)}: vì sao ${spec.words.gmv} thay đổi và yếu tố nào tác động mạnh nhất?`);
  }

  const brandCh = summary.channelBridge.find((c) => c.key === "live");
  if (summary.gmvDelta != null && summary.gmvDelta > 0 && brandCh && brandCh.delta < 0) {
    qs.push(`Vì sao toàn shop tăng ${mil(summary.gmvDelta)} nhưng ${brandCh.label} lại giảm ${mil(Math.abs(brandCh.delta))}?`);
  } else if (summary.gmvDelta != null && summary.gmvDelta < 0) {
    qs.push(`Nguyên nhân gốc rễ nào làm ${spec.words.gmv} giảm ${mil(Math.abs(summary.gmvDelta))} so với kỳ trước, và cần xử lý gì trước?`);
  }

  if (halfMonth && halfMonth.brandLiveRatePct != null && halfMonth.brandLiveRatePct <= -20) {
    qs.push(`Vì sao nửa sau tháng hiệu suất Brand Live tụt ${vn(Math.abs(halfMonth.brandLiveRatePct))}%/giờ so với nửa đầu tháng?`);
  }

  if (stockPlan.criticalCount > 0 || stockPlan.totalShortUnits > 0) {
    qs.push(`Dựa trên Top 10 SKU và tồn kho hiện tại, tháng sau ${brandName} cần ưu tiên nhập bổ sung những mã nào?`);
  }

  if (leaks.some((l) => l.id === "ads-cir-up")) {
    qs.push("Vì sao CIR Ads tăng mạnh trong kỳ này và nên tối ưu phân bổ ngân sách Ads thế nào?");
  }

  if (qs.length < 3) {
    qs.push(`Tóm tắt 3 nguyên nhân ảnh hưởng lớn nhất tới ${spec.words.gmv} của ${brandName} và đề xuất 3 hành động cho tuần tới.`);
  }
  return qs.slice(0, 4);
}
