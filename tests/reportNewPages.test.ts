// Ba phân tích đưa vào Report Tháng ngày 27/12: campaign sàn + Flash Sale, nguồn khách, số bán của creator / KOL. Số giả.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
const { buildReportChanges, cutChanges, platformRows, programImpacts } = await import("../src/lib/report/monthChanges");
const { MonthChangesPage, changeSheets } = await import("../src/components/brand-workspace/report/MonthChangesPage");
const { TrafficPage } = await import("../src/components/brand-workspace/report/TrafficPage");
const { AffiliateSalesPage, affSalesSheets } = await import("../src/components/brand-workspace/report/AffiliateSales");
const { affBefore, affChannels, affTotals, reportAffMonth } = await import("../src/lib/affiliate/reportAffiliate");
const { bookFromKol, bookFromOrders, withTraffic } = await import("../src/lib/affiliate/affiliateBook");
import { setDisplayLang } from "../src/lib/displayLang";
import type { AffLine } from "../src/lib/affiliate/affiliateBook";
import type { ReportChanges } from "../src/lib/report/monthChanges";
import type { TimelineData } from "../src/lib/timeline/load";
import type { TimelineBar } from "../src/lib/timeline/types";
import type { TrafficBook } from "../src/lib/traffic/trafficBook";

afterEach(() => setDisplayLang("vi"));
const D = (n: number, m = "06") => `2026-${m}-${String(n).padStart(2, "0")}`;
const BAD = /NaN|undefined|Infinity|null/;
const VI = /[ăâđêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵ]/i;
const html = (el: React.ReactElement) => renderToStaticMarkup(el);

// ---------- campaign sàn, Flash Sale ----------

const days = Array.from({ length: 30 }, (_, i) => ({ date: D(i + 1), gmv: 1_000_000, orders: 10, visits: 100 }));
const base = (extra: Partial<ReportChanges> = {}): ReportChanges => ({ days, programs: [], stock: [], stockCover: null, camps: null, gifts: [], hasPromo: true, ...extra });
const wave = { name: "Voucher sàn 6.6", start: D(5), end: D(9), orders: 10, gmv: 500_000, products: 8 };
const old = { name: "Voucher sàn 5.5", start: D(3, "05"), end: D(6, "05"), orders: 40, gmv: 4_000_000 };
const open = { name: "Mall Sale", start: D(1), end: D(10, "07"), orders: null, gmv: null, products: 26, expired: true };
const flash = { start: D(5), end: D(6), slots: [{ date: D(5), from: "0h", to: "2h" }, { date: D(6), from: "20h", to: "22h" }], count: 2, orders: 0, gmv: 0, views: 208, clicks: 13 };
const changes = (c: ReportChanges, platform: "TikTok" | "Shopee" = "TikTok") => html(React.createElement(MonthChangesPage, { no: "5", title: "T", platform, changes: c, live: new Map(), canManage: false }));

describe("campaign sàn và Flash Sale", () => {
  test("tách đợt trong kỳ với đợt trước; % cả shop chỉ tính khi đủ ngày", () => {
    const r = platformRows(base({ platform: [open, old, wave] }));
    expect(r.now.map((x) => [x.name, x.perDay, x.share])).toEqual([["Voucher sàn 6.6", 2, 10], ["Mall Sale", null, null]]);
    expect(r.before.map((x) => [x.name, x.perDay, x.share])).toEqual([["Voucher sàn 5.5", 10, null]]);
    expect(platformRows(base()).now).toEqual([]);
  });
  test("lấy từ số của Analytics: giữ đợt trước có đơn, Flash Sale 0 đơn vẫn có", () => {
    const bar = (b: Partial<TimelineBar>): TimelineBar => ({ id: "x", lane: "platform", name: "a", start: D(1), end: D(2), orders: null, gmv: null, ...b });
    const data = {
      days: days.map((d) => ({ ...d, visitors: 1 })), gifts: [], stock: [], sellers: new Set<string>(), camps: {}, sources: { campaign: { key: "campaign", months: [{ month: "2026-06", until: D(30), importedAt: null }] } },
      platform: [bar({ ...old }), bar({ name: "cũ, không rõ đơn", start: D(1, "04"), end: D(2, "04") }), bar({ ...open, idle: true, products: 26 })],
      promos: { bars: [bar({ lane: "flash", name: "Flash Sale", start: D(5), end: D(6), orders: 0, gmv: 0, slots: flash.slots, count: 2, views: 208, clicks: 13 })], hiddenZero: 0 }
    } as unknown as TimelineData;
    const c = buildReportChanges(data, "2026-06", "X", "TikTok");
    expect(c.platform!.map((p) => [p.name, p.expired])).toEqual([["Voucher sàn 5.5", undefined], ["Mall Sale", true]]);
    expect(c.flash).toEqual([{ ...flash, daily: null }]);
    expect(buildReportChanges({ ...data, sources: {} }, "2026-06", "X", "TikTok").platform).toBeUndefined();
  });
  test("Flash Sale có bảng riêng nên không lặp ở bảng voucher; mốc chốt số cắt cả hai", () => {
    const p = { lane: "flash" as const, name: "FS", start: D(5), end: D(6), orders: 3, gmv: 1 };
    expect(programImpacts(base({ programs: [p] })).rows).toHaveLength(1);
    expect(programImpacts(base({ programs: [p], flash: [flash] })).rows).toHaveLength(0);
    const c = cutChanges(base({ platform: [old, wave], flash: [flash] }), D(4))!;
    expect([c.platform!.length, c.flash!.length]).toEqual([1, 0]);
  });
  test("vẽ đủ, tiếng Anh không sót tiếng Việt", () => {
    const c = base({ platform: [open, old, wave], flash: [flash] }), h = changes(c);
    expect(h).toContain("Voucher sàn 6.6: 10 đơn trong 5 ngày, bằng 10% doanh số toàn shop những ngày đó. Voucher sàn 5.5: 40 đơn trong 4 ngày.");
    expect(h).toContain("2 khung giờ: 0 đơn, 208 lượt xem, 13 lượt nhấp."); expect(h).toContain("đều đã hết hạn"); expect(h).not.toMatch(BAD);
    setDisplayLang("en");
    const e = changes(c, "Shopee"); expect(e).toContain("Platform voucher 6.6"); expect(e.replace(/<[^>]+>/g, " ")).not.toMatch(VI);
  });
  test("chưa có file thì không hiện khung trống", () => { expect(changes(base())).not.toContain("đăng ký với sàn"); });
  test("Excel có campaign và Flash Sale", () => { expect(changeSheets(base({ platform: [wave, old], flash: [flash] })).map((x) => [x.name, x.rows.length])).toEqual([["Voucher giam gia", 0], ["Campaign san", 2], ["Flash Sale", 1]]); });
});

// ---------- nguồn khách ----------

const src = (name: string, clicks: number, orders: number, gmv: number) => ({ name, views: clicks * 10, clicks, orders, gmv });
const traffic = (k = 1): TrafficBook => ({ from: D(1), to: D(30), days: 30, card: [src("Cửa hàng", 500 * k, 40, 4e7), src("Đề xuất", 900, 8, 1e7), src("Tìm kiếm", 300, 12, 9e6), src("Khuyến mãi", 50, 1, 1e6), src("Trang trưng bày", 40, 1, 1e6), src("Khác", 200, 9, 2e7)], live: [], gifts: 0 });
describe("trang Nguồn khách", () => {
  const page = (book: TrafficBook | null, canManage = false, platform: "TikTok" | "Shopee" = "TikTok") => html(React.createElement(TrafficPage, { no: "8", title: "T", platform, book, prev: book && traffic(2), canManage }));
  test("đủ bốn khối, tiếng Anh dịch cả tên nguồn", () => {
    const h = page(traffic()); expect(h).toContain("Cửa hàng mang về"); expect(h).not.toMatch(BAD);
    setDisplayLang("en");
    const e = page(traffic(), false, "Shopee").replace(/<[^>]+>/g, " "); expect(e).toContain("Recommendations"); expect(e).not.toMatch(VI);
  });
  test("quà tặng lẫn trong doanh số Shopee thì nói ra", () => { expect(page({ ...traffic(), gifts: 5e7 }, false, "Shopee")).toContain("50M quà tặng mà Shopee vẫn ghi giá"); });
  test("thiếu file: chỉ người trong nhà thấy lời nhắc", () => { expect(page(null, true)).toContain("Dữ Liệu Gốc"); expect(page(null)).not.toContain("Dữ Liệu Gốc"); });
});

// ---------- affiliate ----------

const line = (d: string, who: string, gmv: number, extra: Partial<AffLine> = {}): AffLine => ({ d, who, ch: "video", cid: "v", pid: "p", product: "Vợt A", st: "settled", n: 1, items: 1, gmv, est: 777, act: 777, ...extra });
const june = bookFromOrders([line(D(2), "an", 1e6), line(D(3), "an", 1e6, { st: "void" }), line(D(12), "binh", 3e6, { ch: "live", pid: "q", product: "<b>Bóng</b>" })], D(1), D(20));
const may = bookFromOrders([line(D(5, "05"), "an", 2e6), line(D(25, "05"), "chi", 9e6)], D(1, "05"), D(31, "05"));
describe("số bán của creator", () => {
  const m = reportAffMonth(june), p = reportAffMonth(may);
  test("bản chụp không mang hoa hồng", () => { expect(JSON.stringify(m)).not.toMatch(/777|est|act|paid|due/); });
  test("tổng, kênh, và tháng trước cắt ở cùng ngày", () => {
    expect(affTotals(m)).toEqual({ gmv: 5e6, orders: 3, void: 1e6, sellers: 2, clicks: null, newBuyers: null });
    expect(affChannels(m).map((c) => [c.ch, c.gmv, c.void])).toEqual([["live", 3e6, 0], ["video", 2e6, 1e6]]);
    expect(affBefore(m, p)).toEqual({ partial: true, totals: { gmv: 2e6, orders: 1, void: 0, sellers: 1, clicks: null, newBuyers: null } });
    expect(affBefore({ ...m, to: D(30) }, p)).toMatchObject({ partial: false, totals: { gmv: 11e6 } });
    expect(affBefore(m, { ...p, to: D(10, "05") })).toBeNull();
  });
  const list = [{ name: "an", views: 100, impressions: 1, clicks: 60, videos: 1, lives: 0, orders: 2, gmv: 1 }, { name: "dung", views: 900, impressions: 1, clicks: 80, videos: 1, lives: 0, orders: 0, gmv: 0 }];
  const full = reportAffMonth(withTraffic(june, list as Parameters<typeof withTraffic>[1], D(20)));
  const kolRow = (name: string, gmv: string, orders: string) => ({ "Affiliate ID": name, "Tên đối tác": name, "Doanh thu(₫)": gmv, "Sản phẩm đã bán": "1", "Đơn hàng": orders, "Lượt nhấp vào": "100", "Hoa hồng ước tính(₫)": "777", "Người mua mới": "2" });
  const kol = reportAffMonth(bookFromKol([kolRow("KOL A", "4000000", "3"), kolRow("KOL B", "0", "0")], D(1), D(20)));
  const page = (x: typeof m | null, prev: typeof m | null, platform: "TikTok" | "Shopee", canManage = false) => html(React.createElement(AffiliateSalesPage, { no: "9", title: "Affiliate", platform, m: x, prev, camps: null, canManage }));
  test("TikTok: có ngày, kênh, người có nhấp mà chưa ra đơn; tên được thoát HTML", () => {
    expect(full.idle).toEqual({ count: 1, top: [{ who: "dung", clicks: 80, views: 900 }] });
    const h = page(full, p, "TikTok");
    expect(h).toContain("Affiliate toàn shop đạt 5M, riêng binh chiếm 60%"); expect(h).toContain("1 creator có lượt nhấp nhưng chưa có đơn"); expect(h).toContain("Tháng trước cùng kỳ 2M"); expect(h).not.toContain("<b>Bóng</b>"); expect(h).not.toMatch(BAD);
  });
  test("Shopee: file tổng tháng thì không vẽ ngày, kênh, tỷ lệ hủy", () => {
    expect([kol.cells, kol.sellers, kol.clicks, kol.newBuyers]).toEqual([null, 1, 200, 4]); expect(affBefore(kol, kol)).toBeNull();
    const h = page(kol, null, "Shopee"); expect(h).toContain("KOL A"); expect(h).not.toMatch(/Huỷ|theo ngày|qua đâu/); expect(h).not.toMatch(BAD);
  });
  test("tháng chưa ai bán được, thiếu file, tiếng Anh", () => {
    expect(page(reportAffMonth(bookFromOrders([line(D(2), "an", 0, { n: 0 })], D(1), D(20))), null, "TikTok")).not.toMatch(BAD);
    expect(page(null, null, "Shopee", true)).toContain("Dữ Liệu Gốc"); expect(page(null, null, "Shopee")).not.toContain("Dữ Liệu Gốc");
    expect(affSalesSheets(full).map((x) => x.rows.length)).toEqual([2, 2]);
    setDisplayLang("en"); expect(page({ ...full, products: [] }, p, "TikTok").replace(/<[^>]+>/g, " ")).not.toMatch(VI); expect(page(kol, null, "Shopee").replace(/<[^>]+>/g, " ")).not.toMatch(VI);
  });
});
