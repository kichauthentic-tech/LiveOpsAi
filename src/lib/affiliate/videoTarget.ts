import { eachDay } from "../dateUtils";
import type { ContentStat } from "../dataraw/affiliateContent";
import { monthEndIso } from "../refundStatus";
import { byContent, type AffBook } from "./affiliateBook";
import { contentView } from "./contentStats";

// Target video của tháng (27/12/2026, migration 0270): GMV từ video và số video đăng mới. Không bắt buộc nhập.
// Gợi ý và thực đạt tính từ file đã nạp ở Dữ Liệu Gốc: GMV theo file đơn (gồm cả đơn hủy, như các tab Affiliate khác), số video đăng theo file Video.

export interface VideoTarget { gmv?: number; posts?: number }
export interface VideoMonth {
  month: string;
  /** File đơn có số tới ngày này. */
  to: string;
  gmv: number;
  /** Số video có đơn. */
  sold: number;
  /** null = tháng này chưa có file Video. */
  posts: { count: number; to: string; oldGmv: number } | null;
}
/** Số tháng trước dùng để gợi ý. */
export const VIDEO_BASE_MONTHS = 3;

export function videoMonthOf(book: AffBook, file: { list: ContentStat[]; to: string } | null): VideoMonth | null {
  if (!book.lines) return null;
  const month = book.from.slice(0, 7), sold = byContent(book.lines, "video"), view = contentView(sold, file?.list ?? [], month);
  return { month, to: book.to, gmv: sold.reduce((a, c) => a + c.s.gmv, 0), sold: sold.filter((c) => c.s.orders > 0).length, posts: file ? { count: view.posted, to: file.to, oldGmv: view.oldGmv } : null };
}

const daysTo = (month: string, to: string) => eachDay(`${month}-01`, to).length;

/** Mức mỗi ngày của các tháng trước × số ngày của tháng lập. Tháng mới có số tới giữa chừng chỉ tính đúng số ngày đã có. */
export function suggestVideoTarget(before: VideoMonth[], month: string): VideoTarget {
  const days = daysTo(month, monthEndIso(month)), out: VideoTarget = {};
  const rate = (xs: { n: number; d: number }[]) => { const d = xs.reduce((a, x) => a + x.d, 0); return d ? (xs.reduce((a, x) => a + x.n, 0) / d) * days : 0; };
  const gmv = rate(before.map((m) => ({ n: m.gmv, d: daysTo(m.month, m.to) })));
  const posts = rate(before.flatMap((m) => (m.posts ? [{ n: m.posts.count, d: daysTo(m.month, m.posts.to) }] : [])));
  const step = gmv >= 10e6 ? 1e6 : 1e5;
  if (gmv >= step / 2) out.gmv = Math.round(gmv / step) * step;
  if (posts >= 0.5) out.posts = Math.round(posts);
  return out;
}
