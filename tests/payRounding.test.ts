import { expect, test } from "vitest";
import { payAdjust, payBoundary } from "../src/lib/payRounding";
import { billableSessionHours } from "../src/lib/pnl";
import { accountMinutes, buildHrMonth } from "../src/lib/hr/timesheet";
import type { LiveSession, Talent } from "../src/types";

const net = (r: { ot?: number; early?: number; late?: number }, date = "2026-12-05") => {
  const a = payAdjust(date, r);
  return a.ot - a.early - a.late;
};

test("giờ công tròn xuống mốc 5': 2h34 = 2h30, 2h36 = 2h35, 2h39 = 2h35, 2h06 = 2h05", () => {
  const ca3h = (early: number) => 180 + net({ early });
  expect([26, 24, 21, 54].map(ca3h)).toEqual([150, 155, 155, 125]);
  expect([6, 9, 15, 34, 58].map((ot) => net({ ot }))).toEqual([5, 5, 15, 30, 55]);
});

test("lệch dưới 5' bỏ, ca trước 01/12/2026 giữ số đã khai", () => {
  expect(payAdjust("2026-12-05", { ot: 4, early: 2, late: 3 })).toEqual({ ot: 0, early: 0, late: 0 });
  expect(net({ early: 58 }, "2026-11-30")).toBe(-58);
});

test("khai nhiều loại cùng ca: làm tròn một lần trên tổng, không khoản nào âm", () => {
  for (let ot = 5; ot < 40; ot++) for (let early = 5; early < 40; early++) for (let late = 5; late < 40; late++) {
    const a = payAdjust("2026-12-05", { ot, early, late });
    if (a.ot - a.early - a.late !== Math.floor((ot - early - late) / 5) * 5 || Math.min(a.ot, a.early, a.late) < 0) throw new Error(`${ot}/${early}/${late}`);
  }
});

test("mốc đổi người: giữ đầu/cuối ca, mốc giữa về mốc 5' bên dưới, đoạn dưới 5' bỏ", () => {
  expect([0, 3, 50, 118, 178, 180].map((m) => payBoundary("2026-12-05", m, 180))).toEqual([0, 0, 50, 115, 180, 180]);
});

const session = (report: Partial<NonNullable<LiveSession["report"]>>, extra: Partial<LiveSession> = {}) =>
  ({
    id: "s1", date: "2026-12-05", startTime: "11:00", endTime: "14:00", status: "Completed", platform: "Shopee", brandId: "b", brandName: "B",
    hostId: "h", hostName: "Host", coHostId: "a", coHostName: "Trợ", actualGmv: 1,
    report: { otMinutes: 0, earlyLeaveMinutes: 0, lateMinutes: 0, ...report }, ...extra
  }) as unknown as LiveSession;

test("công của ca và bảng HCNS cùng một số đã làm tròn", () => {
  const talents = [{ id: "h", name: "Host" }, { id: "a", name: "Trợ" }] as Talent[];
  const s = session({ earlyLeaveMinutes: 58 });
  expect(billableSessionHours(s)).toBe(2);
  expect(billableSessionHours(session({ otMinutes: 15 }))).toBe(3.25);
  expect(billableSessionHours(session({ otMinutes: 4 }))).toBe(3);
  const hr = buildHrMonth({ month: "2026-12", sessions: [s], talents, commitments: [] });
  expect(hr.people.map((p) => p.minutes)).toEqual([120, 120]);
  expect(hr.accounts[0].caMinutes).toBe(120);
  expect(accountMinutes(hr.people[0], hr.accounts[0].key)).toBe(hr.people[0].minutes);
});
