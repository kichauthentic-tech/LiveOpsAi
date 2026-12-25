import { pushIssue, said } from "../src/lib/report/funnelInsight";
import { shopeeSourceEn } from "../src/lib/dataraw/shopeeEnglish";

// Report Tháng kể theo câu chuyện (25/12): ba file TikTok mới và phép tách "tăng/giảm bao nhiêu tiền do đâu". Số trong test là số giả.
import * as XLSX from "xlsx";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { DataRawReportType } from "../src/types";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
const { parseDataRawExcel } = await import("../src/lib/dataraw/parseDataRawExcel");
const { buildCardSlice, buildCreatorSlice, buildVideoSlice, cardSteps, readNum } = await import("../src/lib/dataraw/tiktokContent");
const { cardSentence, channelDeltas, channelSentence, skuDeltas, videoIssue, whyChain, whySentence } = await import("../src/lib/report/story");
const { setDisplayLang } = await import("../src/lib/displayLang");
afterEach(() => setDisplayLang("vi"));

const P = { periodStart: "2026-11-01", periodEnd: "2026-11-30", spansBeyondMonth: false };
const fileOf = (rows: unknown[][], name: string) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Sheet1");
  return new File([XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer], name);
};
const read = (rows: unknown[][], type: DataRawReportType, name = "x.xlsx") => parseDataRawExcel(fileOf(rows, name), type);
const META = ["[Phạm vi ngày]: 2026-11-01 ~ 2026-11-30"];

// Khuôn cột thật của bản tiếng Việt và tiếng Anh.
const VIDEO_VI = ["Tên nhà sáng tạo", "ID nhà sáng tạo", "Thông tin video", "ID video", "Thời gian", "ID sản phẩm", "Sản phẩm", "Linked product performance", "VV", "Lượt thích", "Bình luận", "Lượt chia sẻ", "Người theo dõi mới", "Lượt nhấp từ video đến LIVE", "Lượt hiển thị sản phẩm", "Lượt nhấp sản phẩm", "Số khách hàng độc nhất", "Đơn hàng SKU đã ghi nhận", "Đơn hàng SKU từ video", "Đơn hàng SKU gián tiếp từ video", "Số món bán ra ghi nhận vào video", "Số món bán ra từ video", "Số món bán ra gián tiếp từ video", "GMV đến từ video (₫)", "GMV video (₫)", "GMV gián tiếp của video (₫)", "GPM (₫)", "Tỷ lệ nhấp (Video)", "Tỷ lệ nhấp từ video đến LIVE", "Tỷ lệ xem hết video", "CTOR (đơn hàng SKU)", "Chẩn đoán"];
const video = (id: string, title: string, views: number, clicks: number, orders: number, gmv: number) => {
  const r: unknown[] = Array(32).fill("0");
  Object.assign(r, { 0: "kenh.a", 2: title, 3: id, 4: "2026/11/02 10:00:00", 7: "(dài)", 8: String(views), 15: String(clicks), 17: String(orders), 23: String(gmv) });
  return r;
};
const CREATOR_VI = ["Tên nhà sáng tạo", "GMV nhờ nhà sáng tạo", "GMV nhờ buổi LIVE của nhà sáng tạo", "GMV đến từ video liên kết", "Hoàn tiền", "Đơn hàng đã ghi nhận", "Số món bán ra nhờ nhà sáng tạo", "Số món đã hoàn tiền", "AOV", "GMV nhờ thẻ sản phẩm liên kết", "CTOR", "Buổi LIVE", "Video", "Tổng số nội dung hàng mẫu", "Hàng mẫu đã vận chuyển", "Sản phẩm đã thêm vào trang trưng bày", "CTR", "Lượt hiển thị sản phẩm", "Lượt xem video", "Khách hàng", "Sản phẩm bán ra", "Hoa hồng ước tính"];
const creator = (name: string, gmv: string, live: string, vid: string, card: string, orders: string) => {
  const r: unknown[] = Array(22).fill("0");
  Object.assign(r, { 0: name, 1: gmv, 2: live, 3: vid, 5: orders, 9: card, 21: "999.999₫" });
  return r;
};
const CARD_VI = ["Thời gian", "Lượt xem", "Người xem", "Lượt nhấp độc nhất", "Lượt nhấp", "Lượt nhấp vào Thêm vào giỏ hàng", "Người dùng Thêm vào giỏ hàng", "Khách hàng", "Đơn hàng SKU đã ghi nhận", "GMV nhờ thẻ sản phẩm (₫)", "GMV quy ra từ nội dung (₫)", "Tỷ lệ từ xem đến thanh toán", "Tỷ lệ từ xem đến nhấp", "Tỷ lệ từ nhấp đến thêm vào giỏ", "Tỷ lệ từ nhấp đến thanh toán", "Tỷ lệ từ thêm vào giỏ đến thanh toán"];
const CARD_EN = ["Time", "Views", "Viewers", "Unique Clicks", "Clicks", "Add to cart clicks", "Add To Cart User", "Customers", "Attributed SKU orders", "Product card-attributed GMV (₫)", "Content GMV (₫)", "a", "b", "c", "d", "e"];
const cardDay = (d: string, buyers: number) => [d, "3000", "1000", "100", "150", "30", "20", String(buyers), String(buyers), "2000000", "0", "0.4%", "10%", "20%", "4%", "20%"];

describe("ba file TikTok mới", () => {
  test("đọc số kiểu Việt và số trần", () => {
    expect([readNum("7.285.327₫"), readNum("3.83%"), readNum("2815476"), readNum(null), readNum("0₫")]).toEqual([7285327, 3.83, 2815476, 0, 0]);
  });
  test("video: đọc kỳ trong file, bỏ dòng trùng, tìm đúng video nhiều bấm không đơn, không lưu cột mô tả dài", async () => {
    const f = await read([META, [], VIDEO_VI, video("1", "Bán chạy #abc", 9000, 200, 10, 5e6), video("1", "Bán chạy #abc", 5000, 100, 5, 2e6), video("2", "Kẹt", 8000, 150, 0, 0), video("3", "Ít bấm", 100, 5, 0, 0)], "tiktok_video_performance");
    expect([f.periodStart, f.periodEnd, f.rows.length]).toEqual(["2026-11-01", "2026-11-30", 4]);
    expect(JSON.stringify(f.rows)).not.toContain("(dài)");
    const v = buildVideoSlice(f.columns, f.rows, P)!;
    expect(v).toMatchObject({ videos: 3, selling: 1, clicks: 355, orders: 10, gmv: 5e6 });
    expect(v.top.map((x) => x.title)).toEqual(["Bán chạy"]);
    expect(v.stuck.map((x) => x.title)).toEqual(["Kẹt"]);
    expect(videoIssue(v)!.goal).toBe("2,8 đơn trên 100 lượt bấm, bằng mức chung của video");
  });
  test("creator: kỳ lấy ở tên file, bỏ dòng giải thích, không giữ hoa hồng", async () => {
    const rows = [CREATOR_VI, ["", "GMV đến từ khách…"], creator("a", "7.000.000₫", "3.000.000₫", "4.000.000₫", "0₫", "7"), creator("b", "0₫", "0₫", "0₫", "0₫", "0")];
    const f = await read(rows, "transaction_analysis_creator_list", "Transaction_Analysis_Creator_List_20261101-20261130.xlsx");
    expect([f.periodStart, f.periodEnd, f.rows.length]).toEqual(["2026-11-01", "2026-11-30", 2]);
    const c = buildCreatorSlice(f.columns, f.rows, P)!;
    expect(c).toMatchObject({ creators: 2, selling: 1, gmv: 7e6, live: 3e6, video: 4e6 });
    expect(JSON.stringify(c)).not.toContain("999999");
    await expect(read(rows, "transaction_analysis_creator_list", "doi-ten.xlsx")).rejects.toThrow("Giữ nguyên tên file");
  });
  test("Product card: bản Việt và bản Anh ra cùng số; chỉ lấy ngày trong tháng", async () => {
    const days = [cardDay("2026-10-31", 9), cardDay("2026-11-01", 4), cardDay("2026-11-02", 6)];
    const [vi1, en] = await Promise.all([CARD_VI, CARD_EN].map((h) => read([META, [], h, ...days], "product_card_traffic_stats")));
    const steps = cardSteps(buildCardSlice(vi1.columns, vi1.rows, P));
    expect(steps).toEqual({ viewers: 2000, clickers: 200, cartUsers: 40, buyers: 10, orders: 10, gmv: 4e6 });
    expect(cardSteps(buildCardSlice(en.columns, en.rows, P))).toEqual(steps);
  });
  test("nhầm file thì báo tên file cần tải", async () => {
    await expect(read([META, [], CARD_VI, cardDay("2026-11-01", 1)], "tiktok_video_performance")).rejects.toThrow("Không tìm thấy dòng tiêu đề");
  });
});

describe("vì sao GMV đổi", () => {
  const f = (key: string, prev: number | null, cur: number | null) => ({ key, label: key, prev, cur, fmt: String });
  test("các phần cộng lại đúng bằng mức đổi; thiếu một yếu tố thì không tách", () => {
    const c = whyChain(100e6, 60e6, [f("khách", 1000, 500), f("đơn", 1, 1.2), f("giá", 100e3, 100e3)])!;
    expect(c.factors.reduce((a, x) => a + x.money, 0)).toBeCloseTo(-40e6);
    expect(whySentence("Total GMV", c, "T10")).toMatch(/^Total GMV giảm 40M \(−40%\) so với T10\. Lý do lớn nhất: khách −50%, mất .+; đơn \+20%, bù lại/);
    expect(whyChain(100e6, 60e6, [f("khách", null, 500), f("đơn", 1, 1)])).toBeNull();
    expect(whyChain(0, 60e6, [f("khách", 1, 1)])).toBeNull();
  });
  test("kênh: thiếu số một tháng thì bỏ, không tính là 0", () => {
    const d = channelDeltas([{ key: "a", label: "Video", prev: 10e6, cur: 40e6 }, { key: "b", label: "Affiliate", prev: null, cur: 50e6 }, { key: "c", label: "Product card", prev: 60e6, cur: 10e6 }]);
    expect(d.map((x) => x.key)).toEqual(["c", "a"]);
    expect(channelSentence(d, "T10")).toBe("Product card giảm 50M (−83%), đổi nhiều nhất so với T10; Video tăng 30M (+300%).");
    expect(channelSentence([], "T10")).toBeNull();
  });
  test("sản phẩm: mã vắng mặt chỉ tính 0 khi danh sách đủ; khác số ngày thì quy về cùng số ngày; file nhiều tháng thì không so", () => {
    const s = (items: [string, number][], sellingSkus: number, end = "2026-11-30", start = "2026-11-01") => ({ hasAnyBatch: true, items: items.map(([name, gmv]) => ({ name, gmv })), sellingSkus, periodStart: start, periodEnd: end, spansBeyondMonth: false }) as never;
    const full = skuDeltas(s([["A", 10], ["B", 50]], 2), s([["A", 40]], 1, "2026-10-30", "2026-10-01"))!;
    expect(full.up.map((x) => [x.name, x.delta])).toEqual([["B", 50]]);
    expect(full.down.map((x) => [x.name, x.delta])).toEqual([["A", -30]]);
    expect(skuDeltas(s([["B", 50]], 1), s([["A", 40]], 9, "2026-10-30", "2026-10-01"))!.up).toEqual([]);
    const half = skuDeltas(s([["A", 10]], 1, "2026-11-15"), s([["A", 40]], 1, "2026-10-30", "2026-10-01"))!;
    expect(half.down[0].prev).toBe(20);
    expect(skuDeltas({ ...(s([["A", 1]], 1) as object), spansBeyondMonth: true } as never, s([["A", 2]], 1))).toBeNull();
  });
  test("Product card: nêu bước yếu đi nhiều nhất, cả tiếng Anh", () => {
    const now = { viewers: 1000, clickers: 100, cartUsers: 20, buyers: 4, orders: 4, gmv: 1 }, before = { ...now, buyers: 10 };
    expect(cardSentence(now, before, "T10")).toContain("thêm giỏ rồi mua, −60%");
    expect(cardSentence(now, now, "T10")).not.toContain("yếu đi");
    setDisplayLang("en");
    expect(cardSentence(now, before, "Oct")).toBe("Of 100 Product card viewers: 10,0 click, 0,40 buy. Weakest step vs Oct: cart to purchase, −60%.".replace("10,0", cardSentence(now, null, "Oct").match(/viewers: (\S+)/)![1]).replace("0,40", cardSentence(now, null, "Oct").match(/click, (\S+)/)![1]));
  });
});

describe("tên sản phẩm trong câu và việc đẩy sản phẩm dễ bán", () => {
  test("bỏ phần quảng cáo sau dung tích, giữ phần màu ở cuối", () => {
    expect(said("Thùng 24 Chai Nước Ion 450mL Cân Bằng Tự Nhiên")).toBe("Thùng 24 Chai Nước Ion 450mL");
    // Tên dài: cắt phần đầu ở ranh giới chữ, giữ nguyên màu.
    const long = (c: string) => said(`Áo Thể Thao Franklin Chính Hãng Nam Nữ Cao Cấp | Athletic Fit | ${c}`);
    expect(long("Xanh Navy/Hồng (Vice City)")).toBe("Áo Thể Thao Franklin… | Xanh Navy/Hồng (Vice City)");
    expect(said("Combo 10 Quần Lót Nữ Thun Lạnh VERA thoáng mát, thoải mái cả ngày")).toBe("Combo 10 Quần Lót Nữ Thun Lạnh VERA thoáng mát, thoải…");
    expect(said("Áo Thể Thao Nam Nữ | Fit | Đen/Xám")).not.toBe(said("Áo Thể Thao Nam Nữ | Fit | Trắng/Đen"));
  });
  test("không có sản phẩm dễ mua thì không sinh việc", () => {
    expect(pushIssue(null)).toBeNull();
  });
  test("nguồn Shopee dịch sang tên tiếng Anh, nguồn lạ giữ nguyên", () => {
    expect(shopeeSourceEn("Đề xuất")).toBe("Recommendation");
    expect(shopeeSourceEn("Nguồn lạ")).toBe("Nguồn lạ");
  });
});
