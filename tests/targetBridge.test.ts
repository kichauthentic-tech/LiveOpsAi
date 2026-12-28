// "Đang thiếu vì đâu" (lib/performance/targetBridge.ts) — đề xuất Dashboard user chốt 06/12/2026.
// Chạy: npx vitest run tests/targetBridge.test.ts
import { describe, expect, test } from "vitest";
import { planRunRate } from "../src/lib/performance/planRunRate";
import { buildAccountRunRate } from "../src/lib/performance/runRateUpdate";
import { bridgeBase, lastDayOf, targetBridge } from "../src/lib/performance/targetBridge";
import { resolveCampBucketType } from "../src/lib/campaignDays";
import type { BrandMonthPlanSlot, LiveSession, ShiftSlot } from "../src/types";

let seq = 0;
function ca(date: string, gmv: number, extra: Partial<LiveSession> = {}): LiveSession {
  seq++;
  return {
    id: `s${seq}`, title: "", brandId: "crocs", brandName: "CROCS", shopTikTokHandle: "", monthPublished: true,
    studioId: "", studioName: "", hostId: "h1", hostName: "Host 1", assistantName: "", coHostName: "",
    platform: "TikTok", date, startTime: "20:00", endTime: "23:00", status: "Completed",
    targetGmv: 0, actualGmv: gmv, totalOrders: 10, avgWatchTimeSeconds: 0, peakViewers: 0,
    totalViews: gmv > 0 ? 5_000 : 0, ctrAvg: 0, cvrAvg: 0, liveDurationMinutes: 180, ...extra
  } as LiveSession;
}
const shift = (id: string, date: string, sessionId?: string, status: ShiftSlot["status"] = "finalized"): ShiftSlot =>
  ({ id, date, startTime: "20:00", endTime: "23:00", brandId: "crocs", brandName: "CROCS", platform: "TikTok", studioName: "", notes: "", status, sessionId }) as ShiftSlot;
const planSlot = (id: string, date: string, target: number, slotId?: string): BrandMonthPlanSlot =>
  ({ id, planId: "p", date, startTime: "20:00", endTime: "23:00", targetGmv: target, expectedGmv: 0, slotId, note: "" });

// Nền: 5 ca Daily tháng 9, 3 giờ, 75M ⇒ 25M/giờ.
const baseDays = ["2026-09-16", "2026-09-17", "2026-09-18", "2026-09-19", "2026-09-20"].filter((d) => resolveCampBucketType(d, "TikTok") === "daily");
const baseSessions = () => baseDays.map((d) => ca(d, 75e6));

// 4 ca × 100M; ca 3 huỷ (giữ target), ca 4 chỉ live 2/3 giờ lịch, ca 5 mở thêm ngoài kế hoạch.
function example(withBase = true) {
  const s1 = ca("2026-10-02", 90e6), s2 = ca("2026-10-03", 90e6), s3 = ca("2026-10-04", 0, { status: "Cancelled" });
  const s4 = ca("2026-10-05", 90e6, { liveDurationMinutes: 120 }), s5 = ca("2026-10-06", 80e6);
  const shifts = [shift("a", "2026-10-02", s1.id), shift("b", "2026-10-03", s2.id), shift("c", "2026-10-04", s3.id, "cancelled"), shift("d", "2026-10-05", s4.id)];
  const plan = [planSlot("p1", "2026-10-02", 100e6, "a"), planSlot("p2", "2026-10-03", 100e6, "b"), planSlot("p3", "2026-10-04", 100e6, "c"), planSlot("p4", "2026-10-05", 100e6, "d")];
  const sessions = [...(withBase ? baseSessions() : []), s1, s2, s3, s4, s5];
  const rr = planRunRate("2026-10", plan, shifts, sessions, "2026-10-07", "TikTok");
  const report = buildAccountRunRate(rr, rr.through);
  return { rr, report, sessions };
}

describe("targetBridge", () => {
  test("nền = GMV/giờ Daily 28 ngày trước ngày 1", () => {
    expect(baseDays.length).toBeGreaterThanOrEqual(4);
    expect(bridgeBase(baseSessions(), "2026-10").daily).toBeCloseTo(25e6);
  });

  test("ba phần cộng đúng bằng target tới nay − thực đạt", () => {
    const { rr, report, sessions } = example();
    const b = targetBridge(rr, report, sessions);
    expect(b.gap).toBeCloseTo(400e6 - 350e6);
    // giờ: ca huỷ 100M + ca ngắn 1/3 × 100M − ca ngoài kế hoạch 80M
    expect(b.hours).toBeCloseTo(100e6 + 100e6 / 3 - 80e6, -3);
    // target: (100 − 75) × 2 + (66,7 − 50)
    expect(b.target!).toBeCloseTo(50e6 + 100e6 * (2 / 3) - 50e6, -3);
    // năng suất: (75 − 90) × 2 + (50 − 90)
    expect(b.exec!).toBeCloseTo(-30e6 - 40e6, -3);
    expect(b.hours + b.target! + b.exec! + b.waiting).toBeCloseTo(b.gap, -3);
    expect(b.combined).toBeNull();
  });

  test("target so với sức bán: GMV/giờ cần trên cả lịch ÷ GMV/giờ nền", () => {
    const { rr, report, sessions } = example();
    const b = targetBridge(rr, report, sessions);
    expect(b.needRate).toBeCloseTo(400e6 / 12);
    expect(b.baseRate).toBeCloseTo(25e6);
  });

  test("kênh chưa có nền: target + năng suất gộp, tổng vẫn khớp", () => {
    const { rr, report, sessions } = example(false);
    const b = targetBridge(rr, report, sessions);
    expect(b.target).toBeNull();
    expect(b.exec).toBeNull();
    expect(b.baseRate).toBeNull();
    expect(b.hours + b.combined! + b.waiting).toBeCloseTo(b.gap, -3);
  });

  test("ca đã qua chưa có số nằm ở phần chờ số", () => {
    const s1 = ca("2026-10-02", 90e6), s2 = ca("2026-10-03", 0, { totalViews: 0 });
    const shifts = [shift("a", "2026-10-02", s1.id), shift("b", "2026-10-03", s2.id)];
    const plan = [planSlot("p1", "2026-10-02", 100e6, "a"), planSlot("p2", "2026-10-03", 100e6, "b")];
    const sessions = [...baseSessions(), s1, s2];
    const rr = planRunRate("2026-10", plan, shifts, sessions, "2026-10-05", "TikTok");
    const report = buildAccountRunRate(rr, "2026-10-03");
    const b = targetBridge(rr, report, sessions);
    expect(b.waiting).toBeCloseTo(100e6);
    expect(b.hours + b.target! + b.exec! + b.waiting).toBeCloseTo(b.gap, -3);
    expect(lastDayOf(report, sessions)).toMatchObject({ date: "2026-10-02", gmv: 90e6, shifts: 1, target: 100e6 });
  });
});
