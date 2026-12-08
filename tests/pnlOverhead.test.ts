import { describe, it, expect } from "vitest";
import { estimateOf, estimateTotal, netProfit, rowNeed, monthOverheads, overheadOn, type CostEstimate } from "../src/lib/pnlOverhead";
import type { PnlRow } from "../src/lib/pnlDashboard";
import type { LiveSession } from "../src/types";
import type { AccountProfit } from "../src/lib/opsProfit";

const est = (effectiveMonth: string, ...amounts: number[]): CostEstimate => ({ effectiveMonth, items: amounts.map((amount, i) => ({ label: `k${i}`, amount })) });
const row = (date: string, hours: number, state: PnlRow["state"] = "done", key = "a|TikTok") => ({ date, hours, state, key }) as PnlRow;
const ca = (date: string, hours: number, extra: Partial<LiveSession> = {}) => ({ date, startTime: "10:00", endTime: `${10 + hours}:00`, status: "Upcoming", platform: "TikTok", ...extra }) as LiveSession;

describe("chi phí công ty ước tính", () => {
  const list = [est("2026-12", 300), est("2026-10", 100, 100)];

  it("lấy bản mới nhất không sau tháng xem; tháng trước bản đầu dùng bản đầu", () => {
    expect(estimateTotal(estimateOf(list, "2026-11"))).toBe(200);
    expect(estimateTotal(estimateOf(list, "2027-01"))).toBe(300);
    expect(estimateTotal(estimateOf(list, "2026-09"))).toBe(200);
    expect(estimateOf([], "2026-11")).toBeUndefined();
  });

  it("chia theo giờ ca trong lịch: ca huỷ, nạp bù, Website không tính; cộng mọi account đúng bằng tổng tháng", () => {
    const sessions = [ca("2026-11-01", 3), ca("2026-11-02", 5), ca("2026-11-03", 4, { status: "Cancelled" }), ca("2026-11-04", 2, { isBackfill: true }), ca("2026-11-05", 2, { platform: "Website" as LiveSession["platform"] })];
    const ov = monthOverheads(sessions, list, ["2026-11"]);
    expect(ov.get("2026-11")).toEqual({ total: 200, hours: 8, perHour: 25 });
    const rows = [row("2026-11-01", 3), row("2026-11-02", 5, "upcoming", "b|Shopee"), row("2026-11-03", 4, "cancelled")];
    expect(overheadOn(rows, ov)).toBe(200);
    expect(overheadOn(rows.filter((r) => r.key === "a|TikTok"), ov)).toBe(75);
  });

  it("tháng chưa xếp đủ lịch (dưới 70% tháng trước) chia theo giờ tháng trước", () => {
    const sessions = [ca("2026-12-01", 8), ca("2026-12-02", 2), ca("2027-01-05", 2)];
    expect(monthOverheads(sessions, list, ["2027-01"]).get("2027-01")).toMatchObject({ hours: 10, perHour: 30 });
  });

  it("chưa có ước tính hoặc không có giờ ⇒ không có mốc", () => {
    expect(monthOverheads([ca("2026-11-01", 3)], [], ["2026-11"]).size).toBe(0);
    expect(monthOverheads([], list, ["2026-11"]).size).toBe(0);
    expect(overheadOn([row("2026-11-01", 3)], undefined)).toBe(0);
  });

  it("mốc theo công của chính cặp ca đó: cặp đắt hơn cần GMV/giờ cao hơn, chỉ account % NMV", () => {
    const nmv = { model: "nmv", revPerGmv: 0.136 } as AccountProfit;
    const cheap = { hours: 3, host: 600_000, coHost: 150_000 };
    const dear = { hours: 3, host: 1_050_000, coHost: 210_000 };
    expect(Math.round(rowNeed(cheap, nmv, 193_000)!)).toBe(Math.round(443_000 / 0.136));
    expect(Math.round(rowNeed(dear, nmv, 193_000)!)).toBe(Math.round(613_000 / 0.136));
    expect(Math.round(rowNeed(dear, nmv)!)).toBe(Math.round(420_000 / 0.136));
    expect(rowNeed(dear, { ...nmv, model: "hourly" }, 193_000)).toBeUndefined();
    expect(rowNeed({ hours: 3, host: 0, coHost: 0 }, nmv, 193_000)).toBeUndefined();
  });

  it("ca lỗ = lãi chưa đủ phần chi phí công ty của số giờ ca; chưa nhập chi phí thì theo lãi gộp", () => {
    const ov = new Map([["2026-11", { total: 200, hours: 8, perHour: 25 }]]);
    const r = { ...row("2026-11-01", 3), profit: 50 };
    expect(netProfit(r, ov)).toBe(-25);
    expect(netProfit(r, undefined)).toBe(50);
  });
});
