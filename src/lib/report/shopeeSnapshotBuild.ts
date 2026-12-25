import type { LiveSession } from "../../types";
import { fetchOverlappingBatchRows } from "../dataraw/monthlyProductSlice";
import { readShopeeDays, readShopeeOverview, readShopeeProducts, readShopeeStreams } from "../dataraw/shopeeFiles";
import { shopeeAdsStats, shopeeProductAdsGroup, shopeeSearchAdsGroup } from "../dataraw/shopeeAds";
import { SHOPEE_SHOP_KINDS, reconcileShopLive, type ShopeeShopKind } from "../dataraw/shopeeShop";
import { buildShopeeShopSnapshot, shopeeShopMonthOf, type ShopeeShopSnapshot } from "./shopeeShopReport";
import { fetchDataRawImportStamps } from "../db/brandDataRaw";
import { fetchMonthlyReportSnapshot } from "../db/monthlyReportSnapshots";
import { buildShopeeSnapshot, shopeeHistoryStampsFor, shopeeStampsFor, type ShopeeHeadline, type ShopeeReportSnapshot } from "./shopeeSnapshot";
import { fetchMonthPlan } from "../db/monthPlans";
import { effectiveCamp } from "../campaignDays";
import { normalizeCutoff, withinCutoff } from "./reportCutoff";

// Phần có I/O của bản chụp Report Shopee: đọc 4 loại file Shopee trong kho Dữ Liệu Gốc của tháng + bản chụp Shopee
// tháng trước (để so cùng kỳ), rồi giao cho hàm thuần buildShopeeSnapshot (lib/report/shopeeSnapshot.ts).
// Bản 5: thêm Live List + khung camp của 3 tháng trước (trang Key Metrics / Nguyên nhân) và ca Kế Hoạch Tháng có target.

function prevMonthOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const HISTORY_MONTHS = 3;

type Stamp = { reportType: string; periodStart?: string; periodEnd?: string };
const periodOf = (imports: Stamp[], type: string, start: string, end: string) => {
  const i = imports.find((x) => x.reportType === type && !!x.periodStart && !!x.periodEnd && x.periodStart <= end && x.periodEnd >= start);
  return i ? { start: i.periodStart!, end: i.periodEnd! } : null;
};

/** Phần cả shop của một tháng dựng THẲNG từ 5 file cả shop trong Dữ Liệu Gốc. Dùng khi tháng đó chưa có report Shopee
 *  (30/11: Franklin Shopee chỉ có report từ T10 ⇒ up file cả shop T8/T9 cũng không bao giờ hiện ở trang Kênh bán). */
async function shopFromFiles(brandId: string, month: string, imports: Stamp[]) {
  const start = `${month}-01`;
  const end = `${month}-31`;
  const has = (k: string) => !!periodOf(imports, k, start, end);
  if (!has("shopee_shop_stats")) return null;
  const files = await Promise.all(SHOPEE_SHOP_KINDS.map((k) => (has(k) ? fetchOverlappingBatchRows(brandId, k, start, end).catch(() => null) : null)));
  const rows: Partial<Record<ShopeeShopKind, Record<string, unknown>[]>> = {};
  SHOPEE_SHOP_KINDS.forEach((k, i) => {
    if (files[i]?.hasAnyBatch) rows[k] = files[i]!.rows;
  });
  return buildShopeeShopSnapshot(rows, periodOf(imports, "shopee_shop_stats", start, end), [], periodOf(imports, "shopee_kol", start, end));
}

/** Bản chụp tháng trước chụp TRƯỚC khi app đọc file khách / KOL / đơn hàng (0263) thì thiếu các phần này ⇒ bù từ file, giữ nguyên mọi số khác. */
async function prevShop(brandId: string, month: string, imports: Stamp[], stored: ShopeeShopSnapshot | null | undefined) {
  if (!stored) return shopFromFiles(brandId, month, imports);
  const has = (ks: string[]) => ks.some((k) => periodOf(imports, k, `${month}-01`, `${month}-31`));
  const [noFunnel, noKol, noCancel] = [!stored.funnel && has(["shopee_traffic", "shopee_product_overview", "shopee_product_detail", "shopee_flash_sale"]), !stored.kol && has(["shopee_kol"]), !stored.cancel && has(["shopee_orders"])];
  if (!noFunnel && !noKol && !noCancel) return stored;
  const fresh = await shopFromFiles(brandId, month, imports);
  return { ...stored, funnel: stored.funnel ?? fresh?.funnel ?? null, kol: stored.kol ?? fresh?.kol ?? null, cancel: stored.cancel ?? fresh?.cancel ?? null };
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
    prevShop(brandId, prevMonth, imports, ps?.shop),
    (ps?.shopHistory ?? []).some((h) => h.month === prev2Month) ? Promise.resolve(null) : shopFromFiles(brandId, prev2Month, imports)
  ]);
  const shopRows: Partial<Record<ShopeeShopKind, Record<string, unknown>[]>> = {};
  SHOPEE_SHOP_KINDS.forEach((k, i) => {
    if (shopFiles[i]?.hasAnyBatch) shopRows[k] = shopFiles[i]!.rows;
  });
  const dailyDays = readShopeeDays(daily.rows).filter((d) => d.date.startsWith(month) && inCut(d.date));
  const shop = buildShopeeShopSnapshot(shopRows, periodOf(imports, "shopee_shop_stats", start, end), [], periodOf(imports, "shopee_kol", start, end));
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
    adsSuite: {
      live: ads.hasAnyBatch ? shopeeAdsStats(ads.rows) : null,
      shop: shopAds.hasAnyBatch ? shopeeSearchAdsGroup(shopAds.rows) : null,
      product: productAds.hasAnyBatch ? shopeeProductAdsGroup(productAds.rows) : null
    },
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
  return { ...snap, cutoff };
}
