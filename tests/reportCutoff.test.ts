// Mốc chốt số Report Tháng (30/11): mỗi account chốt số tới một ngày tự chọn (vd 25) — report không kéo thêm ngày sau mốc.
// Chạy: npx vitest run tests/reportCutoff.test.ts
import { beforeEach, expect, test, vi } from "vitest";
import type { LiveSession } from "../src/types";
import type { DataRawImportStamp } from "../src/lib/db/brandDataRaw";

let imports: DataRawImportStamp[] = [];
const calls: string[] = [];

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
vi.mock("../src/lib/timeline/load", () => ({ loadTimeline: async () => ({ days: [], promos: { bars: [], hiddenZero: 0 }, gifts: [], stock: [], sellers: new Set(), camps: {}, sources: {} }) }));
vi.mock("../src/lib/orders/load", () => ({ loadOrderBook: async () => null }));
vi.mock("../src/lib/db/brandDataRaw", () => ({ fetchDataRawImportStamps: async () => imports }));
vi.mock("../src/lib/db/monthlyReportSnapshots", () => ({ fetchSnapshotPieces: async () => null }));
vi.mock("../src/lib/dataraw/creatorLivePerfSlice", () => ({
  fetchCreatorLivePerfMonthSlice: async () => ({ rows: [], missingDays: [], hasAnyBatch: false })
}));
const day = (date: string) => ({ date, gmv: 100, refunds: 0, orders: 1, visitors: 10, liveLinked: 50, affiliate: 0, video: 5 });
vi.mock("../src/lib/dataraw/monthlyProductSlice", () => ({
  fetchOverlappingBatchRows: async () => ({ rows: [], columns: [], hasAnyBatch: false, importedAt: null, periodEnd: null }),
  fetchProductListAggWithPeriod: async (_b: string, s: string, e: string) => ({ agg: { v: 2, skus: [], cardGmv: 0, hasSkuCols: true, hasCardCol: true, rowCount: 0 }, periodStart: s, periodEnd: e }),
  fetchShopDaysMonthSlice: async (_b: string, s: string) => (calls.push(`shopDays ${s}`), { days: [day(s), day(s.slice(0, 8) + "20"), day(s.slice(0, 8) + "25"), day(s.slice(0, 8) + "27")], hasAnyBatch: true }),
  fetchCardGmvMonthSlice: async () => ({ cardGmv: 0, hasAnyBatch: true }),
  fetchAdsMonthSlice: async (_b: string, s: string) => ({ days: [{ date: s, cost: 10, orders: 1, revenue: 200 }, { date: s.slice(0, 8) + "28", cost: 10, orders: 1, revenue: 200 }], hasAnyBatch: true }),
  fetchTopPromotionsMonthSlice: async () => ({ items: [], hasAnyBatch: true, excludedMultiMonth: 0 }),
  topSkuFromAgg: () => ({ items: [], hasAnyBatch: true }),
  skuRankFromAgg: () => ({ items: [], sellingSkus: 0, limit: 30, hasAnyBatch: true })
}));

const { buildMonthlyReportSnapshot, snapshotFreshness, snapshotView } = await import("../src/lib/report/monthlySnapshot");
const { normalizeCutoff, withinCutoff, cutoffToday, cutoffFileGaps, cutoffGapText } = await import("../src/lib/report/reportCutoff");

const B = "brand-crocs";
const M = "2026-11";
function ca(id: string, date: string, extra: Partial<LiveSession> = {}): LiveSession {
  return {
    id, title: id, brandId: B, brandName: "CROCS", shopTikTokHandle: "", monthPublished: true,
    studioId: "", studioName: "", hostId: "h1", hostName: "Host", assistantName: "", coHostName: "",
    platform: "TikTok", date, startTime: "09:00", endTime: "12:00", status: "Completed",
    targetGmv: 0, actualGmv: 100, totalOrders: 1, avgWatchTimeSeconds: 0, peakViewers: 0,
    totalViews: 0, ctrAvg: 0, cvrAvg: 0, liveDurationMinutes: 120, dataSource: "tiktok_reconciled", ...extra
  } as LiveSession;
}
const imp = (id: string, reportType: DataRawImportStamp["reportType"], periodStart: string, periodEnd: string, importedAt = "2026-11-27T08:00:00Z"): DataRawImportStamp => ({ id, reportType, periodStart, periodEnd, importedAt });

const sessions = [
  ca("aug", "2026-08-26"),
  ca("sep", "2026-09-27"),
  ca("oct", "2026-10-28"), // tháng trước: KHÔNG cắt (cột so sánh tự cắt cùng kỳ 1–N)
  ca("n1", "2026-11-05"),
  ca("n25", "2026-11-25"),
  ca("n26", "2026-11-26"),
  ca("n27", "2026-11-27")
];

beforeEach(() => {
  calls.length = 0;
  imports = [imp("sa", "shop_analytics", "2026-11-01", "2026-11-27"), imp("pl", "product_list", "2026-11-01", "2026-11-27"), imp("pr", "shop_promotion", "2026-11-01", "2026-11-25")];
});

test("normalizeCutoff chỉ nhận ngày trong tháng report", () => {
  expect(normalizeCutoff(M, "2026-11-25")).toBe("2026-11-25");
  expect(normalizeCutoff(M, "2026-11-30")).toBe("2026-11-30");
  expect(normalizeCutoff(M, "2026-12-01")).toBeNull();
  expect(normalizeCutoff(M, "2026-11-31")).toBeNull();
  expect(normalizeCutoff(M, "")).toBeNull();
  expect(normalizeCutoff(M, undefined)).toBeNull();
});

test("withinCutoff cắt riêng tháng report, cutoffToday = ngày sau mốc (không vượt hôm nay)", () => {
  expect(withinCutoff("2026-11-26", M, "2026-11-25")).toBe(false);
  expect(withinCutoff("2026-11-25", M, "2026-11-25")).toBe(true);
  expect(withinCutoff("2026-10-28", M, "2026-11-25")).toBe(true);
  expect(withinCutoff("2026-11-28", M, null)).toBe(true);
  expect(cutoffToday("2026-11-25", "2026-11-30")).toBe("2026-11-26");
  expect(cutoffToday("2026-11-30", "2026-11-28")).toBe("2026-11-28");
  expect(cutoffToday(null, "2026-11-30")).toBe("2026-11-30");
});

test("bản chụp có mốc 25/11: bỏ ca 26–27/11 của tháng report, giữ ca tháng trước; số theo ngày cắt lúc đọc", async () => {
  const { snapshot } = await buildMonthlyReportSnapshot({ brandId: B, month: M, sessions, brandPlatformRates: [], cutoff: "2026-11-25" });
  expect(snapshot.cutoff).toBe("2026-11-25");
  expect(snapshot.sessions.map((s) => s.id).sort()).toEqual(["aug", "n1", "n25", "oct", "sep"]);
  expect(snapshot.coverage.sessionsThrough).toBe("2026-11-25");
  expect(snapshot.coverage.datarawThrough.shop_analytics).toBe("2026-11-25");
  const v = snapshotView(snapshot);
  expect(v.shopDays[M]!.days.map((d) => d.date)).toEqual(["2026-11-01", "2026-11-20", "2026-11-25"]);
  expect(v.shopDays["2026-10"]!.days.map((d) => d.date)).toContain("2026-10-27"); // tháng trước giữ nguyên
  expect(v.ads[M]!.days.map((d) => d.date)).toEqual(["2026-11-01"]);
  // Piece lưu nguyên số file ⇒ đổi mốc không phải tải lại file.
  expect((snapshot.pieces[`shopDays|${M}`].data as { days: unknown[] }).days).toHaveLength(4);
});

test("Cập nhật số liệu giữ mốc cũ; null bỏ mốc; ca sau mốc đổi không làm report cũ", async () => {
  const first = (await buildMonthlyReportSnapshot({ brandId: B, month: M, sessions, brandPlatformRates: [], cutoff: "2026-11-25" })).snapshot;
  const again = (await buildMonthlyReportSnapshot({ brandId: B, month: M, sessions, brandPlatformRates: [], previous: first })).snapshot;
  expect(again.cutoff).toBe("2026-11-25");
  const cleared = (await buildMonthlyReportSnapshot({ brandId: B, month: M, sessions, brandPlatformRates: [], previous: first, cutoff: null })).snapshot;
  expect(cleared.cutoff).toBeNull();
  expect(cleared.sessions.some((s) => s.id === "n27")).toBe(true);

  const later = sessions.map((s) => (s.id === "n27" ? { ...s, actualGmv: 999 } : s)).concat(ca("n29", "2026-11-29"));
  expect(snapshotFreshness(first, { sessions: later, brandPlatformRates: [], imports }).changedSessions).toBe(0);
  const inside = sessions.map((s) => (s.id === "n25" ? { ...s, actualGmv: 999 } : s));
  expect(snapshotFreshness(first, { sessions: inside, brandPlatformRates: [], imports }).changedSessions).toBe(1);
});

test("cutoffFileGaps: file tổng cả kỳ phải đúng 1 → mốc; file theo ngày chỉ cần phủ tới mốc", () => {
  const gaps = cutoffFileGaps("TikTok", M, "2026-11-25", imports);
  expect(gaps).toEqual([{ label: "Sản Phẩm (Product List)", periodStart: "2026-11-01", periodEnd: "2026-11-27", kind: "over" }]);
  expect(cutoffGapText(gaps, "2026-11-25")).toContain("xuất lại bản 01–25/11");
  expect(cutoffFileGaps("TikTok", M, null, imports)).toEqual([]);
  const short = cutoffFileGaps("TikTok", M, "2026-11-28", imports);
  expect(short.map((g) => `${g.label}:${g.kind}`)).toEqual(["Sản Phẩm (Product List):short", "Khuyến Mãi:short", "Shop Analytics:short"]);
  // Shopee: overview 1–30 (chọn cả tháng) vượt mốc; Live List 1–27 theo phiên ⇒ không báo.
  const sh = cutoffFileGaps("Shopee", M, "2026-11-25", [imp("ov", "shopee_overview", "2026-11-01", "2026-11-30"), imp("ll", "shopee_live_list", "2026-11-01", "2026-11-27")]);
  expect(sh.map((g) => g.label)).toEqual(["Tổng quan tháng (overview)"]);
});

test("Shopee: ca sau mốc đổi không làm bản chụp có mốc thành cũ", async () => {
  const { shopeeSessionsSig, shopeeSnapshotFreshness, SHOPEE_SNAPSHOT_VERSION } = await import("../src/lib/report/shopeeSnapshot");
  const sp = sessions.map((s) => ({ ...s, platform: "Shopee" }) as LiveSession);
  const inCut = sp.filter((s) => withinCutoff(s.date, M, "2026-11-25"));
  const snap = { version: SHOPEE_SNAPSHOT_VERSION, brandId: B, month: M, stamps: [], sessionsSig: shopeeSessionsSig(inCut, B, M), cutoff: "2026-11-25" } as unknown as Parameters<typeof shopeeSnapshotFreshness>[0];
  const later = sp.map((s) => (s.id === "n27" ? { ...s, actualGmv: 5 } : s));
  expect(shopeeSnapshotFreshness(snap, { sessions: later, stamps: [] }).sessionsChanged).toBe(false);
  const inside = sp.map((s) => (s.id === "n1" ? { ...s, actualGmv: 5 } : s));
  expect(shopeeSnapshotFreshness(snap, { sessions: inside, stamps: [] }).sessionsChanged).toBe(true);
});

test("ca tăng cường (boostTarget) không bị báo 'đổi' ngay sau khi chốt", async () => {
  const withBoost = [...sessions, ca("boost", "2026-10-15", { targetGmv: 50_000_000, boostTarget: true } as Partial<LiveSession>)];
  const { snapshot } = await buildMonthlyReportSnapshot({ brandId: B, month: M, sessions: withBoost, brandPlatformRates: [] });
  expect(snapshotFreshness(snapshot, { sessions: withBoost, brandPlatformRates: [], imports }).changedSessions).toBe(0);
});
