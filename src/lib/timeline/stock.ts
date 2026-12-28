import type { StockRow } from "../dataraw/stockHistory";
import { addDays } from "../dateUtils";
import { daysBetween, vn } from "./dates";
import type { TimelineBar } from "./types";

// Tồn kho theo SKU × ngày → sự kiện hàng của từng sản phẩm. Chỉ kết luận trong khoảng ngày file phủ.

const OUT_MAX = 2; // còn ≤ 2 cái (hàng hoàn, lệch đồng bộ) coi như hết
const OUT_DAYS = 3; // hết ít nhất 3 ngày mới thành sự kiện
const MAIN_SHARE = 0.7; // các phân loại chiếm 70% lượng bán = phân loại chính
const IDLE_MIN_STOCK = 30;
const IDLE_DAYS = 10;

export interface ProductStock {
  product: string;
  short: string;
  /** date → tồn cả sản phẩm cuối ngày. */
  stock: Map<string, number>;
  sold: Map<string, number>;
  imported: Map<string, number>;
  /** date → tồn của nhóm phân loại bán chính. */
  mainStock: Map<string, number>;
  mainVariants: string[];
  variants: number;
  /** Từng phân loại: bán bao nhiêu, tồn cuối mỗi ngày. */
  skus: { name: string; sold: number; stock: Map<string, number> }[];
  totalSold: number;
}

/** Tên listing TikTok dài và nhồi từ khoá ⇒ bỏ phần quảng cáo, giữ tối đa `max` ký tự, cắt theo từ. */
export function shortProduct(name: string, max = 34, drop: string[] = []): string {
  let s = name.replace(/^\s*[[(【][^\])】]*[\])】]\s*/, "").split(/\s[–—|]\s|\s-\s|[|,–—]/)[0];
  s = s.replace(/chính hãng|cao cấp|chuyên nghiệp|unisex|nam nữ|người lớn/giu, " ").split(" ").filter((w, i) => i === 0 || !drop.includes(w.toLowerCase())).join(" ").replace(/\s+/g, " ").trim();
  if (!s) s = name.trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return (cut.lastIndexOf(" ") > max * 0.6 ? cut.slice(0, cut.lastIndexOf(" ")) : cut).trim() + "…";
}

export function stockCoverage(rows: StockRow[]): { start: string; end: string } | null {
  if (!rows.length) return null;
  return { start: rows.reduce((a, r) => (r.date < a ? r.date : a), rows[0].date), end: rows.reduce((a, r) => (r.date > a ? r.date : a), rows[0].date) };
}

/** Từ có ở hầu hết listing của brand ("Pickleball", tên brand) không giúp phân biệt món nào. Chỉ xét từ ≥ 8 chữ (không phải tiếng Việt đơn). */
function commonWords(names: string[], brand: string): string[] {
  const n = new Map<string, number>();
  for (const name of names) for (const w of new Set(name.toLowerCase().split(/\s+/))) n.set(w, (n.get(w) ?? 0) + 1);
  return [...(brand ? [brand.toLowerCase()] : []), ...[...n].filter(([w, c]) => w.length >= 8 && names.length >= 8 && c >= names.length * 0.5).map(([w]) => w)];
}

export function productStocks(rows: StockRow[], brand = ""): ProductStock[] {
  const cov = stockCoverage(rows);
  if (!cov) return [];
  const days = daysBetween(cov.start, cov.end);
  const byProduct = new Map<string, Map<string, StockRow[]>>();
  for (const r of rows) {
    const skus = byProduct.get(r.product) ?? new Map<string, StockRow[]>();
    skus.set(r.skuId, [...(skus.get(r.skuId) ?? []), r]);
    byProduct.set(r.product, skus);
  }
  const drop = commonWords([...byProduct.keys()], brand);
  const out: ProductStock[] = [];
  for (const [product, skus] of byProduct) {
    const p: ProductStock = { product, short: shortProduct(product, 34, drop), stock: new Map(), sold: new Map(), imported: new Map(), mainStock: new Map(), mainVariants: [], variants: skus.size, skus: [], totalSold: 0 };
    const soldOf = [...skus.entries()].map(([id, list]) => ({ id, name: list[0].variant, sold: list.reduce((a, r) => a + Math.max(0, r.sold), 0) })).sort((a, b) => b.sold - a.sold);
    p.totalSold = soldOf.reduce((a, s) => a + s.sold, 0);
    const main = new Set<string>();
    let acc = 0;
    for (const s of soldOf) {
      if (p.totalSold === 0 || acc >= p.totalSold * MAIN_SHARE) break;
      main.add(s.id);
      p.mainVariants.push(s.name);
      acc += s.sold;
    }
    for (const [id, list] of skus) {
      const at = new Map(list.map((r) => [r.date, r]));
      const own = new Map<string, number>();
      p.skus.push({ name: list[0].variant, sold: list.reduce((a, r) => a + Math.max(0, r.sold), 0), stock: own });
      // SKU xuất hiện sau đầu kỳ (listing mới tạo) ⇒ trước đó chưa có hàng.
      let cur = 0;
      for (const d of days) {
        const r = at.get(d);
        if (r) {
          cur = r.stock;
          if (r.sold) p.sold.set(d, (p.sold.get(d) ?? 0) + r.sold);
          if (r.imported) p.imported.set(d, (p.imported.get(d) ?? 0) + r.imported);
        }
        own.set(d, cur);
        p.stock.set(d, (p.stock.get(d) ?? 0) + cur);
        if (main.has(id)) p.mainStock.set(d, (p.mainStock.get(d) ?? 0) + cur);
      }
    }
    out.push(p);
  }
  // Tên rút gọn trùng nhau ⇒ cắt dài hơn; vẫn trùng (cùng mẫu, mỗi màu một listing) ⇒ thêm phần cuối của tên, thường là màu.
  const clash = () => { const n = new Map<string, number>(); for (const p of out) n.set(p.short, (n.get(p.short) ?? 0) + 1); return out.filter((p) => n.get(p.short)! > 1); };
  for (const p of clash()) p.short = shortProduct(p.product, 52, drop);
  for (const p of clash()) {
    const tail = p.product.split(/[|–—]|\s-\s/).pop()!.trim();
    if (tail && !p.short.includes(tail)) p.short = `${p.short.replace(/…$/, "")} ${tail}`;
  }
  return out.sort((a, b) => b.totalSold - a.totalSold);
}

function runs(days: string[], test: (d: string) => boolean): { start: string; end: string; n: number }[] {
  const out: { start: string; end: string; n: number }[] = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (!test(d)) continue;
    if (last && addDays(last.end, 1) === d) { last.end = d; last.n++; } else out.push({ start: d, end: d, n: 1 });
  }
  return out;
}

/**
 * Sự kiện hàng của các sản phẩm đáng nói: hết hàng · hết các phân loại bán chính · hàng về · còn nhiều mà không ra đơn.
 * `sellers` = tên sản phẩm bán được theo file Sản Phẩm (tháng này hoặc tháng trước): hàng hết suốt kỳ thì file tồn không có
 * lượt bán nào, phải nhờ danh sách này mới biết nó từng là hàng bán được.
 */
export function stockBars(products: ProductStock[], sellers: Set<string> = new Set(), max = 8, norm: (name: string) => string = (s) => s): TimelineBar[] {
  if (!products.length) return [];
  const days = [...products[0].stock.keys()];
  const topSold = products.filter((p) => p.totalSold > 0).slice(0, 15);
  const cand = products.filter((p) => topSold.includes(p) || sellers.has(norm(p.product)));
  const scored: { w: number; bar: TimelineBar }[] = [];
  cand.forEach((p, i) => {
    const w = p.totalSold + (sellers.has(norm(p.product)) ? 3 : 0);
    const add = (name: string, start: string, end: string, tone: "ok" | "mid" | "bad", detail: string, weight: number) =>
      scored.push({ w: weight, bar: { id: `s${i}${tone}${start}`, lane: "stock", name, start, end, orders: null, gmv: null, tone, detail, item: p.short } });
    const isOut = (d: string) => (p.stock.get(d) ?? 0) <= OUT_MAX;
    const out = runs(days, isOut).filter((r) => r.n >= OUT_DAYS);
    out.forEach((r) => add(`Hết ${p.short}`, r.start, r.end, "bad", r.start === days[0] ? "Hết từ trước kỳ có số liệu" : `Còn ${vn(p.stock.get(addDays(r.start, -1)) ?? 0)} sản phẩm hôm trước`, w * 2 + r.n));
    if (p.variants > 2 && p.mainVariants.length) {
      const thin = runs(days, (d) => !isOut(d) && (p.mainStock.get(d) ?? 0) <= OUT_MAX).filter((r) => r.n >= OUT_DAYS);
      thin.forEach((r) => add(`Hết loại bán chính: ${p.short}`, r.start, r.end, "bad", p.mainVariants.slice(0, 4).join(", "), w * 1.5 + r.n));
    }
    // Hàng ít phân loại (vợt 14mm / 16mm): một phân loại bán tốt hết trong khi loại kia còn cũng là chuyện đáng nói.
    if (p.variants >= 2 && p.variants <= 3) {
      for (const s of p.skus.filter((x) => x.sold >= Math.max(3, p.totalSold * 0.25))) {
        for (const r of runs(days, (d) => !isOut(d) && (s.stock.get(d) ?? 0) <= OUT_MAX).filter((x) => x.n >= OUT_DAYS))
          add(`Hết ${p.short} ${s.name}`, r.start, r.end, "bad", `Loại khác còn ${vn(p.stock.get(r.end) ?? 0)} sản phẩm`, s.sold * 2 + r.n);
      }
    }
    // Hàng về: nhập trong ngày ≥ 20 cái và ít nhất gấp rưỡi tồn hôm trước (bỏ hàng hoàn, bù lẻ).
    for (const [d, q] of p.imported) {
      const before = p.stock.get(addDays(d, -1)) ?? 0;
      if (d === days[0] || q < 20 || q < before * 1.5) continue;
      const next = out.find((r) => r.start > d);
      add(`Về ${vn(q)} sản phẩm: ${p.short}`, d, next ? addDays(next.start, -1) : days[days.length - 1], "ok", `Hôm trước còn ${vn(before)} sản phẩm`, w * 1.5 + 5);
    }
    const idle = runs(days, (d) => (p.stock.get(d) ?? 0) >= IDLE_MIN_STOCK && (p.sold.get(d) ?? 0) <= 0).filter((r) => r.n >= IDLE_DAYS);
    idle.forEach((r) => add(`Không có đơn: ${p.short}`, r.start, r.end, "mid", `Tồn ${vn(p.stock.get(r.end) ?? 0)} sản phẩm`, w + r.n / 2));
  });
  return scored
    .sort((a, b) => b.w - a.w)
    .slice(0, max)
    .map((s) => s.bar)
    .sort((a, b) => a.start.localeCompare(b.start));
}
