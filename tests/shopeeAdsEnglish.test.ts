// 3 file Ads Shopee xuất bằng Seller Centre tiếng Anh (VERA, 01–29/11/2026). Trước đây Shop+ và Product Ads tiếng Anh bị báo
// "không phải 1 trong 3 file Ads Shopee" vì app chỉ biết tên cột tiếng Việt.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parseCsvRows } from "../src/lib/dataraw/shopeeFiles";
import {
  detectShopeeAdsKind, parseShopeeAdsRows, parseShopeeProductAdsRows, parseShopeeShopAdsRows,
  shopeeProductAdsGroup, shopeeSearchAdsGroup
} from "../src/lib/dataraw/shopeeAds";

const read = (f: string) => parseCsvRows(readFileSync(new URL(`./fixtures/shopee-ads/${f}`, import.meta.url), "utf-8"));
const LIVE = read("vera-t11-live-en.csv");
const SHOP = read("vera-t11-shop-en.csv");
const PROD = read("vera-t11-product-en.csv");

describe("Ads Shopee tiếng Anh", () => {
  test("nhận đúng loại", () => {
    expect(detectShopeeAdsKind(LIVE)).toBe("shopee_ads");
    expect(detectShopeeAdsKind(SHOP)).toBe("shopee_shop_ads");
    expect(detectShopeeAdsKind(PROD)).toBe("shopee_product_ads");
  });
  test("kỳ và shop", () => {
    for (const p of [parseShopeeAdsRows(LIVE), parseShopeeShopAdsRows(SHOP), parseShopeeProductAdsRows(PROD)]) {
      expect(p.periodStart).toBe("2026-11-01");
      expect(p.periodEnd).toBe("2026-11-29");
      expect(p.periodLabel).toContain("VERA Official Store");
    }
  });
  test("Shop+ Ads đọc đủ số", () => {
    const g = shopeeSearchAdsGroup(parseShopeeShopAdsRows(SHOP).rows);
    expect(g.rows).toHaveLength(1);
    expect(g.rows[0]).toMatchObject({ name: "Competitor", keyword: "All", views: 24287, clicks: 796, conversions: 25, directConversions: 14 });
    expect(g.gmv).toBe(6385373);
    expect(g.gmvDirect).toBe(4494373);
    expect(g.expense).toBe(2700000);
  });
  test("Product Ads đọc đủ 8 dòng, cả dòng Shop GMV Max", () => {
    const g = shopeeProductAdsGroup(parseShopeeProductAdsRows(PROD).rows);
    expect(g.rows).toHaveLength(8);
    expect(g.rows[0]).toMatchObject({ name: "Shop GMV Max", gmv: 434210291, gmvDirect: 279806595, expense: 11500000, conversions: 2106 });
    expect(g.rows[4].productId).toBe("103452032");
    expect(g.rows[4].addToCart).toBe(167);
    expect(g.expense).toBe(11500000 + 5364903 + 5457296 + 4100000 + 6400000 + 5200000 + 7515823 + 5285382);
  });
});
