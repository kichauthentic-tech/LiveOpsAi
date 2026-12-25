import { describe, expect, test } from "vitest";
import { cancelReason, parseShopeeOrders } from "../src/lib/dataraw/shopeeOrders";
import { detectShopeeShopKind, parseShopeeShopSheets } from "../src/lib/dataraw/shopeeShop";
import { buildShopeeCancel, cancelIssue, cancelProducts, cancelRate, cancelSentence, oneBuyerNote, withoutHighCancel } from "../src/lib/report/shopeeCancel";

const HEAD = ["Mã đơn hàng", "Ngày đặt hàng", "Trạng Thái Đơn Hàng", "Lý do hủy", "Tên sản phẩm", "Giá ưu đãi", "Số lượng", "Người Mua", "Tên Người nhận", "Số điện thoại", "Địa chỉ nhận hàng"];
const CH = "Hủy bởi người mua  lí do là: Thay đổi đơn hàng";
let n = 0;
const line = (buyer: string, day: number, why = "", name = "Vợt A", price = 100, id = `DON${++n}`) => [id, `2026-10-${String(day).padStart(2, "0")} 10:00`, why ? "Đã hủy" : "Hoàn thành", why, name, `${price}.00`, "1", buyer, `Tên ${buyer}`, "0900000000", "1 Đường X"];
const sheets = (rows: unknown[][]) => ({ orders: [HEAD, ...rows] });
const FILE = "Order.all.20261001_20261031.xlsx";
const build = (rows: unknown[][]) => buildShopeeCancel(parseShopeeOrders(sheets(rows), FILE).rows)!;

describe("file đơn hàng Shopee", () => {
  test("không dòng nào lưu lên còn mã đơn, tài khoản, tên, số điện thoại, địa chỉ", () => {
    const s = sheets([line("khach_a", 1, CH), line("khach_b", 2), line("khach_a", 3, CH)]);
    expect(detectShopeeShopKind(s)).toBe("shopee_orders");
    const p = parseShopeeShopSheets(s, "shopee_orders", FILE);
    expect([p.periodStart, p.periodEnd]).toEqual(["2026-10-01", "2026-10-31"]);
    expect(JSON.stringify(p)).not.toMatch(/khach_|DON\d|0900000000|Đường X|Tên khach/);
  });
  test("một đơn nhiều món chỉ đếm một lần; đơn chỉ có quà tặng để ngoài", () => {
    const c = build([line("a", 1, CH, "Vợt A", 100, "X1"), line("a", 1, CH, "Áo B", 50, "X1"), line("b", 1, CH, "Quà tặng không bán", 1e8), line("c", 1)]);
    expect([c.orders, c.cancelled, c.giftOrders, c.lostSales]).toEqual([2, 1, 1, 150]);
  });
  test("huỷ rồi mua đơn khác thì không tính là mất; huỷ nhiều lần chỉ mất một đơn", () => {
    const c = build([line("a", 1, CH), line("a", 2), line("b", 1, CH, "Vợt A", 100), line("b", 2, CH, "Vợt A", 70), line("b", 3, CH, "Vợt A", 80)]);
    expect([c.cancelBuyers, c.lostBuyers, c.lostSales, c.mostByOne]).toEqual([2, 1, 80, 3]);
  });
  test("file chỉ có đơn huỷ hoặc thiếu cột thì báo lỗi", () => {
    expect(() => parseShopeeOrders(sheets([]), "Order.cancelled.20261001_20261031.xlsx")).toThrow("Tất cả");
    expect(() => build(["a", "b", "c", "d"].map((b) => line(b, 1, CH)))).toThrow("Tất cả");
    expect(() => parseShopeeOrders({ orders: [HEAD.slice(0, 5)] }, FILE)).toThrow("tiếng Việt");
  });
  test("lý do gom đúng nhóm, kể cả câu tiếng Anh Shopee lẫn vào", () => {
    const k = (x: string) => cancelReason(`Hủy bởi người mua  lí do là: ${x}`);
    expect(["Thay đổi đơn hàng", "Muốn thay đổi sản phẩm trong đơn hàng", "Muốn nhập/thay đổi mã Voucher", "Need to change delivery address", "Muốn thay đổi địa chỉ giao hàng", "Đổi ý, không muốn mua nữa", "Thủ tục thanh toán quá rắc rối", "Lý do khác"].map(k)).toEqual(["change", "change", "voucher", "address", "address", "mind", "pay", "other"]);
    expect(["Giao hàng thất bại", "Chưa được Thanh Toán", "Hết hàng", "Người bán không trả lời thắc mắc / yêu cầu của người mua"].map(k)).toEqual(["delivery", "pay", "stock", "noreply"]);
  });
});

describe("đơn huỷ trong report", () => {
  const many = build([...Array.from({ length: 6 }, (_, i) => line(`l${i}`, 1, CH)), ...Array.from({ length: 14 }, (_, i) => line(`g${i}`, 1, "", "Áo B"))]);
  test("câu, việc tháng sau và sản phẩm hay bị huỷ", () => {
    expect(cancelRate(many)).toBeCloseTo(30);
    expect(cancelSentence(many, many, "T9")).toContain("6 khách không mua lại");
    const i = cancelIssue(many)!;
    expect([i.impact, i.goal]).toEqual([600, "Đơn hủy còn 24,0%"]);
    expect(cancelProducts(many)).toEqual([{ name: "Vợt A", orders: 6, cancelled: 6, rate: 100 }]);
  });
  test("sản phẩm hay bị huỷ không nằm trong danh sách nên đẩy", () => {
    const list = [{ sku: { name: "Vợt A" } }, { sku: { name: "Áo B" } }];
    expect(withoutHighCancel(list, many)).toEqual([list[1]]);
    expect(withoutHighCancel(list, null)).toEqual(list);
  });
  test("ít khách mất thì không thành việc; một khách huỷ hàng loạt thì nói rõ", () => {
    expect(cancelIssue(build([line("a", 1, CH), line("b", 1)]))).toBeNull();
    expect(oneBuyerNote(build([...Array.from({ length: 6 }, () => line("a", 1, CH)), line("b", 1)]))).toContain("6 đơn");
    expect(oneBuyerNote(many)).toBeNull();
  });
});
