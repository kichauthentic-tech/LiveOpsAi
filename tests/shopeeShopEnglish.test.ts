// 5 file cả shop Shopee xuất từ Seller Centre để TIẾNG ANH (Franklin T11, 01–26/11/2026) phải đọc được như bản tiếng Việt.
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { describe, expect, test } from "vitest";
import { detectShopeeShopKind, parseShopeeShopSheets, shopeeShopData, type ShopeeShopKind, type ShopeeSheets } from "../src/lib/dataraw/shopeeShop";
import { translateShopeeSheets } from "../src/lib/dataraw/shopeeEnglish";

const dir = new URL("./fixtures/shopee-shop-en/", import.meta.url);
function sheetsOf(file: string): ShopeeSheets {
  const wb = XLSX.read(readFileSync(new URL(file, dir)), { type: "buffer" });
  return translateShopeeSheets(Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: null })])));
}
const FILES: Partial<Record<ShopeeShopKind, string>> = {
  shopee_shop_stats: "en-shop-stats.xlsx",
  shopee_voucher: "en-voucher.xlsx",
  shopee_discount: "en-discount.xlsx",
  shopee_composition: "en-composition.xlsx",
  shopee_shop_products: "producttraffic_Product_Card.20261101_20261126.xlsx"
};
const sheets = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, sheetsOf(f)])) as Record<ShopeeShopKind, ShopeeSheets>;
const parse = (k: ShopeeShopKind) => parseShopeeShopSheets(sheets[k], k, FILES[k]);

describe("file cả shop giao diện tiếng Anh", () => {
  test("5 file nhận đúng loại", () => {
    for (const k of Object.keys(FILES) as ShopeeShopKind[]) expect(detectShopeeShopKind(sheets[k])).toBe(k);
  });
  test("Shop Stats: doanh số, kênh, nguồn khớp file", () => {
    const p = parse("shopee_shop_stats");
    expect(p.periodStart).toBe("2026-11-01");
    expect(p.periodEnd).toBe("2026-11-26");
    expect(p.summary?.warnings).toEqual([]);
    const d = shopeeShopData(p.rows)!;
    expect(d.placed).toBe(371825875);
    expect(d.total?.buyers).toBe(84);
    expect(d.total?.newBuyers).toBe(75);
    expect(d.days.length).toBe(26);
    expect(d.confirmed).toBe(317276875);
    expect(d.channels).toMatchObject({ card: 289360642, live: 66033000, video: 0, affiliate: 16432233, ads: 187656035, total: 371825875 });
    expect(d.sources.some((s) => s.block === "live" && s.source === "Live")).toBe(true);
    expect(d.sources.some((s) => s.block === "card" && s.source === "Tìm kiếm" && s.sales === 73261779)).toBe(true);
    expect(p.rows.some((r) => r.t === "channelDay")).toBe(true);
  });
  test("Voucher / Discount / Composition / Sản phẩm", () => {
    const v = parse("shopee_voucher");
    expect(v.rows.find((r) => r.t === "total")).toMatchObject({ sales: 48853469, claims: 3139, orders: 17, cost: 1535276 });
    expect(v.rows.filter((r) => r.t === "voucher").length).toBeGreaterThan(5);
    const dis = parse("shopee_discount");
    expect(dis.rows.filter((r) => r.t === "type").map((r) => r.type)).toEqual(["Tất cả", "Khuyến Mãi", "Combo Khuyến Mãi", "Mua Kèm Deal Sốc"]);
    expect(dis.rows.find((r) => r.t === "type" && r.type === "Tất cả")).toMatchObject({ sales: 353175875, confirmedSales: 300576875 });
    expect(dis.rows.filter((r) => r.t === "program").length).toBeGreaterThan(5);
    const c = parse("shopee_composition");
    expect(c.rows.find((r) => r.t === "buyerGroup" && r.basis === "placed" && r.name === "new")).toBeTruthy();
    expect(c.rows.find((r) => r.t === "category" && r.basis === "placed")).toMatchObject({ name: "Thể Thao & Dã Ngoại", sales: 371825875 });
    const pr = parse("shopee_shop_products");
    expect(pr.periodStart).toBe("2026-11-01");
    expect(pr.rows.find((r) => r.t === "product" && r.basis === "placed")).toMatchObject({ id: "46163360709", sales: 88000000, status: "Đang hoạt động" });
  });
});
