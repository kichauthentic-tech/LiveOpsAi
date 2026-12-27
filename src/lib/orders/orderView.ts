import type { LiveSession } from "../../types";
import { addDays } from "../dateUtils";
import { hasLiveEvidence } from "../sessionStatus";
import type { CancelBy, CancelLag, CancelWhy } from "./orderFile";

// Đọc dòng số đếm của file đơn (orderFile.ts) thành sổ đơn của kỳ, và các phép tính: khung giờ theo kênh, có live / không live, đơn hủy, giá
// khách thực trả. Report Tháng (bản chụp) và Analytics dùng chung. Thuần, không gọi DB.

export type OrderChannel = "live" | "affLive" | "video" | "affVideo" | "card" | "other" | "all";
/** Thứ tự cố định trên mọi hình. "all" = sàn không ghi kênh ở từng đơn (Shopee). */
export const ORDER_CHANNELS: OrderChannel[] = ["live", "affLive", "card", "video", "affVideo", "other"];

export interface OrderCancel { ch: OrderChannel; by: CancelBy; why: CancelWhy; lag: CancelLag; shipped: boolean; n: number; back: number; value: number }
export interface OrderBook {
  /** Kỳ file phủ. */
  from: string;
  to: string;
  returned: number;
  /** [ngày, giờ, kênh, đơn đặt, trong đó đã hủy] */
  cells: [string, number, OrderChannel, number, number][];
  /** Đơn giữ lại (không hủy, không trả): [ngày, kênh, đơn, giá niêm yết, sàn giảm, phí ship khách trả, khách trả] */
  prices: [string, OrderChannel, number, number, number, number, number][];
  sizes: [OrderChannel, number, number][];
  cancels: OrderCancel[];
  /** Giờ bấm hủy, 24 số. null = sàn không ghi giờ hủy. */
  cancelHours: number[] | null;
  pay: { cod: [number, number]; other: [number, number] };
  items: { name: string; n: number; x: number }[];
  creators: { name: string; n: number; live: number }[];
  fees: { name: string; amount: number }[];
  /** Doanh thu mà các khoản phí trên tính trên đó. null = chưa có file phí. */
  feeBase: { sales: number; orders: number } | null;
  /** Phút live của shop: [ngày, giờ, phút], từ Sổ Ca. */
  live: [string, number, number][];
}

type Row = Record<string, unknown>;
const N = (v: unknown): number => Number(v) || 0;
const S = (v: unknown): string => String(v ?? "");
export const cleanHandle = (h: string | null | undefined): string => (h ?? "").trim().toLowerCase().replace(/^@/, "");

/** Kênh của một dòng: creator là tài khoản shop hay người khác. Đơn video không ghi creator là video của shop. */
function channelOf(ch: string, who: string, own: Set<string>): OrderChannel {
  if (!ch) return "all";
  const mine = !who || own.has(who);
  if (ch === "live") return mine ? "live" : "affLive";
  if (ch === "video") return mine ? "video" : "affVideo";
  return ch === "card" ? "card" : "other";
}
/** Tài khoản của shop: theo Sổ Ca; ca chưa ghi tài khoản thì lấy tài khoản có nhiều đơn livestream nhất. */
export function ownHandles(rows: Row[], fromSessions: (string | null | undefined)[]): Set<string> {
  const known = new Set(fromSessions.map(cleanHandle).filter(Boolean));
  const cr = rows.filter((r) => r.t === "creator").sort((a, b) => N(b.live) - N(a.live));
  if (cr.some((r) => known.has(S(r.name)))) return known;
  return new Set(cr.length && N(cr[0].live) > 0 ? [S(cr[0].name)] : []);
}

export interface OrderFile { rows: Row[]; from: string; to: string; feeRows?: Row[] }

export function readOrderBook(f: OrderFile, handles: (string | null | undefined)[], live: OrderBook["live"]): OrderBook {
  const own = ownHandles(f.rows, handles);
  const of = (t: string) => f.rows.filter((r) => r.t === t);
  const ch = (r: Row) => channelOf(S(r.ch), S(r.who), own);
  // Nhiều tài khoản cùng rơi vào một kênh ⇒ cộng lại.
  const group = <T extends unknown[]>(rows: T[], keys: number): T[] => {
    const m = new Map<string, unknown[]>();
    for (const r of rows) {
      const k = JSON.stringify(r.slice(0, keys)), o = m.get(k);
      if (o) for (let i = keys; i < r.length; i++) o[i] = (o[i] as number) + (r[i] as number); else m.set(k, [...r]);
    }
    return [...m.values()] as T[];
  };
  const hours = of("cancelHour");
  const pay = (cod: boolean): [number, number] => { const r = of("pay").find((x) => !!x.cod === cod); return [N(r?.n), N(r?.x)]; };
  const fees = (f.feeRows ?? f.rows).filter((r) => r.t === "fee").map((r) => ({ name: S(r.name), amount: N(r.amount) }));
  const base = f.feeRows?.find((r) => r.t === "base");
  const prices = group(of("price").map((r): OrderBook["prices"][number] => [S(r.d), ch(r), N(r.n), N(r.list), N(r.plat), N(r.ship), N(r.paid)]), 2);
  return {
    from: f.from, to: f.to, returned: N(of("total")[0]?.returned),
    cells: group(of("cell").map((r): OrderBook["cells"][number] => [S(r.d), N(r.h), ch(r), N(r.n), N(r.x)]), 3),
    prices, sizes: group(of("size").map((r): OrderBook["sizes"][number] => [ch(r), N(r.from), N(r.n)]), 2),
    cancels: of("cancel").map((r) => ({ ch: ch(r), by: S(r.by) as CancelBy, why: S(r.why) as CancelWhy, lag: S(r.lag) as CancelLag, shipped: !!r.shipped, n: N(r.n), back: N(r.back), value: N(r.value) })),
    cancelHours: hours.length ? Array.from({ length: 24 }, (_, h) => N(hours.find((r) => N(r.h) === h)?.n)) : null,
    pay: { cod: pay(true), other: pay(false) },
    items: of("item").map((r) => ({ name: S(r.name), n: N(r.n), x: N(r.x) })),
    creators: of("creator").filter((r) => !own.has(S(r.name))).map((r) => ({ name: S(r.name), n: N(r.n), live: N(r.live) })),
    fees, feeBase: base ? { sales: N(base.sales), orders: N(base.orders) } : fees.length ? { sales: prices.reduce((a, p) => a + p[6] - p[5] + p[4], 0), orders: prices.reduce((a, p) => a + p[2], 0) } : null,
    live
  };
}

/** Ghép sổ của nhiều tháng (Toàn Cảnh 3 tháng). */
export function mergeBooks(books: OrderBook[]): OrderBook | null {
  if (books.length < 2) return books[0] ?? null;
  const bs = [...books].sort((a, b) => a.from.localeCompare(b.from));
  const named = <T extends { name: string }>(xs: T[], add: (a: T, b: T) => void): T[] => { const m = new Map<string, T>(); for (const x of xs) { const o = m.get(x.name); if (o) add(o, x); else m.set(x.name, { ...x }); } return [...m.values()]; };
  const hs = bs.map((b) => b.cancelHours).filter((h): h is number[] => !!h), fb = bs.map((b) => b.feeBase).filter((x): x is NonNullable<OrderBook["feeBase"]> => !!x);
  const pair = (k: "cod" | "other"): [number, number] => [bs.reduce((a, b) => a + b.pay[k][0], 0), bs.reduce((a, b) => a + b.pay[k][1], 0)];
  return {
    from: bs[0].from, to: bs[bs.length - 1].to, returned: bs.reduce((a, b) => a + b.returned, 0),
    cells: bs.flatMap((b) => b.cells), prices: bs.flatMap((b) => b.prices), sizes: bs.flatMap((b) => b.sizes), cancels: bs.flatMap((b) => b.cancels),
    cancelHours: hs.length ? Array.from({ length: 24 }, (_, i) => hs.reduce((a, h) => a + h[i], 0)) : null,
    pay: { cod: pair("cod"), other: pair("other") },
    items: named(bs.flatMap((b) => b.items), (a, b) => { a.n += b.n; a.x += b.x; }), creators: named(bs.flatMap((b) => b.creators), (a, b) => { a.n += b.n; a.live += b.live; }),
    fees: named(bs.flatMap((b) => b.fees), (a, b) => { a.amount += b.amount; }), feeBase: fb.length ? { sales: fb.reduce((a, b) => a + b.sales, 0), orders: fb.reduce((a, b) => a + b.orders, 0) } : null,
    live: bs.flatMap((b) => b.live)
  };
}

// ---------- phút live theo giờ ----------

const minutes = (hm: string): number => { const m = hm.match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : NaN; };
/** "2026-12-12T21:04:00+07:00" hoặc UTC → [ngày, phút trong ngày] giờ Việt Nam. */
function vnMinute(iso: string): [string, number] | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const v = new Date(t + 7 * 3_600_000).toISOString();
  return [v.slice(0, 10), minutes(v.slice(11, 16))];
}
type LiveInput = Pick<LiveSession, "date" | "startTime" | "endTime" | "actualStartAt" | "actualEndAt" | "status">;
/** Mỗi giờ trong ngày có bao nhiêu phút shop đang live. Giờ thật nếu có, không thì giờ lịch; hai ca chồng nhau không tính hai lần. */
export function liveMinutes(sessions: LiveSession[], from: string, to: string): OrderBook["live"] {
  const on = new Map<string, Set<number>>();
  const mark = (date: string, a: number, b: number) => {
    for (let m = a; m < b; m++) {
      const d = m >= 1440 ? addDays(date, Math.floor(m / 1440)) : date;
      const k = `${d}|${Math.floor((m % 1440) / 60)}`;
      (on.get(k) ?? on.set(k, new Set()).get(k)!).add(m % 60);
    }
  };
  for (const s of sessions as (LiveSession & LiveInput)[]) {
    if (s.status === "Cancelled" || s.status === "Upcoming" || !hasLiveEvidence(s)) continue;
    const a = s.actualStartAt ? vnMinute(s.actualStartAt) : null, z = s.actualEndAt ? vnMinute(s.actualEndAt) : null;
    if (a && z && s.actualEndAt! > s.actualStartAt!) {
      const span = (Date.parse(s.actualEndAt!) - Date.parse(s.actualStartAt!)) / 60_000;
      if (span <= 16 * 60) { mark(a[0], a[1], a[1] + Math.round(span)); continue; }
    }
    const b = minutes(s.startTime), e = minutes(s.endTime);
    if (Number.isFinite(b) && Number.isFinite(e)) mark(s.date, b, e > b ? e : e + 1440);
  }
  return [...on].map(([k, v]): OrderBook["live"][number] => { const [d, h] = k.split("|"); return [d, +h, v.size]; }).filter(([d]) => d >= from && d <= to).sort((x, y) => x[0].localeCompare(y[0]) || x[1] - y[1]);
}

// ---------- phép tính ----------

const zeros = (): number[] => Array.from({ length: 24 }, () => 0);
export const daysOf = (b: Pick<OrderBook, "from" | "to">): string[] => { const out: string[] = []; for (let d = b.from; d <= b.to; d = addDays(d, 1)) out.push(d); return out; };
const sum = (v: number[]): number => v.reduce((a, x) => a + x, 0);

/** Dưới chừng này đơn thì không gọi là "thói quen". */
export const FEW_ORDERS = 30;
export interface Peak { from: number; to: number; share: number }
/** Ba giờ liền nhau nhiều đơn nhất. */
export function peakOf(hours: number[]): Peak | null {
  const all = sum(hours);
  if (all < FEW_ORDERS) return null;
  let best = 0;
  for (let h = 1; h <= 21; h++) if (sum(hours.slice(h, h + 3)) > sum(hours.slice(best, best + 3))) best = h;
  return { from: best, to: best + 3, share: (sum(hours.slice(best, best + 3)) / all) * 100 };
}

export interface ChannelHours { ch: OrderChannel; hours: number[]; n: number; x: number; peak: Peak | null }
export function hoursByChannel(b: OrderBook): ChannelHours[] {
  const m = new Map<OrderChannel, { hours: number[]; x: number }>();
  for (const [, h, ch, n, x] of b.cells) { const o = m.get(ch) ?? { hours: zeros(), x: 0 }; o.hours[h] += n; o.x += x; m.set(ch, o); }
  return [...ORDER_CHANNELS, "all" as const].filter((c) => m.has(c)).map((ch) => { const o = m.get(ch)!; return { ch, hours: o.hours, n: sum(o.hours), x: o.x, peak: peakOf(o.hours) }; });
}
export function allHours(b: OrderBook): ChannelHours {
  const hours = zeros();
  let x = 0;
  for (const c of b.cells) { hours[c[1]] += c[3]; x += c[4]; }
  return { ch: "all", hours, n: sum(hours), x, peak: peakOf(hours) };
}
/** Phút live trung bình mỗi ngày của từng giờ. */
export function liveByHour(b: OrderBook): number[] {
  const out = zeros(), n = daysOf(b).length;
  for (const [, h, m] of b.live) out[h] += m / n;
  return out;
}

/** Đơn trung bình một ngày theo thứ (0 = thứ hai) × khung hai giờ, chỉ ngày thường. `ch` = null thì mọi kênh. */
/** Ngày thường mà đơn gấp từ 3 lần ngày ở giữa: bỏ khỏi các phép trung bình theo thứ, không thì một ngày bùng đơn làm cả "Thứ bảy" đông nhất. */
export function spikeDays(b: OrderBook, isCamp: (d: string) => boolean): string[] {
  const n = new Map(daysOf(b).filter((d) => !isCamp(d)).map((d) => [d, 0]));
  for (const [d, , , k] of b.cells) if (n.has(d)) n.set(d, n.get(d)! + k);
  if (n.size < 7) return [];
  const mid = [...n.values()].sort((x, y) => x - y)[n.size >> 1];
  return [...n].filter(([, k]) => k >= SPIKE_MIN && k >= mid * 3).map(([d]) => d);
}
const SPIKE_MIN = 10;

export function weekGrid(b: OrderBook, ch: OrderChannel | null, isCamp: (d: string) => boolean): { grid: number[][]; perDay: number[]; count: number[]; n: number } {
  const wd = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  const count = Array.from({ length: 7 }, () => 0), grid = Array.from({ length: 7 }, () => Array.from({ length: 12 }, () => 0));
  for (const d of daysOf(b)) if (!isCamp(d)) count[wd(d)]++;
  let total = 0;
  for (const [d, h, c, n] of b.cells) if (!isCamp(d) && (!ch || c === ch)) { grid[wd(d)][Math.floor(h / 2)] += n; total += n; }
  const avg = grid.map((r, i) => r.map((v) => (count[i] ? v / count[i] : 0)));
  return { grid: avg, perDay: avg.map(sum), count, n: total };
}

/** Đơn Seller LIVE trên mỗi giờ shop live, theo giờ trong ngày. null = giờ đó live chưa tới 5 giờ cả kỳ, chưa đủ để nói. */
export function ordersPerLiveHour(b: OrderBook): (number | null)[] | null {
  if (!b.live.length || !b.cells.some((c) => c[2] === "live")) return null;
  const mins = zeros(), n = zeros(), on = new Set(b.live.map(([d, h]) => `${d}|${h}`));
  for (const [, h, m] of b.live) mins[h] += m;
  for (const [d, h, ch, k] of b.cells) if (ch === "live" && on.has(`${d}|${h}`)) n[h] += k;
  const out = mins.map((m, h) => (m >= 300 ? n[h] / (m / 60) : null));
  return out.some((v) => v != null) ? out : null;
}

export interface LiveEffect {
  /** Đơn mỗi giờ khi shop đang live / không live, chỉ so những khung giờ có cả hai, ngày thường. */
  on: number;
  off: number;
  /** Như trên, bỏ đơn từ livestream của shop: live có kéo thêm đơn cho kênh khác không. null = sàn không ghi kênh. */
  others: { on: number; off: number } | null;
  onHours: number;
  offHours: number;
  /** % đơn cả kỳ đặt vào giờ shop đang live. */
  share: number;
}
/**
 * Có live thì khách đặt nhiều hơn bao nhiêu. So trong CÙNG khung giờ (21h có live với 21h không live) và bỏ ngày campaign, nếu không thì chỉ là
 * tối đông hơn sáng. Giờ có từ 30 phút live trở lên là "đang live".
 */
export function liveEffect(b: OrderBook, isCamp: (d: string) => boolean): LiveEffect | null {
  if (!b.live.length) return null;
  const live = new Set(b.live.filter(([, , m]) => m >= 30).map(([d, h]) => `${d}|${h}`));
  const at = new Map<string, number>(), atOther = new Map<string, number>(), hasChannel = b.cells.some((c) => c[2] === "live");
  let inLive = 0, all = 0;
  for (const [d, h, ch, n] of b.cells) { const k = `${d}|${h}`; at.set(k, (at.get(k) ?? 0) + n); if (ch !== "live") atOther.set(k, (atOther.get(k) ?? 0) + n); all += n; if (live.has(k)) inLive += n; }
  const days = daysOf(b).filter((d) => !isCamp(d));
  let on = 0, off = 0, on2 = 0, off2 = 0, w = 0, onHours = 0, offHours = 0;
  for (let h = 0; h < 24; h++) {
    const a = days.filter((d) => live.has(`${d}|${h}`)), z = days.filter((d) => !live.has(`${d}|${h}`));
    if (a.length < 2 || z.length < 2) continue;
    const mean = (ds: string[], m: Map<string, number>) => ds.reduce((t, d) => t + (m.get(`${d}|${h}`) ?? 0), 0) / ds.length;
    on += mean(a, at) * a.length; off += mean(z, at) * a.length; on2 += mean(a, atOther) * a.length; off2 += mean(z, atOther) * a.length; w += a.length;
    onHours += a.length; offHours += z.length;
  }
  return w >= 10 && offHours >= 10 && all > 0 ? { on: on / w, off: off / w, others: hasChannel ? { on: on2 / w, off: off2 / w } : null, onHours, offHours, share: (inLive / all) * 100 } : null;
}

export interface DayKind { ch: OrderChannel; normal: number; camp: number }
/** Đơn mỗi ngày: ngày thường (trừ `skip`, ngày đơn tăng vọt) so với ngày campaign, theo kênh. null = kỳ không có đủ hai loại ngày. */
export function campSplit(b: OrderBook, isCamp: (d: string) => boolean, skip: string[] = []): { rows: DayKind[]; campDays: number; normalDays: number; campPeak: Peak | null; normalPeak: Peak | null } | null {
  const out = new Set(skip), days = daysOf(b).filter((d) => !out.has(d)), campDays = days.filter(isCamp).length, normalDays = days.length - campDays;
  if (campDays < 1 || normalDays < 3) return null;
  const m = new Map<OrderChannel, [number, number]>(), hs = [zeros(), zeros()];
  for (const [d, h, ch, n] of b.cells) { if (out.has(d)) continue; const i = isCamp(d) ? 1 : 0, o = m.get(ch) ?? [0, 0]; o[i] += n; m.set(ch, o); hs[i][h] += n; }
  return { rows: [...ORDER_CHANNELS, "all" as const].filter((c) => m.has(c)).map((ch) => ({ ch, normal: m.get(ch)![0] / normalDays, camp: m.get(ch)![1] / campDays })), campDays, normalDays, normalPeak: peakOf(hs[0]), campPeak: peakOf(hs[1]) };
}

export interface PriceView { n: number; list: number; shop: number; plat: number; ship: number; paid: number }
const priceOf = (rows: OrderBook["prices"]): PriceView | null => {
  const n = rows.reduce((a, r) => a + r[2], 0);
  if (!n) return null;
  const avg = (i: 3 | 4 | 5 | 6) => rows.reduce((a, r) => a + r[i], 0) / n;
  const [list, plat, ship, paid] = [avg(3), avg(4), avg(5), avg(6)];
  // Phần shop giảm = phần còn lại, nên các bậc luôn cộng đúng ra số khách trả.
  return { n, list, plat, ship, paid, shop: list + ship - plat - paid };
};
export const priceAll = (b: OrderBook): PriceView | null => priceOf(b.prices);
export const priceByChannel = (b: OrderBook): { ch: OrderChannel; p: PriceView }[] =>
  ORDER_CHANNELS.map((ch) => ({ ch, p: priceOf(b.prices.filter((r) => r[1] === ch)) })).filter((x): x is { ch: OrderChannel; p: PriceView } => !!x.p);
export const paidByDay = (b: OrderBook): Map<string, number> => {
  const m = new Map<string, [number, number]>();
  for (const [d, , n, , , , paid] of b.prices) { const o = m.get(d) ?? [0, 0]; o[0] += n; o[1] += paid; m.set(d, o); }
  return new Map([...m].map(([d, [n, p]]) => [d, p / n]));
};
export const sizeSplit = (b: OrderBook): { from: number; n: number }[] => {
  const m = new Map<number, number>();
  for (const [, from, n] of b.sizes) m.set(from, (m.get(from) ?? 0) + n);
  return [...m].map(([from, n]) => ({ from, n })).sort((a, c) => a.from - c.from);
};

export interface CancelView {
  n: number;
  rate: number;
  value: number;
  /** Hủy xong khách đặt lại đơn khác và giữ. */
  back: number;
  /** Đã rời kho rồi mới hủy (giao không tới). */
  shipped: number;
  reasons: { why: CancelWhy; n: number; back: number }[];
  lags: { lag: CancelLag; n: number }[] | null;
  by: Record<CancelBy, number>;
}
export function cancelView(b: OrderBook): CancelView | null {
  const all = allHours(b), n = sum(b.cancels.map((c) => c.n));
  if (!all.n) return null;
  const tally = <K extends string>(key: (c: OrderCancel) => K) => { const m = new Map<K, { n: number; back: number }>(); for (const c of b.cancels) { const o = m.get(key(c)) ?? { n: 0, back: 0 }; o.n += c.n; o.back += c.back; m.set(key(c), o); } return m; };
  const by = tally((c) => c.by), lag = tally((c) => c.lag);
  return {
    n, rate: (n / all.n) * 100, value: sum(b.cancels.map((c) => c.value)), back: sum(b.cancels.map((c) => c.back)), shipped: sum(b.cancels.filter((c) => c.shipped).map((c) => c.n)),
    reasons: [...tally((c) => c.why)].map(([why, o]) => ({ why, ...o })).sort((a, c) => (a.why === "other" ? 1 : 0) - (c.why === "other" ? 1 : 0) || c.n - a.n),
    lags: b.cancelHours ? (["1h", "1d", "3d", "more"] as const).map((l) => ({ lag: l, n: lag.get(l)?.n ?? 0 })) : null,
    by: { buyer: by.get("buyer")?.n ?? 0, system: by.get("system")?.n ?? 0, seller: by.get("seller")?.n ?? 0 }
  };
}
/** Tỷ lệ hủy theo buổi đặt: 0–6h, 6–12h, 12–18h, 18–24h. */
export function cancelByPart(b: OrderBook): { from: number; n: number; rate: number }[] {
  return [0, 6, 12, 18].map((from) => { const cs = b.cells.filter((c) => c[1] >= from && c[1] < from + 6), n = sum(cs.map((c) => c[3])); return { from, n, rate: n ? (sum(cs.map((c) => c[4])) / n) * 100 : 0 }; });
}
export const cancelByDay = (b: OrderBook): Map<string, { n: number; x: number }> => {
  const m = new Map<string, { n: number; x: number }>();
  for (const [d, , , n, x] of b.cells) { const o = m.get(d) ?? { n: 0, x: 0 }; o.n += n; o.x += x; m.set(d, o); }
  return m;
};
