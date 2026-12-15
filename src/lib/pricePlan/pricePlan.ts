// Giá dự kiến theo sản phẩm (10/12). Lõi thuần — không đụng DB/React.
//
// Mô hình: giá khách trả = giá bày của shop trong ngày (đã gồm chương trình giá + flash) trừ MỘT lớp giảm do sàn chịu
// (voucher sàn / Extra; lấy lớp giảm sâu nhất đang chạy, KHÔNG cộng dồn các lớp sàn) — theo mô hình trong Franklin T12.
// Combo mua 2–3 món, voucher shop theo đơn và quà tặng KHÔNG nằm trong giá một món: chúng kéo giá thấp hơn dự kiến ở một số đơn,
// nên ghi ở cột lưu ý chứ không trừ vào đây. Giá thực tế (file Sản Phẩm) = doanh số ÷ số món, theo kỳ của file.
import type { SkuHistoryRow, SkuPeriodPerf } from "../sku/skuHistory";
import { perfIn } from "../sku/skuHistory";

export interface PlanProduct {
  name: string;
  /** Từ khoá khớp tên sản phẩm trong file Sản Phẩm: mọi từ phải có mặt (không phân biệt hoa thường/dấu). */
  match: string;
  floor: number | null;
  /** ngày "YYYY-MM-DD" → giá bày của shop. Ngày không có giá = không bán/không có chương trình. */
  prices: Record<string, number>;
}

export interface PlanLayer {
  name: string;
  /** 0.25 = 25%. */
  pct: number;
  /** Mức giảm tối đa (đ) — null = không trần. */
  cap: number | null;
  from: string;
  to: string;
  /** "" hoặc "Tất cả" = mọi sản phẩm; "áo, vợt" = chỉ sản phẩm khớp từ khoá; "Trừ áo" = mọi sản phẩm trừ khớp từ khoá. */
  scope: string;
}

export interface PricePlan {
  products: PlanProduct[];
  layers: PlanLayer[];
  /** ± quanh giá dự kiến còn coi là bình thường (0.08 = 8%). */
  bandPct: number;
}

export const DEFAULT_BAND_PCT = 0.08;
/** Dưới số món này thì giá thực tế một sản phẩm quá nhiễu (vài đơn) — không cảnh báo. */
export const MIN_ITEMS_FOR_FLAG = 10;

const stripMarks = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d");

/** Mọi từ của `keyword` đều có trong `text` (bỏ dấu, không phân biệt hoa thường). */
export function matchesKeyword(text: string, keyword: string): boolean {
  const t = stripMarks(text);
  const words = stripMarks(keyword).split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => t.includes(w));
}

export function scopeApplies(scope: string, product: Pick<PlanProduct, "name" | "match">): boolean {
  const raw = scope.trim();
  if (!raw || /^(tat ca|all)$/.test(stripMarks(raw))) return true;
  const exclude = /^tru\s/.test(stripMarks(raw));
  const list = raw.replace(/^tr[uừ]\s+/i, "").split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  const hit = list.some((k) => matchesKeyword(`${product.name} ${product.match}`, k));
  return exclude ? !hit : hit;
}

/** Lớp giảm của sàn sâu nhất áp lên sản phẩm vào ngày đó (số tiền đ), 0 nếu không có. */
export function platformDiscount(product: PlanProduct, layers: PlanLayer[], date: string, shownPrice: number): { amount: number; layer: PlanLayer | null } {
  let best = { amount: 0, layer: null as PlanLayer | null };
  for (const l of layers) {
    if (date < l.from || date > l.to || !scopeApplies(l.scope, product)) continue;
    const raw = shownPrice * l.pct;
    const amount = Math.round(l.cap != null && l.cap > 0 ? Math.min(raw, l.cap) : raw);
    if (amount > best.amount) best = { amount, layer: l };
  }
  return best;
}

export interface DayPrice {
  shown: number;
  discount: number;
  layer: PlanLayer | null;
  final: number;
  belowFloor: boolean;
}

export function priceOnDay(product: PlanProduct, layers: PlanLayer[], date: string): DayPrice | null {
  const shown = product.prices[date];
  if (!(shown > 0)) return null;
  const { amount, layer } = platformDiscount(product, layers, date, shown);
  const final = shown - amount;
  return { shown, discount: amount, layer, final, belowFloor: product.floor != null && final < product.floor };
}

export interface PeriodPrice {
  days: number;
  avg: number;
  min: number;
  max: number;
  daysBelowFloor: number;
}

/** Giá khách trả bình quân (mỗi ngày một phần như nhau) trong [from, to] — chỉ tính ngày có giá bày. */
export function priceOverPeriod(product: PlanProduct, layers: PlanLayer[], from: string, to: string): PeriodPrice | null {
  const vals: number[] = [];
  let below = 0;
  for (const d of Object.keys(product.prices).sort()) {
    if (d < from || d > to) continue;
    const p = priceOnDay(product, layers, d);
    if (!p) continue;
    vals.push(p.final);
    if (p.belowFloor) below++;
  }
  if (!vals.length) return null;
  return { days: vals.length, avg: vals.reduce((a, b) => a + b, 0) / vals.length, min: Math.min(...vals), max: Math.max(...vals), daysBelowFloor: below };
}

export type Verdict = "ok" | "low" | "high" | "few" | "none";

export interface ActualPrice {
  items: number;
  sales: number;
  /** sales ÷ items, 0 nếu chưa có món nào. */
  avg: number;
}

/** Gộp các dòng sản phẩm của file khớp từ khoá, trong các kỳ đã chọn. */
export function actualPriceFor(rows: SkuHistoryRow[], keyword: string, periodKeys: string[]): ActualPrice {
  let items = 0;
  let sales = 0;
  for (const r of rows) {
    if (!matchesKeyword(r.name, keyword)) continue;
    const p: SkuPeriodPerf = perfIn(r, periodKeys);
    items += p.items;
    sales += p.sales;
  }
  return { items, sales, avg: items > 0 ? sales / items : 0 };
}

/** So giá thực tế với giá dự kiến. "few" = quá ít món để kết luận; "none" = chưa có số liệu bán. */
export function judge(expected: number, actual: ActualPrice, bandPct: number): { verdict: Verdict; deviation: number | null } {
  if (actual.items <= 0 || actual.avg <= 0) return { verdict: "none", deviation: null };
  const deviation = actual.avg / expected - 1;
  if (actual.items < MIN_ITEMS_FOR_FLAG) return { verdict: "few", deviation };
  if (deviation > bandPct) return { verdict: "high", deviation };
  if (deviation < -bandPct) return { verdict: "low", deviation };
  return { verdict: "ok", deviation };
}

// ───────────── Đọc file Excel mẫu ─────────────

const pad = (n: number) => String(n).padStart(2, "0");

/** Ô ngày của Excel (Date | "2026-12-10" | "10/12/2026" | số serial) → "YYYY-MM-DD" hoặc null. */
export function isoOfCell(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === "number" && v > 40000 && v < 60000) {
    const d = new Date(Math.round((v - 25569) * 86400000));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  if (typeof v === "string") {
    const s = v.trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  }
  return null;
}

const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^\d.,-]/g, "").replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) && v.trim() !== "" ? n : null;
  }
  return null;
};

export interface ParseResult {
  plan: PricePlan | null;
  errors: string[];
  warnings: string[];
}

/**
 * Sheet "Giá": hàng 1 = tiêu đề [Sản phẩm, Từ khoá khớp, Giá sàn, <ngày>, <ngày>, ...]; mỗi hàng sau là một sản phẩm.
 * Sheet "Giảm của sàn": [Tên, % giảm, Giảm tối đa, Từ ngày, Đến ngày, Áp cho]. % giảm nhập 25 hoặc 25% hoặc 0,25 đều được.
 */
export function parsePricePlan(priceRows: unknown[][], layerRows: unknown[][]): ParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const head = priceRows[0] ?? [];
  const dateCols: { col: number; iso: string }[] = [];
  head.forEach((c, i) => {
    if (i < 3) return;
    const iso = isoOfCell(c);
    if (iso) dateCols.push({ col: i, iso });
  });
  if (!dateCols.length) errors.push('Sheet "Giá" chưa có cột ngày (từ cột D trở đi, hàng 1 là ngày).');
  const products: PlanProduct[] = [];
  priceRows.slice(1).forEach((r, idx) => {
    const name = String(r[0] ?? "").trim();
    if (!name) return;
    const prices: Record<string, number> = {};
    for (const { col, iso } of dateCols) {
      const p = num(r[col]);
      if (p != null && p > 0) prices[iso] = p;
    }
    if (!Object.keys(prices).length) {
      warnings.push(`Dòng ${idx + 2} "${name}": không có giá ngày nào — bỏ qua.`);
      return;
    }
    const floor = num(r[2]);
    products.push({ name, match: String(r[1] ?? "").trim() || name, floor: floor != null && floor > 0 ? floor : null, prices });
  });
  if (!products.length && !errors.length) errors.push('Sheet "Giá" chưa có sản phẩm nào.');
  const layers: PlanLayer[] = [];
  layerRows.slice(1).forEach((r, idx) => {
    const name = String(r[0] ?? "").trim();
    if (!name) return;
    let pct = num(r[1]);
    const from = isoOfCell(r[3]);
    const to = isoOfCell(r[4]);
    if (pct == null || from == null || to == null) {
      warnings.push(`Giảm của sàn, dòng ${idx + 2} "${name}": thiếu % hoặc ngày — bỏ qua.`);
      return;
    }
    if (pct > 1) pct /= 100;
    const cap = num(r[2]);
    layers.push({ name, pct, cap: cap != null && cap > 0 ? cap : null, from, to, scope: String(r[5] ?? "").trim() });
  });
  if (errors.length) return { plan: null, errors, warnings };
  return { plan: { products, layers, bandPct: DEFAULT_BAND_PCT }, errors, warnings };
}

/** Tháng "YYYY-MM" suy từ các ngày có giá (ngày xuất hiện nhiều nhất). */
export function monthOfPlan(plan: PricePlan): string | null {
  const count: Record<string, number> = {};
  for (const p of plan.products) for (const d of Object.keys(p.prices)) count[d.slice(0, 7)] = (count[d.slice(0, 7)] ?? 0) + 1;
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

export function planDateRange(plan: PricePlan): { from: string; to: string } | null {
  const all = plan.products.flatMap((p) => Object.keys(p.prices)).sort();
  return all.length ? { from: all[0], to: all[all.length - 1] } : null;
}
