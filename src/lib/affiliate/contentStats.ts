import type { ContentStat } from "../dataraw/affiliateContent";
import { MIN_CLICKS, type AffContent } from "./affiliateBook";

// Ghép file Video / Buổi LIVE vào nội dung ra đơn. GMV và đơn luôn của file đơn (có hủy, trả); hai file này thêm tên, ngày đăng, lượt xem, lượt nhấp
// và những nội dung chưa ra đơn.

export interface ContentView {
  sold: (AffContent & { stat?: ContentStat })[];
  /** Có khách nhấp mà chưa ai mua, nhiều lượt nhấp trước. */
  idle: ContentStat[];
  /** File này ghi có đơn mà file đơn không có: nêu ra, không cộng GMV. */
  unmatched: ContentStat[];
  /** Số video đăng, số buổi live bắt đầu trong tháng. */
  posted: number;
  /** GMV của nội dung đăng từ trước tháng này. */
  oldGmv: number;
}
export function contentView(sold: AffContent[], list: ContentStat[], month: string): ContentView {
  const by = new Map(list.map((c) => [c.id, c])), has = new Set(sold.map((c) => c.cid)), rest = list.filter((c) => !has.has(c.id));
  const joined = sold.map((c) => ({ ...c, stat: by.get(c.cid) }));
  return {
    sold: joined,
    idle: rest.filter((c) => c.orders === 0 && c.gmv === 0 && c.clicks >= MIN_CLICKS).sort((a, b) => b.clicks - a.clicks),
    unmatched: rest.filter((c) => c.orders > 0 || c.gmv > 0),
    posted: list.filter((c) => c.at.startsWith(month)).length,
    oldGmv: joined.reduce((a, c) => a + (c.stat?.at && c.stat.at.slice(0, 7) < month ? c.s.gmv : 0), 0)
  };
}

export interface LiveCreator { who: string; lives: number; minutes: number; seen: number; clicks: number; sold: number; gmv: number }
/** Mỗi creator live bao nhiêu, ra được gì. GMV và buổi ra đơn theo file đơn. */
export function liveByCreator(view: ContentView, list: ContentStat[]): LiveCreator[] {
  const m = new Map<string, LiveCreator>(), of = (who: string) => { const k = who.toLowerCase(), c = m.get(k) ?? { who, lives: 0, minutes: 0, seen: 0, clicks: 0, sold: 0, gmv: 0 }; m.set(k, c); return c; };
  for (const l of list) { const c = of(l.who); c.lives++; c.minutes += l.minutes; c.seen += l.seen; c.clicks += l.clicks; }
  for (const s of view.sold) { const c = of(s.who); c.sold++; c.gmv += s.s.gmv; }
  return [...m.values()].sort((a, b) => b.gmv - a.gmv || b.minutes - a.minutes);
}
