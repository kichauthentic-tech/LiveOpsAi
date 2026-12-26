import type { ParsedDataRawImport } from "./parseDataRawExcel";
import { shopeeDate, shopeeNum } from "./shopeeFiles";
import type { ShopeeSheets } from "./shopeeShop";

// "In_Shop_Flash_Sale_Metrics_<từ>-<đến>.xlsx" (Phân tích bán hàng → Marketing → Flash Sale của shop → Tải dữ liệu): một sheet tổng kỳ, một
// sheet từng ngày. Tên sheet và cột theo ngôn ngữ giao diện của shop: nhận cả tiếng Anh lẫn tiếng Việt, đọc TRƯỚC bước dịch chung.
// Dòng lưu cùng khuôn với nhánh report (0263).

export const SHOPEE_FLASH_LABEL = "Flash Sale của shop";
export const SHOPEE_FLASH_HINT = 'File "In_Shop_Flash_Sale_Metrics_…xlsx" — Phân tích bán hàng → Marketing → Flash Sale của shop. Màn Toàn Cảnh Tháng dùng, report không cần.';

const cell = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

const EN = { total: "Key Metrics", days: "Metrics Trends", period: "Date Period", ctr: "Click-Through Rate", sales: "Sales (Placed Order)", confirmed: "Sales (Confirmed Order)", orders: "Orders (Placed Order)", buyers: "Buyers (Placed Order)", impressions: "Product Impression", clicks: "Product Clicks" };
const VI: typeof EN = { total: "Tổng quan", days: "Chỉ Số", period: "Khung thời gian", ctr: "Tỷ lệ click vào sản phẩm", sales: "Bán hàng (đặt hàng)", confirmed: "Bán hàng (Đơn đặt hàng được xác nhận)", orders: "Đơn đặt hàng (đặt hàng)", buyers: "Người mua (đặt hàng)", impressions: "Lượt xem sản phẩm", clicks: "Lượt nhấp vào sản phẩm" };

const layoutOf = (sheets: ShopeeSheets) => [EN, VI].find((L) => {
  const head = (sheets[L.total]?.[0] ?? []).map(cell);
  return !!sheets[L.days] && head[0] === L.period && head.some((h) => h.startsWith(L.ctr)) && head.some((h) => h.startsWith(L.sales));
});

export const isShopeeFlash = (sheets: ShopeeSheets): boolean => !!layoutOf(sheets);

export function parseShopeeFlash(sheets: ShopeeSheets): ParsedDataRawImport {
  const L = layoutOf(sheets);
  if (!L) throw new Error(`File ${SHOPEE_FLASH_LABEL} không đúng khuôn.`);
  const read = (sh: unknown[][]) => {
    const at = new Map(sh[0].map((h, i) => [cell(h).replace(/\s*\((?:VND|₫)\)\s*$/i, ""), i]));
    const n = (r: unknown[], name: string) => shopeeNum(r[at.get(name) ?? -1]);
    return sh.slice(1).filter((r) => cell(r?.[0])).map((r) => ({
      first: cell(r[0]),
      v: { sales: n(r, L.sales), confirmed: n(r, L.confirmed), orders: n(r, L.orders), buyers: n(r, L.buyers), impressions: n(r, L.impressions), clicks: n(r, L.clicks) }
    }));
  };
  const total = read(sheets[L.total])[0];
  const days = read(sheets[L.days]).map((r) => ({ t: "day", date: shopeeDate(r.first), ...r.v })).filter((r) => r.date).sort((a, b) => a.date!.localeCompare(b.date!));
  if (!days.length) throw new Error(`File ${SHOPEE_FLASH_LABEL} không có dòng theo ngày.`);
  const start = days[0].date!, end = days[days.length - 1].date!;
  if (start.slice(0, 7) !== end.slice(0, 7)) throw new Error(`File ${SHOPEE_FLASH_LABEL} phủ nhiều tháng (${start} đến ${end}). Tải lại với đúng một tháng.`);
  const rows: Record<string, unknown>[] = [...(total ? [{ t: "total", ...total.v }] : []), ...days];
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, summary: { kind: "shopee_flash_sale", warnings: [] }, columns: ["t", "date", "sales", "confirmed", "orders", "buyers", "impressions", "clicks"].map((key) => ({ key, label: key })), rows };
}
