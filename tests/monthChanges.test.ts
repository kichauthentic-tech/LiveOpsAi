// Trang "Thay đổi trong tháng" của Report Tháng: phép so trước / trong / sau, hàng hết / về, cắt theo mốc chốt số. Số giả.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
const { cutChanges, moneyLeft, moveOf, programImpact, programImpacts, programName, rateOf, stageRows, stockChanges, stockImpact } = await import("../src/lib/report/monthChanges");
const { MonthChangesPage, changeSheets } = await import("../src/components/brand-workspace/report/MonthChangesPage");
import type { ChangeDay, ChangeProgram, ReportChanges } from "../src/lib/report/monthChanges";
import type { StockRow } from "../src/lib/dataraw/stockHistory";

const D = (n: number) => `2026-06-${String(n).padStart(2, "0")}`;
const day = (n: number, orders: number, extra: Partial<ChangeDay> = {}): ChangeDay => ({ date: D(n), orders, gmv: orders * 100_000, visits: orders * 20, ...extra });
const prog = (p: Partial<ChangeProgram>): ChangeProgram => ({ lane: "voucher", name: "V", start: D(17), end: D(21), orders: 10, gmv: 1, ...p });
const base = (days: ChangeDay[], extra: Partial<ReportChanges> = {}): ReportChanges => ({ days, programs: [], stock: [], stockCover: null, camps: null, gifts: [], hasPromo: true, ...extra });
// 01–05/06 là khung 6.6? Dùng khung camp mặc định của app: chỉ so trên ngày thường, nên test đếm ngày thường qua chính hàm.
const flat = (f: (n: number) => number) => Array.from({ length: 30 }, (_, i) => day(i + 1, f(i + 1)));

describe("phép so", () => {
  test("rateOf cần ít nhất 2 ngày", () => { expect(rateOf([5])).toBeNull(); expect(rateOf([4, 6])!.perDay).toBe(5); });
  test("đổi trong dao động ngày thì coi là không đổi", () => {
    expect(moveOf(rateOf([10, 12, 8, 11, 9])!, rateOf([11, 9, 12, 10, 11])!)).toBe("flat");
    expect(moveOf(rateOf([20, 21, 19, 20])!, rateOf([8, 9, 7, 8])!)).toBe("down");
    expect(moveOf(rateOf([8, 9, 7, 8])!, rateOf([20, 21, 19, 20])!)).toBe("up");
  });
  test("số đếm quá nhỏ không kết luận", () => { expect(moveOf(rateOf([1, 0, 1])!, rateOf([0, 0, 1])!)).toBe("flat"); });
});

describe("chương trình", () => {
  test("so ngày thường trước và trong lúc chạy", () => {
    const r = programImpact(prog({ start: D(17), end: D(30), orders: 50 }), flat((n) => (n < 17 ? 20 : 8)), "TikTok", null);
    expect(r.before!.perDay).toBe(20); expect(r.during!.perDay).toBe(8); expect(r.on).toBe("down"); expect(r.after).toBeNull();
  });
  test("tắt sớm không rõ ngày: không so, không ghi % đơn", () => {
    const r = programImpact(prog({ endEstimated: true }), flat(() => 20), "TikTok", null);
    expect([r.during, r.after, r.on, r.off, r.share]).toEqual([null, null, null, null, null]);
  });
  test("đơn cộng dồn từ tháng trước không chia ra % đơn", () => { expect(programImpact(prog({ lifetime: true }), flat(() => 20), "TikTok", null).share).toBeNull(); });
  test("tách chương trình 0 đơn, bỏ chương trình ngoài kỳ", () => {
    const c = base(flat(() => 5), { programs: [prog({ name: "a" }), prog({ name: "b", orders: 0 }), prog({ name: "c", start: "2026-07-05", end: "2026-07-09" })] });
    const r = programImpacts(c); expect(r.rows.map((x) => x.name)).toEqual(["a"]); expect(r.zero.map((x) => x.name)).toEqual(["b"]);
  });
  test("tên bỏ phần loại và ngày", () => { expect(programName("GIA - 16-23/12 - Gia Daily")).toBe("Gia Daily"); expect(programName("LIVE 50K")).toBe("LIVE 50K"); });
});

describe("hàng hết / về", () => {
  const rows: StockRow[] = [];
  for (let n = 1; n <= 30; n++) {
    const s = n < 10 ? 20 : n < 20 ? 0 : 100, sold = n < 10 ? 4 : n < 20 ? 0 : 4;
    rows.push({ date: D(n), product: "Áo thun mẫu A", sku: "S", stock: s, sold, imported: n === 20 ? 100 : 0 } as unknown as StockRow);
  }
  const st = stockChanges(rows, new Set(), "X");
  test("bắt đúng ngày hết và ngày về", () => {
    expect(st.find((e) => e.kind === "out")).toMatchObject({ start: D(10), end: D(19) });
    expect(st.find((e) => e.kind === "in")).toMatchObject({ start: D(20), qty: 100 });
  });
  test("bán mỗi ngày giảm khi hết hàng", () => {
    const c = base(flat(() => 10), { stock: st, stockCover: { start: D(1), end: D(30) } });
    const r = stockImpact(st.find((e) => e.kind === "out")!, c); expect(r.before!.perDay).toBe(4); expect(r.during!.perDay).toBe(0); expect(r.thin).toBe(false);
  });
});

test("Shopee: tách quà tặng, đơn hủy, trả hàng khỏi doanh số", () => {
  const c = base([day(1, 2, { gmv: 300, placed: 1000, refunded: 50 }), day(2, 2, { gmv: 500, placed: 500, refunded: 0 })], { gifts: [{ name: "Quà", orders: 1, sales: 600 }] });
  expect(moneyLeft(c)).toEqual({ placed: 1500, gift: 600, cancel: 100, refund: 50, left: 750 });
  expect(moneyLeft(base([day(1, 2), day(2, 2)]))).toBeNull();
});
test("mốc chốt số cắt ngày và những gì bắt đầu sau mốc", () => {
  const c = cutChanges(base(flat(() => 5), { programs: [prog({}), prog({ start: D(25), end: D(28) })] }), D(20))!;
  expect(c.days.at(-1)!.date).toBe(D(20)); expect(c.programs).toHaveLength(1);
});
test("giai đoạn phủ đủ tháng, không trùng ngày", () => {
  const s = stageRows(base(flat((n) => (n < 17 ? 20 : 8))), new Map());
  expect(s.reduce((a, x) => a + x.days, 0)).toBe(30);
});

describe("vẽ trang", () => {
  const render = (changes: ReportChanges | null, canManage: boolean, platform: "TikTok" | "Shopee" = "TikTok") =>
    renderToStaticMarkup(React.createElement(MonthChangesPage, { no: "5", title: "T", platform, changes, live: new Map(), canManage }));
  test("tên từ file được thoát ký tự HTML, không NaN", () => {
    const h = render(base(flat((n) => n), { programs: [prog({ name: "<img src=x>" })] }), true);
    expect(h).not.toMatch(/<img src=x>|NaN|undefined|Infinity/);
  });
  test("bản cũ chưa có số: brand không thấy lời nhắc nội bộ", () => {
    expect(render(null, true)).toContain("Cập nhật số liệu"); expect(render(null, false)).not.toContain("Dữ Liệu Gốc");
  });
  test("Shopee một tháng toàn số 0 vẫn vẽ được", () => { expect(render(base(flat(() => 0)), true, "Shopee")).not.toMatch(/NaN|Infinity/); });
  test("Excel có đủ chương trình, kể cả 0 đơn", () => {
    expect(changeSheets(base(flat(() => 5), { programs: [prog({}), prog({ orders: 0 })] }))[0].rows).toHaveLength(2); expect(changeSheets(null)).toEqual([]);
  });
});
