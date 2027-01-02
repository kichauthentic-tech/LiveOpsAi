import { describe, expect, test, vi } from "vitest";
import type { LiveSession } from "../src/types";
import {
  buildCreatorMatrix,
  buildDayTypeMixCheck,
  buildDayXRay,
  buildHalfMonthCompare,
  buildHostSlotCheck,
  buildLiveFunnelCheck,
  buildLivestreamAnalysis,
  buildSkuDropCheck,
  buildStockPlan,
  buildSubsidyPriceCheck,
  buildVariantOosAndRestocks
} from "../src/lib/timeline/diagnostics";
import { TIKTOK_TIMELINE } from "../src/lib/timeline/spec";
import type { ProductStock } from "../src/lib/timeline/stock";
import type { TimelineBar, TimelineDay } from "../src/lib/timeline/types";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

function makeDay(date: string, overrides: Partial<TimelineDay> = {}): TimelineDay {
  return {
    date,
    gmv: 30_000_000,
    live: 15_000_000,
    creatorLive: 0,
    affVideo: 5_000_000,
    shopVideo: 5_000_000,
    card: 5_000_000,
    other: 0,
    orders: 100,
    visitors: 5_000,
    platformPct: 8,
    ads: 4_000_000,
    hours: 5,
    zeroHours: 0,
    liveGmv: 15_000_000,
    ...overrides
  };
}

describe("timeline/diagnostics", () => {
  test("buildCreatorMatrix tách đúng 4 ô đối chứng 2×2 (Campaign/Daily × Có/Không Creator lớn)", () => {
    const days: TimelineDay[] = [
      makeDay("2026-12-04", { live: 20_000_000, hours: 8, creatorLive: 200_000_000 }), // Daily có Creator
      makeDay("2026-12-05", { live: 20_000_000, hours: 8, creatorLive: 0 }), // Daily không Creator
      makeDay("2026-12-06", { live: 20_000_000, hours: 8, creatorLive: 0 }),
      makeDay("2026-12-07", { live: 20_000_000, hours: 8, creatorLive: 0 }),
      makeDay("2026-12-10", { live: 24_000_000, hours: 8, creatorLive: 180_000_000 }), // Camp có Creator (3M/h)
      makeDay("2026-12-12", { live: 12_000_000, hours: 8, creatorLive: 0 }), // Camp không Creator (1.5M/h)
      makeDay("2026-12-13", { live: 12_000_000, hours: 8, creatorLive: 0 })
    ];
    const res = buildCreatorMatrix(days, (d) => d >= "2026-12-10", TIKTOK_TIMELINE);
    expect(res).not.toBeNull();
    expect(res!.cells).toHaveLength(4);
    const campWith = res!.cells.find((c) => c.key === "camp_with")!;
    const campWithout = res!.cells.find((c) => c.key === "camp_without")!;
    expect(campWith.brandLivePerHour).toBeCloseTo(3_000_000, -2);
    expect(campWithout.brandLivePerHour).toBeCloseTo(1_500_000, -2);
    expect(res!.verdict).toContain("không chỉ do trùng Creator");
  });

  test("buildHalfMonthCompare phát hiện nửa sau tháng giảm Brand Live & Ads, kèm scheme hết giữa tháng", () => {
    const days: TimelineDay[] = [
      ...Array.from({ length: 15 }, (_, i) =>
        makeDay(`2026-12-${String(i + 1).padStart(2, "0")}`, { gmv: 40_000_000, live: 24_000_000, hours: 8, ads: 6_000_000 })
      ),
      ...Array.from({ length: 13 }, (_, i) =>
        makeDay(`2026-12-${String(i + 16).padStart(2, "0")}`, { gmv: 20_000_000, live: 12_000_000, hours: 10, ads: 2_500_000 })
      )
    ];
    const bars: TimelineBar[] = [
      { id: "g1", lane: "gift", name: "Tặng cột tóc 379K", start: "2026-12-03", end: "2026-12-15", orders: 600, gmv: 256_000_000 }
    ];
    const cmp = buildHalfMonthCompare(days, bars, TIKTOK_TIMELINE);
    expect(cmp).not.toBeNull();
    expect(cmp!.brandLiveRatePct!).toBeLessThan(-50);
    expect(cmp!.adsPerDayPct!).toBeLessThan(-50);
    expect(cmp!.endedMidMonth).toHaveLength(1);
    expect(cmp!.endedMidMonth[0].name).toBe("Tặng cột tóc 379K");
  });

  test("buildVariantOosAndRestocks đếm đúng phân loại OOS và gom ngày restock", () => {
    const prod: ProductStock = {
      product: "Bộ short M1116",
      short: "Bộ short M1116",
      stock: new Map([["2026-12-15", 0], ["2026-12-22", 904]]),
      sold: new Map(),
      imported: new Map([["2026-12-22", 904]]),
      mainStock: new Map(),
      mainVariants: [],
      variants: 2,
      skus: [
        { name: "S", sold: 50, stock: new Map([["2026-12-15", 0], ["2026-12-22", 450]]) },
        { name: "M", sold: 50, stock: new Map([["2026-12-15", 0], ["2026-12-22", 0]]) }
      ],
      totalSold: 100
    };
    const { rows, restocksByDate } = buildVariantOosAndRestocks([prod]);
    expect(rows).toHaveLength(1);
    expect(rows[0].everOos).toBe(2);
    expect(rows[0].endOos).toBe(1);
    expect(restocksByDate.get("2026-12-22")?.[0]).toEqual({ product: "Bộ short M1116", qty: 904 });
  });

  test("buildDayXRay tổng hợp đủ 6 lớp cho 1 ngày bất kỳ", () => {
    const days = [
      makeDay("2026-12-03", { gmv: 20_000_000 }),
      makeDay("2026-12-04", { gmv: 250_000_000, live: 30_000_000, creatorLive: 210_000_000, affVideo: 5_000_000, shopVideo: 0, card: 5_000_000 })
    ];
    const xray = buildDayXRay({
      date: "2026-12-04",
      days,
      bars: [],
      spec: TIKTOK_TIMELINE,
      isCamp: () => false,
      creatorLives: [{ date: "2026-12-04", startTime: "20:00", who: "anyenhangchatluong", title: "Mega Live", minutes: 180, gmv: 219_800_000, orders: 1000 }],
      restocksByDate: new Map([["2026-12-04", [{ product: "Combo 10", qty: 500 }]]]),
      orderBook: null
    });
    expect(xray).not.toBeNull();
    expect(xray!.segments[0].key).toBe("creatorLive");
    expect(xray!.creatorLives[0].who).toBe("anyenhangchatluong");
    expect(xray!.restocksToday[0].qty).toBe(500);
  });

  test("buildStockPlan tính đúng nhu cầu SL theo Target 2 kênh và cảnh báo thiếu nặng", () => {
    const topSkus = [
      { name: "Combo 10 6323", gmv: 500_000_000, gmvLive: 200_000_000, orders: 2000, itemsSold: 2000 },
      { name: "Đầm ngắn", gmv: 200_000_000, gmvLive: 200_000_000, orders: 1000, itemsSold: 1000 }
    ];
    const stockProducts: ProductStock[] = [
      {
        product: "Combo 10 6323",
        short: "Combo 10 6323",
        stock: new Map([["2026-12-30", 779]]),
        sold: new Map(),
        imported: new Map(),
        mainStock: new Map(),
        mainVariants: [],
        variants: 3,
        skus: [{ name: "M", sold: 100, stock: new Map([["2026-12-30", 779]]) }],
        totalSold: 100
      }
    ];
    const plan = buildStockPlan({
      topSkus,
      stockProducts,
      brandTargetGmv: 1_000_000_000,
      otherTargetGmv: 500_000_000
    });
    expect(plan.rows).toHaveLength(2);
    const hero = plan.rows[0];
    // ASP = 250k; Brand 50% × 1B / 250k = 2000; Other 100% × 500M / 250k = 2000 -> total 4000; stock 779 -> critical
    expect(hero.totalNeedUnits).toBe(4000);
    expect(hero.status).toBe("critical");
    expect(plan.criticalCount).toBe(1);
  });

  test("5 phép kiểm chứng ngầm Livestream & Giá/SKU bắt đúng bất thường", () => {
    const mkSession = (date: string, overrides: Partial<LiveSession>): LiveSession => ({
      id: `s-${date}-${Math.random()}`,
      brandId: "b1",
      brandName: "CROCS",
      platform: "TikTok",
      date,
      startTime: "19:00",
      endTime: "23:00",
      status: "Completed",
      hostId: "h1",
      hostName: "Minh Anh",
      targetGmv: 40_000_000,
      actualGmv: 40_000_000,
      totalViews: 4_000,
      productClicks: 400,
      totalOrders: 80,
      avgWatchTimeSeconds: 45,
      ...overrides
    } as LiveSession);

    const prevSess = [
      mkSession("2026-11-01", { actualGmv: 40_000_000, totalViews: 4_000 }),
      mkSession("2026-11-02", { actualGmv: 40_000_000, totalViews: 4_000 })
    ];
    const curSess = [
      mkSession("2026-12-01", { actualGmv: 20_000_000, totalViews: 2_000, hostId: "h2", hostName: "Lan", startTime: "09:00", endTime: "13:00" }),
      mkSession("2026-12-02", { actualGmv: 20_000_000, totalViews: 2_000, hostId: "h2", hostName: "Lan", startTime: "09:00", endTime: "13:00" })
    ];

    const funnel = buildLiveFunnelCheck(curSess, prevSess);
    expect(funnel).not.toBeNull();
    expect(funnel!.rateChangePct).toBeCloseTo(-50, 1);
    expect(funnel!.mainDriver?.key).toBe("viewsPerHour");

    const hostSlot = buildHostSlotCheck(curSess, prevSess);
    expect(hostSlot?.droppedHost?.name).toBe("Minh Anh");
    expect(hostSlot?.primeTimeShift?.diffPts).toBeLessThan(-50);

    const sub = buildSubsidyPriceCheck(
      [makeDay("2026-12-01", { platformPct: 4 }), makeDay("2026-12-02", { platformPct: 4 })],
      [makeDay("2026-11-01", { platformPct: 12 }), makeDay("2026-11-02", { platformPct: 12 })]
    );
    expect(sub?.subsidyDrop?.diffPts).toBeCloseTo(-8, 1);

    const skuDrops = buildSkuDropCheck(
      [{ name: "Classic Clog", gmv: 100_000_000, gmvLive: 60_000_000, orders: 200 }],
      [{ name: "Classic Clog", gmv: 300_000_000, gmvLive: 200_000_000, orders: 600 }],
      []
    );
    expect(skuDrops).toHaveLength(1);
    expect(skuDrops[0].dropPct).toBeLessThan(-60);

    const prevDays = Array.from({ length: 10 }, (_, i) =>
      makeDay(`2026-11-${String(i + 1).padStart(2, "0")}`, { gmv: i < 4 ? 50_000_000 : 20_000_000 })
    );
    const curDays = Array.from({ length: 10 }, (_, i) =>
      makeDay(`2026-12-${String(i + 1).padStart(2, "0")}`, { gmv: i < 1 ? 50_000_000 : 20_000_000 })
    );
    const mix = buildDayTypeMixCheck(curDays, prevDays, (d) => (+d.slice(8) <= (d.startsWith("2026-11") ? 4 : 1)));
    expect(mix).not.toBeNull();
    expect(mix!.mixImpactPerDay).toBeLessThan(0);
    expect(Math.abs(mix!.perfImpactPerDay)).toBeLessThan(100);

    const live = buildLivestreamAnalysis({
      curSessions: curSess,
      prevSessions: prevSess,
      platform: "TikTok",
      totalShopGmv: 100_000_000,
      liveTargetGmv: 80_000_000
    });
    expect(live.hasSessions).toBe(true);
    expect(live.metrics).toHaveLength(6);
    expect(live.slots.some((s) => s.key === "morning")).toBe(true);
    expect(live.hosts[0].name).toBe("Lan");
    expect(live.shareOfShopPct).toBeCloseTo(40, 1);
  });
});
