// Một dòng của bảng "Tất cả account" ở Kế Hoạch Tháng (một kênh brand × sàn trong một tháng). Cùng cách cộng với ô số của
// màn Kế Hoạch Tháng: giờ plan = giờ các ca kế hoạch còn chạy (ca huỷ sau chốt không còn là giờ live), target = Σ mọi ca kế
// hoạch (luật run-rate: ca huỷ vẫn giữ target). Hàm thuần.
import type { BrandMonthPlanSlot } from "../../types";
import { slotHours } from "./monthPlanGrid";
import type { ReportPlatform } from "../reportPlatform";

export interface AccountPlanRow {
  key: string;
  brandId: string;
  name: string;
  platform: ReportPlatform;
  status: "locked" | "draft" | "none";
  /** null = tháng này chưa có giờ cam kết. */
  committedHours: number | null;
  /** null = chưa lập kế hoạch. */
  plannedHours: number | null;
  /** Σ target các ca; kế hoạch nháp là số tạm. null = chưa đặt. */
  target: number | null;
  /** Công host + trợ của các ca kế hoạch đã có người; null = chưa có kế hoạch hoặc chưa ca nào có người. */
  staff: StaffCost | null;
}

export interface StaffCost {
  cost: number;
  /** Số ca kế hoạch còn chạy. */
  shifts: number;
  /** Ca chưa có host, hoặc host chưa có rate ⇒ chi phí còn thiếu các ca này. */
  missing: number;
}

/** Một phần tử = một ca kế hoạch còn chạy; null = ca chưa có người trên lịch. */
export function planStaffCost(shifts: readonly ({ cost: number; missingHost: boolean } | null)[]): StaffCost | null {
  const staffed = shifts.filter((s) => s != null);
  if (staffed.length === 0) return null;
  return {
    cost: staffed.reduce((a, s) => a + s.cost, 0),
    shifts: shifts.length,
    missing: shifts.filter((s) => s == null || s.missingHost).length
  };
}

export function planNumbers(slots: readonly BrandMonthPlanSlot[], cancelledIds: ReadonlySet<string>): { hours: number; target: number | null } {
  const hours = slots.reduce((a, s) => a + (cancelledIds.has(s.id) ? 0 : slotHours(s)), 0);
  const target = slots.reduce((a, s) => a + s.targetGmv, 0);
  return { hours, target: target > 0 ? target : null };
}

export const gmvPerPlanHour = (target: number | null, hours: number | null): number | null =>
  target != null && hours != null && hours > 0 ? target / hours : null;

/**
 * Dòng tổng của MỘT sàn (không cộng chéo sàn). Target chốt và GMV/giờ chỉ tính kênh đã chốt — trộn số nháp vào thì
 * tổng đổi theo từng lần sửa lưới. Giờ cam kết / giờ plan cộng mọi kênh có số.
 */
export function platformTotals(rows: readonly AccountPlanRow[]) {
  const sum = (xs: (number | null)[]) => xs.reduce<number>((a, x) => a + (x ?? 0), 0);
  const locked = rows.filter((r) => r.status === "locked" && r.target != null);
  const target = locked.length > 0 ? sum(locked.map((r) => r.target)) : null;
  return {
    committedHours: sum(rows.map((r) => r.committedHours)),
    plannedHours: sum(rows.map((r) => r.plannedHours)),
    target,
    gmvPerHour: gmvPerPlanHour(target, sum(locked.map((r) => r.plannedHours))),
    staffCost: rows.some((r) => r.staff) ? sum(rows.map((r) => r.staff?.cost ?? null)) : null,
    /** Số account có kế hoạch mà chi phí còn thiếu ca — dòng tổng cũng là số thiếu. */
    staffIncomplete: rows.filter((r) => r.plannedHours != null && (!r.staff || r.staff.missing > 0)).length,
    lockedCount: locked.length
  };
}
