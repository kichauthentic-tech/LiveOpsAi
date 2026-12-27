// Phiên trong file không thuộc ca nào chia 3 loại; bảng Chốt số ca chỉ hỏi loại "sát ca".
import { describe, expect, test } from "vitest";
import { classifyOutsideRow } from "../src/lib/reconciliation/outsideRows";
import type { ReconciliationRow } from "../src/lib/db/liveReconciliation";
import type { LiveSession } from "../src/types";

let n = 0;
const sess = (id: string, date: string, start: string, end: string, over: Partial<LiveSession> = {}) =>
  ({ id, date, startTime: start, endTime: end, status: "Completed", platform: "TikTok", ...over }) as LiveSession;
const row = (date: string, start: string, end: string, over: Partial<ReconciliationRow> = {}): ReconciliationRow => ({
  id: `r${++n}`, roomId: `room${n}`, startedAt: `${date}T${start}:00+07:00`, endedAt: `${date}T${end}:00+07:00`,
  gmv: 1_000_000, orders: 0, views: 0, durationMinutes: 0, bucket: "unassigned", matchedSessionIds: [], excluded: false, ...over
});

describe("phiên ngoài lịch chia 3 loại", () => {
  test("ngày brand không có ca nào ⇒ nhóm 'ngày không có ca'", () => {
    const s = [sess("a", "2026-10-07", "10:00", "12:00")];
    expect(classifyOutsideRow(row("2026-10-09", "20:00", "21:00"), s)).toBe("no_shift_day");
  });

  test("cách ca gần nhất dưới 30 phút ⇒ nhóm 'sát ca', phải xem tay", () => {
    const s = [sess("a", "2026-10-07", "10:00", "12:00")];
    expect(classifyOutsideRow(row("2026-10-07", "12:10", "13:00"), s)).toBe("near_shift");
    expect(classifyOutsideRow(row("2026-10-07", "09:40", "09:55"), s)).toBe("near_shift");
  });

  test("ngày có ca nhưng cách xa ⇒ nhóm 'ngoài giờ làm'", () => {
    const s = [sess("a", "2026-10-07", "10:00", "12:00")];
    expect(classifyOutsideRow(row("2026-10-07", "20:00", "22:00"), s)).toBe("off_hours");
  });

  test("ca đã huỷ không tính là có ca hôm đó", () => {
    const s = [sess("a", "2026-10-07", "10:00", "12:00", { status: "Cancelled" })];
    expect(classifyOutsideRow(row("2026-10-07", "10:30", "11:00"), s)).toBe("no_shift_day");
  });
});
