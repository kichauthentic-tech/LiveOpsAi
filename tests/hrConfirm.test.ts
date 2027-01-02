import { expect, test } from "vitest";
import { buildHrMonth } from "../src/lib/hr/timesheet";
import { canConfirmMonth, confirmChanges, confirmLines, confirmState, type TimesheetConfirm } from "../src/lib/hr/confirm";
import type { LiveSession, Talent } from "../src/types";

const ca = (id: string, o: Partial<LiveSession> = {}, r: { otMinutes?: number; earlyLeaveMinutes?: number } = {}) =>
  ({ id, date: "2026-12-05", startTime: "09:00", endTime: "12:00", status: "Completed", platform: "TikTok", brandId: "b", brandName: "B", hostId: "me", hostName: "Tôi", coHostId: "x", coHostName: "X", actualGmv: 1,
    report: { otMinutes: 0, earlyLeaveMinutes: 0, lateMinutes: 0, ...r }, ...o }) as unknown as LiveSession;
const me = (sessions: LiveSession[]) => buildHrMonth({ month: "2026-12", sessions, talents: [{ id: "me", name: "Tôi" }, { id: "x", name: "X" }] as Talent[], commitments: [] }).people.find((p) => p.talentId === "me")!;
const sent = (sessions: LiveSession[], o: Partial<TimesheetConfirm> = {}): TimesheetConfirm => ({ talentId: "me", month: "2026-12", status: "confirmed", lines: confirmLines(me(sessions)), disputes: [], submittedAt: "2027-01-03T00:00:00Z", ...o });

test("bảng công của tôi: tách Host / Trợ, OT − về sớm, đổi người theo đoạn, bỏ ca huỷ", () => {
  const p = me([
    ca("a", {}, { otMinutes: 30 }),
    ca("b", { date: "2026-12-11", hostId: "x", coHostId: "me" }, { earlyLeaveMinutes: 60 }),
    ca("c", { date: "2026-12-12", staffSegments: [{ talentId: "me", talentName: "", role: "host", fromMin: 0, toMin: 60 }, { talentId: "x", talentName: "", role: "host", fromMin: 60, toMin: 180 }] as LiveSession["staffSegments"] }),
    ca("d", { status: "Cancelled" })
  ]);
  expect([p.shifts, p.hostMinutes, p.coHostMinutes, p.ot, p.early, p.days[11]]).toEqual([3, 270, 120, 30, 60, 60]);
});

test("chưa gửi / đã xác nhận / báo sai", () => {
  const list = [ca("a")];
  expect(confirmState(me(list), undefined)).toBe("none");
  expect(confirmState(me(list), sent(list))).toBe("confirmed");
  expect(confirmState(me(list), sent(list, { status: "disputed", disputes: [{ sessionId: "a", note: "thiếu 15 phút" }] }))).toBe("disputed");
});

test("HCNS sửa giờ, thêm ca hoặc bỏ ca sau khi đã gửi ⇒ chờ xác nhận lại, nêu đúng ca", () => {
  const old = sent([ca("a"), ca("b", { date: "2026-12-06" })]);
  const now = me([ca("a", {}, { otMinutes: 15 }), ca("c", { date: "2026-12-07" })]);
  expect(confirmState(now, old)).toBe("changed");
  expect(confirmChanges(now, old)).toEqual([
    { sessionId: "a", role: "host", before: 180, after: 195 },
    { sessionId: "b", role: "host", before: 180, after: 0 },
    { sessionId: "c", role: "host", before: 0, after: 180 }
  ]);
});

test("chỉ xác nhận khi hết tháng, từ tháng 12/2026", () => {
  expect([canConfirmMonth("2026-12", "2026-12-31"), canConfirmMonth("2026-12", "2027-01-01"), canConfirmMonth("2026-11", "2027-01-01")]).toEqual([false, true, false]);
});
