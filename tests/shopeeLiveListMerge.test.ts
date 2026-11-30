import { describe, expect, it } from "vitest";
import { liveListNeedsMerge, mergeShopeeLiveList, readShopeeStreams } from "../src/lib/dataraw/shopeeFiles";
import { pickMostOverlap } from "../src/lib/dataraw/batchPick";
import type { ParsedDataRawImport } from "../src/lib/dataraw/parseDataRawExcel";

// 30/11: VERA Shopee — file 30–31/10 up ngày 01/11 đã THAY batch 01–29/10 (59 phiên) ⇒ report T11 mất cột T10.

const row = (start: string, sales: string, viewers: number) => ({
  "Data Period": "x",
  "No.": 0,
  "Livestream Name": "SALE CUỐI THÁNG",
  "Start Time": start,
  "Duration:": "02:00:00",
  Viewers: viewers,
  "Sales(Placed Order)": sales,
  "Sales(Confirmed Order)": sales
});

const oct1to29 = [row("29-10-2026 17:00", "-", 444), row("29-10-2026 10:59", "-", 1640), row("28-10-2026 18:00", "₫9.000.000", 3769), row("01-10-2026 11:00", "₫2.000.000", 900)];
const file30to31: ParsedDataRawImport = {
  periodLabel: "2026-10-30 ~ 2026-10-31",
  periodStart: "2026-10-30",
  periodEnd: "2026-10-31",
  columns: [],
  rows: [row("31-10-2026 16:59", "₫7.211.400", 3312), row("30-10-2026 10:58", "₫3.527.470", 1084)]
};

describe("Live List Shopee: file lệch kỳ thì ghép, không thay", () => {
  it("file 30–31/10 không phủ bản 01–29/10 ⇒ cần ghép; file 01–31/10 phủ hết ⇒ thay như cũ", () => {
    const old = { periodStart: "2026-10-01", periodEnd: "2026-10-29" };
    expect(liveListNeedsMerge(old, file30to31)).toBe(true);
    expect(liveListNeedsMerge(old, { periodStart: "2026-10-01", periodEnd: "2026-10-31" })).toBe(false);
    expect(liveListNeedsMerge(old, { periodStart: "2026-10-01", periodEnd: "2026-10-20" })).toBe(true);
    expect(liveListNeedsMerge(undefined, file30to31)).toBe(false);
  });

  it("giữ phiên cũ, thêm phiên mới, kỳ mở rộng 01–31/10, No. đánh lại mới → cũ", () => {
    const m = mergeShopeeLiveList(oct1to29, file30to31);
    expect(m.rows).toHaveLength(6);
    expect(m.periodStart).toBe("2026-10-01");
    expect(m.periodEnd).toBe("2026-10-31");
    expect(m.merged).toEqual({ kept: 4, fromFile: 2 });
    expect(m.rows.map((r) => r["No."])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(m.rows[0]["Start Time"]).toBe("31-10-2026 16:59");
    const streams = readShopeeStreams(m.rows);
    expect(streams.filter((s) => Number(s.date.slice(8)) <= 29)).toHaveLength(4);
  });

  it("phiên trùng giờ bắt đầu lấy số file mới (29/10 tải lúc còn '-' được thay bằng số chốt)", () => {
    const later: ParsedDataRawImport = { ...file30to31, periodStart: "2026-10-29", rows: [row("29-10-2026 10:59", "₫5.000.000", 1700), ...file30to31.rows] };
    const m = mergeShopeeLiveList(oct1to29, later);
    expect(m.rows).toHaveLength(6);
    expect(m.merged).toEqual({ kept: 3, fromFile: 3 });
    const s = readShopeeStreams(m.rows).find((x) => x.date === "2026-10-29" && x.time === "10:59")!;
    expect(s.salesPlaced).toBe(5_000_000);
  });
});

describe("pickMostOverlap: batch phủ nhiều ngày của tháng nhất", () => {
  const b = (period_start: string, period_end: string, imported_at = "2026-11-01T00:00:00Z") => ({ period_start, period_end, imported_at });

  it("tháng 10: batch 01–29/10 thắng batch 30/10–29/11 dù kết thúc sớm hơn", () => {
    const oct = b("2026-10-01", "2026-10-29");
    expect(pickMostOverlap([b("2026-10-30", "2026-11-29"), oct], "2026-10-01", "2026-10-31")).toBe(oct);
  });

  it("tháng 30 ngày gọi với đuôi -31 vẫn đếm đúng; bằng ngày thì lấy batch kết thúc muộn rồi tải sau", () => {
    const nov = b("2026-11-01", "2026-11-29");
    expect(pickMostOverlap([b("2026-11-30", "2026-12-31"), nov], "2026-11-01", "2026-11-31")).toBe(nov);
    const older = b("2026-10-01", "2026-10-31", "2026-10-29T00:00:00Z");
    const newer = b("2026-10-01", "2026-10-31", "2026-11-02T00:00:00Z");
    expect(pickMostOverlap([older, newer], "2026-10-01", "2026-10-31")).toBe(newer);
    const wide = b("2026-05-04", "2026-11-02");
    expect(pickMostOverlap([older, wide], "2026-10-01", "2026-10-31")).toBe(wide);
  });
});

describe("report Shopee: Live List tháng trước đổi ⇒ report tháng này không còn 'Đã mới nhất'", () => {
  it("shopeeHistoryStampsFor chỉ lấy Live List phủ 3 tháng trước, không lấy tháng report", async () => {
    const { shopeeHistoryStampsFor } = await import("../src/lib/report/shopeeSnapshot");
    const imp = (id: string, reportType: string, periodStart: string, periodEnd: string) => ({ id, reportType, periodStart, periodEnd, importedAt: "t" });
    const stamps = shopeeHistoryStampsFor(
      [imp("jul", "shopee_live_list", "2026-07-01", "2026-07-31"), imp("aug", "shopee_live_list", "2026-08-01", "2026-08-31"), imp("oct", "shopee_live_list", "2026-10-01", "2026-10-31"), imp("nov", "shopee_live_list", "2026-11-01", "2026-11-29"), imp("octd", "shopee_daily", "2026-10-01", "2026-10-28")] as never,
      "2026-11"
    );
    expect(stamps).toEqual(["aug@t", "oct@t"]);
  });

  it("dấu lịch sử gồm cả 5 file cả shop của 2 tháng trước (Kênh bán đọc thẳng file khi tháng đó chưa có report)", async () => {
    const { shopeeHistoryStampsFor } = await import("../src/lib/report/shopeeSnapshot");
    const imp = (id: string, reportType: string, periodStart: string, periodEnd: string) => ({ id, reportType, periodStart, periodEnd, importedAt: "t" });
    const stamps = shopeeHistoryStampsFor(
      [imp("s8", "shopee_shop_stats", "2026-08-01", "2026-08-31"), imp("s9", "shopee_shop_stats", "2026-09-01", "2026-09-30"), imp("v10", "shopee_voucher", "2026-10-01", "2026-10-30"), imp("s11", "shopee_shop_stats", "2026-11-01", "2026-11-26")] as never,
      "2026-11"
    );
    expect(stamps).toEqual(["s9@t", "v10@t"]);
  });

  it("freshness: bản chụp có historyStamps mà Live List tháng trước đổi ⇒ filesChanged; bản chụp cũ không có ⇒ không báo", async () => {
    const { shopeeSnapshotFreshness, shopeeSessionsSig } = await import("../src/lib/report/shopeeSnapshot");
    const base = { brandId: "b", month: "2026-11", stamps: ["a@1"], sessionsSig: shopeeSessionsSig([], "b", "2026-11"), version: 0 } as never as Parameters<typeof shopeeSnapshotFreshness>[0];
    const live = { sessions: [], stamps: ["a@1"], historyStamps: ["oct@2"] };
    expect(shopeeSnapshotFreshness({ ...base, historyStamps: ["oct@1"] }, live).filesChanged).toBe(true);
    expect(shopeeSnapshotFreshness({ ...base, historyStamps: ["oct@2"] }, live).filesChanged).toBe(false);
    // bản chụp cũ (không historyStamps): file lịch sử up TRƯỚC lúc chốt ⇒ không báo; up SAU ⇒ báo
    const old = { ...base, computedAt: "2026-11-06T01:06:14.82+00:00" } as typeof base;
    expect(shopeeSnapshotFreshness(old, { ...live, historyStamps: ["oct@2026-10-29T10:41:55.999+00:00"] }).filesChanged).toBe(false);
    expect(shopeeSnapshotFreshness(old, { ...live, historyStamps: ["sep@2026-11-30T08:00:00+00:00"] }).filesChanged).toBe(true);
  });
});
