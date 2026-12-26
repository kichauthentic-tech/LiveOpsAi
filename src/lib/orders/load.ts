import type { LiveSession } from "../../types";
import { fetchOverlappingBatchRows } from "../dataraw/monthlyProductSlice";
import { monthEndIso } from "../refundStatus";
import { liveMinutes, readOrderBook, type OrderBook, type OrderFile } from "./orderView";

// Đọc file đơn đã lưu của một tháng. Mỗi sàn khai file đơn, và file phí nếu phí nằm ở file riêng.
export const ORDER_FILES = {
  tiktok: { orders: "tiktok_orders", fees: "tiktok_settlement" },
  shopee: { orders: "shopee_orders", fees: null }
} as const;

type Batch = Awaited<ReturnType<typeof fetchOverlappingBatchRows>>;
export const orderFileOf = (orders: Batch | null, fees: Batch | null, month: string): OrderFile | null =>
  orders?.hasAnyBatch && orders.rows.length ? { rows: orders.rows, feeRows: fees?.hasAnyBatch ? fees.rows : undefined, from: `${month}-01`, to: orders.periodEnd && orders.periodEnd < monthEndIso(month) ? orders.periodEnd : monthEndIso(month) } : null;

export const bookOf = (f: OrderFile, sessions: LiveSession[]): OrderBook => readOrderBook(f, sessions.map((s) => s.shopTikTokHandle), liveMinutes(sessions, f.from, f.to));

/** Sổ đơn của một tháng cho report. Không kèm phí sàn: report gửi brand, phí chỉ xem ở Analytics. null = chưa có file. */
export async function loadOrderBook(loader: keyof typeof ORDER_FILES, brandId: string, month: string, sessions: LiveSession[]): Promise<OrderBook | null> {
  const f = orderFileOf(await fetchOverlappingBatchRows(brandId, ORDER_FILES[loader].orders, `${month}-01`, monthEndIso(month)), null, month);
  return f ? { ...bookOf(f, sessions), fees: [], feeBase: null } : null;
}
