import { describe, expect, it } from "vitest";
import { parseAdsTrackingPaste } from "../src/lib/ads/adsTracking";
import { mergeStockHistory, parseStockHistory, readStockRows, STOCK_COLS } from "../src/lib/dataraw/stockHistory";
import { isShopeeFlash, parseShopeeFlash } from "../src/lib/dataraw/shopeeFlash";
import { adsSwitches, asLiveBasis, bigOrders, markBigOrders, flashShare, moneyDrop, buildFindings, buildStages, changePoints, headline, isLiveOnly } from "../src/lib/timeline/build";
import { SHOPEE_TIMELINE } from "../src/lib/timeline/spec";
import { cleanShopeeName, shopeeAdsDay, shopeeBounds, shopeeDays, shopeeLane, shopeePromoBars } from "../src/lib/timeline/shopee";
import { cleanPromoName, pickBars, promoBars, promoBounds, promoLane, type PromoRecord } from "../src/lib/timeline/promos";
import { productStocks, shortProduct, stockBars } from "../src/lib/timeline/stock";
import type { TimelineBar, TimelineDay } from "../src/lib/timeline/types";

// Số liệu GIẢ (repo công khai).

const promo = (p: Partial<PromoRecord>): PromoRecord => ({ pid: "1", lane: "voucher", name: "V", start: "2026-11-01", end: "2026-11-30", off: false, orders: 0, gmv: 0, ...p });
const day = (date: string, gmv: number | null, hours = 4): TimelineDay => ({ date, gmv, live: gmv, card: 0, other: 0, orders: gmv == null ? null : 5, visitors: 100, platformPct: 10, ads: null, hours, zeroHours: 0, liveGmv: gmv });
const month = (f: (n: number) => number): TimelineDay[] => Array.from({ length: 30 }, (_, i) => day(`2026-11-${String(i + 1).padStart(2, "0")}`, f(i + 1)));
const bar = (b: Partial<TimelineBar>): TimelineBar => ({ id: "x", lane: "voucher", name: "V", start: "2026-11-01", end: "2026-11-30", orders: 3, gmv: 1, ...b });

describe("khuyến mãi", () => {
  it("phân làn khi file để trống Loại: có giảm tiền là voucher, 0đ mà ra đơn là quà", () => {
    expect(promoLane("", "Túi Payday", 3, 0)).toBe("gift");
    expect(promoLane("", "Túi Payday", 3, 5000)).toBe("voucher");
    expect(promoLane("", "Quà vợt")).toBe("gift");
    expect(promoLane("", "Voucher 50K")).toBe("voucher");
    expect(promoLane("", "Flash Sale của shop", 3, 5000)).toBe("flash");
    expect(promoLane("bmsm", "Combo")).toBe("combo");
    expect(promoLane("fix price", "Daily")).toBe("price");
  });
  it("bỏ đuôi ngày giờ TikTok tự thêm; tên chỉ có số tiền thì thêm chữ Voucher", () => {
    expect(cleanPromoName("DAILY T11 18:5:40, 01/11/2026", "price")).toBe("DAILY T11");
    expect(cleanPromoName(" 27/11/2026 10:25:13", "voucher")).toBe("Voucher");
    expect(cleanPromoName("30k 11/11/2026 20:27:54", "voucher")).toBe("Voucher 30k");
    expect(cleanPromoName("4-15.11 QL LẺ", "combo")).toBe("QL LẺ");
    expect(cleanPromoName("[9-12.11] Tặng 1 chain", "gift")).toBe("Tặng 1 chain");
    expect(cleanPromoName("1-12.2026 - VC 10K", "voucher")).toBe("1-12.2026 - VC 10K");
    expect(cleanPromoName("11.11", "price")).toBe("11.11");
  });
  it("kết thúc trong giờ đầu của ngày là hết hôm trước", () => {
    expect(promoBounds("2026-11-11 21:34 - 2026-11-13 00:01")).toEqual({ start: "2026-11-11", end: "2026-11-12" });
  });
  it("đơn trong file là luỹ kế: lấy hiệu hai file", () => {
    const r = promoBars([{ month: "2026-10", promos: [promo({ start: "2026-10-05", end: "2026-12-31", orders: 40 })] }, { month: "2026-11", promos: [promo({ start: "2026-10-05", end: "2026-12-31", orders: 55 })] }], ["2026-11"]);
    expect(r.bars[0].orders).toBe(15);
    expect(r.bars[0].lifetime).toBeUndefined();
  });
  it("bị tắt và không thêm đơn trong kỳ thì không vẽ", () => {
    const p = promo({ start: "2026-09-12", off: true, orders: 40 });
    const r = promoBars([{ month: "2026-10", promos: [p] }, { month: "2026-11", promos: [p] }], ["2026-11"]);
    expect(r).toEqual({ bars: [], hiddenZero: 1 });
  });
  it("kỳ chưa có file: không ghi 0 đơn, không kết luận chạy mà không ra đơn", () => {
    const r = promoBars([{ month: "2026-11", promos: [promo({ end: "2026-12-31", orders: 40 })] }], ["2026-12"]);
    expect(r.bars[0].orders).toBeNull();
    expect(buildFindings([day("2026-12-01", null)], r.bars, [])).toEqual([]);
  });
  it("thiếu file tháng trước thì đơn là luỹ kế từ lúc bật", () => {
    const r = promoBars([{ month: "2026-11", promos: [promo({ start: "2026-10-05", orders: 55 })] }], ["2026-11"]);
    expect(r.bars[0]).toMatchObject({ orders: 55, lifetime: true });
  });
  it("cùng tên nối ngày thì gộp, giữ thanh nhiều đơn nhất và chương trình dài 0 đơn", () => {
    const f = [{ month: "2026-10", promos: [] }, { month: "2026-11", promos: [promo({ pid: "a", end: "2026-11-02", orders: 2 }), promo({ pid: "b", start: "2026-11-03", end: "2026-11-04", orders: 3 })] }];
    expect(promoBars(f, ["2026-11"]).bars).toMatchObject([{ count: 2, orders: 5, start: "2026-11-01", end: "2026-11-04" }]);
    const { shown, hidden } = pickBars([bar({ id: "a", orders: 9 }), bar({ id: "b", orders: 1 }), bar({ id: "z", orders: 0 })], 2);
    expect(shown.map((b) => b.id).sort()).toEqual(["a", "z"]);
    expect(hidden).toHaveLength(1);
  });
});

const csv = (rows: (string | number)[][]) => [[...STOCK_COLS], ...rows];
describe("tồn kho", () => {
  const file = parseStockHistory(csv([
    ["2026-11-01", "s1", "Áo A", "M", 50, 0, 0, 0], ["2026-11-05", "s1", "Áo A", "M", 0, 0, 50, 0], ["2026-11-20", "s1", "Áo A", "M", 200, 200, 0, 0], ["2026-11-30", "s1", "Áo A", "M", 180, 0, 20, 0]
  ]));
  const products = productStocks(readStockRows(file.rows));
  it("đọc kỳ, từ chối file phủ hai tháng và file lạ", () => {
    expect([file.periodStart, file.periodEnd]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(() => parseStockHistory(csv([["2026-11-30", "s", "A", "", 1, 0, 0, 0], ["2026-12-01", "s", "A", "", 1, 0, 0, 0]]))).toThrow(/hai tháng/);
    expect(() => parseStockHistory([["a", "b"]])).toThrow();
  });
  it("ghép với bản đã lưu: dòng trùng lấy bản mới, ngày cũ giữ lại", () => {
    const next = parseStockHistory(csv([["2026-11-30", "s1", "Áo A", "M", 170, 0, 30, 0]]));
    const m = mergeStockHistory(file.rows, next);
    expect(m.rows).toHaveLength(4);
    expect(m.rows[3]["Tồn cuối ngày"]).toBe(170);
    expect(m.periodStart).toBe("2026-11-01");
  });
  it("ra đúng đoạn hết hàng và ngày hàng về", () => {
    const bars = stockBars(products);
    expect(bars.find((b) => b.tone === "bad")).toMatchObject({ name: "Hết Áo A", start: "2026-11-05", end: "2026-11-19" });
    expect(bars.find((b) => b.tone === "ok")).toMatchObject({ start: "2026-11-20" });
    expect(bars.find((b) => b.tone === "bad")!.detail).toBe("Còn 50 cái hôm trước");
  });
  it("mỗi màu một listing thì tên rút gọn kèm màu", () => {
    const f = parseStockHistory(csv([["2026-11-01", "a", "Áo X | Đỏ/Đen", "M", 5, 0, 0, 0], ["2026-11-01", "b", "Áo X | Xanh/Đen", "M", 5, 0, 0, 0]]));
    expect(productStocks(readStockRows(f.rows)).map((p) => p.short).sort()).toEqual(["Áo X Xanh/Đen", "Áo X Đỏ/Đen"].sort());
  });
  it("một phân loại bán tốt hết trong khi loại kia còn", () => {
    const f = parseStockHistory(csv([
      ["2026-11-01", "a", "Vợt Y", "16mm", 9, 0, 0, 0], ["2026-11-03", "a", "Vợt Y", "16mm", 0, 0, 9, 0], ["2026-11-10", "a", "Vợt Y", "16mm", 0, 0, 0, 0],
      ["2026-11-01", "b", "Vợt Y", "14mm", 20, 0, 0, 0], ["2026-11-10", "b", "Vợt Y", "14mm", 15, 0, 5, 0]
    ]));
    expect(stockBars(productStocks(readStockRows(f.rows))).filter((b) => b.tone === "bad")).toMatchObject([{ name: "Hết Vợt Y 16mm", start: "2026-11-03", end: "2026-11-10" }]);
  });
  it("rút gọn tên listing", () => expect(shortProduct("[Mã 1] Áo thể thao cao cấp - vải thoáng")).toBe("Áo thể thao"));
});

describe("giai đoạn và nhận xét", () => {
  const days = month((n) => (n >= 9 && n <= 11 ? 100 : n >= 16 && n <= 25 ? 2 : 20));
  const camps = [bar({ lane: "camp", name: "11.11", start: "2026-11-09", end: "2026-11-11", orders: null }), bar({ lane: "camp", name: "Giữa tháng", start: "2026-11-13", end: "2026-11-15", orders: null })];
  const stages = buildStages(days, camps);
  it("phủ kín kỳ, không chồng, nhập khoảng hở một ngày vào đợt trước", () => {
    expect(stages[0].start).toBe("2026-11-01");
    expect(stages.at(-1)!.end).toBe("2026-11-30");
    expect(stages.reduce((a, s) => a + s.days, 0)).toBe(30);
    expect(stages.find((s) => s.label === "11.11")!.end).toBe("2026-11-12");
  });
  it("chương trình 0 đơn không được kể là lý do GMV giảm", () => {
    const f = buildFindings(days, [bar({ name: "Ế", start: "2026-11-08", end: "2026-11-15", orders: 0 }), bar({ name: "Chạy tốt", start: "2026-11-08", end: "2026-11-15" })], stages);
    const low = f.find((x) => x.title.includes("yếu nhất"))!;
    expect(low.body).toContain("Chạy tốt");
    expect(low.body).not.toContain("Ế");
  });
  it("tiêu đề không khẳng định khi chưa có số", () => {
    expect(headline(days, stages)).toMatch(/^Mạnh nhất/);
    const empty = [day("2026-12-01", null)];
    expect(headline(empty, buildStages(empty, []))).toContain("Chưa có số");
  });
  it("vài đơn rất lớn không biến quãng thường thành mạnh nhất; ngày campaign nhiều đơn cỡ thường vẫn được tính", () => {
    const d = month((n) => (n === 20 ? 400 : n >= 9 && n <= 11 ? 100 : 20)).map((x) => ({ ...x, orders: x.gmv === 400 ? 2 : x.gmv! / 4 }));
    const m = markBigOrders(d);
    expect(m.filter((x) => x.bigOrders).map((x) => x.date)).toEqual(["2026-11-20"]);
    expect(headline(d, buildStages(d, camps))).toMatch(/^Mạnh nhất/);
    const s = buildStages(m, camps);
    expect(s.find((x) => x.start <= "2026-11-20" && x.end >= "2026-11-20")!.gmvPerDay).toBe(20);
    expect(headline(m, s)).toMatch(/^Mạnh nhất 9–12\/11/);
    expect(buildFindings(m, [], s)[0].title).toMatch(/^1 ngày có đơn rất lớn/);
    expect(bigOrders(d, SHOPEE_TIMELINE.words)).toBeNull();
    const g = bigOrders(m, SHOPEE_TIMELINE.words, SHOPEE_TIMELINE, [{ name: "(Quà tặng không bán) Bóng", sales: 380, orders: 2 }])!;
    expect(g.title).toMatch(/doanh số là hàng quà tặng, 31% cả kỳ$/);
    expect(g.body).toContain("Nằm ở 1 ngày có đơn rất lớn: 20/11.");
    expect(g.body).not.toContain("đã hủy");
    const off = bigOrders(m.map((x) => ({ ...x, cancelled: x.bigOrders ? 390 : 0 })), SHOPEE_TIMELINE.words, SHOPEE_TIMELINE, [{ name: "Bóng", sales: 380, orders: 2 }])!;
    expect(off.body).toContain("20/11, đơn đã hủy.");
    expect(markBigOrders(d.slice(0, 5))).toEqual(d.slice(0, 5));
  });
  it("có đợt vọt lên mà không có quãng yếu thì không gọi là đều", () => {
    const d = month((n) => (n >= 9 && n <= 11 ? 60 : 20));
    expect(headline(d, buildStages(d, camps))).toMatch(/^Mạnh nhất/);
  });
  it("mốc đánh số cách nhau ít nhất hai ngày", () => {
    const p = changePoints(days, camps);
    expect(p.map((x) => x.date)).toEqual(["2026-11-09", "2026-11-13"]);
  });
});

describe("Shopee", () => {
  const ch = (block: string, source: string, sales: number, clicks = 0) => ({ t: "channelDay", date: "2026-11-01", block, source, sales, clicks });
  const stats = [
    { t: "day", date: "2026-11-01", placed: 100, orders: 4, visits: 500, clicks: 50 },
    ch("card", "Thẻ sản phẩm", 40, 30), ch("card", "Tìm kiếm", 30, 12), ch("card", "Đề xuất", 5, 8), ch("card", "Cửa hàng", 5, 6),
    ch("live", "Live", 35, 9), ch("live", "Video", 5, 1), ch("live", "Cửa hàng", 5, 2),
    ch("affiliate", "Tiếp thị liên kết", 20, 10), ch("affiliate", "Affiliate Live", 15, 7), ch("affiliate", "Affiliate Video", 5, 3), ch("video", "Video", 5, 1),
    ch("ads", "Product Ads (GMV Max-Shop)", 20), ch("ads", "Quảng cáo cửa hàng", 6), ch("ads", "Dịch Vụ Hiển Thị Live", 4)
  ];
  it("ngày: bốn kênh cộng đúng doanh số, KOL livestream tách riêng, nguồn con không cộng hai lần, Ads đứng riêng", () => {
    const [d] = shopeeDays(stats, [{ t: "day", date: "2026-11-01", cost: 5 }], "2026-11-01", "2026-11-30");
    expect(d).toEqual({
      date: "2026-11-01", gmv: 100, card: 40, live: 35, kolLive: 15, video: 10, orders: 4, visitors: 500, clicks: 50, conv: 8, voucherPct: 5, adsSales: 30,
      stacks: { clicks: { search: 12, recommend: 8, shop: 6, live: 9, kol: 10, rest: 5 }, adsSales: { product: 20, shop: 6, live: 4 } }
    });
    expect(SHOPEE_TIMELINE.segments.reduce((a, g) => a + (d[g.key] ?? 0), 0)).toBe(d.gmv);
  });
  it("chi Ads: Shop+ là phần còn lại của tổng", () => {
    expect(shopeeAdsDay({ total: 100, live: 20, product: 50, creator: null })).toEqual({ ads: 100, stacks: { ads: { product: 50, live: 20, shop: 30 } } });
    expect(shopeeAdsDay({ total: null, live: 20, product: 50, creator: null }).ads).toBe(70);
  });
  it("dán Ads Shopee: Total lớn hơn ba cột là Shop+, không cảnh báo; ngày 0đ vẫn là có số", () => {
    const text = "11\t01/11\t\t\t\t\t\t100\t20\t50\t\n11\t02/11\t\t\t\t\t\t0\t0\t0\t";
    const r = parseAdsTrackingPaste(text, 2026, "Shopee");
    expect(r.warnings).toEqual([]);
    expect(r.rows.map((x) => shopeeAdsDay(x.actual!).ads)).toEqual([100, 0]);
    expect(parseAdsTrackingPaste(text, 2026).warnings).toHaveLength(1);
    expect(parseAdsTrackingPaste("11\t01/11\t\t\t\t\t\t10\t20\t50\t", 2026, "Shopee").warnings).toHaveLength(1);
  });
  it("mốc tắt / bật Ads cần 3 ngày mỗi phía, một ngày bật lẻ không tính", () => {
    const d = month(() => 1).map((x, i) => ({ ...x, ads: i >= 18 && i <= 27 ? (i === 22 ? 50 : 0) : 100 }));
    expect(adsSwitches(d)).toEqual([{ date: "2026-11-19", on: false }]);
    expect(adsSwitches(month(() => 1))).toEqual([]);
  });
  const full = month(() => 1).map((x, i): TimelineDay => {
    const low = i >= 17 && i <= 26;
    return {
      ...x, gmv: low ? 3e6 : 20e6, card: low ? 1e6 : 15e6, live: low ? 2e6 : 5e6, kolLive: 0, video: 0, orders: low ? 3 : 20, clicks: low ? 150 : 1000, conv: 2, visitors: 9999,
      ads: low ? 0 : 1e6, adsSales: low ? 0 : 9e6, flash: 0, stacks: { ads: { product: low ? 0 : 7e5, shop: 0, live: low ? 0 : 3e5 }, adsSales: { product: low ? 0 : 9e6, shop: 0, live: 0 } }
    };
  });
  it("quãng yếu: nói kênh hụt nhiều nhất, cái đổi nhiều nhất và Ads", () => {
    const f = buildFindings(full, [], buildStages(full, [bar({ lane: "camp", start: "2026-11-28", end: "2026-11-30", orders: null })]), { nums: SHOPEE_TIMELINE.numLanes, spec: SHOPEE_TIMELINE });
    const low = f.find((x) => x.title.includes("yếu nhất"))!;
    expect(low.body).toBe("Hụt nhiều nhất ở Product card: 1,0M mỗi ngày, các ngày khác 15,0M. Lượt nhấp 150 mỗi ngày, các ngày khác 1.000. Chi Ads 0,0M mỗi ngày, các ngày khác 1,0M.");
    expect(f.find((x) => x.title.startsWith("Chi Ads gần như tắt"))).toMatchObject({ start: "2026-11-18", end: "2026-11-27" });
    expect(f.some((x) => x.title.startsWith("Bán qua Ads"))).toBe(false);
    expect(f.find((x) => x.title.startsWith("Ads livestream chi 6,0M"))!.body).toContain("Ads sản phẩm");
  });
  it("Flash Sale dưới 5% doanh số thì không nói", () => {
    expect(flashShare(full, SHOPEE_TIMELINE.words)).toBeNull();
    expect(flashShare(full.map((d) => ({ ...d, flash: 2e6 })), SHOPEE_TIMELINE.words)!.title).toMatch(/^Flash Sale của shop chiếm 14% doanh số/);
  });
  it("đọc file Flash Sale xuất từ giao diện tiếng Việt", () => {
    const head = (first: string) => [first, "Bán hàng (đặt hàng)(₫)", "Bán hàng (Đơn đặt hàng được xác nhận)(₫)", "Đơn đặt hàng (đặt hàng)", "Người mua (đặt hàng)", "Tỷ lệ click vào sản phẩm (CTR)", "Lượt xem sản phẩm", "Lượt nhấp vào sản phẩm"];
    const row = (d: string) => [d, "1.200.000", "900.000", "4", "3", "6,25%", "208", "13"];
    const sheets = { "Tổng quan": [head("Khung thời gian"), row("01-12-2026 - 25-12-2026")], "Chỉ Số": [head("Thời Gian"), row("01-12-2026")] };
    expect(isShopeeFlash(sheets)).toBe(true);
    expect(parseShopeeFlash(sheets).rows[1]).toEqual({ t: "day", date: "2026-12-01", sales: 1_200_000, confirmed: 900_000, orders: 4, buyers: 3, impressions: 208, clicks: 13 });
  });
  it("đọc file Flash Sale, chặn file hai tháng", () => {
    const head = ["Sales (Placed Order)(₫)", "Orders (Placed Order)", "Buyers (Placed Order)", "Click-Through Rate (CTR)"];
    const file = (days: string[]) => ({ "Key Metrics": [["Date Period", ...head], ["x", "3.000.000", "6", "5", "2,77%"]], "Metrics Trends": [["Time Period", ...head], ...days.map((d) => [d, "1.500.000", "3", "3", "2,77%"])] });
    expect(isShopeeFlash(file(["01-11-2026"]))).toBe(true);
    expect(isShopeeFlash({ Sheet1: [["a"]] })).toBe(false);
    const p = parseShopeeFlash(file(["02-11-2026", "01-11-2026"]));
    expect([p.periodStart, p.periodEnd]).toEqual(["2026-11-01", "2026-11-02"]);
    expect(p.rows[1]).toMatchObject({ t: "day", date: "2026-11-01", sales: 1500000, orders: 3 });
    expect(() => parseShopeeFlash(file(["30-11-2026", "01-12-2026"]))).toThrow(/nhiều tháng/);
  });
  it("đọc ngày chạy, làn và tên chương trình", () => {
    expect(shopeeBounds("21:00 28-11-2026 - 23:59 30-11-2026")).toEqual({ start: "2026-11-28", end: "2026-11-30" });
    expect(shopeeBounds("22-11-2026 - 31-12-2026")).toEqual({ start: "2026-11-22", end: "2026-12-31" });
    expect(shopeeBounds("-")).toBeNull();
    expect([shopeeLane("Chương Trình Khuyến Mãi"), shopeeLane("Combo Khuyến Mãi"), shopeeLane("Mua Kèm Deal Sốc (Mua Để Nhận Quà)"), shopeeLane("Mua Kèm Deal Sốc")]).toEqual(["price", "combo", "gift", "combo"]);
    expect(cleanShopeeName("16.11 - 24.11 | INSHOP | -20K ")).toBe("INSHOP | -20K");
    expect(cleanShopeeName("2.11-10.11| 329K |CỘT")).toBe("329K | CỘT");
  });
  const prog = (period: string, orders: number, name = "Giảm") => ({ t: "program", type: "Chương Trình Khuyến Mãi", name, period, orders, sales: orders });
  it("đơn trong file là của kỳ xuất: cộng các tháng, không trừ", () => {
    const p = "00:00 20-10-2026 - 23:59 10-11-2026";
    const files = [{ month: "2026-10", kind: "promo" as const, rows: [prog(p, 7)] }, { month: "2026-11", kind: "promo" as const, rows: [prog(p, 3)] }];
    expect(shopeePromoBars(files, ["2026-11"]).bars).toMatchObject([{ orders: 3, start: "2026-10-20", end: "2026-11-10" }]);
    expect(shopeePromoBars(files, ["2026-10", "2026-11"]).bars[0].orders).toBe(10);
  });
  it("tháng chưa có file: chương trình còn hạn vẫn hiện, không ghi 0 đơn; đã có file mà không thấy thì thôi", () => {
    const old = { month: "2026-11", kind: "promo" as const, rows: [prog("00:00 01-11-2026 - 23:59 31-12-2026", 9)] };
    expect(shopeePromoBars([old], ["2026-12"]).bars).toMatchObject([{ orders: null }]);
    expect(shopeePromoBars([old, { month: "2026-12", kind: "promo", rows: [] }], ["2026-12"]).bars).toEqual([]);
  });
  it("voucher không ghi ngày chạy không tạo mốc", () => {
    const r = shopeePromoBars([{ month: "2026-11", kind: "voucher", rows: [{ t: "voucher", name: "Tự động", period: "-", orders: 8, sales: 1 }] }], ["2026-10", "2026-11"]);
    expect(r.bars).toMatchObject([{ undated: true, start: "2026-11-01", orders: 8 }]);
    expect(changePoints(month(() => 1), [...r.bars, { ...r.bars[0], start: "2026-11-09" }])).toEqual([]);
  });
});

describe("hết số liệu giữa giai đoạn", () => {
  it("cắt giai đoạn tại ngày cuối có số", () => {
    const d = month((n) => n).map((x, i) => (i >= 20 ? { ...x, gmv: null } : x));
    const s = buildStages(d, []);
    expect(s[s.length - 1]).toMatchObject({ start: "2026-11-21", gmvPerDay: null });
    expect(s[s.length - 2].end).toBe("2026-11-20");
  });
});

describe("thiếu file khuyến mãi", () => {
  it("không kết luận 'không có chương trình nào', nói là chưa biết", () => {
    const d = month((n) => (n >= 10 && n <= 12 ? 90e6 : 10e6)), stages = buildStages(d, [bar({ lane: "camp", start: "2026-11-10", end: "2026-11-12", orders: null })]);
    expect(buildFindings(d, [], stages)[0].body).toContain("Không có chương trình");
    expect(buildFindings(d, [], stages, { noPromo: new Set(["2026-11"]) })[0].body).toContain("Chưa có file khuyến mãi");
  });
});

describe("làn tiền", () => {
  it("báo quãng Ads tụt từ 2 ngày liền, bỏ qua ngày thường sau một ngày đỉnh", () => {
    const d = month(() => 1).map((x, i) => ({ ...x, ads: i === 10 ? 500 : i === 27 || i === 28 ? 9 : 50 }));
    expect(moneyDrop(d, "ads")).toEqual({ start: "2026-11-28", end: "2026-11-29", now: 9, before: 50 });
    expect(moneyDrop(d.slice(0, 25), "ads")).toBeNull();
  });
});

describe("chưa có số cả shop", () => {
  it("đọc theo LIVE GMV và nói rõ", () => {
    const d = month((n) => (n >= 10 && n <= 12 ? 90e6 : 10e6)).map((x) => ({ ...x, gmv: null }));
    expect(isLiveOnly(d)).toBe(true);
    const b = asLiveBasis(d), stages = buildStages(b, [bar({ lane: "camp", name: "11.11", start: "2026-11-10", end: "2026-11-12", orders: null })]);
    expect(headline(b, stages, true)).toMatch(/^Livestream mạnh nhất 10–12\/11, 90,0M/);
    expect(buildFindings(b, [], stages, { liveOnly: true })[0].title).toContain("livestream bán mạnh nhất");
  });
});
