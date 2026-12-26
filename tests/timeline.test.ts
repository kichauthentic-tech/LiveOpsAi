import { describe, expect, it } from "vitest";
import { mergeStockHistory, parseStockHistory, readStockRows, STOCK_COLS } from "../src/lib/dataraw/stockHistory";
import { buildFindings, buildStages, changePoints, headline, productTable } from "../src/lib/timeline/build";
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
  it("bảng hàng theo giai đoạn đánh dấu lúc hết", () => {
    const days = month(() => 10);
    const stages = buildStages(days, [bar({ lane: "camp", name: "11.11", start: "2026-11-09", end: "2026-11-11" })]);
    expect(productTable(products, stages)[0]).toMatchObject({ sold: 70, stockEnd: 180, stageSold: [50, 0, 20], stageOut: [false, true, false] });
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
  it("có đợt vọt lên mà không có quãng yếu thì không gọi là đều", () => {
    const d = month((n) => (n >= 9 && n <= 11 ? 60 : 20));
    expect(headline(d, buildStages(d, camps))).toMatch(/^Mạnh nhất/);
  });
  it("mốc đánh số cách nhau ít nhất hai ngày", () => {
    const p = changePoints(days, camps);
    expect(p.map((x) => x.date)).toEqual(["2026-11-09", "2026-11-13"]);
  });
});
