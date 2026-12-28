import type { DataRawReportType } from "../../types";
import type { DataRawImportStamp } from "../db/brandDataRaw";
import type { ReportPlatform } from "../reportPlatform";
import { addDays } from "../dateUtils";
import { lastDataDay } from "../dataraw/filePeriod";

// Mốc chốt số của Report Tháng (30/11): mỗi account chốt số tới một ngày tự chọn (thường 25) rồi gửi brand — report không kéo
// thêm ngày mới có số sau mốc. Mốc lưu trong chính bản chụp (`cutoff`, jsonb — KHÔNG migration), giữ qua các lần "Cập nhật số liệu".
// - Cắt tự động: ca của tháng report, số theo NGÀY (Shop Analytics, Ads theo ngày, Shopee theo ngày, Live List theo phiên, Đơn affiliate).
// - Không cắt được: file chỉ có số TỔNG cả kỳ (Product List, Khuyến Mãi, overview Shopee, Ads Shopee theo chiến dịch, 5 file cả
//   shop Shopee, KOL Shopee) ⇒ ops tải lại bản xuất đúng 1 → mốc; `cutoffFileGaps` nêu file nào lệch.

/** Mốc hợp lệ (YYYY-MM-DD nằm trong tháng report) hoặc null. Mốc = ngày cuối tháng cũng giữ (chốt đủ tháng, không kéo thêm). */
export function normalizeCutoff(month: string, cutoff: string | null | undefined): string | null {
  if (!cutoff || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff) || !cutoff.startsWith(`${month}-`)) return null;
  const [y, m] = month.split("-").map(Number);
  const day = Number(cutoff.slice(8, 10));
  return day >= 1 && day <= new Date(y, m, 0).getDate() ? cutoff : null;
}

/** Ngày nằm trong phần report được đọc: tháng khác (cửa sổ so sánh) luôn giữ; tháng report thì tới mốc. */
export function withinCutoff(date: string, month: string, cutoff: string | null | undefined): boolean {
  return !cutoff || !date.startsWith(`${month}-`) || date <= cutoff;
}

/** "Hôm nay" của report: có mốc thì là ngày sau mốc (ca/ngày từ mốc trở về trước là đã qua, sau mốc là chưa tới). */
export function cutoffToday(cutoff: string | null | undefined, today: string): string {
  if (!cutoff) return today;
  const next = addDays(cutoff, 1);
  return next < today ? next : today;
}

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const cutoffLabel = (cutoff: string) => dm(cutoff);

/** File chỉ có số tổng cả kỳ ⇒ phải xuất đúng 1 → mốc. */
const PERIOD_TYPES: Record<ReportPlatform, { type: DataRawReportType; label: string }[]> = {
  TikTok: [
    { type: "product_list", label: "Sản Phẩm (Product List)" },
    { type: "shop_promotion", label: "Khuyến Mãi" },
    { type: "tiktok_orders", label: "Đơn hàng" }
  ],
  Shopee: [
    { type: "shopee_product_list", label: "Sản phẩm (Shopee)" },
    { type: "shopee_overview", label: "Tổng quan tháng (overview)" },
    { type: "shopee_ads", label: "Ads Livestream" },
    { type: "shopee_shop_ads", label: "Ads Shop+" },
    { type: "shopee_product_ads", label: "Product Ads" },
    { type: "shopee_shop_stats", label: "Shop Stats" },
    { type: "shopee_voucher", label: "Voucher" },
    { type: "shopee_discount", label: "Discount" },
    { type: "shopee_composition", label: "Sales Composition" },
    { type: "shopee_shop_products", label: "Sản phẩm toàn shop" },
    { type: "shopee_orders", label: "Đơn hàng" },
    { type: "shopee_kol", label: "KOL" }
  ]
};
/** File theo ngày/phiên ⇒ report tự cắt; chỉ cần phủ TỚI mốc. */
const DAILY_TYPES: Record<ReportPlatform, { type: DataRawReportType; label: string }[]> = {
  TikTok: [
    { type: "shop_analytics", label: "Shop Analytics" },
    { type: "ads_campaign_overview", label: "Ads (TikTok Ads)" },
    { type: "tiktok_affiliate_orders", label: "Đơn affiliate" }
  ],
  Shopee: [
    { type: "shopee_daily", label: "Theo ngày" },
    { type: "shopee_live_list", label: "Live List" },
    { type: "shopee_affiliate_orders", label: "Đơn affiliate" }
  ]
};

export interface CutoffFileGap {
  label: string;
  periodStart: string;
  periodEnd: string;
  /** "over" = file tổng cả kỳ phủ quá mốc · "short" = file chưa phủ tới mốc. */
  kind: "over" | "short";
}

function overlapDays(a0: string, a1: string, b0: string, b1: string): number {
  const s = a0 > b0 ? a0 : b0, e = a1 < b1 ? a1 : b1;
  return s > e ? 0 : Math.round((Date.parse(e) - Date.parse(s)) / 86_400_000) + 1;
}

/** Batch report đọc cho tháng: phủ nhiều ngày của tháng nhất, hoà thì bản nạp sau (cùng luật pickOverlappingBatch). */
function batchOf(imports: DataRawImportStamp[], type: DataRawReportType, start: string, end: string): DataRawImportStamp | null {
  let best: DataRawImportStamp | null = null, bestDays = 0;
  for (const i of imports) {
    if (i.reportType !== type || !i.periodStart || !i.periodEnd) continue;
    const d = overlapDays(i.periodStart, i.periodEnd, start, end);
    if (d > bestDays || (d === bestDays && d > 0 && best && i.importedAt > best.importedAt)) {
      best = i;
      bestDays = d;
    }
  }
  return best;
}

/** File report đọc cho tháng + ngày cuối thật sự có số (cắt trong tháng). File không có ngày nào của tháng thì coi như chưa có. */
function coverOf(imports: DataRawImportStamp[], type: DataRawReportType, start: string, end: string): { periodStart: string; periodEnd: string } | null {
  const b = batchOf(imports, type, start, end);
  if (!b) return null;
  const last = lastDataDay(type, b.periodEnd!, b.importedAt);
  return last < start ? null : { periodStart: b.periodStart!, periodEnd: last > end ? end : last };
}

/** File của tháng report lệch mốc chốt — ops tải lại bản 1 → mốc ở Dữ Liệu Gốc / Nhập Ads. Chưa có file loại đó thì im. */
export function cutoffFileGaps(platform: ReportPlatform, month: string, cutoff: string | null | undefined, imports: DataRawImportStamp[]): CutoffFileGap[] {
  if (!cutoff) return [];
  const start = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const end = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
  const out: CutoffFileGap[] = [];
  for (const { type, label } of PERIOD_TYPES[platform]) {
    // Có file Đơn affiliate thì trang Affiliate cắt theo ngày; file KOL khi đó chỉ góp lượt nhấp, trang đã ghi ngày của nó.
    if (type === "shopee_kol" && batchOf(imports, "shopee_affiliate_orders", start, end)) continue;
    const c = coverOf(imports, type, start, end);
    if (c && c.periodEnd !== cutoff) out.push({ label, ...c, kind: c.periodEnd > cutoff ? "over" : "short" });
  }
  for (const { type, label } of DAILY_TYPES[platform]) {
    const c = coverOf(imports, type, start, end);
    if (c && c.periodEnd < cutoff) out.push({ label, ...c, kind: "short" });
  }
  return out;
}

/** Một câu cho ops (Việt) về các file lệch mốc. */
export function cutoffGapText(gaps: CutoffFileGap[], cutoff: string): string | null {
  if (gaps.length === 0) return null;
  const over = gaps.filter((g) => g.kind === "over"), short = gaps.filter((g) => g.kind === "short");
  const list = (gs: CutoffFileGap[]) => gs.map((g) => `${g.label} (${dm(g.periodStart)}–${dm(g.periodEnd)})`).join(", ");
  return [
    over.length ? `File chỉ có số tổng cả kỳ đang phủ quá mốc ${dm(cutoff)}: ${list(over)} — xuất lại bản 01–${dm(cutoff)}, tải lên thay rồi bấm Cập nhật số liệu.` : null,
    short.length ? `File chưa phủ tới mốc ${dm(cutoff)}: ${list(short)}.` : null
  ].filter(Boolean).join(" ");
}
