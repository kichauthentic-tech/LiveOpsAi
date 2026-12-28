import { type SchedulePlatform, LEGACY_PLATFORM } from "../reportPlatform";
import { resolveCampBucketType, type CampOverrides } from "../campaignDays";
import { normalizeSkuName } from "../dataraw/monthlyProductSlice";
import type { StockRow } from "../dataraw/stockHistory";
import { addDays, eachDay } from "../dateUtils";
import { buildStages, campBars, markBigOrders } from "../timeline/build";
import type { TimelineData } from "../timeline/load";
import type { PromoDays } from "../timeline/shopee";
import { productStocks, stockBars, stockCoverage } from "../timeline/stock";
import type { FlashSlot, GiftSales, LaneKey, TimelineBar, TimelineDay } from "../timeline/types";

// Trang "Thay đổi trong tháng" của Report Tháng (27/12/2026): voucher, giảm giá bật tắt ngày nào, hàng hết / về ngày nào, và số đổi ra
// sao quanh ngày đó. Bản chụp giữ nguyên liệu (`ReportChanges`), phép so tính lúc đọc. Hai sàn dùng chung; nguồn: lib/timeline/load.ts.
// Đây là phép so trước / trong / sau, KHÔNG phải số đơn tăng thêm nhờ chương trình: nhiều thứ chạy cùng lúc.

export interface ChangeDay {
  date: string;
  /** TikTok: GMV. Shopee: doanh số đặt trừ đơn hủy (đơn hủy gồm cả hàng quà tặng Shopee ghi giá). */
  gmv: number;
  orders: number;
  /** TikTok: khách vào shop. Shopee: lượt nhấp vào sản phẩm. */
  visits: number | null;
  /** Shopee: doanh số đặt, phần hủy, phần trả hàng của ngày. */
  placed?: number;
  refunded?: number;
  /** Tiền Ads của ngày. Thiếu = không có số, hoặc bản chụp trước 28/12. */
  ads?: number;
}
export interface ChangeProgram { lane: LaneKey; name: string; start: string; end: string; orders: number; gmv: number; count?: number; endEstimated?: boolean; lifetime?: boolean; /** Đơn từng ngày của thanh gộp nhiều lần chạy. Chương trình một ngày thì `orders` đã là đơn của ngày đó. */ daily?: Record<string, number>; /** `daily` lấy từ file đơn từng ngày (0273), có số tới ngày này. */ dailyTo?: string }
export interface StockChange {
  kind: "out" | "in" | "idle";
  item: string;
  /** Phân loại bị hết; thiếu = cả sản phẩm. */
  variant?: string;
  start: string;
  end: string;
  /** Hết (hoặc ế) từ trước ngày đầu có số liệu kho. */
  fromStart?: boolean;
  /** Vẫn vậy ở ngày cuối có số liệu kho. */
  toEnd?: boolean;
  /** out: các phân loại khác còn bao nhiêu · in: số cái nhập · idle: tồn cuối kỳ. */
  qty: number;
  /** out theo phân loại: phân loại đó bán được bao nhiêu trước khi hết. */
  sold?: number;
  /** Bán ra theo ngày của cả sản phẩm (chỉ ngày khác 0). */
  daily: Record<string, number>;
}
/** Một đợt campaign shop đăng ký với sàn. `orders` null = sàn không cho biết số đơn. */
export interface PlatformRun { name: string; start: string; end: string; orders: number | null; gmv: number | null; products?: number; expired?: boolean }
/** Khung Flash Sale của shop, các ngày liền nhau gộp một dòng. */
export interface FlashRun { start: string; end: string; slots: FlashSlot[]; count: number; orders: number | null; gmv: number | null; views?: number; clicks?: number; /** Đơn từng ngày; null = không tách được; thiếu = bản chụp trước 28/12. */ daily?: Record<string, number> | null }
export interface ReportChanges {
  days: ChangeDay[];
  programs: ChangeProgram[];
  stock: StockChange[];
  stockCover: { start: string; end: string } | null;
  /** Tồn cuối kỳ của từng sản phẩm có bán, khoá = normalizeSkuName. Thiếu = bản chụp cũ hoặc sàn không có file tồn. */
  stockEnd?: Record<string, number>;
  camps: CampOverrides | null;
  /** Sàn của report — chọn lịch Campaign. Bản đã lưu trước 28/12 không có (các tháng đó hai sàn cùng lịch). */
  channel?: SchedulePlatform;
  gifts: GiftSales[];
  hasPromo: boolean;
  /** Shopee: giờ live và doanh số phiên theo ngày từ Sổ Ca, dùng khi tháng chưa có Live List. [ngày, giờ, doanh số] */
  live?: [string, number, number][];
  /** Campaign sàn của tháng, và các đợt trước có số đơn để so. Thiếu = chưa có file, hoặc bản chụp cũ. */
  platform?: PlatformRun[];
  flash?: FlashRun[];
  /** Shopee: đơn mỗi ngày theo loại khuyến mãi. Thiếu = TikTok, hoặc bản chụp trước 28/12. */
  promoDays?: PromoDays[];
  /** TikTok: MÓN bán mỗi ngày trong Flash Sale do sàn mở, chung mọi campaign. Đếm theo món, không theo đơn. */
  saleItems?: Record<string, number>;
}
/** Bản chụp trước 28/12 chưa có đơn Flash Sale từng ngày: cập nhật số liệu là có. */
export const lacksDaily = (c: ReportChanges | null | undefined): boolean => !!c?.flash?.some((f) => f.count > 1 && f.daily === undefined);

// ---------- dựng nguyên liệu ----------

const OUT_MAX = 1;
const OUT_DAYS = 3;
const VARIANT_MIN_SOLD = 3;
const MAX_STOCK = 12;

/** Các quãng ngày liên tiếp thoả `test`; hở tối đa 2 ngày (hàng hoàn về rồi bán ngay) vẫn tính là một quãng. */
function spells(days: string[], test: (d: string) => boolean): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  for (const d of days) {
    if (!test(d)) continue;
    const last = out[out.length - 1];
    if (last && d <= addDays(last.end, 3)) last.end = d;
    else out.push({ start: d, end: d });
  }
  return out.filter((r) => r.end >= addDays(r.start, OUT_DAYS - 1));
}

export function stockChanges(rows: StockRow[], sellers: Set<string>, brand: string): StockChange[] {
  const cov = stockCoverage(rows);
  if (!cov) return [];
  const products = productStocks(rows, brand);
  const out: { w: number; e: StockChange }[] = [];
  for (const p of products) {
    const days = [...p.stock.keys()], first = days[0], last = days[days.length - 1];
    const daily = Object.fromEntries([...p.sold].filter(([, n]) => n !== 0));
    const add = (w: number, e: Omit<StockChange, "item" | "daily">) => out.push({ w, e: { ...e, item: p.short, daily, ...(e.start === first ? { fromStart: true } : {}), ...(e.end === last ? { toEnd: true } : {}) } });
    const known = sellers.has(normalizeSkuName(p.product));
    const whole = p.totalSold > 0 || known ? spells(days, (d) => (p.stock.get(d) ?? 0) <= OUT_MAX) : [];
    for (const r of whole) add(p.totalSold * 2 + (known ? 6 : 0), { kind: "out", ...r, qty: 0 });
    if (p.variants > 1) {
      for (const s of p.skus.filter((x) => x.sold >= Math.max(VARIANT_MIN_SOLD, p.totalSold * 0.1))) {
        for (const r of spells(days, (d) => (s.stock.get(d) ?? 0) <= OUT_MAX)) {
          if (whole.some((w) => w.start <= r.end && w.end >= r.start)) continue;
          add(s.sold * 2, { kind: "out", variant: s.name, ...r, qty: p.stock.get(r.end) ?? 0, sold: s.sold });
        }
      }
    }
    for (const [d, q] of p.imported) {
      const before = p.stock.get(addDays(d, -1)) ?? 0;
      if (d === first || q < 20 || q < before * 1.5) continue;
      add(p.totalSold + 10, { kind: "in", start: d, end: last, qty: q });
    }
  }
  const picked = out.sort((a, b) => b.w - a.w).slice(0, MAX_STOCK).map((x) => x.e);
  const byShort = new Map(products.map((p) => [p.short, p]));
  const idle = stockBars(products, sellers, 40, normalizeSkuName).filter((b) => b.tone === "mid" && b.end === cov.end).map((b): StockChange => {
    const p = byShort.get(b.item!)!;
    return { kind: "idle", item: p.short, start: b.start, end: b.end, toEnd: true, ...(b.start === cov.start ? { fromStart: true } : {}), qty: p.stock.get(b.end) ?? 0, daily: {} };
  }).sort((a, b) => b.qty - a.qty).slice(0, 5);
  return [...picked, ...idle].sort((a, b) => a.start.localeCompare(b.start));
}

function stockEnd(rows: StockRow[], sellers: Set<string>, brand: string): Record<string, number> {
  const end = stockCoverage(rows)!.end;
  return Object.fromEntries(productStocks(rows, brand).map((p) => [normalizeSkuName(p.product), p] as const).filter(([k, p]) => p.totalSold > 0 || sellers.has(k)).map(([k, p]) => [k, p.stock.get(end) ?? 0]));
}

const has = (data: TimelineData, key: keyof TimelineData["sources"], month: string) => !!data.sources[key]?.months.some((m) => m.month === month && m.until);
const platformRun = (b: TimelineBar): PlatformRun => ({ name: b.name, start: b.start, end: b.end, orders: b.orders, gmv: b.gmv, ...(b.products ? { products: b.products } : {}), ...(b.idle ? { expired: true } : {}) });
const flashRun = (b: TimelineBar): FlashRun => ({ start: b.start, end: b.end, slots: b.slots ?? [], count: b.count ?? 1, orders: b.orders, gmv: b.gmv, ...(b.views != null ? { views: b.views } : {}), ...(b.clicks != null ? { clicks: b.clicks } : {}), daily: b.daily ?? null });

/** Đọc hỏng một nguồn thì phải báo lỗi: chụp thiếu mà im lặng là report thiếu mục không ai biết. */
export function buildReportChanges(data: TimelineData, month: string, brand: string, channel: SchedulePlatform): ReportChanges {
  const broken = Object.values(data.sources).find((s) => s.error && s.key !== "ads");
  if (broken) throw new Error(broken.error);
  const last = data.days[data.days.length - 1]?.date ?? "", first = `${month}-01`;
  const inMonth = (b: TimelineBar) => b.start <= last && b.end >= first;
  const flash = data.promos.bars.filter((b) => b.lane === "flash" && !b.undated && inMonth(b)).map(flashRun);
  return {
    days: data.days.filter((d) => d.gmv != null).map((d) => ({ date: d.date, gmv: Math.max(0, d.gmv! - (d.cancelled ?? 0)), orders: d.orders ?? 0, visits: d.clicks ?? d.visitors ?? null, ...(d.cancelled != null || d.refunded != null ? { placed: d.gmv!, refunded: d.refunded ?? 0 } : {}), ...(d.ads != null ? { ads: d.ads } : {}) })),
    programs: data.promos.bars.filter((b) => b.orders != null && !b.undated).map((b) => ({
      lane: b.lane, name: b.name, start: b.start, end: b.end, orders: b.orders!, gmv: b.gmv ?? 0,
      ...(b.count && b.count > 1 ? { count: b.count } : {}), ...(b.endEstimated ? { endEstimated: true } : {}), ...(b.lifetime ? { lifetime: true } : {}), ...(b.daily && (b.start !== b.end || b.dailyTo) ? { daily: b.daily } : {}), ...(b.daily && b.dailyTo ? { dailyTo: b.dailyTo } : {})
    })),
    stock: stockChanges(data.stock, data.sellers, brand),
    stockCover: stockCoverage(data.stock),
    ...(data.stock.length ? { stockEnd: stockEnd(data.stock, data.sellers, brand) } : {}),
    camps: data.camps[month] ?? null,
    channel,
    gifts: data.gifts,
    ...(has(data, "campaign", month) ? { platform: data.platform.filter((b) => b.start <= last && (inMonth(b) || b.orders != null)).map(platformRun) } : {}),
    ...(flash.length ? { flash } : {}),
    ...(data.promoTypes ? { promoDays: data.promoTypes } : {}),
    ...(data.saleItems ? { saleItems: data.saleItems } : {}),
    hasPromo: [data.sources.promo, data.sources.voucher].some((s) => s?.months.some((m) => m.month === month && m.until))
  };
}

// ---------- phép so ----------

export interface Rate { perDay: number; days: number; /** Phương sai mẫu của số mỗi ngày. */ spread: number }
export type Move = "up" | "down" | "flat";

export function rateOf(values: number[]): Rate | null {
  if (values.length < 2) return null;
  const m = values.reduce((a, b) => a + b, 0) / values.length;
  return { perDay: m, days: values.length, spread: values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1) };
}
/** Đổi thật hay chỉ là dao động ngày: phải lệch từ 10% và quá 2 lần sai số của hiệu. Số đếm nhỏ thì phương sai không nhỏ hơn chính nó. */
export function moveOf(a: Rate, b: Rate): Move {
  const diff = b.perDay - a.perDay;
  const err = Math.sqrt(Math.max(a.spread, a.perDay) / a.days + Math.max(b.spread, b.perDay) / b.days);
  if (Math.abs(diff) < a.perDay * 0.1 || Math.abs(diff) < err * 2) return "flat";
  return diff > 0 ? "up" : "down";
}

const WINDOW = 7;

export interface ProgramImpact extends ChangeProgram {
  /** % đơn của shop trong những ngày chạy có dùng chương trình. */
  share: number | null;
  before: Rate | null;
  during: Rate | null;
  after: Rate | null;
  /** Bật khi chạy so với trước; tắt so với lúc chạy. null = không có ngày để so. */
  on: Move | null;
  off: Move | null;
  /** Chỉ chạy trong ngày campaign: không có ngày thường để so. */
  campOnly: boolean;
}

export const isCampDay = (date: string, platform: SchedulePlatform, camps: CampOverrides | null): boolean => resolveCampBucketType(date, platform, camps ?? undefined) !== "daily";

export function programImpact(p: ChangeProgram, days: ChangeDay[], platform: SchedulePlatform, camps: CampOverrides | null): ProgramImpact {
  const run = days.filter((d) => d.date >= p.start && d.date <= p.end);
  const normal = days.filter((d) => !isCampDay(d.date, platform, camps));
  const orders = (ds: ChangeDay[]) => rateOf(ds.map((d) => d.orders));
  // Bị tắt giữa chừng: file không ghi ngày tắt thật ⇒ không biết ngày nào còn chạy, không so.
  const during = p.endEstimated ? null : orders(normal.filter((d) => d.date >= p.start && d.date <= p.end));
  const before = orders(normal.filter((d) => d.date < p.start).slice(-WINDOW));
  const after = p.endEstimated ? null : orders(normal.filter((d) => d.date > p.end).slice(0, WINDOW));
  const shop = run.reduce((a, d) => a + d.orders, 0);
  const share = !p.lifetime && !p.endEstimated && shop > 0 && p.orders <= shop ? (p.orders / shop) * 100 : null;
  return {
    ...p, share, before, during, after,
    on: before && during ? moveOf(before, during) : null,
    off: during && after ? moveOf(during, after) : null,
    campOnly: run.length > 0 && run.every((d) => isCampDay(d.date, platform, camps))
  };
}

const inData = (p: { start: string; end: string }, days: ChangeDay[]) => days.length > 0 && p.start <= days[days.length - 1].date && p.end >= days[0].date;

export function programImpacts(c: ReportChanges, max = 12): { rows: ProgramImpact[]; zero: ChangeProgram[]; hidden: number } {
  // Flash Sale có bảng riêng theo khung giờ: chạy vài giờ nên so đơn theo ngày không nói được gì.
  const live = c.programs.filter((p) => inData(p, c.days) && !(c.flash && p.lane === "flash"));
  const sold = live.filter((p) => p.orders > 0).sort((a, b) => b.orders - a.orders);
  return { rows: sold.slice(0, max).map((p) => programImpact(p, c.days, c.channel ?? LEGACY_PLATFORM, c.camps)), zero: live.filter((p) => p.orders === 0 && p.lane !== "flash"), hidden: Math.max(0, sold.length - max) };
}

// ---------- hàng trên biểu đồ ----------

/** Tên bỏ phần ngày giờ ops ghi kèm ("(24/12 10:00) MUA 1 TẶNG 1", "(LIVE 12/12) Quà tặng miễn phí (10:00 - 22:00)"): cùng một chương trình bật nhiều buổi. */
export const runName = (name: string): string => programName(name).replace(/^\s*\([^)]*\d{1,2}[/.]\d{1,2}[^)]*\)\s*/, "").replace(/\s*\(\s*\d{1,2}:\d{2}[^)]*\)\s*$/, "").replace(/[\s.]+$/, "").trim() || name;

export interface RunRow {
  lane: LaneKey;
  name: string;
  /** Các quãng chạy không tách được đơn theo ngày. */
  bars: { start: string; end: string; endEstimated?: boolean }[];
  /** Đơn của từng ngày biết được. */
  daily: Record<string, number>;
  orders: number;
  lifetime?: boolean;
}
/** Mỗi chương trình một hàng, gộp các lần chạy cùng tên. Đơn theo ngày chỉ có ở lần chạy gọn trong một ngày. */
export function programRuns(c: ReportChanges): { rows: RunRow[]; zero: RunRow[] } {
  if (!c.days.length) return { rows: [], zero: [] };
  const a = c.days[0].date, z = c.days[c.days.length - 1].date, by = new Map<string, RunRow>();
  for (const p of c.programs.filter((x) => inData(x, c.days) && !(c.flash && x.lane === "flash"))) {
    const name = runName(p.name), key = `${p.lane}|${name.toLowerCase()}`, whole = !p.dailyTo || p.dailyTo >= (p.end < z ? p.end : z);
    // File đơn từng ngày dừng trước ngày cuối của report: thiếu ngày thì ô và tổng đều sai, giữ thanh cả đợt.
    const daily = (whole ? p.daily : undefined) ?? (p.start === p.end && !p.lifetime ? { [p.start]: p.orders } : null);
    const r = by.get(key) ?? { lane: p.lane, name, bars: [], daily: {}, orders: 0 };
    by.set(key, r);
    if (p.lifetime && !daily) r.lifetime = true;
    if (daily) { for (const [d, n] of Object.entries(daily)) if (d >= a && d <= z) { r.daily[d] = (r.daily[d] ?? 0) + n; r.orders += n; } }
    else { r.bars.push({ start: p.start, end: p.end, ...(p.endEstimated ? { endEstimated: true } : {}) }); r.orders += p.orders; }
  }
  const all = [...by.values()].sort((x, y) => y.orders - x.orders);
  return { rows: all.filter((r) => r.orders > 0), zero: all.filter((r) => r.orders === 0) };
}

export interface PlatformRow extends PlatformRun { days: number; perDay: number | null; /** % doanh số toàn shop trong đúng những ngày đó. */ share: number | null }
/** Campaign sàn chạy trong kỳ, và các đợt trước có số đơn. Đơn, doanh số là của cả đợt, sàn không tách theo ngày. */
export function platformRows(c: ReportChanges): { now: PlatformRow[]; before: PlatformRow[] } {
  if (!c.platform?.length || !c.days.length) return { now: [], before: [] };
  const a = c.days[0].date, z = c.days[c.days.length - 1].date;
  const rows = c.platform.map((p): PlatformRow => {
    const days = eachDay(p.start, p.end).length, ds = c.days.filter((d) => d.date >= p.start && d.date <= p.end), shop = ds.reduce((t, d) => t + d.gmv, 0);
    return { ...p, days, perDay: p.orders == null ? null : p.orders / days, share: p.gmv != null && ds.length === days && shop > 0 && p.gmv <= shop ? (p.gmv / shop) * 100 : null };
  });
  return { now: rows.filter((r) => r.start <= z && r.end >= a).sort((x, y) => +(x.orders == null) - +(y.orders == null) || x.start.localeCompare(y.start)), before: rows.filter((r) => r.end < a && r.orders != null).sort((x, y) => y.start.localeCompare(x.start)) };
}

export interface StockImpact extends StockChange {
  before: Rate | null;
  during: Rate | null;
  /** Đơn cả shop trong đúng hai quãng ngày đó, để biết hàng này giảm riêng hay cả shop cùng giảm. */
  shopBefore: Rate | null;
  shopDuring: Rate | null;
  /** Bán trước đó quá ít để kết luận. */
  thin: boolean;
}

export function stockImpact(e: StockChange, c: ReportChanges): StockImpact {
  const cover = c.stockCover;
  const normal = cover ? c.days.filter((d) => !isCampDay(d.date, c.channel ?? LEGACY_PLATFORM, c.camps) && d.date >= cover.start && d.date <= cover.end) : [];
  // Ngày bắt đầu còn bán được tới khi hết / hàng về giữa ngày ⇒ không thuộc quãng nào.
  const a = normal.filter((d) => d.date < e.start).slice(-WINDOW), b = normal.filter((d) => d.date > e.start && d.date <= e.end).slice(0, WINDOW * 2);
  const units = (ds: ChangeDay[]) => rateOf(ds.map((d) => Math.max(0, e.daily[d.date] ?? 0)));
  const orders = (ds: ChangeDay[]) => rateOf(ds.map((d) => d.orders));
  const before = e.kind === "idle" ? null : units(a), during = e.kind === "idle" ? null : units(b);
  return { ...e, before, during, shopBefore: orders(a), shopDuring: orders(b), thin: !before || !during || before.perDay * before.days + during.perDay * during.days < 10 };
}

export interface StageRow {
  start: string;
  end: string;
  /** Tên đợt campaign; "" = quãng giữa các đợt. */
  camp: string;
  days: number;
  gmv: number;
  orders: number;
  visits: number | null;
  /** Đơn ÷ khách (TikTok) hoặc đơn ÷ lượt nhấp (Shopee), %. */
  conv: number | null;
  aov: number | null;
  hours: number;
  gmvPerHour: number | null;
  tone: "high" | "low" | "normal";
  started: string[];
  out: string[];
}

/** Tháng chia thành từng giai đoạn: mỗi đợt campaign, và các quãng giữa (tách đôi khi doanh số đổi hẳn). */
export function stageRows(c: ReportChanges, live: Map<string, { hours: number; liveGmv: number }>): StageRow[] {
  if (c.days.length < 2) return [];
  const byDate = new Map(c.days.map((d) => [d.date, d]));
  const td = markBigOrders(c.days.map((d): TimelineDay => ({
    date: d.date, gmv: d.gmv, live: null, card: null, other: null, orders: d.orders, visitors: d.visits, platformPct: null, ads: null,
    hours: live.get(d.date)?.hours ?? 0, zeroHours: 0, liveGmv: live.get(d.date)?.liveGmv ?? null
  })));
  const camps = campBars(td[0].date, td[td.length - 1].date, c.channel ?? LEGACY_PLATFORM, () => c.camps ?? undefined);
  return buildStages(td, camps).map((s) => {
    const ds = [...byDate.values()].filter((d) => d.date >= s.start && d.date <= s.end);
    const sum = (f: (d: ChangeDay) => number) => ds.reduce((a, d) => a + f(d), 0);
    const gmv = sum((d) => d.gmv), orders = sum((d) => d.orders), visits = ds.every((d) => d.visits == null) ? null : sum((d) => d.visits ?? 0);
    const hours = ds.reduce((a, d) => a + (live.get(d.date)?.hours ?? 0), 0), liveGmv = ds.reduce((a, d) => a + (live.get(d.date)?.liveGmv ?? 0), 0);
    const inside = (x: { start: string }) => x.start >= s.start && x.start <= s.end;
    return {
      start: s.start, end: s.end, camp: camps.some((b) => b.name === s.label) ? s.label : "", days: ds.length,
      gmv: gmv / ds.length, orders: orders / ds.length, visits: visits == null ? null : visits / ds.length, conv: visits ? (orders / visits) * 100 : null,
      aov: orders > 0 ? gmv / orders : null, hours: hours / ds.length, gmvPerHour: hours > 0 ? liveGmv / hours : null, tone: s.tone,
      started: c.programs.filter((p) => inside(p) && p.orders > 0).sort((a, b) => b.orders - a.orders).map((p) => p.name),
      out: c.stock.filter((e) => e.kind === "out" && !e.fromStart && inside(e)).map((e) => (e.variant ? `${e.item} ${e.variant}` : e.item))
    };
  });
}

/** Shopee: doanh số đặt → trừ quà tặng ghi giá, đơn hủy khác, trả hàng. null = file không có phần hủy / trả. */
export function moneyLeft(c: ReportChanges): { placed: number; gift: number; cancel: number; refund: number; left: number } | null {
  if (!c.days.some((d) => d.placed != null)) return null;
  const placed = c.days.reduce((a, d) => a + (d.placed ?? d.gmv), 0), net = c.days.reduce((a, d) => a + d.gmv, 0), refund = c.days.reduce((a, d) => a + (d.refunded ?? 0), 0);
  const gift = Math.min(c.gifts.reduce((a, g) => a + g.sales, 0), placed - net);
  return { placed, gift, cancel: placed - net - gift, refund, left: Math.max(0, net - refund) };
}

/** Mốc chốt số: bỏ ngày sau mốc và mọi thứ bắt đầu sau mốc. Đơn của chương trình là số cả kỳ của file, không cắt được. */
export function cutChanges(c: ReportChanges | null, cutoff: string | null): ReportChanges | null {
  if (!c || !cutoff) return c;
  return { ...c, days: c.days.filter((d) => d.date <= cutoff), programs: c.programs.filter((p) => p.start <= cutoff), stock: c.stock.filter((e) => e.start <= cutoff), ...(c.platform ? { platform: c.platform.filter((p) => p.start <= cutoff) } : {}), ...(c.flash ? { flash: c.flash.filter((p) => p.start <= cutoff) } : {}), ...(c.live ? { live: c.live.filter(([d]) => d <= cutoff) } : {}) };
}

/** Tên ops tự đặt "GIA - 16-23/12 - Gia Daily": loại và ngày đã có cột riêng ⇒ chỉ giữ phần tên. */
export const programName = (name: string): string => name.replace(/^\p{Lu}{2,8}\s*-\s*[\d/\-\s]+(?:\d{1,2}h)?\s*-\s*(?=\S)/u, "").trim() || name;
