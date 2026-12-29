import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const { phienCount, shiftCounts } = await import("../src/lib/report/shopeeSnapshot");

const stream = (time: string, hours: number) => ({ date: "2026-11-10", time, durationSec: hours * 3600 }) as Parameters<typeof shiftCounts>[0][number];
const ca = (startTime: string, endTime: string, liveRoomIds?: string[], status = "Completed") =>
  ({ date: "2026-11-10", startTime, endTime, status, liveRoomIds }) as unknown as Parameters<typeof shiftCounts>[1][number];
const rows = (n: number[]) => n.map((c) => ({ ca: c }));

describe("shiftCounts — đếm phiên Shopee theo ca", () => {
  const long = "SHP-2026-11-10-0900";

  it("một phiên nối dài qua 5 ca đếm là 5", () => {
    const shifts = [["09:00", "12:00"], ["12:00", "15:00"], ["15:00", "18:00"], ["18:00", "21:00"], ["21:00", "00:30"]].map(([a, b]) => ca(a, b, [long]));
    expect(phienCount(rows(shiftCounts([stream("09:00", 15.5)], shifts)))).toBe(5);
  });

  it("bật lại trong cùng một ca chỉ đếm 1, phiên ngoài ca vẫn đếm 1", () => {
    const streams = [stream("09:00", 1), stream("10:30", 1), stream("20:00", 2)];
    const n = shiftCounts(streams, [ca("09:00", "12:00", [long, "SHP-2026-11-10-1030"])]);
    expect(n).toEqual([1, 0, 1]);
  });

  it("ca chưa có mã thì gắn theo giờ; ca huỷ không tính", () => {
    const n = shiftCounts([stream("09:00", 6)], [ca("09:00", "12:00"), ca("12:00", "15:00"), ca("15:00", "18:00", undefined, "Cancelled")]);
    expect(n).toEqual([2]);
  });
});
