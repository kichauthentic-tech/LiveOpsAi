import type { DataRawColumn } from "../../types";
import { cleanProductName, num } from "./productListAgg";

// Phễu sản phẩm từ file "Sản Phẩm" TikTok (24/12). File có 175 cột, trước đây app chỉ đọc 8. Ở đây đọc thêm: hiển thị → bấm →
// thêm giỏ → mua theo nơi khách gặp sản phẩm, và tiền hoàn từng sản phẩm.
//
// BẪY ĐÃ ĐO (T11, 4 shop): KHÔNG tách phễu "LIVE của shop" với "nhà sáng tạo". Shop live bằng tài khoản liên kết thì TikTok ghi lượt
// hiển thị sang khối nhà sáng tạo nhưng đơn vẫn ở khối LIVE của shop (khối LIVE chỉ còn khoảng 1/10 số lượt trong file
// phiên live) ⇒ tách ra thì CTOR cao vô lý. Gộp LIVE + video + nhà sáng tạo = "nội dung"; phần còn lại là thẻ sản phẩm. Hai
// nhóm này loại trừ nhau và cộng đúng bằng khối tổng ở cả 4 shop.

export interface FunnelCounts { impressions: number; clicks: number; carts: number; orders: number; gmv: number }
export interface FunnelSku extends FunnelCounts { name: string; items: number; refunds: number }
export interface ProductFunnel { all: FunnelCounts; content: FunnelCounts; card: FunnelCounts; refunds: number; skus: FunnelSku[] }

const RE = {
  name: /^(?:Tên|Product Name)$/i,
  gmv: /^GMV$/i,
  items: /^(?:Số món bán ra|Items sold)$/i,
  refunds: /^(?:Hoàn tiền|Refunds)$/i,
  skuOrders: /^(?:Đơn hàng SKU|SKU orders)$/i,
  attrOrders: /^(?:Đơn hàng SKU đã ghi nhận|Attributed SKU orders)$/i,
  attrGmv: /^(?:GMV đã ghi nhận|Attributed GMV)$/i,
  impressions: /^(?:Lượt hiển thị sản phẩm|Product impressions)$/i,
  clicks: /^(?:Lượt nhấp vào sản phẩm|Product clicks)$/i,
  carts: /^(?:Số lượt thêm vào giỏ|Add-to-cart count)$/i
};

const zero = (): FunnelCounts => ({ impressions: 0, clicks: 0, carts: 0, orders: 0, gmv: 0 });

/** Khối cột lặp theo thứ tự: tổng, LIVE shop, video shop, nhà sáng tạo, thẻ sản phẩm. Thiếu khối nào (file cũ) ⇒ null. */
export function buildProductFunnel(columns: DataRawColumn[], rows: Record<string, unknown>[]): ProductFunnel | null {
  const nth = (re: RegExp) => columns.filter((c) => re.test(c.label.trim())).map((c) => c.key);
  const name = nth(RE.name)[0], gmv = nth(RE.gmv)[0], sku = nth(RE.skuOrders)[0], items = nth(RE.items)[0], refund = nth(RE.refunds)[0];
  const [imp, clk, crt] = [nth(RE.impressions), nth(RE.clicks), nth(RE.carts)];
  const [ord, agmv] = [nth(RE.attrOrders), nth(RE.attrGmv)];
  if (!name || !gmv || !sku || imp.length !== 5 || clk.length !== 5 || crt.length !== 5 || ord.length !== 4 || agmv.length !== 4) return null;

  const out: ProductFunnel = { all: zero(), content: zero(), card: zero(), refunds: 0, skus: [] };
  const byName = new Map<string, FunnelSku>();
  for (const r of rows) {
    const label = cleanProductName(String(r[name] ?? ""));
    if (!label) continue;
    const v = (k: string | undefined) => (k ? num(r[k]) : 0);
    const s = byName.get(label) ?? { name: label, ...zero(), items: 0, refunds: 0 };
    s.impressions += v(imp[0]);
    s.clicks += v(clk[0]);
    s.carts += v(crt[0]);
    s.orders += v(sku);
    s.gmv += v(gmv);
    s.items += v(items);
    s.refunds += v(refund);
    byName.set(label, s);
    for (let i = 1; i <= 4; i++) {
      const g = i === 4 ? out.card : out.content;
      g.impressions += v(imp[i]);
      g.clicks += v(clk[i]);
      g.carts += v(crt[i]);
      g.orders += v(ord[i - 1]);
      g.gmv += v(agmv[i - 1]);
    }
  }
  out.skus = [...byName.values()].sort((a, b) => b.gmv - a.gmv);
  for (const s of out.skus) {
    out.all.impressions += s.impressions;
    out.all.clicks += s.clicks;
    out.all.carts += s.carts;
    out.all.orders += s.orders;
    out.all.gmv += s.gmv;
    out.refunds += s.refunds;
  }
  return out.all.impressions > 0 ? out : null;
}

export const pct = (a: number, b: number): number | null => (b > 0 ? (a / b) * 100 : null);

// ---------- sản phẩm cần xử lý ----------

/** Dưới 20k/món là quà tặng (cùng ngưỡng deepAnalysis.GIFT_MAX_PRICE) — không xét chốt đơn. */
const GIFT_PRICE = 20_000;
/** Ít lượt bấm quá thì tỷ lệ mua nhảy lung tung. */
export const MIN_SKU_CLICKS = 200;
const MIN_PEERS = 3;
/** Tỷ lệ mua phải thấp hơn nhóm cùng tầm giá từ 30% VÀ chênh lệch vượt sai số ngẫu nhiên mới kết luận. */
const LOW = 0.7;
const HIGH = 1.3;

export interface SkuVerdict {
  sku: FunnelSku;
  conv: number;
  /** Tỷ lệ mua của các sản phẩm cùng tầm giá (0,5–2 lần giá), không tính chính nó. */
  peerConv: number;
  /** Đơn thêm (hoặc hơn) so với chốt bằng nhóm cùng tầm giá, quy ra tiền theo giá trị đơn của chính sản phẩm. */
  gapOrders: number;
  gapGmv: number;
}

const price = (s: FunnelSku) => (s.items > 0 ? s.gmv / s.items : 0);

/** `leaks` = nhiều người bấm mà ít người mua. `hidden` = chốt tốt hơn nhóm mà phần hiển thị nhỏ hơn phần doanh số. */
export function skuVerdicts(f: Pick<ProductFunnel, "all" | "skus">, minClicks = MIN_SKU_CLICKS): { leaks: SkuVerdict[]; hidden: SkuVerdict[] } {
  const real = f.skus.filter((s) => s.clicks > 0 && (s.items === 0 || price(s) >= GIFT_PRICE));
  const leaks: SkuVerdict[] = [], hidden: SkuVerdict[] = [];
  // Sản phẩm đang đứng đầu về lượt bấm thì không thể gọi là "ít người thấy", dù chốt tốt tới đâu.
  const busy = real.filter((s) => s.clicks >= minClicks).sort((a, b) => b.clicks - a.clicks);
  const wellSeen = new Set(busy.slice(0, Math.ceil(busy.length * 0.2)));
  for (const s of real) {
    // Chưa bán món nào thì không biết giá bán thật ⇒ không so được với ai.
    if (s.clicks < minClicks || s.orders <= 0 || price(s) <= 0) continue;
    const p = price(s);
    const peers = real.filter((x) => x !== s && x.items > 0 && price(x) >= p / 2 && price(x) <= p * 2);
    const clicks = peers.reduce((a, x) => a + x.clicks, 0), orders = peers.reduce((a, x) => a + x.orders, 0);
    if (peers.length < MIN_PEERS || clicks < minClicks || orders <= 0) continue;
    const base = orders / clicks, conv = s.orders / s.clicks, expected = base * s.clicks;
    // Sai số Poisson của số đơn: chênh dưới 2 độ lệch chuẩn thì có thể chỉ do may rủi.
    if (Math.abs(s.orders - expected) < 2 * Math.sqrt(expected)) continue;
    const gap = Math.abs(expected - s.orders);
    const v: SkuVerdict = { sku: s, conv: conv * 100, peerConv: base * 100, gapOrders: gap, gapGmv: gap * (s.gmv / s.orders) };
    if (conv < base * LOW) leaks.push(v);
    else if (conv > base * HIGH && !wellSeen.has(s) && s.impressions / f.all.impressions < s.gmv / f.all.gmv) hidden.push(v);
  }
  const top = (xs: SkuVerdict[], n: number) => xs.sort((a, b) => b.gapGmv - a.gapGmv).slice(0, n);
  return { leaks: top(leaks, 8), hidden: top(hidden, 8) };
}

/** Sản phẩm hoàn tiền nhiều nhất: đủ lớn (từ 2% tiền hoàn của shop) và tỷ lệ hoàn cao hơn cả shop từ 20%. */
export function refundSkus(f: ProductFunnel, limit = 8): { sku: FunnelSku; rate: number }[] {
  const shop = pct(f.refunds, f.all.gmv);
  if (shop == null || shop <= 0) return [];
  return f.skus
    .map((sku) => ({ sku, rate: pct(sku.refunds, sku.gmv) ?? 0 }))
    .filter((x) => x.sku.refunds >= f.refunds * 0.02 && x.rate >= shop * 1.2)
    .sort((a, b) => b.sku.refunds - a.sku.refunds)
    .slice(0, limit);
}

// ---------- bản gọn cho Report Tháng ----------

/** Phần report cần (vài KB), không giữ cả nghìn dòng sản phẩm. */
export interface FunnelSlice {
  all: FunnelCounts;
  content: FunnelCounts;
  card: FunnelCounts;
  refunds: number;
  leaks: SkuVerdict[];
  hidden: SkuVerdict[];
  refundTop: { sku: FunnelSku; rate: number }[];
  /** Tên → [lượt bấm, đơn] của các sản phẩm được bấm nhiều nhất: tháng sau tra để so từng sản phẩm. */
  clicked: Record<string, [number, number]>;
  periodStart: string;
  periodEnd: string;
  /** File phủ nhiều tháng ⇒ số lượng không phải của riêng tháng này. */
  spansBeyondMonth: boolean;
}

const CLICKED_KEEP = 80;

export function funnelSlice(f: ProductFunnel | null, period: Pick<FunnelSlice, "periodStart" | "periodEnd" | "spansBeyondMonth">): FunnelSlice | null {
  if (!f) return null;
  const clicked = [...f.skus].sort((a, b) => b.clicks - a.clicks).slice(0, CLICKED_KEEP);
  return {
    all: f.all, content: f.content, card: f.card, refunds: f.refunds,
    ...skuVerdicts(f),
    refundTop: refundSkus(f),
    clicked: Object.fromEntries(clicked.map((s) => [s.name, [s.clicks, s.orders]])),
    ...period
  };
}
