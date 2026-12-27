import type { DataRawColumn } from "../../types";
import type { ParsedDataRawImport } from "../dataraw/parseDataRawExcel";
import { eachDay } from "../dateUtils";
import { monthEndIso } from "../refundStatus";

// Tab Nguồn khách của Analytics (27/12/2026): khách vào thẻ sản phẩm từ đâu, một tháng × một sàn. Hai sàn không cộng vào nhau.
//   TikTok: "Thẻ sản phẩm → Nguồn lưu lượng truy cập". Trang không cho xuất bảng này ⇒ file CSV do
//           `.claude/skills/cap-nhat-so-lieu-thang/scripts/traffic_sources.js` ghi ra (loại `product_card_traffic_stats`).
//   Shopee: đã có trong file Shop Stats (dòng `t: "source"`), kèm nguồn của livestream shop.
// Nguồn là của THẺ SẢN PHẨM: đơn từ livestream và video không nằm trong đây.

type Row = Record<string, unknown>;
const num = (v: unknown): number => { const x = typeof v === "number" ? v : Number(String(v ?? "").replace(/[\s,]/g, "")); return Number.isFinite(x) ? x : 0; };
const text = (v: unknown): string => String(v ?? "").normalize("NFC").trim();

export const TRAFFIC_COLS = ["Từ ngày", "Đến ngày", "Nguồn", "Lượt xem", "Người xem", "Lượt nhấp", "Người nhấp", "Đơn hàng SKU", "GMV"] as const;

export function parseTrafficSources(sheet: unknown[][]): ParsedDataRawImport {
  const hi = sheet.findIndex((r) => text(r?.[0]) === TRAFFIC_COLS[0]);
  if (hi < 0) throw new Error('Không thấy cột "Từ ngày". Chọn file "nguon-khach_TikTok_….csv".');
  const head = sheet[hi].map(text), missing = TRAFFIC_COLS.filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`File nguồn khách thiếu cột ${missing.join(", ")}.`);
  const rows = sheet.slice(hi + 1).filter((r) => text(r?.[head.indexOf("Nguồn")])).map((r): Row => Object.fromEntries(TRAFFIC_COLS.map((c, i) => [c, i < 3 ? text(r[head.indexOf(c)]) : num(r[head.indexOf(c)])])));
  if (!rows.length) throw new Error("File nguồn khách không có dòng nào.");
  const start = String(rows[0]["Từ ngày"]), end = String(rows[0]["Đến ngày"]);
  if (!/^\d{4}-\d{2}-01$/.test(start) || start.slice(0, 7) !== end.slice(0, 7)) throw new Error(`File tính từ ${start} đến ${end}. Mỗi tháng một file, chọn từ ngày 1.`);
  const columns: DataRawColumn[] = TRAFFIC_COLS.map((c) => ({ key: c, label: c }));
  return { periodLabel: `${start} ~ ${end}`, periodStart: start, periodEnd: end, columns, rows };
}

export interface Source { name: string; views: number; clicks: number; orders: number; gmv: number }
export interface TrafficBook {
  from: string; to: string; days: number;
  card: Source[];
  /** Nguồn của livestream shop. Chỉ Shopee có. */
  live: Source[];
  /** Hàng quà tặng Shopee bị ghi giá, đang lẫn trong doanh số. Sàn không nói quà nằm ở nguồn nào nên không trừ được. */
  gifts: number;
}
/** Sàn không nói rõ nguồn. */
export const isOther = (s: Pick<Source, "name">): boolean => s.name.toLowerCase() === "khác";
/** Nguồn "Khác" luôn đứng cuối: không phải một nơi khách đến. */
const order = (list: Source[]): Source[] => list.filter((s) => s.views || s.clicks || s.gmv).sort((a, b) => +isOther(a) - +isOther(b) || b.gmv - a.gmv || b.clicks - a.clicks);

function book(month: string, until: string | null, card: Source[], live: Source[], gifts = 0): TrafficBook | null {
  const from = `${month}-01`, last = monthEndIso(month), to = until && until < last ? until : last;
  return card.length ? { from, to, days: eachDay(from, to).length, card: order(card), live: order(live), gifts } : null;
}
export const bookFromTikTok = (rows: Row[], month: string, until: string | null): TrafficBook | null =>
  book(month, until, rows.map((r) => ({ name: text(r["Nguồn"]), views: num(r["Lượt xem"]), clicks: num(r["Lượt nhấp"]), orders: num(r["Đơn hàng SKU"]), gmv: num(r["GMV"]) })), []);

/** Dòng tổng của khối mang đúng tên khối: các nguồn con đã nằm trong đó. */
const HEAD: Record<string, string> = { card: "thẻ sản phẩm", live: "live" };
export function bookFromShopee(rows: Row[], month: string, until: string | null): TrafficBook | null {
  const of = (block: string) => rows.filter((r) => r.t === "source" && r.basis === "placed" && r.block === block && text(r.source).toLowerCase() !== HEAD[block])
    .map((r): Source => ({ name: text(r.source), views: num(r.views), clicks: num(r.clicks), orders: num(r.orders), gmv: num(r.sales) }));
  // `giftSales` = đã trừ tay khỏi tổng cả shop, nhưng dòng theo nguồn vẫn còn.
  const gifts = Math.max(rows.reduce((a, r) => a + (r.t === "gift" ? num(r.sales) : 0), 0), ...rows.filter((r) => r.t === "total").map((r) => num(r.giftSales)));
  return book(month, until, of("card"), of("live"), gifts);
}

export const sumSources = (list: Source[]): Omit<Source, "name"> => list.reduce((a, s) => ({ views: a.views + s.views, clicks: a.clicks + s.clicks, orders: a.orders + s.orders, gmv: a.gmv + s.gmv }), { views: 0, clicks: 0, orders: 0, gmv: 0 });

/** Gộp nhiều tháng: cộng theo tên nguồn. */
export function mergeTraffic(books: TrafficBook[]): TrafficBook | null {
  if (books.length < 2) return books[0] ?? null;
  const join = (k: "card" | "live") => {
    const m = new Map<string, Source>();
    for (const b of books) for (const s of b[k]) m.set(s.name, { name: s.name, ...sumSources([s, ...(m.has(s.name) ? [m.get(s.name)!] : [])]) });
    return order([...m.values()]);
  };
  return { from: books.map((b) => b.from).sort()[0], to: books.map((b) => b.to).sort().at(-1)!, days: books.reduce((a, b) => a + b.days, 0), card: join("card"), live: join("live"), gifts: books.reduce((a, b) => a + b.gifts, 0) };
}

/** Quà tặng chiếm hơn 10% doanh số thì xếp nguồn theo số đơn, không theo tiền. */
export const byOrders = (b: TrafficBook): boolean => b.gifts > sumSources(b.card).gmv * 0.1;

/** Ít hơn chừng này đơn chờ đợi thì chênh lệch chỉ là may rủi, không nêu. */
export const MIN_EXPECTED = 10;
/** Nguồn được nhấp nhiều mà mua dưới một nửa mức chung. `expected` = số đơn nếu mua bằng mức chung. */
export function weakSource(list: Source[]): (Source & { expected: number }) | null {
  const t = sumSources(list);
  if (!t.clicks) return null;
  return list.filter((s) => !isOther(s)).map((s) => ({ ...s, expected: (s.clicks * t.orders) / t.clicks }))
    .filter((s) => s.expected >= MIN_EXPECTED && s.orders <= s.expected / 2).sort((a, b) => b.expected - b.orders - (a.expected - a.orders))[0] ?? null;
}

export interface SourceMove { name: string; clicks: number; clicksBefore: number; value: number; valueBefore: number }
/** So từng nguồn với tháng trước, tháng trước quy về cùng số ngày. `by`: so theo tiền hay theo đơn. */
export function trafficMoves(b: TrafficBook, prev: TrafficBook, by: "gmv" | "orders"): SourceMove[] {
  const k = b.days / prev.days, now = new Map(b.card.map((s) => [s.name, s])), old = new Map(prev.card.map((s) => [s.name, s]));
  return [...new Set([...now.keys(), ...old.keys()])].map((name) => ({ name, clicks: now.get(name)?.clicks ?? 0, clicksBefore: (old.get(name)?.clicks ?? 0) * k, value: now.get(name)?.[by] ?? 0, valueBefore: (old.get(name)?.[by] ?? 0) * k }))
    .sort((x, y) => Math.abs(y.value - y.valueBefore) - Math.abs(x.value - x.valueBefore));
}
