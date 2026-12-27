import { fetchOverlappingBatchRows } from "../dataraw/monthlyProductSlice";
import { readCreatorList } from "../dataraw/creatorList";
import { cleanHandle, ownHandles } from "../orders/orderView";
import { shiftMonth } from "../performance/teamReview";
import { profileOf } from "../platforms/profiles";
import { monthEndIso } from "../refundStatus";
import type { ReportPlatform } from "../reportPlatform";
import { bookFromKol, bookFromOrders, readAffLines, withTraffic, type AffBook } from "./affiliateBook";

// Đọc file affiliate đã lưu của một tháng. Màn Affiliate và Report Tháng dùng chung.

/** File Đơn hàng để nhận ra tài khoản của shop. Tài khoản không đổi theo tháng ⇒ tháng này chưa có file thì mượn file trong 3 tháng trước hoặc sau. */
async function ordersForOwn(brandId: string, month: string): Promise<Record<string, unknown>[]> {
  const near = async (a: number, b: number) => (await fetchOverlappingBatchRows(brandId, "tiktok_orders", `${shiftMonth(month, a)}-01`, monthEndIso(shiftMonth(month, b)))).rows;
  try { const now = await near(0, 0); return now.length ? now : await near(-3, 3); } catch { return []; }
}

/** Lượt xem, lượt nhấp của kỳ đang xem. Tài khoản shop nhận theo cùng luật với tab Đơn hàng của Analytics. */
async function addTraffic(book: AffBook, brandId: string, type: "transaction_analysis_creator_list", handles: string[]): Promise<AffBook> {
  const from = book.from, last = monthEndIso(from.slice(0, 7));
  const [r, orders] = await Promise.all([fetchOverlappingBatchRows(brandId, type, from, last), ordersForOwn(brandId, from.slice(0, 7))]);
  if (!r.hasAnyBatch || !r.rows.length) return book;
  const own = new Set([...handles, ...ownHandles(orders, handles)].map(cleanHandle));
  return withTraffic(book, readCreatorList(r.rows, own), r.periodEnd && r.periodEnd < last ? r.periodEnd : last);
}

/** `handles` = tài khoản của shop, để bỏ khỏi danh sách creator; không truyền thì không đọc lượt xem, lượt nhấp. */
export async function loadAffBook(platform: ReportPlatform, brandId: string, month: string, handles?: string[]): Promise<AffBook | null> {
  const { source, traffic } = profileOf(platform).affiliate, from = `${month}-01`, last = monthEndIso(month);
  const r = await fetchOverlappingBatchRows(brandId, source, from, last);
  if (!r.hasAnyBatch || !r.rows.length) return null;
  const to = r.periodEnd && r.periodEnd < last ? r.periodEnd : last;
  if (source === "shopee_kol") return bookFromKol(r.rows, from, to);
  const book = bookFromOrders(readAffLines(r.rows), from, to);
  return traffic && handles ? addTraffic(book, brandId, traffic, handles) : book;
}
