import { cleanHandle } from "../orders/orderView";
import { bookFromOrders, type AffBook, type AffCreator, type AffLine, type AffSum } from "./affiliateBook";

// Creator nào do YFB book (28/12/2026). File đơn TikTok không ghi campaign hay đối tác nên không tự biết được: người dùng đánh dấu creator một lần
// (dán chữ bất kỳ, tick tay, hoặc theo gợi ý), mọi tháng dùng chung. Đánh dấu theo video đứng trên đánh dấu theo creator.

export interface AffMark {
  kind: "creator" | "content";
  /** Tài khoản creator (chữ thường, không @), hoặc mã video, mã buổi live. */
  key: string;
  yfb: boolean;
  /** Chỉ creator: đơn từ ngày này mới tính cho YFB. Trống = mọi đơn. */
  from?: string;
}
export type AffSide = "yfb" | "rest";

export const creatorKey = (c: { who: string; account?: string }): string => cleanHandle(c.account ?? c.who);
const markOf = (marks: AffMark[], kind: AffMark["kind"]): Map<string, AffMark> => new Map(marks.filter((m) => m.kind === kind).map((m) => [m.key, m]));
export const creatorMark = (marks: AffMark[], c: { who: string; account?: string }): AffMark | undefined => markOf(marks, "creator").get(creatorKey(c));

/** Một đơn, một video hay một buổi live có phải của YFB không. `d` = ngày đặt đơn, hoặc ngày đăng. */
export function yfbTest(marks: AffMark[]): (x: { who: string; cid?: string; d?: string }) => boolean {
  const creators = markOf(marks, "creator"), contents = markOf(marks, "content");
  return ({ who, cid, d }) => {
    const one = cid ? contents.get(cid) : undefined;
    if (one) return one.yfb;
    const c = creators.get(cleanHandle(who));
    return !!c?.yfb && (!c.from || !d || d >= c.from);
  };
}

/** Sổ chỉ gồm phần của YFB, hoặc phần còn lại. Lượt xem, lượt nhấp là số của cả creator nên chỉ đi theo bên mà creator thuộc về. */
export function pickBook(book: AffBook, marks: AffMark[], side: AffSide): AffBook {
  const mine = yfbTest(marks), on = (x: Parameters<typeof mine>[0]) => mine(x) === (side === "yfb");
  const home = (c: AffCreator) => on({ who: creatorKey(c) });
  if (!book.lines) {
    const creators = book.creators.filter(home), sum = Object.fromEntries((Object.keys(book.sum) as (keyof AffSum)[]).map((k) => [k, creators.reduce((a, c) => a + c[k], 0)])) as unknown as AffSum;
    return { ...book, creators, sum };
  }
  const cut = bookFromOrders(book.lines.filter((l) => on(l)), book.from, book.to), was = new Map(book.creators.map((c) => [creatorKey(c), c])), sold = new Set(cut.creators.map(creatorKey));
  const creators = cut.creators.map((c): AffCreator => {
    const o = was.get(creatorKey(c));
    return o && home(o) ? { ...c, clicks: o.clicks, newBuyers: o.newBuyers, views: o.views, impressions: o.impressions, videos: o.videos, lives: o.lives } : c;
  });
  return { ...cut, creators: [...creators, ...book.creators.filter((c) => c.orders === 0 && home(c) && !sold.has(creatorKey(c)))], trafficTo: book.trafficTo };
}

/** Video, buổi live của bên đang xem. Nội dung có đơn thì theo đơn, chưa có đơn thì theo đánh dấu. */
export function pickContents<T extends { id: string; who: string; at: string }>(list: T[], all: AffLine[], marks: AffMark[], side: AffSide): T[] {
  const mine = yfbTest(marks), has = new Map<string, boolean>();
  for (const l of all) if (l.cid) has.set(l.cid, !!has.get(l.cid) || mine(l) === (side === "yfb"));
  return list.filter((c) => has.get(c.id) ?? mine({ who: c.who, cid: c.id, d: c.at.slice(0, 10) || undefined }) === (side === "yfb"));
}

export interface YfbHint { key: string; gmv: number; /** Chiến dịch mục tiêu của Shopee. */ target?: boolean; /** % hoa hồng của người này và mức đa số creator nhận, trên cùng một sản phẩm. */ rate?: number; common?: number; product?: string }
const RATE_GAP = 1;
/**
 * Gợi ý creator có thỏa thuận riêng: hoa hồng cao hơn mức đa số creator nhận trên CÙNG sản phẩm từ 1 điểm %, và chỉ thiểu số được mức đó.
 * Kiểm trên file thật (28/12): FUJIWA T12 ra đúng một người (12%, 16 người khác 8%), Franklin TikTok T12 ra đúng một người (15%, vợt mọi người 3%), cả hai có trong danh sách booking của YFB.
 * `byRate` = false cho Shopee: 5% và 2,5% ở đó là đơn trực tiếp và gián tiếp, không phải thỏa thuận riêng; Shopee chỉ xét loại chiến dịch.
 * Quảng cáo ngoài TikTok có mức riêng (thường bằng nửa) nên không xét. Đây chỉ là gợi ý: hoa hồng riêng cũng có thể do shop tự mời.
 */
export function suggestYfb(lines: AffLine[], marks: AffMark[], byRate: boolean): YfbHint[] {
  const known = markOf(marks, "creator"), out = new Map<string, YfbHint>(), gmv = new Map<string, number>(), products = new Map<string, Map<string, number[]>>();
  for (const l of lines) {
    const who = cleanHandle(l.who);
    gmv.set(who, (gmv.get(who) ?? 0) + l.gmv);
    if (l.target) out.set(who, { key: who, gmv: 0, target: true });
    if (!byRate || l.ch === "external" || l.gmv <= 0 || l.est <= 0) continue;
    const p = products.get(l.pid) ?? new Map<string, number[]>();
    p.set(who, [...(p.get(who) ?? []), l.est / l.gmv]);
    products.set(l.pid, p);
  }
  const name = new Map(lines.map((l) => [l.pid, l.product]));
  for (const [pid, p] of products) {
    // Mức của mỗi người, làm tròn 0,5 điểm. Một dòng có thể lẫn đơn quảng cáo (hoa hồng thấp hơn) nên lấy mức CAO NHẤT gặp từ hai dòng trở lên;
    // một đơn được sàn giảm nhiều có thể ra 42% nên mức chỉ gặp một lần không tính là thỏa thuận riêng.
    const count = new Map<number, number>(), sure = new Set<string>();
    const mid = new Map([...p].map(([who, r]) => {
      const seen = new Map<number, number>();
      for (const x of r) { const k = Math.round(x * 200) / 2; seen.set(k, (seen.get(k) ?? 0) + 1); }
      const twice = [...seen].filter(([, c]) => c > 1).map(([k]) => k);
      if (twice.length) sure.add(who);
      return [who, Math.max(...(twice.length ? twice : seen.keys()))] as const;
    }));
    for (const r of mid.values()) count.set(r, (count.get(r) ?? 0) + 1);
    const [common, users] = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    for (const [who, rate] of mid) {
      const peers = [...mid.values()].filter((r) => r >= rate - 0.5).length, o = out.get(who);
      if (users < 2 || !sure.has(who) || rate < common + RATE_GAP || peers * 2 > users) continue;
      if (!o || (!o.target && rate - common > o.rate! - o.common!)) out.set(who, { key: who, gmv: 0, rate, common, product: name.get(pid) });
    }
  }
  return [...out.values()].filter((h) => !known.has(h.key)).map((h) => ({ ...h, gmv: gmv.get(h.key) ?? 0 })).sort((a, b) => b.gmv - a.gmv);
}

export interface NameScan {
  /** Creator app đã biết, chắc là đúng: trùng tài khoản. */
  exact: string[];
  /** Chỉ trùng tên hiển thị (Shopee): người khác có thể cùng tên. */
  maybe: string[];
  /** Tài khoản có @ hoặc link TikTok mà app chưa thấy đơn. */
  fresh: string[];
}
const HANDLE = "[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])";
/** Dò tài khoản creator trong chữ bất kỳ: bảng, tin nhắn, link. Tên trần (không @) chỉ nhận khi app đã biết tài khoản đó. */
export function scanNames(text: string, creators: { who: string; account?: string }[]): NameScan {
  const t = text.normalize("NFC").toLowerCase(), tokens = new Set((t.match(/[\p{L}\p{N}._]+/gu) ?? []).map((x) => x.replace(/^\.+|\.+$/g, "")));
  const at = new Set([...t.matchAll(new RegExp(`(?<![\\p{L}\\p{N}._])@(${HANDLE})(?![\\p{L}\\p{N}_])`, "gu"))].map((m) => m[1]));
  const words = ` ${(t.match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
  const exact: string[] = [], maybe: string[] = [], known = new Set<string>();
  for (const c of creators) {
    const k = creatorKey(c);
    if (!k || known.has(k)) continue;
    known.add(k);
    // Tên quá ngắn hoặc toàn số dễ trùng với chữ thường, số điện thoại: phải có @.
    if (at.has(k) || (k.length >= 4 && !/^\d+$/.test(k) && tokens.has(k))) exact.push(k);
    else if (c.account) {
      const shown = (c.who.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
      if (shown.includes(" ") && words.includes(` ${shown} `)) maybe.push(k);
    }
  }
  return { exact, maybe, fresh: [...at].filter((k) => !known.has(k)) };
}

/** Thêm hoặc thay các đánh dấu cùng khóa. */
export const mergeMarks = (old: AffMark[], add: AffMark[]): AffMark[] => {
  const id = (m: AffMark) => `${m.kind}|${m.key}`, m = new Map(old.map((x) => [id(x), x]));
  for (const x of add) m.set(id(x), x);
  return [...m.values()];
};
