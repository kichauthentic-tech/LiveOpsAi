import type { LiveSession } from "../../types";
import { normalizeSkuName, type TopSkuRow } from "../dataraw/monthlyProductSlice";
import { addDays } from "../dateUtils";
import { assertOnePlatform } from "../platforms/perf";
import type { ReportPlatform } from "../reportPlatform";
import type { OrderBook } from "../orders/orderView";
import { isCountable, sessionHours } from "../performance/hostPerformance";
import { between, mean } from "./build";
import { dm, mil, vn } from "./dates";
import type { TimelineSpec } from "./spec";
import type { ProductStock } from "./stock";
import type { CreatorDayLive, SegKey, TimelineBar, TimelineDay } from "./types";

// Diagnostic Engine — tầng phân tích chẩn đoán gốc rễ (Root Cause) chạy 100% bằng code thuần:
//  1. Đối chứng 2×2 (Campaign/Daily × Có/Không có Creator Live lớn)
//  2. Đối chứng Nửa đầu tháng (01–15) vs Nửa sau tháng (16–cuối) kèm Ads & scheme kết thúc giữa tháng
//  3. Lủng size theo phân loại (Variant OOS) & thời điểm Restock
//  4. Giải phẫu 1 ngày (Day X-Ray): 6 lớp nguyên nhân khi bấm vào bất kỳ ngày nào
//  5. Lập kế hoạch Hàng & Tồn kho tháng sau (Product & Stock Plan) theo Target 2 kênh

export interface CreatorMatrixCell {
  key: "camp_with" | "camp_without" | "daily_with" | "daily_without";
  label: string;
  days: number;
  shopGmvPerDay: number;
  brandLivePerDay: number;
  brandLivePerHour: number | null;
  creatorLivePerDay: number;
}

export interface CreatorMatrixResult {
  threshold: number;
  cells: CreatorMatrixCell[];
  verdict: string;
}

export interface HalfMonthSide {
  label: string;
  days: number;
  gmvPerDay: number;
  brandLivePerHour: number | null;
  liveHours: number;
  adsPerDay: number | null;
  trafficPerDay: number | null;
}

export interface HalfMonthCompare {
  first: HalfMonthSide;
  second: HalfMonthSide;
  brandLiveRatePct: number | null;
  adsPerDayPct: number | null;
  gmvPerDayPct: number | null;
  endedMidMonth: { name: string; end: string; gmv: number | null; orders: number | null }[];
  verdict: string;
}

export interface VariantOosRow {
  product: string;
  short: string;
  totalSold: number;
  variants: number;
  everOos: number;
  endOos: number;
  endStock: number;
  restocks: { date: string; qty: number }[];
}

export interface DayXRayData {
  date: string;
  isCamp: boolean;
  gmv: number | null;
  sameTypeAvg: number | null;
  ratioToSameType: number | null;
  orders: number | null;
  traffic: number | null;
  segments: { key: SegKey; label: string; color: string; value: number; sharePct: number }[];
  liveHours: number;
  zeroHours: number;
  brandLivePerHour: number | null;
  creatorLives: CreatorDayLive[];
  ads: number | null;
  adsPrev7Avg: number | null;
  cir: number | null;
  startedBars: TimelineBar[];
  endedBars: TimelineBar[];
  runningBars: TimelineBar[];
  stockIssues: TimelineBar[];
  restocksToday: { product: string; qty: number }[];
  hourlyOrders: number[];
  peakHour: { hour: number; orders: number } | null;
}

export interface StockPlanRow {
  name: string;
  short: string;
  brandSharePct: number;
  otherSharePct: number;
  unitPrice: number;
  needBrandUnits: number;
  needOtherUnits: number;
  totalNeedUnits: number;
  currentStock: number | null;
  endOosVariants: number;
  totalVariants: number;
  gap: number | null;
  status: "critical" | "short" | "oos_variant" | "ok" | "no_stock";
}

export interface StockPlanResult {
  rows: StockPlanRow[];
  top10BrandSharePct: number;
  top10OtherSharePct: number;
  totalShortUnits: number;
  criticalCount: number;
}

const sumBy = (days: TimelineDay[], fn: (d: TimelineDay) => number | null | undefined): number =>
  days.reduce((a, d) => a + (fn(d) ?? 0), 0);

const creatorGmvOf = (d: TimelineDay, spec: TimelineSpec): number =>
  spec.loader === "shopee" ? (d.kolLive ?? 0) : (d.creatorLive ?? 0);

const trafficOf = (d: TimelineDay, spec: TimelineSpec): number =>
  spec.loader === "shopee" ? (d.clicks ?? 0) : (d.visitors ?? 0);

/** 1. Đối chứng 2×2: (Campaign / Daily) × (Có Creator Live lớn / Không có Creator Live lớn). */
export function buildCreatorMatrix(
  days: TimelineDay[],
  isCamp: (date: string) => boolean,
  spec: TimelineSpec,
  threshold = 10_000_000
): CreatorMatrixResult | null {
  const known = days.filter((d) => d.gmv != null && !d.bigOrders);
  if (known.length < 7) return null;
  const hasAnyCreator = known.some((d) => creatorGmvOf(d, spec) >= threshold);
  if (!hasAnyCreator) return null;

  const buckets: { key: CreatorMatrixCell["key"]; label: string; list: TimelineDay[] }[] = [
    { key: "camp_with", label: "Campaign · Có Creator lớn", list: known.filter((d) => isCamp(d.date) && creatorGmvOf(d, spec) >= threshold) },
    { key: "camp_without", label: "Campaign · Không Creator lớn", list: known.filter((d) => isCamp(d.date) && creatorGmvOf(d, spec) < threshold) },
    { key: "daily_with", label: "Daily · Có Creator lớn", list: known.filter((d) => !isCamp(d.date) && creatorGmvOf(d, spec) >= threshold) },
    { key: "daily_without", label: "Daily · Không Creator lớn", list: known.filter((d) => !isCamp(d.date) && creatorGmvOf(d, spec) < threshold) }
  ];

  const cells: CreatorMatrixCell[] = buckets
    .filter((b) => b.list.length > 0)
    .map((b) => {
      const n = b.list.length;
      const liveGmv = sumBy(b.list, (d) => d.live ?? d.liveGmv ?? 0);
      const liveH = sumBy(b.list, (d) => d.hours);
      return {
        key: b.key,
        label: b.label,
        days: n,
        shopGmvPerDay: sumBy(b.list, (d) => d.gmv) / n,
        brandLivePerDay: liveGmv / n,
        brandLivePerHour: liveH > 0 ? liveGmv / liveH : null,
        creatorLivePerDay: sumBy(b.list, (d) => creatorGmvOf(d, spec)) / n
      };
    });

  const cWith = cells.find((c) => c.key === "camp_with");
  const cWithout = cells.find((c) => c.key === "camp_without");
  const dWith = cells.find((c) => c.key === "daily_with");
  const dWithout = cells.find((c) => c.key === "daily_without");

  let verdict = `Ngưỡng ngày có Creator lớn: từ ${mil(threshold)}/ngày trở lên.`;
  if (cWith?.brandLivePerHour && cWithout?.brandLivePerHour) {
    const diffPct = ((cWith.brandLivePerHour - cWithout.brandLivePerHour) / cWithout.brandLivePerHour) * 100;
    if (diffPct <= -15) {
      verdict = `Campaign có Creator lớn: Brand Live ${mil(cWith.brandLivePerHour)}/giờ, thấp hơn ${vn(Math.abs(diffPct))}%.`;
    } else if (diffPct >= 15) {
      verdict = `Không Creator vẫn thấp (${mil(cWithout.brandLivePerHour)}/giờ): không chỉ do trùng Creator.`;
    } else {
      verdict = `Campaign có hay không Creator gần ngang: ${mil(cWith.brandLivePerHour)} và ${mil(cWithout.brandLivePerHour)}/giờ.`;
    }
  } else if (dWith?.brandLivePerHour && dWithout?.brandLivePerHour) {
    const diffPct = ((dWith.brandLivePerHour - dWithout.brandLivePerHour) / dWithout.brandLivePerHour) * 100;
    verdict =
      diffPct <= -15
        ? `Daily có Creator lớn: Brand Live giảm ${vn(Math.abs(diffPct))}% GMV/giờ.`
        : `Daily có Creator lớn (${mil(dWith.brandLivePerHour)}/giờ): Brand Live không giảm.`;
  }

  return { threshold, cells, verdict };
}

/** 2. Đối chứng Nửa đầu tháng (01–15) vs Nửa sau tháng (16–cuối): phát hiện cú rơi Ads / hết scheme / loãng giờ live. */
export function buildHalfMonthCompare(
  days: TimelineDay[],
  bars: TimelineBar[],
  spec: TimelineSpec
): HalfMonthCompare | null {
  const known = days.filter((d) => d.gmv != null && !d.bigOrders);
  if (known.length < 16) return null;
  // Chỉ áp dụng khi đang xem đúng 1 tháng (không áp dụng cho chế độ 3 tháng)
  if (known[0].date.slice(0, 7) !== known[known.length - 1].date.slice(0, 7)) return null;

  const firstList = known.filter((d) => +d.date.slice(8) <= 15);
  const secondList = known.filter((d) => +d.date.slice(8) >= 16);
  if (firstList.length < 5 || secondList.length < 4) return null;

  const summarize = (label: string, list: TimelineDay[]): HalfMonthSide => {
    const n = list.length;
    const liveGmv = sumBy(list, (d) => d.live ?? d.liveGmv ?? 0);
    const liveHours = sumBy(list, (d) => d.hours);
    const adsKnown = list.filter((d) => d.ads != null);
    const trKnown = list.filter((d) => (spec.loader === "shopee" ? d.clicks != null : d.visitors != null));
    return {
      label,
      days: n,
      gmvPerDay: sumBy(list, (d) => d.gmv) / n,
      brandLivePerHour: liveHours > 0 ? liveGmv / liveHours : null,
      liveHours,
      adsPerDay: adsKnown.length ? sumBy(adsKnown, (d) => d.ads) / adsKnown.length : null,
      trafficPerDay: trKnown.length ? sumBy(trKnown, (d) => trafficOf(d, spec)) / trKnown.length : null
    };
  };

  const first = summarize("Nửa đầu (01–15)", firstList);
  const second = summarize(`Nửa sau (16–${+secondList[secondList.length - 1].date.slice(8)})`, secondList);

  const pct = (a: number | null, b: number | null) => (a && b != null && a > 0 ? ((b - a) / a) * 100 : null);
  const gmvPerDayPct = pct(first.gmvPerDay, second.gmvPerDay);
  const brandLiveRatePct = pct(first.brandLivePerHour, second.brandLivePerHour);
  const adsPerDayPct = pct(first.adsPerDay, second.adsPerDay);

  const monthPrefix = known[0].date.slice(0, 7);
  const endedMidMonth = bars
    .filter(
      (b) =>
        (b.lane === "gift" || b.lane === "voucher" || b.lane === "price" || b.lane === "combo") &&
        b.end.startsWith(monthPrefix) &&
        +b.end.slice(8) >= 12 &&
        +b.end.slice(8) <= 17 &&
        (b.orders ?? 0) > 0
    )
    .sort((a, b) => (b.gmv ?? b.orders ?? 0) - (a.gmv ?? a.orders ?? 0))
    .slice(0, 4)
    .map((b) => ({ name: b.name, end: b.end, gmv: b.gmv, orders: b.orders }));

  const reasons: string[] = [];
  if (adsPerDayPct != null && adsPerDayPct <= -20) {
    reasons.push(`Ads/ngày giảm ${vn(Math.abs(adsPerDayPct))}% (${mil(first.adsPerDay!)} → ${mil(second.adsPerDay!)})`);
  }
  if (second.liveHours > first.liveHours * 1.1 && brandLiveRatePct != null && brandLiveRatePct <= -15) {
    reasons.push(`tăng giờ live (${vn(first.liveHours, 1)}h → ${vn(second.liveHours, 1)}h) làm loãng GMV/giờ`);
  }
  if (endedMidMonth.length) {
    reasons.push(`${endedMidMonth.length} chương trình khuyến mãi kết thúc giữa tháng`);
  }

  let verdict = "Hai nửa tháng vận hành tương đối cân bằng.";
  if (brandLiveRatePct != null && brandLiveRatePct <= -20) {
    verdict = `Brand Live nửa sau giảm ${vn(Math.abs(brandLiveRatePct))}% GMV/giờ${reasons.length ? `, cùng lúc ${reasons.join(", ")}.` : "."}`;
  } else if (gmvPerDayPct != null && gmvPerDayPct <= -20) {
    verdict = `Nửa sau tháng, doanh số toàn shop giảm ${vn(Math.abs(gmvPerDayPct))}%/ngày${reasons.length ? ` (${reasons.join(", ")}).` : "."}`;
  } else if (gmvPerDayPct != null && gmvPerDayPct >= 20) {
    verdict = `Nửa sau tháng tăng tốc +${vn(gmvPerDayPct)}%/ngày so với nửa đầu tháng.`;
  }

  return { first, second, brandLiveRatePct, adsPerDayPct, gmvPerDayPct, endedMidMonth, verdict };
}

/** 3. Theo dõi lủng size theo phân loại (Variant OOS) và các đợt Restock lớn. */
export function buildVariantOosAndRestocks(stockProducts: ProductStock[]): {
  rows: VariantOosRow[];
  restocksByDate: Map<string, { product: string; qty: number }[]>;
} {
  const rows: VariantOosRow[] = [];
  const restocksByDate = new Map<string, { product: string; qty: number }[]>();

  for (const p of stockProducts) {
    if (p.totalSold <= 0 && p.imported.size === 0) continue;
    const dates = [...p.stock.keys()].sort();
    const lastDate = dates[dates.length - 1];
    let everOos = 0;
    let endOos = 0;
    for (const sku of p.skus) {
      const vals = [...sku.stock.values()];
      if (vals.some((v) => v <= 2)) everOos++;
      if (lastDate && (sku.stock.get(lastDate) ?? 0) <= 2) endOos++;
    }
    const restocks = [...p.imported.entries()]
      .filter(([, qty]) => qty >= 30)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, qty]) => ({ date, qty }));

    for (const r of restocks) {
      const list = restocksByDate.get(r.date) ?? [];
      list.push({ product: p.short, qty: r.qty });
      restocksByDate.set(r.date, list);
    }

    if (everOos > 0 || restocks.length > 0) {
      rows.push({
        product: p.product,
        short: p.short,
        totalSold: p.totalSold,
        variants: p.variants,
        everOos,
        endOos,
        endStock: lastDate ? (p.stock.get(lastDate) ?? 0) : 0,
        restocks
      });
    }
  }

  rows.sort((a, b) => b.totalSold - a.totalSold);
  return { rows: rows.slice(0, 12), restocksByDate };
}

/** 4. Giải phẫu 1 ngày (Day X-Ray): 6 lớp nguyên nhân khi bấm vào 1 ngày bất kỳ trên biểu đồ. */
export function buildDayXRay(input: {
  date: string;
  days: TimelineDay[];
  bars: TimelineBar[];
  spec: TimelineSpec;
  isCamp: (date: string) => boolean;
  creatorLives: CreatorDayLive[];
  restocksByDate: Map<string, { product: string; qty: number }[]>;
  orderBook: OrderBook | null;
}): DayXRayData | null {
  const { date, days, bars, spec, isCamp, creatorLives, restocksByDate, orderBook } = input;
  const d = days.find((x) => x.date === date);
  if (!d) return null;

  const camp = isCamp(date);
  const sameTypeDays = days.filter((x) => x.date !== date && x.gmv != null && !x.bigOrders && isCamp(x.date) === camp);
  const sameTypeAvg = mean(sameTypeDays, "gmv");
  const ratioToSameType = d.gmv != null && sameTypeAvg && sameTypeAvg > 0 ? d.gmv / sameTypeAvg : null;

  const gmvVal = d.gmv ?? 0;
  const segments = spec.segments
    .map((g) => {
      const value = d[g.key] ?? 0;
      return {
        key: g.key,
        label: g.label,
        color: g.color,
        value,
        sharePct: gmvVal > 0 ? (value / gmvVal) * 100 : 0
      };
    })
    .filter((s) => s.value > 0)
    .sort((a, b) => b.value - a.value);

  const first = days[0].date;
  const startedBars = bars.filter((b) => b.start === date && b.start !== first && !b.undated && b.lane !== "stock" && b.lane !== "note");
  const endedBars = bars.filter((b) => addDays(b.end, 1) === date && !b.undated && b.lane !== "stock" && b.lane !== "note");
  const runningBars = bars.filter((b) => b.start <= date && b.end >= date && b.orders !== 0 && !b.idle && b.lane !== "stock" && b.lane !== "note");
  const stockIssues = bars.filter((b) => b.lane === "stock" && b.tone === "bad" && b.start <= date && b.end >= date);

  const adsPrev7Avg = mean(between(days, addDays(date, -7), addDays(date, -1)), "ads");
  const liveGmv = d.live ?? d.liveGmv ?? 0;

  // Nhịp đặt hàng 24h trong đúng ngày đó từ OrderBook
  const hourlyOrders = Array.from({ length: 24 }, () => 0);
  if (orderBook) {
    for (const [cd, h, , n] of orderBook.cells) {
      if (cd === date && h >= 0 && h < 24) hourlyOrders[h] += n;
    }
  }
  const maxH = Math.max(...hourlyOrders);
  const peakHour = maxH > 0 ? { hour: hourlyOrders.indexOf(maxH), orders: maxH } : null;

  return {
    date,
    isCamp: camp,
    gmv: d.gmv,
    sameTypeAvg,
    ratioToSameType,
    orders: d.orders,
    traffic: spec.loader === "shopee" ? (d.clicks ?? null) : (d.visitors ?? null),
    segments,
    liveHours: d.hours,
    zeroHours: d.zeroHours,
    brandLivePerHour: d.hours > 0 ? liveGmv / d.hours : null,
    creatorLives: creatorLives.filter((c) => c.date === date).sort((a, b) => b.gmv - a.gmv).slice(0, 6),
    ads: d.ads,
    adsPrev7Avg,
    cir: d.gmv && d.gmv > 0 && d.ads != null ? (d.ads / d.gmv) * 100 : null,
    startedBars,
    endedBars,
    runningBars,
    stockIssues,
    restocksToday: (restocksByDate.get(date) ?? []).sort((a, b) => b.qty - a.qty).slice(0, 6),
    hourlyOrders,
    peakHour
  };
}

/** 5. Product & Stock Plan tháng sau: tính Top 10 SKU, SL cần bán theo Target 2 kênh và lượng stock thiếu/dư. */
export function buildStockPlan(input: {
  topSkus: TopSkuRow[];
  stockProducts: ProductStock[];
  brandTargetGmv: number;
  otherTargetGmv: number;
}): StockPlanResult {
  const { topSkus, stockProducts, brandTargetGmv, otherTargetGmv } = input;
  if (!topSkus.length) {
    return { rows: [], top10BrandSharePct: 0, top10OtherSharePct: 0, totalShortUnits: 0, criticalCount: 0 };
  }

  const totalBrandGmv = topSkus.reduce((a, s) => a + s.gmvLive, 0);
  const totalOtherGmv = topSkus.reduce((a, s) => a + Math.max(0, s.gmv - s.gmvLive), 0);

  // Ghép tồn kho theo tên chuẩn hoá
  const stockByNorm = new Map<string, ProductStock>();
  for (const p of stockProducts) stockByNorm.set(normalizeSkuName(p.product), p);

  const top10 = [...topSkus].sort((a, b) => b.gmvLive - a.gmvLive || b.gmv - a.gmv).slice(0, 10);
  let top10BrandSharePct = 0;
  let top10OtherSharePct = 0;
  let totalShortUnits = 0;
  let criticalCount = 0;

  const rows: StockPlanRow[] = top10.map((s) => {
    const otherGmv = Math.max(0, s.gmv - s.gmvLive);
    const brandSharePct = totalBrandGmv > 0 ? (s.gmvLive / totalBrandGmv) * 100 : 0;
    const otherSharePct = totalOtherGmv > 0 ? (otherGmv / totalOtherGmv) * 100 : 0;
    top10BrandSharePct += brandSharePct;
    top10OtherSharePct += otherSharePct;

    const qty = s.itemsSold || s.orders || 1;
    const unitPrice = s.gmv > 0 ? s.gmv / qty : 0;
    const needBrandUnits = unitPrice > 0 && brandTargetGmv > 0 ? Math.round(((brandSharePct / 100) * brandTargetGmv) / unitPrice) : 0;
    const needOtherUnits = unitPrice > 0 && otherTargetGmv > 0 ? Math.round(((otherSharePct / 100) * otherTargetGmv) / unitPrice) : 0;
    const totalNeedUnits = needBrandUnits + needOtherUnits;

    const prod = stockByNorm.get(normalizeSkuName(s.name));
    let currentStock: number | null = null;
    let endOosVariants = 0;
    let totalVariants = 0;
    if (prod) {
      const dates = [...prod.stock.keys()].sort();
      const lastDate = dates[dates.length - 1];
      currentStock = lastDate ? (prod.stock.get(lastDate) ?? 0) : 0;
      totalVariants = prod.variants;
      for (const sku of prod.skus) if (lastDate && (sku.stock.get(lastDate) ?? 0) <= 2) endOosVariants++;
    }

    const gap = currentStock != null ? currentStock - totalNeedUnits : null;
    let status: StockPlanRow["status"] = "ok";
    if (currentStock == null) {
      status = "no_stock";
    } else if (gap != null && gap < 0) {
      totalShortUnits += Math.abs(gap);
      if (totalNeedUnits > 0 && Math.abs(gap) >= totalNeedUnits * 0.3) {
        status = "critical";
        criticalCount++;
      } else {
        status = "short";
      }
    } else if (endOosVariants > 0) {
      status = "oos_variant";
    }

    return {
      name: s.name,
      short: prod?.short ?? (s.name.length > 44 ? `${s.name.slice(0, 43)}…` : s.name),
      brandSharePct,
      otherSharePct,
      unitPrice,
      needBrandUnits,
      needOtherUnits,
      totalNeedUnits,
      currentStock,
      endOosVariants,
      totalVariants,
      gap,
      status
    };
  });

  return { rows, top10BrandSharePct, top10OtherSharePct, totalShortUnits, criticalCount };
}

/** 6. Kiểm chứng phễu nội tại phòng Live (Views/h, Watch Time, LIVE CTR, CTOR, AOV) giữa 2 kỳ. */
export interface LiveFunnelCheck {
  curGmvPerHour: number;
  prevGmvPerHour: number;
  rateChangePct: number;
  factors: { key: string; label: string; prevText: string; curText: string; pctChange: number }[];
  mainDriver: { key: string; label: string; prevText: string; curText: string; pctChange: number } | null;
}

export function buildLiveFunnelCheck(curSessions: LiveSession[], prevSessions: LiveSession[]): LiveFunnelCheck | null {
  assertOnePlatform([...curSessions, ...prevSessions], "buildLiveFunnelCheck");
  const agg = (list: LiveSession[]) => {
    let hours = 0, gmv = 0, views = 0, clicks = 0, orders = 0, watchWeighted = 0;
    for (const s of list) {
      if (!isCountable(s)) continue;
      const h = sessionHours(s);
      hours += h;
      gmv += s.actualGmv ?? 0;
      views += s.totalViews ?? 0;
      clicks += s.productClicks ?? 0;
      orders += s.totalOrders ?? 0;
      watchWeighted += (s.avgWatchTimeSeconds ?? 0) * (s.totalViews ?? 0);
    }
    return {
      hours,
      gmv,
      gmvPerHour: hours > 0 ? gmv / hours : 0,
      viewsPerHour: hours > 0 ? views / hours : 0,
      avgWatch: views > 0 ? watchWeighted / views : 0,
      ctr: views > 0 && clicks > 0 ? (clicks / views) * 100 : null,
      ctor: clicks > 0 && orders > 0 ? (orders / clicks) * 100 : null,
      aov: orders > 0 ? gmv / orders : 0
    };
  };
  const c = agg(curSessions);
  const p = agg(prevSessions);
  if (c.hours < 4 || p.hours < 4 || c.gmvPerHour <= 0 || p.gmvPerHour <= 0) return null;

  const rateChangePct = ((c.gmvPerHour - p.gmvPerHour) / p.gmvPerHour) * 100;
  const factors: LiveFunnelCheck["factors"] = [];
  const push = (key: string, label: string, pv: number | null, cv: number | null, fmt: (v: number) => string) => {
    if (pv == null || cv == null || pv <= 0 || cv <= 0) return;
    factors.push({ key, label, prevText: fmt(pv), curText: fmt(cv), pctChange: ((cv - pv) / pv) * 100 });
  };
  push("viewsPerHour", "Views/giờ", p.viewsPerHour, c.viewsPerHour, (v) => vn(Math.round(v)));
  push("avgWatch", "Avg. view", p.avgWatch, c.avgWatch, (v) => `${vn(Math.round(v))}s`);
  push("ctr", "LIVE CTR", p.ctr, c.ctr, (v) => `${vn(v, 1)}%`);
  push("ctor", "CTOR", p.ctor, c.ctor, (v) => `${vn(v, 2)}%`);
  push("aov", "AOV", p.aov, c.aov, (v) => `${vn(Math.round(v / 1e3))}K`);

  const dir = rateChangePct < 0 ? -1 : 1;
  const sameDir = factors.filter((f) => f.pctChange * dir > 0).sort((a, b) => Math.abs(b.pctChange) - Math.abs(a.pctChange));
  return {
    curGmvPerHour: c.gmvPerHour,
    prevGmvPerHour: p.gmvPerHour,
    rateChangePct,
    factors,
    mainDriver: sameDir[0] ?? null
  };
}

/** 7. Kiểm chứng biến động Host trụ cột & Khung giờ vàng (18h–24h) giữa 2 kỳ. */
export interface HostSlotCheck {
  droppedHost: { name: string; prevHours: number; curHours: number; prevSharePct: number } | null;
  primeTimeShift: { prevPct: number; curPct: number; diffPts: number } | null;
}

export function buildHostSlotCheck(curSessions: LiveSession[], prevSessions: LiveSession[]): HostSlotCheck | null {
  const tally = (list: LiveSession[]) => {
    let totalH = 0, primeH = 0;
    const byHost = new Map<string, { name: string; hours: number }>();
    for (const s of list) {
      if (!isCountable(s)) continue;
      const h = sessionHours(s);
      if (h <= 0) continue;
      totalH += h;
      const startH = parseInt((s.startTime || "00:00").slice(0, 2), 10);
      if (startH >= 18) primeH += h;
      if (s.hostName) {
        const key = s.hostId || s.hostName.toLowerCase();
        const o = byHost.get(key) ?? { name: s.hostName, hours: 0 };
        o.hours += h;
        byHost.set(key, o);
      }
    }
    return { totalH, primePct: totalH > 0 ? (primeH / totalH) * 100 : 0, byHost };
  };
  const c = tally(curSessions);
  const p = tally(prevSessions);
  if (c.totalH < 6 || p.totalH < 6) return null;

  let droppedHost: HostSlotCheck["droppedHost"] = null;
  for (const [k, ph] of p.byHost) {
    const share = (ph.hours / p.totalH) * 100;
    if (share < 20) continue;
    const ch = c.byHost.get(k)?.hours ?? 0;
    const curShare = (ch / c.totalH) * 100;
    if (share - curShare >= 12 && (!droppedHost || share > droppedHost.prevSharePct)) {
      droppedHost = { name: ph.name, prevHours: ph.hours, curHours: ch, prevSharePct: share };
    }
  }
  const diffPts = c.primePct - p.primePct;
  const primeTimeShift = Math.abs(diffPts) >= 12 ? { prevPct: p.primePct, curPct: c.primePct, diffPts } : null;
  if (!droppedHost && !primeTimeShift) return null;
  return { droppedHost, primeTimeShift };
}

/** 8. Kiểm chứng sốc Trợ giá sàn (platformPct) & Giá thực trả (paidPerOrder). */
export interface SubsidyPriceCheck {
  subsidyDrop: { prevPct: number; curPct: number; diffPts: number } | null;
  paidPriceShift: { prevPaid: number; curPaid: number; pctChange: number } | null;
}

export function buildSubsidyPriceCheck(curDays: TimelineDay[], prevDays: TimelineDay[]): SubsidyPriceCheck | null {
  const cSub = mean(curDays, "platformPct");
  const pSub = mean(prevDays, "platformPct");
  const subsidyDrop =
    cSub != null && pSub != null && pSub - cSub >= 3
      ? { prevPct: pSub, curPct: cSub, diffPts: cSub - pSub }
      : null;

  const cPaid = mean(curDays, "paidPerOrder");
  const pPaid = mean(prevDays, "paidPerOrder");
  const paidPriceShift =
    cPaid != null && pPaid != null && pPaid > 0 && Math.abs((cPaid - pPaid) / pPaid) >= 0.12
      ? { prevPaid: pPaid, curPaid: cPaid, pctChange: ((cPaid - pPaid) / pPaid) * 100 }
      : null;

  if (!subsidyDrop && !paidPriceShift) return null;
  return { subsidyDrop, paidPriceShift };
}

/** 9. Phát hiện Hero SKU CÒN HÀNG nhưng GMV tụt mạnh (>= 35%) so với tháng trước. */
export interface SkuDropRow {
  name: string;
  prevGmv: number;
  curGmv: number;
  dropPct: number;
  endStock: number | null;
}

export function buildSkuDropCheck(
  topSkus: TopSkuRow[],
  topSkusBefore: TopSkuRow[],
  stockProducts: ProductStock[]
): SkuDropRow[] {
  if (!topSkusBefore.length || !topSkus.length) return [];
  const prevTotal = topSkusBefore.reduce((a, s) => a + s.gmv, 0);
  if (prevTotal <= 0) return [];
  const curByNorm = new Map(topSkus.map((s) => [normalizeSkuName(s.name), s.gmv]));
  const stockByNorm = new Map(stockProducts.map((p) => [normalizeSkuName(p.product), p]));

  const out: SkuDropRow[] = [];
  for (const prev of topSkusBefore) {
    if (prev.gmv / prevTotal < 0.08) continue;
    const norm = normalizeSkuName(prev.name);
    const curGmv = curByNorm.get(norm) ?? 0;
    const dropPct = ((curGmv - prev.gmv) / prev.gmv) * 100;
    if (dropPct > -35) continue;
    const prod = stockByNorm.get(norm);
    let endStock: number | null = null;
    if (prod) {
      const dates = [...prod.stock.keys()].sort();
      const last = dates[dates.length - 1];
      endStock = last ? (prod.stock.get(last) ?? 0) : 0;
      // Nếu SKU thực tế hết hàng thì đã được báo ở thẻ Tồn kho — ở đây chỉ bắt SKU CÒN HÀNG mà tụt.
      if (endStock <= 5) continue;
    }
    out.push({ name: prev.name, prevGmv: prev.gmv, curGmv, dropPct, endStock });
  }
  return out.sort((a, b) => (a.curGmv - a.prevGmv) - (b.curGmv - b.prevGmv)).slice(0, 3);
}

/** 10. Tách biến động GMV/ngày giữa 2 kỳ thành: Do khác cơ cấu lịch Campaign vs Do hiệu suất thực tế. */
export interface DayTypeMixCheck {
  deltaPerDay: number;
  mixImpactPerDay: number;
  perfImpactPerDay: number;
  curCampSharePct: number;
  prevCampSharePct: number;
}

export function buildDayTypeMixCheck(
  curDays: TimelineDay[],
  prevDays: TimelineDay[],
  isCamp: (date: string) => boolean
): DayTypeMixCheck | null {
  const cur = curDays.filter((d) => d.gmv != null && !d.bigOrders);
  const prev = prevDays.filter((d) => d.gmv != null && !d.bigOrders);
  if (cur.length < 7 || prev.length < 7) return null;

  const avgOf = (ds: TimelineDay[]) => (ds.length ? sumBy(ds, (d) => d.gmv) / ds.length : null);
  const cAll = avgOf(cur), pAll = avgOf(prev);
  const cDaily = avgOf(cur.filter((d) => !isCamp(d.date))), pDaily = avgOf(prev.filter((d) => !isCamp(d.date)));
  const cCamp = avgOf(cur.filter((d) => isCamp(d.date))), pCamp = avgOf(prev.filter((d) => isCamp(d.date)));
  if (cAll == null || pAll == null || cDaily == null || pDaily == null || cCamp == null || pCamp == null) return null;

  const wCurCamp = cur.filter((d) => isCamp(d.date)).length / cur.length;
  const wPrevCamp = prev.filter((d) => isCamp(d.date)).length / prev.length;
  // Tách chuẩn: Δ = (wCur - wPrev)*(pCamp - pDaily) [cơ cấu lịch] + (cAll - pAll - mix) [hiệu suất]
  const deltaPerDay = cAll - pAll;
  const mixImpactPerDay = (wCurCamp - wPrevCamp) * (pCamp - pDaily);
  const perfImpactPerDay = deltaPerDay - mixImpactPerDay;
  return {
    deltaPerDay,
    mixImpactPerDay,
    perfImpactPerDay,
    curCampSharePct: wCurCamp * 100,
    prevCampSharePct: wPrevCamp * 100
  };
}

/** 11. Phân tích riêng mảng Livestream (scope chính của Agency): Phễu phòng live, Khung giờ (Sáng/Chiều/Tối), Top Host. */
export interface LiveMetricTile {
  key: string;
  label: string;
  value: string;
  sub: string;
  deltaPct: number | null;
}

export interface LiveSlotRow {
  key: "morning" | "afternoon" | "evening";
  label: string;
  hours: number;
  prevHours: number;
  gmv: number;
  gmvPerHour: number | null;
  prevGmvPerHour: number | null;
  rateDeltaPct: number | null;
  shareHoursPct: number;
}

export interface LiveHostRow {
  key: string;
  name: string;
  sessions: number;
  hours: number;
  prevHours: number;
  gmv: number;
  gmvPerHour: number;
  prevGmvPerHour: number | null;
  rateDeltaPct: number | null;
}

export interface LivestreamAnalysis {
  hasSessions: boolean;
  totalGmv: number;
  shareOfShopPct: number | null;
  targetPct: number | null;
  totalHours: number;
  zeroHours: number;
  gmvPerHour: number | null;
  metrics: LiveMetricTile[];
  slots: LiveSlotRow[];
  hosts: LiveHostRow[];
  headline: string;
}

/** Tên ô phễu phòng Live theo sàn; `viewerConversion` = sàn chỉ có Orders/Viewers, không có CTR · CTOR. */
const LIVE_WORDS: Record<ReportPlatform, { gmv: string; rate: string; views: string; basket: string; viewerConversion: boolean }> = {
  TikTok: { gmv: "LIVE GMV", rate: "GMV/giờ", views: "Views/giờ", basket: "AOV phòng Live", viewerConversion: false },
  Shopee: { gmv: "Sales live", rate: "Sales/giờ", views: "Viewers/giờ", basket: "ABS phòng Live", viewerConversion: true }
};

export function buildLivestreamAnalysis(input: {
  curSessions: LiveSession[];
  prevSessions: LiveSession[];
  platform: ReportPlatform;
  totalShopGmv: number;
  liveTargetGmv?: number;
}): LivestreamAnalysis {
  const { curSessions, prevSessions, platform, totalShopGmv, liveTargetGmv = 0 } = input;
  const words = LIVE_WORDS[platform];
  assertOnePlatform([...curSessions, ...prevSessions], "buildLivestreamAnalysis");
  const agg = (list: LiveSession[]) => {
    let sessions = 0, hours = 0, zeroHours = 0, gmv = 0, views = 0, clicks = 0, orders = 0, watchW = 0;
    for (const s of list) {
      if (!isCountable(s)) continue;
      const h = sessionHours(s);
      if (h <= 0) continue;
      sessions++;
      hours += h;
      const sg = s.actualGmv ?? 0;
      if (sg <= 0 && (s.totalOrders ?? 0) <= 0) zeroHours += h;
      gmv += sg;
      views += s.totalViews ?? 0;
      clicks += s.productClicks ?? 0;
      orders += s.totalOrders ?? 0;
      watchW += (s.avgWatchTimeSeconds ?? 0) * (s.totalViews ?? 0);
    }
    return {
      sessions,
      hours,
      zeroHours,
      gmv,
      views,
      clicks,
      orders,
      gmvPerHour: hours > 0 ? gmv / hours : null,
      viewsPerHour: hours > 0 ? views / hours : null,
      avgWatch: views > 0 && watchW > 0 ? watchW / views : null,
      ctr: views > 0 && clicks > 0 ? (clicks / views) * 100 : null,
      ctor: clicks > 0 && orders > 0 ? (orders / clicks) * 100 : null,
      ordersPerViewer: views > 0 && orders > 0 ? (orders / views) * 100 : null,
      aov: orders > 0 ? gmv / orders : null
    };
  };

  const c = agg(curSessions);
  const p = agg(prevSessions);
  if (c.sessions === 0) {
    return {
      hasSessions: false,
      totalGmv: 0,
      shareOfShopPct: null,
      targetPct: null,
      totalHours: 0,
      zeroHours: 0,
      gmvPerHour: null,
      metrics: [],
      slots: [],
      hosts: [],
      headline: "Chưa có phiên livestream hoàn tất trong kỳ này."
    };
  }

  const pct = (cur: number | null, prev: number | null) =>
    cur != null && prev != null && prev > 0 ? ((cur - prev) / prev) * 100 : null;
  const fmtAov = (v: number) => (v >= 1e6 ? `${vn(v / 1e6, 2)}M` : `${vn(Math.round(v / 1e3))}K`);

  const shareOfShopPct = totalShopGmv > 0 ? (c.gmv / totalShopGmv) * 100 : null;
  const targetPct = liveTargetGmv > 0 ? (c.gmv / liveTargetGmv) * 100 : null;

  const metrics: LiveMetricTile[] = [
    {
      key: "liveGmv",
      label: words.gmv,
      value: mil(c.gmv),
      sub: [
        shareOfShopPct != null ? `${vn(shareOfShopPct)}% toàn shop` : "",
        targetPct != null ? `${vn(targetPct)}% target live` : ""
      ]
        .filter(Boolean)
        .join(" · ") || `${c.sessions} ca live`,
      deltaPct: pct(c.gmv, p.gmv)
    },
    {
      key: "hours",
      label: "Giờ live",
      value: `${vn(c.hours, 1)}h`,
      sub: c.zeroHours > 0 ? `${c.sessions} ca · ${vn(c.zeroHours, 1)}h không có đơn` : `${c.sessions} ca hoàn tất`,
      deltaPct: pct(c.hours, p.hours)
    },
    {
      key: "rate",
      label: words.rate,
      value: c.gmvPerHour != null ? `${mil(c.gmvPerHour)}/h` : "–",
      sub: p.gmvPerHour != null ? `Kỳ trước ${mil(p.gmvPerHour)}/h` : "Hiệu suất trung bình",
      deltaPct: pct(c.gmvPerHour, p.gmvPerHour)
    },
    {
      key: "views",
      label: words.views,
      value: c.viewsPerHour != null ? vn(Math.round(c.viewsPerHour)) : "–",
      sub: c.avgWatch != null ? `Avg. view ${vn(Math.round(c.avgWatch))}s` : `${vn(c.views)} tổng lượt xem`,
      deltaPct: pct(c.viewsPerHour, p.viewsPerHour)
    },
    words.viewerConversion
      ? {
          key: "conv",
          label: "Orders/Viewers",
          value: c.ordersPerViewer != null ? `${vn(c.ordersPerViewer, 2)}%` : "–",
          sub: `${vn(c.orders)} đơn live`,
          deltaPct: pct(c.ordersPerViewer, p.ordersPerViewer)
        }
      : {
          key: "conv",
          label: "LIVE CTR · CTOR",
          value: c.ctr != null ? `${vn(c.ctr, 1)}%` : "–",
          sub: c.ctor != null ? `CTOR ${vn(c.ctor, 2)}% · ${vn(c.orders)} đơn` : `${vn(c.orders)} đơn live`,
          deltaPct: pct(c.ctor ?? c.ctr, p.ctor ?? p.ctr)
        },
    {
      key: "aov",
      label: words.basket,
      value: c.aov != null ? fmtAov(c.aov) : "–",
      sub: p.aov != null ? `Kỳ trước ${fmtAov(p.aov)}` : `${vn(c.orders)} đơn`,
      deltaPct: pct(c.aov, p.aov)
    }
  ];

  // Phân tích theo 3 khung giờ: Sáng (0–12h), Chiều (12–18h), Tối (18–24h)
  const slotOf = (startTime: string): "morning" | "afternoon" | "evening" => {
    const h = parseInt((startTime || "00:00").slice(0, 2), 10);
    if (h < 12) return "morning";
    if (h < 18) return "afternoon";
    return "evening";
  };
  const slotMap = (list: LiveSession[]) => {
    const m = {
      morning: { hours: 0, gmv: 0 },
      afternoon: { hours: 0, gmv: 0 },
      evening: { hours: 0, gmv: 0 }
    };
    for (const s of list) {
      if (!isCountable(s)) continue;
      const h = sessionHours(s);
      if (h <= 0) continue;
      const k = slotOf(s.startTime);
      m[k].hours += h;
      m[k].gmv += s.actualGmv ?? 0;
    }
    return m;
  };
  const cs = slotMap(curSessions);
  const ps = slotMap(prevSessions);
  const SLOT_DEFS: { key: LiveSlotRow["key"]; label: string }[] = [
    { key: "morning", label: "Sáng (0h–12h)" },
    { key: "afternoon", label: "Chiều (12h–18h)" },
    { key: "evening", label: "Tối (18h–24h)" }
  ];
  const slots: LiveSlotRow[] = SLOT_DEFS.map(({ key, label }) => {
    const curRate = cs[key].hours > 0 ? cs[key].gmv / cs[key].hours : null;
    const prevRate = ps[key].hours > 0 ? ps[key].gmv / ps[key].hours : null;
    return {
      key,
      label,
      hours: cs[key].hours,
      prevHours: ps[key].hours,
      gmv: cs[key].gmv,
      gmvPerHour: curRate,
      prevGmvPerHour: prevRate,
      rateDeltaPct: pct(curRate, prevRate),
      shareHoursPct: c.hours > 0 ? (cs[key].hours / c.hours) * 100 : 0
    };
  }).filter((r) => r.hours > 0 || r.prevHours > 0);

  // Phân tích theo Host
  const hostMap = (list: LiveSession[]) => {
    const m = new Map<string, { name: string; sessions: number; hours: number; gmv: number }>();
    for (const s of list) {
      if (!isCountable(s)) continue;
      const h = sessionHours(s);
      if (h <= 0) continue;
      const name = (s.hostName || "Chưa gán host").trim();
      const key = s.hostId || name.toLowerCase();
      const o = m.get(key) ?? { name, sessions: 0, hours: 0, gmv: 0 };
      o.sessions++;
      o.hours += h;
      o.gmv += s.actualGmv ?? 0;
      m.set(key, o);
    }
    return m;
  };
  const chMap = hostMap(curSessions);
  const phMap = hostMap(prevSessions);
  const hosts: LiveHostRow[] = [...chMap.entries()]
    .map(([key, v]) => {
      const pv = phMap.get(key);
      const curRate = v.gmv / v.hours;
      const prevRate = pv && pv.hours > 0 ? pv.gmv / pv.hours : null;
      return {
        key,
        name: v.name,
        sessions: v.sessions,
        hours: v.hours,
        prevHours: pv?.hours ?? 0,
        gmv: v.gmv,
        gmvPerHour: curRate,
        prevGmvPerHour: prevRate,
        rateDeltaPct: pct(curRate, prevRate)
      };
    })
    .sort((a, b) => b.gmv - a.gmv)
    .slice(0, 6);

  const bestSlot = [...slots].filter((s) => s.gmvPerHour != null).sort((a, b) => b.gmvPerHour! - a.gmvPerHour!)[0];
  const ratePct = pct(c.gmvPerHour, p.gmvPerHour);
  const headline =
    ratePct != null && Math.abs(ratePct) >= 10
      ? `Hiệu suất phòng Live ${ratePct > 0 ? "tăng" : "giảm"} ${vn(Math.abs(ratePct))}% (${mil(p.gmvPerHour!)} → ${mil(c.gmvPerHour!)}/h)${bestSlot ? ` · Khung hiệu quả nhất: ${bestSlot.label} (${mil(bestSlot.gmvPerHour!)}/h).` : "."}`
      : bestSlot
        ? `${mil(c.gmv)} / ${vn(c.hours, 1)}h (${mil(c.gmvPerHour!)}/h) · Tốt nhất: ${bestSlot.label} (${mil(bestSlot.gmvPerHour!)}/h).`
        : `Đạt ${mil(c.gmv)} qua ${vn(c.hours, 1)} giờ live.`;

  return {
    hasSessions: true,
    totalGmv: c.gmv,
    shareOfShopPct,
    targetPct,
    totalHours: c.hours,
    zeroHours: c.zeroHours,
    gmvPerHour: c.gmvPerHour,
    metrics,
    slots,
    hosts,
    headline
  };
}

/** Tóm tắt gọn Evidence Pack từ Diagnostic Engine để gửi kèm cho AI Root-Cause Writer & Investigator. */
export function buildDiagnosticEvidence(input: {
  creatorMatrix: CreatorMatrixResult | null;
  halfMonth: HalfMonthCompare | null;
  variantOos: VariantOosRow[];
  stockPlan: StockPlanResult;
  liveFunnel?: LiveFunnelCheck | null;
  hostSlot?: HostSlotCheck | null;
  subsidyPrice?: SubsidyPriceCheck | null;
  skuDrops?: SkuDropRow[];
  dayTypeMix?: DayTypeMixCheck | null;
}) {
  const { creatorMatrix, halfMonth, variantOos, stockPlan, liveFunnel, hostSlot, subsidyPrice, skuDrops = [], dayTypeMix } = input;
  return {
    creatorMatrix: creatorMatrix
      ? {
          verdict: creatorMatrix.verdict,
          cells: creatorMatrix.cells.map((c) => ({
            group: c.label,
            days: c.days,
            brandLivePerHour: c.brandLivePerHour != null ? mil(c.brandLivePerHour) : null,
            creatorPerDay: mil(c.creatorLivePerDay),
            shopPerDay: mil(c.shopGmvPerDay)
          }))
        }
      : null,
    halfMonth: halfMonth
      ? {
          verdict: halfMonth.verdict,
          firstHalf: {
            gmvPerDay: mil(halfMonth.first.gmvPerDay),
            brandLivePerHour: halfMonth.first.brandLivePerHour != null ? mil(halfMonth.first.brandLivePerHour) : null,
            liveHours: vn(halfMonth.first.liveHours, 1),
            adsPerDay: halfMonth.first.adsPerDay != null ? mil(halfMonth.first.adsPerDay) : null
          },
          secondHalf: {
            gmvPerDay: mil(halfMonth.second.gmvPerDay),
            brandLivePerHour: halfMonth.second.brandLivePerHour != null ? mil(halfMonth.second.brandLivePerHour) : null,
            liveHours: vn(halfMonth.second.liveHours, 1),
            adsPerDay: halfMonth.second.adsPerDay != null ? mil(halfMonth.second.adsPerDay) : null
          },
          endedMidMonth: halfMonth.endedMidMonth.map((e) => `${e.name} (kết thúc ${dm(e.end)})`)
        }
      : null,
    liveRoomFunnel: liveFunnel
      ? {
          gmvPerHour: `${mil(liveFunnel.prevGmvPerHour)} → ${mil(liveFunnel.curGmvPerHour)} (${vn(liveFunnel.rateChangePct)}%)`,
          factors: liveFunnel.factors
        }
      : null,
    hostAndSlotShift: hostSlot ?? null,
    subsidyAndPrice: subsidyPrice ?? null,
    heroSkuDropsInStock: skuDrops.map((s) => ({
      sku: s.name,
      prevGmv: mil(s.prevGmv),
      curGmv: mil(s.curGmv),
      dropPct: `${vn(s.dropPct)}%`,
      endStock: s.endStock
    })),
    dayTypeMix: dayTypeMix
      ? {
          deltaPerDay: mil(dayTypeMix.deltaPerDay),
          dueToCampaignCalendar: mil(dayTypeMix.mixImpactPerDay),
          dueToActualPerformance: mil(dayTypeMix.perfImpactPerDay)
        }
      : null,
    variantOosTop: variantOos.slice(0, 6).map((r) => ({
      sku: r.short,
      everOos: `${r.everOos}/${r.variants} phân loại`,
      endOos: `${r.endOos}/${r.variants} phân loại`,
      endStock: r.endStock,
      restocks: r.restocks.map((x) => `${dm(x.date)}: +${vn(x.qty)}`)
    })),
    stockPlanAlerts: stockPlan.rows
      .filter((r) => r.status === "critical" || r.status === "short")
      .slice(0, 5)
      .map((r) => ({
        sku: r.short,
        needUnits: r.totalNeedUnits,
        currentStock: r.currentStock,
        shortBy: r.gap != null ? Math.abs(r.gap) : 0
      }))
  };
}
