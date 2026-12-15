import { describe, expect, test, vi } from "vitest";
import type { LiveSession } from "../src/types";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const { actionsOf, lastCampWindow, liveDays, readDay, readPerformance } = await import("../src/lib/liveReading/performanceReading");
const { resolveCampBucketType } = await import("../src/lib/campaignDays");

// Số liệu bịa hoàn toàn (repo công khai). Ca chuẩn 3 giờ: 3.000 lượt xem, 600 lượt bấm, 30 đơn, đơn 500.000.
let n = 0;
const shift = (date: string, over: Partial<LiveSession> = {}): LiveSession =>
  ({
    id: `s${++n}`,
    brandId: "b",
    platform: "TikTok",
    date,
    startTime: "09:00",
    endTime: "12:00",
    status: "Completed",
    hostName: "H",
    targetGmv: 15_000_000,
    actualGmv: 15_000_000,
    totalOrders: 30,
    totalViews: 3000,
    impressions: 30_000,
    productClicks: 600,
    avgWatchTimeSeconds: 40,
    commentsCount: 150,
    sharesCount: 30,
    newFollowers: 15,
    ...over
  }) as LiveSession;

const history = ["2026-09", "2026-10", "2026-11"].flatMap((m) => [shift(`${m}-17`), shift(`${m}-18`)]);
const channel = (sessions: LiveSession[]) => ({ sessions, platform: "TikTok" as const, bucketOf: (d: string) => resolveCampBucketType(d) });
// Nửa số đơn: chỉ tỷ lệ bấm thành đơn hỏng.
const weakBuy = { totalOrders: 15, actualGmv: 7_500_000 };

describe("đọc hiệu suất", () => {
  test("hụt vì bấm mà không mua: chỉ ra đúng chỉ số, tiền chênh và mức đạt", () => {
    const r = readPerformance(channel([...history, shift("2026-12-17", weakBuy)]), "2026-12-17", "2026-12-17")!;
    expect(r.gmv).toBe(7_500_000);
    expect(r.target).toBe(15_000_000);
    expect(r.usual).toBeCloseTo(15_000_000);
    const [first] = actionsOf(r);
    expect(first.key).toBe("ctor");
    expect(first.money).toBeCloseTo(-7_500_000);
    expect(first.usual).toBeCloseTo(0.05);
    expect(first.passAt).toBeCloseTo(0.045);
    expect(actionsOf(r)).toHaveLength(1);
    expect(r.shifts[0].worst?.change).toBeCloseTo(-0.5);
    expect(r.enough).toBe(false);
  });

  test("ca huỷ hoặc chưa có số đứng riêng, không kéo chỉ số", () => {
    const off = shift("2026-12-17", { status: "Cancelled", actualGmv: 0, totalViews: 0 });
    const r = readPerformance(channel([...history, shift("2026-12-17"), off]), "2026-12-17", "2026-12-17")!;
    expect(r.shifts).toHaveLength(1);
    expect(r.missing).toEqual({ count: 1, target: 15_000_000 });
    expect(readPerformance(channel([off]), "2026-12-17", "2026-12-17")).toBeNull();
  });

  test("so đúng giai đoạn: D-2 so với D-2 các tháng trước, không lẫn ngày đôi", () => {
    const d2 = ["2026-09-07", "2026-10-08", "2026-11-09"].flatMap((d) => [shift(d), shift(d)]);
    const dday = ["2026-09-09", "2026-10-10", "2026-11-11"].flatMap((d) => {
      const big = { actualGmv: 60_000_000, totalOrders: 120, totalViews: 12_000, impressions: 120_000, productClicks: 2400 };
      return [shift(d, big), shift(d, big)];
    });
    const r = readPerformance(channel([...history, ...d2, ...dday, shift("2026-12-10")]), "2026-12-10", "2026-12-10")!;
    expect(r.usual).toBeCloseTo(15_000_000);
    expect(r.phase).toBe("D-Day · D-2");
    expect(r.factors.every((f) => Math.abs(f.change) < 0.01)).toBe(true);
  });

  test("đếm số ngày hỏng liền và chấm lại việc của ngày live trước", () => {
    const ch = channel([...history, shift("2026-12-17", weakBuy), shift("2026-12-18", weakBuy), shift("2026-12-19")]);
    expect(readDay(ch, "2026-12-18")!.streak).toBe(2);
    expect(readDay(ch, "2026-12-18")!.follow?.status).toBe("chưa đỡ");
    expect(readDay(ch, "2026-12-19")!.follow).toMatchObject({ date: "2026-12-18", status: "đạt" });
    expect(readDay(ch, "2026-12-19")!.streak).toBe(0);
  });

  test("dấu hiệu khán giả tính trên lượt xem", () => {
    const r = readPerformance(channel([...history, shift("2026-12-17", { commentsCount: 75, newFollowers: 30 })]), "2026-12-17", "2026-12-17")!;
    const by = Object.fromEntries(r.signals.map((s) => [s.key, s.change]));
    expect(by.comments).toBeCloseTo(-0.5);
    expect(by.followers).toBeCloseTo(1);
    expect(by.err).toBeCloseTo(0);
  });

  test("đợt campaign gần nhất và các ngày có số", () => {
    const ch = channel([...history, shift("2026-12-10"), shift("2026-12-11"), shift("2026-12-12"), shift("2026-12-17")]);
    expect(lastCampWindow(ch)).toMatchObject({ from: "2026-12-10", to: "2026-12-12" });
    expect(liveDays(ch.sessions).at(-1)).toBe("2026-12-17");
    expect(lastCampWindow(channel([shift("2026-12-17")]))).toBeNull();
  });
});
