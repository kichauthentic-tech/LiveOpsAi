// LÃI CA LIVE (05/12 tối, user: "CRM chỉ để ước tính lãi từng ca live — số nội bộ"). Doanh thu ca − công host + trợ, theo account;
// dự kiến cả tháng; hoà vốn GMV/giờ (account % NMV); một giờ OT. % hoàn = MỘT số của account cho mọi ca.
import { describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
import { computeSessionPnl } from "../src/lib/pnl";
import { buildOpsProfit, otHourOf } from "../src/lib/opsProfit";
import { emptyTerms, newFee, type CommercialTerms, type FeeComponent, type TermsPeriod } from "../src/lib/commercial/terms";
import type { Brand, BrandPlatformRate, BrandPlatformRateHistoryEntry, LiveSession, Talent } from "../src/types";

const host = { id: "h", name: "Host", ratePerHour: 200_000 } as Talent;
const tro = { id: "t", name: "Trợ", ratePerHour: 100_000 } as Talent;
const talents = { h: host, t: tro };
const brands = { n: { id: "n", name: "NMV", billingModel: "gmv_commission" } as Brand, g: { id: "g", name: "GIO", billingModel: "hourly" } as Brand };
const ca = (over: Partial<LiveSession>): LiveSession =>
  ({ id: Math.random().toString(36), brandId: "n", brandName: "NMV", platform: "TikTok", date: "2026-12-02", startTime: "09:00", endTime: "12:00", status: "Completed", dataSource: "live_snapshot", actualGmv: 0, hostId: "h", coHostId: "t", isBackfill: false, ...over }) as LiveSession;
const terms = (fee: FeeComponent): CommercialTerms => ({ ...emptyTerms(), fees: [fee] });
const pct = (v: number) => ({ ...(newFee("pct_nmv") as Extract<FeeComponent, { kind: "pct_nmv" }>), pct: v });
const hour = (v: number) => ({ ...(newFee("per_hour") as Extract<FeeComponent, { kind: "per_hour" }>), rate: v });
const periods: TermsPeriod[] = [
  { id: "pn", brandId: "n", platform: "TikTok", kind: "standard", label: "", startDate: "2026-01-01", terms: terms(pct(10)) },
  { id: "pg", brandId: "g", platform: "TikTok", kind: "standard", label: "", startDate: "2026-01-01", terms: terms(hour(750_000)) }
];
const rates: BrandPlatformRate[] = [{ id: "r", brandId: "n", platform: "TikTok", ratePerHour: 0, returnRate: 20 }];
const calc = (s: LiveSession, hist: BrandPlatformRateHistoryEntry[] = []) => computeSessionPnl(s, {}, talents, brands, rates, [], hist, periods);
const build = (done: LiveSession[], upcoming: LiveSession[] = [], today = "2026-12-05") =>
  buildOpsProfit({ month: "2026-12", today, done: done.map((s) => calc(s)), recent: done.map((s) => calc(s)), upcoming: upcoming.map((s) => calc(s)), termPeriods: periods, returnRateOf: (b) => (b === "n" ? 20 : 0) });

describe("% hoàn của account áp cho mọi ca", () => {
  test("ca tháng cũ có lịch sử giá % hoàn 0 vẫn dùng % hoàn CRM đang nhập", () => {
    const hist = [{ id: "x", brandId: "n", platform: "TikTok", effectiveFrom: "2026-11-01", ratePerHour: 0, returnRate: 0 }] as unknown as BrandPlatformRateHistoryEntry[];
    const p = calc(ca({ date: "2026-11-10", actualGmv: 10_000_000 }), hist);
    expect(p.grossAgencyRev).toBe(10_000_000 * 0.8 * 0.1);
  });
});

describe("lãi ca live theo account", () => {
  test("% NMV: doanh thu = GMV × % × (1 − hoàn), công = host + trợ, hoà vốn GMV/giờ", () => {
    const o = build([ca({ actualGmv: 30_000_000 }), ca({ actualGmv: 3_000_000, date: "2026-12-03" })]);
    const a = o.accounts[0];
    expect(a.model).toBe("nmv");
    expect(a.revenue).toBe(33_000_000 * 0.8 * 0.1);
    expect(a.cost).toBe(2 * 3 * 300_000);
    expect(a.profit).toBe(a.revenue - a.cost);
    expect(a.lossSessions).toBe(1); // 3M GMV ⇒ 240K doanh thu < 900K công
    expect(a.breakEvenGmvPerHour).toBeCloseTo(300_000 / 0.08);
    expect(otHourOf(a)).toEqual({ cost: 300_000, needGmv: a.breakEvenGmvPerHour });
  });
  test("theo giờ: doanh thu = giá × giờ lịch; một giờ OT = công vs giá brand", () => {
    const o = build([ca({ brandId: "g", brandName: "GIO" })]);
    const a = o.accounts[0];
    expect(a.model).toBe("hourly");
    expect(a.revenue).toBe(3 * 750_000);
    expect(a.breakEvenGmvPerHour).toBeUndefined();
    expect(otHourOf(a)).toEqual({ cost: 300_000, revenue: 750_000 });
  });
  test("dự kiến cả tháng cộng ca còn trong lịch (GMV/giờ 30 ngày gần nhất)", () => {
    const o = build([ca({ actualGmv: 30_000_000 })], [ca({ status: "Upcoming", date: "2026-12-20" })]);
    const a = o.accounts[0];
    expect(a.upcoming.sessions).toBe(1);
    expect(a.upcoming.revenue).toBeCloseTo(30_000_000 * 0.08);
    expect(a.forecastProfit).toBeCloseTo(2 * (30_000_000 * 0.08 - 900_000));
    expect(o.forecastProfit).toBe(a.forecastProfit);
  });
  test("ca thiếu rate không cộng, chỉ đếm", () => {
    const o = build([ca({ hostId: "nobody", coHostId: undefined, actualGmv: 30_000_000 })]);
    expect(o.accounts[0].missing).toBe(1);
    expect(o.revenue).toBe(0);
  });
});
