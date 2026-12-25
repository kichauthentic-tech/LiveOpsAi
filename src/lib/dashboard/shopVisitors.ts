import type { ShopDayLite } from "../dataraw/monthlyProductSlice";
import type { ShopeeShopData } from "../dataraw/shopeeShop";

// Khối "Khách và đơn cả shop" của Dashboard (24/12): chỉ số, không phân tích (phân tích nằm ở Report Tháng, trang Vì sao).

/** Một ngày của cả shop, chung hai sàn. `lost` = tiền hoàn (TikTok) hoặc đơn huỷ (Shopee) theo `lostOf`. */
export interface ShopVisitDay { date: string; visits: number; orders: number; gmv: number; lost: number; card: number | null; buyers: number; newBuyers: number }

export const tiktokVisitDays = (days: ShopDayLite[]): ShopVisitDay[] =>
  days.map((d) => ({ date: d.date, visits: d.visitors, orders: d.orders, gmv: d.gmv, lost: d.refunds, card: d.card ?? null, buyers: 0, newBuyers: 0 }));

export const shopeeVisitDays = (d: ShopeeShopData | null): ShopVisitDay[] =>
  (d?.days ?? []).map((x) => ({ date: x.date, visits: x.visits, orders: x.orders, gmv: x.placed, lost: x.cancelOrders, card: null, buyers: x.buyers, newBuyers: x.newBuyers }));

export interface VisitTotals {
  gmv: number;
  visits: number;
  /** Đơn ÷ lượt truy cập. */
  orderRate: number | null;
  orders: number;
  orderValue: number | null;
  /** TikTok: tiền hoàn ÷ GMV. Shopee: đơn huỷ ÷ đơn. */
  lostRate: number | null;
  /** TikTok: GMV thẻ sản phẩm ÷ GMV cả shop. */
  cardShare: number | null;
  /** Shopee: người mua mới ÷ người mua. */
  newBuyerShare: number | null;
}

export function visitTotals(days: ShopVisitDay[], start: string, end: string, lostOf: "gmv" | "orders"): VisitTotals | null {
  const ds = days.filter((d) => d.date >= start && d.date <= end);
  const sum = (f: (d: ShopVisitDay) => number) => ds.reduce((a, d) => a + f(d), 0);
  const [visits, orders, gmv, buyers] = [sum((d) => d.visits), sum((d) => d.orders), sum((d) => d.gmv), sum((d) => d.buyers)];
  if (!ds.length || (visits === 0 && orders === 0)) return null;
  const r = (a: number, b: number) => (b > 0 ? a / b : null);
  return {
    gmv, visits, orders,
    orderRate: r(orders, visits),
    orderValue: r(gmv, orders),
    lostRate: r(sum((d) => d.lost), lostOf === "gmv" ? gmv : orders),
    cardShare: ds.every((d) => d.card != null) ? r(sum((d) => d.card ?? 0), gmv) : null,
    newBuyerShare: r(sum((d) => d.newBuyers), buyers)
  };
}
