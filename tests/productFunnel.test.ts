// Phễu mua hàng (24/12): đọc file Sản Phẩm TikTok và 4 file Shopee mới. Số trong test là số giả.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { DataRawColumn } from "../src/types";
import type { ShopeeSheets } from "../src/lib/dataraw/shopeeShop";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const { buildProductFunnel, funnelSlice, refundSkus, skuVerdicts } = await import("../src/lib/dataraw/productFunnel");
const { comparablePrev, funnelAnswer, funnelHeadline, funnelIssue, leakStep, prevConv, shopeeFunnelHeadline } = await import("../src/lib/report/funnelInsight");
const { detectShopeeShopKind, parseShopeeShopSheets } = await import("../src/lib/dataraw/shopeeShop");
const { buildShopeeFunnel } = await import("../src/lib/report/shopeeFunnel");
const { FunnelPage } = await import("../src/components/brand-workspace/report/FunnelPage");
const { ShopeeFunnelPage } = await import("../src/components/brand-workspace/report/ShopeeFunnelPage");
const { setDisplayLang } = await import("../src/lib/displayLang");
afterEach(() => setDisplayLang("vi"));

// Khuôn cột thật: khối tổng, LIVE shop, video shop, nhà sáng tạo, thẻ sản phẩm — tên cột lặp lại ở mỗi khối.
const EN = { name: "Product Name", refunds: "Refunds", items: "Items sold", sku: "SKU orders", attr: "Attributed SKU orders", agmv: "Attributed GMV", imp: "Product impressions", clk: "Product clicks", cart: "Add-to-cart count" };
const VI = { name: "Tên", refunds: "Hoàn tiền", items: "Số món bán ra", sku: "Đơn hàng SKU", attr: "Đơn hàng SKU đã ghi nhận", agmv: "GMV đã ghi nhận", imp: "Lượt hiển thị sản phẩm", clk: "Lượt nhấp vào sản phẩm", cart: "Số lượt thêm vào giỏ" };
type Block = [imp: number, clk: number, cart: number, orders: number, gmv: number];
interface P { name: string; items: number; refunds?: number; live: Block; video: Block; creator: Block; card: Block }
function file(products: P[], H = EN): { columns: DataRawColumn[]; rows: Record<string, unknown>[] } {
  const columns: DataRawColumn[] = [H.name, "GMV", H.refunds, H.sku, H.items, H.imp, H.clk, H.cart].map((label) => ({ key: label, label }));
  for (let b = 0; b < 4; b++) for (const label of [H.agmv, H.attr, H.imp, H.clk, H.cart]) columns.push({ key: `${label}#${b}`, label });
  const rows = products.map((p) => {
    const blocks = [p.live, p.video, p.creator, p.card];
    const sum = (i: number) => blocks.reduce((a, x) => a + x[i], 0);
    const r: Record<string, unknown> = { [H.name]: p.name, GMV: sum(4), [H.refunds]: p.refunds ?? 0, [H.sku]: sum(3), [H.items]: p.items, [H.imp]: sum(0), [H.clk]: sum(1), [H.cart]: sum(2) };
    blocks.forEach((x, b) => [H.agmv, H.attr, H.imp, H.clk, H.cart].forEach((label, k) => (r[`${label}#${b}`] = [x[4], x[3], x[0], x[1], x[2]][k])));
    return r;
  });
  return { columns, rows };
}
const none: Block = [0, 0, 0, 0, 0];
const p = (name: string, clicks: number, orders: number, price: number, extra: Partial<P> = {}): P => ({
  name, items: orders, live: [clicks * 20, clicks, Math.round(clicks * 0.05), orders, orders * price], video: none, creator: none, card: none, ...extra
});
const PERIOD = { periodStart: "2026-11-01", periodEnd: "2026-11-30", spansBeyondMonth: false };
const SHOP = [
  p("Vợt A", 5000, 25, 500_000), p("Vợt B", 5000, 100, 500_000), p("Vợt C", 5000, 100, 500_000), p("Vợt D", 5000, 110, 500_000),
  p("Vợt E", 1000, 60, 500_000), p("Quà tặng móc khoá", 9000, 5, 5_000), p("Áo", 300, 1, 100_000)
];

describe("phễu sản phẩm TikTok", () => {
  test("gộp LIVE + video + nhà sáng tạo thành nội dung, thẻ sản phẩm riêng, cộng lại bằng cả shop", () => {
    const f = buildProductFunnel(...(Object.values(file([p("X", 100, 4, 100_000, { items: 9, video: [200, 10, 1, 1, 100_000], creator: [300, 20, 2, 1, 100_000], card: [5000, 50, 3, 3, 300_000] })])) as [DataRawColumn[], Record<string, unknown>[]]))!;
    expect(f.content).toEqual({ impressions: 2500, clicks: 130, carts: 8, orders: 6, gmv: 600_000 });
    expect(f.card).toEqual({ impressions: 5000, clicks: 50, carts: 3, orders: 3, gmv: 300_000 });
    for (const k of ["impressions", "clicks", "carts", "orders", "gmv"] as const) expect(f.content[k] + f.card[k]).toBe(f.all[k]);
  });
  test("đọc được cả file tiếng Việt; file thiếu khối thì trả null chứ không đoán", () => {
    const a = file(SHOP), b = file(SHOP, VI);
    expect(buildProductFunnel(b.columns, b.rows)).toEqual(buildProductFunnel(a.columns, a.rows));
    expect(buildProductFunnel(a.columns.slice(0, 20), a.rows)).toBeNull();
  });
  test("chỉ báo sản phẩm hụt so với nhóm cùng giá, bỏ quà tặng và sản phẩm quá ít lượt bấm", () => {
    const { columns, rows } = file(SHOP);
    const v = skuVerdicts(buildProductFunnel(columns, rows)!);
    expect(v.leaks.map((x) => x.sku.name)).toEqual(["Vợt A"]);
    expect(v.leaks[0].conv).toBeCloseTo(0.5);
    // 370 đơn / 16.000 lượt bấm của B, C, D, E.
    expect(v.leaks[0].peerConv).toBeCloseTo(2.3125);
    expect(v.leaks[0].gapOrders).toBeCloseTo(90.6, 1);
    expect(v.hidden.map((x) => x.sku.name)).toEqual(["Vợt E"]);
  });
  test("chênh lệch có thể do may rủi thì không kết luận", () => {
    const { columns, rows } = file([p("Vợt A", 300, 3, 500_000), p("Vợt B", 300, 6, 500_000), p("Vợt C", 300, 6, 500_000), p("Vợt D", 300, 6, 500_000)]);
    expect(skuVerdicts(buildProductFunnel(columns, rows)!)).toEqual({ leaks: [], hidden: [] });
  });
  test("hoàn tiền: chỉ sản phẩm hoàn cao hơn mức chung", () => {
    const { columns, rows } = file([p("Túi", 1000, 10, 1_000_000, { refunds: 8_000_000 }), p("Vợt", 1000, 20, 1_000_000, { refunds: 1_000_000 })]);
    expect(refundSkus(buildProductFunnel(columns, rows)!).map((x) => [x.sku.name, x.rate])).toEqual([["Túi", 80]]);
  });
  test("câu kết luận, bước khách rơi, so tháng trước", () => {
    const { columns, rows } = file(SHOP);
    const cur = funnelSlice(buildProductFunnel(columns, rows), PERIOD)!;
    expect(funnelHeadline(cur)).toContain("Vợt A: 5.000 lượt bấm");
    expect(leakStep(cur.leaks[0], 4)).toBe("checkout");
    expect(leakStep(cur.leaks[0], 9)).toBe("page");
    expect(prevConv(cur, "Vợt B")).toBeCloseTo(2);
    expect(prevConv(cur, "không có")).toBeNull();
    expect(comparablePrev(cur, { ...cur, spansBeyondMonth: true })).toBeNull();
    expect(funnelIssue(cur)!.owner).toBe("YFB + Brand");
    expect(funnelAnswer(cur).action).toContain("Vợt E");
    const card = file([p("X", 1000, 30, 100_000, { items: 32, card: [20_000, 1000, 40, 2, 200_000] })]);
    expect(funnelHeadline(funnelSlice(buildProductFunnel(card.columns, card.rows), PERIOD)!)).toMatch(/^Product card chiếm 50% lượt hiển thị/);
  });
  test("bản gửi brand không có tiền hụt và bảng hoàn tiền; bản nội bộ có", () => {
    const { columns, rows } = file([...SHOP, p("Túi", 1000, 10, 3_000_000, { refunds: 20_000_000 })]);
    const cur = funnelSlice(buildProductFunnel(columns, rows), PERIOD)!;
    const html = (internal: boolean) => renderToStaticMarkup(React.createElement(FunnelPage, { no: "6", title: "Phễu", cur, prev: cur, prevLabel: "T10", internal }));
    expect(html(false)).not.toMatch(/GMV đang hụt|hoàn tiền/i);
    expect(html(true)).toContain("GMV đang hụt");
    expect(html(true)).toContain("Sản phẩm hoàn tiền nhiều");
    setDisplayLang("en");
    expect(html(false)).toContain("Many clicks, few orders");
    for (const h of [html(false), html(true)]) expect(h).not.toMatch(/NaN|undefined|Infinity/);
  });
});

const TRAFFIC: ShopeeSheets = {
  All: [
    ["Date", "Page Views", "Avg. Page Views", "Avg. Time Spent", "Bounce Rate", "Visitors", "New Visitors", "Existing Visitors", "New Followers"],
    ["01-11-2026-30-11-2026", "25.000", "4,7", "00:00:50", "30,50%", "5.000", "4.000", "1.000", "120"], [],
    ["Date", "Page Views", "Avg. Page Views", "Avg. Time Spent", "Bounce Rate", "Visitors", "New Visitors", "Existing Visitors", "New Followers"],
    ["01-11-2026", "1.200", "3,8", "00:00:45", "33,65%", "315", "174", "141", "48"]
  ]
};
const OVERVIEW: ShopeeSheets = {
  overview: [
    ["Date", "Product Visitors (Visit)", "Product Page Views", "Product Bounce Visitors", "Search Clicks", "Likes", "Product Visitors (Add to Cart)", "Buyers (Placed Order)", "Sales (Placed Order) (VND)", "Buyers (Confirmed Order)"],
    ["01-11-2026", "1.200", "3.000", "57", "78", "0", "240", "24", "17.149.000", "20"], ["30-11-2026", "800", "2.000", "65", "96", "2", "160", "16", "15.102.000", "12"]
  ]
};
const DH = ["Item ID", "Product", "Current Item Status", "Variation ID", "Sales (Placed Order) (VND)", "Product Impression", "Product Clicks", "Placed Order", "Units (Placed Order)", "Buyers (Placed Order)", "Product Visitors (Visit)", "Product Visitors (Add to Cart)", "Repeat Order Rate (Placed Order)"];
const d = (id: string, name: string, visitors: number, buyers: number, price: number) => [id, name, "Normal", "-", String(buyers * price), String(visitors * 30), String(visitors), String(buyers), String(buyers), String(buyers), String(visitors), String(Math.round(visitors / 5)), "8,33%"];
const DETAIL: ShopeeSheets = {
  "Top Performing Products": [
    DH, d("1", "Vợt A", 3000, 15, 500000), ["1", "Vợt A", "Normal", "99", "7500000", "-", "-", "15", "15", "15", "-", "-", "0"],
    d("2", "Vợt B", 3000, 90, 500000), d("3", "Vợt C", 3000, 90, 500000), d("4", "Vợt D", 3000, 90, 500000), d("5", "(Quà tặng không bán) Bóng", 9000, 9, 500000)
  ],
  "Uncompetitive price": [["Item ID", "Product", "Current Price", "Uncompetitive Variations", "Product Visitors (Visit)", "Buyers (Placed Order)", "Sales (Placed Order) (VND)"], ["2", "Vợt B", "500000", "1", "3000", "90", "45.000.000"]]
};
const FLASH: ShopeeSheets = {
  "Key Metrics": [["Date Period", "Sales (Placed Order)(₫)", "Orders (Placed Order)", "Buyers (Placed Order)", "Click-Through Rate (CTR)", "Product Impression", "Product Clicks"], ["01-11-2026 - 30-11-2026", "93.200.000", "339", "297", "7,35%", "28.779", "2.114"]],
  "Metrics Trends": [["Time Period", "Sales (Placed Order)(₫)", "Orders (Placed Order)"], ["01-11-2026", "14.608.207", "48"]]
};

describe("bốn file Shopee mới", () => {
  test("nhận đúng loại theo nội dung, đọc đúng kỳ", () => {
    const kinds = [TRAFFIC, OVERVIEW, DETAIL, FLASH].map(detectShopeeShopKind);
    expect(kinds).toEqual(["shopee_traffic", "shopee_product_overview", "shopee_product_detail", "shopee_flash_sale"]);
    for (const [s, k, name] of [[TRAFFIC, kinds[0], ""], [OVERVIEW, kinds[1], ""], [DETAIL, kinds[2], "parentskudetail.20261101_20261130 (1).xlsx"], [FLASH, kinds[3], ""]] as const) {
      const r = parseShopeeShopSheets(s, k!, name);
      expect([r.periodStart, r.periodEnd]).toEqual(["2026-11-01", "2026-11-30"]);
    }
    expect(() => parseShopeeShopSheets(DETAIL, "shopee_product_detail", "khong-co-ky.xlsx")).toThrow(/kỳ/);
  });
  const rows = (s: ShopeeSheets, k: Parameters<typeof parseShopeeShopSheets>[1]) => parseShopeeShopSheets(s, k, "x.20261101_20261130.xlsx").rows;
  const full = () => buildShopeeFunnel({ shopee_traffic: rows(TRAFFIC, "shopee_traffic"), shopee_product_overview: rows(OVERVIEW, "shopee_product_overview"), shopee_product_detail: rows(DETAIL, "shopee_product_detail"), shopee_flash_sale: rows(FLASH, "shopee_flash_sale") })!;
  test("dựng phễu, bỏ dòng phân loại và hàng quà tặng", () => {
    const f = full();
    expect(f.traffic).toMatchObject({ visitors: 5000, newVisitors: 4000, bounceRate: 30.5, seconds: 50 });
    expect(f.steps).toMatchObject({ visitors: 2000, cartVisitors: 400, buyers: 40, buyersConfirmed: 32 });
    expect(f.leaks.map((x) => x.sku.name)).toEqual(["Vợt A"]);
    expect(f.leaks[0].peerConv).toBeCloseTo(3);
    expect(f.priceAlerts).toEqual([{ name: "Vợt B", price: 500000, visitors: 3000, buyers: 90, sales: 45_000_000 }]);
    expect(f.flash).toMatchObject({ sales: 93_200_000, orders: 339 });
    expect(shopeeFunnelHeadline(f)).toBe("100 khách xem sản phẩm: 20 khách thêm giỏ, 2,0 khách đặt mua");
  });
  test("thiếu file nào thì ẩn khối đó, không có file nào thì không có trang", () => {
    expect(buildShopeeFunnel({ shopee_voucher: [] })).toBeNull();
    const only = buildShopeeFunnel({ shopee_traffic: rows(TRAFFIC, "shopee_traffic") })!;
    const html = (cur: typeof only, prev: typeof only | null) => renderToStaticMarkup(React.createElement(ShopeeFunnelPage, { no: "6", title: "Phễu", cur, prev, prevLabel: "T10" }));
    expect(html(only, null)).not.toContain("Từ xem đến mua");
    expect(html(full(), full())).toContain("Shopee xếp giá kém cạnh tranh");
    for (const h of [html(only, null), html(full(), full())]) expect(h).not.toMatch(/NaN|undefined|Infinity/);
  });
});

describe("khối Khách và đơn cả shop của Dashboard", () => {
  test("cắt đúng khoảng ngày; tỷ lệ tính từ tổng, không trung bình các ngày", async () => {
    const { shopeeVisitDays, tiktokVisitDays, visitTotals } = await import("../src/lib/dashboard/shopVisitors");
    const day = (date: string, visitors: number, orders: number, card?: number) => ({ date, gmv: orders * 100, refunds: orders * 10, orders, visitors, liveLinked: 0, affiliate: 0, video: 0, card });
    const days = tiktokVisitDays([day("2026-11-01", 100, 10, 500), day("2026-11-02", 300, 6, 300), day("2026-11-03", 999, 99, 1)]);
    expect(visitTotals(days, "2026-11-01", "2026-11-02", "gmv")).toEqual({ visits: 400, orders: 16, orderRate: 0.04, orderValue: 100, lostRate: 0.1, cardShare: 0.5, newBuyerShare: null });
    expect(visitTotals(tiktokVisitDays([day("2026-11-01", 100, 10)]), "2026-11-01", "2026-11-01", "gmv")!.cardShare).toBeNull();
    expect(visitTotals(days, "2026-10-01", "2026-10-31", "gmv")).toBeNull();
    expect(shopeeVisitDays(null)).toEqual([]);
  });
});
