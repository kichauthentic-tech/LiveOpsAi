import { describe, expect, it } from "vitest";
import { bandLabel } from "../src/components/brand-workspace/report/demoCharts";
import { campFresh, CUSTOMER_COLS, customersFromShopee, customersFromTikTok, followerShare, freshShare, parseCustomers, peakDay, shortProducts, spendEach } from "../src/lib/customers/customerBook";

// Số trong file này là số bịa.
const line = (part: string, group: string, id = "", name = "", n = 0, gmv: number | "" = "") => ["2026-03-01", "2026-03-03", part, group, id, name, String(n), String(gmv)];
const SHEET: unknown[][] = [
  [...CUSTOMER_COLS],
  line("Tổng", "Khách mới", "", "", 8, 8000), line("Tổng", "Khách mua tiếp", "", "", 2, 4000),
  line("Tổng", "Người theo dõi mới", "", "", 50, 1200), line("Tổng", "Người theo dõi cũ", "", "", 90, 1800),
  line("Ngày", "Khách mới", "2026-03-01", "", 1), line("Ngày", "Khách mới", "2026-03-02", "", 1), line("Ngày", "Khách mới", "2026-03-03", "", 6),
  line("Ngày", "Khách mua tiếp", "2026-03-01", "", 1), line("Ngày", "Khách mua tiếp", "2026-03-02", "", 0), line("Ngày", "Khách mua tiếp", "2026-03-03", "", 2),
  line("Sản phẩm", "Khách mới", "9990000000000000012", "Bóng A", 3), line("Sản phẩm", "Khách mới", "9990000000000000013", "Vợt B", 7),
  line("LIVE", "Khách mua tiếp", "2026/03/03 18:00:13", "Phiên tối", 2)
];

describe("khách hàng TikTok", () => {
  const file = parseCustomers(SHEET), b = customersFromTikTok(file.rows, "2026-03", file.periodEnd ?? null)!;
  it("đọc kỳ, tổng và từng ngày", () => {
    expect([file.periodStart, file.periodEnd, b.days]).toEqual(["2026-03-01", "2026-03-03", 3]);
    expect(b.fresh).toEqual({ n: 8, gmv: 8000 });
    expect(b.daily[2]).toEqual({ date: "2026-03-03", fresh: 6, back: 2 });
  });
  it("khách quen lấy số không trùng của cả kỳ, không cộng từng ngày", () => {
    expect(b.back.n).toBe(2);
    expect(b.daily.reduce((a, d) => a + d.back, 0)).toBe(3);
    expect(freshShare(b)).toBe(80);
    expect([spendEach(b, "fresh"), spendEach(b, "back")]).toEqual([1000, 2000]);
  });
  it("giữ nguyên mã dài và xếp theo số khách", () => expect(b.pulls.filter((p) => p.kind === "product").map((p) => p.id)).toEqual(["9990000000000000013", "9990000000000000012"]));
  it("người theo dõi là phần của cùng doanh thu", () => expect(followerShare(b)).toBe(25));
  it("so khách mới ngày campaign với ngày thường", () => {
    expect(campFresh(b, (d) => d === "2026-03-03")).toEqual({ camp: 6, normal: 1 });
    expect(campFresh(b, () => false)).toBeNull();
  });
  it("một ngày chiếm phần lớn khách mới thì nêu ngày đó", () => {
    const daily = Array.from({ length: 10 }, (_, i) => ({ date: `2026-03-${String(i + 1).padStart(2, "0")}`, fresh: i === 4 ? 11 : 1, back: 0 }));
    expect(peakDay({ ...b, daily })).toMatchObject({ date: "2026-03-05", n: 11, share: expect.closeTo(55) });
    expect(peakDay({ ...b, daily: daily.map((d) => ({ ...d, fresh: 1 })) })).toBeNull();
    expect(peakDay(b)).toBeNull();
  });
  it("báo rõ khi sai file", () => {
    expect(() => parseCustomers([["Mã", "Tên"]])).toThrow("Từ ngày");
    expect(() => parseCustomers([SHEET[0], ["2026-03-02", ...SHEET[1].slice(1)]])).toThrow("chọn từ ngày 1");
    expect(() => parseCustomers([SHEET[0], SHEET[5]])).toThrow("dòng tổng");
  });
});

describe("khách hàng Shopee", () => {
  const stats = [{ t: "total", newBuyers: 6, oldBuyers: 4 }, { t: "day", date: "2026-03-01", newBuyers: 6, oldBuyers: 4 }];
  const mix = [{ t: "buyerGroup", basis: "placed", name: "new", buyers: 6, sales: 600 }, { t: "buyerGroup", basis: "placed", name: "existing", buyers: 5, sales: 800 }, { t: "buyerGroup", basis: "confirmed", name: "new", sales: 1 }, { t: "price", basis: "placed", band: "0-100", buyers: 9, buyerShare: 90 }];
  it("lấy số người ở Shop Stats, doanh số ở Sales Composition", () => {
    const b = customersFromShopee(stats, mix, "2026-03", "2026-03-31")!;
    expect([b.fresh, b.back]).toEqual([{ n: 6, gmv: 600, of: 6 }, { n: 4, gmv: 800, of: 5 }]);
    // Hai file lệch ngày cuối: doanh số chia cho số người của chính file đó (5), không phải của Shop Stats (4).
    expect(spendEach(b, "back")).toBe(160);
    expect(b.prices).toEqual([{ band: "0-100", buyers: 9, share: 90 }]);
  });
  it("chưa có Sales Composition thì không đoán doanh số", () => expect(spendEach(customersFromShopee(stats, [], "2026-03", null)!, "fresh")).toBeNull());
  it("lẫn nhiều quà ghi giá thì không tính mức chi", () => expect(spendEach(customersFromShopee([{ ...stats[0], giftSales: 700 }], mix, "2026-03", null)!, "fresh")).toBeNull());
  it("không có người mua thì không có bảng", () => expect(customersFromShopee([{ t: "total" }], [], "2026-03", null)).toBeNull());
});

it("tầm giá Shopee ghi số khoa học thì đổi ra số đọc được", () => expect([bandLabel("478000~1.738e+06"), bandLabel("2e+06~∞")]).toEqual(["478K – 1,7M", "2M – ∞"]));

describe("tên sản phẩm gọn", () => {
  it("bỏ tên brand và chữ thừa, giữ phần cuối", () => expect(shortProducts(["Bóng Acme Chính Hãng | Loại tốt | Màu vàng"], "Acme").get("Bóng Acme Chính Hãng | Loại tốt | Màu vàng")).toBe("Bóng, Màu vàng"));
  it("hai món ra cùng một tên thì giữ tên đủ", () => { const l = ["Áo Acme | Nam", "Áo Acme Chính Hãng | Nam"]; expect([...shortProducts(l, "ACME").values()]).toEqual(l); });
});
