import type { ParsedDataRawImport } from "./parseDataRawExcel";
import { shopeeDate, shopeeNum } from "./shopeeFiles";
import type { ShopeeSheets } from "./shopeeShop";

// "In_Shop_Flash_Sale_Metrics_<từ>-<đến>.xlsx" (Kênh Marketing → Flash Sale của shop → Hiệu suất → Xuất): sheet "Key Metrics" (tổng kỳ) và
// "Metrics Trends" (từng ngày). Tên cột luôn là tiếng Anh ⇒ đọc TRƯỚC bước dịch sang tiếng Việt. Dòng lưu cùng khuôn với nhánh report (0263).

export const SHOPEE_FLASH_LABEL = "Flash Sale của shop";
export const SHOPEE_FLASH_HINT = 'File "In_Shop_Flash_Sale_Metrics_…xlsx" — Marketing → Flash Sale của shop. Màn Toàn Cảnh Tháng dùng, report không cần.';

const cell = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

export const isShopeeFlash = (sheets: ShopeeSheets): boolean =>
  !!sheets["Metrics Trends"] && cell(sheets["Key Metrics"]?.[0]?.[0]) === "Date Period" && (sheets["Key Metrics"][0] ?? []).some((h) => cell(h).startsWith("Click-Through Rate"));

export function parseShopeeFlash(sheets: ShopeeSheets): ParsedDataRawImport {
  const read = (sh: unknown[][]) => {
    const at = new Map(sh[0].map((h, i) => [cell(h).replace(/\s*\((?:VND|₫)\)\s*$/i, ""), i]));
    const n = (r: unknown[], name: string) => shopeeNum(r[at.get(name) ?? -1]);
    return sh.slice(1).filter((r) => cell(r?.[0])).map((r) => ({
      first: cell(r[0]),
      v: { sales: n(r, "Sales (Placed Order)"), confirmed: n(r, "Sales (Confirmed Order)"), orders: n(r, "Orders (Placed Order)"), buyers: n(r, "Buyers (Placed Order)"), impressions: n(r, "Product Impression"), clicks: n(r, "Product Clicks") }
    }));
  };
  const total = read(sheets["Key Metrics"])[0];
  const days = read(sheets["Metrics Trends"]).map((r) => ({ t: "day", date: shopeeDate(r.first), ...r.v })).filter((r) => r.date).sort((a, b) => a.date!.localeCompare(b.date!));
  if (!days.length) throw new Error(`File ${SHOPEE_FLASH_LABEL} không có dòng theo ngày.`);
  const start = days[0].date!, end = days[days.length - 1].date!;
  if (start.slice(0, 7) !== end.slice(0, 7)) throw new Error(`File ${SHOPEE_FLASH_LABEL} phủ nhiều tháng (${start} đến ${end}). Tải lại với đúng một tháng.`);
  const rows: Record<string, unknown>[] = [...(total ? [{ t: "total", ...total.v }] : []), ...days];
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, summary: { kind: "shopee_flash_sale", warnings: [] }, columns: ["t", "date", "sales", "confirmed", "orders", "buyers", "impressions", "clicks"].map((key) => ({ key, label: key })), rows };
}
