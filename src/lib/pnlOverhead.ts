import type { AccountProfit } from "./opsProfit";
import type { PnlRow } from "./pnlDashboard";

// CHI PHÍ CÔNG TY ƯỚC TÍNH trên màn P&L (08/12, user): lãi gộp (đã trừ công host + trợ) còn phải gánh lương văn phòng, studio…
// Chia theo GIỜ LIVE của tháng (ca đã live + ca còn trong lịch, không tính ca huỷ) ⇒ cộng phần của mọi account đúng bằng tổng
// chi phí tháng. Mốc "đủ chi phí" tính theo TỪNG CA (`rowNeed`). Số ước tính, không phải sổ kế toán.

export interface CostItem {
  label: string;
  amount: number;
}

export interface CostEstimate {
  /** YYYY-MM: áp dụng từ tháng này. */
  effectiveMonth: string;
  items: CostItem[];
}

export interface MonthOverhead {
  /** Chi phí công ty cả tháng. */
  total: number;
  /** Giờ live của tháng dùng để chia. */
  hours: number;
  perHour: number;
}

export const estimateTotal = (e: CostEstimate | undefined) => (e ? e.items.reduce((t, i) => t + (i.amount || 0), 0) : 0);

/** Bản mới nhất không sau tháng đang xem; tháng trước bản đầu tiên thì dùng bản đầu tiên. */
export function estimateOf(list: readonly CostEstimate[], month: string): CostEstimate | undefined {
  const sorted = [...list].sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth));
  return [...sorted].reverse().find((e) => e.effectiveMonth <= month) ?? sorted[0];
}

export function monthOverheads(rows: readonly PnlRow[], list: readonly CostEstimate[], months: readonly string[]): Map<string, MonthOverhead> {
  const out = new Map<string, MonthOverhead>();
  for (const month of months) {
    const total = estimateTotal(estimateOf(list, month));
    const hours = rows.reduce((t, r) => (r.state !== "cancelled" && r.date.startsWith(month) ? t + r.hours : t), 0);
    if (total > 0 && hours > 0) out.set(month, { total, hours, perHour: total / hours });
  }
  return out;
}

/** Phần chi phí công ty mà các ca này gánh (ca huỷ không gánh). */
export function overheadOn(rows: readonly PnlRow[], overheads: Map<string, MonthOverhead> | undefined): number {
  if (!overheads) return 0;
  return rows.reduce((t, r) => (r.state === "cancelled" ? t : t + r.hours * (overheads.get(r.date.slice(0, 7))?.perHour ?? 0)), 0);
}

/**
 * GMV/giờ một ca phải đạt: công của CHÍNH cặp host + trợ ca đó (mỗi giờ) + chi phí công ty/giờ, ÷ doanh thu trên 1 đồng GMV.
 * `perHour` = 0 ⇒ chỉ hoà vốn công. Chỉ account % NMV (thu theo giờ thì GMV không đổi doanh thu). Không dùng công trung bình
 * account: user 08/12 — "tuỳ theo cặp host trợ mà".
 */
export function rowNeed(r: Pick<PnlRow, "hours" | "host" | "coHost">, a: AccountProfit | undefined, perHour = 0): number | undefined {
  const cost = r.host + r.coHost;
  if (!a || a.model !== "nmv" || a.revPerGmv <= 0 || r.hours <= 0 || cost <= 0) return undefined;
  return (cost / r.hours + perHour) / a.revPerGmv;
}
