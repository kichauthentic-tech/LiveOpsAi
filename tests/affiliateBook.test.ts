// Màn Affiliate đợt 1 (27/12/2026): đọc file đơn affiliate TikTok và file KOL Shopee. Số trong file này là số đặt ra để thử, không phải số của brand nào.
import { describe, expect, test } from "vitest";
import { affChannel, affPeriodEnd, affStatus, parseAffiliateOrders } from "../src/lib/dataraw/affiliateOrders";
import { bookFromKol, bookFromOrders, byContent, byStatus, clicksNoOrder, comparable, readAffLines, withTraffic } from "../src/lib/affiliate/affiliateBook";
import { parseCreatorList, readCreatorList } from "../src/lib/dataraw/creatorList";
import { isShopeeKol, kolPeriodEnd, parseShopeeKol } from "../src/lib/dataraw/shopeeKol";
import { parseAffiliateContent, readContentStats } from "../src/lib/dataraw/affiliateContent";
import { contentView, liveByCreator } from "../src/lib/affiliate/contentStats";
import { hiddenTabsFor, PLATFORM_PROFILES } from "../src/lib/platforms/profiles";

const VI = ["ID đơn hàng", "ID sản phẩm", "Tên sản phẩm", "Số tiền thanh toán", "Đơn vị tiền tệ", "Số lượng", "Trạng thái đơn hàng", "Tên người dùng nhà sáng tạo", "Loại nội dung", "Id nội dung",
  "Thanh toán hoa hồng tiêu chuẩn ước tính", "Thanh toán hoa hồng thực tế", "Thanh toán hoa hồng Quảng cáo cửa hàng ước tính", "Thanh toán hoa hồng Quảng cáo cửa hàng thực tế", "Thời gian đã tạo"];
const EN = ["Order ID", "Product ID", "Product Name", "Payment Amount", "Currency", "Quantity", "Order Status", "Creator Username", "Content Type", "Content ID",
  "Est. standard commission payment", "Actual Commission Payment", "Est. Shop Ads commission payment", "Actual Shop Ads commission payment", "Time Created"];
const ROWS = [
  ["MA-1", "p1", "Vợt A", "1000000", "VND", "1", "Đã quyết toán", "An.Creator", "Video", "v1", "100000", "90000", "", "", "02/11/2026 10:00:00"],
  ["MA-1", "p2", "Bóng B", "200000", "VND", "2", "Đã quyết toán", "an.creator", "Video", "v1", "20000", "20000", "5000", "4000", "02/11/2026 10:00:00"],
  ["MA-2", "p1", "Vợt A", "1000000", "VND", "1", "Không đủ điều kiện", "binh", "Phát trực tiếp", "l1", "100000", "", "", "", "05/11/2026 10:00:00"],
  ["MA-3", "p1", "Vợt A", "900000", "VND", "1", "Chờ xử lý", "binh", "Chương trình Lưu lượng truy cập bên ngoài", "x", "45000", "", "", "", "20/11/2026 10:00:00"],
  ["MA-4", "p2", "Bóng B", "100000", "VND", "1", "Khách hàng chưa thanh toán", "chi", "Trưng bày", "x", "3000", "", "", "", "21/11/2026 10:00:00"]
];
const TODAY = "2026-12-27";
const parse = (head = VI, rows: string[][] = ROWS) => parseAffiliateOrders([head, ...rows], TODAY);

describe("file đơn affiliate TikTok", () => {
  test("không giữ mã đơn", () => { expect(JSON.stringify(parse())).not.toContain("MA-"); });
  test("tiêu đề tiếng Anh ra cùng kết quả", () => { expect(parse(EN).rows).toEqual(parse().rows); });
  test("đơn nhiều món đếm một lần, tên creator không phân biệt hoa thường", () => {
    const b = bookFromOrders(readAffLines(parse().rows), "2026-11-01", "2026-11-30");
    expect(b.sum).toMatchObject({ gmv: 3_200_000, void: 1_000_000, kept: 2_200_000, orders: 4, voidOrders: 1, items: 6 });
    expect(b.creators.map((c) => [c.who, c.orders])).toEqual([["binh", 2], ["an.creator", 1], ["chi", 1]]);
  });
  test("hoa hồng: đơn hủy không tính, đã trả lấy số thực tế, còn chờ lấy số ước tính, gồm cả hoa hồng quảng cáo", () => {
    const lines = readAffLines(parse().rows), { sum } = bookFromOrders(lines, "2026-11-01", "2026-11-30");
    expect(sum.paid).toBe(114_000);
    expect(sum.due).toBe(48_000);
    expect(byStatus(lines).reduce((a, x) => a + x.gmv, 0)).toBe(sum.gmv);
  });
  test("từng video, buổi live: gộp mọi sản phẩm của một nội dung, không lẫn trưng bày và quảng cáo ngoài", () => {
    const l = readAffLines(parse(VI, [...ROWS, ["MA-5", "p2", "Bóng B", "100000", "VND", "1", "Chờ xử lý", "an.creator", "Video", "v1", "8000", "", "", "", "09/11/2026 10:00:00"]]).rows), v = byContent(l, "video");
    expect(v.map((c) => [c.cid, c.who, c.products, c.first, c.last, c.s.gmv, c.s.orders])).toEqual([["v1", "an.creator", ["Vợt A", "Bóng B"], "2026-11-02", "2026-11-09", 1_300_000, 2]]);
    expect(byContent(l, "live").map((c) => [c.cid, c.s.void])).toEqual([["l1", 1_000_000]]);
  });
  test("tháng đã qua phủ trọn tháng dù ngày cuối không có đơn; tháng đang chạy tới hôm qua", () => {
    expect(parse().periodEnd).toBe("2026-11-30");
    expect(affPeriodEnd("2026-12", TODAY, "2026-12-24")).toBe("2026-12-26");
    expect(affPeriodEnd("2026-12", TODAY, "2026-12-27")).toBe("2026-12-27");
    expect(affPeriodEnd("2027-01", "2027-01-01")).toBe("2027-01-01");
  });
  test("chặn file nhiều tháng, file tiền khác VND, file trống, thiếu cột", () => {
    const at = (i: number, v: string) => ROWS[0].map((x, k) => (k === i ? v : x));
    expect(() => parse(VI, [...ROWS, at(14, "01/12/2026 01:00:00")])).toThrow(/nhiều tháng/);
    expect(() => parse(VI, [at(4, "USD")])).toThrow(/VND/);
    expect(() => parse(["ID đơn hàng"], [])).toThrow(/không có đơn/);
    expect(() => parse(VI.filter((c) => c !== "Số tiền thanh toán"))).toThrow(/thiếu cột Số tiền thanh toán/);
  });
  test("tên kênh và trạng thái hai thứ tiếng", () => {
    expect(["Livestream", "Phát trực tiếp", "Showcase", "External Traffic Program", "Video", "???"].map(affChannel)).toEqual(["live", "live", "card", "external", "video", "other"]);
    expect(["Settled", "Pending", "Ineligible", "Khách hàng chưa thanh toán", "???"].map(affStatus)).toEqual(["settled", "pending", "void", "unpaid", "other"]);
  });
  test("tháng đang chạy so với tháng trước ở cùng số ngày", () => {
    const prev = bookFromOrders(readAffLines(parse().rows), "2026-11-01", "2026-11-30"), cur = bookFromOrders([], "2026-12-01", "2026-12-20");
    expect(comparable(prev, cur, false)!.sum.gmv).toBe(3_100_000);
    expect(comparable(prev, cur, true)!.sum.gmv).toBe(3_200_000);
  });
});

describe("file KOL Shopee", () => {
  const HEAD = ["Affiliate ID", "Tên đối tác", "Tài khoản Tiếp thị liên kết", "Doanh thu(₫)", "Sản phẩm đã bán", "Đơn hàng", "Lượt nhấp vào", "Hoa hồng ước tính(₫)", "ROI", "Tổng số người mua", "Người mua mới"];
  const DATA = [["1", "Dung", "dung_acc", "500000", "2", "1", "40", "25000.5", "20", "1", "1"], ["2", "Em", "Em", "0", "0", "0", "90", "0", "0", "0", "0"]];
  test("tháng lấy theo bộ chọn, luôn nhắc kiểm kỳ", () => {
    expect(isShopeeKol([HEAD, ...DATA])).toBe(true);
    const p = parseShopeeKol([HEAD, ...DATA], "2026-11", TODAY);
    expect([p.periodStart, p.periodEnd]).toEqual(["2026-11-01", "2026-11-30"]);
    expect((p.summary as { warnings: string[] }).warnings[0]).toContain("11/2026");
    expect(() => parseShopeeKol([HEAD, ...DATA], "2027-02", TODAY)).toThrow(/chưa tới/);
  });
  test("ngày cuối: Shopee chậm hai ngày, tính từ lúc tải trong tên file, không có thì từ hôm nay", () => {
    expect(kolPeriodEnd("2026-12", "2026-12-27")).toBe("2026-12-25");
    expect(kolPeriodEnd("2026-11", "2026-12-27", "AMSAffiliatePerformance_202611201258.csv")).toBe("2026-11-18");
    expect(kolPeriodEnd("2026-11", "2026-12-01")).toBe("2026-11-29");
    expect(kolPeriodEnd("2026-12", "2026-12-01")).toBe("2026-12-01");
  });
  test("cộng đúng, không có dòng đơn; tháng chưa hết thì không so với tổng cả tháng trước", () => {
    const b = bookFromKol(parseShopeeKol([HEAD, ...DATA], "2026-11", TODAY).rows, "2026-11-01", "2026-11-30");
    expect(b.lines).toBeNull();
    expect(b.sum).toMatchObject({ gmv: 500_000, orders: 1, due: 25_000.5 });
    expect(b.creators.map((c) => c.account)).toEqual(["dung_acc", undefined]);
    expect(comparable(b, { ...b, from: "2026-12-01", to: "2026-12-20" }, false)).toBeNull();
  });
});

test("Shopee có màn Affiliate cho nội bộ, khách thì không; nhắc kế hoạch creator chỉ ở sàn có kế hoạch", () => {
  expect(hiddenTabsFor("Shopee", "operations")).not.toContain("brand_affiliate");
  expect(hiddenTabsFor("Shopee", "brand")).toContain("brand_affiliate");
  expect(hiddenTabsFor("TikTok", "brand")).not.toContain("brand_affiliate");
  expect(PLATFORM_PROFILES.Shopee.affiliate.plan).toBe(false);
});

describe("file creator affiliate TikTok (lượt xem, lượt nhấp)", () => {
  const HEAD = ["Tên nhà sáng tạo", "GMV nhờ nhà sáng tạo", "GMV nhờ buổi LIVE của nhà sáng tạo", "GMV đến từ video liên kết", "GMV nhờ thẻ sản phẩm liên kết", "Hoàn tiền", "Đơn hàng đã ghi nhận", "Buổi LIVE", "Video", "CTR", "Lượt hiển thị sản phẩm", "Lượt xem video", "Hoa hồng ước tính"];
  const row = (name: string, gmv: string, lives: string, videos: string, ctr: string, shown: string, views: string) => [name, gmv, "0₫", "0₫", "0₫", "0₫", "0", lives, videos, ctr, shown, views, "0₫"];
  const LIST = [row("An.Creator", "1.200.000₫", "0", "2", "3.9%", "5000", "6000"), row("dung", "0₫", "0", "4", "10%", "2000", "9000"), row("it", "0₫", "0", "1", "10%", "100", "50"), row("Shop.Official", "0₫", "69", "0", "4%", "400000", "0")];
  const FILE = "Transaction_Analysis_Creator_List_20261101-20261130.xlsx";
  const read = (h = HEAD, f = FILE) => parseCreatorList([h, ["", "giải thích cột"], ...LIST], f);
  test("kỳ lấy từ tên file; chặn file không từ ngày 1, nhiều tháng, đổi tên, thiếu cột", () => {
    expect([read().periodStart, read().periodEnd, read().rows.length]).toEqual(["2026-11-01", "2026-11-30", 4]);
    expect(() => read(HEAD, "Transaction_Analysis_Creator_List_20261119-20261125.xlsx")).toThrow(/từ ngày 1/);
    expect(() => read(HEAD, "Transaction_Analysis_Creator_List_20261001-20261125.xlsx")).toThrow(/Mỗi tháng một file/);
    expect(() => read(HEAD, "creator.xlsx")).toThrow(/Tên file không có kỳ/);
    expect(() => read(HEAD.filter((x) => x !== "CTR"))).toThrow(/thiếu cột CTR/);
  });
  test("ghép vào sổ đơn: GMV, đơn vẫn của file đơn, khớp tên không phân biệt hoa thường, bỏ kênh shop", () => {
    const book = bookFromOrders(readAffLines(parse().rows), "2026-11-01", "2026-11-30");
    const b = withTraffic(book, readCreatorList(read().rows, new Set(["shop.official"])), "2026-11-30");
    expect(b.sum).toEqual(book.sum);
    expect(b.creators.map((c) => [c.who, c.orders, c.clicks, c.views])).toEqual([["binh", 2, undefined, undefined], ["an.creator", 1, 195, 6000], ["chi", 1, undefined, undefined], ["dung", 0, 200, 9000], ["it", 0, 10, 50]]);
    expect(clicksNoOrder(b).map((c) => c.who)).toEqual(["dung"]);
  });
  test("có đơn ở file creator mà file đơn không có: nêu ra, không cộng GMV, không coi là chưa ra đơn", () => {
    const book = bookFromOrders(readAffLines(parse().rows), "2026-11-01", "2026-11-30"), sold = row("lech", "700.000₫", "2", "0", "10%", "3000", "0"); sold[6] = "2";
    const b = withTraffic(book, readCreatorList(parseCreatorList([HEAD, ...LIST, sold], FILE).rows, new Set(["shop.official"])), "2026-11-30");
    expect(b.sum).toEqual(book.sum);
    expect(b.creators.find((c) => c.who === "lech")).toMatchObject({ orders: 0, gmv: 0, unmatched: { orders: 2, gmv: 700_000 } });
    expect(clicksNoOrder(b).map((c) => c.who)).toEqual(["dung"]);
  });
});

describe("file Video và Buổi LIVE affiliate TikTok", () => {
  const V = ["Tiêu đề video", "ID video", "Ngày đăng", "Tên nhà sáng tạo", "GMV đến từ video liên kết", "Đơn hàng nhờ video", "Lượt hiển thị sản phẩm trong video", "Lượt nhấp vào sản phẩm trong video", "Lượt xem video"];
  const VR = [["Thử vợt A", "v1", "10/14/2026 17:00", "An.Creator", "1.200.000₫", "1", "500", "80", "6000"], ["Đánh thử", "v2", "11/20/2026 07:05", "dung", "0₫", "0", "900", "120", "9000"], ["Ít", "v3", "11/21/2026 08:00", "dung", "0₫", "0", "9", "3", "50"], ["Lạ", "v4", "11/22/2026 08:00", "em", "300.000₫", "1", "90", "70", "80"]];
  const L = ["Tiêu đề buổi LIVE", "ID buổi LIVE", "Thời gian bắt đầu LIVE", "Thời gian kết thúc LIVE", "Tên nhà sáng tạo", "GMV nhờ buổi LIVE của nhà sáng tạo", "Đơn hàng nhờ buổi LIVE", "Lượt hiển thị sản phẩm trong LIVE", "Lượt nhấp vào sản phẩm", "Lượt hiển thị"];
  const LR = [["Tối", "l1", "11/05/2026 20:00", "11/05/2026 21:30", "binh", "1.000.000₫", "1", "40", "30", "7000"], ["Khuya", "l2", "11/30/2026 23:00", "12/01/2026 00:30", "chi", "0₫", "0", "4", "0", "900"]];
  const FILE = "Transaction_Analysis_Video_List_20261101-20261130.xlsx";
  const video = (h = V, r = VR, f = FILE) => parseAffiliateContent([h, h.map((_, i) => (i > 3 ? "giải thích" : "")), ...r], f, "video"), live = () => parseAffiliateContent([L, ...LR], FILE, "live");
  test("ngày kiểu tháng trước, live qua đêm cuối tháng vẫn tính đủ phút", () => {
    expect([video().periodStart, video().periodEnd, video().rows.length]).toEqual(["2026-11-01", "2026-11-30", 4]);
    expect(video().rows[0]).toMatchObject({ id: "v1", at: "2026-10-14 17:00", gmv: 1_200_000, clicks: 80, seen: 6000 });
    expect(live().rows.map((r) => r.minutes)).toEqual([90, 90]);
  });
  test("chặn nhầm loại file, thiếu cột, ngày đổi kiểu, kỳ không từ ngày 1", () => {
    expect(() => parseAffiliateContent([L, ...LR], FILE, "video")).toThrow(/tab Video/);
    expect(() => video(V.filter((c) => c !== "Lượt xem video"))).toThrow(/thiếu cột Lượt xem video/);
    expect(() => video(V, [["x", "v9", "20/11/2026 07:05", "dung", "0₫", "0", "0", "0", "0"]])).toThrow(/Không đọc được ngày/);
    expect(() => video(V, VR, "Transaction_Analysis_Video_List_20261119-20261125.xlsx")).toThrow(/từ ngày 1/);
  });
  test("video đã xóa (tên và ngày là --) vẫn nhận, không tính là đăng trong tháng", () => {
    const s = readContentStats(video(V, [["--", "v7", "--", "em", "0₫", "0", "9", "5", "11"]]).rows);
    expect(s[0]).toMatchObject({ id: "v7", title: "", at: "", seen: 11 });
    expect(contentView([], s, "2026-11").posted).toBe(0);
  });
  test("ghép theo mã: GMV của file đơn, video cũ, chưa ra đơn, đơn chỉ có ở file này", () => {
    const l = readAffLines(parse().rows), v = contentView(byContent(l, "video"), readContentStats(video().rows), "2026-11");
    expect(v.sold.map((c) => [c.cid, c.s.gmv, c.stat?.title])).toEqual([["v1", 1_200_000, "Thử vợt A"]]);
    expect([v.posted, v.oldGmv, v.idle.map((c) => c.id), v.unmatched.map((c) => c.id)]).toEqual([3, 1_200_000, ["v2"], ["v4"]]);
    const s = readContentStats(live().rows);
    expect(liveByCreator(contentView(byContent(l, "live"), s, "2026-11"), s).map((c) => [c.who, c.lives, c.sold, c.gmv])).toEqual([["binh", 1, 1, 1_000_000], ["chi", 1, 0, 0]]);
  });
});
