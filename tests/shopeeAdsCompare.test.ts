// Bảng "Ads so tháng trước theo từng loại" của report Shopee.
import { describe, expect, test } from "vitest";
import { shopeeAdsCompare } from "../src/lib/report/shopeeAdsInsight";
import type { ShopeeAdsSuite } from "../src/lib/dataraw/shopeeAds";

const group = (expense: number, gmv: number) => ({ rows: [], expense, gmv, gmvDirect: gmv, conversions: 1, views: 1, clicks: 1 });

describe("shopeeAdsCompare", () => {
  test("từng loại [tháng trước, tháng này], Tổng ở cuối; loại chỉ có một tháng để trống tháng kia", () => {
    const prev = { live: null, shop: group(100, 1_000), product: group(300, 3_000) } as ShopeeAdsSuite;
    const cur = { live: null, shop: null, product: group(200, 2_400) } as ShopeeAdsSuite;
    const rows = shopeeAdsCompare(cur, prev);
    const product = rows.find((r) => r.label === "Product Ads")!;
    expect(product.expense).toEqual([300, 200]);
    expect(product.roas).toEqual([10, 12]);
    expect(rows.find((r) => r.label === "Shop+ Ads")!.gmv).toEqual([1_000, null]);
    const total = rows[rows.length - 1];
    expect(total.label).toBeNull();
    expect(total.gmv).toEqual([4_000, 2_400]);
  });
});
