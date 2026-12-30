// Flow Report Tháng (28/12/2026): ngày cao điểm tách khỏi Daily, biểu đồ diễn biến có đơn từng ngày, mỗi chủ đề một trang, cột hủy / tồn ở Top SKU, việc tháng sau. Số giả.
import type { PromoDayRow } from "../src/lib/dataraw/promoDays";
import { programDays, promoBars } from "../src/lib/timeline/promos";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
const { dailyPeaks, dayVerdict } = await import("../src/lib/report/dayPeaks");
const { campSplit, spikeDays, weekGrid } = await import("../src/lib/orders/orderView");
const { FlowPage, FlowPart, flowNav, flowPageOf, isClassicReport } = await import("../src/components/brand-workspace/report/flow");
const { monthBoardHtml } = await import("../src/components/brand-workspace/report/monthBoardHtml");
const { MonthChangesPage } = await import("../src/components/brand-workspace/report/MonthChangesPage");
const { DemoInsight, factorCells, peakHeadline, peakNote, withPeaks } = await import("../src/components/brand-workspace/report/DemoShopWhy");
const { SlotsPage, slotEnds } = await import("../src/components/brand-workspace/report/SlotsPage");
const { lacksDaily, programRuns } = await import("../src/lib/report/monthChanges");
const { shopeePromoDays } = await import("../src/lib/timeline/shopee");
const { peopleBlocks } = await import("../src/lib/report/pageInsights");
const { ProductsPageBody, skuExtras, skuTableHtml } = await import("../src/components/brand-workspace/report/ProductsPage");
const { NextActions } = await import("../src/components/brand-workspace/report/NextActions");
const { newActionItem } = await import("../src/lib/report/actionPlan");
import { setDisplayLang } from "../src/lib/displayLang";
import { boardOf } from "../src/lib/report/monthBoard";
import type { OrderBook } from "../src/lib/orders/orderView";
import type { ReportChanges } from "../src/lib/report/monthChanges";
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
    expect(peakHeadline(peaks, "GMV/giờ", -14)).toContain("không tính 3 ngày cao nhất mỗi tháng, giảm 34%");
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
  test("khung giờ, hàng, khách, Ads, Affiliate mỗi thứ một trang; Nguyên nhân gộp vào Key Metrics; số trang liền nhau khi ẩn bớt; link cũ về đúng trang", () => {
    const all = { summary: true, changes: false, people: true, slots: true, products: true, customers: true, ads: false, affiliate: true, next: true, keymetrics: true };
    const nav = flowNav(all);
    expect(nav.pages.map((p) => p.id)).toEqual(["summary", "keymetrics", "people", "slots", "products", "customers", "affiliate", "next"]);
    expect([nav.no("why"), nav.no("orders"), nav.no("affiliate"), nav.no("next"), nav.no("keymetrics")]).toEqual(["2", "6", "7", "8", "2"]);
    expect([flowPageOf("orders"), flowPageOf("traffic"), flowPageOf("why"), flowPageOf("shop"), flowPageOf("growth"), flowPageOf("promo"), flowPageOf("abc")]).toEqual(["customers", "customers", "keymetrics", "keymetrics", "customers", "products", null]);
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

describe("trang Diễn biến: chỉ còn biểu đồ", () => {
  const days = Array.from({ length: 30 }, (_, i) => ({ date: D(i + 1), gmv: i < 15 ? 1e6 : 3e6, orders: i < 15 ? 10 : 30, visits: 100 }));
  const prog = (name: string, a: number, b: number, orders: number, extra: object = {}) => ({ lane: "gift" as const, name, start: D(a), end: D(b), orders, gmv: 1, ...extra });
  const c = (x: Partial<ReportChanges>): ReportChanges => ({ days, programs: [], stock: [], stockCover: { start: D(1), end: D(30) }, camps: null, gifts: [], hasPromo: true, ...x });
  const page = (x: ReportChanges, canManage = false, platform: "TikTok" | "Shopee" = "TikTok") => React.createElement(MonthChangesPage, { no: "2", title: "T", platform, changes: x, live: new Map(), canManage });
  const buoi = [prog("(24/6 10:00) MUA 1 TẶNG 1", 24, 24, 4), prog("(24/6 18:00) Mua 1 tặng 1.", 24, 24, 3), prog("(LIVE 25/6) MUA 1 TẶNG 1 (10:00 - 22:00)", 25, 25, 9)];
  test("một chương trình bật nhiều buổi thành một hàng, đơn cộng theo ngày", () => {
    const { rows, zero } = programRuns(c({ programs: [...buoi, prog("Mã trống", 3, 3, 0)] }));
    expect(rows.map((r) => [r.name, r.orders, r.daily, r.bars])).toEqual([["MUA 1 TẶNG 1", 16, { [D(24)]: 7, [D(25)]: 9 }, []]]);
    expect(zero.map((r) => r.name)).toEqual(["Mã trống"]);
  });
  test("chạy nhiều ngày hoặc đếm từ tháng trước: không chia đơn ra từng ngày", () => {
    const { rows } = programRuns(c({ programs: [prog("Dài", 5, 9, 50), prog("Cũ", 4, 4, 8, { lifetime: true })] }));
    expect(rows.map((r) => [r.name, r.orders, r.daily, r.bars.length, !!r.lifetime])).toEqual([["Dài", 50, {}, 1, false], ["Cũ", 8, {}, 1, true]]);
  });
  test("ô ghi đơn của đúng ngày; bỏ bảng giai đoạn, bảng thay đổi; bố cục cũ còn nguyên", () => {
    const x = c({ programs: [...buoi, prog("Dài", 5, 9, 50), prog("Mã trống", 3, 3, 0)] }), h = flow(page(x));
    expect(h).toContain("MUA 1 TẶNG 1, 24/6: 7 đơn");
    expect(h).toContain("MUA 1 TẶNG 1, 25/6: 9 đơn");
    expect(h).toContain("Dài · 50 đơn");
    // Tên chương trình không có đơn nằm trong mục gập, ngoài mặt chỉ có số đếm.
    expect(h).toMatch(/<details><summary>1 chương trình không có đơn<\/summary><p>Mã trống\./);
    expect(h).not.toContain("sàn chỉ cho tổng đơn cả đợt");
    expect(h).not.toMatch(/Các giai đoạn trong tháng|Những gì đã đổi|Voucher, giảm giá: đơn mỗi ngày/);
    expect(html(page(x))).toMatch(/Các giai đoạn trong tháng.*Voucher, giảm giá: đơn mỗi ngày/s);
  });
  test("Flash Sale: đơn từng ngày, phần không rõ ngày nói ra; bản chụp cũ vẽ thanh và chỉ nhắc ops", () => {
    const run = { start: D(5), end: D(7), slots: [], count: 3, orders: 12, gmv: 1 };
    const h = flow(page(c({ flash: [{ ...run, daily: { [D(5)]: 4, [D(7)]: 7 } }] }), true));
    expect(h).toContain("3 khung giờ, 7/6: 7 đơn");
    expect(h).toContain("3 khung giờ · 12 đơn. 1 đơn không rõ ngày");
    expect(h).not.toContain("để có đơn Flash Sale theo ngày");
    const old = c({ flash: [run] });
    expect([lacksDaily(old), lacksDaily(c({ flash: [{ ...run, daily: null }] }))]).toEqual([true, false]);
    expect(flow(page(old, true))).toMatch(/data-export-hide[^>]*>Bấm (?:"|&quot;)Cập nhật số liệu[^<]*Flash Sale theo ngày/);
    expect(flow(page(old))).not.toContain("Cập nhật số liệu");
  });
  test("Shopee: đơn mỗi ngày theo loại khuyến mãi, không cộng dòng Tất cả; bỏ khối doanh số còn lại", () => {
    const row = (date: string, orders: number, type?: string) => ({ t: "day", date, orders, ...(type ? { type } : {}) });
    const promoDays = shopeePromoDays([row(D(1), 9, "Tất cả"), row(D(1), 5, "Khuyến Mãi"), row(D(2), 2, "Combo Khuyến Mãi"), row(D(2), 0, "Mua Kèm Deal Sốc")], [row(D(3), 6)]);
    expect(promoDays.map((x) => [x.lane, x.type])).toEqual([["voucher", ""], ["price", "Khuyến Mãi"], ["combo", "Combo Khuyến Mãi"]]);
    const h = flow(page(c({ promoDays, days: days.map((d) => ({ ...d, placed: d.gmv * 2, refunded: 0 })) }), false, "Shopee"));
    expect(h).toContain("Voucher, toàn shop, 3/6: 6 đơn");
    expect(h).toContain("Giảm giá, toàn shop, 1/6: 5 đơn");
    expect(h).not.toContain("Doanh số Shopee ghi nhận và phần còn lại sau huỷ, trả");
  });
  test("ngày bán vọt ngoài khung campaign: chỉ ops thấy lời nhắc, không vào file gửi brand", () => {
    const x = c({ days: days.map((d, i) => ({ ...d, gmv: i >= 27 ? 2e7 : 1e6, orders: i >= 27 ? 200 : 10 })) });
    expect(flow(page(x, true))).toMatch(/data-export-hide[^>]*><b>Chỉ OPS thấy:<\/b>[^<]*chưa có khung campaign/);
    expect(flow(page(x))).not.toMatch(/Chỉ OPS thấy|khung campaign/);
  });
  test("voucher và giảm giá TikTok: ô từng ngày theo file đơn từng ngày; file dừng giữa kỳ thì giữ thanh; Flash Sale của sàn đếm món", () => {
    const row = (id: string, a: string, z: string, d: string, n: number, o: { status?: string; t?: "promo" | "flash" } = {}): PromoDayRow => ({ t: o.t ?? "promo", id, name: id, type: "", start: `${a} 00:00`, end: `${z} 23:59`, status: o.status ?? "Đang diễn ra", d, n, sales: 0, cut: 0 });
    const file = [row("1", "2026-05-20", D(30), D(2), 4), row("1", "2026-05-20", D(30), D(4), 6), row("2", D(1), D(30), D(3), 5, { status: "Đã vô hiệu hoá" }), row("9", D(1), D(30), D(3), 8, { t: "flash" })];
    const days5 = programDays(file, D(1), D(5));
    expect(days5.get("1")).toEqual({ daily: { [D(1)]: 0, [D(2)]: 4, [D(3)]: 0, [D(4)]: 6, [D(5)]: 0 }, dailyTo: D(5), sales: { [D(2)]: 0, [D(4)]: 0 }, to: { "2026-06": D(5) } });
    expect(days5.get("2")!.daily).toEqual({ [D(1)]: 0, [D(2)]: 0, [D(3)]: 5 });
    expect(days5.has("9")).toBe(false);
    const promo = (pid: string, orders: number, start = D(1)) => ({ pid, lane: "voucher" as const, name: `Mã ${pid}`, start, end: D(30), off: false, orders, gmv: 1 });
    const bars = (until: string) => promoBars([{ month: "2026-06", promos: [promo("1", 90, "2026-05-20"), promo("3", 7)] }], ["2026-06"], programDays(file, D(1), until)).bars;
    const programs = (until: string) => bars(until).map((b) => ({ lane: b.lane, name: b.name, start: b.start, end: b.end, orders: b.orders!, gmv: 1, lifetime: b.lifetime, daily: b.daily, dailyTo: b.dailyTo }));
    // Phủ đủ kỳ: tổng là của tháng, không còn là số luỹ kế từ tháng trước. Mã không có trong file vẫn là thanh.
    expect(programRuns(c({ programs: programs(D(30)) })).rows.map((r) => [r.name, r.orders, r.bars.length, !!r.lifetime])).toEqual([["Mã 1", 10, 0, false], ["Mã 3", 7, 1, false]]);
    expect(programRuns(c({ programs: programs(D(5)) })).rows.map((r) => [r.name, r.orders, r.bars.length, !!r.lifetime])).toEqual([["Mã 1", 90, 1, true], ["Mã 3", 7, 1, false]]);
    // File tháng trước tải muộn: luỹ kế hai tháng bằng nhau, chương trình đã tắt vẫn phải hiện đơn đầu tháng.
    const late = { ...promo("2", 9, "2026-05-30"), off: true }, both = [{ month: "2026-05", promos: [late] }, { month: "2026-06", promos: [late] }];
    expect(promoBars(both, ["2026-06"])).toMatchObject({ bars: [], hiddenZero: 1 });
    expect(promoBars(both, ["2026-06"], programDays(file, D(1), D(30)))).toMatchObject({ bars: [{ name: "Mã 2", orders: 5, dailyTo: D(30) }], hiddenZero: 0 });
    // Phép trừ ra 3 vì file tháng trước tải muộn, từng ngày cộng được 10: lấy 10. File khuyến mãi mới hơn file từng ngày thì giữ phép trừ.
    const two = (last: number, now: number, until?: string) => [{ month: "2026-05", promos: [promo("1", last, "2026-05-20")] }, { month: "2026-06", until, promos: [promo("1", now, "2026-05-20")] }];
    const total = (files: ReturnType<typeof two>, to: string, months = ["2026-06"]) => promoBars(files, months, programDays(file, D(1), to)).bars[0].orders;
    expect([total(two(87, 90), D(30)), total(two(87, 90), D(5)), total(two(60, 90), D(5)), total(two(60, 90, D(5)), D(5))]).toEqual([10, 10, 30, 10]);
    // Xem nhiều tháng: tháng không có file từng ngày vẫn tính như cũ.
    expect(total(two(80, 90), D(30), ["2026-05", "2026-06"])).toBe(90);
    // File tháng 5 đã gồm 7 đơn của tháng 6: tháng 5 bớt 7, cả hai tháng vẫn là 90, không đếm hai lần.
    expect(total(two(87, 90), D(30), ["2026-05", "2026-06"])).toBe(90);
    const sale = { name: "Flash Sale Deal Chớp Nhoáng", start: D(1), end: D(30), orders: null, gmv: null };
    const h = flow(page(c({ programs: programs(D(30)), platform: [sale], saleItems: { [D(3)]: 8 } })));
    expect(h).toContain("Mã 1, 2/6: 4 đơn");
    expect(h).toContain("Flash Sale của TikTok, 3/6: 8 sản phẩm");
    expect(h).not.toContain("Deal Chớp Nhoáng");
    expect(flow(page(c({ platform: [sale] })))).toContain("Deal Chớp Nhoáng");
  });
  test("bảng từng ngày: tách kênh, kênh quá nhỏ dồn vào Kênh khác, không vượt cột; ngày ngoài file để trống chứ không ghi 0", () => {
    const part = (key: string, v: number) => ({ key, label: key, color: "#111", daily: new Map(days.map((d) => [d.date, v])) });
    const book = { from: D(1), to: D(20), cells: [[D(1), 9, "live", 10, 2], [D(1), 10, "card", 5, 1]], prices: [[D(1), "live", 4, 0, 0, 0, 800], [D(1), "card", 1, 0, 0, 0, 200]] } as unknown as OrderBook;
    const b = boardOf(c({}), new Map([[D(1), { hours: 3 }]]), { parts: [part("live", 6e5), part("video", 1e3), part("card", 6e5)], ads: new Map([[D(1), 5e4]]), book });
    expect(b.parts.map((p) => p.key)).toEqual(["live", "card"]);
    expect(b.days[0]).toEqual({ date: D(1), gmv: 1e6, parts: [6e5, 4e5], other: 0, placed: 15, cancelled: 3, paid: 200, ads: 5e4, hours: 3 });
    expect(b.days.map((d) => d.parts.reduce((a, v) => a + v, d.other))).toEqual(days.map((d) => d.gmv));
    expect([b.days[1].placed, b.days[1].paid, b.days[25].placed]).toEqual([0, null, null]);
    const h = html(React.createElement("div", { dangerouslySetInnerHTML: { __html: monthBoardHtml(b, [], [], "GMV") } }));
    expect(h).toMatch(/Kênh khác.*Đơn đặt.*Chưa có số liệu.*Khách thực trả.*Ads.*Giờ live/s);
    expect(monthBoardHtml(boardOf(c({}), new Map(), { parts: [], ads: null, book: null }), [], [], "GMV")).not.toMatch(/Đơn đặt|Khách thực trả|Ads|Giờ live/);
  });
  test("bản tiếng Anh không lẫn tiếng Việt", () => {
    setDisplayLang("en");
    const h = flow(page(c({ programs: [prog("Code A", 16, 30, 90), prog("Code B", 4, 4, 5), prog("Code C", 1, 9, 0)], flash: [{ start: D(5), end: D(6), slots: [], count: 2, orders: 3, gmv: 1, daily: { [D(5)]: 2 } }], stock: [{ kind: "out", item: "Bag", start: D(20), end: D(30), qty: 0, daily: {}, toEnd: true }] })));
    expect(VI.exec(h.replace(/<[^>]+>/g, " "))?.[0]).toBeUndefined();
  });
});

test("bảng của bố cục cũ: lệch nhiều mà dao động lớn thì nói chưa đủ ngày, hàng hết từ đầu kỳ nói rõ từ ngày nào", () => {
  const days = Array.from({ length: 30 }, (_, i) => ({ date: D(i + 1), gmv: 1e6, orders: i === 16 ? 60 : 1, visits: 100 }));
  const x = { days, programs: [{ lane: "voucher", name: "Mã", start: D(16), end: D(18), orders: 9, gmv: 1 }], stock: [{ kind: "out", item: "Túi", start: D(27), end: D(30), qty: 0, daily: {}, fromStart: true, toEnd: true }], stockCover: { start: D(27), end: D(30) }, camps: null, gifts: [], hasPromo: true } as ReportChanges;
  const h = html(React.createElement(MonthChangesPage, { no: "2", title: "T", platform: "TikTok", changes: x, live: new Map(), canManage: false }));
  expect(h).toContain("hưa đủ ngày để kết luận");
  expect(h).not.toContain("gần như không đổi");
  expect(h).toContain("Hết hàng ít nhất từ 27/6");
});

test("host và khung giờ: mỗi trang chỉ giữ câu của mình", () => {
  const i = { hosts: [{ name: "An", verdict: "above" as const, ci: "+20%", sessions: 9, borderline: false }], months: 3, slots: [{ label: "tối", gmvPerHour: 3e6, n: 8 }, { label: "sáng", gmvPerHour: 1e6, n: 8 }] };
  const host = peopleBlocks(i, "host"), slot = peopleBlocks(i, "slots"), both = peopleBlocks(i);
  expect(host.cause).toBe("");
  expect(host.advise).toContain("An");
  expect(host.advise).not.toContain("sáng");
  expect(slot.cause).toContain("tối");
  expect(slot.advise).not.toContain("An");
  expect(both.advise).toBe(`${host.advise} ${slot.advise}`);
  expect(peopleBlocks({ ...i, hosts: [] }, "slots").cause).toContain("tối");
});

describe("trang Khung giờ", () => {
  const slot = (label: string, cur: number | null, curN: number) => ({ label, cur, curN, prev: null, prevN: 0, change: null, tone: "flat" as const });
  test("khung dưới 3 phiên không được gọi là cao nhất hay thấp nhất", () => {
    const r = slotEnds([slot("Sáng", 9e6, 2), slot("Chiều", 2e6, 5), slot("Tối", 4e6, 5)]);
    expect([r.best?.label, r.worst?.label]).toEqual(["Tối", "Chiều"]);
    expect(slotEnds([slot("Tối", 4e6, 5)]).worst).toBeNull();
  });
  test("chưa có file đơn hàng: brand không thấy lời nhắc", () => {
    const el = (canManage: boolean) => flow(React.createElement(SlotsPage, { no: "5", title: "Khung giờ", platform: "TikTok", data: { slots: [slot("Tối", 4e6, 5), slot("Sáng", 1e6, 5)], prevPeriod: "T5", curPeriod: "T6" } as never, book: null, prev: null, camps: null, canManage }));
    expect(el(false)).toContain("cao nhất");
    expect(el(false)).not.toContain("Dữ Liệu Gốc");
    expect(el(true)).toMatch(/data-export-hide.*Dữ Liệu Gốc/s);
  });
});

describe("Top SKU", () => {
  const row = (name: string) => ({ name, rank: 1, prevRank: 1, gmv: 1e6, prevGmv: 1e6, gmvChange: 0, gmvLive: 0, orders: 5, itemsSold: 5, ctr: 1, ctor: 1 });
  const sku = { rows: [row("Vợt A"), row("Vợt B")], perDay: false, gmvNotComparable: false } as unknown as SkuMoves;
  const book = { items: [{ name: "vợt a", n: 50, x: 23 }] } as unknown as OrderBook;
  const changes = { stockEnd: { "vợt a": 0, "vợt b": 40 }, stockCover: { start: D(1), end: D(30) } } as unknown as ReportChanges;
  test("ghép theo tên: tỷ lệ hủy kèm số đơn, tồn cuối kỳ", () => {
    const h = skuTableHtml(sku, undefined, skuExtras(sku, book, changes));
    expect(h).not.toMatch(/Tải ảnh|Ảnh sản phẩm|thumb/);
    expect(h).toContain("46%");
    expect(h).toContain("23/50 đơn");
    expect(h).toContain("Tồn 30/6");
    expect(h).toContain(">hết<");
    expect(h).toContain(">40<");
  });
  test("report bố cục cũ không truyền cột phụ: trang vẫn vẽ được", () => {
    const data = { sku: { ...sku, risers: [], fallers: [] }, skuRank: null, gift: null, giftSlice: null, giftByMonth: [], giftMonthLabels: [], giftPeriodLabel: "", giftMaxPriceLabel: "", promo: null, prevMonthNo: 5, points: [] } as never;
    for (const extras of [undefined, {}, skuExtras(sku, book, changes)]) {
      const h = html(React.createElement(ProductsPageBody, { data, canManage: false, curDaysLabel: "30 ngày", prevMonthLabel: "T5", empty: null, extras } as never));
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
