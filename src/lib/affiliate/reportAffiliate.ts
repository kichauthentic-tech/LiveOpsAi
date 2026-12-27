import type { AffChannel } from "../dataraw/affiliateOrders";
import { eachDay } from "../dateUtils";
import { monthEndIso } from "../refundStatus";
import { AFF_CHANNELS, byProduct, clicksNoOrder, type AffBook } from "./affiliateBook";

// Phần Affiliate của Report Tháng (27/12/2026): bản tóm tắt để nằm trong bản chụp, một tháng × một sàn.
// KHÔNG mang hoa hồng: brand đọc được bản chụp, hoa hồng chỉ xem ở màn Affiliate (cùng luật với phí sàn ở trang Đơn hàng).

export interface AffSeller { who: string; gmv: number; void: number; orders: number; main?: AffChannel; clicks?: number; views?: number; newBuyers?: number }
/** Một ngày × một kênh. */
export interface AffCell { d: string; ch: AffChannel; gmv: number; void: number; orders: number; voidOrders: number }
export interface ReportAffMonth {
  from: string; to: string;
  /** null = sàn chỉ có file tổng tháng: không biết ngày, kênh, đơn hủy. */
  cells: AffCell[] | null;
  gmv: number; orders: number;
  /** Ngày có đơn đầu tiên của từng người, để đếm số người có đơn tới một ngày bất kỳ. null = file tổng tháng. */
  firstDays: string[] | null;
  sellers: number;
  top: AffSeller[];
  products: { name: string; gmv: number; void: number; items: number }[];
  /** Có khách nhấp mà chưa ra đơn. */
  idle: { count: number; top: { who: string; clicks: number; views?: number }[] };
  clicks: number | null;
  newBuyers: number | null;
  /** Lượt xem, lượt nhấp tính đến ngày này. */
  trafficTo?: string;
}

const TOP = 10, TOP_PRODUCTS = 8, TOP_IDLE = 8;

export function reportAffMonth(b: AffBook): ReportAffMonth {
  const cells = new Map<string, AffCell>(), first = new Map<string, string>();
  for (const l of b.lines ?? []) {
    const k = `${l.d}|${l.ch}`, c = cells.get(k) ?? { d: l.d, ch: l.ch, gmv: 0, void: 0, orders: 0, voidOrders: 0 }, gone = l.st === "void";
    c.gmv += l.gmv; c.orders += l.n; if (gone) { c.void += l.gmv; c.voidOrders += l.n; }
    cells.set(k, c);
    if (l.n > 0 && l.d < (first.get(l.who) ?? "9")) first.set(l.who, l.d);
  }
  const idle = clicksNoOrder(b), sold = b.creators.filter((c) => c.orders > 0), known = !b.lines || !!b.trafficTo;
  const total = (k: "clicks" | "newBuyers") => b.creators.reduce((a, c) => a + (c[k] ?? 0), 0);
  return {
    from: b.from, to: b.to, cells: b.lines ? [...cells.values()].sort((x, y) => x.d.localeCompare(y.d)) : null, gmv: b.sum.gmv, orders: b.sum.orders,
    firstDays: b.lines ? [...first.values()].sort() : null, sellers: sold.length,
    top: sold.slice(0, TOP).map((c) => ({ who: c.who, gmv: c.gmv, void: c.void, orders: c.orders, ...(c.main ? { main: c.main } : {}), ...(c.clicks != null ? { clicks: c.clicks } : {}), ...(c.views != null ? { views: c.views } : {}), ...(c.newBuyers != null ? { newBuyers: c.newBuyers } : {}) })),
    products: b.lines ? byProduct(b.lines).slice(0, TOP_PRODUCTS).map((p) => ({ name: p.name, gmv: p.s.gmv, void: p.s.void, items: p.s.items })) : [],
    idle: { count: idle.length, top: idle.slice(0, TOP_IDLE).map((c) => ({ who: c.who, clicks: c.clicks ?? 0, ...(c.views != null ? { views: c.views } : {}) })) },
    clicks: known ? total("clicks") : null, newBuyers: b.lines ? null : total("newBuyers"), ...(b.trafficTo ? { trafficTo: b.trafficTo } : {})
  };
}

export interface AffTotals { gmv: number; orders: number; void: number | null; sellers: number; clicks: number | null; newBuyers: number | null }
/** `until`: chỉ tính tới ngày này (cần file có ngày). Lượt nhấp, khách mới là tổng cả kỳ của file nên không cắt được. */
export function affTotals(m: ReportAffMonth, until = m.to): AffTotals {
  const whole = until >= m.to;
  if (!m.cells) return { gmv: m.gmv, orders: m.orders, void: null, sellers: m.sellers, clicks: m.clicks, newBuyers: m.newBuyers };
  const xs = m.cells.filter((c) => c.d <= until), sum = (k: "gmv" | "orders" | "void") => xs.reduce((a, c) => a + c[k], 0);
  return { gmv: sum("gmv"), orders: sum("orders"), void: sum("void"), sellers: m.firstDays!.filter((d) => d <= until).length, clicks: whole ? m.clicks : null, newBuyers: null };
}

/** Tháng trước để so. Tháng đang chạy thì cắt tháng trước ở cùng ngày; file tổng tháng không cắt được ⇒ null. */
export function affBefore(cur: ReportAffMonth, prev: ReportAffMonth | null): { totals: AffTotals; partial: boolean } | null {
  // Hai tháng khác loại file (file đơn gồm đơn hủy, file tổng tháng thì không) là so nhầm.
  if (!prev || !prev.cells !== !cur.cells) return null;
  if (cur.to === monthEndIso(cur.to.slice(0, 7))) return { totals: affTotals(prev), partial: false };
  if (!prev.cells) return null;
  const until = `${prev.from.slice(0, 8)}${cur.to.slice(8)}`;
  return until > prev.to ? null : { totals: affTotals(prev, until), partial: true };
}

export function affChannels(m: ReportAffMonth): { ch: AffChannel; gmv: number; void: number; orders: number }[] {
  const of = (ch: AffChannel) => (m.cells ?? []).filter((c) => c.ch === ch).reduce((a, c) => ({ ch, gmv: a.gmv + c.gmv, void: a.void + c.void, orders: a.orders + c.orders }), { ch, gmv: 0, void: 0, orders: 0 });
  return AFF_CHANNELS.map(of).filter((x) => x.gmv > 0 || x.orders > 0).sort((a, b) => b.gmv - a.gmv);
}
export const affDays = (m: ReportAffMonth): { date: string; gmv: number; orders: number }[] =>
  eachDay(m.from, m.to).map((date) => (m.cells ?? []).filter((c) => c.d === date).reduce((a, c) => ({ date, gmv: a.gmv + c.gmv, orders: a.orders + c.orders }), { date, gmv: 0, orders: 0 }));
