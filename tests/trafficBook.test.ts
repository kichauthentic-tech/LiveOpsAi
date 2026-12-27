// Tab Nguồn khách của Analytics. TikTok: số bịa theo khuôn file script ghi ra. Shopee: file mẫu Shop Stats đã có trong repo.
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { describe, expect, test } from "vitest";
import { parseShopeeShopSheets } from "../src/lib/dataraw/shopeeShop";
import { bookFromShopee, byOrders, bookFromTikTok, mergeTraffic, parseTrafficSources, sumSources, trafficMoves, TRAFFIC_COLS, weakSource, type Source } from "../src/lib/traffic/trafficBook";

const line = (name: string, views: number, clicks: number, orders: number, gmv: number, from = "2026-11-01", to = "2026-11-30") => [from, to, name, views, views, clicks, clicks, orders, gmv];
const sheet = (...rows: unknown[][]) => [[...TRAFFIC_COLS], ...rows];
const src = (name: string, clicks: number, orders: number, gmv = orders * 100): Source => ({ name, views: clicks * 10, clicks, orders, gmv });

describe("file nguồn khách TikTok", () => {
  test("đọc kỳ và số, nguồn Khác đứng cuối dù lớn nhất", () => {
    const p = parseTrafficSources(sheet(line("Khác", 900, 90, 9, 900), line("Tìm kiếm", 200, 20, 2, 200), line("Cửa hàng", 300, 30, 3, 300)));
    expect([p.periodStart, p.periodEnd]).toEqual(["2026-11-01", "2026-11-30"]);
    const b = bookFromTikTok(p.rows, "2026-11", p.periodEnd!)!;
    expect(b.card.map((s) => s.name)).toEqual(["Cửa hàng", "Tìm kiếm", "Khác"]);
    expect(sumSources(b.card)).toEqual({ views: 1400, clicks: 140, orders: 14, gmv: 1400 });
    expect(b.days).toBe(30);
  });
  test("từ chối file sai khuôn, thiếu cột, không bắt đầu ngày 1 hoặc phủ hai tháng", () => {
    expect(() => parseTrafficSources([["a"]])).toThrow(/Từ ngày/);
    expect(() => parseTrafficSources([["Từ ngày", "Đến ngày", "Nguồn"]])).toThrow(/thiếu cột/);
    expect(() => parseTrafficSources(sheet(line("Khác", 1, 1, 1, 1, "2026-11-05")))).toThrow(/Mỗi tháng một file/);
    expect(() => parseTrafficSources(sheet(line("Khác", 1, 1, 1, 1, "2026-11-01", "2026-12-02")))).toThrow(/Mỗi tháng một file/);
  });
  test("chưa có file ⇒ không dựng số 0", () => expect(bookFromTikTok([], "2026-11", null)).toBeNull());
});

test("Shopee: bỏ dòng tổng của kênh, các nguồn cộng lại bằng tổng", () => {
  const f = "franklin-t10-shop-stats.xlsx";
  const wb = XLSX.read(readFileSync(new URL(`./fixtures/shopee-shop/${f}`, import.meta.url)), { type: "buffer" });
  const { rows } = parseShopeeShopSheets(Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: null })])), "shopee_shop_stats", f);
  const b = bookFromShopee(rows, "2026-10", "2026-10-30")!;
  const head = (block: string) => rows.find((r) => r.t === "source" && r.basis === "placed" && r.block === block)!;
  for (const [k, list] of [["card", b.card], ["live", b.live]] as const) {
    expect(list.some((s) => /^(thẻ sản phẩm|live)$/i.test(s.name))).toBe(false);
    expect(Math.abs(sumSources(list).gmv - Number(head(k).sales))).toBeLessThan(10);
    expect(sumSources(list).clicks).toBe(head(k).clicks);
  }
  // File này lẫn nhiều quà tặng bị ghi giá ⇒ xếp nguồn theo số đơn.
  expect(b.gifts).toBeGreaterThan(0);
  expect(byOrders(b)).toBe(true);
});

describe("nguồn nhấp nhiều mà ít mua", () => {
  test("nêu nguồn mua dưới một nửa mức chung", () => {
    const w = weakSource([src("Đề xuất", 5000, 10), src("Cửa hàng", 5000, 90)])!;
    expect([w.name, w.expected]).toEqual(["Đề xuất", 50]);
  });
  test("ít đơn hoặc chỉ nguồn Khác kém thì không nêu", () => {
    expect(weakSource([src("Đề xuất", 500, 1), src("Cửa hàng", 500, 9)])).toBeNull();
    expect(weakSource([src("Khác", 5000, 10), src("Cửa hàng", 5000, 90)])).toBeNull();
    expect(weakSource([])).toBeNull();
  });
});

test("so tháng trước trên cùng số ngày, có cả nguồn mới và nguồn mất", () => {
  const now = { from: "2026-12-01", to: "2026-12-15", days: 15, card: [src("A", 100, 5), src("B", 10, 1)], live: [], gifts: 0 };
  const old = { from: "2026-11-01", to: "2026-11-30", days: 30, card: [src("A", 100, 6), src("C", 40, 2)], live: [], gifts: 0 };
  const m = Object.fromEntries(trafficMoves(now, old, "gmv").map((x) => [x.name, x]));
  expect([m.A.clicksBefore, m.A.valueBefore]).toEqual([50, 300]);
  expect([m.B.valueBefore, m.C.value, m.C.valueBefore]).toEqual([0, 0, 100]);
  expect(trafficMoves(now, old, "orders").find((x) => x.name === "A")!.valueBefore).toBe(3);
});

test("gộp ba tháng cộng theo tên nguồn", () => {
  const b = (from: string, to: string, days: number, card: Source[]) => ({ from, to, days, card, live: [], gifts: 0 });
  const all = mergeTraffic([b("2026-11-01", "2026-11-30", 30, [src("A", 10, 1)]), b("2026-10-01", "2026-10-31", 31, [src("A", 20, 2), src("B", 5, 1)])])!;
  expect([all.from, all.to, all.days]).toEqual(["2026-10-01", "2026-11-30", 61]);
  expect(all.card.find((s) => s.name === "A")).toMatchObject({ clicks: 30, orders: 3 });
  expect(mergeTraffic([])).toBeNull();
});
