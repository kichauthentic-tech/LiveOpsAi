import type { AffChannel, AffStatus } from "../dataraw/affiliateOrders";
import type { Creator } from "../dataraw/creatorList";
import { readShopeeKol } from "../dataraw/shopeeKol";
import { cleanHandle } from "../orders/orderView";

// Số của màn Affiliate, một tháng × một sàn, đọc từ file đơn (có ngày, kênh, trạng thái). Shopee tháng chưa có file đơn thì dùng file KOL (tổng tháng theo KOL).
// Hai sàn không cộng vào nhau.

type Row = Record<string, unknown>;
const num = (v: unknown): number => { const x = typeof v === "number" ? v : Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

/** `name`: tên hiển thị của KOL Shopee (`who` là tài khoản). */
export interface AffLine { d: string; who: string; name?: string; ch: AffChannel; cid: string; pid: string; product: string; st: AffStatus; n: number; items: number; gmv: number; est: number; act: number;
  /** Shopee: đơn thuộc chiến dịch chỉ mời riêng, không phải chiến dịch mở. */ target?: boolean }
export const AFF_CHANNELS: AffChannel[] = ["video", "live", "card", "external", "facebook", "social", "web", "other"];
export const AFF_STATUSES: AffStatus[] = ["settled", "pending", "unpaid", "void", "other"];

export const readAffLines = (rows: Row[]): AffLine[] => rows.map((r) => ({
  d: str(r.d), who: str(r.who), ...(r.name ? { name: str(r.name) } : {}), ch: r.ch as AffChannel, cid: str(r.cid), pid: str(r.pid), product: str(r.product), st: r.st as AffStatus,
  n: num(r.n), items: num(r.items), gmv: num(r.gmv), est: num(r.est), act: num(r.act), ...(r.target ? { target: true } : {})
}));

export interface AffSum {
  gmv: number;
  /** GMV của đơn hủy hoặc trả hàng. */
  void: number;
  kept: number;
  orders: number; voidOrders: number; items: number;
  /** Hoa hồng đã trả, và hoa hồng còn chờ (ước tính của đơn chưa hủy). Đơn hủy không phải trả hoa hồng. */
  paid: number; due: number;
}
const zero = (): AffSum => ({ gmv: 0, void: 0, kept: 0, orders: 0, voidOrders: 0, items: 0, paid: 0, due: 0 });
function add(o: AffSum, l: AffLine): AffSum {
  o.gmv += l.gmv; o.orders += l.n; o.items += l.items;
  if (l.st === "void") { o.void += l.gmv; o.voidOrders += l.n; } else { o.kept += l.gmv; if (l.st === "settled") o.paid += l.act; else o.due += l.est; }
  return o;
}
export const sumLines = (lines: AffLine[]): AffSum => lines.reduce(add, zero());

function groupBy<K extends string>(lines: AffLine[], key: (l: AffLine) => K): Map<K, AffSum> {
  const m = new Map<K, AffSum>();
  for (const l of lines) m.set(key(l), add(m.get(key(l)) ?? zero(), l));
  return m;
}
export const byChannel = (lines: AffLine[]): { ch: AffChannel; s: AffSum }[] => { const m = groupBy(lines, (l) => l.ch); return AFF_CHANNELS.filter((c) => m.has(c)).map((ch) => ({ ch, s: m.get(ch)! })); };
export const byStatus = (lines: AffLine[]): { st: AffStatus; orders: number; gmv: number; commission: number }[] =>
  AFF_STATUSES.map((st) => { const x = lines.filter((l) => l.st === st), s = sumLines(x); return { st, orders: s.orders, gmv: s.gmv, commission: s.paid + s.due }; }).filter((x) => x.gmv > 0 || x.orders > 0);
/** Theo mã sản phẩm: tên có thể đổi giữa tháng. */
export function byProduct(lines: AffLine[]): { pid: string; name: string; s: AffSum }[] {
  const name = new Map(lines.map((l) => [l.pid, l.product]));
  return [...groupBy(lines, (l) => l.pid)].map(([pid, s]) => ({ pid, name: name.get(pid)!, s })).sort((a, b) => b.s.gmv - a.s.gmv);
}
export interface AffContent { cid: string; who: string; ch: "video" | "live"; products: string[]; first: string; last: string; s: AffSum }
/** Từng video, từng buổi live có đơn. Trang trưng bày và quảng cáo ngoài TikTok không phải nội dung (mã của chúng là mã sản phẩm) nên không vào đây. */
export function byContent(lines: AffLine[], ch: "video" | "live"): AffContent[] {
  const of = lines.filter((l) => l.ch === ch && l.cid), days = new Map<string, AffLine[]>();
  for (const l of of) days.set(l.cid, [...(days.get(l.cid) ?? []), l]);
  return [...days].map(([cid, ls]) => {
    const d = ls.map((l) => l.d).sort();
    return { cid, ch, who: ls[0].who, products: byProduct(ls).map((p) => p.name), first: d[0], last: d[d.length - 1], s: sumLines(ls) };
  }).sort((a, b) => b.s.gmv - a.s.gmv);
}
export const byDay = (lines: AffLine[]): Map<string, Partial<Record<AffChannel, number>>> => {
  const m = new Map<string, Partial<Record<AffChannel, number>>>();
  for (const l of lines) { const o = m.get(l.d) ?? {}; o[l.ch] = (o[l.ch] ?? 0) + l.gmv; m.set(l.d, o); }
  return m;
};

export interface AffCreator extends AffSum {
  who: string;
  /** Tài khoản Shopee của KOL, khi khác tên hiển thị. */
  account?: string;
  /** Kênh ra nhiều GMV nhất (chỉ TikTok). */
  main?: AffChannel;
  /** Shopee: có sẵn trong file KOL. TikTok: từ file creator (`withTraffic`), chưa có file thì để trống. */
  clicks?: number;
  /** Chỉ Shopee có. */
  newBuyers?: number;
  /** Chỉ TikTok, từ file creator. */
  views?: number; impressions?: number; videos?: number; lives?: number;
  /** File creator ghi người này có đơn mà file đơn không có dòng nào (Franklin T10: 3 đơn từ LIVE). Chưa rõ vì sao TikTok lệch ⇒ không cộng vào GMV, chỉ nêu ra. */
  unmatched?: { orders: number; gmv: number };
}
export interface AffBook {
  from: string; to: string;
  sum: AffSum;
  creators: AffCreator[];
  /** Từng dòng đơn đã gộp. null = sàn chỉ có file tổng tháng, không biết ngày, kênh, trạng thái. */
  lines: AffLine[] | null;
  /** File creator TikTok, hoặc file KOL Shopee, tính đến ngày nào (có thể lệch file đơn). Không có file thì trống. */
  trafficTo?: string;
  /** Đơn Shopee ghi "Không hợp lệ": không nằm trong `sum` và `lines`, chỉ nêu ra. */
  invalid?: { orders: number; gmv: number };
}

export function bookFromOrders(all: AffLine[], from: string, to: string): AffBook {
  const lines = all.filter((l) => l.st !== "invalid"), bad = all.filter((l) => l.st === "invalid"), name = new Map(lines.map((l) => [l.who, l.name]));
  const creators = [...groupBy(lines, (l) => l.who)].map(([who, s]): AffCreator => {
    const top = byChannel(lines.filter((l) => l.who === who)).sort((a, b) => b.s.gmv - a.s.gmv)[0];
    const shown = name.get(who);
    return { who: shown || who, ...(shown && shown !== who ? { account: who } : {}), ...s, main: top?.ch };
  }).sort((a, b) => b.gmv - a.gmv);
  return { from, to, sum: sumLines(lines), creators, lines, ...(bad.length ? { invalid: { orders: bad.reduce((a, l) => a + l.n, 0), gmv: bad.reduce((a, l) => a + l.gmv, 0) } } : {}) };
}

/** Sổ đơn chỉ tới ngày `until`. File tổng tháng không có ngày nên giữ nguyên. Gọi trước khi ghép lượt nhấp. */
export function cutBook(book: AffBook, until: string | null | undefined): AffBook {
  return !until || !book.lines || until >= book.to ? book : bookFromOrders(book.lines.filter((l) => l.d <= until), book.from, until);
}

/** File KOL Shopee không tách đơn hủy: `void` = 0 ở đây nghĩa là KHÔNG BIẾT, màn hình không được hiện nó. */
export function bookFromKol(rows: Row[], from: string, to: string): AffBook {
  const creators = readShopeeKol(rows).map(({ commission, ...k }): AffCreator => ({ ...zero(), ...k, kept: k.gmv, due: commission })).sort((a, b) => b.gmv - a.gmv || (b.clicks ?? 0) - (a.clicks ?? 0));
  const sum = creators.reduce((a, c) => { for (const k of Object.keys(a) as (keyof AffSum)[]) a[k] += c[k]; return a; }, zero());
  return { from, to, sum, creators, lines: null };
}

/** Ghép lượt xem, lượt nhấp của file creator vào sổ đơn. GMV và đơn vẫn của file đơn; người chưa có đơn được thêm với số 0. */
export function withTraffic(book: AffBook, list: Creator[], trafficTo: string): AffBook {
  const by = new Map(list.map((c) => [cleanHandle(c.name), c])), seen = new Set(book.creators.map((c) => cleanHandle(c.who)));
  const of = ({ views, impressions, clicks, videos, lives }: Creator) => ({ views, impressions, clicks, videos, lives });
  const sold = book.creators.map((c): AffCreator => { const t = by.get(cleanHandle(c.who)); return t ? { ...c, ...of(t) } : c; });
  const rest = list.filter((c) => !seen.has(cleanHandle(c.name))).map((c): AffCreator => ({ ...zero(), who: c.name, ...of(c), ...(c.orders > 0 || c.gmv > 0 ? { unmatched: { orders: c.orders, gmv: c.gmv } } : {}) })).sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0));
  return { ...book, creators: [...sold, ...rest], trafficTo };
}
/** File KOL Shopee gọi mạng CreatorX là "Affiliate Network", file đơn ghi tên thật (Franklin T10, T11: khớp cả tiền lẫn số đơn). */
const KOL_ALIAS: Record<string, string> = { "Affiliate Network": "creatorxmedianetwork" };
/** Ghép lượt nhấp, khách mới của file KOL vào sổ đơn Shopee. GMV, đơn, hoa hồng vẫn của file đơn; KOL chưa ra đơn được thêm với số 0. */
export function withKolTraffic(book: AffBook, kol: AffBook): AffBook {
  const id = (c: AffCreator) => c.account ?? c.who, by = new Map(kol.creators.map((c) => [KOL_ALIAS[id(c)] ?? id(c), c])), seen = new Set(book.creators.map(id));
  const sold = book.creators.map((c): AffCreator => { const k = by.get(id(c)); return k ? { ...c, clicks: k.clicks, newBuyers: k.newBuyers } : c; });
  const rest = [...by].filter(([k]) => !seen.has(k)).map(([, c]): AffCreator => ({ ...zero(), who: c.who, account: c.account, clicks: c.clicks, newBuyers: c.newBuyers, ...(c.orders > 0 || c.gmv > 0 ? { unmatched: { orders: c.orders, gmv: c.gmv } } : {}) }));
  return { ...book, creators: [...sold, ...rest], trafficTo: kol.to };
}
/** Dưới chừng này lượt nhấp thì chưa có đơn là bình thường. */
export const MIN_CLICKS = 50;
/** Khách có nhấp vào hàng mà chưa ai mua. Có đơn ở một trong hai file là đã ra đơn. */
export const clicksNoOrder = (b: AffBook): AffCreator[] => b.creators.filter((c) => c.orders === 0 && !c.unmatched && (c.clicks ?? 0) >= MIN_CLICKS).sort((x, y) => (y.clicks ?? 0) - (x.clicks ?? 0));

const dayNo = (d: string): number => Number(d.slice(8));
/** Tháng trước để so. Tháng đang chạy thì cắt tháng trước ở cùng ngày; file tổng tháng không cắt được, hai tháng khác loại file ⇒ null. */
export function comparable(prev: AffBook | null, cur: AffBook, curFull: boolean): AffBook | null {
  if (!prev) return null;
  // File đơn gồm cả đơn hủy, file KOL thì không: một tháng file này, một tháng file kia là so nhầm.
  if (!prev.lines !== !cur.lines) return null;
  if (curFull) return prev;
  if (!prev.lines) return null;
  const to = dayNo(cur.to) < dayNo(prev.to) ? `${prev.to.slice(0, 8)}${cur.to.slice(8)}` : prev.to;
  return bookFromOrders(prev.lines.filter((l) => l.d <= to), prev.from, to);
}
