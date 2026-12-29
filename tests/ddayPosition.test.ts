// D-Day theo vị trí ngày (04/12/2026): D-2 / D-1 / ngày đôi có hệ số riêng — tháng chỉ có một phần đợt (31/1 = D-2 của 2.2) không còn
// bị chấm như ngày đôi. Chạy: npx vitest run tests/ddayPosition.test.ts
import { expect, test } from "vitest";
import { LiveSession } from "../src/types";
import { ddayPosition } from "../src/lib/campaignDays";
import { fitAllocationModel, glmWeights } from "../src/lib/performance/allocationModel";
import { DEFAULT_ENGINE_PARAMS } from "../src/lib/scheduling/engineParams";
import { buildHistory, estimateSlots } from "../src/lib/scheduling/suggestEngine";
import { resolveCampBucketType } from "../src/lib/campaignDays";
import { eachDay } from "../src/lib/dateUtils";

const P = DEFAULT_ENGINE_PARAMS;
let seq = 0;
const ca = (date: string, start: string, gmvPerHour: number): LiveSession =>
  ({
    id: `s${++seq}`, title: "", brandId: "b", brandName: "B", hostId: "h", hostName: "H", platform: "Shopee", date, startTime: start,
    endTime: `${String((Number(start.slice(0, 2)) + 3) % 24).padStart(2, "0")}:00`, status: "Completed", monthPublished: true,
    dataSource: "tiktok_reconciled", targetGmv: 0, actualGmv: gmvPerHour * 3, totalOrders: 10, avgWatchTimeSeconds: 0, peakViewers: 0,
    totalViews: 1000, ctrAvg: 0, cvrAvg: 0, liveDurationMinutes: 180
  }) as LiveSession;

// Thế giới giả kiểu VERA Shopee: ngày thường 1M/giờ; D-2 ×1, D-1 ×4, ngày đôi ×6; Mid/Pay ×1,5.
function world(): LiveSession[] {
  const out: LiveSession[] = [];
  let i = 0;
  for (const d of eachDay("2026-06-01", "2026-11-30")) {
    const b = resolveCampBucketType(d, "Shopee");
    const mult = b === "dday" ? [1, 4, 6][ddayPosition(d, "Shopee")] : b === "daily" ? 1 : 1.5;
    for (const st of ["12:00", "19:00"]) out.push(ca(d, st, 1e6 * mult * (1 + (((i++ * 7919) % 11) - 5) * 0.01)));
  }
  return out;
}

test("ddayPosition: 0 = D-2, 2 = ngày đôi, kể cả đợt vắt qua năm", () => {
  expect(ddayPosition("2027-01-31", "Shopee")).toBe(0);
  expect(ddayPosition("2027-02-01", "Shopee")).toBe(1);
  expect(ddayPosition("2027-02-02", "Shopee")).toBe(2);
  expect(ddayPosition("2026-12-30", "Shopee")).toBe(0);
  expect(ddayPosition("2027-01-01", "Shopee")).toBe(2);
  expect(ddayPosition("2027-01-15", "Shopee")).toBe(-1);
});

const slots = [
  { date: "2027-01-01", startTime: "19:00", endTime: "22:00" },
  { date: "2027-01-31", startTime: "19:00", endTime: "22:00" },
  { date: "2027-01-20", startTime: "19:00", endTime: "22:00" }
];

test("dự báo / chia target: 31/1 (D-2) thấp hơn hẳn 1/1 (ngày đôi), gần ngày thường", () => {
  const hist = world();
  const on = fitAllocationModel(hist, "2027-01", { ...P, allocUseDdayPos: true })!;
  const [d0, d2, daily] = glmWeights(slots, on, (d) => resolveCampBucketType(d, "Shopee"));
  expect(d0 / daily).toBeGreaterThan(4.5);
  expect(d2 / daily).toBeLessThan(1.6);
  // D-Day trung bình (hiển thị) không đổi ý nghĩa: vẫn ≈ trung bình cả đợt so với ngày thường.
  expect(on.bucket.dday).toBeGreaterThan(3);
  expect(on.bucket.dday).toBeLessThan(4.5);
  // Tắt ⇒ như cũ: cả hai ngày cùng một hệ số.
  const off = fitAllocationModel(hist, "2027-01", { ...P, allocUseDdayPos: false })!;
  const w = glmWeights(slots, off, (d) => resolveCampBucketType(d, "Shopee"));
  expect(w[0]).toBeCloseTo(w[1], 6);
});

test("xếp ca: điểm ngày 31/1 thấp hơn 1/1, ghi rõ vị trí trong lý do", () => {
  const h = buildHistory(world(), "b", "2026-12-03", { params: { ...P, allocUseDdayPos: true } });
  expect(h.ddayPosMultipliers[0]).toBeLessThan(h.ddayPosMultipliers[2]);
  const [d0, d2] = estimateSlots(h, slots, {});
  expect(d2).toBeLessThan(d0 * 0.6);
  const hOff = buildHistory(world(), "b", "2026-12-03", { params: { ...P, allocUseDdayPos: false } });
  expect(hOff.ddayPosMultipliers).toEqual([1, 1, 1]);
  const [e0, e2] = estimateSlots(hOff, slots, {});
  expect(e2).toBeCloseTo(e0, 0);
});
