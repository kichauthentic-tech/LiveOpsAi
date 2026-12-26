import { describe, expect, it } from "vitest";
import { readShopDays } from "../src/lib/dataraw/shopAnalyticsDays";

const read = (orders: string, cvr: unknown) => {
  const columns = [["d", "Ngày"], ["g", "GMV"], ["o", orders], ["s", "Đơn hàng SKU"], ["c", "Tỷ lệ chuyển đổi"]].map(([key, label]) => ({ key, label }));
  return readShopDays(columns, [{ d: "01/12/2026", g: "1000000", o: "17", s: "25", c: cvr }], "2026-12-01", "2026-12-31")[0];
};

describe("Shop Analytics: khuôn cũ và khuôn từ 26/12/2026 ra cùng một số", () => {
  it("cột số đơn đổi tên vẫn đọc được, không lấy nhầm đơn hàng SKU", () => {
    expect(read("Đơn hàng", "0.0142").orders).toBe(17);
    expect(read("Số đơn hàng", "1.42%").orders).toBe(17);
  });
  it("tỷ lệ chuyển đổi: phân số hay đã ghi % đều ra điểm %", () => {
    expect(read("Đơn hàng", "0.0142").conversionRate).toBeCloseTo(1.42);
    expect(read("Đơn hàng", 0.0142).conversionRate).toBeCloseTo(1.42);
    expect(read("Số đơn hàng", "1.42%").conversionRate).toBeCloseTo(1.42);
  });
});
