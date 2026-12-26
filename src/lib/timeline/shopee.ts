import { addDays } from "../dateUtils";
import { shopeeShopData } from "../dataraw/shopeeShop";
import { mergeSameName, monthLast, type PromoResult } from "./promos";
import type { LaneKey, TimelineBar, TimelineDay } from "./types";

// File cả shop của Shopee (lib/dataraw/shopeeShop.ts) → ngày và thanh chương trình của Toàn Cảnh Tháng.
// Khác TikTok: đơn trong file Voucher / Discount là đơn CỦA KỲ XUẤT, không phải luỹ kế ⇒ cộng các tháng, không lấy hiệu.

type Row = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Dòng tổng của từng kênh trong sheet theo ngày; các nguồn con bên dưới đã nằm trong dòng này. Ads không có dòng tổng ⇒ cộng các loại. */
const HEAD: Record<string, string> = { card: "thẻ sản phẩm", live: "live", video: "video", affiliate: "tiếp thị liên kết" };

/** GMV Shopee = doanh số ĐẶT. Bốn kênh loại trừ nhau; Ads là lát cắt chồng lên, đứng riêng một làn. */
export function shopeeDays(stats: Row[], voucher: Row[], from: string, to: string): (Partial<TimelineDay> & { date: string })[] {
  const shop = shopeeShopData(stats);
  if (!shop) return [];
  const ch = new Map<string, Record<string, number>>();
  for (const r of stats) {
    if (r.t !== "channelDay") continue;
    const block = String(r.block);
    if (block !== "ads" && String(r.source).normalize("NFC").toLowerCase() !== HEAD[block]) continue;
    const d = ch.get(String(r.date)) ?? {};
    d[block] = (d[block] ?? 0) + num(r.sales);
    ch.set(String(r.date), d);
  }
  const cost = new Map(voucher.filter((r) => r.t === "day").map((r) => [String(r.date), num(r.cost)]));
  return shop.days.filter((d) => d.date >= from && d.date <= to).map((d) => {
    const c = ch.get(d.date), v = cost.get(d.date);
    const live = Math.min(c?.live ?? 0, d.placed), card = Math.min(c?.card ?? 0, d.placed - live);
    return {
      date: d.date, gmv: d.placed, live, card, other: Math.max(0, d.placed - live - card), orders: d.orders, visitors: d.visits,
      voucherPct: v != null && d.placed > 0 ? (v / d.placed) * 100 : null, adsSales: c ? c.ads ?? 0 : null
    };
  });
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
    .map(({ kind: _k, inView: _v, ...b }) => b);
  return { bars: mergeSameName(raw), hiddenZero: 0 };
}
