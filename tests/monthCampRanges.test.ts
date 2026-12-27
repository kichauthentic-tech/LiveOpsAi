// Analytics / phần thay đổi của Report Tháng chỉ đọc khoảng ngày campaign (27/12), không kéo cả lưới ca của kế hoạch.
import { beforeEach, expect, test, vi } from "vitest";
import fs from "node:fs";

let rows: Record<string, unknown>[] = [];
let selected = "";
vi.mock("../src/lib/supabaseClient", () => ({
  supabase: {
    from: () => {
      const q = {
        select: (c: string) => ((selected = c), q),
        eq: () => q,
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok)
      };
      return q;
    }
  }
}));
const { fetchMonthCampRanges } = await import("../src/lib/db/monthPlans");

beforeEach(() => {
  rows = [
    { platform: "TikTok", camp_ranges: { dday: { start: "2026-12-10", end: "2026-12-12" } } },
    { platform: "Shopee", camp_ranges: null }
  ];
});

test("đúng sàn; kế hoạch không chỉnh khung ⇒ rỗng; không có kế hoạch ⇒ null", async () => {
  expect(await fetchMonthCampRanges("b", "2026-12", "TikTok")).toEqual({ dday: { start: "2026-12-10", end: "2026-12-12" } });
  expect(await fetchMonthCampRanges("b", "2026-12", "Shopee")).toEqual({});
  rows = [];
  expect(await fetchMonthCampRanges("b", "2026-12", "TikTok")).toBeNull();
});

test("không kéo lưới ca", async () => {
  await fetchMonthCampRanges("b", "2026-12", "TikTok");
  expect(selected).not.toMatch(/slots|\*/);
  expect(fs.readFileSync("src/lib/timeline/load.ts", "utf8")).not.toMatch(/fetchMonthPlan\b/);
});
