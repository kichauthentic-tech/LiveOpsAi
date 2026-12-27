import type { DataRawColumn } from "../../types";
import type { ParsedDataRawImport } from "./parseDataRawExcel";
import { cleanHandle } from "../orders/orderView";

// File "Transaction_Analysis_Creator_List_<từ>-<đến>.xlsx" (Số liệu phân tích → Liên kết → Hiệu suất → Chi tiết → Nhà sáng tạo → Xuất):
// một dòng mỗi creator, tổng cả kỳ, gồm mọi creator có hàng của shop (live, video, thẻ sản phẩm). Màn Affiliate dùng file này cho phần file đơn không có: hiển thị, lượt nhấp, buổi live, video (27/12/2026).
// GMV ở đây = tổng "Số tiền thanh toán" của MỌI đơn affiliate, kể cả đơn "Không đủ điều kiện" (đối chiếu Franklin T11: khớp từng đồng). Cột Hoàn tiền
// không gồm hết đơn đó, nên đừng lấy GMV trừ Hoàn tiền để ra doanh số thật; số thật phải đọc từ file đơn affiliate.
// Kỳ chỉ nằm ở tên file. App giữ một file mỗi tháng, nên file phải tính từ ngày 1: file 7 ngày sẽ thay mất bản cả tháng.

const COL = {
  name: "Tên nhà sáng tạo", gmv: "GMV nhờ nhà sáng tạo", live: "GMV nhờ buổi LIVE của nhà sáng tạo", video: "GMV đến từ video liên kết", card: "GMV nhờ thẻ sản phẩm liên kết",
  refund: "Hoàn tiền", orders: "Đơn hàng đã ghi nhận", lives: "Buổi LIVE", videos: "Video", impressions: "Lượt hiển thị sản phẩm", ctr: "CTR", views: "Lượt xem video", commission: "Hoa hồng ước tính"
} as const;
type Field = keyof typeof COL;

const text = (v: unknown): string => String(v ?? "").normalize("NFC").trim();
/** Tiền "1.234.000₫" và số đếm "5000": số nguyên, dấu chấm là phân cách nghìn. */
const int = (v: unknown): number => (typeof v === "number" ? v : Number(text(v).replace(/\D/g, "")) || 0);
/** "3.9%" → 3.9: ở đây dấu chấm là phần thập phân. */
const pct = (v: unknown): number => (typeof v === "number" ? v : parseFloat(text(v).replace(",", ".")) || 0);

/** Kỳ của các file "Transaction_Analysis_…_<từ>-<đến>.xlsx", chỉ nằm ở tên file. */
export function filePeriod(fileName: string): { start: string; end: string } {
  const p = fileName.match(/(\d{4})(\d{2})(\d{2})-(\d{4})(\d{2})(\d{2})/);
  if (!p) throw new Error('Tên file không có kỳ. Giữ nguyên tên file TikTok đặt.');
  const start = `${p[1]}-${p[2]}-${p[3]}`, end = `${p[4]}-${p[5]}-${p[6]}`;
  if (!start.endsWith("-01") || start.slice(0, 7) !== end.slice(0, 7)) throw new Error(`File tính từ ${start} đến ${end}. Mỗi tháng một file, chọn kỳ từ ngày 1 rồi xuất lại.`);
  return { start, end };
}

export function parseCreatorList(sheet: unknown[][], fileName: string): ParsedDataRawImport {
  const hi = sheet.findIndex((r) => text(r?.[0]) === COL.name);
  if (hi < 0) throw new Error(`Không tìm thấy cột "${COL.name}". Để Seller Center tiếng Việt rồi xuất lại.`);
  const head = sheet[hi].map(text);
  const missing = Object.values(COL).filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`File creator thiếu cột ${missing.join(", ")}. Chọn đủ số liệu rồi xuất lại.`);
  const { start, end } = filePeriod(fileName);
  const columns: DataRawColumn[] = head.filter(Boolean).map((c) => ({ key: c, label: c }));
  const rows = sheet.slice(hi + 1)
    // Dòng ngay dưới tiêu đề là lời giải thích cột, ô tên để trống.
    .filter((r) => text(r?.[0]))
    .map((r) => Object.fromEntries(columns.map((c) => [c.key, r[head.indexOf(c.key)] ?? null])));
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns, rows };
}

export interface Creator {
  name: string;
  gmv: number; orders: number; lives: number; videos: number; views: number; impressions: number;
  /** File chỉ có CTR ⇒ lượt nhấp = hiển thị × CTR. Đã đối chiếu: đơn ÷ số này đúng bằng CTOR trong file. */
  clicks: number;
}

/** `own`: tài khoản của shop. File TikTok kể cả kênh đó (nhiều buổi live, 0 đơn affiliate vì đơn đó không tính là affiliate): bỏ ra,
 *  không thì kênh shop luôn đứng đầu danh sách nhấp mà chưa ra đơn. */
export function readCreatorList(rows: Record<string, unknown>[], own: Set<string>): Creator[] {
  const n = (r: Record<string, unknown>, k: Field) => int(r[COL[k]]);
  return rows.filter((r) => text(r[COL.name])).map((r): Creator => ({
    name: text(r[COL.name]), gmv: n(r, "gmv"), orders: n(r, "orders"), lives: n(r, "lives"), videos: n(r, "videos"), views: n(r, "views"), impressions: n(r, "impressions"), clicks: Math.round((n(r, "impressions") * pct(r[COL.ctr])) / 100)
  })).filter((c) => c.gmv > 0 || !own.has(cleanHandle(c.name)));
}
