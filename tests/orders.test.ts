import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LiveSession } from "../src/types";
import { cancelWhy, isShopeeOrderFile, parseShopeeOrders, parseTikTokOrders, parseTikTokSettlement } from "../src/lib/orders/orderFile";
import { allHours, cancelView, hoursByChannel, liveEffect, liveMinutes, mergeBooks, ordersPerLiveHour, peakOf, priceAll, priceByChannel, readOrderBook, weekGrid, type OrderBook } from "../src/lib/orders/orderView";
const { OrderPanels, orderKpis, orderSheets } = await import("../src/components/brand-workspace/orders/OrderPanels");

// Mọi khách, mã đơn, số điện thoại dưới đây là số bịa.
const TT_HEAD = ["Order ID", "Order Status", "Cancelation/Return Type", "Product Name", "SKU Subtotal Before Discount", "SKU Platform Discount", "SKU Subtotal After Discount", "Shipping Fee After Discount", "Payment platform discount", "Order Amount", "Created Time", "Shipped Time", "Cancelled Time", "Cancel By", "Cancel Reason", "Payment Method", "Order Channel", "Creator Handle", "Buyer Username", "Phone #", "Detail Address"];
type T = Partial<Record<(typeof TT_HEAD)[number], string>>;
let seq = 0;
const tt = (o: T): string[] => {
  const v: T = { "Order ID": `57900${++seq}`, "Order Status": "Đã hoàn tất", "Product Name": "Vợt A", "SKU Subtotal Before Discount": "1000000", "SKU Platform Discount": "100000", "SKU Subtotal After Discount": "700000", "Order Amount": "700000", "Created Time": "05/12/2026 21:10:00\t", "Order Channel": "LIVE", "Creator Handle": "shop_vn", "Payment Method": "Thanh toán khi giao hàng", "Buyer Username": "khachbimat", "Phone #": "(+84)0900000001", "Detail Address": "12 Đường Bí Mật", ...o };
  return TT_HEAD.map((h) => v[h] ?? "");
};
const SP_HEAD = ["Mã đơn hàng", "Ngày đặt hàng", "Trạng Thái Đơn Hàng", "Lý do hủy", "Tên sản phẩm", "Giá gốc", "Giá ưu đãi", "Số lượng", "Số lượng sản phẩm được hoàn trả", "Trạng thái Trả hàng/Hoàn tiền", "Mã giảm giá của Shopee", "Số tiền được giảm khi thanh toán bằng thẻ Ghi nợ", "Phí vận chuyển mà người mua trả", "Tổng số tiền Người mua thanh toán", "Tổng số tiền người mua thanh toán", "Phương thức thanh toán", "Thời gian giao hàng", "Người Mua", "Phí cố định", "Phí Dịch Vụ", "Phí xử lý giao dịch", "Tên Người nhận", "Số điện thoại", "Địa chỉ nhận hàng"];
const sp = (o: Record<string, string | number>): (string | number)[] => {
  const v: Record<string, string | number> = { "Mã đơn hàng": `SP${++seq}`, "Ngày đặt hàng": "2026-12-05 21:10", "Trạng Thái Đơn Hàng": "Hoàn thành", "Tên sản phẩm": "Áo B", "Giá gốc": 1000000, "Giá ưu đãi": 800000, "Số lượng": 1, "Mã giảm giá của Shopee": 100000, "Phí vận chuyển mà người mua trả": 0, "Tổng số tiền Người mua thanh toán": 5, "Tổng số tiền người mua thanh toán": 700000, "Phương thức thanh toán": "Thanh toán khi nhận hàng", "Người Mua": "khachbimat", "Phí cố định": 100, "Phí xử lý giao dịch": 50, "Tên Người nhận": "Nguyễn Bí Mật", "Số điện thoại": "0900000001", "Địa chỉ nhận hàng": "12 Đường Bí Mật", ...o };
  // Shopee có lúc ghi tên cột bằng dấu tổ hợp và thừa khoảng trắng.
  return SP_HEAD.map((h) => v[h] ?? "");
};
const SP_RAW = SP_HEAD.map((h) => `${h.normalize("NFD")} `);
const book = (rows: Record<string, unknown>[], live: OrderBook["live"] = []) => readOrderBook({ rows, from: "2026-12-01", to: "2026-12-26" }, ["@Shop_VN"], live);

describe("đọc file đơn TikTok", () => {
  it("tách kênh theo người bán, một đơn nhiều dòng chỉ tính một lần, quà 0đ không vào giá", () => {
    const id = "579-chung";
    const p = parseTikTokOrders([TT_HEAD, ["chú thích"],
      tt({ "Order ID": id }), tt({ "Order ID": id, "Product Name": "Bóng", "SKU Subtotal Before Discount": "90000", "SKU Platform Discount": "0", "SKU Subtotal After Discount": "0" }),
      tt({ "Creator Handle": "creator_a" }), tt({ "Order Channel": "Videos", "Creator Handle": "" }), tt({ "Order Channel": "Videos", "Creator Handle": "creator_a" }), tt({ "Order Channel": "Product cards", "Creator Handle": "" })]);
    const b = book(p.rows);
    expect(hoursByChannel(b).map((c) => [c.ch, c.n])).toEqual([["live", 1], ["affLive", 1], ["card", 1], ["video", 1], ["affVideo", 1]]);
    expect(allHours(b).hours[21]).toBe(5);
    expect(priceAll(b)).toMatchObject({ n: 5, list: 1000000, plat: 100000, shop: 200000, paid: 700000 });
    expect(priceByChannel(b).find((x) => x.ch === "live")!.p.list).toBe(1000000);
  });
  it("đơn hủy: lý do, ai hủy, bao lâu, có đặt lại không; đơn hủy và đơn trả hàng không vào giá trung bình", () => {
    const x = { "Order Status": "Đã hủy", "Order Amount": "700000", "Cancel By": "User" };
    const b = book(parseTikTokOrders([TT_HEAD,
      tt({ ...x, "Cancelled Time": "05/12/2026 21:40:00", "Cancel Reason": "Tôi tìm được giá tốt hơn" }),
      tt({ "Created Time": "05/12/2026 22:00:00" }),
      tt({ ...x, "Cancel By": "System", "Cancelled Time": "10/12/2026 09:00:00", "Shipped Time": "06/12/2026 09:00:00", "Cancel Reason": "Giao hàng không thành công", "Buyer Username": "khach2" }),
      tt({ "Cancelation/Return Type": "Return/Refund", "Order Amount": "0", "Buyer Username": "khach3" })]).rows);
    const c = cancelView(b)!;
    expect(c).toMatchObject({ n: 2, rate: 50, back: 1, shipped: 1, by: { buyer: 1, system: 1, seller: 0 } });
    expect(c.reasons.map((r) => r.why).sort()).toEqual(["cheaper", "delivery"]);
    expect(c.lags!.map((l) => l.n)).toEqual([1, 0, 0, 1]);
    expect(b.cancelHours![21]).toBe(1);
    expect(b.cancelHours![9]).toBe(1);
    expect(b.returned).toBe(1);
    expect(priceAll(b)!.n).toBe(1);
  });
  it("file nhiều tháng thì từ chối", () => {
    expect(() => parseTikTokOrders([TT_HEAD, tt({}), tt({ "Created Time": "05/11/2026 21:10:00" })])).toThrow(/2 tháng/);
    expect(() => parseTikTokOrders([["x"]])).toThrow(/Order ID/);
  });
  it("lý do hủy có lúc bằng tiếng Anh", () => {
    expect(cancelWhy("Need to change delivery address")).toBe("address");
    expect(cancelWhy("No longer needed")).toBe("mind");
    expect(cancelWhy("Khách hàng trễ hạn thanh toán")).toBe("unpaid");
    expect(cancelWhy("Đã hủy bởi người mua. Lí do là: Thêm/thay đổi mã giảm giá")).toBe("voucher");
    expect(cancelWhy("???")).toBe("other");
  });
});

describe("đọc file đơn Shopee", () => {
  const id = "SP-chung";
  const sheets = { orders: [SP_RAW,
    sp({ "Mã đơn hàng": id }), sp({ "Mã đơn hàng": id, "Tên sản phẩm": "Áo C", "Giá gốc": 500000, "Giá ưu đãi": 400000 }),
    sp({ "Tên sản phẩm": "[Quà tặng không bán] Túi", "Giá gốc": 99000000, "Giá ưu đãi": 99000000 }),
    sp({ "Trạng Thái Đơn Hàng": "Đã hủy", "Lý do hủy": "Đã hủy bởi người mua. Lí do là: Muốn thay đổi địa chỉ giao hàng", "Tổng số tiền người mua thanh toán": 0 })] };
  it("tiền cấp đơn chỉ lấy một lần, đơn quà tặng để ngoài, không có kênh và giờ hủy", () => {
    expect(isShopeeOrderFile(sheets)).toBe(true);
    const p = parseShopeeOrders(sheets, "Order.all.20261201_20261226.xlsx"), b = book(p.rows);
    expect([p.periodStart, p.periodEnd]).toEqual(["2026-12-01", "2026-12-26"]);
    expect(priceAll(b)).toMatchObject({ n: 1, list: 1500000, plat: 100000, paid: 700000, shop: 700000 });
    expect(hoursByChannel(b).map((c) => [c.ch, c.n, c.x])).toEqual([["all", 2, 1]]);
    expect(cancelView(b)).toMatchObject({ n: 1, lags: null });
    expect(cancelView(b)!.reasons[0].why).toBe("address");
    // Phí chỉ của đơn khách giữ.
    expect(b.fees).toEqual([{ name: "Phí cố định", amount: 100 }, { name: "Phí xử lý giao dịch", amount: 50 }]);
  });
  it("xuất nhầm tab thì từ chối", () => {
    expect(() => parseShopeeOrders(sheets, "Order.cancelled.20261201_20261226.xlsx")).toThrow(/Tất cả/);
  });
});

it("không lưu mã đơn hay thông tin khách", () => {
  const rows = [...parseTikTokOrders([TT_HEAD, tt({}), tt({ "Order Status": "Đã hủy", "Cancelled Time": "05/12/2026 21:40:00" })]).rows, ...parseShopeeOrders({ s: [SP_RAW, sp({})] }).rows];
  expect(JSON.stringify(rows)).not.toMatch(/khachbimat|0900000001|Bí Mật|57900|SP\d|Order ID|Người nhận/i);
  expect([...new Set(rows.flatMap((r) => Object.keys(r)))].sort()).toEqual(["amount", "back", "by", "ch", "cod", "d", "from", "giftOrders", "h", "lag", "list", "live", "n", "name", "orders", "paid", "plat", "returned", "ship", "shipped", "t", "value", "who", "why", "x", "cancelled"].sort());
});

it("phí sàn TikTok: các nhóm cộng lại đúng bằng tổng phí", () => {
  const head = ["Loại giao dịch", "Thời gian quyết toán đơn hàng", "Tổng doanh thu", "Tổng phí", "Phí hoa hồng của TikTok Shop", "Phí giao dịch", "Hoa hồng liên kết", "Hoa hồng liên kết trước thuế TNCN", "Phí lạ"];
  const p = parseTikTokSettlement([head, ["Đơn hàng", "2026/12/03", 1000, -260, -140, -50, -40, -40, -30], ["Đơn hàng", "2026/12/09", 1000, -100, -100, 0, 0, 0, 0]]);
  const fee = p.rows.filter((r) => r.t === "fee");
  expect(fee.reduce((a, r) => a + Number(r.amount), 0)).toBe(360);
  expect(fee.find((r) => r.name === "Phí khác")!.amount).toBe(30);
  expect(p.rows[0]).toMatchObject({ t: "base", sales: 2000, orders: 2 });
});

describe("phép tính", () => {
  it("cao điểm là ba giờ liền, ít đơn thì không nói", () => {
    const h = Array.from({ length: 24 }, (_, i) => (i === 20 ? 30 : 1));
    expect(peakOf(h)).toMatchObject({ from: 18, to: 21 });
    expect(peakOf(h.map((v) => (v > 1 ? 2 : 0)))).toBeNull();
  });
  it("phút live: ca qua đêm sang ngày sau, hai ca chồng nhau không đếm hai lần", () => {
    const s = (o: Partial<LiveSession>) => ({ date: "2026-12-05", startTime: "23:30", endTime: "00:30", status: "Completed", actualGmv: 1, totalOrders: 1, liveDurationMinutes: 60, ...o }) as LiveSession;
    const m = liveMinutes([s({}), s({ startTime: "23:00", endTime: "24:00" })], "2026-12-01", "2026-12-26");
    expect(m).toEqual([["2026-12-05", 23, 60], ["2026-12-06", 0, 30]]);
    expect(liveMinutes([s({ status: "Cancelled" })], "2026-12-01", "2026-12-26")).toEqual([]);
  });
  // 26 ngày, 20h: ngày chẵn có live và 3 đơn, ngày lẻ không live và 1 đơn.
  const days = Array.from({ length: 26 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`), on = days.filter((_, i) => i % 2);
  const b: OrderBook = { ...book([]), cells: days.map((d): OrderBook["cells"][number] => [d, 20, on.includes(d) ? "live" : "card", on.includes(d) ? 3 : 1, 0]), live: on.map((d) => [d, 20, 60]) };
  it("so có live với không live trong cùng khung giờ", () => {
    expect(liveEffect(b, () => false)).toMatchObject({ on: 3, off: 1, others: { on: 0, off: 1 }, onHours: 13, offHours: 13, share: 75 });
    expect(liveEffect({ ...b, live: [] }, () => false)).toBeNull();
    expect(ordersPerLiveHour(b)![20]).toBe(3);
  });
  it("lưới thứ × giờ bỏ ngày campaign", () => {
    const g = weekGrid(b, null, (d) => d === "2026-12-12");
    expect(g.count).toEqual([3, 4, 4, 4, 4, 3, 3]);
    expect(g.n).toBe(52 - 3);
  });
  it("ghép nhiều tháng", () => {
    expect(allHours(mergeBooks([b, { ...b, from: "2026-11-01", to: "2026-11-30" }])!).n).toBe(104);
    expect(mergeBooks([])).toBeNull();
  });
});

it("vẽ được cả hai sàn; phí sàn chỉ hiện ở bản nội bộ", () => {
  const many = Array.from({ length: 40 }, (_, i) => tt({ "Created Time": `${String((i % 26) + 1).padStart(2, "0")}/12/2026 21:10:00`, "Buyer Username": `k${i}`, ...(i % 4 ? {} : { "Order Status": "Đã hủy", "Cancelled Time": "26/12/2026 23:00:00", "Cancel Reason": "Không còn nhu cầu" }) }));
  const b = { ...book(parseTikTokOrders([TT_HEAD, ...many]).rows), fees: [{ name: "Hoa hồng sàn", amount: 5 }], feeBase: { sales: 100, orders: 2 } };
  const draw = (internal: boolean) => renderToStaticMarkup(React.createElement(OrderPanels, { b, prev: null, isCamp: (d: string) => d === "2026-12-12", internal }));
  expect(draw(true)).toContain("Phí sàn giữ lại");
  expect(draw(false)).not.toMatch(/Phí sàn|Hoa hồng/);
  expect(draw(false)).not.toMatch(/NaN|undefined|Infinity/);
  expect(orderKpis(b, null)[1].val).toBe("25%");
  expect(orderSheets(b).map((s) => s.name)).toEqual(["Don theo gio", "Khach thuc tra", "Don huy"]);
  const s = book(parseShopeeOrders({ s: [SP_RAW, sp({}), sp({})] }).rows);
  expect(renderToStaticMarkup(React.createElement(OrderPanels, { b: s, prev: null, isCamp: () => false }))).toContain("Shopee không ghi kênh");
});
