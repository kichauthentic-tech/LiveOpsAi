import { describe, expect, test } from "vitest";
import {
  alignPrevDays,
  buildFunnelBridge,
  buildImpactCards,
  buildOverviewSummary,
  buildWeekBuckets,
  filterSmartTimeline
} from "../src/lib/timeline/overview";
import { SHOPEE_TIMELINE, TIKTOK_TIMELINE } from "../src/lib/timeline/spec";
import type { TimelineBar, TimelineDay } from "../src/lib/timeline/types";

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
});
