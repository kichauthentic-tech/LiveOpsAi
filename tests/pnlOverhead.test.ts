import { describe, it, expect } from "vitest";
import { estimateOf, estimateTotal, rowNeed, monthOverheads, overheadOn, type CostEstimate } from "../src/lib/pnlOverhead";
import type { PnlRow } from "../src/lib/pnlDashboard";
import type { AccountProfit } from "../src/lib/opsProfit";

const est = (effectiveMonth: string, ...amounts: number[]): CostEstimate => ({ effectiveMonth, items: amounts.map((amount, i) => ({ label: `k${i}`, amount })) });
const row = (date: string, hours: number, state: PnlRow["state"] = "done", key = "a|TikTok") => ({ date, hours, state, key }) as PnlRow;

describe("chi phí công ty ước tính", () => {
  const list = [est("2026-12", 300), est("2026-10", 100, 100)];

  it("lấy bản mới nhất không sau tháng xem; tháng trước bản đầu dùng bản đầu", () => {
    expect(estimateTotal(estimateOf(list, "2026-11"))).toBe(200);
    expect(estimateTotal(estimateOf(list, "2027-01"))).toBe(300);
    expect(estimateTotal(estimateOf(list, "2026-09"))).toBe(200);
    expect(estimateOf([], "2026-11")).toBeUndefined();
  });

  it("chia theo giờ live + giờ còn trong lịch; cộng mọi account đúng bằng tổng tháng, ca huỷ không gánh", () => {
    const rows = [row("2026-11-01", 3), row("2026-11-02", 5, "upcoming", "b|Shopee"), row("2026-11-03", 4, "cancelled")];
    const ov = monthOverheads(rows, list, ["2026-11"]);
    expect(ov.get("2026-11")).toEqual({ total: 200, hours: 8, perHour: 25 });
    expect(overheadOn(rows, ov)).toBe(200);
    expect(overheadOn(rows.filter((r) => r.key === "a|TikTok"), ov)).toBe(75);
  });

  it("chưa có ước tính hoặc tháng không có giờ ⇒ không có mốc", () => {
    expect(monthOverheads([row("2026-11-01", 3)], [], ["2026-11"]).size).toBe(0);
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
});
