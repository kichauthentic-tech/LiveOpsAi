import { describe, expect, it } from "vitest";
import { parsePromoDays, PROMO_DAY_COLS, readPromoDays } from "../src/lib/dataraw/promoDays";
import { parseTikTokOrders } from "../src/lib/orders/orderFile";
import { foldRows, orderDayRows, promoRowName, shareOfDay, topDay, type OrderDaysInput } from "../src/lib/timeline/orderDays";
import { TIKTOK_TIMELINE, SHOPEE_TIMELINE } from "../src/lib/timeline/spec";
import type { TimelineDay } from "../src/lib/timeline/types";

// Số liệu GIẢ (repo công khai).
const p = (id: string, name: string, a: string, z: string, d: string, n: number, o: { type?: string; status?: string; cut?: number } = {}) =>
  ["Khuyến mãi", id, name, o.type ?? "", a, z, o.status ?? "Đang diễn ra", d, n, n * 1e5, o.cut ?? 0];
const f = (d: string, n: number) => ["Flash Sale TikTok", "", "Flash Sale của TikTok", "", "2026-12-01", "2026-12-06", "", d, n, n * 1e5, ""];
const file = (rows: unknown[][], from = "2026-12-01", to = "2026-12-06") => [["\uFEFFKỳ", from, to], [...PROMO_DAY_COLS], ...rows];
const FLASH = ["01", "02", "03", "04", "05", "06"].map((d, i) => f(`2026-12-${d}`, i));
const ROWS = [
  p("1", "GIẢM 15K T12", "2026-12-02 09:00", "2027-01-02 23:59", "2026-12-02", 4, { cut: 60000 }), p("1", "GIẢM 15K T12", "2026-12-02 09:00", "2027-01-02 23:59", "2026-12-05", 9, { cut: 135000 }),
  p("2", "VOUCHER CŨ", "2026-11-20 09:00", "2027-01-02 23:59", "2026-12-02", 3, { status: "Đã vô hiệu hoá", cut: 45000 }),
  p("3", "(LIVE 3/12) Quà tặng miễn phí (10:00 - 22:00)", "2026-12-03 10:00", "2026-12-03 21:59", "2026-12-03", 2), p("4", "(LIVE 5/12) Quà tặng miễn phí (18:00 - 00:00)", "2026-12-05 18:00", "2026-12-06 00:00", "2026-12-05", 1),
  p("5", "Flash Sale của shop 04/12/2026 20:10:43", "2026-12-04 20:11", "2026-12-04 21:11", "2026-12-04", 5, { cut: 1000 }), p("6", "Flash Sale 16-19", "2026-12-04 16:00", "2026-12-04 19:00", "2026-12-04", 1, { cut: 1000 }),
  p("7", "TẮT LÂU RỒI", "2026-06-05 15:49", "2026-12-04 17:47", "", 0, { status: "Đã vô hiệu hoá" }), p("8", "CHẠY MÀ Ế", "2026-12-01 00:00", "2026-12-31 23:59", "", 0),
  ...FLASH
];
const days = Array.from({ length: 8 }, (_, i): TimelineDay => ({ date: `2026-12-0${i + 1}`, gmv: 1e6, live: 1e6, card: 0, other: 0, orders: 10, visitors: 10, platformPct: 0, ads: null, hours: 0, zeroHours: 0, liveGmv: null }));
const cell = (d: string, n: number, ch: string, who = "") => ({ t: "cell", d: `2026-12-0${d}`, h: 9, ch, who, n });
const input = (o: Partial<OrderDaysInput> = {}): OrderDaysInput => ({
  days, handles: ["@ShopMinh"], ads: [],
  promos: [{ month: "2026-12", until: "2026-12-06", rows: readPromoDays(parsePromoDays(file(ROWS)).rows) }],
  orders: [{ from: "2026-12-01", to: "2026-12-06", rows: [cell("1", 3, "live", "shopminh"), cell("5", 6, "live", "shopminh"), cell("5", 8, "video", "ban_giỏi"), cell("5", 1, "video", "*"), cell("5", 3, "card"), { t: "creator", name: "shopminh", n: 9, live: 9 }] }],
  ...o
});
const get = (name: string, o?: Partial<OrderDaysInput>) => orderDayRows(input(o)).find((r) => r.name === name);

describe("file đơn từng ngày", () => {
  it("đọc kỳ, từ chối file lạ, file hai tháng, file thiếu Flash Sale của TikTok", () => {
    const x = parsePromoDays(file(ROWS));
    expect([x.periodStart, x.periodEnd, x.rows.length]).toEqual(["2026-12-01", "2026-12-06", ROWS.length]);
    expect(() => parsePromoDays([["a"]])).toThrow(/khuôn/);
    expect(() => parsePromoDays(file(ROWS, "2026-11-01"))).toThrow(/đúng một tháng/);
    expect(() => parsePromoDays(file(ROWS.slice(0, 3)))).toThrow(/Flash Sale/);
  });
});

describe("đơn từng ngày", () => {
  it("phân biệt không chạy, chạy mà 0 đơn, chưa có số", () => {
    expect(get("GIẢM 15K T12")!.cells).toEqual([null, 4, 0, 0, 9, 0, undefined, undefined]);
    expect(get("CHẠY MÀ Ế")!.cells.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0]);
  });
  it("bị tắt giữa chừng: chỉ chắc còn chạy tới ngày cuối có đơn; tắt từ trước kỳ thì bỏ", () => {
    expect(get("VOUCHER CŨ")!.cells.slice(0, 6)).toEqual([0, 3, null, null, null, null]);
    expect(get("TẮT LÂU RỒI")).toBeUndefined();
  });
  it("các lần cùng chương trình vào một dòng, Flash Sale của shop một dòng", () => {
    expect(get("Quà tặng miễn phí")).toMatchObject({ group: "gift", total: 3 });
    expect(get("Flash Sale của shop")).toMatchObject({ group: "flash", total: 6 });
    expect(promoRowName("(24/12 18:00) ION KIỀM MUA 2 TẶNG 1", "gift")).toBe("ION KIỀM MUA 2 TẶNG 1");
    expect(promoRowName("(HOT) Quà", "gift")).toBe("(HOT) Quà");
  });
  it("giữ doanh số và tiền giảm của ngày; Flash Sale của TikTok đếm theo món", () => {
    expect(get("GIẢM 15K T12")!.money![4]).toEqual({ sales: 9e5, cut: 135000 });
    expect(get("Flash Sale của TikTok")).toMatchObject({ group: "platform", perItem: true, total: 15 });
  });
  it("kênh cộng lại đúng bằng đơn khách đặt; tài khoản shop không phải creator", () => {
    const rows = orderDayRows(input()), all = rows.find((r) => r.group === "all")!;
    expect(all.cells).toEqual([3, 0, 0, 0, 18, 0, undefined, undefined]);
    expect(rows.filter((r) => r.group === "channel").reduce((a, r) => a + r.total, 0)).toBe(all.total);
    expect(rows.filter((r) => r.group === "creator").map((r) => [r.name, r.total])).toEqual([["ban_giỏi", 8], ["Các creator khác", 1]]);
    expect(shareOfDay(rows.find((r) => r.name === "Livestream")!, all, 4)).toBeCloseTo(33.3, 1);
    expect(shareOfDay(rows.find((r) => r.perItem)!, all, 4)).toBeNull();
    expect(topDay(rows, days.map((d) => d.date))).toEqual({ date: "2026-12-05", orders: 18, by: { name: "Video", n: 9 } });
  });
  it("đơn sàn bù tiền: file cũ chưa đếm thì không có dòng, không ghi 0", () => {
    expect(get("Đơn được TikTok bù tiền")).toBeUndefined();
    const orders = input().orders.map((o) => ({ ...o, rows: [...o.rows, { t: "plat", d: "2026-12-05", n: 7 }] }));
    expect(get("Đơn được TikTok bù tiền", { orders })!.total).toBe(7);
  });
  it("Ads: ngày chưa có file là chưa có số", () => {
    const part = (orders: number) => ({ cost: 1, orders, revenue: 5 });
    const ads = [{ date: "2026-12-01", ...part(5), live: part(2), product: part(3) }];
    expect(get("LIVE GMV Max", { ads })!.cells.slice(0, 2)).toEqual([2, undefined]);
  });
  it("chưa có file đơn thì lấy đơn của Shop Analytics; chưa có gì thì không có dòng", () => {
    expect(get("Đơn toàn shop", { orders: [] })!.total).toBe(80);
    expect(orderDayRows(input({ orders: [], promos: [], days: days.map((d) => ({ ...d, orders: null })) }))).toEqual([]);
  });
  it("gập dòng ít đơn và dòng không ra đơn", () => {
    const v = orderDayRows(input()).filter((r) => r.group === "voucher"), x = foldRows(v, 1);
    expect([x.shown.map((r) => r.name), x.folded.map((r) => r.name)]).toEqual([["GIẢM 15K T12"], ["VOUCHER CŨ", "CHẠY MÀ Ế"]]);
  });
  it("hai sàn đều có nút Đơn từng ngày", () => {
    expect([!!TIKTOK_TIMELINE.orderDays, !!SHOPEE_TIMELINE.orderDays]).toEqual([true, true]);
  });
});

describe("file đơn hàng", () => {
  it("đếm đơn được sàn bù tiền theo ngày, không kèm khách", () => {
    const head = ["Order ID", "Order Status", "Product Name", "SKU Subtotal Before Discount", "SKU Platform Discount", "SKU Subtotal After Discount", "Order Amount", "Created Time", "Cancel Reason", "Buyer Username"];
    const o = (id: string, plat: number) => [id, "Đã hoàn tất", "Hàng", "100000", String(plat), "90000", "90000", "05/12/2026 09:00:00", "", `khach${id}`];
    const rows = parseTikTokOrders([head, o("1", 5000), o("2", 0), o("3", 9000)]).rows;
    expect(rows.filter((r) => r.t === "plat")).toEqual([{ t: "plat", d: "2026-12-05", n: 2 }]);
  });
});
