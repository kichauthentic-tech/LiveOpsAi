// LIVE GMV Max riêng trên trang Quảng cáo — số thật VERA 01–29/11/2026 (2 file Live + Product campaign data theo ngày).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mergeTikTokCampaignDayFiles, readAdsDays, type AdsDay } from "../src/lib/dataraw/adsCampaignOverview";
import { adsShopShare, liveAdsCoverage, liveGmvMaxMonth } from "../src/lib/report/liveGmvMax";
import type { ShopDayLite } from "../src/lib/dataraw/monthlyProductSlice";
import { LiveGmvMaxPanel } from "../src/components/brand-workspace/report/LiveGmvMaxPanel";
import { PAL_HEX } from "../src/components/brand-workspace/report/theme";

const read = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/tiktok-ads/${f}`, import.meta.url), "utf-8")) as unknown[][];
const merged = mergeTikTokCampaignDayFiles([
  { kind: "live", rows: read("vera-t11-live-campaign-day.json") },
  { kind: "product", rows: read("vera-t11-product-campaign-day.json") }
]);
const DAYS = readAdsDays(merged.columns, merged.rows);

// Shop Analytics giả lập: LIVE cả shop = tài khoản shop (liveLinked) + affiliate; GMV cả shop = doanh thu Ads cả 2 loại.
const shopDay = (d: AdsDay, live: number): ShopDayLite => ({ date: d.date, gmv: d.revenue, refunds: 0, orders: 0, visitors: 0, liveLinked: live * 0.8, affiliate: live * 0.2, video: 0 });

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

  test("so với toàn bộ LIVE GMV của shop: Ads ≈ toàn bộ ⇒ 'most', còn lại 'part'", () => {
    const yfb = new Map([["2026-11-11", 100_000_000]]);
    const all = liveAdsCoverage(DAYS, DAYS.map((d) => shopDay(d, d.live!.revenue)), yfb)!;
    expect(all.verdict).toBe("most");
    expect(all.pct).toBeCloseTo(100, 0);
    expect(all.affiliateLive / all.live).toBeCloseTo(0.2, 2);
    expect(all.shopPct!).toBeCloseTo(100, 0);
    expect(all.yfb).toBe(100_000_000);
    const half = liveAdsCoverage(DAYS, DAYS.map((d) => shopDay(d, d.live!.revenue * 2)), new Map())!;
    expect(half.verdict).toBe("part");
    expect(half.pct).toBeCloseTo(50, 0);
    expect(liveAdsCoverage(DAYS, [], new Map())).toBeNull();
  });

  test("vẽ được: bảng 2 dòng + câu ngày chi đậm + câu so Seller LIVE", () => {
    const m = liveGmvMaxMonth(DAYS)!;
    const cov = liveAdsCoverage(DAYS, DAYS.map((d) => shopDay(d, d.live!.revenue * 0.93)), new Map());
    const html = renderToStaticMarkup(React.createElement(LiveGmvMaxPanel, { cur: m, prev: null, prevLabel: "T10", coverage: cov, month: "2026-11", P: PAL_HEX }));
    expect(html).toContain("LIVE GMV Max");
    expect(html).toContain("Product GMV Max");
    expect(html).toContain("10/11, 15/11, 25/11");
    expect(html).toMatch(/ghi gần như mọi doanh thu live vào Ads/);
    expect(html).toMatch(/% Total GMV/);
  });
});

describe("Ads toàn cửa hàng so Total GMV", () => {
  test("Ads ghi ≈ Total GMV ⇒ 'most'; chi phí % Total GMV; thiếu số ⇒ null", () => {
    const shop = DAYS.slice(0, 27).map((d) => ({ date: d.date, gmv: d.revenue / 1.02, refunds: 0, orders: 0, visitors: 0, liveLinked: 0, affiliate: 0, video: 0 }));
    const s = adsShopShare(DAYS, shop)!;
    expect(s.days).toBe(27);
    expect(s.revenuePct).toBeCloseTo(102, 0);
    expect(s.verdict).toBe("most");
    expect(s.costPct).toBeCloseTo((s.cost / s.shopGmv) * 100, 5);
    expect(adsShopShare(DAYS, shop.map((d) => ({ ...d, gmv: d.gmv * 3 })))!.verdict).toBe("part");
    expect(adsShopShare(DAYS, null)).toBeNull();
  });
});
