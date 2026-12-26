import type { DataRawColumn } from "../../types";
import type { ParsedDataRawImport } from "./parseDataRawExcel";

// Lịch sử tồn kho TikTok (0264): mỗi dòng = một SKU trong một ngày CÓ biến động, cộng dòng đầu kỳ và cuối kỳ của mọi SKU.
// Seller Center → Sản phẩm → Quản lý hàng có sẵn → Lịch sử chỉ xem trên màn (giữ 1 tháng, không có nút xuất); file CSV do
// `.claude/skills/cap-nhat-so-lieu-thang/scripts/stock_history.js` ghi ra. Ngày không có dòng = tồn giữ nguyên từ dòng trước.

export const STOCK_COLS = ["Ngày", "ID SKU", "Sản phẩm", "Phân loại", "Tồn cuối ngày", "Nhập kho", "Bán ra", "Điều chỉnh"] as const;

export interface StockRow {
  date: string;
  skuId: string;
  product: string;
  variant: string;
  /** Tồn cuối ngày. Kho đồng bộ trễ có thể ra −1, −2 ⇒ đọc là 0. */
  stock: number;
  imported: number;
  sold: number;
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[\s,]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

export function parseStockHistory(rows: unknown[][]): ParsedDataRawImport {
  const headerIdx = rows.findIndex((r) => r && String(r[0] ?? "").trim() === STOCK_COLS[0] && String(r[1] ?? "").trim() === STOCK_COLS[1]);
  if (headerIdx === -1) throw new Error('Không tìm thấy dòng tiêu đề ("Ngày", "ID SKU") — đây có phải file "ton-kho_TikTok_….csv" không?');
  const header = rows[headerIdx].map((h) => String(h ?? "").trim());
  const missing = STOCK_COLS.filter((c) => !header.includes(c));
  if (missing.length) throw new Error(`File tồn kho thiếu cột: ${missing.join(", ")}.`);
  const columns: DataRawColumn[] = STOCK_COLS.map((c) => ({ key: c, label: c }));
  const out: Record<string, unknown>[] = [];
  let start: string | undefined, end: string | undefined;
  for (const r of rows.slice(headerIdx + 1)) {
    const get = (c: string) => r?.[header.indexOf(c)];
    const date = String(get("Ngày") ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!start || date < start) start = date;
    if (!end || date > end) end = date;
    out.push({
      "Ngày": date,
      "ID SKU": String(get("ID SKU") ?? "").trim(),
      "Sản phẩm": String(get("Sản phẩm") ?? "").trim(),
      "Phân loại": String(get("Phân loại") ?? "").trim(),
      "Tồn cuối ngày": num(get("Tồn cuối ngày")),
      "Nhập kho": num(get("Nhập kho")),
      "Bán ra": num(get("Bán ra")),
      "Điều chỉnh": num(get("Điều chỉnh"))
    });
  }
  if (!start || !end) throw new Error("File tồn kho không có dòng ngày nào.");
  // Kho Dữ Liệu Gốc giữ một bản mỗi tháng. File phủ hai tháng (chạy ngày 1 hoặc 15) phải được tách trước khi tải lên.
  if (start.slice(0, 7) !== end.slice(0, 7)) throw new Error(`File tồn kho phủ hai tháng (${start} đến ${end}). Mỗi tháng một file.`);
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns, rows: out };
}

export function readStockRows(rows: Record<string, unknown>[]): StockRow[] {
  return rows
    .map((r) => ({
      date: String(r["Ngày"] ?? ""),
      skuId: String(r["ID SKU"] ?? ""),
      product: String(r["Sản phẩm"] ?? ""),
      variant: String(r["Phân loại"] ?? ""),
      stock: Math.max(0, num(r["Tồn cuối ngày"])),
      imported: num(r["Nhập kho"]),
      sold: num(r["Bán ra"])
    }))
    .filter((r) => r.date && r.skuId)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Gộp file tồn kho mới với bản cùng tháng đã lưu: lần chạy ngày 15 phủ 01–15, lần chạy ngày 1 tháng sau phủ khoảng 01–31.
 * Dòng trùng (SKU, ngày) lấy bản MỚI; ngày chỉ có ở bản cũ (TikTok đã xoá) giữ lại.
 */
export function mergeStockHistory(oldRows: Record<string, unknown>[], next: ParsedDataRawImport): ParsedDataRawImport {
  const key = (r: Record<string, unknown>) => `${r["ID SKU"]}|${r["Ngày"]}`;
  const map = new Map<string, Record<string, unknown>>();
  for (const r of oldRows) map.set(key(r), r);
  for (const r of next.rows) map.set(key(r), r);
  const rows = [...map.values()].sort((a, b) => String(a["Ngày"]).localeCompare(String(b["Ngày"])) || String(a["ID SKU"]).localeCompare(String(b["ID SKU"])));
  const start = String(rows[0]["Ngày"]), end = String(rows[rows.length - 1]["Ngày"]);
  return { ...next, rows, periodStart: start, periodEnd: end, periodLabel: `${start} ~ ${end}` };
}
