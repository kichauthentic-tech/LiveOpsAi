// 04/12/2026 — user: "sao toàn khung giống nhau hết ở các account" ⇒ khung giờ xếp ca học RIÊNG từng kênh (so cùng ngày, tự kiểm theo
// tháng). Xem src/lib/scheduling/frameEffects.ts.
import { describe, expect, test } from "vitest";
import type { LiveSession } from "../src/types";
import { FRAME_BANDS, frameBandOf, learnFrameEffects, type FrameRow } from "../src/lib/scheduling/frameEffects";
import { buildHistory, suggestMonthPlan } from "../src/lib/scheduling/suggestEngine";
import { DEFAULT_ENGINE_PARAMS } from "../src/lib/scheduling/engineParams";
import { getCampaignDayInfo } from "../src/lib/campaignDays";

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const band = (t: string) => frameBandOf(toMin(t));
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00`); d <= new Date(`${to}T00:00:00`); d.setDate(d.getDate() + 1)) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }
  return out;
};
// Nhiễu cố định theo ngày/ca (không random) để kết quả ổn định.
const noise = (i: number) => 1 + 0.15 * Math.sin(i * 12.9898);

describe("learnFrameEffects", () => {
  test("ngày Campaign khung khuya bán hơn ổn định ⇒ bật, hệ số > 1; ngày thường phẳng ⇒ hệ số ~1", () => {
    const rows: FrameRow[] = [];
    days("2026-07-01", "2026-11-30").forEach((date, i) => {
      const camp = !!getCampaignDayInfo(date, "TikTok");
      rows.push({ date, startMin: toMin("11:00"), hours: 3, gmv: 30e6 * noise(i), kind: camp ? "camp" : "daily" });
      rows.push({ date, startMin: toMin("21:00"), hours: 3, gmv: 30e6 * (camp ? 1.5 : 1) * noise(i + 7), kind: camp ? "camp" : "daily" });
    });
    const fe = learnFrameEffects(rows, "2026-12-04", 8, 45);
    expect(fe.camp.on).toBe(true);
    expect(fe.camp.check?.gain ?? 0).toBeGreaterThan(0.2);
    expect(fe.camp.mult[band("21:00")]).toBeGreaterThan(1.15);
    expect(fe.camp.mult[band("11:00")]).toBeLessThan(0.95);
    expect(Math.abs(fe.daily.mult[band("21:00")] / fe.daily.mult[band("11:00")] - 1)).toBeLessThan(0.08);
  });

  test("khung tốt đổi chiều mỗi tháng ⇒ nghe theo hệ số lỗ ⇒ tắt", () => {
    const rows: FrameRow[] = [];
    days("2026-06-01", "2026-11-30").forEach((date, i) => {
      if (getCampaignDayInfo(date, "TikTok")) return;
      const noonBetter = Number(date.slice(5, 7)) % 2 === 0;
      rows.push({ date, startMin: toMin("10:00"), hours: 3, gmv: 30e6 * (noonBetter ? 1.4 : 0.7) * noise(i), kind: "daily" });
      rows.push({ date, startMin: toMin("20:00"), hours: 3, gmv: 30e6 * noise(i + 3), kind: "daily" });
    });
    const fe = learnFrameEffects(rows, "2026-12-04", 8, 45);
    expect(fe.daily.check).not.toBeNull();
    expect(fe.daily.check!.gain).toBeLessThan(0);
    expect(fe.daily.on).toBe(false);
  });

  test("khung ngày thường chưa từng live không mượn chiều tốt của ngày Campaign", () => {
    const rows: FrameRow[] = [];
    days("2026-08-01", "2026-11-30").forEach((date, i) => {
      const camp = !!getCampaignDayInfo(date, "TikTok");
      rows.push({ date, startMin: toMin("10:00"), hours: 3, gmv: 30e6 * noise(i), kind: camp ? "camp" : "daily" });
      rows.push({ date, startMin: toMin("20:00"), hours: 3, gmv: 30e6 * noise(i + 1), kind: camp ? "camp" : "daily" });
      if (camp) rows.push({ date, startMin: toMin("15:00"), hours: 3, gmv: 60e6 * noise(i + 2), kind: "camp" });
    });
    const fe = learnFrameEffects(rows, "2026-12-04", 8, 45);
    expect(fe.camp.mult[band("15:00")]).toBeGreaterThan(1.3);
    expect(fe.daily.n[band("15:00")]).toBe(0);
    expect(fe.daily.mult[band("15:00")]).toBeLessThanOrEqual(0.95 + 1e-9);
  });

  test("8 khung bắt đầu phủ cả ngày, ca qua 0h vào khung từ 21h", () => {
    expect(FRAME_BANDS.length).toBe(8);
    expect(frameBandOf(toMin("09:00"))).toBe(0);
    expect(frameBandOf(toMin("11:00"))).toBe(1);
    expect(frameBandOf(toMin("20:30"))).toBe(6);
    expect(frameBandOf(toMin("23:00"))).toBe(7);
  });
});

const mk = (brandId: string, id: string, date: string, start: string, end: string, gmv: number): LiveSession =>
  ({ id, title: "", brandId, brandName: brandId, hostId: "h", hostName: "H", platform: "TikTok", date, startTime: start, endTime: end, status: "Completed", monthPublished: true, dataSource: "tiktok_reconciled", actualGmv: gmv, totalOrders: 10, totalViews: 1000 }) as LiveSession;

// Hai brand cùng sàn, cùng khung ca thật (trưa + tối), khác nhau ở khung nào bán tốt.
function brandHistory(brandId: string, noon: number, evening: number) {
  const out: LiveSession[] = [];
  days("2026-08-01", "2026-11-30").forEach((date, i) => {
    out.push(mk(brandId, `${brandId}${date}a`, date, "10:00", "13:00", 20e6 * noon * noise(i)));
    out.push(mk(brandId, `${brandId}${date}b`, date, "19:00", "22:00", 20e6 * evening * noise(i + 5)));
  });
  return out;
}
const plan = (h: ReturnType<typeof buildHistory>, frameByChannel: boolean) =>
  suggestMonthPlan(h, {
    month: "2027-01", today: "2026-12-04", committedHours: 93, targetGmv: 0, liveWindowStart: "09:00", liveWindowEnd: "00:30",
    defaultSlotHours: 3, maxSlotsPerDay: 6, params: { ...DEFAULT_ENGINE_PARAMS, frameByChannel }
  });
const dailyStarts = (r: ReturnType<typeof plan>) => {
  const c = new Map<string, number>();
  for (const s of r.slots) if (!getCampaignDayInfo(s.date, "TikTok")) c.set(s.startTime, (c.get(s.startTime) ?? 0) + 1);
  return c;
};

test("bộ xếp ca: brand tối mạnh và brand trưa mạnh ra khung khác nhau; cả hai giữ khung đã live (không bịa 18–21 + 21–00)", () => {
  const params = { ...DEFAULT_ENGINE_PARAMS, frameByChannel: true };
  const eve = buildHistory(brandHistory("E", 0.7, 1.4), "E", "2026-12-04", { params });
  const noon = buildHistory(brandHistory("N", 1.4, 0.7), "N", "2026-12-04", { params });
  // 93h ≈ 1 ca/ngày: mỗi brand chọn khung mạnh của mình.
  const e = dailyStarts(plan(eve, true));
  const n = dailyStarts(plan(noon, true));
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0][0];
  expect(top(e)).toBe("19:00");
  expect(top(n)).toBe("10:00");
  for (const m of [e, n]) for (const st of m.keys()) expect(["10:00", "19:00"]).toContain(st);
});

test("tắt frameByChannel ⇒ không có ghi chú khung theo kênh trong lý do ca", () => {
  const params = { ...DEFAULT_ENGINE_PARAMS, frameByChannel: false };
  const h = buildHistory(brandHistory("E", 0.7, 1.4), "E", "2026-12-04", { params });
  const r = plan(h, false);
  expect(r.slots.some((s) => s.reason.includes("so cùng ngày"))).toBe(false);
  const on = plan(buildHistory(brandHistory("E", 0.7, 1.4), "E", "2026-12-04", {}), true);
  expect(on.slots.some((s) => s.reason.includes("so cùng ngày"))).toBe(true);
});
