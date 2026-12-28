import { sideTotal, type AdsSide } from "../ads/adsTracking";
import { addDays } from "../dateUtils";
import { shopeeShopData } from "../dataraw/shopeeShop";
import { mergeSameName, monthLast, oneDay, type PromoResult } from "./promos";
import type { LaneKey, TimelineBar, TimelineDay } from "./types";

// File cả shop của Shopee (lib/dataraw/shopeeShop.ts) → ngày và thanh chương trình của Analytics.
// Khác TikTok: đơn trong file Voucher / Discount là đơn CỦA KỲ XUẤT, không phải luỹ kế ⇒ cộng các tháng, không lấy hiệu.

type Row = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Dòng tổng của từng kênh trong sheet theo ngày; các nguồn con bên dưới đã nằm trong dòng này. */
const HEAD: Record<string, string> = { card: "thẻ sản phẩm", live: "live" };
const CLICK_SOURCE: Record<string, string> = { "tìm kiếm": "search", "đề xuất": "recommend", "cửa hàng": "shop" };
/** "Quảng cáo cửa hàng" = Shop+; "Dịch Vụ Hiển Thị Live" = livestream; mọi loại GMV Max còn lại (cả "GMV Max-Shop") là Ads sản phẩm. */
export const adsKind = (source: string): string => (/^(quảng cáo cửa hàng|shop\+)/.test(source) ? "shop" : /\blive\b/.test(source) ? "live" : "product");

/**
 * Doanh số Shopee = doanh số ĐẶT. Product card / livestream của shop / livestream của KOL / video loại trừ nhau; Ads và Flash Sale là lát
 * cắt chồng lên, đứng riêng một làn. Chuyển đổi = đơn ÷ lượt NHẤP: "lượt truy cập" của Shopee gồm cả người xem live nên không dùng để chia.
 */
export function shopeeDays(stats: Row[], voucher: Row[], from: string, to: string): (Partial<TimelineDay> & { date: string })[] {
  const shop = shopeeShopData(stats);
  if (!shop) return [];
  type Ch = { card: number; live: number; kolLive: number; by: Record<string, number>; ads: Record<string, number> };
  const ch = new Map<string, Ch>();
  for (const r of stats) {
    if (r.t !== "channelDay") continue;
    const block = String(r.block), source = String(r.source).normalize("NFC").toLowerCase(), date = String(r.date), sales = num(r.sales);
    const d = ch.get(date) ?? { card: 0, live: 0, kolLive: 0, by: {}, ads: {} };
    ch.set(date, d);
    if (block === "ads") d.ads[adsKind(source)] = (d.ads[adsKind(source)] ?? 0) + sales;
    else if (block === "affiliate") {
      if (source === "affiliate live") d.kolLive += sales;
      if (source === "tiếp thị liên kết") d.by.kol = num(r.clicks);
    }
    else if (source === HEAD[block]) {
      if (block === "card") d.card += sales;
      else { d.live += sales; d.by.live = num(r.clicks); }
    } else if (block === "card" && CLICK_SOURCE[source]) d.by[CLICK_SOURCE[source]] = num(r.clicks);
  }
  const cancelled = new Map(stats.filter((r) => r.t === "day" && num(r.cancelSales) > 0).map((r) => [String(r.date), num(r.cancelSales)]));
  const refunded = new Map(stats.filter((r) => r.t === "day" && num(r.refundSales) > 0).map((r) => [String(r.date), num(r.refundSales)]));
  const cost = new Map(voucher.filter((r) => r.t === "day").map((r) => [String(r.date), num(r.cost)]));
  const total = (o: Record<string, number>) => Object.values(o).reduce((a, x) => a + x, 0);
  return shop.days.filter((d) => d.date >= from && d.date <= to).map((d) => {
    const c = ch.get(d.date), v = cost.get(d.date);
    let left = d.placed;
    const take = (x = 0) => { const y = Math.min(x, left); left -= y; return y; };
    const card = take(c?.card), live = take(c?.live), kolLive = take(c?.kolLive);
    return {
      date: d.date, gmv: d.placed, card, live, kolLive, video: left, orders: d.orders, visitors: d.visits,
      clicks: d.clicks, conv: d.clicks > 0 ? (d.orders / d.clicks) * 100 : null,
      voucherPct: v != null && d.placed > 0 ? (v / d.placed) * 100 : null, adsSales: c ? total(c.ads) : null,
      ...(cancelled.has(d.date) ? { cancelled: cancelled.get(d.date) } : {}),
      ...(refunded.has(d.date) ? { refunded: refunded.get(d.date) } : {}),
      ...(c ? { stacks: { clicks: { ...c.by, rest: Math.max(0, d.clicks - total(c.by)) }, adsSales: c.ads } } : {})
    };
  });
}

/** Chi Ads một ngày (bảng Ads theo ngày) → tổng và ba loại. Shop+ không có cột riêng: là phần còn lại của tổng. */
export function shopeeAdsDay(a: AdsSide): Pick<TimelineDay, "ads" | "stacks"> {
  const all = sideTotal(a), live = a.live ?? 0, product = a.product ?? 0;
  return { ads: all, stacks: { ads: { product, live, shop: Math.max(0, all - live - product) } } };
}

/** "21:00 28-11-2026 - 23:59 30-11-2026" hoặc "22-11-2026 - 31-12-2026". Voucher Shopee tự tạo ghi "-" ⇒ null. */
export function shopeeBounds(period: string): { start: string; end: string } | null {
  const m = [...period.matchAll(/(?:(\d{2}):\d{2}\s+)?(\d{2})-(\d{2})-(\d{4})/g)];
  if (m.length < 2) return null;
  const iso = (x: RegExpMatchArray) => `${x[4]}-${x[3]}-${x[2]}`;
  const start = iso(m[0]), end = iso(m[1]);
  return { start, end: m[1][1] === "00" && end > start ? addDays(end, -1) : end };
}

export function shopeeLane(type: string): LaneKey {
  const t = type.normalize("NFC").toLowerCase();
  if (/nhận quà/.test(t)) return "gift";
  return /combo|mua kèm/.test(t) ? "combo" : "price";
}

/** Bỏ phần ngày ops ghi đầu tên ("16.11 - 24.11 | VỚ", "11.11 | 299K"): trục ngày đã nói rồi, và bỏ đi thì các đợt cùng tên mới gộp được. */
export const cleanShopeeName = (name: string): string =>
  name.replace(/^\s*\d{1,2}[./]\d{1,2}(?:\s*-\s*\d{1,2}[./]\d{1,2})?\s*\|\s*/, "").replace(/\s*\|\s*/g, " | ").replace(/\s+/g, " ").trim() || name.trim();

/** Đơn mỗi ngày của cả nhóm khuyến mãi: Shopee không tách theo ngày cho từng chương trình, chỉ cho từng loại. */
export interface PromoDays { lane: LaneKey; /** Loại khuyến mãi như Shopee ghi; "" = mọi voucher. */ type: string; daily: Record<string, number> }
export function shopeePromoDays(promo: Row[], voucher: Row[]): PromoDays[] {
  const by = new Map<string, PromoDays>();
  const put = (lane: LaneKey, type: string, r: Row) => {
    const k = `${lane}|${type}`, e = by.get(k) ?? { lane, type, daily: {} };
    e.daily[String(r.date)] = (e.daily[String(r.date)] ?? 0) + num(r.orders);
    by.set(k, e);
  };
  for (const r of voucher) if (r.t === "day") put("voucher", "", r);
  for (const r of promo) if (r.t === "day" && r.type && !/^tất cả$/i.test(String(r.type).normalize("NFC"))) put(shopeeLane(String(r.type)), String(r.type), r);
  return [...by.values()].filter((x) => Object.values(x.daily).some((n) => n > 0));
}

export interface ShopeePromoFile { month: string; kind: "promo" | "voucher"; rows: Row[] }

export function shopeePromoBars(files: ShopeePromoFile[], months: string[]): PromoResult {
  const rangeStart = `${months[0]}-01`, rangeEnd = monthLast(months[months.length - 1]);
  const has = new Set(files.map((f) => `${f.kind}|${f.month}`));
  const seen = new Map<string, TimelineBar & { key: string; kind: string; inView: boolean }>();
  for (const f of [...files].sort((a, b) => a.month.localeCompare(b.month))) {
    const inView = months.includes(f.month);
    for (const r of f.rows) {
      if (r.t !== "program" && r.t !== "voucher") continue;
      const full = String(r.name ?? "").trim();
      const dated = shopeeBounds(String(r.period ?? ""));
      // Không có ngày chạy: chỉ biết có dùng trong tháng của file.
      if (!full || (!dated && !inView)) continue;
      const b = dated ?? { start: `${f.month}-01`, end: monthLast(f.month) };
      if (b.start > rangeEnd || b.end < rangeStart) continue;
      const lane: LaneKey = r.t === "voucher" ? "voucher" : shopeeLane(String(r.type ?? ""));
      const name = cleanShopeeName(full);
      const id = `${lane}|${full}|${b.start}|${b.end}`;
      const e = seen.get(id) ?? { id: `sp${seen.size}`, key: `${lane}|${name.toLowerCase()}`, kind: f.kind, inView: false, lane, name, ...b, orders: null, gmv: null, ...(dated ? {} : { undated: true, detail: "File không ghi ngày chạy" }) };
      if (inView) { e.inView = true; e.orders = (e.orders ?? 0) + num(r.orders); e.gmv = (e.gmv ?? 0) + num(r.sales); }
      seen.set(id, e);
    }
  }
  const raw = [...seen.values()]
    // Chỉ có trong file tháng trước mà tháng đang xem đã có file ⇒ không còn chạy.
    .filter((e) => e.inView || months.some((m) => !has.has(`${e.kind}|${m}`) && e.start <= monthLast(m) && e.end >= `${m}-01`))
    .map(({ kind: _k, inView: _v, ...b }) => ({ ...b, ...(b.undated ? {} : oneDay(b.start, b.end, b.orders)) }));
  return { bars: mergeSameName(raw), hiddenZero: 0 };
}
