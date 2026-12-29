// Lịch chiến dịch TikTok Shop Q1/2027 (ngoại lệ Tết) — chỉ TikTok; Shopee giữ lịch chung. Bản SQL: migration 0277.
import { describe, expect, test } from "vitest";
import { campBucketLabel, campNames, ddayPosition, getCampaignDayInfo, resolveCampBucketType } from "../src/lib/campaignDays";
import { eachDay } from "../src/lib/dateUtils";
const monthEndOf = (first: string) => new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).toISOString().slice(0, 10);
import { saleDayOf } from "../src/lib/gmvForecast";
import { campBars } from "../src/lib/timeline/build";
import type { SchedulePlatform } from "../src/lib/reportPlatform";

const daysOf = (month: string, platform: SchedulePlatform) => {
  const out: Record<string, number[]> = {};
  for (const d of eachDay(`${month}-01`, monthEndOf(`${month}-01`))) {
    const b = resolveCampBucketType(d, platform);
    if (b !== "daily") (out[b] ??= []).push(Number(d.slice(8)));
  }
  return out;
};
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

describe("lịch TikTok Q1/2027", () => {
  test("đúng theo lịch sàn công bố", () => {
    expect(daysOf("2027-01", "TikTok")).toEqual({ midmonth: range(13, 25) });
    expect(daysOf("2027-02", "TikTok")).toEqual({ payday: [24, 25], dday: [26, 27, 28] });
    expect(daysOf("2027-03", "TikTok")).toEqual({ dday: [1, 2, 3], midmonth: [13, 14, 15], payday: [24, 25] });
  });
  test("Shopee và các tháng ngoài bảng giữ lịch chung", () => {
    expect(daysOf("2027-01", "Shopee")).toEqual({ dday: [1, 31], midmonth: [13, 14, 15], payday: [23, 24, 25] });
    expect(daysOf("2027-04", "TikTok")).toEqual(daysOf("2027-04", "Shopee"));
    expect(daysOf("2026-11", "TikTok")).toEqual(daysOf("2026-11", "Shopee"));
  });
  test("không còn D-Day 1.1: 30–31/12 và 1/1 là ngày thường trên TikTok", () => {
    expect(daysOf("2026-12", "TikTok")).toEqual({ dday: [10, 11, 12], midmonth: [13, 14, 15], payday: [23, 24, 25] });
    expect(["2026-12-30", "2026-12-31", "2027-01-01"].map((d) => resolveCampBucketType(d, "TikTok"))).toEqual(["daily", "daily", "daily"]);
    expect(daysOf("2026-12", "Shopee").dday).toEqual([10, 11, 12, 30, 31]);
  });
  test("tên đợt Sắm Tết, chỉ ở TikTok tháng 1", () => {
    expect(getCampaignDayInfo("2027-01-18", "TikTok")).toMatchObject({ shortLabel: "Sắm Tết", spanIndex: 5, spanLength: 13 });
    expect(campBucketLabel("midmonth", "2027-01", "TikTok")).toBe("Sắm Tết (13-25)");
    expect(campBucketLabel("midmonth", "2027-01", "Shopee")).toBe("Mid-Month (13-15)");
  });
  test("3.3 pre-sale chấm như ngày khởi động, không phải ngày đôi", () => {
    expect(["2027-02-26", "2027-02-28", "2027-03-03"].map((d) => ddayPosition(d, "TikTok"))).toEqual([0, 0, 2]);
    expect(saleDayOf("2027-02-28", "TikTok")).toBe("pre");
    expect(saleDayOf("2027-03-03", "TikTok")).toBe("double");
  });
  test("khung nhập tay của Kế Hoạch Tháng vẫn thắng lịch sàn", () => {
    const camp = { midmonth: { start: "2027-01-13", end: "2027-01-15" } };
    expect(resolveCampBucketType("2027-01-14", "TikTok", camp)).toBe("midmonth");
    expect(resolveCampBucketType("2027-01-20", "TikTok", camp)).toBe("daily");
  });
});

test("bảng tên loại ngày của màn hình đổi theo tháng và sàn", () => {
  const base = { daily: "Daily", midmonth: "Mid-Month", dday: "D-Day" };
  expect(campNames(base, "2027-01", "TikTok")).toEqual({ ...base, midmonth: "Sắm Tết" });
  expect(campNames(base, "2027-02", "TikTok").dday).toBe("3.3 Pre-sale");
  expect(campNames(base, "2027-01", "Shopee")).toBe(base);
  expect(campNames(base, "2027-03", "TikTok")).toBe(base);
  const bars = campBars("2027-01-10", "2027-02-02", "TikTok", () => undefined);
  expect(bars.map((b) => [b.name, b.start, b.end])).toEqual([["Sắm Tết", "2027-01-13", "2027-01-25"]]);
});
