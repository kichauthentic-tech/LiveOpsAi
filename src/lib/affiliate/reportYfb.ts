import { fetchAffiliateActuals } from "../db/affiliateActuals";
import { fetchYfbMarks } from "../db/affiliateYfbMarks";
import { profileOf } from "../platforms/profiles";
import type { ReportPlatform } from "../reportPlatform";
import type { AffBook } from "./affiliateBook";
import { loadAffBook } from "./load";
import { pickBook, type AffMark } from "./yfbMarks";

// Tháng này YFB có book creator không, và phần đó bán được bao nhiêu (28/12/2026). Brand không đọc được bảng đánh dấu nên Report Tháng
// lưu kết quả vào bản chụp: chỉ tổng, không tên creator, không hoa hồng.

export interface AffPart { gmv: number; void: number; orders: number; sellers: number }
export interface ReportAffYfb {
  /** Có creator được đánh dấu YFB, hoặc tháng có phiên creator trong Kế hoạch / Theo dõi. */
  booked: boolean;
  /** null = không có creator nào được đánh dấu, hoặc tháng chưa có file. */
  parts: { yfb: AffPart; rest: AffPart } | null;
  /** Dấu của danh sách đánh dấu lúc chốt số, để biết danh sách đã đổi. "" = chưa đánh dấu ai. */
  sig: string;
}

export function marksSig(marks: AffMark[]): string {
  if (!marks.some((m) => m.yfb)) return "";
  const text = marks.filter((m) => m.yfb || m.kind === "content").map((m) => `${m.kind}|${m.key}|${m.yfb}|${m.from ?? ""}`).sort().join("\n");
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Danh sách đánh dấu đã đổi từ lúc chốt số. Report đã phát hành mà chốt trước 28/12 (thiếu `yfb`) chỉ báo khi thật sự có creator được đánh dấu. */
export const yfbChanged = (saved: ReportAffYfb | undefined, now: string, published: boolean): boolean => (saved ? saved.sig !== now : !published || now !== "");

const part = ({ sum, creators }: AffBook): AffPart => ({ gmv: sum.gmv, void: sum.void, orders: sum.orders, sellers: creators.filter((c) => c.orders > 0).length });
export function reportAffYfb(marks: AffMark[], book: AffBook | null, sessions: number): ReportAffYfb {
  const sig = marksSig(marks);
  return { booked: !!sig || sessions > 0, parts: sig && book ? { yfb: part(pickBook(book, marks, "yfb")), rest: part(pickBook(book, marks, "rest")) } : null, sig };
}

/** undefined = không biết (DB chưa có bảng, hoặc đọc lỗi): report khi đó không nói gì về YFB, không được ghi thành "YFB chưa book ai". */
export async function loadReportYfb(platform: ReportPlatform, brandId: string, month: string, until: string | null): Promise<ReportAffYfb | undefined> {
  try {
    const [marks, sessions] = await Promise.all([fetchYfbMarks(brandId, platform), profileOf(platform).affiliate.plan ? fetchAffiliateActuals(brandId, `${month}-01`) : []]);
    if (!marks) return undefined;
    return reportAffYfb(marks, marksSig(marks) ? await loadAffBook(platform, brandId, month, undefined, until) : null, sessions.length);
  } catch { return undefined; }
}
