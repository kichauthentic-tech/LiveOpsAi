import type { LiveSession } from "../../types";
import { fetchOverlappingBatchRows } from "../dataraw/monthlyProductSlice";
import { readShopeeDays, readShopeeOverview, readShopeeProducts, readShopeeStreams } from "../dataraw/shopeeFiles";
import { shopeeAdsStats, shopeeProductAdsGroup, shopeeSearchAdsGroup } from "../dataraw/shopeeAds";
import { SHOPEE_SHOP_KINDS, reconcileShopLive, type ShopeeShopKind } from "../dataraw/shopeeShop";
import { buildShopeeShopSnapshot, shopeeShopMonthOf, withoutGiftAds, withoutGiftSales } from "./shopeeShopReport";
import { fetchDataRawImportStamps } from "../db/brandDataRaw";
import { fetchMonthlyReportSnapshot } from "../db/monthlyReportSnapshots";
import { buildShopeeSnapshot, shopeeHistoryStampsFor, shopeeStampsFor, type ShopeeHeadline, type ShopeeReportSnapshot } from "./shopeeSnapshot";
import { fetchMonthPlan } from "../db/monthPlans";
import { effectiveCamp } from "../campaignDays";
import { normalizeCutoff, withinCutoff } from "./reportCutoff";
import { PLATFORM_PROFILES } from "../platforms/profiles";
import { platformOf } from "../reportPlatform";
import { loadTimeline } from "../timeline/load";
import { liveDays } from "../timeline/sessions";
import { buildReportChanges, cutChanges } from "./monthChanges";
import { loadOrderBook } from "../orders/load";
import { fetchAdsDaily } from "../db/adsDaily";
import { shopeeAdsDay } from "../timeline/shopee";
import { loadAffBook } from "../affiliate/load";
import { reportAffMonth } from "../affiliate/reportAffiliate";
import { loadReportYfb } from "../affiliate/reportYfb";

// Phần có I/O của bản chụp Report Shopee: đọc 4 loại file Shopee trong kho Dữ Liệu Gốc của tháng + bản chụp Shopee
// tháng trước (để so cùng kỳ), rồi giao cho hàm thuần buildShopeeSnapshot (lib/report/shopeeSnapshot.ts).
// Bản 5: thêm Live List + khung camp của 3 tháng trước (trang Key Metrics / Nguyên nhân) và ca Kế Hoạch Tháng có target.

function prevMonthOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const HISTORY_MONTHS = 3;

/** Phần cả shop của một tháng dựng THẲNG từ 5 file cả shop trong Dữ Liệu Gốc. Dùng khi tháng đó chưa có report Shopee
 *  (30/11: Franklin Shopee chỉ có report từ T10 ⇒ up file cả shop T8/T9 cũng không bao giờ hiện ở trang Kênh bán). */
async function shopFromFiles(brandId: string, month: string, imports: { reportType: string; periodStart?: string; periodEnd?: string }[]) {
  const start = `${month}-01`;
  const end = `${month}-31`;
  const has = (k: string) => imports.some((i) => i.reportType === k && !!i.periodStart && !!i.periodEnd && i.periodStart <= end && i.periodEnd >= start);
  if (!has("shopee_shop_stats")) return null;
  const files = await Promise.all(SHOPEE_SHOP_KINDS.map((k) => (has(k) ? fetchOverlappingBatchRows(brandId, k, start, end).catch(() => null) : null)));
  const rows: Partial<Record<ShopeeShopKind, Record<string, unknown>[]>> = {};
  SHOPEE_SHOP_KINDS.forEach((k, i) => {
    if (files[i]?.hasAnyBatch) rows[k] = k === "shopee_shop_stats" ? withoutGiftSales(files[i]!.rows) : files[i]!.rows;
  });
  const stats = imports.find((i) => i.reportType === "shopee_shop_stats" && !!i.periodStart && !!i.periodEnd && i.periodStart <= end && i.periodEnd >= start);
  return buildShopeeShopSnapshot(rows, stats ? { start: stats.periodStart!, end: stats.periodEnd! } : null, []);
}

async function historyMonth(brandId: string, month: string) {
  const [live, plan] = await Promise.all([
    fetchOverlappingBatchRows(brandId, "shopee_live_list", `${month}-01`, `${month}-31`).catch(() => null),
    fetchMonthPlan(brandId, month, "Shopee").catch(() => null)
  ]);
  const streams = live ? readShopeeStreams(live.rows).filter((s) => s.date.startsWith(month)) : [];
  return streams.length > 0 ? { month, streams, campOverrides: effectiveCamp(plan?.plan.campRanges) } : null;
}

export async function buildShopeeReportSnapshot(input: { brandId: string; month: string; sessions: LiveSession[]; cutoff?: string | null; previousCutoff?: string | null }): Promise<ShopeeReportSnapshot> {
  const { brandId, month } = input;
  // Mốc chốt số (lib/report/reportCutoff.ts): ca, Live List, file theo ngày của tháng report chỉ tới mốc. File tổng cả kỳ không cắt được.
  const cutoff = normalizeCutoff(month, input.cutoff === undefined ? input.previousCutoff : input.cutoff);
  const inCut = (date: string) => withinCutoff(date, month, cutoff);
  const sessions = input.sessions.filter((s) => inCut(s.date));
  const start = `${month}-01`;
  const end = `${month}-31`;
  const [live, daily, products, overview, ads, shopAds, productAds, imports, prevStored, plan, shopFiles] = await Promise.all([
    fetchOverlappingBatchRows(brandId, "shopee_live_list", start, end),
    fetchOverlappingBatchRows(brandId, "shopee_daily", start, end),
    fetchOverlappingBatchRows(brandId, "shopee_product_list", start, end),
    fetchOverlappingBatchRows(brandId, "shopee_overview", start, end),
    fetchOverlappingBatchRows(brandId, "shopee_ads", start, end),
    fetchOverlappingBatchRows(brandId, "shopee_shop_ads", start, end),
    fetchOverlappingBatchRows(brandId, "shopee_product_ads", start, end),
    fetchDataRawImportStamps(brandId),
    fetchMonthlyReportSnapshot(brandId, prevMonthOf(month), "Shopee").catch(() => null),
    // Khung camp của Kế Hoạch Tháng Shopee — cùng nguồn với report TikTok (effectiveCamp), không đọc lịch cố định khi đã có kế hoạch.
    fetchMonthPlan(brandId, month, "Shopee").catch(() => null),
    // 5 file cả shop (0193). DB chưa chạy 0193 / brand không tải ⇒ không có batch ⇒ không có phần cả shop.
    Promise.all(SHOPEE_SHOP_KINDS.map((k) => fetchOverlappingBatchRows(brandId, k, start, end).catch(() => null)))
  ]);
  const histMonths: string[] = [];
  for (let m = month, i = 0; i < HISTORY_MONTHS; i++) histMonths.unshift((m = prevMonthOf(m)));
  const prevMonth = prevMonthOf(month);
  const [history, prevProductRows] = await Promise.all([
    Promise.all(histMonths.map((m) => historyMonth(brandId, m))).then((xs) => xs.filter((x): x is NonNullable<typeof x> => x != null)),
    fetchOverlappingBatchRows(brandId, "shopee_product_list", `${prevMonth}-01`, `${prevMonth}-31`).catch(() => null)
  ]);
  const prev: ShopeeHeadline | null = (prevStored?.snapshot as unknown as ShopeeReportSnapshot | undefined)?.headline ?? null;
  // Cả shop tháng trước + tháng trước nữa: lấy từ bản chụp tháng trước nếu có, thiếu thì đọc thẳng file cả shop của tháng đó.
  const ps = prevStored?.snapshot as unknown as ShopeeReportSnapshot | undefined;
  const prev2Month = prevMonthOf(prevMonth);
  const [shopPrev, shopPrev2] = await Promise.all([
    ps?.shop ? Promise.resolve(ps.shop) : shopFromFiles(brandId, prevMonth, imports),
    (ps?.shopHistory ?? []).some((h) => h.month === prev2Month) ? Promise.resolve(null) : shopFromFiles(brandId, prev2Month, imports)
  ]);
  const shopRows: Partial<Record<ShopeeShopKind, Record<string, unknown>[]>> = {};
  SHOPEE_SHOP_KINDS.forEach((k, i) => {
    if (shopFiles[i]?.hasAnyBatch) shopRows[k] = k === "shopee_shop_stats" ? withoutGiftSales(shopFiles[i]!.rows) : shopFiles[i]!.rows;
  });
  const statsImport = imports.find((i) => i.reportType === "shopee_shop_stats" && !!i.periodStart && !!i.periodEnd && i.periodStart <= end && i.periodEnd >= start);
  const dailyDays = readShopeeDays(daily.rows).filter((d) => d.date.startsWith(month) && inCut(d.date));
  const shop = buildShopeeShopSnapshot(shopRows, statsImport ? { start: statsImport.periodStart!, end: statsImport.periodEnd! } : null, []);
  if (shop?.channels && dailyDays.length > 0) {
    const w = reconcileShopLive(shop.channels.live, dailyDays.reduce((a, d) => a + d.salesPlaced, 0));
    if (w) shop.warnings.push(w);
  }
  const snap = buildShopeeSnapshot({
    brandId,
    month,
    sessions,
    streams: readShopeeStreams(live.rows).filter((s) => s.date.startsWith(month) && inCut(s.date)),
    days: dailyDays,
    products: readShopeeProducts(products.rows),
    overview: overview.hasAnyBatch ? readShopeeOverview(overview.rows) : null,
    files: { live: live.hasAnyBatch, daily: daily.hasAnyBatch, products: products.hasAnyBatch, overview: overview.hasAnyBatch },
    prev,
    ads: ads.hasAnyBatch ? shopeeAdsStats(ads.rows) : null,
    adsSuite: withoutGiftAds({
      live: ads.hasAnyBatch ? shopeeAdsStats(ads.rows) : null,
      shop: shopAds.hasAnyBatch ? shopeeSearchAdsGroup(shopAds.rows) : null,
      product: productAds.hasAnyBatch ? shopeeProductAdsGroup(productAds.rows) : null
    }, shopRows.shopee_shop_stats ?? []),
    shop,
    shopPrev: shopPrev ?? null,
    overviewPrev: (prevStored?.snapshot as unknown as ShopeeReportSnapshot | undefined)?.overview ?? null,
    adsSuitePrev: (prevStored?.snapshot as unknown as ShopeeReportSnapshot | undefined)?.adsSuite ?? null,
    // Chuỗi 3 tháng: tháng trước nữa + tháng trước (từ bản chụp tháng trước, thiếu thì từ file cả shop) ⇒ tối đa 2 tháng trước.
    shopHistory: [
      ...(ps?.shopHistory ?? []).filter((h) => h.month === prev2Month),
      ...(shopPrev2 ? [shopeeShopMonthOf(shopPrev2, prev2Month)] : []),
      ...(shopPrev ? [shopeeShopMonthOf(shopPrev, prevMonth)] : [])
    ],
    campOverrides: effectiveCamp(plan?.plan.campRanges),
    history,
    prevProducts: prevProductRows?.hasAnyBatch ? readShopeeProducts(prevProductRows.rows) : null,
    plan: plan ? { targetGmv: plan.plan.targetGmv, locked: plan.plan.status === "locked", slots: plan.slots } : null,
    stamps: shopeeStampsFor(imports, month),
    historyStamps: shopeeHistoryStampsFor(imports, month, HISTORY_MONTHS)
  });
  const mine = sessions.filter((x) => x.brandId === brandId && platformOf(x) === PLATFORM_PROFILES.Shopee.id);
  const line = shop ? await loadTimeline("shopee", brandId, [month]) : null;
  const changes = line ? cutChanges({
    ...buildReportChanges(line, month, mine[0]?.brandName ?? "", "Shopee"),
    live: [...liveDays(mine, `${month}-01`, `${month}-31`)].map(([d, x]): [string, number, number] => [d, x.hours, x.liveGmv])
  }, cutoff) : null;
  const kol = (m: string, until?: string | null) => loadAffBook(PLATFORM_PROFILES.Shopee.id, brandId, m, undefined, until).then((b) => b && reportAffMonth(b));
  const [cur, last, aff, affLast, yfb] = await Promise.all([loadOrderBook("shopee", brandId, month, mine), loadOrderBook("shopee", brandId, prevMonth, mine), kol(month, cutoff), kol(prevMonth), loadReportYfb(PLATFORM_PROFILES.Shopee.id, brandId, month, cutoff)]);
  return { ...snap, cutoff, changes, orders: { cur, prev: last }, traffic: { cur: line?.traffic[0] ?? null, prev: line?.trafficBefore ?? null }, affiliate: { cur: aff, prev: affLast }, ...(yfb ? { yfb } : {}) };
}

/** Bản nháp dựng trước 28/12 chưa có tiền Ads từng ngày: đọc từ bảng Ads để hiện ngay, KHÔNG ghi vào bản chụp. null = không có gì để lấp. */
export async function fillAdsDays(s: ShopeeReportSnapshot): Promise<ShopeeReportSnapshot | null> {
  if (!s.changes?.days.length || s.changes.days.some((d) => d.ads != null)) return null;
  const spent = new Map((await fetchAdsDaily(s.brandId, s.month, PLATFORM_PROFILES.Shopee.id)).filter((d) => d.actual).map((d) => [d.date, shopeeAdsDay(d.actual!).ads!]));
  return spent.size ? { ...s, changes: { ...s.changes, days: s.changes.days.map((d) => (spent.has(d.date) ? { ...d, ads: spent.get(d.date)! } : d)) } } : null;
}
