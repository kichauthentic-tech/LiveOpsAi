import { expect, test } from "vitest";
import { payBoundary, payMinutes, roundPayMinutes } from "../src/lib/payRounding";
import { billableSessionHours } from "../src/lib/pnl";
import { accountMinutes, buildHrMonth } from "../src/lib/hr/timesheet";
import type { LiveSession, Talent } from "../src/types";

test("dưới 5' bỏ, từ 5' tính đủ số phút, lẻ dưới 5' quanh mốc nửa giờ về mốc", () => {
  expect([0, 4, 5, 6, 15, 21, 25, 26, 29, 34, 35, 45, 50, 58, 62, 70].map(roundPayMinutes)).toEqual([0, 0, 5, 6, 15, 21, 25, 30, 30, 30, 35, 45, 50, 60, 60, 70]);
});

test("ca trước 01/12/2026 giữ số phút đã khai", () => {
  expect(payMinutes("2026-11-30", 58)).toBe(58);
  expect(payMinutes("2026-12-01", 58)).toBe(60);
});

test("mốc đổi người: giữ đầu/cuối ca, mốc giữa theo cùng luật", () => {
  expect([0, 50, 118, 180].map((m) => payBoundary("2026-12-05", m, 180))).toEqual([0, 50, 120, 180]);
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
