import { skuVerdicts, type FunnelSku, type SkuVerdict } from "../dataraw/productFunnel";
import type { ShopeeShopKind } from "../dataraw/shopeeShop";

// Phần "khách xem → mua" của Report Tháng Shopee (24/12), dựng từ bốn file 0263. Hàm thuần, chỉ giữ số report cần.

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

export interface ShopeeFunnel {
  /** Khách vào shop cả kỳ do Shopee đếm (không trùng người). */
  traffic: { visitors: number; newVisitors: number; oldVisitors: number; bounceRate: number; seconds: number; newFollowers: number } | null;
  /** Cộng khách của từng ngày: một người vào hai ngày tính hai lần, đủ để xem tỷ lệ giữa các bước. */
  steps: { visitors: number; cartVisitors: number; buyers: number; buyersConfirmed: number; searchClicks: number; bounce: number } | null;
  /** So theo khách xem sản phẩm: `clicks` = khách xem, `orders` = người mua. */
  leaks: SkuVerdict[];
  hidden: SkuVerdict[];
  /** Tỷ lệ thêm giỏ chung của mọi sản phẩm trong file. */
  cartRate: number | null;
  /** Tên → [khách xem, người mua], tháng sau tra để so. */
  clicked: Record<string, [number, number]>;
  /** Sản phẩm Shopee báo giá kém cạnh tranh, nhiều khách xem trước. */
  priceAlerts: { name: string; price: number; visitors: number; buyers: number; sales: number }[];
  repeat: { name: string; rate: number; orders: number }[];
  flash: { sales: number; orders: number; buyers: number; impressions: number; clicks: number } | null;
}

const isGift = (name: string) => /quà tặng|không bán/i.test(name);
const MIN_VISITORS = 100;
const MIN_REPEAT_ORDERS = 20;

export function buildShopeeFunnel(input: Partial<Record<ShopeeShopKind, Row[]>>): ShopeeFunnel | null {
  const { shopee_traffic: tr, shopee_product_overview: ov, shopee_product_detail: pd, shopee_flash_sale: fl } = input;
  if (!tr && !ov && !pd && !fl) return null;
  const total = tr?.find((r) => r.t === "total");
  const products = (pd ?? []).filter((r) => r.t === "product" && !isGift(str(r.name)));
  const skus: FunnelSku[] = products.map((r) => ({
    name: str(r.name), impressions: num(r.impressions), clicks: num(r.visitors), carts: num(r.cartVisitors), orders: num(r.buyers), gmv: num(r.sales), items: num(r.units), refunds: 0
  }));
  const sum = (f: (s: FunnelSku) => number) => skus.reduce((a, s) => a + f(s), 0);
  const all = { impressions: sum((s) => s.impressions), clicks: sum((s) => s.clicks), carts: sum((s) => s.carts), orders: sum((s) => s.orders), gmv: sum((s) => s.gmv) };
  const { leaks, hidden } = all.impressions > 0 && all.gmv > 0 ? skuVerdicts({ all, skus }, MIN_VISITORS) : { leaks: [], hidden: [] };
  const day = (ov ?? []).filter((r) => r.t === "day");
  const add = (k: string) => day.reduce((a, r) => a + num(r[k]), 0);
  const f = fl?.find((r) => r.t === "total");
  return {
    traffic: total ? { visitors: num(total.visitors), newVisitors: num(total.newVisitors), oldVisitors: num(total.oldVisitors), bounceRate: num(total.bounceRate), seconds: num(total.seconds), newFollowers: num(total.newFollowers) } : null,
    steps: day.length ? { visitors: add("visitors"), cartVisitors: add("cartVisitors"), buyers: add("buyers"), buyersConfirmed: add("buyersConfirmed"), searchClicks: add("searchClicks"), bounce: add("bounce") } : null,
    leaks,
    hidden,
    cartRate: all.clicks > 0 ? (all.carts / all.clicks) * 100 : null,
    clicked: Object.fromEntries([...skus].sort((a, b) => b.clicks - a.clicks).slice(0, 60).map((s) => [s.name, [s.clicks, s.orders]])),
    priceAlerts: (pd ?? []).filter((r) => r.t === "priceAlert" && !isGift(str(r.name))).map((r) => ({ name: str(r.name), price: num(r.price), visitors: num(r.visitors), buyers: num(r.buyers), sales: num(r.sales) })).sort((a, b) => b.visitors - a.visitors).slice(0, 8),
    repeat: products.filter((r) => num(r.orders) >= MIN_REPEAT_ORDERS && num(r.repeatRate) > 0).map((r) => ({ name: str(r.name), rate: num(r.repeatRate), orders: num(r.orders) })).sort((a, b) => b.rate - a.rate).slice(0, 5),
    flash: f ? { sales: num(f.sales), orders: num(f.orders), buyers: num(f.buyers), impressions: num(f.impressions), clicks: num(f.clicks) } : null
  };
}
