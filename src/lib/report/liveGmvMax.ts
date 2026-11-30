// LIVE GMV Max riêng (30/11/2026) — chỉ có khi tháng tải Ads TikTok bằng 2 file "Live campaign data" + "Product campaign
// data" theo ngày (adsCampaignOverview.ts lưu cột tách). File "Campaign overview data" không tách ⇒ mọi hàm trả null.
// 3 khối của trang Quảng cáo: (1) LIVE so với Product, (2) ngày chi đậm mà ROI thấp, (3) doanh thu gộp LIVE GMV Max so
// với toàn bộ LIVE GMV của shop cùng ngày — để biết TikTok có tính cả doanh thu tự nhiên vào Ads hay không.
// Ngưỡng "khác biệt" theo quy tắc 10% chung của report.
import type { AdsDay, AdsPart } from "../dataraw/adsCampaignOverview";
import type { ShopDayLite } from "../dataraw/monthlyProductSlice";

export interface AdsPartStats {
  cost: number;
  orders: number;
  revenue: number;
  /** Lượt xem phiên LIVE do Ads (chỉ LIVE; null khi file không có cột này). */
  views: number | null;
  roi: number | null;
  costPerOrder: number | null;
  costPerView: number | null;
  /** % chi Ads của tháng. */
  costShare: number | null;
}

export interface LiveAdsDay {
  date: string;
  cost: number;
  revenue: number;
  roi: number | null;
  heavyLow: boolean;
}

export interface HeavyLowDays {
  dates: string[];
  cost: number;
  revenue: number;
  roi: number | null;
  /** % chi LIVE của tháng nằm ở các ngày này. */
  costShare: number;
  /** ROI các ngày LIVE còn lại. */
  restRoi: number | null;
}

export interface LiveGmvMaxMonth {
  live: AdsPartStats;
  product: AdsPartStats;
  days: LiveAdsDay[];
  heavyLow: HeavyLowDays | null;
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
/** Chi ≥ 1,5 lần mức chi trung bình một ngày có chi ⇒ "chi đậm"; ROI dưới ROI LIVE cả tháng quá 10% ⇒ "ROI thấp". */
export const HEAVY_SPEND_FACTOR = 1.5;
export const LOW_ROI_BAND = 0.1;

function partStats(days: AdsDay[], pick: (d: AdsDay) => AdsPart | undefined, totalCost: number): AdsPartStats {
  let cost = 0, orders = 0, revenue = 0, views = 0, hasViews = false;
  for (const d of days) {
    const p = pick(d);
    if (!p) continue;
    cost += p.cost;
    orders += p.orders;
    revenue += p.revenue;
    if (p.views != null) {
      hasViews = true;
      views += p.views;
    }
  }
  return {
    cost, orders, revenue,
    views: hasViews ? views : null,
    roi: ratio(revenue, cost),
    costPerOrder: ratio(cost, orders),
    costPerView: hasViews ? ratio(cost, views) : null,
    costShare: totalCost > 0 ? (cost / totalCost) * 100 : null
  };
}

/** null khi tháng không có số tách LIVE/Product (tải bằng file tổng) hoặc LIVE không chi đồng nào. */
export function liveGmvMaxMonth(days: AdsDay[]): LiveGmvMaxMonth | null {
  const split = days.filter((d) => d.live && d.product);
  if (!split.length || split.length !== days.length) return null;
  const total = split.reduce((s, d) => s + d.cost, 0);
  const live = partStats(split, (d) => d.live, total);
  const product = partStats(split, (d) => d.product, total);
  if (live.cost <= 0) return { live, product, days: [], heavyLow: null };

  const spending = split.filter((d) => d.live!.cost > 0);
  const avg = live.cost / spending.length;
  const monthRoi = live.roi ?? 0;
  const isHeavyLow = (d: AdsDay) => {
    const roi = ratio(d.live!.revenue, d.live!.cost);
    return d.live!.cost >= avg * HEAVY_SPEND_FACTOR && roi != null && roi < monthRoi * (1 - LOW_ROI_BAND);
  };
  const out: LiveAdsDay[] = split.map((d) => ({
    date: d.date,
    cost: d.live!.cost,
    revenue: d.live!.revenue,
    roi: ratio(d.live!.revenue, d.live!.cost),
    heavyLow: d.live!.cost > 0 && isHeavyLow(d)
  }));
  const hl = out.filter((d) => d.heavyLow);
  let heavyLow: HeavyLowDays | null = null;
  if (hl.length) {
    const cost = hl.reduce((s, d) => s + d.cost, 0);
    const revenue = hl.reduce((s, d) => s + d.revenue, 0);
    heavyLow = {
      dates: hl.map((d) => d.date),
      cost,
      revenue,
      roi: ratio(revenue, cost),
      costShare: (cost / live.cost) * 100,
      restRoi: ratio(live.revenue - revenue, live.cost - cost)
    };
  }
  return { live, product, days: out, heavyLow };
}

export interface LiveCoverageDay {
  date: string;
  /** Doanh thu gộp LIVE GMV Max. */
  ads: number;
  /** Toàn bộ LIVE GMV của shop cùng ngày (Shop Analytics): tài khoản shop (trực tiếp + gián tiếp, cả phiên brand tự live)
   *  + creator affiliate LIVE. */
  live: number;
  /** LIVE GMV các phiên YFB (ca trong app). */
  yfb: number;
}

export interface LiveCoverage {
  days: LiveCoverageDay[];
  ads: number;
  live: number;
  /** Phần của `live`: tài khoản shop / creator affiliate. */
  sellerLive: number;
  affiliateLive: number;
  yfb: number;
  /** Doanh thu gộp LIVE GMV Max ÷ toàn bộ LIVE GMV, % (trên các ngày có cả hai số). */
  pct: number;
  /** Doanh thu gộp CẢ 2 loại GMV Max ÷ GMV cả shop cùng các ngày đó, %. */
  shopPct: number | null;
  adsAll: number;
  shopGmv: number;
  /** Số ngày doanh thu LIVE GMV Max ≥ 90% LIVE GMV cùng ngày. */
  nearAllDays: number;
  /** "most" = cả tháng ≥ 90% ⇒ TikTok ghi gần như mọi doanh thu live vào LIVE GMV Max. */
  verdict: "most" | "part";
}

const MIN_DAYS = 3;

/**
 * So doanh thu gộp LIVE GMV Max với TOÀN BỘ LIVE GMV của shop cùng ngày (Shop Analytics: tài khoản shop + creator
 * affiliate). Đo VERA T11 (30/11): LIVE GMV Max 847M = 108% LIVE GMV cả shop (tài khoản 629M + affiliate 157M), mọi ngày
 * > 100% so riêng tài khoản shop (14/11: 125M so với 30M — hôm đó affiliate 80M); cả 2 loại GMV Max = 102% GMV cả shop
 * ⇒ GMV Max ghi gần như mọi đơn của shop, ROI không đo được doanh thu Ads mang thêm. null khi < 3 ngày đủ số.
 */
export function liveAdsCoverage(days: AdsDay[], shopDays: ShopDayLite[] | null | undefined, yfbByDate: Map<string, number>): LiveCoverage | null {
  if (!shopDays?.length) return null;
  const shop = new Map(shopDays.map((d) => [d.date, d]));
  const rows: LiveCoverageDay[] = [];
  let sellerLive = 0, affiliateLive = 0, adsAll = 0, shopGmv = 0;
  for (const d of days) {
    const ads = d.live?.revenue ?? 0;
    const sd = shop.get(d.date);
    const live = sd ? sd.liveLinked + sd.affiliate : 0;
    if (ads <= 0 || live <= 0) continue;
    rows.push({ date: d.date, ads, live, yfb: yfbByDate.get(d.date) ?? 0 });
    sellerLive += sd!.liveLinked;
    affiliateLive += sd!.affiliate;
    adsAll += d.revenue;
    shopGmv += sd!.gmv;
  }
  if (rows.length < MIN_DAYS) return null;
  const ads = rows.reduce((s, r) => s + r.ads, 0);
  const live = rows.reduce((s, r) => s + r.live, 0);
  const pct = (ads / live) * 100;
  return {
    days: rows,
    ads,
    live,
    sellerLive,
    affiliateLive,
    yfb: rows.reduce((s, r) => s + r.yfb, 0),
    pct,
    shopPct: shopGmv > 0 ? (adsAll / shopGmv) * 100 : null,
    adsAll,
    shopGmv,
    nearAllDays: rows.filter((r) => r.ads >= r.live * (1 - LOW_ROI_BAND)).length,
    verdict: pct >= (1 - LOW_ROI_BAND) * 100 ? "most" : "part"
  };
}

export interface AdsShopShare {
  days: number;
  cost: number;
  /** Doanh thu gộp TikTok ghi cho cả 2 loại GMV Max. */
  revenue: number;
  shopGmv: number;
  /** Doanh thu gộp Ads ÷ Total GMV cùng các ngày, %. */
  revenuePct: number;
  /** Chi phí Ads ÷ Total GMV cùng các ngày, %. */
  costPct: number;
  /** "most" = Ads ghi ≥ 90% Total GMV ⇒ ROI là Total GMV ÷ chi phí, không phải doanh thu Ads mang thêm. */
  verdict: "most" | "part";
}

/**
 * Khối Ads toàn cửa hàng (cả file "Campaign overview data", không cần tách): doanh thu gộp GMV Max so Total GMV cùng các
 * ngày có cả hai số. VERA T11 1–27/11: 1.491M = 102% Total GMV, chi phí = 7,7% Total GMV. null khi < 3 ngày đủ số.
 */
export function adsShopShare(days: AdsDay[], shopDays: ShopDayLite[] | null | undefined): AdsShopShare | null {
  if (!shopDays?.length) return null;
  const gmv = new Map(shopDays.map((d) => [d.date, d.gmv]));
  let n = 0, cost = 0, revenue = 0, shopGmv = 0;
  for (const d of days) {
    const g = gmv.get(d.date) ?? 0;
    if (g <= 0 || d.cost <= 0) continue;
    n++;
    cost += d.cost;
    revenue += d.revenue;
    shopGmv += g;
  }
  if (n < MIN_DAYS || shopGmv <= 0) return null;
  const revenuePct = (revenue / shopGmv) * 100;
  return { days: n, cost, revenue, shopGmv, revenuePct, costPct: (cost / shopGmv) * 100, verdict: revenuePct >= (1 - LOW_ROI_BAND) * 100 ? "most" : "part" };
}
