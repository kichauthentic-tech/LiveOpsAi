import type { CustomerBook } from "../customers/customerBook";
import { cancelView, priceAll, type OrderBook } from "../orders/orderView";
import type { AnalyticsTab } from "../routes";
import { byOrders, trafficMoves, weakSource, type TrafficBook } from "../traffic/trafficBook";
import { between, mean } from "./build";
import { daysBetween, dm, mil, span, vn } from "./dates";
import type { NumLane, TimelineSpec } from "./spec";
import type { ProductStock } from "./stock";
import type { Finding, GiftSales, LaneKey, NumKey, SegKey, Stage, TimelineBar, TimelineDay } from "./types";

// Tầng phân tích Toàn cảnh thông minh: gom theo tuần, tính KPI cốt lõi so kỳ trước & target,
// phân rã biến động GMV theo Kênh và theo Phễu (Traffic × CR × AOV) quy ra tiền,
// xếp hạng Động lực vs Điểm rò rỉ GMV, và lọc nhiễu biểu đồ trục ngày. Thuần, không gọi DB.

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
  gmv: number;
  gmvPerDay: number | null;
  orders: number;
  traffic: number;
  cr: number | null;
  aov: number | null;
  ads: number;
  cir: number | null;
  liveGmv: number;
  liveHours: number;
  liveGmvPerHour: number | null;
  /** % chênh GMV/ngày so với tuần liền trước. */
  vsPrevPct: number | null;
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

export interface OverviewSummary {
  compareLabel: string | null;
  totalGmv: number;
  prevGmv: number | null;
  gmvDelta: number | null;
  gmvDeltaPct: number | null;
  knownDays: number;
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

/** Gom chuỗi ngày thành từng tuần (Thứ 2 → Chủ nhật, giữ gọn trong biên kỳ). */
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
    const gmv = sumBy(known, (d) => d.gmv);
    const gmvPerDay = mean(usual.length ? usual : known, "gmv");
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
      gmv,
      gmvPerDay,
      orders,
      traffic,
      cr: traffic > 0 && orders > 0 ? (orders / traffic) * 100 : null,
      aov: orders > 0 && gmv > 0 ? gmv / orders : null,
      ads,
      cir: gmv > 0 && ads > 0 ? (ads / gmv) * 100 : null,
      liveGmv,
      liveHours,
      liveGmvPerHour: liveHours > 0 ? liveGmv / liveHours : null,
      vsPrevPct
    });
  });
  return out;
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

/** Tổng hợp 6 KPI sống còn và bảng phân rã GMV cho kỳ đang chọn (cả tháng, 3 tháng hoặc 1 tuần). */
export function buildOverviewSummary(input: {
  days: TimelineDay[];
  prevDays: TimelineDay[];
  compareLabel: string | null;
  spec: TimelineSpec;
  target?: PlanTarget | null;
  orders?: { cur: OrderBook; prev: OrderBook | null } | null;
  gifts?: GiftSales[];
  isWholeMonth?: boolean;
}): OverviewSummary {
  const { days, prevDays, compareLabel, spec, target, orders, gifts = [], isWholeMonth = true } = input;
  const known = days.filter((d) => d.gmv != null);
  const prevKnown = prevDays.filter((d) => d.gmv != null);
  const totalGmv = sumBy(known, (d) => d.gmv);
  const scalePrev = known.length > 0 && prevKnown.length > 0 ? known.length / prevKnown.length : 1;
  const prevGmv = prevKnown.length > 0 ? sumBy(prevKnown, (d) => d.gmv) * scalePrev : null;
  const gmvDelta = prevGmv != null ? totalGmv - prevGmv : null;
  const gmvDeltaPct = prevGmv != null && prevGmv > 0 ? ((totalGmv - prevGmv) / prevGmv) * 100 : null;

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

  const kpis: OverviewKpi[] = [
    {
      key: "gmv",
      label: spec.words.gmv,
      value: known.length ? mil(totalGmv) : liveGmv > 0 ? mil(liveGmv) : "–",
      sub: known.length
        ? `${mil(totalGmv / known.length)}/ngày${giftTotal >= totalGmv * 0.05 ? ` · gồm ${mil(giftTotal)} quà tặng` : ""}`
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
          ? `CIR ${fmtPct(cir, 1)}${roas != null ? ` · ROAS ${vn(roas, 1)}×` : ""}`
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

  return {
    compareLabel,
    totalGmv,
    prevGmv,
    gmvDelta,
    gmvDeltaPct,
    knownDays: known.length,
    kpis,
    channelBridge,
    funnelBridge
  };
}

/** Xây 2 danh sách Động lực GMV (Drivers) & Điểm rò rỉ GMV (Leaks), xếp hạng theo mức ảnh hưởng. */
export function buildImpactCards(input: {
  days: TimelineDay[];
  bars: TimelineBar[];
  stages: Stage[];
  findings: Finding[];
  summary: OverviewSummary;
  spec: TimelineSpec;
  stockProducts: ProductStock[];
  orders?: { cur: OrderBook; prev: OrderBook | null } | null;
  traffic?: { cur: TrafficBook; prev: TrafficBook | null } | null;
  customers?: { cur: CustomerBook; prev: CustomerBook | null } | null;
  isWholeMonth?: boolean;
}): { drivers: ImpactCard[]; leaks: ImpactCard[] } {
  const { days, bars, findings, summary, spec, stockProducts, orders, traffic, customers, isWholeMonth = true } = input;
  const drivers: ImpactCard[] = [];
  const leaks: ImpactCard[] = [];
  const start = days[0]?.date ?? "";
  const end = days[days.length - 1]?.date ?? "";
  const gmvBase = Math.max(summary.totalGmv, 1);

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

  // 3. Hết hàng Hero SKU: ước tính số lượng bán bị hụt theo tốc độ bán những ngày còn hàng
  const known = days.filter((d) => d.gmv != null);
  const shopAov = sumBy(known, (d) => d.orders) > 0 ? summary.totalGmv / sumBy(known, (d) => d.orders) : 0;
  for (const b of bars.filter((x) => x.lane === "stock" && x.tone === "bad").slice(0, 2)) {
    const outDays = daysBetween(b.start, b.end).length;
    const prod = stockProducts.find((p) => p.short === b.item || p.product === b.item);
    let lostText = "";
    let estScore = gmvBase * 0.08;
    if (prod && prod.totalSold > 0) {
      const inStockDays = [...prod.stock.entries()].filter(([, st]) => st > 2).length;
      if (inStockDays >= 3) {
        const ratePerDay = prod.totalSold / inStockDays;
        const estUnits = Math.round(ratePerDay * outDays);
        if (estUnits >= 3) {
          lostText = ` Tốc độ bình thường ${vn(ratePerDay, 1)} món/ngày, ước tính hụt khoảng ${vn(estUnits)} món.`;
          if (shopAov > 0) estScore = estUnits * shopAov * 0.8;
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
      badge: `${outDays} ngày`,
      action: { type: "focus", start: b.start, end: b.end }
    });
  }

  // 4. Tín hiệu từ 3 tab con (chỉ kéo lên khi thực sự ảnh hưởng GMV)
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

  // 5. Gộp các nhận định từ timeline engine (tránh trùng hàng hết đã tách ở trên)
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
