// MỐC HOÀ VỐN (06/12): mốc theo ca = công dự kiến ÷ doanh thu trên 1 đồng GMV; theo account = Σ GMV hoà vốn ÷ Σ giờ của tháng.
// Account thu theo giờ không có mốc; ca thiếu công (chưa xếp host / thiếu rate) không có mốc.
import { describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
import { accountBreakEvens, revPerGmvOf, sessionBreakEven } from "../src/lib/breakEven";
import { emptyTerms, newFee, type CommercialTerms, type FeeComponent, type TermsPeriod } from "../src/lib/commercial/terms";
import type { LiveSession } from "../src/types";

const terms = (...fees: FeeComponent[]): CommercialTerms => ({ ...emptyTerms(), fees });
const pct = (v: number, basis: "nmv" | "gmv" = "nmv") => ({ ...(newFee("pct_nmv") as Extract<FeeComponent, { kind: "pct_nmv" }>), pct: v, basis });
const hour = (v: number) => ({ ...(newFee("per_hour") as Extract<FeeComponent, { kind: "per_hour" }>), rate: v });
const periods: TermsPeriod[] = [
  { id: "pn", brandId: "n", platform: "TikTok", kind: "standard", label: "", startDate: "2026-01-01", terms: terms(pct(10)) },
  { id: "pg", brandId: "g", platform: "TikTok", kind: "standard", label: "", startDate: "2026-01-01", terms: terms(hour(750_000)) }
];
const rr = (b: string) => (b === "n" ? 20 : 0);
let seq = 0;
const ca = (over: Partial<LiveSession>): LiveSession =>
  ({ id: `s${++seq}`, brandId: "n", brandName: "NMV", platform: "TikTok", date: "2026-12-02", startTime: "09:00", endTime: "12:00", status: "Upcoming", ...over }) as LiveSession;

describe("revPerGmvOf", () => {
  test("% NMV trừ % hoàn; % GMV không trừ; theo giờ = 0", () => {
    expect(revPerGmvOf(terms(pct(10)), 20)).toBeCloseTo(0.08);
    expect(revPerGmvOf(terms(pct(10, "gmv")), 20)).toBeCloseTo(0.1);
    expect(revPerGmvOf(terms(hour(750_000)), 0)).toBe(0);
    expect(revPerGmvOf(undefined, 0)).toBe(0);
  });
});

describe("sessionBreakEven", () => {
  test("công 900K, 3 giờ, 8% ⇒ 11,25M cả ca, 3,75M/giờ", () => {
    const be = sessionBreakEven(ca({}), { cost: 900_000, missing: false }, periods, rr, 0)!;
    expect(be.gmv).toBeCloseTo(11_250_000);
    expect(be.perHour).toBeCloseTo(3_750_000);
  });
  test("ca qua đêm tính đúng giờ", () => {
    const be = sessionBreakEven(ca({ startTime: "22:00", endTime: "01:00" }), { cost: 900_000, missing: false }, periods, rr, 0)!;
    expect(be.hours).toBe(3);
  });
  test("không có mốc: account theo giờ / thiếu công / chưa có công", () => {
    expect(sessionBreakEven(ca({ brandId: "g" }), { cost: 900_000, missing: false }, periods, rr, 0)).toBeUndefined();
    expect(sessionBreakEven(ca({}), { cost: 600_000, missing: true }, periods, rr, 0)).toBeUndefined();
    expect(sessionBreakEven(ca({}), undefined, periods, rr, 0)).toBeUndefined();
  });
});

describe("hoà vốn gồm chi phí công ty (08/12)", () => {
  test("GMV hoà vốn = (công + chi phí/giờ × giờ ca) ÷ doanh thu trên 1 đồng GMV", () => {
    const pay = sessionBreakEven(ca({}), { cost: 900_000, missing: false }, periods, rr, 0)!;
    const full = sessionBreakEven(ca({}), { cost: 900_000, missing: false }, periods, rr, 200_000)!;
    expect(full.gmv / pay.gmv).toBeCloseTo((900_000 + 200_000 * pay.hours) / 900_000);
    expect(full.perHour).toBeCloseTo(full.gmv / full.hours);
  });
});

describe("accountBreakEvens", () => {
  test("Σ GMV hoà vốn ÷ Σ giờ, bỏ ca huỷ / khác tháng / không mốc", () => {
    const a = ca({ id: "a" });
    const b = ca({ id: "b", startTime: "19:00", endTime: "20:00" });
    const sessions = [a, b, ca({ id: "c", status: "Cancelled" }), ca({ id: "d", date: "2026-11-30" }), ca({ id: "e", brandId: "g" }), ca({ id: "f" })];
    const cost = new Map([
      ["a", { cost: 900_000, missing: false }],
      ["b", { cost: 500_000, missing: false }],
      ["c", { cost: 900_000, missing: false }],
      ["d", { cost: 900_000, missing: false }],
      ["e", { cost: 900_000, missing: false }],
      ["f", { cost: 300_000, missing: true }]
    ]);
    const m = accountBreakEvens(sessions, "2026-12", (id) => cost.get(id), periods, rr, () => 0);
    expect([...m.keys()]).toEqual(["n|TikTok"]);
    const n = m.get("n|TikTok")!;
    expect(n.n).toBe(2);
    expect(n.perHour).toBeCloseTo((900_000 + 500_000) / 0.08 / 4);
  });
});

describe("accountRevPerGmv", () => {
  test("điều khoản phủ ngày + % hoàn CRM; Website / theo giờ = 0", async () => {
    const { accountRevPerGmv } = await import("../src/lib/breakEven");
    const rates = [{ brandId: "n", platform: "TikTok", returnRate: 20 }];
    expect(accountRevPerGmv(periods, rates, "n", "TikTok", "2026-12-02")).toBeCloseTo(0.08);
    expect(accountRevPerGmv(periods, rates, "n", "Website", "2026-12-02")).toBe(0);
    expect(accountRevPerGmv(periods, rates, "g", "TikTok", "2026-12-02")).toBe(0);
  });
});
