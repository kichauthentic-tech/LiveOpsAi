import { ownHandles, type OrderFile } from "../orders/orderView";
import type { AdsDay } from "../dataraw/adsCampaignOverview";
import type { PromoDayRow } from "../dataraw/promoDays";
import { addDays } from "../dateUtils";
import { cleanPromoName, promoBounds, promoLane } from "./promos";
import type { LaneKey, TimelineDay } from "./types";

// "Đơn từng ngày" của Analytics: mỗi yếu tố có thể ra đơn một dòng, mỗi ngày một ô. Thuần, không gọi DB.
//   • Các dòng KHÔNG cộng với nhau: một đơn vừa dùng voucher, vừa mua trong live, vừa qua Ads thì nằm ở cả ba dòng.
//   • Số đơn = đơn CÓ DÙNG / ĐI QUA yếu tố đó, không phải đơn nhờ yếu tố đó mà có.
//   • Ba trường hợp không có số phải khác nhau: chạy mà 0 đơn (0), không chạy (null), chưa có file (undefined).

/** Số = đơn; null = không chạy ngày đó; undefined = chưa có số. */
export type DayOrders = number | null | undefined;
export interface DayMoney { sales: number; cut: number }
export type OrderGroup = "all" | "channel" | "creator" | "voucher" | "price" | "combo" | "gift" | "flash" | "platform" | "ads";
export interface OrderRow {
  id: string;
  group: OrderGroup;
  name: string;
  /** Đếm theo món trong đơn, không theo đơn: một đơn hai món tính hai. */
  perItem?: boolean;
  cells: DayOrders[];
  total: number;
  /** Dòng "Tất cả" của một nhóm: đã gồm các dòng bên dưới. */
  sum?: boolean;
  /** Doanh số và tiền giảm theo ngày, dòng nào sàn cho biết. */
  money?: (DayMoney | undefined)[];
}
export interface OrderDaysInput {
  days: TimelineDay[];
  orders: OrderFile[];
  /** Tài khoản live của shop, từ Sổ Ca: để không xếp shop vào hàng creator. */
  handles: (string | null | undefined)[];
  promos: { month: string; until: string; rows: PromoDayRow[] }[];
  ads: AdsDay[];
}

export const ORDER_GROUPS: { key: OrderGroup; label: string; color: string; max: number }[] = [
  { key: "all", label: "Toàn shop", color: "var(--accent)", max: 1 },
  { key: "channel", label: "Kênh", color: "var(--accent)", max: 6 },
  { key: "creator", label: "Creator", color: "var(--tl-card)", max: 5 },
  { key: "voucher", label: "Voucher shop", color: "var(--tl-voucher)", max: 5 },
  { key: "price", label: "Giảm giá", color: "var(--tl-price)", max: 5 },
  { key: "combo", label: "Combo", color: "var(--tl-combo)", max: 3 },
  { key: "gift", label: "Quà tặng", color: "var(--tl-gift)", max: 5 },
  { key: "flash", label: "Flash Sale shop", color: "var(--tl-flash)", max: 1 },
  { key: "platform", label: "Sàn", color: "var(--tl-platform)", max: 2 },
  { key: "ads", label: "Ads", color: "var(--tl-note)", max: 3 }
];

const total = (cells: DayOrders[]): number => cells.reduce<number>((a, x) => a + (x ?? 0), 0);
export const orderRow = (group: OrderGroup, name: string, cells: DayOrders[], more: Partial<OrderRow> = {}): OrderRow => ({ id: `${group}|${name.toLowerCase()}`, group, name, cells, total: total(cells), ...more });

/** Bỏ thêm ngày giờ ops ghi trong ngoặc ("(LIVE 12/12) Quà tặng (10:00 - 22:00)"): cột ngày đã nói rồi, bỏ đi thì các lần cùng chương trình vào một dòng. */
export const promoRowName = (name: string, lane: LaneKey): string =>
  lane === "flash" ? "Flash Sale của shop"
    : cleanPromoName(name.replace(/^\s*\((?=[^)]*\d{1,2}\/\d{1,2})[^)]*\)\s*/, "").replace(/\s*\(\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\)\s*$/, "") || name, lane);

function promoRows(files: OrderDaysInput["promos"], dates: string[]): OrderRow[] {
  type Acc = { group: OrderGroup; name: string; cells: DayOrders[]; money: (DayMoney | undefined)[] };
  const by = new Map<string, Acc>(), at = new Map(dates.map((d, i) => [d, i]));
  // Tháng không có file: để là "chưa có số" thay vì "không chạy".
  const gap = (d: string) => !files.some((f) => d.slice(0, 7) === f.month && d <= f.until);
  for (const f of files) {
    const programs = new Map<string, PromoDayRow[]>();
    for (const r of f.rows) { const k = `${r.t}|${r.id}`; programs.set(k, [...(programs.get(k) ?? []), r]); }
    for (const list of programs.values()) {
      const p = list[0], sold = list.filter((r) => r.d && r.n > 0);
      const lane = p.t === "flash" ? "platform" : promoLane(p.type, p.name, sold.reduce((a, r) => a + r.n, 0), list.reduce((a, r) => a + r.cut, 0));
      const name = p.t === "flash" ? "Flash Sale của TikTok" : promoRowName(p.name, lane), key = `${lane}|${name.toLowerCase()}`;
      const e = by.get(key) ?? { group: lane as OrderGroup, name, cells: dates.map((d): DayOrders => (gap(d) ? undefined : null)), money: dates.map(() => undefined) };
      by.set(key, e);
      const b = promoBounds(`${p.start} - ${p.end}`);
      // Bị tắt giữa chừng: sàn không ghi ngày tắt, chỉ chắc là còn chạy tới ngày cuối cùng có đơn.
      const off = /vô hiệu|deactivat|hủy|huỷ|tắt/i.test(p.status), last = off ? sold.map((r) => r.d).sort().pop() ?? "" : b?.end ?? "";
      if (b) dates.forEach((d, i) => { if (d.slice(0, 7) === f.month && d <= f.until && d >= b.start && d <= last) e.cells[i] ??= 0; });
      for (const r of list) {
        const i = at.get(r.d);
        if (i == null) continue;
        const m = e.money[i];
        e.cells[i] = (e.cells[i] ?? 0) + r.n;
        e.money[i] = { sales: (m?.sales ?? 0) + r.sales, cut: (m?.cut ?? 0) + r.cut };
      }
    }
  }
  return [...by.values()].map((e) => orderRow(e.group, e.name, e.cells, { money: e.money, ...(e.group === "platform" ? { perItem: true } : {}) }))
    // Cả kỳ không chạy ngày nào (đã tắt từ trước) thì không có gì để đọc.
    .filter((r) => r.cells.some((x) => typeof x === "number"));
}

const CHANNEL: [string, string][] = [["live", "Livestream"], ["video", "Video"], ["card", "Product card"], ["other", "Kênh khác"]];
function orderRows(files: OrderFile[], handles: OrderDaysInput["handles"], days: TimelineDay[]): OrderRow[] {
  const dates = days.map((d) => d.date), at = new Map(dates.map((d, i) => [d, i]));
  if (!files.length) return days.some((d) => d.orders != null) ? [orderRow("all", "Đơn toàn shop", days.map((d) => d.orders ?? undefined))] : [];
  const blank = () => dates.map((d): DayOrders => (files.some((f) => d >= f.from && d <= f.to) ? 0 : undefined));
  const all = blank(), channel = new Map<string, DayOrders[]>(), creator = new Map<string, DayOrders[]>(), plat = blank();
  const own = new Set(files.flatMap((f) => [...ownHandles(f.rows, handles)]));
  const add = (cells: DayOrders[], i: number, n: number) => { cells[i] = (cells[i] ?? 0) + n; };
  const into = (m: Map<string, DayOrders[]>, k: string) => { const c = m.get(k) ?? blank(); m.set(k, c); return c; };
  let hasPlat = files.length > 0;
  for (const f of files) {
    // File nạp trước 28/12/2026 chưa đếm số này.
    if (!f.rows.some((r) => r.t === "plat")) hasPlat = false;
    for (const r of f.rows) {
      const i = at.get(String(r.d)), n = Number(r.n) || 0;
      if (i == null) continue;
      if (r.t === "plat") add(plat, i, n);
      if (r.t !== "cell") continue;
      add(all, i, n);
      if (r.ch) add(into(channel, String(r.ch)), i, n);
      const who = String(r.who ?? "");
      if (who && !own.has(who)) add(into(creator, who === "*" ? "Các creator khác" : who), i, n);
    }
  }
  const named = [...creator].map(([name, c]) => orderRow("creator", name, c)).sort((a, b) => +(a.name === "Các creator khác") - +(b.name === "Các creator khác") || b.total - a.total);
  return [
    orderRow("all", "Đơn khách đặt", all),
    ...CHANNEL.filter(([k]) => channel.has(k)).map(([k, name]) => orderRow("channel", name, channel.get(k)!)),
    ...named,
    ...(hasPlat ? [orderRow("platform", "Đơn được TikTok bù tiền", plat)] : [])
  ];
}

function adsRows(ads: AdsDay[], dates: string[]): OrderRow[] {
  const by = new Map(ads.map((d) => [d.date, d]));
  const of = (name: string, pick: (d: AdsDay) => { orders: number; revenue: number } | undefined): OrderRow =>
    orderRow("ads", name, dates.map((d) => { const a = by.get(d); return a && pick(a)?.orders; }), { perItem: true, money: dates.map((d) => { const a = by.get(d), p = a && pick(a); return p && { sales: p.revenue, cut: 0 }; }) });
  if (!dates.some((d) => by.has(d))) return [];
  const split = ads.some((d) => d.live || d.product);
  return (split ? [of("LIVE GMV Max", (d) => d.live), of("Product GMV Max", (d) => d.product)] : [of("Đơn qua Ads", (d) => d)]).filter((r) => r.total > 0);
}

/** Các dòng theo thứ tự nhóm; trong nhóm khuyến mãi, dòng nhiều đơn đứng trước. */
export function orderDayRows({ days, orders, handles, promos, ads }: OrderDaysInput): OrderRow[] {
  const dates = days.map((d) => d.date), rows = [...orderRows(orders, handles, days), ...promoRows(promos, dates).sort((a, b) => b.total - a.total), ...adsRows(ads, dates)];
  return inGroupOrder(rows);
}
export const inGroupOrder = (rows: OrderRow[]): OrderRow[] => ORDER_GROUPS.flatMap((g) => rows.filter((r) => r.group === g.key));

/** Phần luôn hiện và phần gập lại của một nhóm: ít đơn hơn, hoặc cả kỳ không ra đơn. */
export function foldRows(rows: OrderRow[], max: number): { shown: OrderRow[]; folded: OrderRow[] } {
  const sold = rows.filter((r) => r.total > 0), shown = sold.slice(0, max);
  return { shown, folded: rows.filter((r) => !shown.includes(r)) };
}

/** Tỉ lệ của ô so với đơn cả shop cùng ngày. Dòng đếm theo món không chia được cho đơn. */
export function shareOfDay(r: OrderRow, all: OrderRow | undefined, i: number): number | null {
  const n = r.cells[i], t = all?.cells[i];
  return r.perItem || r === all || !n || !t ? null : (n / t) * 100;
}

/** Ngày nhiều đơn nhất, và yếu tố tăng nhiều nhất so với 7 ngày trước đó. Tiền sàn bù phủ gần hết đơn mọi ngày nên không xét. */
export function topDay(rows: OrderRow[], dates: string[]): { date: string; orders: number; by: { name: string; n: number } | null } | null {
  const all = rows.find((r) => r.group === "all");
  if (!all?.total) return null;
  const i = all.cells.reduce<number>((a, x, j) => ((x ?? -1) > (all.cells[a] ?? -1) ? j : a), 0), from = addDays(dates[i], -7);
  const usual = (r: OrderRow) => { const v = r.cells.filter((x, j): x is number => typeof x === "number" && dates[j] >= from && j < i); return v.length ? v.reduce((a, x) => a + x, 0) / v.length : 0; };
  const best = rows.filter((r) => r.group !== "all" && r.group !== "platform" && r.group !== "ads" && !r.perItem && !r.sum && r.cells[i]).map((r) => ({ r, up: r.cells[i]! - usual(r) })).sort((a, b) => b.up - a.up)[0];
  return { date: dates[i], orders: all.cells[i]!, by: best && best.up > 0 ? { name: best.r.name, n: best.r.cells[i]! } : null };
}
