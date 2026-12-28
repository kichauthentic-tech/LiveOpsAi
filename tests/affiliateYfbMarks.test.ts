// Tách phần creator do YFB book (0272). Số và tên trong test là bịa.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { AffiliateYfbPicker } from "../src/components/brand-workspace/AffiliateYfbPicker";
import { bookFromKol, bookFromOrders, readAffLines, withTraffic, type AffLine } from "../src/lib/affiliate/affiliateBook";
import { mergeMarks, pickBook, pickContents, scanNames, suggestYfb, yfbTest, type AffMark } from "../src/lib/affiliate/yfbMarks";
import { parseShopeeAffiliateOrders } from "../src/lib/dataraw/shopeeAffiliateOrders";

const line = (o: Partial<AffLine>): AffLine => ({ d: "2026-12-10", who: "an.review", ch: "video", cid: "v1", pid: "p1", product: "Nước A", st: "settled", n: 1, items: 1, gmv: 1_000_000, est: 80_000, act: 80_000, ...o });
const book = (l: AffLine[]) => bookFromOrders(l, "2026-12-01", "2026-12-31");
const creator = (key: string, o: Partial<AffMark> = {}): AffMark => ({ kind: "creator", key, yfb: true, ...o });

describe("tách sổ theo đánh dấu", () => {
  const lines = [line({}), line({ d: "2026-12-20", cid: "v2", gmv: 3_000_000 }), line({ who: "binh", cid: "v3", gmv: 5_000_000 }), line({ who: "chi", cid: "v4", gmv: 7_000_000, st: "void" })];
  const both = (marks: AffMark[]) => [pickBook(book(lines), marks, "yfb").sum.gmv, pickBook(book(lines), marks, "rest").sum.gmv];
  test("theo creator; hai phần cộng lại đúng bằng tổng", () => { expect(both([creator("an.review")])).toEqual([4_000_000, 12_000_000]); });
  test("tính từ ngày: đơn trước đó thuộc phần còn lại", () => { expect(both([creator("an.review", { from: "2026-12-15" })])).toEqual([3_000_000, 13_000_000]); });
  test("dấu của video đứng trên dấu của creator, cả hai chiều", () => {
    expect(both([creator("an.review"), { kind: "content", key: "v2", yfb: false }])).toEqual([1_000_000, 15_000_000]);
    expect(both([{ kind: "content", key: "v3", yfb: true }])).toEqual([5_000_000, 11_000_000]);
  });
  test("đánh dấu không phải của YFB thì không tính", () => { expect(both([creator("an.review", { yfb: false })])).toEqual([0, 16_000_000]); });
  test("lượt xem đi theo bên của creator; người chưa có đơn cũng chia bên", () => {
    const c = (name: string) => ({ name, gmv: 0, orders: 0, views: 100, impressions: 1, clicks: 10, videos: 1, lives: 0 }) as unknown as Parameters<typeof withTraffic>[1][number];
    const b = withTraffic(book(lines), [c("an.review"), c("moi")], "2026-12-31"), marks = [creator("an.review", { from: "2026-12-15" }), creator("moi")];
    expect(pickBook(b, marks, "yfb").creators.map((x) => [x.who, x.views])).toEqual([["an.review", 100], ["moi", 100]]);
    expect(pickBook(b, marks, "rest").creators.find((x) => x.who === "an.review")?.views).toBeUndefined();
  });
  test("sổ chỉ có tổng tháng (file KOL Shopee) vẫn tách theo KOL", () => {
    const b = bookFromKol([], "2026-12-01", "2026-12-31"), k = { ...book(lines), ...b, lines: null, creators: book(lines).creators };
    expect(pickBook(k, [creator("binh")], "yfb").sum.gmv).toBe(5_000_000);
  });
  test("video chưa có đơn theo đánh dấu, video có đơn theo đơn", () => {
    const list = ["v1", "v3", "x1", "x2"].map((id) => ({ id, who: id === "v3" || id === "x2" ? "binh" : "An.Review", at: "2026-12-05 10:00" })), marks = [creator("an.review")];
    expect(pickContents(list, lines, marks, "yfb").map((c) => c.id)).toEqual(["v1", "x1"]);
    expect(pickContents(list, lines, marks, "rest").map((c) => c.id)).toEqual(["v3", "x2"]);
  });
  test("dấu mới thay dấu cũ cùng khóa", () => {
    const m = mergeMarks([creator("a"), creator("b")], [creator("a", { yfb: false })]);
    expect(m).toHaveLength(2);
    expect(yfbTest(m)({ who: "@A" })).toBe(false);
  });
});

describe("dò tên trong chữ bất kỳ", () => {
  const known = [{ who: "an.review" }, { who: "binhpick" }, { who: "van" }, { who: "0901234567" }, { who: "Lan Chi Shop", account: "lc88_vn" }];
  test("bảng, tin nhắn, link đều ra", () => {
    expect(scanNames("1\tBình\tbinhpick\t12%\n2\t@An.Review.\tok", known).exact).toEqual(["an.review", "binhpick"]);
    expect(scanNames("https://www.tiktok.com/@an.review?lang=vi nhé", known)).toEqual({ exact: ["an.review"], maybe: [], fresh: [] });
  });
  test("tài khoản chưa có đơn chỉ nhận khi có @; email không tính", () => {
    expect(scanNames("book @moi_nha và cuong_pick, mail a@gmail.com", known).fresh).toEqual(["moi_nha"]);
  });
  test("tên ngắn hoặc toàn số phải có @", () => {
    expect(scanNames("van gọi 0901234567", known).exact).toEqual([]);
    expect(scanNames("@van @0901234567", known).exact).toEqual(["van", "0901234567"]);
  });
  test("trùng tên hiển thị thì chỉ là có thể", () => { expect(scanNames("Lan Chi Shop nhận mẫu", known)).toEqual({ exact: [], maybe: ["lc88_vn"], fresh: [] }); });
});

describe("gợi ý", () => {
  const many = ["a", "b", "c", "d"].flatMap((who) => [line({ who }), line({ who })]);
  const deal = [line({ who: "rieng", est: 120_000 }), line({ who: "rieng", est: 120_000, gmv: 1_000_000 })];
  test("hoa hồng cao hơn mức chung trên cùng sản phẩm", () => {
    expect(suggestYfb([...many, ...deal], [], true)).toEqual([{ key: "rieng", gmv: 2_000_000, rate: 12, common: 8, product: "Nước A" }]);
  });
  test("đã đánh dấu thì thôi gợi ý; sàn không dùng dấu hiệu này; một đơn lẻ không đủ", () => {
    expect(suggestYfb([...many, ...deal], [creator("rieng", { yfb: false })], true)).toEqual([]);
    expect(suggestYfb([...many, ...deal], [], false)).toEqual([]);
    expect(suggestYfb([...many, deal[0]], [], true)).toEqual([]);
  });
  test("Shopee: chiến dịch mời riêng thì gợi ý, chiến dịch mở thì không; file cũ thiếu cột vẫn đọc", () => {
    const head = ["Order id", "Order Status", "Verified Status", "Order Time", "Item id", "Item Name", "Qty", "Affiliate Name", "Affiliate Username", "Purchase Value(₫)", "Refund Amount(₫)", "Item Brand Commission(₫)", "Channel", "Deduction Status", "Campaign Type"];
    const row = (id: string, who: string, type: string) => [id, "Completed", "Valid", "2026-11-03 10:00:00", "p", "Áo", "1", who, who, "100000", "0", "5000", "Facebook", "Deducted", type];
    const rows = [row("1", "kolmo", "Seller Open Campaign"), row("2", "kolrieng", "Seller Target Campaign")];
    expect(suggestYfb(readAffLines(parseShopeeAffiliateOrders([head, ...rows], "2026-12-28").rows), [], false).map((h) => [h.key, h.target])).toEqual([["kolrieng", true]]);
    expect(parseShopeeAffiliateOrders([head, ...rows].map((r) => r.slice(0, -1)), "2026-12-28").rows).toHaveLength(2);
  });
});

test("bảng chọn: hiện gợi ý, danh sách có đơn, người chưa có đơn", () => {
  const b = book(["a", "b", "c", "d"].flatMap((who) => [line({ who }), line({ who })]).concat([line({ who: "rieng", est: 120_000 }), line({ who: "rieng", est: 120_000 })]));
  const html = renderToStaticMarkup(React.createElement(AffiliateYfbPicker, { book: b, prev: null, marks: [creator("a"), creator("vang")], noun: "Creator", byRate: true, yfbGmv: 0, onSave: async () => {} }));
  expect(html).toContain("Hoa hồng khoảng 12%");
  expect(html).toContain("5 Creator có đơn kỳ này");
  expect(html).toContain("1 video");
  expect(html).toContain("1 Creator của YFB chưa có đơn kỳ này");
});
