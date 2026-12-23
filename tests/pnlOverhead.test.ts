import { describe, it, expect } from "vitest";
import { DEFAULT_FEE_KEY, accountPerHour, estimateOf, estimateTotal, netProfit, rowNeed, monthOverheads, overheadOn, type CostEstimate, type MonthOverhead } from "../src/lib/pnlOverhead";
import type { PnlRow } from "../src/lib/pnlDashboard";
import type { LiveSession } from "../src/types";
import type { AccountProfit } from "../src/lib/opsProfit";

const est = (effectiveMonth: string, ...amounts: number[]): CostEstimate => ({ effectiveMonth, items: amounts.map((amount, i) => ({ label: `k${i}`, amount })) });
const row = (date: string, hours: number, state: PnlRow["state"] = "done", key = "a|TikTok", start = "10:00", end = `${10 + hours}:00`) => ({ date, hours, state, key, start, end }) as PnlRow;
const ca = (date: string, hours: number, extra: Partial<LiveSession> = {}) => ({ date, startTime: "10:00", endTime: `${10 + hours}:00`, status: "Upcoming", platform: "TikTok", ...extra }) as LiveSession;

describe("phí quản lý account (19/12)", () => {
  const legacy = [est("2026-12", 300), est("2026-10", 100, 100)];
  const fees = (effectiveMonth: string, def: number, own: Record<string, number> = {}): CostEstimate => ({
    effectiveMonth,
    items: [{ key: DEFAULT_FEE_KEY, label: "Mặc định", amount: def }, ...Object.entries(own).map(([key, amount]) => ({ key, label: key, amount }))]
  });

  it("lấy bản mới nhất không sau tháng xem; tháng trước bản đầu dùng bản đầu", () => {
    expect(estimateTotal(estimateOf(legacy, "2026-11"))).toBe(200);
    expect(estimateTotal(estimateOf(legacy, "2027-01"))).toBe(300);
    expect(estimateTotal(estimateOf(legacy, "2026-09"))).toBe(200);
    expect(estimateOf([], "2026-11")).toBeUndefined();
  });

  it("mỗi account một khoản cố định: mức riêng thắng mặc định; ca huỷ, nạp bù, Website không làm account 'đang chạy'", () => {
    const sessions = [
      ca("2026-12-01", 3, { brandId: "a" }), ca("2026-12-02", 5, { brandId: "a" }),
      ca("2026-12-01", 2, { brandId: "b", platform: "Shopee" as LiveSession["platform"] }),
      ca("2026-12-03", 4, { brandId: "c", status: "Cancelled" }), ca("2026-12-04", 2, { brandId: "d", isBackfill: true }),
      ca("2026-12-05", 2, { brandId: "e", platform: "Website" as LiveSession["platform"] })
    ];
    const ov = monthOverheads(sessions, [fees("2026-12", 22, { "a|TikTok": 24 })], ["2026-12"]).get("2026-12")!;
    expect(ov.total).toBe(46);
    expect(ov.defaultFee).toBe(22);
    expect([...ov.accounts.keys()].sort()).toEqual(["a|TikTok", "b|Shopee"]);
    expect(ov.accounts.get("a|TikTok")).toEqual({ fee: 24, hours: 8, perHour: 3, custom: true });
    expect(ov.accounts.get("b|Shopee")).toEqual({ fee: 22, hours: 2, perHour: 11, custom: false });
  });

  it("đủ tháng các ca của account cộng lại đúng bằng phí của nó (chia theo giờ lịch, không theo giờ OT)", () => {
    const sessions = [ca("2026-12-01", 3, { brandId: "a" }), ca("2026-12-02", 5, { brandId: "a" }), ca("2026-12-02", 2, { brandId: "b" })];
    const ovs = monthOverheads(sessions, [fees("2026-12", 20)], ["2026-12"]);
    const rows = [row("2026-12-01", 3.5, "done", "a|TikTok", "10:00", "13:00"), row("2026-12-02", 5, "upcoming", "a|TikTok", "10:00", "15:00"), row("2026-12-03", 4, "cancelled", "a|TikTok", "10:00", "14:00")];
    expect(overheadOn(rows, ovs)).toBeCloseTo(20);
    expect(accountPerHour(ovs, "2026-12", "b|TikTok")).toBe(10);
    expect(accountPerHour(ovs, "2026-12", "z|TikTok")).toBe(0);
  });

  it("bản cũ (danh sách khoản, không khoá) ⇒ tổng chia đều cho các account đang chạy", () => {
    const sessions = [ca("2026-11-01", 3, { brandId: "a" }), ca("2026-11-02", 1, { brandId: "b" })];
    const ov = monthOverheads(sessions, legacy, ["2026-11"]).get("2026-11")!;
    expect(ov.accounts.get("a|TikTok")!.fee).toBe(100);
    expect(ov.accounts.get("b|TikTok")!.fee).toBe(100);
    expect(ov.total).toBe(200);
  });

  it("account xếp lịch chưa đủ (dưới 70% giờ tháng trước của nó) chia theo giờ tháng trước", () => {
    const sessions = [ca("2026-12-01", 8, { brandId: "a" }), ca("2026-12-02", 2, { brandId: "a" }), ca("2027-01-05", 2, { brandId: "a" })];
    expect(monthOverheads(sessions, [fees("2026-12", 30)], ["2027-01"]).get("2027-01")!.accounts.get("a|TikTok")).toMatchObject({ hours: 10, perHour: 3 });
  });

  it("chưa có phí hoặc không có ca ⇒ không có mốc", () => {
    expect(monthOverheads([ca("2026-11-01", 3)], [], ["2026-11"]).size).toBe(0);
    expect(monthOverheads([], legacy, ["2026-11"]).size).toBe(0);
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

  it("ca lỗ = lãi chưa đủ phần phí quản lý của số giờ ca; chưa nhập phí thì theo lãi gộp", () => {
    const ov = new Map<string, MonthOverhead>([["2026-11", { total: 200, defaultFee: 200, accounts: new Map([["a|TikTok", { fee: 200, hours: 8, perHour: 25, custom: false }]]) }]]);
    const r = { ...row("2026-11-01", 3), profit: 50 };
    expect(netProfit(r, ov)).toBe(-25);
    expect(netProfit(r, undefined)).toBe(50);
  });
});
