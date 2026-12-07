// MÀN P&L (06/12): gom lãi gộp theo ca / ngày / tuần / khung giờ / campaign / account — KHÔNG công thức tiền mới. Tổng của
// màn phải bằng Lãi ca live (buildOpsProfit) từng đồng; ca chưa live dùng chung estimateSession với dự báo cả tháng.
import { describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
import { computeSessionPnl } from "../src/lib/pnl";
import { emptyTerms, newFee, type CommercialTerms, type FeeComponent, type TermsPeriod } from "../src/lib/commercial/terms";
import {
  aggregate, buildPnlData, campaignStats, driverSplit, filterRows, lossStats, monthCumulativeSeries, pnlGapsOf, pnlKpis, pnlMonths, profitBridge,
  returnSensitivity, rowSpan, slotHeat, slotIndex, weeklySeries, type PnlRow
} from "../src/lib/pnlDashboard";
import type { Brand, BrandMonthPlan, BrandPlatformRate, LiveSession, Talent } from "../src/types";

const host = { id: "h", name: "Host", ratePerHour: 200_000 } as Talent;
const tro = { id: "t", name: "Trợ", ratePerHour: 100_000 } as Talent;
const talents = { h: host, t: tro };
const brands = { n: { id: "n", name: "NMV", billingModel: "gmv_commission" } as Brand, g: { id: "g", name: "GIO", billingModel: "hourly" } as Brand };
let seq = 0;
const ca = (over: Partial<LiveSession>): LiveSession =>
  ({ id: `s${++seq}`, brandId: "n", brandName: "NMV", platform: "TikTok", date: "2026-12-02", startTime: "09:00", endTime: "12:00", status: "Completed", dataSource: "live_snapshot", actualGmv: 30_000_000, liveDurationMinutes: 180, hostId: "h", coHostId: "t", hostName: "Host", coHostName: "Trợ", isBackfill: false, ...over }) as LiveSession;
const terms = (fee: FeeComponent): CommercialTerms => ({ ...emptyTerms(), fees: [fee] });
const pct = (v: number) => ({ ...(newFee("pct_nmv") as Extract<FeeComponent, { kind: "pct_nmv" }>), pct: v });
const hour = (v: number) => ({ ...(newFee("per_hour") as Extract<FeeComponent, { kind: "per_hour" }>), rate: v });
const periods: TermsPeriod[] = [
  { id: "pn", brandId: "n", platform: "TikTok", kind: "standard", label: "", startDate: "2026-01-01", terms: terms(pct(10)) },
  { id: "pg", brandId: "g", platform: "TikTok", kind: "standard", label: "", startDate: "2026-01-01", terms: terms(hour(750_000)) }
];
const rates: BrandPlatformRate[] = [{ id: "r", brandId: "n", platform: "TikTok", ratePerHour: 0, returnRate: 20 }];
const calc = (s: LiveSession) => computeSessionPnl(s, {}, talents, brands, rates, [], [], periods);
const TODAY = "2026-12-05";
const build = (sessions: LiveSession[], plans?: Map<string, Map<string, BrandMonthPlan>>) =>
  buildPnlData({ months: ["2026-11", "2026-12"], today: TODAY, sessions, calc, termPeriods: periods, returnRateOf: (b) => (b === "n" ? 20 : 0), plans });

const sessions = [
  ca({ date: "2026-11-03", actualGmv: 20_000_000 }),
  ca({ date: "2026-11-04", actualGmv: 2_000_000 }), // ca lỗ: 160K doanh thu < 900K công
  ca({ date: "2026-11-11", brandId: "g", brandName: "GIO", actualGmv: 0 }),
  ca({ date: "2026-11-12", status: "Cancelled" }),
  ca({ date: "2026-12-02", actualGmv: 30_000_000 }),
  ca({ date: "2026-12-03", brandId: "g", brandName: "GIO", actualGmv: 0, startTime: "19:00", endTime: "23:00", liveDurationMinutes: 240 }),
  ca({ date: "2026-12-11", status: "Upcoming", actualGmv: 0, liveDurationMinutes: 0 }),
  ca({ date: "2026-12-20", status: "Upcoming", brandId: "g", brandName: "GIO", actualGmv: 0, liveDurationMinutes: 0 }),
  ca({ date: "2026-12-04", platform: "Website", actualGmv: 0 }) // sàn chỉ lịch: không vào P&L
];

describe("tổng của màn P&L = Lãi ca live", () => {
  const data = build(sessions);
  test("lãi đã live + dự báo cả tháng khớp buildOpsProfit, ca sàn chỉ lịch bị loại", () => {
    for (const m of ["2026-11", "2026-12"]) {
      const k = pnlKpis(data, { month: m, key: null, camp: "all" });
      const ops = data.byMonth.get(m)!.ops;
      expect(k.cur.profit).toBeCloseTo(ops.profit, 6);
      if (m === "2026-12") expect(k.forecast).toBeCloseTo(ops.forecastProfit, 6);
      else expect(k.forecast).toBeNull();
    }
    expect(data.rows.some((r) => r.date === "2026-12-04")).toBe(false);
    expect(data.liveMonth).toBe("2026-12");
    expect(data.cutDay).toBe(3);
  });
  test("ca huỷ = lãi mất ước tính, đếm riêng, không cộng vào lãi", () => {
    const k = pnlKpis(data, { month: "2026-11", key: null, camp: "all" });
    expect(k.cancelled.sessions).toBe(1);
    expect(k.cur.sessions).toBe(3);
    const st = data.byMonth.get("2026-11")!.stats.find((s) => s.account.brandId === "n")!;
    expect(st.cancelled).toBe(1);
    expect(st.cancelledProfit).toBeCloseTo(k.cancelled.profit, 6);
  });
  test("tháng đang chạy so tháng trước CÙNG số ngày; tháng đã đóng so cả tháng", () => {
    const live = pnlKpis(data, { month: "2026-12", key: null, camp: "all" });
    expect(live.prev!.sessions).toBe(1); // ca cuối đã live là 03/12 ⇒ chỉ ca 03/11
    expect(live.prevFullProfit).toBeCloseTo(pnlKpis(data, { month: "2026-11", key: null, camp: "all" }).cur.profit, 6);
    const closed = pnlKpis(data, { month: "2026-11", key: null, camp: "all" });
    expect(closed.prev).toBeNull(); // T10 không nằm trong months
  });
  test("lọc account + campaign", () => {
    const n = filterRows(data.rows, { month: "2026-11", key: "g|TikTok", camp: "all" });
    expect(n.map((r) => r.date)).toEqual(["2026-11-11"]);
    const dday = filterRows(data.rows, { month: "2026-11", key: null, camp: "dday" });
    expect(dday.map((r) => r.date)).toEqual(["2026-11-11"]); // D-Day = 3 ngày tới ngày đôi 11/11
  });
  test("khung camp theo Kế Hoạch Tháng ghi đè lịch cố định", () => {
    const plan = { targetGmv: 100_000_000, campRanges: { midmonth: { start: "2026-11-03", end: "2026-11-04" } } } as unknown as BrandMonthPlan;
    const d = build(sessions, new Map([["2026-11", new Map([["n", plan]])]]));
    expect(filterRows(d.rows, { month: "2026-11", key: "n|TikTok", camp: "midmonth" }).map((r) => r.date)).toEqual(["2026-11-03", "2026-11-04"]);
    const st = d.byMonth.get("2026-11")!.stats.find((x) => x.account.brandId === "n")!;
    const cost = d.rows.filter((r) => r.key === "n|TikTok" && r.date.startsWith("2026-11")).reduce((t, r) => t + r.host + r.coHost, 0);
    expect(st.planProfit).toBeCloseTo(100_000_000 * 0.1 * 0.8 - cost, 6); // target × % × (1 − hoàn) − công mọi ca kể cả huỷ
    const g = d.byMonth.get("2026-11")!.stats.find((x) => x.account.brandId === "g")!;
    expect(g.planProfit).toBeCloseTo(750_000 * 3 - 3 * 300_000, 6); // theo giờ: giá × giờ lịch − công
  });
  test("cầu lãi: tháng trước + Δ từng account = tháng này (dự báo nếu đang chạy)", () => {
    const steps = profitBridge(data, { month: "2026-12", key: null, camp: "all" }, 0);
    const first = steps[0];
    const last = steps[steps.length - 1];
    const deltas = steps.slice(1, -1).reduce((t, s) => t + (s.to - s.from), 0);
    expect(first.to + deltas).toBeCloseTo(last.to, 6);
    expect(last.kind).toBe("forecast");
    expect(last.to).toBeCloseTo(data.byMonth.get("2026-12")!.ops.forecastProfit, 6);
  });
  test("line tuần: mỗi account một đường, tuần chứa hôm nay trở đi là dự báo", () => {
    const w = weeklySeries(data, ["2026-11", "2026-12"], { camp: "all" }, "profit");
    expect(w.labels[0]).toBe("1/11");
    expect(w.series.map((x) => x.key).sort()).toEqual(["g|TikTok", "n|TikTok"]);
    expect(w.forecastFrom).toBe(w.labels.indexOf("30/11"));
    expect(w.marks).toEqual([{ index: w.labels.indexOf("30/11"), label: "T12" }]);
    const c = monthCumulativeSeries(data, { month: "2026-12", key: null, camp: "all" }, "profit");
    expect(c.labels).toHaveLength(31);
    expect(c.forecastFrom).toBe(2);
    const n = c.series.find((x) => x.key === "n|TikTok")!.values;
    expect(n[0]).toBeNull();
    expect(n[30]).toBeCloseTo(data.byMonth.get("2026-12")!.ops.accounts.find((a) => a.brandId === "n")!.forecastProfit, 6);
  });
});

const row = (over: Partial<PnlRow>): PnlRow => ({
  id: "x", date: "2026-11-02", start: "09:00", end: "12:00", key: "a", state: "done", camp: "daily", hours: 3, gmv: 0, revenue: 0, host: 0, coHost: 0,
  profit: 0, hostName: "", coHostName: "", otMinutes: 0, ...over
});

describe("phân tích", () => {
  test("lãi đổi vì đâu: số giờ + doanh thu/giờ + công/giờ = Δ lãi", () => {
    const a = aggregate([row({ hours: 100, revenue: 50e6, host: 20e6, profit: 30e6 })]);
    const b = aggregate([row({ hours: 140, revenue: 60e6, host: 35e6, profit: 25e6 })]);
    const d = driverSplit(a, b)!;
    expect(d.hours + d.revPerHour + d.costPerHour).toBeCloseTo(d.total, 6);
    expect(d.total).toBe(-5e6);
    expect(driverSplit(aggregate([]), b)).toBeNull();
  });
  test("ca lỗ + dưới hoà vốn; độ nhạy % hoàn; khung giờ; campaign", () => {
    const rs = [row({ profit: -1e5, gmv: 3e6 }), row({ profit: -2e5, gmv: 9e6 }), row({ profit: 5e5 }), row({ state: "upcoming", profit: -9e9 })];
    expect(lossStats(rs, 2e6)).toEqual({ loss: 2, total: 3, lossProfit: -3e5, underBreakEven: 1 });
    expect(returnSensitivity(100e6, 10)).toBe(500_000);
    expect([slotIndex("08:00"), slotIndex("12:00"), slotIndex("17:59"), slotIndex("20:30"), slotIndex("22:00")]).toEqual([0, 1, 2, 3, 4]);
    const heat = slotHeat([row({ date: "2026-11-02", start: "19:00", profit: 6e5 }), row({ date: "2026-11-08", start: "10:00", profit: 1e5 })]);
    expect(heat[0][3].profit).toBe(6e5); // 02/11 là thứ Hai
    expect(heat[6][0].sessions).toBe(1); // 08/11 chủ nhật
    const cs = campaignStats([row({ camp: "dday", profit: 1e6 }), row({ camp: "daily", profit: 2e5 }), row({ camp: "dday", state: "cancelled", profit: 9e9 })]);
    expect(cs.dday.profit).toBe(1e6);
    expect(cs.midmonth.sessions).toBe(0);
    expect(rowSpan({ start: "22:00", end: "01:00" })).toEqual([22, 25]);
  });
  test("tháng có P&L bắt đầu từ ca đã live đầu tiên (không tính nạp bù)", () => {
    const ms = pnlMonths([ca({ date: "2026-08-02", isBackfill: true }), ca({ date: "2026-10-05" })], "2026-12-05", 12, 1);
    expect(ms).toEqual(["2026-10", "2026-11", "2026-12"]);
    // tháng chỉ có vài ca lẻ (chạy thử) không làm mốc so sánh
    const few = [ca({ date: "2026-09-02" }), ...Array.from({ length: 20 }, (_, i) => ca({ date: `2026-10-${String(i + 1).padStart(2, "0")}` }))];
    expect(pnlMonths(few, "2026-12-05")).toEqual(["2026-10", "2026-11", "2026-12"]);
  });
});

// 07/12: gỡ menu Finance — hai cảnh báo của nó chuyển sang dòng "ca vào tiền" của P&L.
describe("vì sao tiền tháng chưa đủ (chuyển từ Finance)", () => {
  const extra = [
    ca({ date: "2026-12-02", hostId: "x", hostName: "Người chưa rate" }), // host không có rate
    ca({ date: "2026-12-03", brandId: "g", brandName: "GIO", hostId: "x" }), // account theo giờ, host không có rate
    ca({ date: "2026-12-04", startTime: "20:00", actualGmv: 0, liveDurationMinutes: 0, dataSource: undefined, hostName: "Vắng" }), // qua giờ, không bằng chứng
    ca({ date: "2026-12-04", platform: "Website", actualGmv: 0, liveDurationMinutes: 0 }) // sàn chỉ lịch: không bao giờ vào đây
  ];
  const data = build([...sessions, ...extra]);
  test("đếm ca thiếu rate khớp ops.missing, tách theo loại thiếu", () => {
    const g = pnlGapsOf(data.byMonth.get("2026-12"), null);
    expect(g.missingSessions).toBe(2);
    expect(g.missingSessions).toBe(data.byMonth.get("2026-12")!.ops.missing);
    expect(Object.fromEntries(g.byKind)).toEqual({ host_rate: 2 });
    expect(g.unconfirmed.map((u) => `${u.date} ${u.start} ${u.hostName}`)).toEqual(["2026-12-04 20:00 Vắng"]);
  });
  test("lọc account", () => {
    const g = pnlGapsOf(data.byMonth.get("2026-12"), "g|TikTok");
    expect(g.missingSessions).toBe(1);
    expect(g.unconfirmed).toEqual([]);
    expect(pnlGapsOf(data.byMonth.get("2026-11"), null).missingSessions).toBe(0);
  });
});
