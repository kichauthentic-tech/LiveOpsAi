// % KPI từng tháng của một kênh (lib/performance/monthlyResults.ts) — cùng số với planRunRate.total.
// Chạy: npx vitest run tests/monthlyResults.test.ts
import { describe, expect, test } from "vitest";
import { channelMonthResult } from "../src/lib/performance/monthlyResults";
import type { BrandMonthPlan, BrandMonthPlanSlot, LiveSession, ShiftSlot } from "../src/types";

const ca = (id: string, date: string, gmv: number): LiveSession =>
  ({ id, brandId: "crocs", brandName: "CROCS", platform: "TikTok", date, startTime: "20:00", endTime: "23:00", status: "Completed", actualGmv: gmv, totalViews: 5000, liveDurationMinutes: 180, hostId: "h", hostName: "H" }) as LiveSession;
const planSlot = (id: string, date: string, target: number): BrandMonthPlanSlot => ({ id, planId: "p", date, startTime: "20:00", endTime: "23:00", targetGmv: target, expectedGmv: 0, note: "" });
const plan = (status: "locked" | "draft"): BrandMonthPlan => ({ status } as BrandMonthPlan);
const shifts: ShiftSlot[] = [];

describe("channelMonthResult", () => {
  const sessions = [ca("a", "2026-11-02", 90e6), ca("b", "2026-11-10", 50e6)];
  const slots = [planSlot("1", "2026-11-02", 100e6), planSlot("2", "2026-11-10", 100e6), planSlot("3", "2026-11-20", 100e6)];

  test("tháng đã qua: % = đạt ÷ target cả tháng", () => {
    const r = channelMonthResult({ month: "2026-11", today: "2026-12-19", sessions, shiftSlots: shifts, plan: plan("locked"), planSlots: slots });
    expect(r.state).toBe("closed");
    expect(r.target).toBe(300e6);
    expect(r.actual).toBe(140e6);
    expect(r.pct).toBeCloseTo(140 / 300);
  });

  test("tháng đang chạy: kèm run-rate tới nay (mẫu số = target tới ngày cuối có số)", () => {
    const r = channelMonthResult({ month: "2026-11", today: "2026-11-15", sessions, shiftSlots: shifts, plan: plan("locked"), planSlots: slots });
    expect(r.state).toBe("running");
    expect(r.targetToDate).toBe(200e6);
    expect(r.runRate).toBeCloseTo(140 / 200);
  });

  test("kế hoạch chưa chốt: không có target để so", () => {
    const r = channelMonthResult({ month: "2026-11", today: "2026-12-19", sessions, shiftSlots: shifts, plan: plan("draft"), planSlots: null });
    expect(r.state).toBe("no_plan");
    expect(r.pct).toBeNull();
  });

  test("không ca, không kế hoạch: off", () => {
    expect(channelMonthResult({ month: "2026-09", today: "2026-12-19", sessions, shiftSlots: shifts, plan: null, planSlots: null }).state).toBe("off");
  });
});
