// Tách 3 ngày cao điểm khỏi nhóm Daily (28/12/2026). Vài ngày bùng doanh số nằm ngoài khung campaign (đợt voucher riêng, đơn lớn) kéo cả nhóm:
// tháng sau không có chúng thì bảng loại ngày ghi "ngày thường giảm một nửa" trong khi các ngày còn lại giảm ít hơn hẳn.
// Luật so: bỏ CÙNG số ngày cao điểm ở cả hai tháng. Chỉ bỏ ở một tháng là thổi phồng mức giảm.

import { isBigChange } from "./changeThreshold";

export const PEAK_DAYS = 3;
/** Đủ ngày thường thì phần còn lại sau khi bỏ 3 ngày mới so được. */
export const MIN_DAILY_DAYS = 10;
/** 3 ngày cao nhất giữ từ 30% doanh số của nhóm mới coi là dồn (3 trong 20 ngày đều nhau là 15%). */
const PEAK_SHARE = 0.3;

export interface DayPeaks { cur: Set<string>; prev: Set<string> }

const topDays = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, PEAK_DAYS);
function concentrated(m: Map<string, number>): boolean {
  const total = [...m.values()].reduce((a, v) => a + v, 0);
  return total > 0 && topDays(m).reduce((a, [, v]) => a + v, 0) / total >= PEAK_SHARE;
}

/** Doanh số theo ngày của nhóm Daily, hai tháng. null = không dồn vào vài ngày, hoặc chưa đủ ngày để tách. */
export function dailyPeaks(cur: Map<string, number>, prev: Map<string, number>): DayPeaks | null {
  if (cur.size < MIN_DAILY_DAYS || prev.size < MIN_DAILY_DAYS) return null;
  if (!concentrated(cur) && !concentrated(prev)) return null;
  return { cur: new Set(topDays(cur).map(([d]) => d)), prev: new Set(topDays(prev).map(([d]) => d)) };
}

export type DayPart = "peak" | "rest";
/** Cộng doanh số theo ngày. */
export function byDay<T>(rows: T[], day: (r: T) => string, gmv: (r: T) => number): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(day(r), (out.get(day(r)) ?? 0) + gmv(r));
  return out;
}

/** Nhóm dưới số đơn này thì một đơn cũng làm tỷ lệ nhảy: chỉ hiện số. Cùng ngưỡng với phần đơn hàng (lib/orders/orderView.ts). */
export const FEW_ORDERS = 30;
export const dayVerdict = (change: number | null | undefined, ordersPrev: number, ordersCur: number): { significant: boolean; few: boolean } => {
  const few = Math.min(ordersPrev, ordersCur) < FEW_ORDERS;
  return { few, significant: !few && isBigChange(change ?? null) };
};
