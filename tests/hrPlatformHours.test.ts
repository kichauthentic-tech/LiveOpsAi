import { expect, test } from "vitest";
import { liveMinutesByShift, roomSpans } from "../src/lib/hr/platformHours";
import { buildHrMonth } from "../src/lib/hr/timesheet";
import type { LiveSession } from "../src/types";

const t = (hm: string, day = "05") => `2026-12-${day}T${hm}:00+07:00`;
const room = (from: string, to: string, toDay = "05") => ({ started_at: t(from), ended_at: t(to, toDay) });
const span = (id: string, from: string, to: string) => ({ id, startMs: Date.parse(t(from)), endMs: Date.parse(t(to)) });

test("phòng chạy qua hai ca cắt ở mốc giao ca; ca bị ngắt phòng cộng các phòng; phòng không chạm ca nào bỏ qua", () => {
  const rooms = roomSpans([room("09:00", "15:00"), room("18:00", "19:00"), room("19:10", "21:00"), room("22:00", "23:00"), null]);
  const m = liveMinutesByShift(rooms, [span("a", "09:00", "12:30"), span("b", "12:30", "15:00"), span("c", "18:00", "21:00")]);
  expect([...m]).toEqual([["a", 210], ["b", 150], ["c", 170]]);
});

test("hai phòng chồng giờ chỉ tính một lần; ca sau mốc cuối của file thì chưa so được", () => {
  const rooms = roomSpans([room("09:00", "11:00"), room("10:00", "12:00")]);
  const m = liveMinutesByShift(rooms, [span("a", "09:00", "12:00"), span("b", "13:00", "15:00")]);
  expect([...m]).toEqual([["a", 180], ["b", null]]);
});

const ca = (id: string, startTime: string, endTime: string, more: Partial<LiveSession> = {}) =>
  ({ id, date: "2026-12-05", startTime, endTime, status: "Completed", platform: "TikTok", brandId: "b", brandName: "B", hostId: "h", hostName: "H", actualGmv: 1,
    report: { otMinutes: 0, earlyLeaveMinutes: 0, lateMinutes: 0 }, ...more }) as unknown as LiveSession;
const checks = (sessions: LiveSession[], rooms: ReturnType<typeof room>[]) =>
  buildHrMonth({ month: "2026-12", sessions, talents: [], commitments: [], rooms: new Map([["b|TikTok", roomSpans(rooms)]]) });

test("Cần kiểm: lệch từ 15 phút, không thấy phiên; đủ giờ thì không báo", () => {
  const out = checks([ca("a", "09:00", "12:00"), ca("b", "13:00", "15:00"), ca("c", "16:00", "18:00")], [room("09:00", "11:45"), room("16:05", "18:02")]);
  expect(out.checks.map((c) => [c.sessionId, c.reason])).toEqual([
    ["a", "Sàn ghi live 2h45, giờ công của ca 3h00"],
    ["b", "Không thấy phiên live trên sàn trong giờ ca"]
  ]);
  expect(out.accounts[0].compared).toBe(3);
});

test("brand tự live tiếp trong cùng phòng: số lúc giao ca khớp giờ công thì không báo; không có số giao ca thì báo", () => {
  const rooms = [room("10:00", "16:00")];
  expect(checks([ca("a", "10:00", "13:00", { liveDurationMinutes: 181 })], rooms).checks).toEqual([]);
  expect(checks([ca("a", "10:00", "13:00")], rooms).checks.map((c) => c.reason)).toEqual(["Sàn ghi live 6h00, giờ công của ca 3h00"]);
});

test("ca cuối tháng tắt live sớm 2 phút vẫn so được; ca kế tiếp mà phòng chỉ lấn 2 phút thì chưa", () => {
  const m = liveMinutesByShift(roomSpans([room("09:00", "11:58")]), [span("a", "09:00", "12:00")]);
  expect(m.get("a")).toBe(178);
  const n = liveMinutesByShift(roomSpans([room("09:00", "12:02")]), [span("a", "09:00", "12:00"), span("b", "12:00", "15:00")]);
  expect(n.get("b")).toBeNull();
});
