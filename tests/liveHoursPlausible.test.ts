// Giờ live từ file đối soát đôi khi gán nhầm room vào ca (VERA Shopee 11/11/2026: ca 18–21h ra 543 phút) — sessionHours phải
// dùng giờ kế hoạch thay vì cộng phình. OT thật vẫn được tính.
import { expect, test } from "vitest";
import { plausibleLiveMinutes } from "../src/lib/sessionStatus";
import { sessionHours } from "../src/lib/performance/hostPerformance";
import type { LiveSession } from "../src/types";

const ca = (start: string, end: string, minutes?: number) => ({ startTime: start, endTime: end, liveDurationMinutes: minutes }) as LiveSession;

test("plausibleLiveMinutes: trong khung / OT thật giữ nguyên, vượt khung quá nhiều = null", () => {
  expect(plausibleLiveMinutes(180, 181)).toBe(181);
  expect(plausibleLiveMinutes(180, 120)).toBe(120); // tắt sớm là thật
  expect(plausibleLiveMinutes(180, 214)).toBe(214); // OT 34 phút (ca 21:00–00:30 ngày 11/12)
  expect(plausibleLiveMinutes(180, 292)).toBeNull(); // 292 phút cho ca 3 giờ
  expect(plausibleLiveMinutes(180, 543)).toBeNull();
  expect(plausibleLiveMinutes(120, 166)).toBeNull(); // ca 2h: ngưỡng 45 phút
  expect(plausibleLiveMinutes(180, 0)).toBeNull();
  expect(plausibleLiveMinutes(180, undefined)).toBeNull();
});

test("sessionHours: số phút gán nhầm ⇒ giờ kế hoạch; số hợp lý ⇒ giờ thật; không có số phút ⇒ giờ kế hoạch", () => {
  expect(sessionHours(ca("18:00", "21:00", 543))).toBe(3);
  expect(sessionHours(ca("21:00", "00:00", 361))).toBe(3);
  expect(sessionHours(ca("18:00", "21:00", 184))).toBeCloseTo(184 / 60, 5);
  expect(sessionHours(ca("18:00", "21:00", 120))).toBe(2);
  expect(sessionHours(ca("18:00", "21:00"))).toBe(3);
});
