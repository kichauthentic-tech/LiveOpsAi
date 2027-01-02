import { describe, expect, test } from "vitest";
import { AccountPlanRow, gmvPerPlanHour, planNumbers, planStaffCost, platformTotals } from "../src/lib/scheduling/accountPlan";

const slot = (id: string, startTime: string, endTime: string, targetGmv: number) =>
  ({ id, planId: "p", date: "2027-01-05", startTime, endTime, targetGmv, expectedGmv: 0, note: "" });
const row = (o: Partial<AccountPlanRow>): AccountPlanRow =>
  ({ key: "k", brandId: "b", name: "A", platform: "TikTok", status: "locked", committedHours: null, plannedHours: null, target: null, staff: null, ...o });

describe("bảng kế hoạch mọi account", () => {
  test("ca huỷ không còn là giờ plan nhưng vẫn giữ target; ca qua 0h tính đủ giờ", () => {
    const r = planNumbers([slot("a", "09:00", "12:00", 100), slot("b", "22:00", "01:00", 200), slot("c", "13:00", "15:00", 50)], new Set(["c"]));
    expect(r).toEqual({ hours: 6, target: 350 });
  });
  test("chưa đặt target ⇒ null, không ra GMV/giờ 0", () => {
    expect(planNumbers([slot("a", "09:00", "12:00", 0)], new Set()).target).toBeNull();
    expect(gmvPerPlanHour(null, 3)).toBeNull();
    expect(gmvPerPlanHour(300, 0)).toBeNull();
  });
  test("chi phí nhân sự: ca chưa có người / thiếu rate tính là thiếu; chưa ca nào có người ⇒ null", () => {
    expect(planStaffCost([{ cost: 100, missingHost: false }, null, { cost: 0, missingHost: true }])).toEqual({ cost: 100, shifts: 3, missing: 2 });
    expect(planStaffCost([null, null])).toBeNull();
  });
  test("tổng sàn: target và GMV/giờ chỉ tính account đã chốt", () => {
    const t = platformTotals([
      row({ committedHours: 100, plannedHours: 90, target: 900 }),
      row({ status: "draft", committedHours: 50, plannedHours: 40, target: 800 }),
      row({ status: "none", committedHours: 20 })
    ]);
    expect(t).toEqual({ committedHours: 170, plannedHours: 130, target: 900, gmvPerHour: 10, staffCost: null, staffIncomplete: 2, lockedCount: 1 });
  });
});
