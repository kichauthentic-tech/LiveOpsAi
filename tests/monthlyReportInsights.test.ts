// Report Tháng 8 phần (2026-09-25) — so cùng số ngày, tách nguyên nhân, tổng shop theo kênh, dấu hiệu
// xu hướng, bản nháp tóm tắt. Số mẫu lấy từ CROCS thật (T8 1–22 vs T9 1–22, đo 2026-09-25).
// Chạy: npm test    (chỉ file này: npx vitest run tests/monthlyReportInsights.test.ts)
import { expect, test } from "vitest";
import {
  autoNextSteps,
  autoSummary,
  campCompare,
  channelMix,
  compareWindow,
  driverBreakdown,
  liveStatsFromRows,
  LiveStats,
  planCampAllocation,
  shopKpiProgress,
  shopTotals,
  skuMoves
} from "../src/lib/report/monthlyReportInsights";
import type { CreatorLivePerfRow } from "../src/lib/dataraw/creatorLivePerfSlice";

test("cửa sổ so sánh: tháng chưa hết so cùng số ngày, tháng đủ so trọn tháng, tháng trước ngắn hơn thì cắt ở ngày cuối", () => {
  expect(compareWindow("2026-09", "2026-09-22")).toMatchObject({ curEnd: "2026-09-22", prevEnd: "2026-08-22", partial: true, label: "1–22/09 so với 1–22/08" });
  // Tháng 9 có 30 ngày: có số tới 30/09 là ĐỦ tháng ⇒ so trọn tháng 8 (31 ngày), không cắt ở 30/08.
  expect(compareWindow("2026-09", "2026-09-30")).toMatchObject({ curEnd: "2026-09-30", prevEnd: "2026-08-31", partial: false });
  // 1–30/03 so với tháng 2 (28 ngày) ⇒ cắt ở 28/02, không ra ngày 30/02.
  expect(compareWindow("2026-03", "2026-03-30")).toMatchObject({ prevEnd: "2026-02-28", partial: true });
  // Chưa có ca nào có số ⇒ coi như trọn tháng.
  expect(compareWindow("2026-09", null)).toMatchObject({ curEnd: "2026-09-30", partial: false });
});

function row(startTimeIso: string, gmv: number, extra: Partial<CreatorLivePerfRow> = {}): CreatorLivePerfRow {
  return {
    startTime: startTimeIso, hours: 2, gmv, itemsSold: 0, orders: 2, skuOrders: 2, customers: 0, aov: 0, views: 100, impressions: 0,
    gmvPerHour: 0, avgViewDurationSec: 0, liveCtr: 0, productImpressions: 50, productClicks: 10, ctr: 0, ctor: 0,
    newFollowers: 0, comments: 0, shares: 0, likes: 0, ...extra
  } as CreatorLivePerfRow;
}

test("chỉ số theo cửa sổ lọc theo NGÀY GIỜ VN của giờ bắt đầu ca", () => {
  // 23/09 00:30 giờ VN = 22/09 17:30Z — thuộc ngày 23 (VN), không lọt vào cửa sổ 1–22.
  const rows = [row("2026-09-22T10:00:00.000Z", 100), row("2026-09-22T17:30:00.000Z", 999)];
  const s = liveStatsFromRows(rows, "2026-09-01", "2026-09-22");
  expect(s.sessions).toBe(1);
  expect(s.gmv).toBe(100);
  expect(s.ctor).toBe(20);
  expect(s.gmvPerView).toBe(1);
});

test("CTOR = Orders ÷ Product clicks, không đếm SKU order (quà tặng kèm làm SKU order > số đơn)", () => {
  // CROCS T6: đơn giày kèm Jibbitz 0đ ⇒ SKU order gần gấp đôi Orders; CTOR theo SKU order ra 1,99%, theo Orders 1,13%.
  const s = liveStatsFromRows([row("2026-06-10T03:00:00.000Z", 100, { orders: 113, skuOrders: 199, productClicks: 10_000 })], "2026-06-01", "2026-06-30");
  expect(s.ctor).toBeCloseTo(1.13, 5);
});

const stats = (gmv: number, hours: number, views: number, extra: Partial<LiveStats> = {}): LiveStats => ({
  sessions: 1, gmv, hours, views, orders: 1, skuOrders: 1, itemsSold: 1, productImpressions: 1, productClicks: 1,
  gmvPerHour: gmv / hours, viewsPerHour: views / hours, gmvPerView: gmv / views, ctr: null, ctor: null, aov: null,
  upt: null, avgPrice: null, liveCtr: null, impressions: 0, errViews: 0, impressionHours: 0, watchSecViews: 0, watchViews: 0,
  err: null, avgViewSec: null, impressionsPerHour: null, ...extra
});
// CROCS thật: 1–22/08 vs 1–22/09 (đo 2026-09-26 từ live_sessions, CTOR = Orders ÷ clicks).
const t8 = stats(4_309_000_000, 153.6, 526_400, { liveCtr: 55.98, ctor: 1.35, aov: 1_084_000 });
const t9 = stats(3_517_000_000, 177.8, 496_400, { liveCtr: 52.43, ctor: 1.18, aov: 1_146_000 });

test("tách nguyên nhân: GMV = Giờ live × Views/giờ × LIVE CTR × CTOR × AOV, 5 phần cộng đúng ΔGMV, chiều đúng như CROCS", () => {
  const d = driverBreakdown(t8, t9)!;
  const sum = d.parts.reduce((a, p) => a + p.value, 0);
  expect(Math.abs(sum - d.delta)).toBeLessThan(1);
  const by = Object.fromEntries(d.parts.map((p) => [p.key, p.value]));
  expect(by.hours).toBeGreaterThan(0); // giờ live tăng
  expect(by.viewsPerHour).toBeLessThan(0); // traffic mỗi giờ giảm — phần lớn nhất
  expect(by.liveCtr).toBeLessThan(0);
  expect(by.ctor).toBeLessThan(0);
  expect(by.aov).toBeGreaterThan(0); // AOV tăng bù lại
  expect(Math.abs(by.viewsPerHour)).toBeGreaterThan(Math.abs(by.ctor));
  // Thiếu một thừa số ở một bên ⇒ không bịa phần tách.
  expect(driverBreakdown(t8, { ...t9, ctor: null })).toBeNull();
  // GMV không đổi ⇒ không chia cho 0.
  const flat = driverBreakdown(t8, stats(4_309_000_000, 170, 526_400, { liveCtr: 55, ctor: 1.3, aov: 1_100_000 }))!;
  expect(flat.parts.every((p) => Number.isFinite(p.value))).toBe(true);
});

test("toàn shop: cộng theo ngày trong cửa sổ; 4 kênh ÷ tổng để kiểm chéo", () => {
  const slice = {
    hasAnyBatch: true,
    days: [
      { date: "2026-09-01", gmv: 1000, refunds: 150, orders: 1, visitors: 5, liveLinked: 600, affiliate: 100, video: 50 },
      { date: "2026-09-23", gmv: 9999, refunds: 0, orders: 0, visitors: 0, liveLinked: 0, affiliate: 0, video: 0 }
    ]
  };
  const t = shopTotals(slice, "2026-09-01", "2026-09-22")!;
  expect(t).toMatchObject({ gmv: 1000, days: 1, through: "2026-09-01" });
  const mix = channelMix("2026-09", t, 250)!;
  expect(mix.coverage).toBe(100);
  expect(mix.refundRate).toBe(15);
  expect(shopTotals({ hasAnyBatch: false, days: [] }, "2026-09-01", "2026-09-30")).toBeNull();
  expect(channelMix("2026-09", t, null)!.coverage).toBeNull();
});

test("kết luận trước: kết quả, nguyên nhân quy ra tiền, thị trường hay vận hành, cơ hội lớn nhất, lưu ý quà tặng", () => {
  const window = compareWindow("2026-09", "2026-09-22");
  const input = {
    month: "2026-09",
    window,
    shopCur: { gmv: 5_207_000_000, refunds: 0, orders: 0, visitors: 0, liveLinked: 0, affiliate: 0, video: 0, days: 22, through: "2026-09-22" },
    shopPrev: null,
    liveCur: { ...t9, ctr: 3.17 },
    livePrev: t8,
    drivers: driverBreakdown(t8, t9),
    targetGmv: null,
    nextMonth: "2026-10",
    nextPlan: { targetGmv: 5_500_000_000, status: "draft" as const, slotCount: 75 },
    controlLine: "So với các kênh còn lại của shop (Daily): livestream YFB −19%, các kênh còn lại +1%, lượt vào shop −4% ⇒ phần giảm nằm ở vận hành livestream.",
    controlOpsGroup: "daily" as const,
    dailyGap: { line: "Nếu Daily giữ GMV/giờ kỳ trước (28,8M/giờ, nay 17,9M/giờ) với 98,2 giờ live đã thực hiện, LIVE GMV có thêm ~1,07B.", value: 1_070_000_000 },
    giftLine: "Quà tặng kèm (sản phẩm giá dưới 20K) giảm từ 0,13 xuống 0,00 món mỗi đơn toàn shop (T8 → nay) — đây là lý do chính UPT giảm; không tính quà tặng, UPT toàn shop 1,11 → 1,08."
  };
  const lines = autoSummary(input);
  const summary = lines.join("\n");
  expect(lines[0]).toContain("5,21B");
  expect(lines[0]).toContain("67,5% tổng shop");
  expect(lines[1]).toContain("1–22/09 so với 1–22/08");
  expect(lines[1]).toContain("−18,4%");
  expect(lines[1]).toMatch(/GMV\/giờ giảm chủ yếu do Views\/giờ \(−19%, −[\d,]+M\) và CTOR \(−13%/);
  expect(lines[1]).toContain("AOV +6% bù lại");
  expect(summary).toContain("phần giảm nằm ở vận hành livestream");
  // Cơ hội ngày thường (1,07 tỷ) lớn hơn đưa Views/giờ về mức cũ (~800tr) ⇒ chọn ngày thường.
  expect(summary).toContain("Cơ hội lớn nhất: nếu Daily giữ GMV/giờ kỳ trước");
  expect(summary).toContain("Quà tặng");
  // Không còn các câu dựa trên UPT/CTOR "giảm N tháng liên tiếp" (bị quà tặng làm méo).
  expect(summary).not.toMatch(/tháng liên tiếp/);
  expect(lines.length).toBeLessThanOrEqual(5);

  const next = autoNextSteps(input).join("\n");
  expect(next).toContain("Views/giờ −19% so với cùng kỳ. Điểm nghẽn ở traffic");
  expect(next).toContain("Daily: livestream kém hơn các kênh còn lại của shop");
  expect(next).toContain("Trao đổi với brand về chương trình quà tặng");
  // Target + số ca tháng sau đã ở 2 ô ngay dưới danh sách — không viết lại thành 1 việc.
  expect(next).not.toContain("5,5B");
  expect(autoNextSteps({ ...input, nextPlan: null }).join("\n")).toContain("Chốt target và lịch live tháng 10.");
  // Việc của các phần (đã bỏ trùng) nối sau, không lặp.
  const sku = "Kiểm tra Baya Platform - Winter White: tồn kho, giá và thời lượng giới thiệu trên live (GMV mỗi ngày −32%).";
  const withSteps = autoNextSteps({ ...input, sectionSteps: [sku, sku] });
  expect(withSteps.filter((l) => l === sku)).toHaveLength(1);

  // Không có cơ hội ngày thường ⇒ chọn thừa số tụt nhiều tiền nhất.
  const alt = autoSummary({ ...input, dailyGap: null, controlLine: null, giftLine: null }).join("\n");
  expect(alt).toMatch(/Cơ hội lớn nhất: đưa Views\/giờ về mức kỳ trước \(3\.427, nay 2\.792\)/);

  // Ca có số tới 30/09 nhưng file shop chỉ tới 22/09 (CROCS T9 17/10): không được ghi "live = 100,2% tổng shop" — tỷ trọng
  // tính trên LIVE GMV cắt cùng ngày với file shop, và câu nói rõ file shop mới tới đâu.
  const fullWindow = compareWindow("2026-09", "2026-09-30");
  const short = autoSummary({ ...input, window: fullWindow, liveCur: { ...t9, gmv: 5_220_000_000 }, liveForShare: 3_515_000_000 })[0];
  expect(short).toContain("File shop mới tới 22/09");
  expect(short).toContain("67,5% cùng kỳ");
  expect(short).not.toContain("100,");
});

test("so camp với camp tháng trước: mỗi tháng dùng khoảng camp của chính nó", () => {
  // Tháng 9 dời D-Day sang 20–22/09; tháng 8 không dời ⇒ 08/08 vẫn phải là D-Day của tháng 8.
  const cur = [row("2026-09-09T03:00:00.000Z", 100), row("2026-09-21T03:00:00.000Z", 300)];
  const prev = [row("2026-08-08T03:00:00.000Z", 500), row("2026-08-10T03:00:00.000Z", 50)];
  const rows = campCompare(
    cur, { start: "2026-09-01", end: "2026-09-30", overrides: { dday: { start: "2026-09-20", end: "2026-09-22" } } },
    prev, { start: "2026-08-01", end: "2026-08-31" },
    { dday: 400 }
  );
  const dday = rows.find((r) => r.key === "dday")!;
  expect(dday.cur.gmv).toBe(300);
  expect(dday.prev.gmv).toBe(500);
  expect(dday.target).toBe(400);
  // 09/09 là D-Day cố định nhưng tháng 9 đã dời D-Day ⇒ thành ngày thường.
  expect(rows.find((r) => r.key === "daily")!.cur.gmv).toBe(100);
  expect(rows.find((r) => r.key === "daily")!.prev.gmv).toBe(50);
});

test("phân bổ Kế Hoạch Tháng theo camp: target, giờ (ca qua đêm), % và GMV/giờ cần", () => {
  const a = planCampAllocation([
    { date: "2026-10-10", startTime: "19:00", endTime: "00:00", targetGmv: 200 }, // D-Day, 5h qua nửa đêm
    { date: "2026-10-05", startTime: "10:00", endTime: "14:00", targetGmv: 600 } // ngày thường, 4h
  ], "TikTok");
  const by = Object.fromEntries(a.map((x) => [x.key, x]));
  expect(by.dday).toMatchObject({ target: 200, hours: 5, slots: 1, share: 25, requiredGmvPerHour: 40 });
  expect(by.daily).toMatchObject({ target: 600, hours: 4, share: 75, requiredGmvPerHour: 150 });
  expect(by.payday).toMatchObject({ target: 0, share: 0, requiredGmvPerHour: null });
});

test("hạng SKU: so hạng thẳng, % GMV tính MỖI NGÀY khi 2 file phủ số ngày khác nhau; SKU ngoài top tháng trước không bịa %", () => {
  const sku = (name: string, rank: number, gmv: number, extra = {}) => ({ name, rank, gmv, gmvLive: 0, orders: 10, ...extra });
  const prev = { items: [sku("Baya Platform", 1, 3_100), sku("Classic Bone", 2, 2_000), sku("Baya White", 8, 500)], sellingSkus: 40, limit: 30, hasAnyBatch: true, periodStart: "2026-08-01", periodEnd: "2026-08-31" };
  const cur = {
    items: [sku("Baya Platform", 1, 2_200, { orders: 417, skuOrders: 430, clicks: 32_503, impressions: 1_181_278 }), sku("Baya White", 2, 1_100), sku("Mới", 3, 900)],
    sellingSkus: 35, limit: 30, hasAnyBatch: true, periodStart: "2026-09-01", periodEnd: "2026-09-22"
  };
  const m = skuMoves(cur, prev)!;
  expect(m).toMatchObject({ perDay: true, curDays: 22, prevDays: 31, prevLimit: 30 });
  // 2.200/22 = 100/ngày vs 3.100/31 = 100/ngày ⇒ 0%, KHÔNG phải −29%.
  expect(m.rows[0].gmvChange).toBeCloseTo(0, 5);
  expect(m.rows[0].ctr).toBeCloseTo(2.75, 2);
  expect(m.rows[0].ctor).toBeCloseTo(1.28, 2); // Orders 417 ÷ clicks 32.503 (deck Crocs), không phải SKU order
  expect(m.rows[1]).toMatchObject({ rank: 2, prevRank: 8 });
  expect(m.rows[2]).toMatchObject({ prevRank: null, gmvChange: null });
  // Cùng số ngày ⇒ so GMV thẳng.
  expect(skuMoves({ ...cur, periodEnd: "2026-09-30" }, { ...prev, periodEnd: "2026-08-30" })!.perDay).toBe(false);
});

test("KPI cả shop: tháng đủ so thẳng (deck Crocs T8 9,1 tỷ vs KPI 8,4 tỷ); tháng dở dự kiến theo nhịp cùng kỳ tháng trước", () => {
  const shop = (gmv: number, through: string) => ({ gmv, refunds: 0, orders: 0, visitors: 0, liveLinked: 0, affiliate: 0, video: 0, days: 1, through });
  const full = shopKpiProgress(8_400_000_000, shop(9_100_000_000, "2026-08-31"), 31, null)!;
  expect(full.partial).toBe(false);
  expect(full.pct).toBeCloseTo(108.33, 1);
  expect(full.projected).toBe(9_100_000_000);
  // T9 tới 22/09 = 5,21 tỷ; T8 1–22 = 6,75 tỷ trên cả tháng 9,1 tỷ ⇒ còn ~26% GMV nằm ở 9 ngày cuối (có Pay Day).
  const sep = shopKpiProgress(8_000_000_000, shop(5_210_000_000, "2026-09-22"), 30, { toDay: 6_750_000_000, total: 9_100_000_000 })!;
  expect(sep.partial).toBe(true);
  expect(sep.method).toBe("prev");
  expect(sep.projected).toBeCloseTo(7_023_852_000, -6);
  // Không có tháng trước ⇒ chia đều theo ngày.
  const lin = shopKpiProgress(8_000_000_000, shop(5_210_000_000, "2026-09-22"), 30, null)!;
  expect(lin.method).toBe("linear");
  expect(lin.projected).toBeCloseTo((5_210_000_000 / 22) * 30, -3);
  expect(shopKpiProgress(0, shop(1, "2026-09-22"), 30, null)).toBeNull();
  expect(shopKpiProgress(8_000_000_000, null, 30, null)).toBeNull();

  const base = {
    month: "2026-08", window: compareWindow("2026-08", "2026-08-31"), shopCur: shop(9_100_000_000, "2026-08-31"), shopPrev: null,
    liveCur: t9, livePrev: t8, drivers: null, targetGmv: null, nextMonth: "2026-09", nextPlan: null
  };
  expect(autoSummary({ ...base, shopKpi: full })[0]).toContain("Total GMV đạt 108% KPI 8,4B (vượt 700M).");
  expect(autoSummary({ ...base, shopKpi: sep })[0]).toMatch(/Total GMV đạt 65% KPI 8B; theo tốc độ cùng kỳ tháng trước, dự báo cuối tháng ~7,02B \(88% KPI\)\./);
});

test("hạng SKU: file tháng trước phủ nhiều tháng (04/05–31/10) ⇒ không so % GMV (không phình ~6 lần thành −80% khắp bảng), hạng vẫn hiện", () => {
  const sku = (name: string, rank: number, gmv: number) => ({ name, rank, gmv, gmvLive: 0, orders: 10 });
  const prev = { items: [sku("A", 1, 600_000), sku("B", 2, 300_000)], sellingSkus: 2, limit: 30, hasAnyBatch: true, periodStart: "2026-10-01", periodEnd: "2026-10-31", spansBeyondMonth: true };
  const cur = { items: [sku("A", 1, 90_000), sku("B", 2, 60_000)], sellingSkus: 2, limit: 30, hasAnyBatch: true, periodStart: "2026-11-01", periodEnd: "2026-11-27" };
  const m = skuMoves(cur, prev)!;
  expect(m.gmvNotComparable).toBe(true);
  expect(m.rows.map((r) => r.gmvChange)).toEqual([null, null]);
  expect(m.rows[1]).toMatchObject({ rank: 2, prevRank: 2 });
});
