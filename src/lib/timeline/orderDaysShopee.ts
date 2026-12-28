import { shopeeAffStatusCounts } from "../dataraw/shopeeAffiliateOrders";
import type { OrderFile } from "../orders/orderView";
import { inGroupOrder, orderRow, type DayMoney, type DayOrders, type OrderGroup, type OrderRow } from "./orderDays";
import { adsKind, cleanShopeeName, shopeeBounds, shopeeLane } from "./shopee";
import type { TimelineDay } from "./types";

// "Đơn từng ngày" của Shopee. Hầu hết lấy từ file đã lưu.
//   • Kênh, Ads: Shop Stats có số đơn mỗi ngày. Một đơn mua từ hai kênh được Shopee chia ra (0,5 + 0,5) ⇒ có số lẻ, bốn kênh cộng lại đúng bằng đơn cả shop.
//   • Khuyến mãi: file Discount / Voucher cho số mỗi ngày CỦA CẢ LOẠI, và số cả kỳ của từng chương trình. Từ hai số đó suy ra từng chương
//     trình mỗi ngày khi chắc chắn (`solvePrograms`); còn lại để "chưa có số", không chia ước lượng.
//   • Có file đơn từng ngày (0274) thì dùng thẳng số của nó, miễn là cộng các ngày đúng bằng số cả kỳ trong file Discount / Voucher.

type Row = Record<string, unknown>;
export interface MonthRows { month: string; until: string; rows: Row[] }
export interface ShopeeDayFiles { shop: MonthRows[]; voucher: MonthRows[]; promo: MonthRows[]; flash: MonthRows[]; kol: MonthRows[]; byDay: MonthRows[] }
export interface ShopeeOrderDaysInput { days: TimelineDay[]; orders: OrderFile[]; files: ShopeeDayFiles }

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const low = (v: unknown): string => String(v ?? "").normalize("NFC").toLowerCase();

export interface Program { name: string; start: string; end: string; total: number }
/**
 * Đơn mỗi ngày của từng chương trình, từ đơn mỗi ngày của cả loại (`byDay`) và đơn cả kỳ của từng chương trình. `undefined` = không suy ra được.
 * Chỉ dùng điều chắc chắn: chương trình 0 đơn thì ngày nào cũng 0; chỉ chạy một ngày thì cả kỳ là ngày đó; ngày chỉ một chương trình có
 * thể ra đơn thì số của loại là của nó. Trừ dần các số đã biết chỉ khi tổng các ngày = tổng các chương trình: một đơn dùng hai chương trình
 * chỉ đếm một lần ở số của loại nên tổng các ngày sẽ nhỏ hơn, lúc đó phép trừ sai.
 */
export function solvePrograms(programs: Program[], byDay: number[], dates: string[]): DayOrders[][] {
  const on = programs.map((p) => dates.map((d) => d >= p.start && d <= p.end));
  const x = programs.map((p, k) => dates.map((_, i): DayOrders => (!on[k][i] ? null : p.total === 0 || byDay[i] === 0 ? 0 : undefined)));
  const exact = byDay.reduce((a, n) => a + n, 0) === programs.reduce((a, p) => a + p.total, 0);
  const left = (cells: DayOrders[]) => cells.reduce<number[]>((a, v, i) => (v === undefined ? [...a, i] : a), []);
  const known = (cells: DayOrders[]) => cells.reduce<number>((a, v) => a + (v ?? 0), 0);
  for (let moved = true; moved;) {
    moved = false;
    const set = (k: number, i: number, v: number) => { if (v >= 0) { x[k][i] = v; moved = true; } };
    x.forEach((cells, k) => { const u = left(cells); if (u.length === 1) set(k, u[0], programs[k].total - known(cells)); });
    dates.forEach((_, i) => {
      const col = x.map((c) => c[i]), u = left(col);
      if (u.length === 1 && (exact || known(col) === 0)) set(u[0], i, byDay[i] - known(col));
    });
  }
  // Số suy ra mà cộng không khớp cả kỳ thì bỏ hết của chương trình đó.
  return x.map((cells, k) => (left(cells).length ? known(cells) <= programs[k].total : known(cells) === programs[k].total) ? cells : cells.map((v, i) => (on[k][i] ? undefined : v)));
}

interface Family { file: "voucher" | "promo"; is: (type: string) => boolean; group: OrderGroup; all: string }
const FAMILIES: Family[] = [
  { file: "voucher", is: () => true, group: "voucher", all: "Tất cả voucher shop" },
  { file: "promo", is: (t) => !/combo|mua kèm|tất cả/.test(t), group: "price", all: "Tất cả giảm giá" },
  { file: "promo", is: (t) => /combo/.test(t), group: "combo", all: "Tất cả combo" },
  { file: "promo", is: (t) => /mua kèm/.test(t), group: "gift", all: "Tất cả quà và mua kèm" }
];

const programKey = (voucher: boolean, name: string, period: string): string => {
  const b = shopeeBounds(period);
  return [voucher ? "v" : "p", low(name).replace(/\s+/g, " ").trim(), b?.start ?? "", b?.end ?? ""].join("|");
};
type DayBook = Map<string, Map<string, { n: number; sales: number; cut: number }>>;
/** File đơn từng ngày của một tháng: chương trình → ngày → số. */
function dayBook(rows: Row[]): DayBook {
  const out: DayBook = new Map();
  for (const r of rows) {
    if (!r.d || (r.t !== "voucher" && r.t !== "promo")) continue;
    const key = programKey(r.t === "voucher", String(r.name), `${r.start} - ${r.end}`), days = out.get(key) ?? new Map();
    const was = days.get(String(r.d));
    days.set(String(r.d), { n: (was?.n ?? 0) + num(r.n), sales: (was?.sales ?? 0) + num(r.sales), cut: (was?.cut ?? 0) + num(r.cut) });
    out.set(key, days);
  }
  return out;
}

function familyRows(f: Family, files: MonthRows[], byDay: MonthRows[], dates: string[]): OrderRow[] {
  type Acc = { group: OrderGroup; name: string; cells: DayOrders[]; total: number; money: (DayMoney | undefined)[] };
  const has = (d: string) => files.some((m) => d.slice(0, 7) === m.month && d <= m.until);
  const blank = (v: DayOrders) => dates.map((d): DayOrders => (has(d) ? v : undefined));
  const all: Acc = { group: f.group, name: f.all, cells: blank(0), total: 0, money: dates.map(() => undefined) };
  const by = new Map<string, Acc>();
  for (const m of files) {
    const at = dates.map((d, i) => ({ d, i })).filter(({ d }) => d.slice(0, 7) === m.month && d <= m.until);
    if (!at.length) continue;
    const day = new Map(m.rows.filter((r) => r.t === "day" && f.is(low(r.type))).map((r) => [String(r.date), r]));
    const list = m.rows.filter((r) => (r.t === "voucher" || r.t === "program") && f.is(low(r.type)) && String(r.name ?? "").trim());
    const programs = list.map((r): Program => {
      const b = shopeeBounds(String(r.period ?? ""));
      // Voucher Shopee tự tạo không ghi ngày chạy: có thể chạy bất kỳ ngày nào của tháng.
      return { name: String(r.name), start: b?.start ?? `${m.month}-01`, end: b?.end ?? m.until, total: num(r.orders) };
    });
    const book = dayBook(byDay.find((x) => x.month === m.month)?.rows ?? []);
    const solved = solvePrograms(programs, at.map(({ d }) => num(day.get(d)?.orders)), at.map(({ d }) => d));
    at.forEach(({ d, i }) => {
      const r = day.get(d);
      all.cells[i] = num(r?.orders);
      all.total += num(r?.orders);
      all.money[i] = { sales: num(r?.sales), cut: num(r?.cost) };
    });
    programs.forEach((p, k) => {
      const read = book.get(programKey(f.file === "voucher", p.name, String(list[k].period ?? "")));
      const exact = read && at.reduce((a, { d }) => a + (read.get(d)?.n ?? 0), 0) === p.total;
      if (exact) solved[k] = at.map(({ d }) => read.get(d)?.n ?? (d >= p.start && d <= p.end ? 0 : null));
      if (solved[k].every((v) => v === null)) return;
      const group = f.file === "promo" && f.group !== "price" ? (shopeeLane(String(list[k].type)) as OrderGroup) : f.group;
      const name = cleanShopeeName(p.name), key = `${group}|${name.toLowerCase()}`;
      const e = by.get(key) ?? { group, name, cells: blank(null), total: 0, money: dates.map(() => undefined) };
      by.set(key, e);
      e.total += p.total;
      at.forEach(({ i }, j) => {
        const v = solved[k][j], was = e.cells[i];
        if (v === null) return;
        const cash = exact ? read.get(at[j].d) : undefined;
        if (cash) e.money[i] = { sales: (e.money[i]?.sales ?? 0) + cash.sales, cut: (e.money[i]?.cut ?? 0) + cash.cut };
        // Hai đợt cùng tên chạy chung một ngày: một đợt chưa biết thì cả ô chưa biết.
        e.cells[i] = v === undefined || was === undefined ? undefined : (was ?? 0) + v;
      });
    });
  }
  const rows = [...by.values()].sort((a, b) => b.total - a.total);
  // Đã biết đủ mọi chương trình mà không ngày nào hai chương trình cùng ra đơn thì dòng "Tất cả" không nói thêm gì.
  const full = rows.every((r) => r.cells.every((v, i) => v !== undefined || !has(dates[i])));
  const shared = dates.some((_, i) => rows.filter((r) => (r.cells[i] ?? 0) > 0).length > 1);
  const lead = all.total > 0 && !(full && rows.length && !shared) ? [all] : [];
  return [...lead, ...rows].map((r) => orderRow(r.group, r.name, r.cells, { total: r.total, money: r.money, ...(r === all ? { sum: true } : {}) }));
}

const CHANNEL: [string, string, string][] = [["card", "thẻ sản phẩm", "Product card"], ["live", "live", "Livestream"], ["video", "video", "Video"], ["affiliate", "tiếp thị liên kết", "Video và live của KOL"]];
const ADS: [string, string][] = [["product", "Ads sản phẩm"], ["shop", "Shop+"], ["live", "Ads livestream"]];

export function shopeeOrderDayRows({ days, orders, files }: ShopeeOrderDaysInput): OrderRow[] {
  const dates = days.map((d) => d.date), at = new Map(dates.map((d, i) => [d, i]));
  const blank = (list: { month: string; until: string }[]) => dates.map((d): DayOrders => (list.some((m) => d.slice(0, 7) === m.month && d <= m.until) ? 0 : undefined));
  const rows: OrderRow[] = [];
  if (files.shop.length) {
    const cells = new Map<string, DayOrders[]>(), money = new Map<string, (DayMoney | undefined)[]>();
    const add = (key: string, i: number, r: Row) => {
      const c = cells.get(key) ?? blank(files.shop), m = money.get(key) ?? dates.map(() => undefined);
      c[i] = (c[i] ?? 0) + num(r.orders); m[i] = { sales: (m[i]?.sales ?? 0) + num(r.sales), cut: 0 };
      cells.set(key, c); money.set(key, m);
    };
    for (const f of files.shop) for (const r of f.rows) {
      const i = at.get(String(r.date)), source = low(r.source);
      if (i == null || r.t !== "channelDay" || String(r.date) > f.until) continue;
      if (r.block === "ads") add(`ads|${adsKind(source)}`, i, r);
      else if (CHANNEL.some(([block, head]) => r.block === block && source === head)) add(String(r.block), i, r);
    }
    const of = (group: OrderGroup, key: string, name: string) => (cells.has(key) ? [orderRow(group, name, cells.get(key)!, { money: money.get(key) })].filter((r) => r.total > 0) : []);
    rows.push(orderRow("all", "Đơn toàn shop", days.map((d) => (d.orders ?? undefined))), ...CHANNEL.flatMap(([k, , name]) => of("channel", k, name)), ...ADS.flatMap(([k, name]) => of("ads", `ads|${k}`, name)));
  }
  if (files.kol.length) {
    const by = new Map<string, DayOrders[]>();
    for (const f of files.kol) for (const r of f.rows) {
      const i = at.get(String(r.d)), name = String(r.name || r.who || "");
      if (i == null || !name || !shopeeAffStatusCounts(r.st)) continue;
      const c = by.get(name) ?? blank(files.kol);
      c[i] = (c[i] ?? 0) + num(r.n);
      by.set(name, c);
    }
    rows.push(...[...by].map(([name, c]) => orderRow("creator", name, c)).sort((a, b) => b.total - a.total));
  }
  for (const f of FAMILIES) if (files[f.file].length) rows.push(...familyRows(f, files[f.file], files.byDay, dates));
  if (files.flash.length) {
    const cells = blank(files.flash), money: (DayMoney | undefined)[] = dates.map(() => undefined);
    for (const f of files.flash) for (const r of f.rows) {
      const i = at.get(String(r.date));
      if (r.t === "day" && i != null) {
        // Không ai thấy, không ai mua: ngày đó shop không mở khung nào.
        cells[i] = num(r.orders) || num(r.impressions) ? num(r.orders) : null;
        money[i] = { sales: num(r.sales), cut: 0 };
      }
    }
    if (cells.some((c) => c != null)) rows.push(orderRow("flash", "Flash Sale của shop", cells, { money }));
  }
  // File đơn nạp trước 28/12/2026 chưa đếm số này.
  if (orders.length && orders.every((f) => f.rows.some((r) => r.t === "plat"))) {
    const cells = dates.map((d): DayOrders => (orders.some((f) => d >= f.from && d <= f.to) ? 0 : undefined));
    for (const f of orders) for (const r of f.rows) { const i = at.get(String(r.d)); if (r.t === "plat" && i != null) cells[i] = (cells[i] ?? 0) + num(r.n); }
    rows.push(orderRow("platform", "Đơn được Shopee bù tiền", cells));
  }
  return inGroupOrder(rows);
}
