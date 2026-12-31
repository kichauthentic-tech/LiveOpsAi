import { effectiveCamp, type CampOverrides } from "../campaignDays";
import { fetchAdsDaily } from "../db/adsDaily";
import { fetchMonthPlanSummary } from "../db/monthPlans";
import type { PlanTarget } from "./overview";
import { sideTotal } from "../ads/adsTracking";
import { readAdsDays, type AdsDay } from "../dataraw/adsCampaignOverview";
import { lastDataDay } from "../dataraw/filePeriod";
import { fetchOverlappingBatchRows, fetchProductListAgg, normalizeSkuName, skuPerfFromAgg, topSkuFromAgg, type TopSkuRow } from "../dataraw/monthlyProductSlice";
import { readContentStats } from "../dataraw/affiliateContent";
import { readShopDays } from "../dataraw/shopAnalyticsDays";
import { readStockRows, type StockRow } from "../dataraw/stockHistory";
import { shiftMonth } from "../performance/teamReview";
import { monthEndIso as monthEnd } from "../refundStatus";
import { daysBetween } from "./dates";
import { programDays, promoBars, readPromos, type ProgramDays, type PromoFile, type PromoResult } from "./promos";
import { shopeeAdsDay, shopeeDays, shopeePromoBars, shopeePromoDays, type PromoDays, type ShopeePromoFile } from "./shopee";
import { readCampaignRows, type CampaignRow } from "../dataraw/platformCampaigns";
import { readPromoDays, type PromoDayRow } from "../dataraw/promoDays";
import { latestCampaigns, platformBars, shopeeFlashBars, type FlashDay } from "./platform";
import type { ShopeeDayFiles } from "./orderDaysShopee";
import type { SourceKey, TimelineSpec } from "./spec";
import { ORDER_FILES, orderFileOf } from "../orders/load";
import type { OrderFile } from "../orders/orderView";
import { customersFromShopee, customersFromTikTok, type CustomerBook } from "../customers/customerBook";
import { bookFromShopee, bookFromTikTok, type TrafficBook } from "../traffic/trafficBook";
import type { CreatorDayLive, GiftSales, TimelineBar, TimelineDay } from "./types";

// Đọc mọi nguồn của Analytics cho một brand × sàn. Mỗi nguồn hỏng riêng không làm hỏng cả màn: ghi vào `sources`.

export interface SourceInfo {
  key: SourceKey;
  /** Tháng nào có file, phủ tới ngày nào, nạp lúc nào. */
  months: { month: string; until: string | null; importedAt: string | null }[];
  error?: string;
}
export interface TimelineData {
  days: Omit<TimelineDay, "hours" | "zeroHours" | "liveGmv">[];
  /** Dữ liệu từng ngày của tháng liền trước (chỉ nạp khi xem 1 tháng) để so sánh MoM và phân rã GMV. */
  daysBefore: Omit<TimelineDay, "hours" | "zeroHours" | "liveGmv">[];
  /** Mục tiêu tháng từ Kế Hoạch Tháng (cộng dồn nếu xem nhiều tháng). */
  planTarget: PlanTarget | null;
  promos: PromoResult;
  /** Shopee: đơn mỗi ngày theo loại khuyến mãi (sàn không tách theo ngày cho từng chương trình). */
  promoTypes?: PromoDays[];
  /** TikTok: món bán mỗi ngày trong Flash Sale do sàn mở, chung mọi campaign (file đơn từng ngày, 0273). */
  saleItems?: Record<string, number>;
  gifts: GiftSales[];
  stock: StockRow[];
  sellers: Set<string>;
  /** Đơn giá bán bình quân theo tên SKU chuẩn hoá (để quy đổi thiệt hại hết hàng ra tiền). */
  skuPrices: Record<string, number>;
  /** Top SKU bán chạy của kỳ đang xem (để lập Product & Stock Plan tháng sau). */
  topSkus: TopSkuRow[];
  /** Top SKU của tháng liền trước (để phát hiện Hero SKU còn hàng nhưng tụt doanh số mạnh). */
  topSkusBefore: TopSkuRow[];
  /** Các phiên Creator/Affiliate Live theo ngày (TikTok). */
  creatorLives: CreatorDayLive[];
  camps: Record<string, CampOverrides>;
  /** Campaign đăng ký với sàn, gồm cả các đợt trước kỳ xem để so. */
  platform: TimelineBar[];
  /** Lời mời của sàn chờ shop xác nhận, lúc lấy số. */
  pending: number;
  sources: Partial<Record<SourceKey, SourceInfo>>;
  /** File đơn hàng theo tháng, tháng nào có. */
  orders: OrderFile[];
  /** File đơn của tháng liền trước, để so khi xem một tháng. */
  ordersBefore: OrderFile | null;
  /** Nguồn khách theo tháng, tháng nào có; và tháng liền trước khi xem một tháng. */
  traffic: TrafficBook[];
  trafficBefore: TrafficBook | null;
  /** Khách mới, khách quen theo tháng; và tháng liền trước khi xem một tháng. */
  customers: CustomerBook[];
  customersBefore: CustomerBook | null;
  /** Đơn từng ngày của khuyến mãi và Ads. Sàn chưa có nguồn thì để trống. */
  promoDays: { month: string; until: string; rows: PromoDayRow[] }[];
  adsDays: AdsDay[];
  /** Shopee: các file có đơn theo ngày, để dựng bảng Đơn từng ngày. */
  dayFiles?: ShopeeDayFiles;
}

/** Ngày cuối file có số, không quá cuối tháng `m`. */
function lastDay(type: BatchType, periodEnd: string | null, importedAt: string | null, m: string): string {
  const z = monthEnd(m);
  if (!periodEnd) return z;
  const d = lastDataDay(type, periodEnd, importedAt);
  return d < z ? d : z;
}

type BatchType = Parameters<typeof fetchOverlappingBatchRows>[1];
type Put = (date: string, v: Partial<TimelineDay>) => void;

/** Đọc file một tháng, ghi lại tháng nào có, tới ngày nào. */
function reader(brandId: string, sources: Partial<Record<SourceKey, SourceInfo>>) {
  return async (key: SourceKey, type: BatchType, m: string) => {
    const info = (sources[key] ??= { key, months: [] });
    try {
      let b = await fetchOverlappingBatchRows(brandId, type, `${m}-01`, monthEnd(m));
      // File Khuyến Mãi tháng 11 ghi tới 01/12 ⇒ chạm vào tháng 12 mà không có ngày nào của tháng 12.
      if (b.hasAnyBatch && lastDay(type, b.periodEnd, b.importedAt, m) < `${m}-01`) b = { rows: [], columns: [], hasAnyBatch: false, importedAt: null, periodEnd: null };
      info.months.push({ month: m, until: b.hasAnyBatch ? lastDay(type, b.periodEnd, b.importedAt, m) : null, importedAt: b.importedAt });
      return b;
    } catch (e) {
      info.error = e instanceof Error ? e.message : String(e);
      return null;
    }
  };
}

function dayBook() {
  const byDate = new Map<string, Partial<TimelineDay>>();
  // Các phần của làn (`stacks`) đến từ nhiều file ⇒ ghép, không ghi đè.
  const put: Put = (date, v) => { const o = byDate.get(date); byDate.set(date, { ...o, ...v, ...(o?.stacks || v.stacks ? { stacks: { ...o?.stacks, ...v.stacks } } : {}) }); };
  const days = (months: string[]): TimelineData["days"] => daysBetween(`${months[0]}-01`, monthEnd(months[months.length - 1])).map((date) => {
    return { gmv: null, live: null, card: null, other: null, orders: null, visitors: null, platformPct: null, ads: null, ...byDate.get(date), date };
  });
  return { put, days };
}
/** File đơn (và phí sàn): ghi số theo ngày vào sổ, trả các file để màn tính phần Đơn hàng. */
async function loadOrders(batch: ReturnType<typeof reader>, put: Put, loader: keyof typeof ORDER_FILES, months: string[]): Promise<OrderFile[]> {
  const kinds = ORDER_FILES[loader];
  const files = await Promise.all(months.map(async (m) => {
    const [o, f] = await Promise.all([batch("orders", kinds.orders, m), kinds.fees ? batch("fees", kinds.fees, m) : null]);
    return orderFileOf(o, f, m);
  }));
  const out = files.filter((f): f is OrderFile => !!f);
  for (const { rows } of out) {
    const day = new Map<string, { n: number; x: number; kept: number; paid: number }>();
    for (const r of rows) {
      if (r.t !== "cell" && r.t !== "price") continue;
      const d = String(r.d), o = day.get(d) ?? { n: 0, x: 0, kept: 0, paid: 0 };
      if (r.t === "cell") { o.n += Number(r.n) || 0; o.x += Number(r.x) || 0; } else { o.kept += Number(r.n) || 0; o.paid += Number(r.paid) || 0; }
      day.set(d, o);
    }
    for (const [d, o] of day) put(d, { placed: o.n, paidPerOrder: o.kept ? o.paid / o.kept : null, stacks: { placed: { x: o.x, kept: o.n - o.x } } });
  }
  return out;
}
/** Campaign sàn của các tháng: mỗi tháng một file, dòng nào có ở nhiều file thì lấy bản mới nhất. */
function campaignBook() {
  const files: { month: string; until: string; rows: CampaignRow[] }[] = [];
  const last = () => files.sort((a, b) => a.month.localeCompare(b.month))[files.length - 1];
  return {
    add: (m: string, b: Awaited<ReturnType<ReturnType<typeof reader>>>) => { if (b?.hasAnyBatch) files.push({ month: m, until: b.periodEnd ?? monthEnd(m), rows: readCampaignRows(b.rows) }); },
    rows: () => latestCampaigns(files),
    result: (): Pick<TimelineData, "platform" | "pending"> => ({
      platform: files.length ? platformBars(latestCampaigns(files), last().until) : [],
      pending: files.length ? last().rows.reduce((a, r) => a + (r.t === "pending" ? r.products ?? 0 : 0), 0) : 0
    })
  };
}
const inOrder = (sources: Partial<Record<SourceKey, SourceInfo>>) => { for (const s of Object.values(sources)) s.months.sort((x, y) => x.month.localeCompare(y.month)); return sources; };

const TIMELINE_CACHE_TTL_MS = 5 * 60_000;
const timelineCache = new Map<string, { at: number; data: TimelineData }>();
const creatorLivesCache = new Map<string, CreatorDayLive[]>();

export async function loadTimeline(loader: TimelineSpec["loader"], brandId: string, months: string[]): Promise<TimelineData> {
  const key = `${loader}|${brandId}|${months.join(",")}`;
  const hit = timelineCache.get(key);
  if (hit && Date.now() - hit.at < TIMELINE_CACHE_TTL_MS) return hit.data;
  const data = await LOADERS[loader](brandId, months);
  if (timelineCache.size >= 12) {
    const oldest = timelineCache.keys().next().value;
    if (oldest) timelineCache.delete(oldest);
  }
  timelineCache.set(key, { at: Date.now(), data });
  return data;
}

/** Tải lười danh sách phiên Creator Live của ĐÚNG 1 tháng (chỉ gọi khi user bấm soi Day X-Ray ngày có Creator Live > 0) để tiết kiệm egress Supabase. */
export async function loadCreatorLivesMonth(brandId: string, month: string): Promise<CreatorDayLive[]> {
  const key = `${brandId}|${month}`;
  const cached = creatorLivesCache.get(key);
  if (cached) return cached;
  const a = `${month}-01`, z = monthEnd(month);
  const res = await fetchOverlappingBatchRows(brandId, "tiktok_affiliate_lives", a, z).catch(() => null);
  const out: CreatorDayLive[] = [];
  if (res?.hasAnyBatch) {
    for (const c of readContentStats(res.rows)) {
      const d = c.at.slice(0, 10);
      if (d >= a && d <= z && c.gmv > 0) {
        out.push({
          date: d,
          startTime: c.at.slice(11, 16),
          who: c.who || "Creator",
          title: c.title,
          minutes: c.minutes,
          gmv: c.gmv,
          orders: c.orders
        });
      }
    }
  }
  out.sort((x, y) => x.date.localeCompare(y.date) || y.gmv - x.gmv);
  creatorLivesCache.set(key, out);
  return out;
}
const orderBefore = (loader: keyof typeof ORDER_FILES, brandId: string, months: string[]): Promise<OrderFile | null> => {
  const m = shiftMonth(months[0], -1);
  return months.length > 1 ? Promise.resolve(null) : fetchOverlappingBatchRows(brandId, ORDER_FILES[loader].orders, `${m}-01`, monthEnd(m)).then((b) => orderFileOf(b, null, m)).catch(() => null);
};
const byMonth = <T extends { from: string }>(books: T[]): T[] => books.sort((a, b) => a.from.localeCompare(b.from));
const LOADERS: Record<TimelineSpec["loader"], (brandId: string, months: string[]) => Promise<TimelineData>> = { tiktok: loadTikTok, shopee: loadShopee };

async function loadShopee(brandId: string, months: string[]): Promise<TimelineData> {
  const adsInfo: SourceInfo = { key: "ads", months: [] };
  const sources: TimelineData["sources"] = { ads: adsInfo };
  const batch = reader(brandId, sources), book = dayBook();
  const camps: Record<string, CampOverrides> = {};
  const files: ShopeePromoFile[] = [];
  const gifts: GiftSales[] = [];
  const traffic: TrafficBook[] = [];
  const customers: CustomerBook[] = [];
  const campaigns = campaignBook(), flashDays = new Map<string, FlashDay>();
  const dayFiles: ShopeeDayFiles = { shop: [], voucher: [], promo: [], flash: [], kol: [], byDay: [] };
  const before = shiftMonth(months[0], -1);
  const target: PlanTarget = { shopTargetGmv: 0, liveTargetGmv: 0, adsBudget: 0 };
  const old = (type: BatchType) => fetchOverlappingBatchRows(brandId, type, `${before}-01`, monthEnd(before)).catch(() => null);
  const [, oldPromo, oldVoucher, oldShop, oldMix, oldAds, orders, ordersBefore] = await Promise.all([
    Promise.all(months.map(async (m) => {
      const [shop, promo, voucher, flash, campaign, mix, kol, perDay, planSum, daily] = await Promise.all([
        batch("shop", "shopee_shop_stats", m), batch("promo", "shopee_discount", m), batch("voucher", "shopee_voucher", m), batch("flash", "shopee_flash_sale", m), batch("campaign", "shopee_campaigns", m),
        batch("mix", "shopee_composition", m), batch("kol", "shopee_affiliate_orders", m), batch("promoDays", "shopee_promo_days", m), fetchMonthPlanSummary(brandId, m, "Shopee").catch(() => null), fetchAdsDaily(brandId, m, "Shopee").catch((e) => { adsInfo.error = e instanceof Error ? e.message : String(e); return []; })
      ]);
      camps[m] = effectiveCamp(planSum?.campRanges ?? null);
      if (planSum) {
        target.shopTargetGmv += planSum.shopTargetGmv;
        target.liveTargetGmv += planSum.targetGmv;
        target.adsBudget += planSum.adsBudget;
      }
      const keep = (key: keyof ShopeeDayFiles, type: BatchType, b: typeof shop) => { if (b?.hasAnyBatch) dayFiles[key].push({ month: m, until: lastDay(type, b.periodEnd, b.importedAt, m), rows: b.rows }); };
      keep("shop", "shopee_shop_stats", shop); keep("voucher", "shopee_voucher", voucher); keep("promo", "shopee_discount", promo); keep("flash", "shopee_flash_sale", flash); keep("kol", "shopee_affiliate_orders", kol); keep("byDay", "shopee_promo_days", perDay);
      if (shop) shopeeDays(shop.rows, voucher?.rows ?? [], `${m}-01`, monthEnd(m)).forEach(({ date, ...d }) => book.put(date, d));
      const t = shop && bookFromShopee(shop.rows, m, shop.periodEnd), k = shop && customersFromShopee(shop.rows, mix?.rows ?? [], m, shop.periodEnd);
      if (t) traffic.push(t);
      if (k) customers.push(k);
      // Đã trừ tay khỏi tổng (`giftSales`) thì không báo lần nữa.
      if (shop && !shop.rows.some((r) => r.t === "total" && Number(r.giftSales) > 0)) for (const r of shop.rows) if (r.t === "gift") gifts.push({ name: String(r.name), sales: Number(r.sales) || 0, orders: Number(r.orders) || 0 });
      for (const r of flash?.rows ?? []) if (r.t === "day" && String(r.date).startsWith(m)) {
        book.put(String(r.date), { flash: Number(r.sales) || 0 });
        flashDays.set(String(r.date), { orders: Number(r.orders) || 0, sales: Number(r.sales) || 0, views: Number(r.impressions) || 0, clicks: Number(r.clicks) || 0 });
      }
      campaigns.add(m, campaign);
      const spent = daily.filter((d) => d.actual);
      spent.forEach((d) => book.put(d.date, shopeeAdsDay(d.actual!)));
      adsInfo.months.push({ month: m, until: spent.length ? spent[spent.length - 1].date : null, importedAt: null });
      if (promo?.hasAnyBatch) files.push({ month: m, kind: "promo", rows: promo.rows });
      if (voucher?.hasAnyBatch) files.push({ month: m, kind: "voucher", rows: voucher.rows });
    })),
    old("shopee_discount"), old("shopee_voucher"), months.length > 1 ? null : old("shopee_shop_stats"), months.length > 1 ? null : old("shopee_composition"), months.length > 1 ? [] : fetchAdsDaily(brandId, before, "Shopee").catch(() => []), loadOrders(batch, book.put, "shopee", months), orderBefore("shopee", brandId, months)
  ]);
  const prevBook = dayBook();
  if (months.length === 1 && oldShop) {
    shopeeDays(oldShop.rows, oldVoucher?.rows ?? [], `${before}-01`, monthEnd(before)).forEach(({ date, ...d }) => prevBook.put(date, d));
    oldAds.filter((d) => d.actual).forEach((d) => prevBook.put(d.date, shopeeAdsDay(d.actual!)));
  }
  const daysBefore = months.length === 1 && oldShop?.hasAnyBatch ? prevBook.days([before]) : [];
  const planTarget = target.shopTargetGmv > 0 || target.liveTargetGmv > 0 || target.adsBudget > 0 ? target : null;
  if (oldPromo?.hasAnyBatch) files.push({ month: before, kind: "promo", rows: oldPromo.rows });
  if (oldVoucher?.hasAnyBatch) files.push({ month: before, kind: "voucher", rows: oldVoucher.rows });
  const promos = shopeePromoBars(files, months);
  const promoTypes = shopeePromoDays(files.filter((f) => f.kind === "promo" && months.includes(f.month)).flatMap((f) => f.rows), files.filter((f) => f.kind === "voucher" && months.includes(f.month)).flatMap((f) => f.rows));
  promos.bars.push(...shopeeFlashBars(campaigns.rows(), flashDays));
  return { days: book.days(months), daysBefore, planTarget, promos, promoTypes, ...campaigns.result(), gifts, stock: [], sellers: new Set(), skuPrices: {}, topSkus: [], topSkusBefore: [], creatorLives: [], promoDays: [], adsDays: [], dayFiles, camps, sources: inOrder(sources), orders, ordersBefore, traffic: byMonth(traffic), trafficBefore: oldShop && bookFromShopee(oldShop.rows, before, oldShop.periodEnd), customers: byMonth(customers), customersBefore: oldShop && customersFromShopee(oldShop.rows, oldMix?.rows ?? [], before, oldShop.periodEnd) };
}

async function loadTikTok(brandId: string, months: string[]): Promise<TimelineData> {
  const sources: TimelineData["sources"] = {};
  const batch = reader(brandId, sources), book = dayBook(), put = book.put;
  const camps: Record<string, CampOverrides> = {};
  const promoFiles: PromoFile[] = [];
  const stock: StockRow[] = [];
  const sellers = new Set<string>();
  const traffic: TrafficBook[] = [];
  const customers: CustomerBook[] = [];
  const campaigns = campaignBook();
  const byDay: ProgramDays = new Map(), saleItems: Record<string, number> = {};
  const promoDays: TimelineData["promoDays"] = [];
  const allAds: AdsDay[] = [];
  const creatorLives: CreatorDayLive[] = [];
  const target: PlanTarget = { shopTargetGmv: 0, liveTargetGmv: 0, adsBudget: 0 };

  const splitFiveChannels = (d: ReturnType<typeof readShopDays>[number]) => {
    const live = Math.min(d.linkedLiveAttr, d.gmv);
    let rem = Math.max(0, d.gmv - live);
    const creatorLive = Math.min(d.creatorLiveAttr, rem);
    rem = Math.max(0, rem - creatorLive);
    const affVideo = Math.min(d.creatorVideoAttr, rem);
    rem = Math.max(0, rem - affVideo);
    const shopVideo = Math.min(d.linkedVideoAttr, rem);
    rem = Math.max(0, rem - shopVideo);
    const card = Math.min(d.productCard ?? 0, rem);
    const other = Math.max(0, rem - card);
    return { live, creatorLive, affVideo, shopVideo, card, other };
  };

  const [orders] = await Promise.all([loadOrders(batch, put, "tiktok", months), ...months.map(async (m) => {
    const a = `${m}-01`, z = monthEnd(m);
    const [shop, promo, ads, st, campaign, src, who, daily, planSum] = await Promise.all([
      batch("shop", "shop_analytics", m), batch("promo", "shop_promotion", m), batch("ads", "ads_campaign_overview", m), batch("stock", "tiktok_stock_history", m), batch("campaign", "tiktok_campaigns", m), batch("traffic", "product_card_traffic_stats", m), batch("customers", "tiktok_customers", m), batch("promoDays", "tiktok_promo_days", m),
      fetchMonthPlanSummary(brandId, m, "TikTok").catch(() => null)
    ]);
    camps[m] = effectiveCamp(planSum?.campRanges ?? null);
    if (planSum) {
      target.shopTargetGmv += planSum.shopTargetGmv;
      target.liveTargetGmv += planSum.targetGmv;
      target.adsBudget += planSum.adsBudget;
    }
    if (shop) {
      for (const d of readShopDays(shop.columns, shop.rows, a, z)) {
        const ch = splitFiveChannels(d);
        put(d.date, {
          gmv: d.gmv, ...ch, orders: d.orders, visitors: d.visitors,
          // "Tổng doanh thu" gồm phần giảm do TikTok trả; "GMV" là phần khách trả ⇒ hiệu là tiền sàn bù.
          platformPct: d.grossRevenue > 0 && d.grossRevenue >= d.gmv ? ((d.grossRevenue - d.gmv) / d.grossRevenue) * 100 : null
        });
      }
    }
    const adsDays = ads ? readAdsDays(ads.columns, ads.rows).filter((d) => d.date >= a && d.date <= z) : [];
    allAds.push(...adsDays);
    if (adsDays.length) adsDays.forEach((d) => put(d.date, { ads: d.cost }));
    else {
      // Brand tự chạy Ads (CROCS): không có file TikTok, dùng bảng Ads theo ngày ở Nhập Ads.
      const byHand = await fetchAdsDaily(brandId, m).catch(() => []);
      const got = byHand.filter((d) => d.actual);
      got.forEach((d) => put(d.date, { ads: sideTotal(d.actual!) }));
      const info = sources.ads?.months.find((x) => x.month === m);
      if (info && got.length) info.until = got[got.length - 1].date;
    }
    if (promo?.hasAnyBatch) promoFiles.push({ month: m, until: lastDay("shop_promotion", promo.periodEnd, promo.importedAt, m), promos: readPromos(promo.columns, promo.rows) });
    if (daily?.hasAnyBatch) {
      const rows = readPromoDays(daily.rows), until = lastDay("tiktok_promo_days", daily.periodEnd, daily.importedAt, m);
      promoDays.push({ month: m, until, rows });
      // Xem nhiều tháng: chương trình vắt tháng gộp ô của các tháng, mốc phủ là của tháng cuối.
      for (const [id, v] of programDays(rows, a, until)) {
        const old = byDay.get(id);
        byDay.set(id, old ? { daily: { ...old.daily, ...v.daily }, dailyTo: old.dailyTo > v.dailyTo ? old.dailyTo : v.dailyTo, sales: { ...old.sales, ...v.sales }, to: { ...old.to, ...v.to } } : v);
      }
      for (const r of rows) if (r.t === "flash" && r.d) saleItems[r.d] = (saleItems[r.d] ?? 0) + r.n;
    }
    campaigns.add(m, campaign);
    if (st) stock.push(...readStockRows(st.rows));
    const t = src && bookFromTikTok(src.rows, m, src.periodEnd), k = who && customersFromTikTok(who.rows, m, who.periodEnd);
    if (t) traffic.push(t);
    if (k) customers.push(k);
  })]);
  const sanBars = campaigns.result();
  // TikTok có số đơn Flash Sale theo ngày, chỉ không tách theo từng campaign.
  if (promoDays.length) for (const b of sanBars.platform) if (/flash sale/i.test(b.name) && !b.idle) b.detail = (b.detail ?? "").replace("Sàn không cung cấp số đơn", "Số đơn chung của Flash Sale TikTok ở Đơn từng ngày");
  // File của tháng liền trước: để trừ ra đơn riêng của tháng (số trong file là luỹ kế).
  const before = shiftMonth(months[0], -1);
  const [prevPromo, prevShop, prevAds, ordersBefore, trafficBefore, customersBefore] = await Promise.all([
    fetchOverlappingBatchRows(brandId, "shop_promotion", `${before}-01`, monthEnd(before)).catch(() => null),
    months.length > 1 ? null : fetchOverlappingBatchRows(brandId, "shop_analytics", `${before}-01`, monthEnd(before)).catch(() => null),
    months.length > 1 ? null : fetchOverlappingBatchRows(brandId, "ads_campaign_overview", `${before}-01`, monthEnd(before)).catch(() => null),
    orderBefore("tiktok", brandId, months),
    months.length > 1 ? null : fetchOverlappingBatchRows(brandId, "product_card_traffic_stats", `${before}-01`, monthEnd(before)).then((b) => bookFromTikTok(b.rows, before, b.periodEnd)).catch(() => null),
    months.length > 1 ? null : fetchOverlappingBatchRows(brandId, "tiktok_customers", `${before}-01`, monthEnd(before)).then((b) => customersFromTikTok(b.rows, before, b.periodEnd)).catch(() => null)
  ]);
  const prevBook = dayBook();
  if (months.length === 1 && prevShop?.hasAnyBatch) {
    const pa = `${before}-01`, pz = monthEnd(before);
    for (const d of readShopDays(prevShop.columns, prevShop.rows, pa, pz)) {
      const ch = splitFiveChannels(d);
      prevBook.put(d.date, {
        gmv: d.gmv, ...ch, orders: d.orders, visitors: d.visitors,
        platformPct: d.grossRevenue > 0 && d.grossRevenue >= d.gmv ? ((d.grossRevenue - d.gmv) / d.grossRevenue) * 100 : null
      });
    }
    const prevAdsDays = prevAds ? readAdsDays(prevAds.columns, prevAds.rows).filter((d) => d.date >= pa && d.date <= pz) : [];
    if (prevAdsDays.length) prevAdsDays.forEach((d) => prevBook.put(d.date, { ads: d.cost }));
    else {
      const prevByHand = await fetchAdsDaily(brandId, before).catch(() => []);
      prevByHand.filter((d) => d.actual).forEach((d) => prevBook.put(d.date, { ads: sideTotal(d.actual!) }));
    }
  }
  const daysBefore = months.length === 1 && prevShop?.hasAnyBatch ? prevBook.days([before]) : [];
  const planTarget = target.shopTargetGmv > 0 || target.liveTargetGmv > 0 || target.adsBudget > 0 ? target : null;
  if (prevPromo?.hasAnyBatch && lastDay("shop_promotion", prevPromo.periodEnd, prevPromo.importedAt, before) >= `${before}-01`) promoFiles.push({ month: before, promos: readPromos(prevPromo.columns, prevPromo.rows) });
  const skuPrices: Record<string, number> = {};
  const topSkuMap = new Map<string, TopSkuRow>();
  const prevSkuMap = new Map<string, TopSkuRow>();
  // Luôn đọc summary.productAgg (chỉ vài KB) cho kỳ đang xem và tháng liền trước để có Top SKU + đơn giá SKU + kiểm chứng tụt Hero SKU.
  const aggMonths = [...new Set([...months, ...(months.length === 1 || stock.length ? [before] : [])])];
  const aggs = await Promise.all(aggMonths.map((m) => fetchProductListAgg(brandId, `${m}-01`, monthEnd(m)).then((g) => ({ m, g })).catch(() => ({ m, g: null }))));
  for (const { m, g } of aggs) {
    if (!g) continue;
    if (stock.length) for (const s of topSkuFromAgg(g, 15).items) if (s.gmv > 0) sellers.add(normalizeSkuName(s.name));
    for (const row of skuPerfFromAgg(g).byName.values()) {
      const qty = row.itemsSold || row.orders;
      if (row.gmv > 0 && qty > 0) {
        const key = normalizeSkuName(row.name);
        if (!skuPrices[key]) skuPrices[key] = row.gmv / qty;
      }
      if (months.includes(m) && row.gmv > 0) {
        const prev = topSkuMap.get(row.name);
        if (prev) {
          prev.gmv += row.gmv;
          prev.gmvLive += row.gmvLive;
          prev.orders += row.orders;
          prev.itemsSold = (prev.itemsSold ?? 0) + (row.itemsSold ?? 0);
        } else {
          topSkuMap.set(row.name, { ...row });
        }
      } else if (m === before && row.gmv > 0) {
        prevSkuMap.set(row.name, { ...row });
      }
    }
  }
  const topSkus = [...topSkuMap.values()].sort((a, b) => b.gmv - a.gmv).slice(0, 30);
  const topSkusBefore = [...prevSkuMap.values()].sort((a, b) => b.gmv - a.gmv).slice(0, 30);
  creatorLives.sort((a, b) => a.date.localeCompare(b.date) || b.gmv - a.gmv);
  return { days: book.days(months), daysBefore, planTarget, promos: promoBars(promoFiles, months, byDay), ...(Object.keys(saleItems).length ? { saleItems } : {}), ...sanBars, gifts: [], stock: stock.sort((x, y) => x.date.localeCompare(y.date)), sellers, skuPrices, topSkus, topSkusBefore, creatorLives, camps, sources: inOrder(sources), orders, ordersBefore, traffic: byMonth(traffic), trafficBefore, customers: byMonth(customers), customersBefore, promoDays, adsDays: allAds };
}
