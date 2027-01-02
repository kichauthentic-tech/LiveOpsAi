// Report Shopee whole shop (bản 7): phần cả shop của bản chụp + 3 trang mới + các khối gắn vào trang cũ. Mẫu = 5 file Franklin T10.
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as XLSX from "xlsx";
import { describe, expect, test, vi } from "vitest";

import type { ShopeeShopKind, ShopeeSheets } from "../src/lib/dataraw/shopeeShop";
import type { ShopeeShopSnapshot } from "../src/lib/report/shopeeShopReport";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const { buildShopeeSnapshot } = await import("../src/lib/report/shopeeSnapshot");
const S = await import("../src/lib/dataraw/shopeeShop");
const R = await import("../src/lib/report/shopeeShopReport");
const { ShopeeMonthlyReportTabs } = await import("../src/components/brand-workspace/ShopeeMonthlyReportTabs");
const { ToastProvider } = await import("../src/hooks/useToast");

const dir = new URL("./fixtures/shopee-shop/", import.meta.url);
const FILES: Record<ShopeeShopKind, string> = {
  shopee_shop_stats: "franklin-t10-shop-stats.xlsx",
  shopee_voucher: "franklin-t10-voucher.xlsx",
  shopee_discount: "franklin-t10-discount.xlsx",
  shopee_composition: "franklin-t10-composition.xlsx",
  shopee_shop_products: "producttraffic_Product_Card.20261001_20261030.xlsx"
};
const sheetsOf = (f: string): ShopeeSheets => {
  const wb = XLSX.read(readFileSync(new URL(f, dir)), { type: "buffer" });
  return Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: null })]));
};
const rowsOf = (partial?: ShopeeShopKind[]) =>
  Object.fromEntries((Object.keys(FILES) as ShopeeShopKind[]).filter((k) => !partial || partial.includes(k)).map((k) => [k, S.parseShopeeShopSheets(sheetsOf(FILES[k]), k, FILES[k]).rows]));
const PERIOD = { start: "2026-10-01", end: "2026-10-30" };
const full = R.buildShopeeShopSnapshot(rowsOf(), PERIOD)!;

const snap = (shop: ShopeeShopSnapshot | null, shopPrev: ShopeeShopSnapshot | null = null) =>
  buildShopeeSnapshot({
    brandId: "franklin", month: "2026-10", sessions: [], streams: [], days: [], products: [], overview: null,
    files: { live: false, daily: false, products: false, overview: false }, prev: null, stamps: [], shop, shopPrev
  });
/** Report phát hành trước flow 7 trang: vẫn mở bằng bố cục cũ. */
const OLD = { status: "published", publishedAt: "2026-12-01T00:00:00Z" };
const render = (s: ReturnType<typeof snap>, canManage = true, report: typeof OLD | null = null) =>
  renderToStaticMarkup(
    React.createElement(ToastProvider, null, React.createElement(ShopeeMonthlyReportTabs, { brandId: "franklin", brandName: "Franklin", month: "2026-10", snapshot: s, report, canManage, onReportChange: () => {}, liveSessions: [], scope: { ads: true, affiliate: false, inhouseLive: false }, showAll: true } as never))
  );

describe("phần cả shop của bản chụp", () => {
  test("số khớp file: Total, kênh, ngày, khuyến mãi, người mua, sản phẩm", () => {
    expect(full.placed).toBe(1193913200);
    expect(full.throughDay).toBe(30);
    expect(full.days).toHaveLength(30);
    expect(full.channels).toMatchObject({ live: 64544176, affiliate: 63392644 });
    expect(full.discount!.types.find((t) => t.type === "Tất cả")!.sales).toBe(923645964);
    expect(full.voucher).toMatchObject({ sales: 626245100, cost: 12081228 });
    expect(full.buyerMix!.groups.find((g) => g.name === "new")!.buyers).toBe(171);
    expect(full.products![0]).toMatchObject({ sales: 657400000, gift: true });
    expect(full).toMatchObject({ buyers: 189, newBuyers: 171, oldBuyers: 18, visits: 42616, cancelOrders: 64 });
    expect(full.files.shopee_voucher).toBe(true);
  });
  test("tách kênh tới hết ngày: 4 kênh cộng đúng Total, LIVE theo ngày khớp tổng", () => {
    const c = R.shopeeShopSplitThrough(full, 30);
    expect(c.shopGmv).toBe(1193913200);
    expect(c.liveLinked).toBe(64544176);
    expect(c.liveLinked + c.affiliate + c.video + c.card).toBeLessThanOrEqual(c.shopGmv + 1);
    expect(R.shopeeShopSplitThrough(full, 9).shopGmv).toBeLessThan(c.shopGmv);
  });
  test("ngày doanh số nhảy: 6 ngày trên 100M chiếm khoảng 63%", () => {
    const sp = R.shopeeShopSpikeDays(full);
    expect(sp.days.length).toBeGreaterThanOrEqual(6);
    expect(sp.share).toBeGreaterThan(0.5);
  });
  test("không có Shop Stats ⇒ không có phần cả shop", () => {
    expect(R.buildShopeeShopSnapshot(rowsOf(["shopee_voucher"]), PERIOD)).toBeNull();
  });
  test("thiếu vài file vẫn dựng, file thiếu là null", () => {
    const part = R.buildShopeeShopSnapshot(rowsOf(["shopee_shop_stats"]), PERIOD)!;
    expect(part.voucher).toBeNull();
    expect(part.buyerMix).toBeNull();
    expect(part.products).toBeNull();
  });
});

describe("so sánh 3 tháng gần nhất", () => {
  const m9 = R.shopeeShopMonthOf(full, "2026-09");
  const m8 = { ...m9, month: "2026-08" };
  test("chuỗi 3 tháng cũ → mới, tháng này ở cuối; < 2 tháng thì rỗng", () => {
    const t = R.shopeeShopTrend(full, "2026-10", [m9, m8]);
    expect(t.map((x) => x.month)).toEqual(["2026-08", "2026-09", "2026-10"]);
    expect(R.shopeeShopTrend(full, "2026-10", [])).toEqual([]);
    expect(R.shopeeShopTrend(null, "2026-10", [m9])).toEqual([]);
  });
  test("chỉ giữ tối đa 2 tháng trước, bỏ tháng không trước tháng này", () => {
    const t = R.shopeeShopTrend(full, "2026-10", [{ ...m9, month: "2026-07" }, m8, m9, { ...m9, month: "2026-11" }]);
    expect(t.map((x) => x.month)).toEqual(["2026-08", "2026-09", "2026-10"]);
  });
  test("cùng kỳ: tổng tới ngày d khớp tổng ngày", () => {
    expect(R.shopeeShopMonthThrough(m9, 30).placed).toBe(full.placed);
    expect(R.shopeeShopMonthThrough(m9, 10).placed).toBeLessThan(full.placed);
    expect(m9.voucherSales).toBe(626245100);
  });
  test("report có 5 khối so sánh 3 tháng khi có lịch sử", () => {
    const html = render(snap(full));
    expect(html).not.toContain("Tăng trưởng 3 tháng gần nhất");
    const withHist = buildShopeeSnapshot({ brandId: "franklin", month: "2026-10", sessions: [], streams: [], days: [], products: [], overview: null, files: { live: false, daily: false, products: false, overview: false }, prev: null, stamps: [], shop: full, shopPrev: null, shopHistory: [m8, m9] });
    const h2 = renderToStaticMarkup(React.createElement(ToastProvider, null, React.createElement(ShopeeMonthlyReportTabs, { brandId: "franklin", brandName: "Franklin", month: "2026-10", snapshot: withHist, report: OLD, canManage: true, onReportChange: () => {}, liveSessions: [], scope: { ads: true, affiliate: false, inhouseLive: false }, showAll: true } as never)));
    for (const t of ["Tăng trưởng 3 tháng gần nhất", "Khách hàng 3 tháng", "Cơ cấu nguồn doanh số 3 tháng", "Khuyến mãi và Voucher 3 tháng"]) expect(h2).toContain(t);
    expect(h2).not.toMatch(/NaN|undefined|Infinity|\[object/);
    // Flow mới: doanh số 3 tháng chỉ còn ở bảng kênh của trang Kết quả.
    const h3 = render(withHist);
    for (const t of ["Tăng trưởng 3 tháng gần nhất", "Cơ cấu nguồn doanh số 3 tháng", "Tổng doanh số mỗi ngày"]) expect(h3).not.toContain(t);
    for (const t of ["Khách hàng 3 tháng", "Khuyến mãi và Voucher 3 tháng", "theo nguồn doanh số"]) expect(h3).toContain(t);
  });
});

describe("report Shopee có phần cả shop", () => {
  test("đủ 5 file: 3 trang mới có số, hàng quà tặng được tách riêng", () => {
    const html = render(snap(full));
    expect(html).not.toMatch(/NaN|undefined|Infinity|\[object/);
    expect(html).toMatch(/id="mr-customers"[^]*?Khách hàng/);
    expect(html).toContain("Khuyến mãi &amp; voucher");
    expect(html).toContain("1,19B");
    expect(html).toContain("Bối cảnh toàn shop");
    expect(html).toContain("Đã loại khỏi xếp hạng");
    expect(html).toContain("Nguồn lưu lượng của từng nguồn doanh số");
    expect(html).toContain("Livestream của người bán");
    expect(html).toContain("Tổng doanh số");
    expect(html).not.toMatch(/Total GMV|Seller LIVE|Product card|1~2\.997e/);
  });
  test("report phát hành trước 28/12 giữ bố cục cũ: Tổng quan, Tăng trưởng, Kênh bán trước Key Metrics", () => {
    const html = render(snap(full), true, OLD);
    const at = (id: string) => html.indexOf(`id="mr-${id}"`);
    expect(at("summary")).toBeLessThan(at("growth"));
    expect(at("growth")).toBeLessThan(at("channels"));
    expect(at("channels")).toBeLessThan(at("keymetrics"));
    expect(at("promo")).toBeLessThan(at("products"));
    expect(at("products")).toBeLessThan(at("ads"));
    expect(html).toContain("Tăng trưởng &amp; khách hàng");
  });
  test("flow mới: Key Metrics là trang 3, gồm cả phần Nguyên nhân (30/12); mỗi trang đúng một đầu trang; bản nháp và report phát hành sau đều dùng", () => {
    for (const r of [null, { status: "published", publishedAt: "2026-12-30T00:00:00Z" }, { status: "draft", publishedAt: "2026-12-01T00:00:00Z" }]) {
      const html = render(snap(full), true, r as never);
      const pages = html.split("<section ").slice(1);
      expect(pages.map((x) => /id="mr-(\w+)"/.exec(x)![1])).toEqual(["summary", "changes", "keymetrics", "people", "slots", "products", "customers", "ads", "next"]);
      for (const x of pages) expect(x.match(/class="pt"/g)).toHaveLength(1);
      expect(pages[2]).toContain("3 · Key Metrics");
      expect(pages[2]).toContain("Nguyên nhân doanh số live tăng, giảm");
    }
  });
  test("chưa có file cả shop: vẫn đủ trang, ops thấy cần tải file nào, brand không thấy lời nhắc", () => {
    const ops = render(snap(null));
    expect(ops).not.toMatch(/NaN|undefined|Infinity|\[object/);
    expect(ops).toContain("File toàn shop");
    expect(render(snap(null), false)).not.toContain("File toàn shop");
  });
  test("so với tháng trước cùng ngày khi có bản chụp tháng trước", () => {
    const html = render(snap(full, full));
    expect(html).not.toMatch(/NaN|undefined|Infinity|\[object/);
    expect(html).not.toContain("chưa có file toàn shop nên chưa so");
  });
});

describe("quà tặng Shopee ghi giá", () => {
  const raw = rowsOf()["shopee_shop_stats"];
  const gift = raw.filter((r) => r.t === "gift").reduce((a, r) => a + Number(r.sales), 0);
  const cut = R.buildShopeeShopSnapshot({ ...rowsOf(), shopee_shop_stats: R.withoutGiftSales(raw) }, PERIOD)!;
  test("trừ đúng số khỏi tổng, theo ngày và Thẻ sản phẩm; kênh khác giữ nguyên", () => {
    expect(gift).toBeGreaterThan(0);
    expect(cut.placed).toBeCloseTo(full.placed - gift, 0);
    expect(cut.confirmed).toBeLessThan(full.confirmed);
    expect(cut.gift).toMatchObject({ sales: gift });
    const a = R.shopeeShopSourcesThrough(full, 31), b = R.shopeeShopSourcesThrough(cut, 31);
    expect(b.card).toBeCloseTo(a.card - gift, 0);
    expect([b.live, b.video, b.affiliate]).toEqual([a.live, a.video, a.affiliate]);
    expect(cut.channels!.total).toBeCloseTo(full.channels!.total - gift, 0);
    expect(cut.days.every((d) => d.placed >= 0 && d.card >= 0)).toBe(true);
  });
  test("report nói đã trừ bao nhiêu ở Tổng quan và Kênh bán, không trừ hai lần", () => {
    const html = render(snap(cut));
    expect(html).toMatch(/đã trừ [\d,]+[MB] quà tặng/);
    expect(html).toContain("quà tặng khỏi Thẻ sản phẩm");
    // Chỉ nhắc ROAS có thể thấp hơn khi file không có doanh số Ads theo ngày để kiểm.
    expect(html).not.toContain("ROAS thực tế có thể thấp hơn");
    expect(render(snap({ ...cut, gift: { sales: gift } }))).toContain("ROAS thực tế có thể thấp hơn");
    expect(html).not.toMatch(/NaN|undefined|Infinity|\[object/);
    const once = R.withoutGiftSales(raw);
    expect(R.withoutGiftSales(once)).toBe(once);
  });
  test("ngày Ads ghi nhiều hơn doanh số thật của shop: trừ quà tặng khỏi Ads, đúng loại Ads và đúng dòng sản phẩm", () => {
    const day = (d: string, placed: number, cancelSales: number, ads: number) => [
      { t: "day", date: d, placed, confirmed: placed, cancelSales },
      { t: "channelDay", block: "card", source: "Thẻ sản phẩm", date: d, sales: placed },
      { t: "channelDay", block: "ads", source: "Quảng cáo GMV tối đa tự động", date: d, sales: ads },
      { t: "channelDay", block: "ads", source: "Quảng cáo cửa hàng", date: d, sales: 5 }
    ];
    const rows = [
      { t: "total", placed: 420 }, { t: "gift", sales: 200 }, { t: "channelTotal", basis: "placed", card: 420, total: 420, ads: 160 },
      { t: "source", basis: "placed", block: "ads", source: "Quảng cáo GMV tối đa tự động", sales: 150, cost: 10, roas: 15 },
      ...day("2026-06-01", 120, 100, 104), ...day("2026-06-02", 300, 100, 46)
    ];
    const out = R.withoutGiftSales(rows);
    expect(out.filter((r) => r.t === "channelDay" && r.block === "ads").map((r) => r.sales)).toEqual([4, 5, 46, 5]);
    expect(out.find((r) => r.t === "source")).toMatchObject({ sales: 50, roas: 5 });
    expect(out.find((r) => r.t === "channelTotal")).toMatchObject({ ads: 60, total: 220 });
    const ad = (gmv: number, gmvDirect: number) => ({ gmv, gmvDirect, expense: 5 });
    const group = (xs: ReturnType<typeof ad>[]) => ({ rows: xs, gmv: xs.reduce((a, x) => a + x.gmv, 0), gmvDirect: 0, expense: 10, conversions: 0, views: 0, clicks: 0 });
    const suite = { live: null, shop: group([ad(10, 0)]), product: group([ad(40, 30), ad(110, 2)]) } as unknown as Parameters<typeof R.withoutGiftAds>[0];
    const ads = R.withoutGiftAds(suite, out);
    expect(ads.product!.rows.map((r) => r.gmv)).toEqual([40, 10]);
    expect([ads.product!.gmv, ads.shop!.gmv, ads.giftSales]).toEqual([50, 10, 100]);
    expect(R.withoutGiftAds(suite, rows)).toBe(suite);
  });
  test("bảng khoảng giá: file còn lẫn quà thì ẩn và nói đúng lý do, file đã loại quà thì hiện", () => {
    const comp = rowsOf(["shopee_composition"]).shopee_composition as { t: string; basis: string; sales: number }[];
    const stats = R.withoutGiftSales(raw);
    const mixed = R.buildShopeeShopSnapshot({ shopee_shop_stats: stats, shopee_composition: comp }, PERIOD)!;
    expect(mixed.buyerMix!.prices).toEqual([]);
    expect(render(snap(mixed))).not.toContain("Chưa có file Thành phần doanh số");
    const last = comp.filter((r) => r.t === "price" && r.basis === "placed").at(-1)!;
    const clean = comp.map((r) => (r === last ? { ...r, sales: r.sales - gift } : r));
    const cleaned = R.buildShopeeShopSnapshot({ shopee_shop_stats: stats, shopee_composition: clean }, PERIOD)!;
    expect(cleaned.buyerMix!.prices).toHaveLength(4);
    expect(cleaned.buyerMix!.groups).toEqual([]);
  });
  test("gán vào ngày hủy nhiều nhất; không đủ doanh số hủy thì giữ nguyên", () => {
    const day = (d: string, placed: number, cancelSales: number) => [{ t: "day", date: d, placed, confirmed: placed, cancelSales }, { t: "channelDay", block: "card", source: "Thẻ sản phẩm", date: d, sales: placed }];
    const rows = [{ t: "total", placed: 260 }, { t: "gift", sales: 100 }, ...day("2026-06-01", 60, 20), ...day("2026-06-02", 200, 105)];
    expect(R.withoutGiftSales(rows).filter((r) => r.t === "day").map((r) => r.placed)).toEqual([60, 100]);
    const few = [{ t: "total", placed: 260 }, { t: "gift", sales: 100 }, ...day("2026-06-01", 260, 20)];
    expect(R.withoutGiftSales(few)).toBe(few);
    expect(R.withoutGiftSales(raw.filter((r) => r.t !== "gift")).find((r) => r.t === "total")!.giftSales).toBeUndefined();
  });
});
