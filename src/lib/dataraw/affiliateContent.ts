import type { DataRawColumn } from "../../types";
import type { ParsedDataRawImport } from "./parseDataRawExcel";
import { filePeriod } from "./creatorList";

// Hai file cùng chỗ với file creator (Số liệu phân tích → Liên kết → Hiệu suất → Chi tiết), tab Video và tab Buổi LIVE (27/12/2026):
// "Transaction_Analysis_Video_List_<từ>-<đến>.xlsx", "Transaction_Analysis_Live_List_<từ>-<đến>.xlsx". Mỗi video hoặc buổi live của creator một dòng, tổng cả kỳ.
// File Video gồm cả video đăng từ những tháng trước còn có người xem. Mã nội dung trùng với "Id nội dung" của file đơn affiliate (đối chiếu Franklin T10, T11: khớp từng đồng).
// Ngày trong file là THÁNG trước ngày sau ("09/14/2026 17:00"), khác file đơn affiliate.

export type ContentKind = "video" | "live";
const COL = {
  video: { id: "ID video", title: "Tiêu đề video", at: "Ngày đăng", who: "Tên nhà sáng tạo", gmv: "GMV đến từ video liên kết", orders: "Đơn hàng nhờ video", seen: "Lượt xem video", shown: "Lượt hiển thị sản phẩm trong video", clicks: "Lượt nhấp vào sản phẩm trong video" },
  live: { id: "ID buổi LIVE", title: "Tiêu đề buổi LIVE", at: "Thời gian bắt đầu LIVE", who: "Tên nhà sáng tạo", gmv: "GMV nhờ buổi LIVE của nhà sáng tạo", orders: "Đơn hàng nhờ buổi LIVE", seen: "Lượt hiển thị", shown: "Lượt hiển thị sản phẩm trong LIVE", clicks: "Lượt nhấp vào sản phẩm" }
} as const;
const LIVE_END = "Thời gian kết thúc LIVE";
const FILE_NAME = { video: "Video", live: "Buổi LIVE" };

/** Video đã xóa hoặc ẩn: TikTok ghi "--" ở tên và ngày đăng ⇒ để trống. */
const text = (v: unknown): string => { const s = String(v ?? "").normalize("NFC").trim(); return s === "--" ? "" : s; };
/** Tiền "1.234.000₫" và số đếm: đều là số nguyên. */
const int = (v: unknown): number => (typeof v === "number" ? v : Number(text(v).replace(/\D/g, "")) || 0);
/** "09/14/2026 17:00" → "2026-09-14 17:00". Không đúng khuôn, hoặc sau ngày cuối kỳ (TikTok đổi thứ tự ngày tháng) thì null. */
function at(v: unknown, end: string): string | null {
  const m = text(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})/);
  if (!m || +m[1] > 12 || +m[2] > 31) return null;
  const two = (x: string) => x.padStart(2, "0"), d = `${m[3]}-${two(m[1])}-${two(m[2])}`;
  return d > end ? null : `${d} ${two(m[4])}:${m[5]}`;
}
const nextDay = (d: string): string => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function parseAffiliateContent(sheet: unknown[][], fileName: string, kind: ContentKind): ParsedDataRawImport {
  const col = COL[kind], hi = sheet.findIndex((r) => (r ?? []).some((c) => text(c) === col.id));
  if (hi < 0) throw new Error(`Không tìm thấy cột "${col.id}". Chọn đúng file ở tab ${FILE_NAME[kind]}, để Seller Center tiếng Việt rồi xuất lại.`);
  const head = sheet[hi].map(text), need: string[] = [...Object.values(col), ...(kind === "live" ? [LIVE_END] : [])];
  const missing = need.filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`File thiếu cột ${missing.join(", ")}. Chọn đủ số liệu rồi xuất lại.`);
  const { start, end } = filePeriod(fileName), cell = (r: unknown[], c: string) => r[head.indexOf(c)];
  // Dòng ngay dưới tiêu đề là lời giải thích cột, ô mã để trống.
  const rows = sheet.slice(hi + 1).filter((r) => text(cell(r ?? [], col.id))).map((r) => {
    const raw = text(cell(r, col.at)), from = raw || kind === "live" ? at(raw, end) : "";
    if (from === null) throw new Error(`Không đọc được ngày "${raw}" trong file.`);
    const row: Record<string, unknown> = { id: text(cell(r, col.id)), who: text(cell(r, col.who)), title: text(cell(r, col.title)), at: from };
    if (kind === "live") {
      // Buổi live qua đêm cuối kỳ kết thúc vào ngày hôm sau.
      const to = at(cell(r, LIVE_END), nextDay(end));
      row.minutes = to ? Math.max(0, Math.round((Date.parse(`${to.replace(" ", "T")}:00Z`) - Date.parse(`${from.replace(" ", "T")}:00Z`)) / 60_000)) : 0;
    }
    for (const k of ["gmv", "orders", "seen", "shown", "clicks"] as const) row[k] = int(cell(r, col[k]));
    return row;
  });
  const columns: DataRawColumn[] = (["id", "who", "title", "at", ...(kind === "live" ? ["minutes" as const] : []), "gmv", "orders", "seen", "shown", "clicks"] as const)
    .map((k) => ({ key: k, label: k === "minutes" ? "Số phút live" : col[k] }));
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns, rows };
}

export interface ContentStat {
  id: string; who: string; title: string;
  /** "2026-12-05 17:30": giờ đăng video, hoặc giờ bắt đầu live. Trống = video không còn thông tin. */
  at: string;
  minutes: number; gmv: number; orders: number;
  /** Video: lượt xem. Live: lượt hiển thị. */
  seen: number;
  shown: number; clicks: number;
}
export const readContentStats = (rows: Record<string, unknown>[]): ContentStat[] => rows.map((r) => ({
  id: text(r.id), who: text(r.who), title: text(r.title), at: text(r.at), minutes: Number(r.minutes) || 0,
  gmv: Number(r.gmv) || 0, orders: Number(r.orders) || 0, seen: Number(r.seen) || 0, shown: Number(r.shown) || 0, clicks: Number(r.clicks) || 0
}));
