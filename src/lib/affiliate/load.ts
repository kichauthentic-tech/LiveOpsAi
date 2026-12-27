import { fetchOverlappingBatchRows } from "../dataraw/monthlyProductSlice";
import { readContentStats, type ContentStat } from "../dataraw/affiliateContent";
import { readCreatorList } from "../dataraw/creatorList";
import { cleanHandle, ownHandles } from "../orders/orderView";
import { monthWindow, shiftMonth } from "../performance/teamReview";
import { profileOf } from "../platforms/profiles";
import { monthEndIso } from "../refundStatus";
import type { ReportPlatform } from "../reportPlatform";
import type { DataRawReportType } from "../../types";
import { bookFromKol, bookFromOrders, cutBook, readAffLines, withKolTraffic, withTraffic, type AffBook } from "./affiliateBook";
import { VIDEO_BASE_MONTHS, videoMonthOf, type VideoMonth } from "./videoTarget";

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

/** `handles` = tài khoản của shop, để bỏ khỏi danh sách creator; không truyền thì không đọc lượt xem, lượt nhấp.
 *  `until` = mốc chốt số của Report Tháng: đơn chỉ tính tới ngày này; lượt nhấp là số tổng cả kỳ của file nên giữ nguyên, kèm `trafficTo`. */
export async function loadAffBook(platform: ReportPlatform, brandId: string, month: string, handles?: string[], until?: string | null): Promise<AffBook | null> {
  const { source, totals, traffic } = profileOf(platform).affiliate, from = `${month}-01`, last = monthEndIso(month);
  const read = async (type: DataRawReportType) => {
    const r = await fetchOverlappingBatchRows(brandId, type, from, last);
    return r.hasAnyBatch && r.rows.length ? { rows: r.rows, to: r.periodEnd && r.periodEnd < last ? r.periodEnd : last } : null;
  };
  const [orders, sum] = await Promise.all([read(source), totals ? read(totals) : null]);
  const kol = sum && bookFromKol(sum.rows, from, sum.to);
  if (!orders) return kol;
  const book = cutBook(bookFromOrders(readAffLines(orders.rows), from, orders.to), until);
  if (kol) return withKolTraffic(book, kol);
  return traffic && handles ? addTraffic(book, brandId, traffic, handles) : book;
}

export type ContentFile = { list: ContentStat[]; to: string } | null;
/** File Video hoặc Buổi LIVE của một tháng. */
export async function loadContents(brandId: string, type: DataRawReportType, month: string): Promise<ContentFile> {
  const last = monthEndIso(month), r = await fetchOverlappingBatchRows(brandId, type, `${month}-01`, last);
  return r.hasAnyBatch && r.rows.length ? { list: readContentStats(r.rows), to: r.periodEnd && r.periodEnd < last ? r.periodEnd : last } : null;
}

/** Video của các tháng trước (để gợi ý) và của chính tháng lập (thực đạt). Tháng chưa có file đơn thì không có trong danh sách. */
export async function loadVideoMonths(platform: ReportPlatform, brandId: string, month: string): Promise<VideoMonth[]> {
  const type = profileOf(platform).affiliate.contents?.video;
  if (!type) return [];
  const months = monthWindow(month, VIDEO_BASE_MONTHS + 1);
  const got = await Promise.all(months.map(async (m) => {
    const [book, file] = await Promise.all([loadAffBook(platform, brandId, m), loadContents(brandId, type, m)]);
    return book && videoMonthOf(book, file);
  }));
  return got.filter((m): m is VideoMonth => !!m);
}
