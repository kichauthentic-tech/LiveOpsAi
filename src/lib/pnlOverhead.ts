import type { AccountProfit } from "./opsProfit";
import type { PnlRow } from "./pnlDashboard";
import type { LiveSession } from "../types";
import { sessionDurationHours } from "./pnl";
import { isScheduleOnly } from "./reportPlatform";

// CHI PHÍ CÔNG TY ƯỚC TÍNH trên màn P&L (08/12, user): lãi gộp (đã trừ công host + trợ) còn phải gánh lương văn phòng, studio…
// Chia theo GIỜ LIVE của tháng (`monthLiveHours`) ⇒ cộng phần của mọi account xấp xỉ tổng chi phí tháng.
// Từ 08/12 mức "Hoà vốn" ở MỌI màn = đủ cả phần này (user: "hoà vốn = đủ chi phí", giữ tên Hoà vốn). Mốc "đủ chi phí" tính theo TỪNG CA (`rowNeed`). Số ước tính, không phải sổ kế toán.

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

/** Giờ live của tháng: mọi ca trong lịch, trừ ca huỷ, ca nạp bù và sàn chỉ có lịch (Website). */
export function monthLiveHours(sessions: readonly LiveSession[], month: string): number {
  return sessions.reduce(
    (t, s) => (s.date.startsWith(month) && s.status !== "Cancelled" && !s.isBackfill && !isScheduleOnly(s) ? t + sessionDurationHours(s.startTime, s.endTime) : t),
    0
  );
}

const monthBefore = (month: string) => {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 2, 1));
  return d.toISOString().slice(0, 7);
};

/**
 * MỘT luật chia cho P&L, Bảng Vận Hành, Điều Phối. Tháng chưa xếp đủ lịch (dưới 70% giờ tháng trước) thì chia theo giờ tháng
 * trước — không thì đầu kỳ xếp lịch, vài chục giờ gánh cả chi phí tháng và mức hoà vốn vọt lên vô lý.
 */
export function monthOverheads(sessions: readonly LiveSession[], list: readonly CostEstimate[], months: readonly string[]): Map<string, MonthOverhead> {
  const out = new Map<string, MonthOverhead>();
  for (const month of months) {
    const total = estimateTotal(estimateOf(list, month));
    const own = monthLiveHours(sessions, month);
    const prev = monthLiveHours(sessions, monthBefore(month));
    const hours = own < prev * 0.7 ? prev : own;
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

/**
 * Lãi của một ca sau phần chi phí công ty. Âm = CA LỖ (dưới hoà vốn): MỘT luật cho đếm, tô màu, sắp xếp ca (user 08/12). Chưa nhập
 * chi phí ⇒ bằng lãi gộp. Số tổng "Lãi", "Biên", "Dự báo" vẫn là lãi gộp.
 */
export const netProfit = (r: PnlRow, overheads: Map<string, MonthOverhead> | undefined) => r.profit - overheadOn([r], overheads);
