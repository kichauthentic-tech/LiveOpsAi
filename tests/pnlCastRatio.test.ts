// CÔNG / DOANH THU + DỰ BÁO GMV (23/12): tỷ lệ gom từ PnlRow, phân tách cộng đúng, mô hình chỉ nhìn ca trước ngày cắt.
import { describe, expect, test } from "vitest";
import { GmvForecaster, saleDayOf, type GmvPoint } from "../src/lib/gmvForecast";
import { castRatios, ratioDrivers, ratioWithoutLeft, revenueBasis } from "../src/lib/pnlCastRatio";
import type { AccountProfit } from "../src/lib/opsProfit";
import type { PnlData, PnlRow } from "../src/lib/pnlDashboard";

const row = (o: Partial<PnlRow>): PnlRow => ({ id: Math.random().toString(), date: "2026-12-02", start: "09:00", end: "12:00", key: "n", state: "done", camp: "daily", hours: 3, gmv: 0, revenue: 1000, host: 300, coHost: 100, profit: 600, hostName: "", coHostName: "", otMinutes: 0, ...o });
const data = (rows: PnlRow[], errs: [string, number][] = []): PnlData => ({
  months: ["2026-11", "2026-12"], today: "2026-12-20", liveMonth: "2026-12", cutDay: 19, rows, byMonth: new Map(),
  accounts: new Map([["n", { model: "nmv", pct: 10, returnRate: 20 } as AccountProfit], ["g", { model: "hourly", ratePerHour: 500 } as AccountProfit]]),
  forecastErrors: new Map([["n", new Map(errs)]])
});
const F = { month: "2026-12", key: null, camp: "all" as const };

describe("công / doanh thu", () => {
  const rows = [
    row({ date: "2026-11-05", revenue: 2000 }),
    row({}),
    row({ date: "2026-12-25", state: "upcoming", revenue: 500 }),
    row({ date: "2026-12-26", state: "cancelled", revenue: 9999 }),
    row({ key: "g", revenue: 1500, host: 200, coHost: 0 })
  ];
  test("gồm ca dự báo, bỏ ca huỷ; account cao nhất đứng trước; tổng = cộng account", () => {
    const { accounts, total } = castRatios(data(rows), F);
    expect(accounts.map((a) => a.key)).toEqual(["n", "g"]);
    expect(accounts[0].ratio).toBeCloseTo(800 / 1500);
    expect(accounts[0].over).toBeCloseTo(800 - 600);
    expect(accounts[0].prev!.ratio).toBeCloseTo(0.2);
    expect(total.cost).toBe(1000);
    expect(total.revenue).toBe(3000);
    expect(ratioWithoutLeft(total, accounts[0])).toBeCloseTo(600 / 2500);
  });
  test("phân tách doanh thu/giờ + công/giờ = đúng số điểm đổi", () => {
    const d = ratioDrivers(castRatios(data(rows), F).accounts[0])!;
    expect(d.byRevenue + d.byCost).toBeCloseTo(d.total, 10);
    expect(d.byCost).toBeCloseTo(0); // công/giờ không đổi ⇒ cả phần tăng là do doanh thu/giờ
  });
  test("khoảng dự báo chỉ có khi còn ca thu theo % doanh số", () => {
    const { accounts, total } = castRatios(data(rows, [["2026-10", 0.8], ["2026-11", 1.2]]), F);
    const [lo, hi] = accounts[0].range!;
    expect(lo).toBeLessThan(accounts[0].ratio!);
    expect(hi).toBeGreaterThan(accounts[0].ratio!);
    expect(accounts[1].range).toBeNull();
    expect(total.range).not.toBeNull();
  });
  test("cách tính doanh thu khớp doanh thu", () => {
    const [b] = revenueBasis(data([row({ gmv: 12_500, revenue: 1000 })]), F);
    expect((b.nmv * b.account!.pct) / 100).toBeCloseTo(b.revenue);
  });
});

describe("dự báo GMV theo loại ngày", () => {
  const pts: GmvPoint[] = [];
  for (const m of ["2026-10", "2026-11"]) for (let d = 1; d <= 30; d++) {
    const date = `${m}-${String(d).padStart(2, "0")}`;
    pts.push({ key: "k", platform: "TikTok", date, hours: 10, gmv: 10 * (saleDayOf(date, "TikTok") === "double" ? 300 : 100) });
  }
  test("loại ngày: ngày đôi, 2 ngày trước, 30–31/12 là ngày thường", () => {
    expect(["2026-12-12", "2026-12-11", "2026-12-14", "2026-12-24", "2026-12-31", "2026-12-20"].map(((d: string) => saleDayOf(d, "TikTok")))).toEqual(["double", "pre", "mid", "pay", "normal", "normal"]);
  });
  test("ngày đôi không kéo mức ngày thường lên quá", () => {
    const m = new GmvForecaster(pts).model("k", "2026-11-20")!;
    expect(m.factor.double).toBeGreaterThan(1.3);
    expect(m.level).toBeGreaterThan(95);
    expect(m.level).toBeLessThan(115); // trung bình thẳng 30 ngày = 106,7 nhưng cửa sổ 14 ngày có 11.11 là 114
  });
  test("không nhìn ca từ ngày cắt trở đi", () => {
    const later = pts.map((p) => (p.date >= "2026-11-20" ? { ...p, gmv: 1e9 } : p));
    expect(new GmvForecaster(later).model("k", "2026-11-20")).toEqual(new GmvForecaster(pts).model("k", "2026-11-20"));
  });
  test("thử lại đúng ngày cắt ở các tháng đã xong; kênh không có ca thì null", () => {
    const f = new GmvForecaster(pts);
    const b = f.backtest("k", "2026-12-20");
    expect([...b.keys()]).toEqual(["2026-10", "2026-11"]);
    for (const v of b.values()) expect(Math.abs(v - 1)).toBeLessThan(0.15);
    expect(f.model("x", "2026-12-20")).toBeNull();
  });
});
