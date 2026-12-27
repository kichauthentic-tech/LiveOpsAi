// Flow Report Tháng 7 trang (28/12/2026): ngày cao điểm tách khỏi Daily, bảng thay đổi gộp, cột hủy / tồn ở Top SKU, việc tháng sau. Số giả.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
const { dailyPeaks, dayVerdict } = await import("../src/lib/report/dayPeaks");
const { campSplit, spikeDays, weekGrid } = await import("../src/lib/orders/orderView");
const { FlowPage, FlowPart, flowNav, flowPageOf, isClassicReport } = await import("../src/components/brand-workspace/report/flow");
const { MonthChangesPage } = await import("../src/components/brand-workspace/report/MonthChangesPage");
const { DemoInsight, factorCells, peakHeadline, peakNote, withPeaks } = await import("../src/components/brand-workspace/report/DemoShopWhy");
const { ProductsPageBody, skuExtras, skuTableHtml } = await import("../src/components/brand-workspace/report/ProductsPage");
const { NextActions } = await import("../src/components/brand-workspace/report/NextActions");
const { newActionItem } = await import("../src/lib/report/actionPlan");
import { setDisplayLang } from "../src/lib/displayLang";
import type { OrderBook } from "../src/lib/orders/orderView";
import type { ReportChanges, StockChange } from "../src/lib/report/monthChanges";
import type { SkuMoves } from "../src/lib/report/monthlyReportInsights";

afterEach(() => setDisplayLang("vi"));
const D = (n: number) => `2026-06-${String(n).padStart(2, "0")}`;
const html = (el: React.ReactNode) => renderToStaticMarkup(React.createElement(React.Fragment, null, el));
const flow = (el: React.ReactNode) => html(React.createElement(FlowPage, null, el));
const VI = /[ăâđêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵ]/i;

describe("ngày cao điểm trong Daily", () => {
  const flat = new Map(Array.from({ length: 20 }, (_, i) => [D(i + 1), 10]));
  const spiky = new Map([...flat, [D(28), 200], [D(29), 150]]);
  test("chỉ tách khi 3 ngày cao nhất chiếm từ 30%, và bỏ cùng số ngày ở cả hai tháng", () => {
    expect(dailyPeaks(flat, flat)).toBeNull();
    const p = dailyPeaks(spiky, flat)!;
    expect([p.cur.size, p.prev.size]).toEqual([3, 3]);
    expect(p.cur.has(D(28)) && p.cur.has(D(29))).toBe(true);
    expect(dailyPeaks(new Map([[D(1), 100], [D(2), 1]]), flat)).toBeNull();
  });
  test("nhóm dưới 30 đơn không kết luận", () => {
    expect(dayVerdict(-40, 100, 29)).toEqual({ few: true, significant: false });
    expect(dayVerdict(-40, 100, 30)).toEqual({ few: false, significant: true });
    const row = { sessionsPrev: 5, sessionsCur: 6, few: true, significant: false };
    const cells = JSON.stringify(factorCells(row, "Pay Day", [5, 578], 578));
    expect(cells).toContain("ít đơn, chưa kết luận");
    expect(cells).not.toContain("box-shadow");
  });
  test("hai dòng con đứng ngay dưới Daily, câu đọc nói số sau khi bỏ", () => {
    const base = { sessionsPrev: 9, sessionsCur: 9, few: false, significant: true };
    const rows = [{ key: "daily", ...base, change: { gmvPerHour: -9 } }, { key: "dday", ...base, change: { gmvPerHour: 5 } }];
    const peaks = [{ key: "daily", part: "peak" as const, ...base, change: { gmvPerHour: 40 } }, { key: "daily", part: "rest" as const, ...base, change: { gmvPerHour: -34 } }];
    expect(withPeaks(rows, peaks).map((r) => [r.key, (r as { part?: string }).part])).toEqual([["daily", undefined], ["daily", "peak"], ["daily", "rest"], ["dday", undefined]]);
    expect(peakNote(peaks, "GMV/giờ")).toContain("giảm 34%");
    expect(peakNote([], "GMV/giờ")).toBeNull();
    expect(peakHeadline(peaks, "GMV/giờ", -14)).toContain("thì Daily giảm 34%");
    expect(peakHeadline([], "GMV/giờ", -14)).toBeNull();
  });
});

test("thứ × giờ: một ngày bùng đơn không làm cả thứ đó đông nhất", () => {
  const cells = Array.from({ length: 28 }, (_, i) => [D(i + 1), 10, "card", 5] as const).map((c) => (c[0] === D(27) ? [c[0], 10, "card", 87] : [...c]));
  const b = { from: D(1), to: D(28), cells } as unknown as OrderBook;
  const none = () => false;
  expect(spikeDays(b, none)).toEqual([D(27)]);
  const odd = (d: string) => d === D(27);
  expect(new Set(weekGrid(b, null, odd).perDay)).toEqual(new Set([5]));
  expect(spikeDays(b, odd)).toEqual([]);
  const camp = (d: string) => d === D(10);
  expect(campSplit(b, camp, [D(27)])!.rows[0].normal).toBe(5);
  expect(campSplit(b, camp)!.rows[0].normal).toBeGreaterThan(5);
});

describe("trang và mục lục", () => {
  test("report phát hành trước mốc giữ bố cục cũ", () => {
    expect(isClassicReport({ status: "published", publishedAt: "2026-10-05T00:00:00Z" })).toBe(true);
    expect(isClassicReport({ status: "published", publishedAt: "2026-12-30T00:00:00Z" })).toBe(false);
    expect(isClassicReport({ status: "draft", publishedAt: "2026-10-05T00:00:00Z" })).toBe(false);
    expect(isClassicReport(null)).toBe(false);
  });
  test("số trang liền nhau khi ẩn bớt, trang 6 gọi đúng tên phần có mặt, link cũ về đúng trang", () => {
    const all = { summary: true, changes: false, why: true, people: true, products: true, ads: true, next: true, keymetrics: true };
    const nav = flowNav(all, { ads: false, affiliate: true });
    expect([nav.no("why"), nav.no("affiliate"), nav.no("next"), nav.no("keymetrics")]).toEqual(["2", "5", "6", "Phụ lục"]);
    expect(nav.title("ads")).toBe("Affiliate");
    expect([flowPageOf("orders"), flowPageOf("shop"), flowPageOf("growth"), flowPageOf("abc")]).toEqual(["products", "why", "summary", null]);
  });
});

test("Insight: bỏ câu Quan sát và Tác động tự sinh, câu sửa tay vẫn hiện, phần con chỉ hiện khi đã sửa", () => {
  const auto = { observe: "QS tự sinh", cause: "NN tự sinh", impact: "TD tự sinh", advise: "DX tự sinh" };
  const box = (note?: { text: string; computedAt: string }) => React.createElement(DemoInsight, { auto, note, computedAt: "2026-06-30T00:00:00Z", canManage: false, onSave: async () => {} } as never);
  const now = flow(box());
  expect(now).toContain("NN tự sinh");
  expect(now).toContain("DX tự sinh");
  expect(now).not.toMatch(/QS tự sinh|TD tự sinh/);
  expect(html(box())).toContain("QS tự sinh");
  expect(html(React.createElement(FlowPart, { children: box() }))).toBe("");
});

describe("bảng thay đổi gộp", () => {
  const days = Array.from({ length: 30 }, (_, i) => ({ date: D(i + 1), gmv: i < 15 ? 1e6 : 3e6, orders: i < 15 ? 10 : 30, visits: 100 }));
  const prog = (name: string, a: number, b: number, orders: number) => ({ lane: "voucher" as const, name, start: D(a), end: D(b), orders, gmv: 1 });
  const out = (extra: Partial<StockChange>): StockChange => ({ kind: "out", item: "Túi", start: D(20), end: D(30), qty: 0, daily: {}, ...extra });
  const c = (x: Partial<ReportChanges>): ReportChanges => ({ days, programs: [], stock: [], stockCover: { start: D(1), end: D(30) }, camps: null, gifts: [], hasPromo: true, ...x });
  const page = (x: ReportChanges, canManage = false) => React.createElement(MonthChangesPage, { no: "2", title: "T", platform: "TikTok", changes: x, live: new Map(), canManage });
  test("chỉ dòng có kết luận; chương trình chưa rõ và 0 đơn gói một câu", () => {
    const h = flow(page(c({ programs: [prog("Mã tăng", 16, 30, 90), prog("Mã suốt kỳ", 1, 30, 50), prog("Mã trống", 2, 9, 0)] })));
    const table = h.slice(h.indexOf("Những gì đã đổi"), h.indexOf("chưa kết luận được"));
    expect(table).toContain("Mã tăng");
    expect(table).toContain("đơn mỗi ngày gấp 3,0 lần");
    expect(table).not.toContain("Mã suốt kỳ");
    expect(h).toContain("1 chương trình có đơn nhưng chưa kết luận được:");
    expect(h).toContain("1 chương trình không ra đơn nào:");
    expect(h).not.toContain("Hàng hết ngày nào");
  });
  test("chương trình dưới 30 đơn dùng: không gán mức tăng của cả shop cho nó", () => {
    const h = flow(page(c({ programs: [prog("Mã ít đơn", 16, 30, 2)] })));
    expect(h).not.toContain("gấp 3,0 lần");
    expect(h).toContain("1 chương trình có đơn nhưng chưa kết luận được:");
  });
  test("lệch nhiều mà dao động lớn thì nói chưa đủ ngày, không nói không đổi", () => {
    const wild = days.map((d, i) => ({ ...d, orders: i === 16 ? 60 : 1 }));
    const h = html(page(c({ days: wild, programs: [prog("Mã", 16, 18, 9)] })));
    expect(h).toContain("hưa đủ ngày để kết luận");
    expect(h).not.toContain("gần như không đổi");
  });
  test("hết từ đầu kỳ có số tồn: nói hết ít nhất từ ngày nào", () => {
    const h = flow(page(c({ stock: [out({ start: D(27), fromStart: true, toEnd: true })], stockCover: { start: D(27), end: D(30) } })));
    expect(h).toContain("Hết hàng ít nhất từ 27/6");
    expect(h).not.toContain("suốt kỳ");
  });
  test("ngày bán vọt ngoài khung campaign: chỉ ops thấy lời nhắc, không vào file gửi brand", () => {
    const x = c({ days: days.map((d, i) => ({ ...d, gmv: i >= 27 ? 2e7 : 1e6, orders: i >= 27 ? 200 : 10 })) });
    expect(flow(page(x, true))).toMatch(/data-export-hide[^>]*><b>Ngoài khung campaign/);
    expect(flow(page(x))).not.toContain("Ngoài khung campaign");
  });
  test("bản tiếng Anh không lẫn tiếng Việt", () => {
    setDisplayLang("en");
    const h = flow(page(c({ programs: [prog("Code A", 16, 30, 90), prog("Code B", 1, 30, 5), prog("Code C", 1, 9, 0)], stock: [out({ item: "Bag", toEnd: true })] })));
    expect(VI.exec(h.replace(/<[^>]+>/g, " "))?.[0]).toBeUndefined();
  });
});

describe("Top SKU", () => {
  const row = (name: string) => ({ name, rank: 1, prevRank: 1, gmv: 1e6, prevGmv: 1e6, gmvChange: 0, gmvLive: 0, orders: 5, itemsSold: 5, ctr: 1, ctor: 1 });
  const sku = { rows: [row("Vợt A"), row("Vợt B")], perDay: false, gmvNotComparable: false } as unknown as SkuMoves;
  const book = { items: [{ name: "vợt a", n: 50, x: 23 }] } as unknown as OrderBook;
  const changes = { stockEnd: { "vợt a": 0, "vợt b": 40 }, stockCover: { start: D(1), end: D(30) } } as unknown as ReportChanges;
  test("ghép theo tên: tỷ lệ hủy kèm số đơn, tồn cuối kỳ", () => {
    const h = skuTableHtml(sku, () => undefined, false, undefined, skuExtras(sku, book, changes));
    expect(h).toContain("46%");
    expect(h).toContain("23/50 đơn");
    expect(h).toContain("Tồn 30/6");
    expect(h).toContain(">hết<");
    expect(h).toContain(">40<");
  });
  test("report bố cục cũ không truyền cột phụ: trang vẫn vẽ được", () => {
    const data = { sku: { ...sku, risers: [], fallers: [] }, skuRank: null, gift: null, giftSlice: null, giftByMonth: [], giftMonthLabels: [], giftPeriodLabel: "", giftMaxPriceLabel: "", promo: null, prevMonthNo: 5, points: [] } as never;
    for (const extras of [undefined, {}, skuExtras(sku, book, changes)]) {
      const h = html(React.createElement(ProductsPageBody, { data, images: () => undefined, canManage: false, onSaveImage: async () => {}, curDaysLabel: "30 ngày", prevMonthLabel: "T5", empty: null, extras } as never));
      expect(h).toContain("Vợt A");
      expect(h.includes('id="skuTbl"')).toBe(!!extras && Object.keys(extras).length > 0);
    }
  });
  test("không có file, không khớp tên hoặc bản chụp cũ: không thêm cột", () => {
    expect(skuExtras(sku, null, null)).toEqual({});
    expect(skuExtras(sku, { items: [{ name: "khác", n: 1, x: 0 }] } as unknown as OrderBook, { stockCover: null } as unknown as ReportChanges)).toEqual({});
  });
});

test("việc tháng sau: brand chỉ thấy việc đã lưu, ops luôn có 3 dòng để ghi", () => {
  const el = (items: ReturnType<typeof newActionItem>[], canManage: boolean) => html(React.createElement(NextActions, { items, canManage, onSave: async () => {} }));
  expect(el([], false)).toBe("");
  expect(el([], true).match(/<input/g)).toHaveLength(9);
  const h = el([{ ...newActionItem("Thêm phiên tối"), pic: "Đội live", trackText: "GMV/giờ từ 2M" }], false);
  for (const x of ["Thêm phiên tối", "Đội live", "GMV/giờ từ 2M"]) expect(h).toContain(x);
  expect(h).not.toContain("<input");
});
