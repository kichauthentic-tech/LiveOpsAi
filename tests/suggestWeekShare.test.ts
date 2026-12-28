// 04/12 (user: "ngày thường sao có ca 14–17?"): luật rải đều tuần chia giờ ÷ SỐ TUẦN ⇒ tuần lẻ đầu tháng (T1/2027: 1–2/1 chỉ 2 ngày)
// được hạn mức như tuần 7 ngày, tuần đủ ngày bị phạt ×0,9 ⇒ CROCS T1 270h dồn ca thứ 4 14–17 vào thứ 7 2/1. Hạn mức tuần nay theo số ngày.
import { expect, test } from "vitest";
import type { LiveSession } from "../src/types";
import { buildHistory, suggestMonthPlan } from "../src/lib/scheduling/suggestEngine";
import { getCampaignDayInfo } from "../src/lib/campaignDays";

const mk = (id: string, date: string, start: string, end: string, gmv: number): LiveSession =>
  ({ id, title: "", brandId: "b", brandName: "B", hostId: "h", hostName: "H", platform: "TikTok", date, startTime: start, endTime: end, status: "Completed", monthPublished: true, dataSource: "tiktok_reconciled", actualGmv: gmv, totalOrders: 10, totalViews: 1000 }) as LiveSession;

test("tuần lẻ đầu tháng không hút ca thừa: ngày thường không có ca thứ 4 khi ngày thường khác còn 2 ca (CROCS T1/2027)", () => {
  const hist: LiveSession[] = [];
  for (let d = new Date("2026-08-03T00:00:00"); d <= new Date("2026-11-30T00:00:00"); d.setDate(d.getDate() + 1)) {
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const f = getCampaignDayInfo(date, "TikTok") ? 1.5 : 1;
    hist.push(mk(`${date}a`, date, "11:00", "14:00", 50e6 * f), mk(`${date}b`, date, "18:00", "21:00", 59e6 * f), mk(`${date}c`, date, "21:00", "00:00", 62e6 * f));
    if (Number(date.slice(8)) % 9 === 0) hist.push(mk(`${date}d`, date, "14:00", "17:00", 45e6 * f));
  }
  const h = buildHistory(hist, "b", "2026-12-03", {});
  const r = suggestMonthPlan(h, { month: "2027-01", today: "2026-12-03", committedHours: 270, targetGmv: 0, liveWindowStart: "09:00", liveWindowEnd: "00:30", defaultSlotHours: 3, maxSlotsPerDay: 6 });
  const per = new Map<string, number>();
  for (const s of r.slots) if (!getCampaignDayInfo(s.date, "TikTok")) per.set(s.date, (per.get(s.date) ?? 0) + 1);
  const counts = [...per.values()];
  expect(counts.length).toBeGreaterThan(15);
  // Còn ngày thường chỉ 2 ca thì không ngày thường nào được 4 ca.
  if (Math.min(...counts) <= 2) expect(Math.max(...counts)).toBeLessThanOrEqual(3);
  expect(per.get("2027-01-02") ?? 0).toBeLessThanOrEqual(3);
});
