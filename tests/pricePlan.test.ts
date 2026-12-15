import { describe, expect, it } from "vitest";
import { actualPriceFor, judge, matchesKeyword, parsePricePlan, priceOnDay, priceOverPeriod, scopeApplies, type PlanLayer, type PlanProduct } from "../src/lib/pricePlan/pricePlan";
import type { SkuHistoryRow } from "../src/lib/sku/skuHistory";

const ao: PlanProduct = { name: "Áo Athletic Fit", match: "áo thể thao", floor: 680000, prices: { "2026-12-10": 1000000, "2026-12-11": 1000000, "2026-12-16": 919000 } };
const vot: PlanProduct = { name: "C45 Hayden", match: "c45 hayden", floor: 3500000, prices: { "2026-12-10": 4190000 } };
const extra: PlanLayer = { name: "Extra 25%", pct: 0.25, cap: 1500000, from: "2026-12-10", to: "2026-12-31", scope: "áo" };
const camp: PlanLayer = { name: "Voucher sàn camp", pct: 0.12, cap: 300000, from: "2026-12-10", to: "2026-12-15", scope: "Trừ áo" };

describe("pricePlan", () => {
  it("khớp từ khoá không phân biệt dấu/hoa thường", () => {
    expect(matchesKeyword("Áo Thể Thao Franklin | Athletic Fit", "ao the thao")).toBe(true);
    expect(matchesKeyword("Vợt C45 Hayden Patriquin", "c45 will")).toBe(false);
  });
  it("phạm vi: tất cả / theo từ khoá / trừ", () => {
    expect(scopeApplies("", ao)).toBe(true);
    expect(scopeApplies("áo", ao)).toBe(true);
    expect(scopeApplies("áo", vot)).toBe(false);
    expect(scopeApplies("Trừ áo", ao)).toBe(false);
    expect(scopeApplies("Trừ áo", vot)).toBe(true);
  });
  it("áo 1.000.000 trừ Extra 25% = 750.000; vợt trừ voucher sàn 12% có trần", () => {
    expect(priceOnDay(ao, [extra, camp], "2026-12-10")?.final).toBe(750000);
    const v = priceOnDay(vot, [extra, camp], "2026-12-10")!;
    expect(v.discount).toBe(300000); // 12% x 4,19tr = 502k, trần 300k
    expect(v.final).toBe(3890000);
  });
  it("không cộng dồn lớp sàn: lấy lớp sâu nhất", () => {
    const small: PlanLayer = { ...extra, name: "nhỏ", pct: 0.05, cap: null };
    expect(priceOnDay(ao, [small, extra], "2026-12-10")?.discount).toBe(250000);
  });
  it("cảnh báo dưới giá sàn và bình quân theo ngày có giá", () => {
    const p = priceOverPeriod(ao, [extra], "2026-12-01", "2026-12-31")!;
    expect(p.days).toBe(3);
    expect(p.min).toBe(689250);
    expect(Math.round(p.avg)).toBe(Math.round((750000 + 750000 + 689250) / 3));
    expect(priceOnDay(ao, [], "2026-12-16")?.belowFloor).toBe(false);
    expect(priceOnDay({ ...ao, floor: 760000 }, [extra], "2026-12-10")?.belowFloor).toBe(true);
  });
  it("so giá thực tế: ok / lệch / quá ít món", () => {
    const row = (name: string, items: number, sales: number): SkuHistoryRow => ({ platform: "TikTok", name, key: name.toLowerCase(), perPeriod: { p: { sales, live: 0, orders: items, items, clicks: 0 } }, totalSales: sales, totalOrders: items, avgPrice: 0 });
    const rows = [row("Áo Thể Thao Franklin Đỏ", 20, 20 * 740000), row("Áo Thể Thao Franklin Xanh", 30, 30 * 760000), row("Vợt C45 Hayden", 5, 5 * 4400000)];
    const a = actualPriceFor(rows, "áo thể thao", ["p"]);
    expect(a.items).toBe(50);
    expect(Math.round(a.avg)).toBe(752000);
    expect(judge(750000, a, 0.08).verdict).toBe("ok");
    expect(judge(900000, a, 0.08).verdict).toBe("low");
    expect(judge(600000, a, 0.08).verdict).toBe("high");
    expect(judge(4000000, actualPriceFor(rows, "hayden", ["p"]), 0.08).verdict).toBe("few");
    expect(judge(750000, actualPriceFor(rows, "không có", ["p"]), 0.08).verdict).toBe("none");
  });
  it("đọc sheet: ngày, giá sàn, % kiểu 25 hoặc 0,25", () => {
    const r = parsePricePlan(
      [["Sản phẩm", "Từ khoá", "Giá sàn", "2026-12-10", new Date(2026, 11, 11)], ["Áo", "áo thể thao", 680000, 1000000, "1.000.000"], ["Trống", "", "", "", ""]],
      [["Tên", "%", "Trần", "Từ", "Đến", "Áp cho"], ["Extra", 25, 1500000, "2026-12-10", "31/12/2026", "áo"], ["Hỏng", "", "", "", "", ""]]
    );
    expect(r.errors).toEqual([]);
    expect(r.plan?.products[0].prices).toEqual({ "2026-12-10": 1000000, "2026-12-11": 1000000 });
    expect(r.plan?.layers).toHaveLength(1);
    expect(r.plan?.layers[0]).toMatchObject({ pct: 0.25, to: "2026-12-31" });
  });
  it("thiếu cột ngày thì báo lỗi", () => {
    expect(parsePricePlan([["a", "b", "c"], ["x", "x", 1]], []).errors.length).toBeGreaterThan(0);
  });
});
