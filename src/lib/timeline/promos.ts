import type { DataRawColumn } from "../../types";
import { SHOP_ORDERS_COL } from "../dataraw/shopAnalyticsDays";
import { addDays } from "../dateUtils";
import type { PromoDayRow } from "../dataraw/promoDays";
import { flashSlot, mergeDaily, mergeFlash } from "./platform";
import type { FlashSlot, LaneKey, TimelineBar } from "./types";

// File "Shop Promotion List" → thanh chương trình trên trục ngày. Bẫy của file:
//   • cột "Loại" để TRỐNG với voucher và quà tặng ⇒ phân bằng tên;
//   • GMV, đơn là luỹ kế cả chương trình, không cắt theo tháng (monthlyProductSlice.ts);
//   • "deactivated" = bị tắt giữa chừng, file vẫn ghi ngày kết thúc theo lịch;
//   • VERA có ~400 chương trình/tháng, phần lớn là voucher vài giờ trong phiên live ⇒ gộp theo tên.

const num = (v: unknown): number => {
  if (typeof v === "number") return v;
  const n = parseFloat(String(v ?? "").replace(/[.₫\s]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

/**
 * Làn của một chương trình. File để trống "Loại" với voucher, quà tặng và flash sale của shop. Đo T10–T11 trên cả 4 brand:
 * quà tặng luôn có "Số tiền giảm giá" = 0 dù ra đơn, voucher luôn > 0 ⇒ tin con số trước, tên chỉ dùng khi chưa có đơn.
 */
export function promoLane(type: string, name: string, orders = 0, discount = 0): LaneKey {
  const t = type.toLowerCase();
  if (/flash/.test(t) || /(?<!\p{L})flash(?!\p{L})/iu.test(name)) return "flash";
  if (/bmsm|bundle|buy more|mua nhiều/.test(t)) return "combo";
  if (/fix|percentage|price|discount|giá|giảm/.test(t)) return "price";
  if (orders > 0) return discount > 0 ? "voucher" : "gift";
  // \b không hiểu chữ có dấu ⇒ dùng ranh giới theo chữ cái Unicode.
  return /(?<!\p{L})(tặng|quà|gifts?|gwp|kèm)(?!\p{L})|freegift|free \d/iu.test(name) ? "gift" : "voucher";
}

const DEFAULT_NAME: Record<string, string> = { price: "Giảm giá", voucher: "Voucher", combo: "Combo", gift: "Quà tặng", flash: "Flash sale" };

/** Bỏ đuôi ngày giờ TikTok tự thêm khi tạo ("DAILY T11 18:5:40, 01/11/2026", "Voucher 24/11/2026 21:39:07"). */
export function cleanPromoName(name: string, lane: LaneKey): string {
  const s = name
    .replace(/\s*\d{1,2}:\d{1,2}(:\d{1,2})?\s*,\s*\d{1,2}\/\d{1,2}\/\d{4}/g, " ")
    .replace(/\s*\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{1,2}(:\d{1,2})?/g, " ")
    .replace(/\s*\b20\d{6}\s+\d{1,2}:\d{1,2}(:\d{1,2})?/g, " ")
    // Ngày ops ghi đầu tên ("4-15.11 QL…", "[9-12.11] Tặng…"): trục ngày đã nói rồi, bỏ đi thì các đợt cùng tên mới gộp được.
    .replace(/^\s*\[?\s*(?:\d{1,2}(?:\.\d{1,2})?\s*-\s*)?\d{1,2}\.\d{1,2}(?!\d)\s*\]?\s*[|:-]?\s*(?=\S)/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/^\d+\s?k$/i.test(s)) return `${DEFAULT_NAME[lane] ?? ""} ${s}`.trim();
  return s || DEFAULT_NAME[lane] || "Chương trình";
}

/** "2026-11-11 21:34 - 2026-11-13 00:01" → 11/11 → 12/11: kết thúc trong giờ đầu của ngày thì tính là hết hôm trước. */
export function promoBounds(period: string): { start: string; end: string } | null {
  const m = period.match(/(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}):\d{2})?.*?(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}):\d{2})?/);
  if (!m) return null;
  const start = m[1];
  let end = m[3];
  if (m[4] === "00" && end > start) end = addDays(end, -1);
  return { start, end };
}

/** Khung giờ của Flash Sale; chạy từ 2 ngày trở lên thì không phải khung giờ. */
function periodSlot(period: string): FlashSlot | undefined {
  const t = period.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g);
  return t?.length === 2 && Date.parse(t[1]) - Date.parse(t[0]) <= 864e5 ? flashSlot(t[0], t[1]) ?? undefined : undefined;
}

const find = (columns: DataRawColumn[], re: RegExp) => columns.find((c) => re.test(c.label.trim()))?.key;

export interface PromoRecord { pid: string; lane: LaneKey; name: string; start: string; end: string; off: boolean; orders: number; gmv: number; /** Flash Sale: khung giờ. */ slot?: FlashSlot }
export interface PromoFile { month: string; promos: PromoRecord[]; /** Ngày cuối có trong file; vắng = hết tháng. */ until?: string }

export function readPromos(columns: DataRawColumn[], rows: Record<string, unknown>[]): PromoRecord[] {
  const c = {
    id: find(columns, /^ID$/i),
    name: find(columns, /^(?:Tên khuyến mãi|Promotion name)$/i),
    status: find(columns, /^(?:Trạng thái|Status)$/i),
    period: find(columns, /^(?:Thời gian khuyến mãi|Promotion period)$/i),
    type: find(columns, /^(?:Loại|Type|Promotion type)$/i),
    gmv: find(columns, /^GMV\s*(?:\(|$)/i),
    orders: find(columns, SHOP_ORDERS_COL),
    discount: find(columns, /^(?:Số tiền giảm giá|Discount amount)/i)
  };
  if (!c.name || !c.period) return [];
  const out: PromoRecord[] = [];
  for (const r of rows) {
    const full = String(r[c.name] ?? "").trim();
    const period = String(r[c.period] ?? ""), b = promoBounds(period);
    if (!full || !b) continue;
    const orders = num(c.orders && r[c.orders]);
    const lane = promoLane(String((c.type && r[c.type]) ?? ""), full, orders, num(c.discount && r[c.discount]));
    const name = cleanPromoName(full, lane);
    out.push({ pid: String((c.id && r[c.id]) || `${full}|${b.start}`), lane, name, ...b, off: /deactivat|hủy|huỷ|tắt/i.test(String((c.status && r[c.status]) ?? "")), orders, gmv: num(c.gmv && r[c.gmv]), slot: lane === "flash" ? periodSlot(period) : undefined });
  }
  return out;
}

export const monthLast = (m: string): string => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };

export interface PromoResult { bars: TimelineBar[]; hiddenZero: number }

/**
 * Ghép file của các tháng (kèm tháng liền trước kỳ xem nếu có). Đơn trong file là LUỸ KẾ ⇒ đơn riêng của tháng = luỹ kế file tháng
 * này trừ file tháng trước. Cùng phép trừ đó cho biết chương trình bị tắt đã ngừng ra đơn từ tháng nào (file chỉ ghi ngày kết thúc
 * theo lịch): vd Franklin "Voucher LIVE 100K" 328 đơn ở cả file T10 lẫn T11 ⇒ đã tắt trong T10.
 */
export function promoBars(files: PromoFile[], months: string[], byDay: ProgramDays = new Map()): PromoResult {
  const rangeStart = `${months[0]}-01`, rangeEnd = monthLast(months[months.length - 1]);
  const sorted = [...files].sort((a, b) => a.month.localeCompare(b.month));
  const seen = new Map<string, { latest: PromoRecord; life: Map<string, PromoRecord> }>();
  for (const f of sorted) for (const p of f.promos) {
    const e = seen.get(p.pid) ?? { latest: p, life: new Map() };
    e.latest = p; e.life.set(f.month, p);
    seen.set(p.pid, e);
  }
  const has = new Set(sorted.map((f) => f.month)), until = new Map(sorted.map((f) => [f.month, f.until] as const));
  let hiddenZero = 0;
  const raw: (TimelineBar & { key: string })[] = [];
  let n = 0;
  for (const { latest: p, life } of seen.values()) {
    if (p.start > rangeEnd || p.end < rangeStart) continue;
    const own = byDay.get(p.pid);
    const daysOf = (by: Record<string, number> | undefined, m: string, to = "9") => Object.entries(by ?? {}).reduce((t, [x, v]) => (x.startsWith(m) && x <= to ? t + v : t), 0);
    let orders = 0, gmv = 0, known = true, counted = false, lastActive = "";
    /** Phần tháng liền trước vừa cộng bằng phép trừ, để bớt lại nếu file tháng đó đã gồm đơn của tháng này. */
    let before = { orders: 0, gmv: 0 };
    for (const m of months) {
      const cur = life.get(m), prev = life.get(prevMonth(m)), to = own?.to[m], d = (cur?.orders ?? 0) - (prev?.orders ?? 0);
      const sum = to ? daysOf(own!.daily, m) : 0, last = before;
      before = { orders: 0, gmv: 0 };
      // File đơn từng ngày phủ tới ngày cuối cần tính thì cộng từ đó: phép trừ thiếu đơn khi file tháng trước tải muộn (đã gồm đơn đầu tháng này).
      const need = [p.end, monthLast(m), until.get(m) ?? monthLast(m)].sort()[0];
      if (to && (!cur || to >= need || sum > d)) {
        if (cur) {
          orders -= Math.min(last.orders, Math.max(0, daysOf(own!.daily, m, until.get(m)) - d));
          gmv -= Math.min(last.gmv, Math.max(0, daysOf(own!.sales, m, until.get(m)) - (cur.gmv - (prev?.gmv ?? 0))));
        }
        counted = true; orders += sum; gmv += daysOf(own!.sales, m);
        if (sum > 0) lastActive = m;
        continue;
      }
      if (!cur) continue;
      counted = true;
      // Không có file tháng trước mà chương trình bắt đầu từ trước ⇒ không tách được phần của tháng.
      if (!prev && cur.start < `${m}-01` && !has.has(prevMonth(m))) known = false;
      before = { orders: Math.max(0, d), gmv: Math.max(0, cur.gmv - (prev?.gmv ?? 0)) };
      orders += before.orders; gmv += before.gmv;
      if (d > 0) lastActive = m;
    }
    if (p.off && !lastActive) { hiddenZero++; continue; }
    const end = p.off && monthLast(lastActive) < p.end ? monthLast(lastActive) : p.end;
    raw.push({ id: `p${n++}`, key: `${p.lane}|${p.name.toLowerCase()}`, lane: p.lane, name: p.name, start: p.start, end, 
      // Kỳ chưa có file khuyến mãi mà chương trình vẫn chạy theo lịch ⇒ chưa biết đơn, không được ghi 0.
      orders: !counted ? null : known ? orders : p.orders, gmv: !counted ? null : known ? gmv : p.gmv, endEstimated: p.off || undefined, lifetime: known ? undefined : true, ...(p.slot ? { slots: [p.slot] } : {}), ...(counted && known ? oneDay(p.slot?.date ?? p.start, p.slot?.date ?? end, orders) : {}), ...(own && p.lane !== "flash" ? { daily: own.daily, dailyTo: own.dailyTo } : {}) });
  }
  const flash = raw.filter((b) => b.lane === "flash").map(({ key: _key, ...b }) => b);
  return { bars: [...mergeSameName(raw.filter((b) => b.lane !== "flash")), ...mergeFlash(flash)], hiddenZero };
}
const prevMonth = (m: string): string => addDays(`${m}-01`, -1).slice(0, 7);

/** Đơn từng ngày của mỗi chương trình theo mã, từ file đơn từng ngày (0273). Ngày chạy mà không ra đơn ghi 0. */
export type ProgramDays = Map<string, { daily: Record<string, number>; dailyTo: string; /** Doanh số từng ngày. */ sales: Record<string, number>; /** Tháng có file → file có số tới ngày nào. */ to: Record<string, string> }>;
export function programDays(rows: PromoDayRow[], from: string, until: string): ProgramDays {
  const by = new Map<string, PromoDayRow[]>(), out: ProgramDays = new Map();
  for (const r of rows) if (r.t === "promo") by.set(r.id, [...(by.get(r.id) ?? []), r]);
  for (const [id, list] of by) {
    const b = promoBounds(`${list[0].start} - ${list[0].end}`), sold = list.filter((r) => r.d && r.n > 0), daily: Record<string, number> = {}, sales: Record<string, number> = {};
    // Bị tắt giữa chừng: sàn không ghi ngày tắt, chỉ chắc còn chạy tới ngày cuối cùng có đơn.
    const off = /vô hiệu|deactivat|hủy|huỷ|tắt/i.test(list[0].status), end = off ? sold.map((r) => r.d).sort().pop() ?? "" : b?.end ?? "";
    if (b) for (let d = b.start > from ? b.start : from; d <= end && d <= until; d = addDays(d, 1)) daily[d] = 0;
    for (const r of sold) { daily[r.d] = (daily[r.d] ?? 0) + r.n; sales[r.d] = (sales[r.d] ?? 0) + r.sales; }
    out.set(id, { daily, dailyTo: until, sales, to: { [from.slice(0, 7)]: until } });
  }
  return out;
}

/** Chạy gọn trong một ngày thì tổng đơn của chương trình chính là đơn của ngày đó. */
export const oneDay = (start: string, end: string, orders: number | null): Pick<TimelineBar, "daily"> => (start === end && orders != null ? { daily: { [start]: orders } } : {});
const add = (a: number | null, b: number | null): number | null => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));

/** Cùng làn, cùng tên, nối ngày (cách nhau ≤ 2 ngày) ⇒ một thanh "×n": đơn cộng dồn. */
export function mergeSameName(raw: (TimelineBar & { key: string })[]): TimelineBar[] {
  const groups = new Map<string, (TimelineBar & { key: string })[]>();
  for (const b of raw) groups.set(b.key, [...(groups.get(b.key) ?? []), b]);
  const out: TimelineBar[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.start.localeCompare(b.start));
    let cur: TimelineBar | null = null;
    for (const { key: _key, ...b } of list) {
      if (cur && b.start <= addDays(cur.end, 2)) {
        // Ngày kết thúc của thanh gộp chỉ là ước tính khi chính chương trình kết thúc muộn nhất bị tắt giữa chừng.
        if (b.end > cur.end) { cur.end = b.end; cur.endEstimated = b.endEstimated; }
        cur.orders = add(cur.orders, b.orders);
        cur.gmv = add(cur.gmv, b.gmv);
        cur.daily = mergeDaily(cur.daily, b.daily);
        cur.dailyTo = [cur.dailyTo, b.dailyTo].filter(Boolean).sort()[0];
        cur.lifetime = cur.lifetime || b.lifetime;
        cur.undated = cur.undated && b.undated;
        cur.count = (cur.count ?? 1) + 1;
      } else {
        cur = { ...b };
        out.push(cur);
      }
    }
  }
  return out;
}

/** Giữ các thanh đáng xem nhất của một làn (nhiều đơn nhất; chạy ≥ 5 ngày mà 0 đơn cũng giữ vì đó là phát hiện). */
export function pickBars(bars: TimelineBar[], max: number): { shown: TimelineBar[]; hidden: TimelineBar[] } {
  const zeroLong = bars.filter((b) => b.orders === 0 && b.end >= addDays(b.start, 4)).slice(0, 1);
  const rest = bars.filter((b) => !zeroLong.includes(b)).sort((a, b) => (b.orders ?? 0) - (a.orders ?? 0));
  const shown = [...rest.slice(0, Math.max(0, max - zeroLong.length)), ...zeroLong].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  return { shown, hidden: bars.filter((b) => !shown.includes(b)) };
}
