// 2 file TikTok Ads theo chiến dịch × ngày ("Live campaign data" + "Product campaign data", VERA 01–29/11/2026, giao diện
// tiếng Việt) → cộng theo ngày thành cùng khuôn "Campaign overview data". Mẫu = file thật; LIVE đã bỏ bớt dòng toàn 0
// (file gốc 18.357 dòng, chỉ 89 dòng có số) — tổng không đổi.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  adsMonthStats, adsSplitTotals, detectTikTokCampaignDayFile, mergeTikTokCampaignDayFiles, parseAdsCampaignOverview, readAdsDays
} from "../src/lib/dataraw/adsCampaignOverview";

const read = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/tiktok-ads/${f}`, import.meta.url), "utf-8")) as unknown[][];
const LIVE = read("vera-t11-live-campaign-day.json");
const PROD = read("vera-t11-product-campaign-day.json");

describe("2 file Live + Product campaign data theo ngày", () => {
  test("nhận đúng loại", () => {
    expect(detectTikTokCampaignDayFile(LIVE)).toBe("live");
    expect(detectTikTokCampaignDayFile(PROD)).toBe("product");
    // bản gộp cả kỳ (không có cột ngày) và file tổng thì không phải
    expect(detectTikTokCampaignDayFile([["ID chiến dịch", "Tên chiến dịch", "Chi phí"]])).toBeNull();
    expect(detectTikTokCampaignDayFile([["Theo ngày", "Chi phí"]])).toBeNull();
  });

  test("cộng theo ngày: 29 ngày, tổng khớp từng file, report đọc được như file tổng", () => {
    const p = mergeTikTokCampaignDayFiles([{ kind: "product", rows: PROD }, { kind: "live", rows: LIVE }]);
    expect(p.periodStart).toBe("2026-11-01");
    expect(p.periodEnd).toBe("2026-11-29");
    expect(p.rows).toHaveLength(29);
    const s = adsMonthStats(readAdsDays(p.columns, p.rows));
    expect(s.days).toHaveLength(29);
    expect(s.cost).toBe(67789849 + 44370062);
    expect(Math.abs(s.revenue - (904886146 + 680276371))).toBeLessThanOrEqual(29); // làm tròn từng ngày
    expect(s.orders).toBe(3759 + 2456);
    const d11 = s.days.find((d) => d.date === "2026-11-11")!;
    expect(d11.cost).toBe(13506186);
    expect(d11.orders).toBe(965);
    const split = adsSplitTotals(p.rows)!;
    expect(split.live.cost).toBe(67789849);
    expect(split.product.cost).toBe(44370062);
    expect(split.live.orders + split.product.orders).toBe(s.orders);
  });

  test("thiếu một file hoặc trùng loại thì chặn", () => {
    expect(() => mergeTikTokCampaignDayFiles([{ kind: "live", rows: LIVE }])).toThrow(/thiếu file "Product campaign data"/);
    expect(() => mergeTikTokCampaignDayFiles([{ kind: "product", rows: PROD }])).toThrow(/thiếu file "Live campaign data"/);
    expect(() => mergeTikTokCampaignDayFiles([{ kind: "live", rows: LIVE }, { kind: "live", rows: LIVE }, { kind: "product", rows: PROD }])).toThrow(/Có 2 file/);
  });

  test("thả 1 file theo ngày vào parser file tổng thì nói rõ cần cả 2 file", () => {
    expect(() => parseAdsCampaignOverview(LIVE)).toThrow(/Thả CẢ 2 file/);
  });

  test("file tổng thì không có phần tách LIVE/Product", () => {
    expect(adsSplitTotals([{ "Theo ngày": "2026-11-01", "Chi phí": 1 }])).toBeNull();
  });
});
