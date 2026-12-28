import type { ParsedDataRawImport } from "./parseDataRawExcel";
import { addDays } from "../dateUtils";
import { monthEndIso } from "../refundStatus";

// File KOL Shopee "AMSAffiliatePerformance_<lúc tải>.csv" (27/12/2026): Tiếp thị liên kết → Phân tích → Tăng đơn cùng KOL → Xuất. Một dòng mỗi KOL, tổng cả kỳ.
// File KHÔNG ghi kỳ, tên file chỉ có giờ tải ⇒ tháng lấy từ bộ chọn tháng người dùng đang đứng, và luôn hiện lại để kiểm trước khi lưu.

export const SHOPEE_KOL_LABEL = "KOL (tiếp thị liên kết)";
export const SHOPEE_KOL_HINT = 'Tiếp thị liên kết → Phân tích → Tăng đơn cùng KOL, chọn đúng một tháng → Xuất (file "AMSAffiliatePerformance_….csv"). File không ghi kỳ: chọn tháng ở góc phải trước khi thả file.';

const NEED = ["Affiliate ID", "Tên đối tác", "Doanh thu(₫)", "Sản phẩm đã bán", "Đơn hàng", "Lượt nhấp vào", "Hoa hồng ước tính(₫)"] as const;
const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v).normalize("NFC").trim());

const num = (v: unknown): number => { const x = Number(s(v).replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };

export interface KolRow { who: string; account?: string; gmv: number; orders: number; items: number; commission: number; clicks: number; newBuyers: number }
export const readShopeeKol = (rows: Record<string, unknown>[]): KolRow[] => rows.map((r) => {
  const account = s(r["Tài khoản Tiếp thị liên kết"]), who = s(r["Tên đối tác"]) || account;
  return {
    who, account: account && account !== who ? account : undefined, gmv: num(r["Doanh thu(₫)"]), orders: num(r["Đơn hàng"]), items: num(r["Sản phẩm đã bán"]),
    commission: num(r["Hoa hồng ước tính(₫)"]), clicks: num(r["Lượt nhấp vào"]), newBuyers: num(r["Người mua mới"])
  };
});

export const isShopeeKol = (rows: unknown[][]): boolean => s(rows[0]?.[0]) === "Affiliate ID" && (rows[0] ?? []).some((c) => /hoa hồng|commission/i.test(s(c)));

/** Shopee cập nhật buổi tối cho ngày hôm trước (27/12/2026 lúc 13h mới chọn được tới 25/12) ⇒ chắc chắn có số tới hai ngày trước lúc tải.
 *  Lúc tải lấy từ tên file Shopee đặt; file đã đổi tên thì lấy hôm nay. */
export function kolPeriodEnd(month: string, today: string, fileName = ""): string {
  const p = fileName.match(/_(\d{4})(\d{2})(\d{2})\d{4}\b/), last = addDays(p ? `${p[1]}-${p[2]}-${p[3]}` : today, -2), full = monthEndIso(month), first = `${month}-01`;
  return last >= full ? full : last < first ? first : last;
}

export function parseShopeeKol(rows: unknown[][], month: string, today: string, fileName = ""): ParsedDataRawImport {
  if (month > today.slice(0, 7)) throw new Error("Tháng đang chọn chưa tới. Chọn đúng tháng của file rồi thả lại.");
  const head = (rows[0] ?? []).map(s), missing = NEED.filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`File KOL thiếu cột ${missing.join(", ")}. Để Seller Centre ở tiếng Việt rồi xuất lại.`);
  const columns = head.filter(Boolean).map((c) => ({ key: c, label: c }));
  const data = rows.slice(1).filter((r) => s(r?.[0])).map((r) => Object.fromEntries(columns.map((c) => [c.key, s(r[head.indexOf(c.key)])])));
  if (!data.length) throw new Error("File KOL không có dòng nào. Kiểm tra lại kỳ đã chọn trên Shopee.");
  const start = `${month}-01`, end = kolPeriodEnd(month, today, fileName);
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns, rows: data, summary: { warnings: [`File không ghi kỳ. Kiểm tra lại file này đúng là của tháng ${+month.slice(5)}/${month.slice(0, 4)}.`] } };
}
