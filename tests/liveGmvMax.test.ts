// LIVE GMV Max riêng trên trang Quảng cáo — số thật VERA 01–29/11/2026 (2 file Live + Product campaign data theo ngày).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mergeTikTokCampaignDayFiles, readAdsDays, type AdsDay } from "../src/lib/dataraw/adsCampaignOverview";
import { liveAdsCoverage, liveGmvMaxMonth } from "../src/lib/report/liveGmvMax";
import type { ShopDayLite } from "../src/lib/dataraw/monthlyProductSlice";
import { LiveGmvMaxPanel } from "../src/components/brand-workspace/report/LiveGmvMaxPanel";
import { PAL_HEX } from "../src/components/brand-workspace/report/theme";

const read = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/tiktok-ads/${f}`, import.meta.url), "utf-8")) as unknown[][];
const merged = mergeTikTokCampaignDayFiles([
  { kind: "live", rows: read("vera-t11-live-campaign-day.json") },
  { kind: "product", rows: read("vera-t11-product-campaign-day.json") }
]);
const DAYS = readAdsDays(merged.columns, merged.rows);

const shopDay = (date: string, liveDirect: number): ShopDayLite => ({ date, gmv: 0, refunds: 0, orders: 0, visitors: 0, liveLinked: liveDirect * 1.2, affiliate: 0, video: 0, liveDirect });

describe("LIVE GMV Max riêng", () => {
  test("mỗi ngày có số tách LIVE / Product + lượt xem LIVE", () => {
    const d11 = DAYS.find((d) => d.date === "2026-11-11")!;
    expect(d11.live!.cost + d11.product!.cost).toBe(d11.cost);
    expect(DAYS.reduce((s, d) => s + (d.live!.views ?? 0), 0)).toBe(211280);
  });

  test("LIVE so với Product", () => {
    const m = liveGmvMaxMonth(DAYS)!;
    expect(m.live.cost).toBe(67789849);
    expect(m.product.cost).toBe(44370062);
    expect(m.live.roi!).toBeCloseTo(13.35, 1);
    expect(m.product.roi!).toBeCloseTo(15.33, 1);
    expect(m.live.costShare!).toBeCloseTo(60.4, 0);
    expect(m.live.views).toBe(211280);
    expect(m.product.views).toBeNull();
  });

  test("ngày chi đậm mà ROI thấp: 10, 15, 25/11", () => {
    const h = liveGmvMaxMonth(DAYS)!.heavyLow!;
    expect(h.dates).toEqual(["2026-11-10", "2026-11-15", "2026-11-25"]);
    expect(h.costShare).toBeCloseTo(27, 0);
    expect(h.roi!).toBeCloseTo(8.1, 0);
    expect(h.restRoi!).toBeCloseTo(15.3, 0);
  });

  test("tháng tải bằng file tổng (không tách) thì không có khối này", () => {
    const plain: AdsDay[] = DAYS.map(({ date, cost, orders, revenue }) => ({ date, cost, orders, revenue }));
    expect(liveGmvMaxMonth(plain)).toBeNull();
  });

  test("so với Seller LIVE GMV: Ads ≈ toàn bộ ⇒ 'most', còn lại 'part'", () => {
    const yfb = new Map([["2026-11-11", 100_000_000]]);
    const all = liveAdsCoverage(DAYS, DAYS.map((d) => shopDay(d.date, d.live!.revenue)), yfb)!;
    expect(all.verdict).toBe("most");
    expect(all.pct).toBeCloseTo(100, 0);
    expect(all.yfb).toBe(100_000_000);
    const half = liveAdsCoverage(DAYS, DAYS.map((d) => shopDay(d.date, d.live!.revenue * 2)), new Map())!;
    expect(half.verdict).toBe("part");
    expect(half.pct).toBeCloseTo(50, 0);
    expect(liveAdsCoverage(DAYS, [], new Map())).toBeNull();
  });

  test("vẽ được: bảng 2 dòng + câu ngày chi đậm + câu so Seller LIVE", () => {
    const m = liveGmvMaxMonth(DAYS)!;
    const cov = liveAdsCoverage(DAYS, DAYS.map((d) => shopDay(d.date, d.live!.revenue * 1.02)), new Map());
    const html = renderToStaticMarkup(React.createElement(LiveGmvMaxPanel, { cur: m, prev: null, prevLabel: "T10", coverage: cov, month: "2026-11", P: PAL_HEX }));
    expect(html).toContain("LIVE GMV Max");
    expect(html).toContain("Product GMV Max");
    expect(html).toContain("10/11, 15/11, 25/11");
    expect(html).toMatch(/gần như toàn bộ doanh thu phiên live/);
  });
});
