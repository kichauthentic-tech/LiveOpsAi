import { describe, expect, it } from "vitest";
import { isCampaignFile, parseCampaigns, readCampaignRows, CAMPAIGN_COLS } from "../src/lib/dataraw/platformCampaigns";
import { campaignName, flashSlot, latestCampaigns, mergeFlash, platformBars, platformFindings, shopeeFlashBars, slotText } from "../src/lib/timeline/platform";
import { changePoints } from "../src/lib/timeline/build";
import { promoBars, readPromos } from "../src/lib/timeline/promos";
import type { TimelineBar, TimelineDay } from "../src/lib/timeline/types";

// Số liệu GIẢ (repo công khai).
const file = (rows: unknown[][], start = "2026-12-01", end = "2026-12-26") => [["\uFEFFKỳ", start, end], [...CAMPAIGN_COLS], ...rows];
const reg = (name: string, a: string, z: string, n = 5, live = 0) => ["Đăng ký", name, `${a} 07:00`, `${z} 07:00`, "", n, live, "", ""];
const res = (name: string, a: string, z: string, n: number | "", v: number | "") => ["Kết quả", name, `${a} 00:00`, `${z} 00:00`, "", "", "", n, v];
const ROWS = [
  reg("【VN】Flash Sale Mỗi Ngày--Năm 2026", "2026-01-01", "2026-12-31", 9),
  reg("[TikTok Shop 12.12] VOUCHER A (UPSIZED)", "2026-12-03", "2026-12-16", 8), reg("[TikTok Shop 12.12] VOUCHER B - CHỈ CHO SELLER", "2026-12-03", "2026-12-16", 4),
  reg("[TikTok Shop 11.11] VOUCHER A", "2026-11-03", "2026-11-16"), reg("[TikTok Shop 10.10] VOUCHER B", "2026-10-07", "2026-10-11"),
  res("[TikTok Shop 12.12] SPECIAL", "2026-12-03", "2026-12-16", 4, 4e6), res("[TikTok Shop 12.12] CO-FUNDED", "2026-12-03", "2026-12-16", 2, 2e6),
  res("TikTok Shop 11.11", "2026-11-03", "2026-11-16", "", ""), res("[TikTok Shop 10.10] CO-FUNDED", "2026-10-07", "2026-10-11", 30, 30e6),
  ["Chờ xác nhận", "Sàn mời", "2026-12-26 00:00", "2026-12-26 00:00", "", 7, "", "", ""]
];
const bars = () => platformBars(readCampaignRows(parseCampaigns(file(ROWS)).rows), "2026-12-26");
const day = (n: number, gmv = 10e6): TimelineDay => ({ date: `2026-12-${String(n).padStart(2, "0")}`, gmv, live: gmv, card: 0, other: 0, orders: 5, visitors: 100, platformPct: 10, ads: null, hours: 4, zeroHours: 0, liveGmv: gmv });
const DAYS = Array.from({ length: 26 }, (_, i) => day(i + 1));

describe("file campaign sàn", () => {
  it("đọc kỳ và dòng, từ chối file lạ và file hai tháng", () => {
    expect(isCampaignFile(file(ROWS))).toBe(true);
    expect(isCampaignFile([["Ngày", "ID SKU"]])).toBe(false);
    const p = parseCampaigns(file(ROWS));
    expect([p.periodStart, p.periodEnd, p.rows.length]).toEqual(["2026-12-01", "2026-12-26", 10]);
    expect(() => parseCampaigns(file(ROWS, "2026-11-01"))).toThrow(/đúng một tháng/);
    expect(() => parseCampaigns([["a"]])).toThrow(/khuôn/);
  });
  it("tháng không đăng ký gì vẫn lưu được, và không vẽ gì", () => {
    const p = parseCampaigns(file([]));
    expect(p.rows).toHaveLength(1);
    expect(platformBars(readCampaignRows(p.rows), "2026-12-26")).toEqual([]);
  });
  it("cùng campaign ở hai file thì giữ bản mới", () => {
    const at = (n: number) => readCampaignRows(parseCampaigns(file([res("[12.12] X", "2026-12-03", "2026-12-16", n, n)])).rows);
    expect(latestCampaigns([{ month: "2026-12", rows: at(9) }, { month: "2026-11", rows: at(1) }]).map((r) => r.orders)).toEqual([9]);
  });
});

describe("dòng Campaign sàn", () => {
  it("một đợt voucher một thanh, đơn cộng các voucher của đợt; sàn không có số thì không ghi 0", () => {
    const b = bars();
    expect(b.map((x) => [x.name, x.orders])).toEqual([["Flash Sale Mỗi Ngày", null], ["Voucher sàn 10.10", 30], ["Voucher sàn 11.11", null], ["Voucher sàn 12.12", 6]]);
    expect(b[3].detail).toBe("Voucher a (upsized) 8 sản phẩm, Voucher b 4 sản phẩm");
  });
  it("campaign còn mở mà sản phẩm hết hạn hết thì đánh dấu, đã qua ngày kết thúc thì không", () => {
    expect(bars().map((x) => !!x.idle)).toEqual([true, false, false, false]);
  });
  it("tên campaign bỏ nhãn và phần quảng cáo", () => {
    expect(campaignName("【VN】Mega Flash Sale l Siêu Chiến Dịch Quý 4-2026. Tiếp theo: X")).toBe("Mega Flash Sale");
    expect(campaignName("Livestream Push (M)")).toBe("Livestream Push (M)");
  });
  it("nhận xét: so với đợt trước, campaign hết sản phẩm, lời mời chờ xác nhận", () => {
    const f = platformFindings(DAYS, bars(), [], "GMV", 7);
    expect(f[0].title).toBe("Voucher sàn 12.12 chỉ ra 6 đơn trong 14 ngày, đợt 10.10 ra 30 đơn trong 5 ngày");
    expect(f[0].body).toContain("Bán được 6,0M, bằng 4,3% GMV toàn shop những ngày đó.");
    expect(f[1].title).toBe("1 campaign sàn còn mở mà shop hết sản phẩm");
    expect(f[1].body).toContain("7 lời mời");
    expect([f[1].start, f[1].end]).toEqual(["2026-12-01", "2026-12-26"]);
  });
  it("campaign hết sản phẩm và khung 0 đơn không tạo mốc", () => {
    const flash: TimelineBar = { id: "f", lane: "flash", name: "Flash Sale", start: "2026-12-12", end: "2026-12-13", orders: 0, gmv: 0 };
    const idle: TimelineBar = { ...flash, id: "i", lane: "platform", name: "Mega", idle: true, orders: null };
    expect(changePoints(DAYS, [flash, idle])).toEqual([]);
  });
});

describe("khung Flash Sale", () => {
  it("đọc giờ, qua nửa đêm ghi 24h", () => {
    expect(flashSlot("2026-12-12 20:00", "2026-12-12 22:00")).toEqual({ date: "2026-12-12", from: "20h", to: "22h" });
    expect(flashSlot("2026-12-12 20:00", "2026-12-12 23:59")?.to).toBe("24h");
    expect(flashSlot("2026-12-12 21:30", "2026-12-13 00:00")).toEqual({ date: "2026-12-12", from: "21h30", to: "24h" });
    expect(slotText([{ date: "2026-12-12", from: "12h", to: "14h" }, { date: "2026-12-12", from: "0h", to: "2h" }], 1)).toBe("12/12: 0h–2h và 1 khung khác");
  });
  it("TikTok: khung 0 đơn trong file khuyến mãi vẫn hiện, các ngày liền nhau gộp một thanh", () => {
    const columns = ["ID", "Tên khuyến mãi", "Trạng thái", "Thời gian khuyến mãi", "Đơn hàng", "GMV"].map((k) => ({ key: k, label: k }));
    const row = (id: string, name: string, p: string) => ({ ID: id, "Tên khuyến mãi": name, "Trạng thái": "expired", "Thời gian khuyến mãi": p, "Đơn hàng": 0, GMV: 0 });
    const promos = readPromos(columns, [row("1", "FLASH - 12h - Gio vang", "2026-12-12 12:00 - 2026-12-12 14:00"), row("2", "FLASH SALE 20H", "2026-12-12 20:00 - 2026-12-12 21:59"), row("3", "FLASH SALE 13", "2026-12-13 20:00 - 2026-12-13 22:00"), row("4", "FLASH SALE 15", "2026-12-15 20:00 - 2026-12-15 22:00")]);
    const b = promoBars([{ month: "2026-12", promos }], ["2026-12"]).bars;
    expect(b.map((x) => [x.lane, x.start, x.end, x.orders, x.count])).toEqual([["flash", "2026-12-12", "2026-12-13", 0, 3], ["flash", "2026-12-15", "2026-12-15", 0, undefined]]);
    expect(b[0].detail).toBe("12/12: 12h–14h, 20h–22h; 13/12: 20h–22h");
    const f = platformFindings(DAYS, [], b, "GMV");
    expect(f.map((x) => x.title)).toEqual(["4 khung Flash Sale không có đơn nào"]);
  });
  it("Shopee: giờ từ danh sách khung, đơn từ file theo ngày; ngày chưa có file thì không ghi 0", () => {
    const rows = readCampaignRows(parseCampaigns(file([["Flash sale", "F", "2026-12-12 21:00", "2026-12-12 21:30", "", 10, "", "", ""], ["Flash sale", "F", "2026-12-20 12:00", "2026-12-20 13:00", "", 10, "", "", ""]])).rows);
    const b = shopeeFlashBars(rows, new Map([["2026-12-11", { orders: 0, sales: 0, views: 10, clicks: 1 }], ["2026-12-12", { orders: 0, sales: 0, views: 40, clicks: 3 }]]));
    expect(b.map((x) => x.orders)).toEqual([0, null]);
    const f = platformFindings(DAYS, [], b, "doanh số");
    expect(f[0].title).toBe("1 khung Flash Sale không có đơn nào");
    expect(f[0].body).toBe("12/12: 21h–21h30. 50 lượt xem, 4 lượt nhấp.");
  });
  it("khung ra đơn thì không bị nói là 0", () => {
    const b = mergeFlash([{ id: "a", lane: "flash", name: "Flash Sale", start: "2026-12-12", end: "2026-12-12", orders: 3, gmv: 1 }]);
    expect(platformFindings(DAYS, [], b, "GMV")).toEqual([]);
  });
});
