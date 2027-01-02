import { describe, expect, test, vi } from "vitest";
import {
  alignPrevDays,
  buildFunnelBridge,
  buildImpactCards,
  buildMonthForecast,
  buildOverviewSummary,
  buildWeekBuckets,
  filterSmartTimeline,
  formatOverviewCopyText
} from "../src/lib/timeline/overview";
import { normalizeSkuName } from "../src/lib/dataraw/monthlyProductSlice";
import type { ProductStock } from "../src/lib/timeline/stock";
import { SHOPEE_TIMELINE, TIKTOK_TIMELINE } from "../src/lib/timeline/spec";
import type { TimelineBar, TimelineDay } from "../src/lib/timeline/types";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

function makeDay(date: string, overrides: Partial<TimelineDay> = {}): TimelineDay {
  return {
    date,
    gmv: 20_000_000,
    live: 12_000_000,
    card: 6_000_000,
    other: 2_000_000,
    orders: 40,
    visitors: 2_000,
    platformPct: 8,
    ads: 2_000_000,
    hours: 4,
    zeroHours: 0,
    liveGmv: 12_000_000,
    ...overrides
  };
}

describe("timeline/overview", () => {
  test("buildWeekBuckets gom ngày theo Thứ 2 → Chủ nhật và tính chênh lệch so với tuần trước", () => {
    // 2026-12-01 là Thứ 3 → T1: 01–06 (6 ngày), T2: 07–13 (7 ngày)
    const days: TimelineDay[] = [
      ...Array.from({ length: 6 }, (_, i) => makeDay(`2026-12-0${i + 1}`, { gmv: 10_000_000 })),
      ...Array.from({ length: 7 }, (_, i) => makeDay(`2026-12-${String(i + 7).padStart(2, "0")}`, { gmv: 20_000_000 }))
    ];
    const weeks = buildWeekBuckets(days, TIKTOK_TIMELINE, (d) => d === "2026-12-12");
    expect(weeks).toHaveLength(2);
    expect(weeks[0].start).toBe("2026-12-01");
    expect(weeks[0].end).toBe("2026-12-06");
    expect(weeks[0].vsPrevPct).toBeNull();
    expect(weeks[1].start).toBe("2026-12-07");
    expect(weeks[1].end).toBe("2026-12-13");
    expect(weeks[1].campDays).toBe(1);
    expect(weeks[1].vsPrevPct).toBeCloseTo(100, 1);
  });

  test("buildFunnelBridge tách chênh lệch GMV thành Traffic + CR + AOV khớp 100% tổng delta cho cả TikTok và Shopee", () => {
    const prev = Array.from({ length: 7 }, (_, i) =>
      makeDay(`2026-11-0${i + 1}`, { gmv: 10_000_000, orders: 20, visitors: 1_000, clicks: 800 })
    );
    const cur = Array.from({ length: 7 }, (_, i) =>
      makeDay(`2026-12-0${i + 1}`, { gmv: 18_000_000, orders: 30, visitors: 1_500, clicks: 1_200 })
    );
    const delta = (18_000_000 - 10_000_000) * 7;

    const tkBridge = buildFunnelBridge(cur, prev, TIKTOK_TIMELINE);
    expect(tkBridge).toHaveLength(3);
    const tkSum = tkBridge.reduce((a, x) => a + x.moneyImpact, 0);
    expect(tkSum).toBeCloseTo(delta, -2);

    const spBridge = buildFunnelBridge(cur, prev, SHOPEE_TIMELINE);
    expect(spBridge).toHaveLength(3);
    const spSum = spBridge.reduce((a, x) => a + x.moneyImpact, 0);
    expect(spSum).toBeCloseTo(delta, -2);
  });

  test("buildOverviewSummary tạo đủ 6 KPI, phân rã theo kênh và tính tiến độ Target", () => {
    const prev = Array.from({ length: 5 }, (_, i) =>
      makeDay(`2026-11-0${i + 1}`, { gmv: 10_000_000, live: 6_000_000, card: 3_000_000, other: 1_000_000 })
    );
    const cur = Array.from({ length: 5 }, (_, i) =>
      makeDay(`2026-12-0${i + 1}`, { gmv: 15_000_000, live: 10_000_000, card: 4_000_000, other: 1_000_000 })
    );
    const summary = buildOverviewSummary({
      days: cur,
      prevDays: prev,
      compareLabel: "so với 5 ngày đầu tháng 11",
      spec: TIKTOK_TIMELINE,
      target: { shopTargetGmv: 150_000_000, liveTargetGmv: 100_000_000, adsBudget: 20_000_000 }
    });
    expect(summary.kpis).toHaveLength(6);
    expect(summary.gmvDelta).toBe(25_000_000);
    expect(summary.kpis[0].targetNote).toContain("50%");
    expect(summary.channelBridge[0].key).toBe("live");
    expect(summary.channelBridge[0].delta).toBe(20_000_000);
  });

  test("filterSmartTimeline ẩn chương trình 0 đơn / nhỏ lẻ dưới 5% và làn số phụ khi bật Tập trung GMV", () => {
    const days = Array.from({ length: 10 }, (_, i) =>
      makeDay(`2026-12-${String(i + 1).padStart(2, "0")}`, { orders: 100, gmv: 50_000_000 })
    );
    const bars: TimelineBar[] = [
      { id: "c1", lane: "camp", name: "12.12", start: "2026-12-10", end: "2026-12-10", orders: null, gmv: null },
      { id: "v-big", lane: "voucher", name: "Voucher lớn", start: "2026-12-01", end: "2026-12-10", orders: 200, gmv: 100_000_000 },
      { id: "v-tiny", lane: "voucher", name: "Voucher nhỏ", start: "2026-12-01", end: "2026-12-05", orders: 3, gmv: 1_000_000 },
      { id: "g-zero", lane: "gift", name: "Quà 0 đơn", start: "2026-12-01", end: "2026-12-05", orders: 0, gmv: 0 },
      { id: "s-bad", lane: "stock", name: "Hết hàng Hero", start: "2026-12-03", end: "2026-12-06", orders: null, gmv: null, tone: "bad" }
    ];
    const lanes = {
      camp: { empty: "" },
      voucher: { empty: "" },
      gift: { empty: "" },
      stock: { empty: "" }
    };
    const res = filterSmartTimeline({
      days,
      bars,
      lanes,
      nums: SHOPEE_TIMELINE.numLanes,
      focused: true
    });
    expect(res.bars.map((b) => b.id)).toEqual(["c1", "v-big", "s-bad"]);
    expect(res.hiddenBars).toBe(2);
    expect(res.lanes.gift).toBeUndefined();
    expect(res.nums.map((n) => n.key)).toEqual(["clicks", "conv", "ads"]);
  });

  test("alignPrevDays cắt tháng liền trước khớp đúng số ngày đã có số liệu", () => {
    const cur = [
      makeDay("2026-12-01"),
      makeDay("2026-12-02"),
      makeDay("2026-12-03", { gmv: null })
    ];
    const prev = [
      makeDay("2026-11-01"),
      makeDay("2026-11-02"),
      makeDay("2026-11-03"),
      makeDay("2026-11-04")
    ];
    const aligned = alignPrevDays(cur, prev);
    expect(aligned.map((d) => d.date)).toEqual(["2026-11-01", "2026-11-02"]);
  });

  test("buildImpactCards tách rõ Động lực và Điểm rò rỉ theo biến động kênh", () => {
    const prev = Array.from({ length: 5 }, (_, i) =>
      makeDay(`2026-11-0${i + 1}`, { gmv: 20_000_000, live: 12_000_000, card: 8_000_000, other: 0 })
    );
    const cur = Array.from({ length: 5 }, (_, i) =>
      makeDay(`2026-12-0${i + 1}`, { gmv: 20_000_000, live: 16_000_000, card: 4_000_000, other: 0 })
    );
    const summary = buildOverviewSummary({
      days: cur,
      prevDays: prev,
      compareLabel: "so với tháng 11",
      spec: TIKTOK_TIMELINE
    });
    const { drivers, leaks } = buildImpactCards({
      days: cur,
      bars: [],
      stages: [],
      findings: [],
      summary,
      spec: TIKTOK_TIMELINE,
      stockProducts: []
    });
    expect(drivers.some((d) => d.id === "ch-up-live")).toBe(true);
    expect(leaks.some((l) => l.id === "ch-dn-card")).toBe(true);
  });

  test("buildWeekBuckets tách riêng nền ngày Daily để không bị nhiễu khi tuần có ngày Campaign", () => {
    const days: TimelineDay[] = [
      // T1: 01–06 (Daily 10M/ngày)
      ...Array.from({ length: 6 }, (_, i) => makeDay(`2026-12-0${i + 1}`, { gmv: 10_000_000 })),
      // T2: 07–13 (Daily 12M/ngày, riêng 12/12 Campaign 60M)
      ...Array.from({ length: 7 }, (_, i) => {
        const d = `2026-12-${String(i + 7).padStart(2, "0")}`;
        return makeDay(d, { gmv: d === "2026-12-12" ? 60_000_000 : 12_000_000 });
      })
    ];
    const weeks = buildWeekBuckets(days, TIKTOK_TIMELINE, (d) => d === "2026-12-12");
    expect(weeks[1].dailyGmvPerDay).toBeCloseTo(12_000_000, -2);
    expect(weeks[1].campGmvPerDay).toBeCloseTo(60_000_000, -2);
    // Nền Daily tăng đúng +20% (10M -> 12M) thay vì bị lẫn ngày 12/12
    expect(weeks[1].vsPrevDailyPct).toBeCloseTo(20, 1);
  });

  test("buildMonthForecast dự báo chốt tháng có tính trọng số ngày Campaign còn lại", () => {
    // 10 ngày đầu: 9 ngày Daily (10M) + 1 ngày Camp (30M) = 120M
    const days = Array.from({ length: 10 }, (_, i) => {
      const d = `2026-12-${String(i + 1).padStart(2, "0")}`;
      return makeDay(d, { gmv: i === 5 ? 30_000_000 : 10_000_000 });
    });
    const fc = buildMonthForecast({
      days,
      monthLastDate: "2026-12-20",
      targetGmv: 300_000_000,
      isCamp: (d) => d === "2026-12-06" || d === "2026-12-15"
    });
    expect(fc).not.toBeNull();
    // Còn 10 ngày (9 Daily × 10M + 1 Camp × 30M = 120M) ⇒ dự báo 240M
    expect(fc!.projectedGmv).toBeCloseTo(240_000_000, -2);
    expect(fc!.gapToTarget).toBeCloseTo(-60_000_000, -2);
    expect(fc!.remainingCampDays).toBe(1);
    expect(fc!.needPerDay).toBeCloseTo(18_000_000, -2);
  });

  test("buildImpactCards quy đổi GMV thất thoát hết hàng SKU theo skuPrices và cảnh báo CIR Ads phình", () => {
    const prev = Array.from({ length: 5 }, (_, i) =>
      makeDay(`2026-11-0${i + 1}`, { gmv: 20_000_000, ads: 2_000_000 })
    );
    const cur = Array.from({ length: 5 }, (_, i) =>
      makeDay(`2026-12-0${i + 1}`, { gmv: 20_000_000, ads: 4_000_000 })
    );
    const summary = buildOverviewSummary({
      days: cur,
      prevDays: prev,
      compareLabel: "so với tháng 11",
      spec: TIKTOK_TIMELINE
    });
    const prod: ProductStock = {
      product: "Dép Classic Clog",
      short: "Dép Classic Clog",
      stock: new Map([
        ["2026-12-01", 20],
        ["2026-12-02", 15],
        ["2026-12-03", 10],
        ["2026-12-04", 0],
        ["2026-12-05", 0]
      ]),
      sold: new Map(),
      imported: new Map(),
      mainStock: new Map(),
      mainVariants: [],
      variants: 1,
      skus: [],
      totalSold: 30 // 10 món/ngày trên 3 ngày còn hàng
    };
    const stockBar: TimelineBar = {
      id: "st1",
      lane: "stock",
      name: "Hết hàng: Dép Classic Clog",
      item: "Dép Classic Clog",
      start: "2026-12-04",
      end: "2026-12-05",
      orders: null,
      gmv: null,
      tone: "bad"
    };
    const { leaks } = buildImpactCards({
      days: cur,
      bars: [stockBar],
      stages: [],
      findings: [],
      summary,
      spec: TIKTOK_TIMELINE,
      stockProducts: [prod],
      skuPrices: { [normalizeSkuName("Dép Classic Clog")]: 1_000_000 }
    });
    const stockLeak = leaks.find((l) => l.id === "stock-st1");
    expect(stockLeak).toBeDefined();
    // 10 món/ngày × 2 ngày × 1M = 20M
    expect(stockLeak!.score).toBeCloseTo(20_000_000, -2);
    expect(stockLeak!.badge).toContain("20");
    expect(leaks.some((l) => l.id === "ads-cir-up")).toBe(true);

    const txt = formatOverviewCopyText({
      brandName: "CROCS",
      platform: "TikTok",
      periodLabel: "Tháng 12/2026",
      summary,
      drivers: [],
      leaks
    });
    expect(txt).toContain("[Toàn cảnh CROCS · TikTok — Tháng 12/2026]");
  });
});
