// Báo Cáo Tuần — lớp phân tích (lib/performance/weeklyAnalysis.ts): so cùng loại ngày, cây khoảng hụt, highlight / cải thiện, tuần sau.
// Chạy: npx vitest run tests/weeklyAnalysis.test.ts
import { describe, expect, test } from "vitest";
import { buildWeeklyChannel } from "../src/lib/performance/weeklyReport";
import { aggOf, analyzeWeek, driverParts, samePeriodLastMonth } from "../src/lib/performance/weeklyAnalysis";
import { planRunRate } from "../src/lib/performance/planRunRate";
import { resolveCampBucketType } from "../src/lib/campaignDays";
import { eachDay } from "../src/lib/dateUtils";
import type { ChannelCard } from "../src/lib/performance/channelCard";
import type { BrandMonthPlanSlot, LiveSession, ShiftSlot } from "../src/types";

let seq = 0;
/** Ca chuẩn Daily: 3h, 6.000 views, 3.000 clicks, 30 đơn, 30M ⇒ 10M/giờ · LIVE CTR 50% · CTOR 1% · AOV 1M. */
function ca(date: string, x: Partial<LiveSession> = {}): LiveSession {
  seq++;
  return {
    id: `s${seq}`, title: "", brandId: "crocs", brandName: "CROCS", shopTikTokHandle: "", monthPublished: true,
    studioId: "", studioName: "", hostId: `h${seq % 3}`, hostName: ["An", "Bình", "Chi"][seq % 3], assistantName: "", coHostName: "",
    platform: "TikTok", date, startTime: "20:00", endTime: "23:00", status: "Completed",
    targetGmv: 0, actualGmv: 30e6, totalOrders: 30, avgWatchTimeSeconds: 40, peakViewers: 0,
    totalViews: 6_000, impressions: 120_000, productImpressions: 20_000, productClicks: 3_000, attributedItemsSold: 30,
    ctrAvg: 0, cvrAvg: 0, liveDurationMinutes: 180, dataSource: "live_snapshot", ...x
  } as LiveSession;
}
const plan = (id: string, date: string, target: number, slotId: string): BrandMonthPlanSlot =>
  ({ id, planId: "p", date, startTime: "20:00", endTime: "23:00", targetGmv: target, expectedGmv: 0, slotId, note: "" });
const shift = (id: string, date: string, sessionId?: string): ShiftSlot =>
  ({ id, date, startTime: "20:00", endTime: "23:00", brandId: "crocs", brandName: "CROCS", platform: "TikTok", studioName: "", notes: "", status: "finalized", sessionId }) as ShiftSlot;

const DAILY_BASE = ["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-27", "2026-10-28", "2026-10-29"];
const DDAY_OCT = eachDay("2026-09-28", "2026-10-31").filter((d) => resolveCampBucketType(d, "TikTok") === "dday");

function setup(week: LiveSession[], extraPlan: { date: string; target: number }[] = [], today = "2026-11-09") {
  const base = [
    ...DAILY_BASE.map((d) => ca(d)),
    // D-Day tháng 10: gấp đôi Daily (20M/giờ) — để kiểm "so cùng loại ngày"
    ...DDAY_OCT.flatMap((d) => [ca(d, { actualGmv: 60e6, totalOrders: 60, totalViews: 12_000, productClicks: 6_000, impressions: 240_000 }), ca(d, { actualGmv: 60e6, totalOrders: 60, totalViews: 12_000, productClicks: 6_000, impressions: 240_000 })])
  ];
  const shifts = week.map((s, i) => shift(`w${i}`, s.date, s.id));
  const slots = [...week.map((s, i) => plan(`p${i}`, s.date, 30e6, `w${i}`)), ...extraPlan.map((x, i) => plan(`x${i}`, x.date, x.target, ""))];
  const sessions = [...base, ...week];
  const rr = planRunRate("2026-11", slots, shifts, sessions, today, "TikTok");
  const card = {
    key: "crocs|TikTok", brandId: "crocs", brandName: "CROCS", platform: "TikTok", name: "CROCS", month: "2026-11", rr, report: null,
    forecast: null, landing: null, need: null, pace: null, target: rr.total.target, bucketOf: (d: string) => resolveCampBucketType(d, "TikTok")
  } as unknown as ChannelCard;
  return { card, sessions };
}

describe("analyzeWeek", () => {
  test("ca: CTOR tụt ⇒ cần lưu ý vì CTOR; Views/giờ tăng ⇒ phát huy vì Views/giờ; ca chuẩn ⇒ bình thường", () => {
    const week = [
      ca("2026-11-02"),
      ca("2026-11-03", { totalOrders: 15, actualGmv: 15e6 }),
      ca("2026-11-04", { totalViews: 9_000, productClicks: 4_500, totalOrders: 45, actualGmv: 45e6 })
    ];
    const { card, sessions } = setup(week);
    const w = buildWeeklyChannel({ card, sessions, from: "2026-11-02", to: "2026-11-08", today: "2026-11-09" });
    const a = analyzeWeek({ w, card, sessions, next: { from: "2026-11-09", to: "2026-11-15" } });
    const by = Object.fromEntries(a.sessions.map((r) => [r.session.date, r]));
    expect(by["2026-11-02"].verdict).toBe("normal");
    expect(by["2026-11-02"].ratio).toBeCloseTo(1, 5);
    expect(by["2026-11-03"].verdict).toBe("down");
    expect(by["2026-11-03"].reason).toContain("CTOR");
    expect(by["2026-11-03"].delta.ctor).toBeCloseTo(-0.5, 5);
    expect(by["2026-11-04"].verdict).toBe("up");
    expect(by["2026-11-04"].reason).toContain("Views/giờ");
    // năng suất tuần = 90M ÷ 90M mức thường
    expect(a.productivity).toBeCloseTo(1, 5);
  });

  test("key metrics so 3 tháng: mỗi tháng theo cùng loại ngày; tháng không có ca ⇒ trống", () => {
    const week = [ca("2026-11-02"), ca("2026-11-03", { totalOrders: 15, actualGmv: 15e6 })];
    const { card, sessions } = setup(week);
    const w = buildWeeklyChannel({ card, sessions, from: "2026-11-02", to: "2026-11-08", today: "2026-11-09" });
    const a = analyzeWeek({ w, card, sessions, next: { from: "2026-11-09", to: "2026-11-15" } });
    expect(a.metrics.cols.map((c) => c.label)).toEqual(["Trung bình T8–T10", "T10", "T9", "T8"]);
    const gph = a.metrics.rows.find((r) => r.key === "gmvPerHour")!.byGroup[0];
    expect(gph.cur).toBeCloseTo(45e6 / 6, 0);
    // T10: Daily 10M/giờ (ca D-Day 20M/giờ KHÔNG lẫn vào vì kỳ này toàn Daily)
    expect(gph.vals[1].v).toBeCloseTo(10e6, 0);
    expect(gph.vals[0].v).toBeCloseTo(10e6, 0);
    expect(gph.vals[1].change).toBeCloseTo(-25, 5);
    expect(gph.vals[1].big).toBe(true);
    expect(gph.vals[3].v).toBeNull(); // T8 không có ca
    // Giờ live không so; GMV cột tháng = GMV/giờ tháng đó × giờ kỳ này (% trùng GMV/giờ)
    expect(a.metrics.rows.find((r) => r.key === "hours")!.byGroup[0].vals.every((v) => v.v == null)).toBe(true);
    const gmvRow = a.metrics.rows.find((r) => r.key === "gmv")!.byGroup[0];
    expect(gmvRow.vals[1].v).toBeCloseTo(10e6 * 6, 0);
    expect(gmvRow.vals[1].change).toBeCloseTo(gph.vals[1].change!, 5);
    expect(gmvRow.vals[3].v).toBeNull();
  });

  test("cây khoảng hụt cộng đúng: Target + các phần = Thực đạt", () => {
    const week = [ca("2026-11-02"), ca("2026-11-03", { totalOrders: 15, actualGmv: 15e6 }), ca("2026-11-04", { liveDurationMinutes: 120, actualGmv: 20e6, totalViews: 4_000, productClicks: 2_000, totalOrders: 20 })];
    const { card, sessions } = setup(week);
    const w = buildWeeklyChannel({ card, sessions, from: "2026-11-02", to: "2026-11-08", today: "2026-11-09" });
    const a = analyzeWeek({ w, card, sessions, next: { from: "2026-11-09", to: "2026-11-15" } });
    const gap = a.gap!;
    const target = gap.find((g) => g.key === "target")!.value, actual = gap.find((g) => g.key === "actual")!.value;
    const deltas = gap.filter((g) => g.kind === "delta").reduce((s, g) => s + g.value, 0);
    expect(target).toBe(90e6);
    expect(actual).toBe(65e6);
    expect(target + deltas).toBeCloseTo(actual, 0);
    // ca nghỉ sớm (2h / 3h) hiện ở nhánh Giờ live, CTOR ở nhánh CTOR
    expect(gap.find((g) => g.key === "hours")!.value).toBeLessThan(0);
    expect(gap.find((g) => g.key === "ctor")!.value).toBeLessThan(0);
    expect(a.improvements.some((f) => f.title.startsWith("CTOR"))).toBe(true);
  });

  test("so CÙNG LOẠI NGÀY: ca D-Day gấp đôi Daily nhưng bằng D-Day tháng trước ⇒ bình thường, không phải phát huy", () => {
    const dd = ca("2026-11-10", { actualGmv: 60e6, totalOrders: 60, totalViews: 12_000, productClicks: 6_000, impressions: 240_000 });
    expect(resolveCampBucketType("2026-11-10", "TikTok")).toBe("dday");
    const { card, sessions } = setup([dd], [], "2026-11-12");
    const w = buildWeeklyChannel({ card, sessions, from: "2026-11-09", to: "2026-11-15", today: "2026-11-12" });
    const a = analyzeWeek({ w, card, sessions, next: { from: "2026-11-16", to: "2026-11-22" } });
    const r = a.sessions.find((x) => x.session.id === dd.id)!;
    expect(r.bucket).toBe("dday");
    expect(r.fallback).toBe(false);
    expect(r.ratio).toBeCloseTo(1, 5);
    expect(r.verdict).toBe("normal");
  });

  test("dự báo tuần sau = giờ lịch × mức thường cùng loại ngày; cần/giờ so thường đạt", () => {
    const week = [ca("2026-11-02")];
    const { card, sessions } = setup(week, [{ date: "2026-11-17", target: 40e6 }]);
    const w = buildWeeklyChannel({ card, sessions, from: "2026-11-02", to: "2026-11-08", today: "2026-11-09" });
    const a = analyzeWeek({ w, card, sessions, next: { from: "2026-11-16", to: "2026-11-22" } });
    expect(a.next.slots).toBe(1);
    expect(a.next.hours).toBe(3);
    expect(a.next.target).toBe(40e6);
    expect(a.next.base).toBeCloseTo(30e6, 0); // 3h × 10M/giờ Daily
    expect(a.next.needPerHour).toBeCloseTo(40e6 / 3, 0);
    expect(a.next.usualPerHour).toBeCloseTo(10e6, 0);
  });

  test("tuần sau sang tháng khác ⇒ không đọc kế hoạch tháng này", () => {
    const { card, sessions } = setup([ca("2026-11-30")], [], "2026-12-01");
    const w = buildWeeklyChannel({ card, sessions, from: "2026-11-30", to: "2026-11-30", today: "2026-12-01" });
    const a = analyzeWeek({ w, card, sessions, next: { from: "2026-12-01", to: "2026-12-06" } });
    expect(a.next.otherMonth).toBe(true);
    expect(a.next.slots).toBe(0);
  });
});

describe("driverParts", () => {
  test("các phần cộng đúng ΔGMV; thiếu đơn rút về chuỗi ngắn", () => {
    const e = aggOf([ca("2026-10-20")], "TikTok");
    const x = aggOf([ca("2026-10-21", { totalViews: 7_200, productClicks: 3_000, totalOrders: 24, actualGmv: 26.4e6 })], "TikTok");
    const p = driverParts(e, x, "TikTok")!;
    expect(p.reduce((s, q) => s + q.value, 0)).toBeCloseTo(x.gmv - e.gmv, 0);
    expect(p.find((q) => q.key === "viewsPerHour")!.change).toBeCloseTo(0.2, 5);
    const noClicks = aggOf([ca("2026-10-22", { productClicks: 0 })], "TikTok");
    expect(driverParts(e, noClicks, "TikTok")!.map((q) => q.key)).toEqual(["hours", "viewsPerHour", "gmvPerView"]);
  });
});

describe("tăng trưởng so cùng kỳ", () => {
  test("cùng ngày tháng trước; ngày không có thì lùi về cuối tháng; cả tháng so cả tháng", () => {
    expect(samePeriodLastMonth("2026-12-01", "2026-12-06")).toEqual({ from: "2026-11-01", to: "2026-11-06" });
    expect(samePeriodLastMonth("2026-12-28", "2026-12-31")).toEqual({ from: "2026-11-28", to: "2026-11-30" });
    expect(samePeriodLastMonth("2026-11-01", "2026-11-30")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
  });

  test("kỳ cắt ở ngày cuối có số, so GMV thực với cùng kỳ và kỳ liền trước", () => {
    const week = [ca("2026-11-02"), ca("2026-11-03", { actualGmv: 60e6 })];
    const { card, sessions } = setup(week);
    const all = [...sessions, ca("2026-10-02", { actualGmv: 45e6 }), ca("2026-10-31", { actualGmv: 20e6 })];
    const w = buildWeeklyChannel({ card, sessions: all, from: "2026-11-02", to: "2026-11-08", today: "2026-11-09" });
    const a = analyzeWeek({ w, card, sessions: all, next: { from: "2026-11-09", to: "2026-11-15" } });
    expect(a.growth!.to).toBe("2026-11-03");
    expect(a.growth!.windows.map((x) => [x.from, x.to])).toEqual([["2026-10-02", "2026-10-03"], ["2026-10-31", "2026-11-01"]]);
    const gmv = a.growth!.rows.find((r) => r.key === "gmv")!;
    const base = all.filter((s) => s.date >= "2026-10-02" && s.date <= "2026-10-03").reduce((n, s) => n + (s.actualGmv ?? 0), 0);
    expect(gmv.cur).toBe(90e6);
    expect(gmv.vals[0].v).toBe(base);
    expect(gmv.vals[0].change).toBeCloseTo((90e6 / base - 1) * 100, 5);
  });
});
