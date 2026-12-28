import { isShopeePromoDays, parsePromoDays, PROMO_DAY_COLS } from "../src/lib/dataraw/promoDays";
import { describe, expect, it } from "vitest";
import { shopeeOrderDayRows, solvePrograms, type ShopeeDayFiles } from "../src/lib/timeline/orderDaysShopee";
import { foldRows, topDay } from "../src/lib/timeline/orderDays";
import { SHOPEE_TIMELINE } from "../src/lib/timeline/spec";
import type { TimelineDay } from "../src/lib/timeline/types";

// Số liệu GIẢ (repo công khai).
const D = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"];
const p = (name: string, a: number, z: number, total: number) => ({ name, start: `2026-12-0${a}`, end: `2026-12-0${z}`, total });

describe("solvePrograms", () => {
  it("mỗi ngày một chương trình: số của loại là số của nó", () => {
    expect(solvePrograms([p("A", 1, 2, 7), p("B", 3, 5, 6)], [3, 4, 1, 0, 5], D)).toEqual([[3, 4, null, null, null], [null, null, 1, 0, 5]]);
  });
  it("chồng một ngày: trừ phần của chương trình chạy đúng một ngày", () => {
    expect(solvePrograms([p("A", 1, 5, 11), p("B", 3, 3, 4)], [2, 1, 6, 3, 3], D)).toEqual([[2, 1, 2, 3, 3], [null, null, 4, null, null]]);
  });
  it("một đơn dùng hai chương trình (tổng ngày nhỏ hơn): không trừ, để chưa có số", () => {
    const [a, b] = solvePrograms([p("A", 1, 5, 12), p("B", 3, 4, 5)], [2, 1, 6, 3, 3], D);
    expect(a).toEqual([2, 1, undefined, undefined, 3]);
    expect(b).toEqual([null, null, undefined, undefined, null]);
  });
  it("chồng nhau cả kỳ: không đoán; 0 đơn thì chắc chắn là 0", () => {
    expect(solvePrograms([p("A", 1, 3, 5), p("B", 1, 3, 4), p("C", 1, 5, 0)], [3, 0, 6, 0, 0], D)).toEqual([
      [undefined, 0, undefined, null, null], [undefined, 0, undefined, null, null], [0, 0, 0, 0, 0]
    ]);
  });
  it("không bao giờ ra số âm hay cộng quá đơn cả kỳ", () => {
    // Danh sách thiếu một chương trình: ngày của A nhiều hơn đơn cả kỳ của A.
    expect(solvePrograms([p("A", 1, 2, 3)], [5, 6, 0, 0, 0], D)[0]).toEqual([undefined, undefined, null, null, null]);
  });
});

const until = "2026-12-05", file = (rows: Record<string, unknown>[]) => [{ month: "2026-12", until, rows }];
const ch = (block: string, source: string, d: number, orders: number) => ({ t: "channelDay", block, source, date: `2026-12-0${d}`, orders, sales: orders * 1e5 });
const day = (type: string, list: number[]) => list.map((orders, i) => ({ t: "day", type, date: D[i], orders, sales: orders * 1e5, cost: type ? undefined : orders * 1e3 }));
const program = (name: string, type: string, a: string, z: string, orders: number) => ({ t: "program", name, type, period: `00:00 ${a}-12-2026 - 23:59 ${z}-12-2026`, orders });
const FILES: ShopeeDayFiles = {
  shop: file([ch("card", "Thẻ sản phẩm", 1, 3.5), ch("card", "Tìm kiếm", 1, 2), ch("live", "Live", 1, 0.5), ch("live", "Live", 2, 6), ch("affiliate", "Tiếp thị liên kết", 3, 1), ch("affiliate", "Affiliate Video", 3, 1), ch("ads", "Quảng cáo cửa hàng", 2, 2), ch("ads", "Quảng cáo GMV tối đa", 2, 3)]),
  voucher: file([...day("", [2, 3, 1, 0, 0]), { t: "voucher", name: "V DÀI", period: "01-12-2026 - 05-12-2026", type: "Voucher Toàn Shop", orders: 3 }, { t: "voucher", name: "V NGẮN", period: "01-12-2026 - 03-12-2026", type: "Voucher Sản Phẩm", orders: 3 }]),
  promo: file([
    ...day("Tất cả", [9, 9, 9, 9, 9]), ...day("Khuyến Mãi", [4, 6, 1, 0, 2]), ...day("Combo Khuyến Mãi", [1, 0, 0, 0, 0]), ...day("Mua Kèm Deal Sốc", [0, 2, 0, 0, 0]),
    program("Giá đầu tháng", "Chương Trình Khuyến Mãi", "01", "02", 10), program("Giá giữa", "Chương Trình Khuyến Mãi", "03", "05", 3), program("Mua 2 giảm", "Combo Khuyến Mãi", "01", "05", 1), program("Quà vớ", "Mua Kèm Deal Sốc (Mua Để Nhận Quà)", "02", "05", 2)
  ]),
  flash: file(D.map((date, i) => ({ t: "day", date, orders: i, sales: i * 1e5, impressions: i === 0 ? 0 : 50 }))),
  kol: file([{ d: "2026-12-02", name: "KOL Một", st: "settled", n: 2 }, { d: "2026-12-02", name: "KOL Một", st: "void", n: 1 }, { d: "2026-12-03", name: "KOL Hai", st: "invalid", n: 5 }]),
  byDay: []
};
const days = [...D, "2026-12-06"].map((date, i): TimelineDay => ({ date, gmv: 1e6, live: 1e6, card: 0, other: 0, orders: i < 5 ? [4, 6, 1, 0, 2][i] : null, visitors: 10, platformPct: 0, ads: null, hours: 0, zeroHours: 0, liveGmv: null }));
const rows = (o: Partial<ShopeeDayFiles> = {}, orders: Parameters<typeof shopeeOrderDayRows>[0]["orders"] = []) => shopeeOrderDayRows({ days, orders, files: { ...FILES, ...o } });
const get = (name: string, list = rows()) => list.find((r) => r.name === name);

describe("shopeeOrderDayRows", () => {
  it("bốn kênh lấy đúng dòng tổng của kênh, cộng lại bằng đơn cả shop; ngày chưa có file để trống", () => {
    expect(get("Đơn toàn shop")!.cells).toEqual([4, 6, 1, 0, 2, undefined]);
    expect(get("Product card")!.cells).toEqual([3.5, 0, 0, 0, 0, undefined]);
    expect(get("Livestream")!.cells.slice(0, 2)).toEqual([0.5, 6]);
    expect(get("Video và live của KOL")!.total).toBe(1);
    expect(get("Shop+")!.total).toBe(2);
    expect(get("Ads sản phẩm")!.total).toBe(3);
  });
  it("chương trình giá và combo tách được từng ngày thì không cần dòng Tất cả", () => {
    expect(get("Giá đầu tháng")!.cells).toEqual([4, 6, null, null, null, undefined]);
    expect(get("Giá giữa")!.cells).toEqual([null, null, 1, 0, 2, undefined]);
    expect(get("Mua 2 giảm")!.group).toBe("combo");
    expect(get("Quà vớ")!.group).toBe("gift");
    expect(get("Tất cả giảm giá")).toBeUndefined();
  });
  it("voucher chồng nhau: có dòng Tất cả, từng mã giữ tổng cả kỳ, ô chưa có số", () => {
    const all = get("Tất cả voucher shop")!;
    expect([all.sum, all.total, all.money![1]]).toEqual([true, 6, { sales: 3e5, cut: 3e3 }]);
    expect(get("V DÀI")).toMatchObject({ total: 3, cells: [undefined, undefined, undefined, 0, 0, undefined] });
  });
  describe("có file đơn từng ngày (0274)", () => {
    const sheet = (rows: unknown[][]) => [["Kỳ", "2026-12-01", "2026-12-05", "Shopee"], [...PROMO_DAY_COLS], ...rows];
    const v = (name: string, a: number, z: number, d: number, n: number) => ["Voucher", "MA", name, "Voucher", `10:00 0${a}-12-2026`, `23:59 0${z}-12-2026`, "", `2026-12-0${d}`, n, n * 1e5, n * 1e3];
    const list = [v("V DÀI", 1, 5, 1, 1), v("V DÀI", 1, 5, 2, 2), v("V NGẮN", 1, 3, 1, 1), v("V NGẮN", 1, 3, 2, 1), v("V NGẮN", 1, 3, 3, 1)];
    const read = (rows: unknown[][]) => rows_(file(parsePromoDays(sheet(rows), "shopee").rows));
    const rows_ = (byDay: ShopeeDayFiles["byDay"]) => rows({ byDay });
    it("voucher chồng nhau có đủ số từng ngày; ngày hai mã cùng ra đơn thì giữ dòng Tất cả", () => {
      const r = read(list);
      expect(get("V DÀI", r)!.cells).toEqual([1, 2, 0, 0, 0, undefined]);
      expect(get("V NGẮN", r)!.cells).toEqual([1, 1, 1, null, null, undefined]);
      expect(get("V DÀI", r)!.money![1]).toEqual({ sales: 2e5, cut: 2e3 });
      expect(get("Tất cả voucher shop", r)!.total).toBe(6);
    });
    it("cộng không khớp số cả kỳ của mã đó thì không dùng", () => {
      expect(get("V DÀI", read(list.slice(1)))!.cells).toEqual([undefined, undefined, undefined, 0, 0, undefined]);
    });
    it("nhận đúng file của sàn mình", () => {
      expect(isShopeePromoDays(sheet(list))).toBe(true);
      expect(() => parsePromoDays(sheet(list))).toThrow("không phải của TikTok");
      expect(() => parsePromoDays([["Kỳ", "2026-12-01", "2026-12-05"], [...PROMO_DAY_COLS], ...list], "shopee")).toThrow("không phải của Shopee");
    });
  });
  it("KOL đếm cả đơn hủy, bỏ dòng không hợp lệ", () => {
    expect(get("KOL Một")!.total).toBe(3);
    expect(get("KOL Hai")).toBeUndefined();
  });
  it("Flash Sale: ngày không ai thấy là không chạy", () => {
    expect(get("Flash Sale của shop")!.cells).toEqual([null, 1, 2, 3, 4, undefined]);
  });
  it("đơn sàn bù tiền chỉ hiện khi file đơn có đếm", () => {
    const f = { from: "2026-12-01", to: until, rows: [{ t: "total" }] };
    expect(get("Đơn được Shopee bù tiền", rows({}, [f]))).toBeUndefined();
    expect(get("Đơn được Shopee bù tiền", rows({}, [{ ...f, rows: [{ t: "plat", d: D[1], n: 4 }] }]))!.total).toBe(4);
  });
  it("thiếu file nào thì bỏ nhóm đó, không báo lỗi", () => {
    expect(shopeeOrderDayRows({ days, orders: [], files: { shop: [], voucher: [], promo: [], flash: [], kol: [], byDay: [] } })).toEqual([]);
  });
  it("ngày nhiều đơn nhất không chỉ vào dòng Tất cả hay Ads", () => {
    expect(topDay(rows(), days.map((d) => d.date))!.by!.name).not.toMatch(/Tất cả|Ads|Shop\+/);
    expect(foldRows(rows().filter((r) => r.group === "voucher"), 5).shown[0].sum).toBe(true);
  });
  it("Shopee có nút Đơn từng ngày và khai nguồn cần", () => {
    expect(SHOPEE_TIMELINE.orderDays).toContain("voucher");
    for (const k of SHOPEE_TIMELINE.orderDays!) expect(SHOPEE_TIMELINE.sources.some((s) => s.key === k)).toBe(true);
  });
});
