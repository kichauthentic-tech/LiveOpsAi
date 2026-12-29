import { channelPlatform } from "../reportPlatform";
import type { BrandMonthPlan, BrandMonthPlanSlot, LiveSession, ShiftSlot } from "../../types";
import { effectiveCamp } from "../campaignDays";
import { planRunRate } from "./planRunRate";

// Kết quả KPI từng tháng của một kênh (brand × sàn): % = GMV thực đạt ÷ target cả tháng của Kế Hoạch Tháng đã chốt.
// Cùng nguồn với cột "Kết quả tháng" của Dashboard (planRunRate.total) — chỉ khác là tính cho NHIỀU tháng một lượt, nhẹ hơn
// dựng cả thẻ kênh. Tháng đang chạy: % cả tháng còn thấp vì tháng chưa hết ⇒ kèm run-rate tới nay để đọc đúng.

export type MonthResultState =
  | "closed"   // tháng đã qua, có kế hoạch chốt + target
  | "running"  // tháng đang chạy
  | "no_plan"  // có ca nhưng kế hoạch chưa chốt / chưa có target
  | "off";     // không có ca, không có kế hoạch

export interface MonthResult {
  month: string;
  state: MonthResultState;
  target: number | null;
  actual: number;
  /** actual ÷ target cả tháng; null khi chưa có target. */
  pct: number | null;
  /** Target các ca tới ngày cuối có số — mẫu số của run-rate. */
  targetToDate: number;
  /** actual ÷ target tới nay (tháng đang chạy). */
  runRate: number | null;
}

export function channelMonthResult(x: {
  month: string;
  today: string;
  /** Ca của ĐÚNG kênh này. */
  sessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  plan: BrandMonthPlan | null;
  planSlots: BrandMonthPlanSlot[] | null;
}): MonthResult {
  const { month, today } = x;
  const inMonth = x.sessions.filter((s) => s.date.slice(0, 7) === month && s.status !== "Cancelled");
  const running = month === today.slice(0, 7);
  const locked = x.plan?.status === "locked";
  if (locked && x.planSlots && x.planSlots.length > 0) {
    const rr = planRunRate(month, x.planSlots, x.shiftSlots, x.sessions, today, channelPlatform(x.sessions), effectiveCamp(x.plan?.campRanges));
    const target = rr.total.target > 0 ? rr.total.target : null;
    return {
      month,
      state: target == null ? "no_plan" : running ? "running" : "closed",
      target,
      actual: rr.total.actual,
      pct: target ? rr.total.actual / target : null,
      targetToDate: rr.total.targetToDate,
      runRate: rr.total.runRate
    };
  }
  return { month, state: inMonth.length === 0 && !x.plan ? "off" : "no_plan", target: null, actual: 0, pct: null, targetToDate: 0, runRate: null };
}
