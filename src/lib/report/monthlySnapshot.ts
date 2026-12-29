import { BrandPlatformRate, DataRawReportType, LiveSession } from "../../types";
import { planTargetOf } from "../performance/targetAllocation";
import { CreatorLivePerfMonthSlice, fetchCreatorLivePerfMonthSlice } from "../dataraw/creatorLivePerfSlice";
import {
  AdsMonthSlice,
  fetchAdsMonthSlice,
  fetchOverlappingBatchRows,
  CardGmvMonthSlice,
  fetchCardGmvMonthSlice,
  fetchShopDaysMonthSlice,
  ShopDaysMonthSlice,
  fetchProductListAggWithPeriod,
  fetchTopPromotionsMonthSlice,
  PromotionMonthSlice,
  SkuRankSlice,
  skuRankFromAgg,
  topSkuFromAgg,
  TopSkuMonthSlice
} from "../dataraw/monthlyProductSlice";
import type { ProductListAgg } from "../dataraw/productListAgg";
import { lastDataDay } from "../dataraw/filePeriod";
import { loadTimeline } from "../timeline/load";
import { loadOrderBook } from "../orders/load";
import { liveMinutes, type OrderBook } from "../orders/orderView";
import { loadAffBook } from "../affiliate/load";
import { reportAffMonth, type ReportAffMonth } from "../affiliate/reportAffiliate";
import { loadReportYfb, type ReportAffYfb } from "../affiliate/reportYfb";
import { bookFromTikTok, type TrafficBook } from "../traffic/trafficBook";
import { customersFromTikTok, type CustomerBook } from "../customers/customerBook";
import { buildReportChanges, cutChanges, lacksDaily, type ReportChanges } from "./monthChanges";
import { DataRawImportStamp, fetchDataRawImportStamps } from "../db/brandDataRaw";
import { fetchSnapshotPieces } from "../db/monthlyReportSnapshots";
import { giftSliceFromAgg, type GiftSlice } from "./deepAnalysis";
import { hasLiveNumbers, sessionsInRange } from "./sessionsLivePerf";
import { platformOf } from "../reportPlatform";
import { sessionDurationHours } from "../pnl";
import { plausibleLiveMinutes } from "../sessionStatus";
import { PLATFORM_PROFILES } from "../platforms/profiles";
import { normalizeCutoff, withinCutoff } from "./reportCutoff";

// Bản chụp số liệu Report Tháng (2026-09-25, migration 0119).
//
// Report Tháng từng tính lại TẤT CẢ mỗi lần mở (~17 MB/lần với CROCS T9, xem 0119). Giờ ops bấm nút →
// dựng bản chụp ở đây → lưu DB; mọi lần mở chỉ đọc bản chụp. Bản chụp giữ NGUYÊN LIỆU mà
// MonthlyReportTabs vốn ăn (ca của 4 tháng, target kế hoạch, rate card, các slice Dữ Liệu Gốc), KHÔNG
// giữ con số đã tính: 6 tab giữ nguyên công thức, chỉ đổi chỗ lấy đầu vào — không có bản công thức thứ
// hai để lệch nhau.
//
// Mỗi slice Dữ Liệu Gốc là một "piece" kèm `stamp` = danh sách batch (id@imported_at) nó được tính
// từ + phiên bản công thức. Bấm cập nhật mà stamp không đổi thì dùng lại piece cũ, không tải gì — và
// piece của tháng trước lấy thẳng từ bản chụp tháng trước (cùng khoá) thay vì tải lại file tháng trước.
//
// Đổi công thức của bất kỳ fetch*Slice nào dùng ở đây ⇒ TĂNG PIECE_VERSION, nếu không piece cũ tính
// theo công thức cũ vẫn được coi là "còn mới".
// v2 (2026-09-25): thêm piece shopDays + cardGmv cho 4 tháng (Report Tháng 8 phần — "Toàn shop & kênh",
// so cùng số ngày). Bản chụp v1 vẫn đọc được; phần thiếu hiện "bấm Cập nhật số liệu".
// v3 (2026-09-26): ca lưu thêm coHostId/coHostName — bảng "Host Theo Loại Ngày" ghi giờ trợ live.
// Bản chụp v2 không có trợ live ⇒ cột đó trống, report nhắc bấm cập nhật.
// Report Tháng (bản này) là report của sàn TikTok; Shopee có bản chụp riêng (shopeeSnapshot.ts).
const REPORT_PLATFORM_OF_SNAPSHOT = PLATFORM_PROFILES.TikTok.id;

export const SNAPSHOT_VERSION = 3;
// Piece v2 (2026-09-27, gộp Phân tích sâu vào Report Tháng): skuRank thêm skusFor80Pct; topPromo thêm
// discount/ROI từng chương trình, tổng giảm giá, top chương trình dài hạn. Bản chụp piece v1 báo "công thức
// đổi" ⇒ bấm Cập nhật số liệu là có; trước đó các cột mới hiện "—".
// v3 (2026-10-28): ShopDayLite thêm liveDirect/liveIndirect/affDirect/affIndirect (khối Direct vs Indirect ở trang Toàn shop).
// v4 (2026-11-27): topPromo lưu đủ mọi chương trình trong tháng + cột Loại + Tỷ lệ giảm giá trung bình (CTKM gom theo loại).
// v5/v6 (2026-12-11): gifts lưu thêm spansBeyondMonth (file Sản Phẩm phủ nhiều tháng ⇒ UPT toàn shop "—" thay vì món 6 tháng ÷ đơn 1 tháng); shopDays đọc thêm "GMV nhờ video của nhà sáng tạo" (TikTok đổi tên cột video) + `card` = "GMV thẻ sản phẩm".
const PIECE_VERSION = 6;

export interface SnapshotPiece<T = unknown> {
  stamp: string;
  data: T;
}
export type SnapshotPieces = Record<string, SnapshotPiece>;

/** Chỉ các trường của ca mà Report Tháng đọc (sessionsLivePerf / hostPerformance / MonthlyReportTabs).
 *  Đo thật: giữ nguyên LiveSession thì 229 ca CROCS nặng ~260 KB (kèm cả sidecar `report`, id phụ,
 *  tên phòng…) — bản chụp tải MỖI lần mở nên cắt về đúng phần dùng. Thêm trường mới vào report mà
 *  quên thêm ở đây thì ca hydrate ra giá trị mặc định (0/"") — nhớ thêm cả vào SESSION_SIG_FIELDS
 *  nếu trường đó ảnh hưởng số. `brandId` không lưu (bằng snapshot.brandId). */
const SNAPSHOT_SESSION_FIELDS = [
  "id", "brandName", "date", "startTime", "endTime", "status", "platform", "hostId", "hostName", "title",
  "targetGmv", "actualGmv", "totalOrders", "totalViews", "avgWatchTimeSeconds", "dataSource", "monthPublished",
  "liveDurationMinutes", "actualStartAt", "actualEndAt", "attributedItemsSold", "attributedSkuOrders",
  "impressions", "productImpressions", "productClicks", "newFollowers", "commentsCount", "sharesCount", "likesCount",
  "liveRoomIds", "coHostId", "coHostName", "staffSegments"
] as const satisfies readonly (keyof LiveSession)[];
export type SnapshotSession = Partial<Pick<LiveSession, (typeof SNAPSHOT_SESSION_FIELDS)[number]>> & Pick<LiveSession, "id" | "date" | "status">;

export interface MonthlyReportSnapshot {
  version: number;
  brandId: string;
  month: string; // YYYY-MM
  computedAt: string;
  /** Ca của brand trong cửa sổ 4 tháng (tháng report + 3 tháng trước — biểu đồ xu hướng dùng 4
   *  tháng), trừ ca huỷ. targetGmv là giá trị ĐÃ phân bổ (applyAllocatedTargets) lúc chốt. */
  sessions: SnapshotSession[];
  /** "brandId|YYYY-MM" → tổng target Kế Hoạch Tháng đã chốt, chỉ các tháng trong cửa sổ. */
  planMonthTotals: Record<string, number>;
  rates: BrandPlatformRate[];
  pieces: SnapshotPieces;
  coverage: SnapshotCoverage;
  /** Mốc chốt số (30/11, lib/report/reportCutoff.ts): ca + số theo ngày của tháng report chỉ tới ngày này. Thiếu/null = tới ngày mới nhất có số. */
  cutoff?: string | null;
  /** YFB có book creator trong tháng không (28/12). Thiếu = bản chụp cũ hoặc lúc chốt không đọc được: report không nói gì về YFB. */
  yfb?: ReportAffYfb;
}

export interface SnapshotCoverage {
  /** Ngày muộn nhất trong tháng report có ca đã có số. */
  sessionsThrough: string | null;
  /** Theo loại file: kỳ muộn nhất phủ tới trong tháng report (null = tháng đó chưa có file loại này). */
  datarawThrough: Partial<Record<DataRawReportType, string | null>>;
}

// ---------- tháng ----------

export function monthBounds(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}` };
}
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
/** 4 tháng cũ → mới, kết thúc ở `month` — đúng cửa sổ `last4Months` của MonthlyReportTabs. */
export function reportWindow(month: string): string[] {
  return [shiftMonth(month, -3), shiftMonth(month, -2), shiftMonth(month, -1), month];
}

// ---------- piece ----------

// skuRank (2026-09-26): top 30 SKU có hạng + phễu, cho tháng report VÀ tháng trước (hạng T-1 → T). Piece
// mới nên bản chụp cũ thiếu nó ⇒ báo "file Sản Phẩm" có thay đổi, bấm Cập nhật là có.
// gifts (2026-09-26, Report Tháng chuyên sâu): số món quà tặng (< 20k/món) + tổng món theo tháng, 4 tháng — tách UPT
// hàng bán thật khỏi quà. Piece mới ⇒ bản chụp cũ báo "file Sản Phẩm" có thay đổi, bấm Cập nhật là có.
// dailyPerf (file Live Performance Core Stats) BỎ 2026-09-29: file đó cộng cả live của creator affiliate (CROCS
// 1–21/09: LIVE GMV = Seller LIVE + Creator LIVE của Shop Analytics, lệch 0đ mọi ngày) nên không phải số agency;
// biểu đồ duy nhất dùng nó đã bỏ. Bản chụp cũ còn piece này trong JSON — không ai đọc, không tính vào độ mới.
// ads (2026-10-05, migration 0137): file Ads "Campaign overview data" của tháng report + tháng trước (so tháng trước).
// Piece mới ⇒ bản chụp cũ thiếu; chỉ báo "file Ads có thay đổi" khi brand thật sự có file (stampOf rỗng thì im).
// changes (2026-12-27): trang "Thay đổi trong tháng" — chương trình bật tắt, hàng hết / về (lib/report/monthChanges.ts). Piece mới ⇒ bản chụp cũ
// báo file có thay đổi, bấm Cập nhật là có.
// orders (2026-12-27): trang "Đơn hàng", tháng report và tháng trước. Chỉ báo có thay đổi khi brand thật sự có file (như ads).
// traffic, affiliate (2026-12-27): trang "Nguồn khách" và số bán của creator ở trang Affiliate, tháng report và tháng trước. Cùng luật với orders.
// customers (2026-12-29): khách mới, khách quen ở đầu trang Khách hàng, cùng file với tab Khách hàng của Analytics. Cùng luật với orders.
type PieceKind = "creatorLive" | "topSku" | "topPromo" | "shopDays" | "cardGmv" | "skuRank" | "gifts" | "ads" | "changes" | "orders" | "traffic" | "customers" | "affiliate";

const PIECE_SOURCES: Record<PieceKind, DataRawReportType[]> = {
  creatorLive: ["creator_live_performance"],
  topSku: ["product_list"],
  topPromo: ["shop_promotion"],
  shopDays: ["shop_analytics"],
  cardGmv: ["product_list"],
  skuRank: ["product_list"],
  gifts: ["product_list"],
  ads: ["ads_campaign_overview"],
  changes: ["shop_analytics", "shop_promotion", "tiktok_stock_history", "tiktok_campaigns", "tiktok_promo_days"],
  orders: ["tiktok_orders"],
  traffic: ["product_card_traffic_stats"],
  customers: ["tiktok_customers"],
  affiliate: ["tiktok_affiliate_orders", "transaction_analysis_creator_list"]
};

// Nhãn cho thông báo "file nào mới up" — cùng tên ops thấy ở Dữ Liệu Gốc.
export const REPORT_TYPE_LABEL: Partial<Record<DataRawReportType, string>> = {
  creator_live_performance: "Creator Live Performance",
  shop_analytics: "Shop Analytics",
  product_list: "Sản Phẩm",
  shop_promotion: "Khuyến Mãi",
  ads_campaign_overview: "Ads (TikTok Ads)",
  tiktok_stock_history: "Tồn kho",
  tiktok_orders: "Đơn hàng",
  tiktok_campaigns: "Campaign sàn",
  tiktok_promo_days: "Đơn từng ngày",
  product_card_traffic_stats: "Nguồn khách",
  tiktok_customers: "Khách hàng",
  tiktok_affiliate_orders: "Đơn affiliate",
  transaction_analysis_creator_list: "Creator affiliate"
};

function pieceKey(kind: PieceKind, month: string): string {
  return `${kind}|${month}`;
}

function overlapping(imports: DataRawImportStamp[], types: DataRawReportType[], start: string, end: string): DataRawImportStamp[] {
  return imports.filter((i) => types.includes(i.reportType) && !!i.periodStart && !!i.periodEnd && i.periodStart <= end && i.periodEnd >= start);
}

// "v1|product_list=<id>@<imported_at>,…;shop_analytics=…" — tách theo loại file để báo được ĐÚNG
// loại nào đổi (channelGmv dựa trên 2 loại).
function typeStamp(t: DataRawReportType, month: string, imports: DataRawImportStamp[]): string {
  const { start, end } = monthBounds(month);
  return overlapping(imports, [t], start, end)
    .map((i) => `${i.id}@${i.importedAt}`)
    .sort()
    .join(",");
}
/** Phần affiliate lưu bản tóm tắt nên không cắt lại lúc đọc được: cắt lúc dựng và ghi mốc vào dấu, đổi mốc thì dựng lại.
 *  Chỉ ghi khi file đơn chạy quá mốc, để report không bị cắt khỏi báo có thay đổi. `cutoff` nằm trong tháng report nên tháng trước không dính. */
function cutMark(kind: PieceKind, month: string, imports: DataRawImportStamp[], cutoff: string | null): string {
  if (kind !== "affiliate" || !cutoff?.startsWith(`${month}-`)) return "";
  const { start, end } = monthBounds(month);
  return overlapping(imports, ["tiktok_affiliate_orders"], start, end).some((i) => i.periodEnd! > cutoff) ? `|cut=${cutoff}` : "";
}
function stampOf(kind: PieceKind, month: string, imports: DataRawImportStamp[], cutoff: string | null): string {
  return `v${PIECE_VERSION}|` + PIECE_SOURCES[kind].map((t) => `${t}=${typeStamp(t, month, imports)}`).join(";") + cutMark(kind, month, imports, cutoff);
}
/** Bản chụp thiếu số mới thêm 28/12 (đơn từng ngày của trang Diễn biến, video tách Seller và Affiliate): chỉ phần đó dựng lại, không tăng PIECE_VERSION. */
const oldShape = (kind: PieceKind, piece: SnapshotPiece): boolean =>
  kind === "changes" ? lacksDaily(piece.data as ReportChanges | null) : kind === "shopDays" && lacksVideoSplit(piece.data as ShopDaysMonthSlice | null);
const lacksVideoSplit = (s: ShopDaysMonthSlice | null): boolean => !!s?.days.some((d) => d.affVideo === undefined);

/** Bản nháp dựng trước 28/12 chưa tách Video: đọc phần tách từ file để hiện ngay, KHÔNG ghi vào bản chụp. Ngày nào Video trong file khác
 *  bản chụp (file đã tải đè) thì giữ nguyên ngày đó, chờ "Cập nhật số liệu". null = không có gì để lấp. */
export async function fillVideoSplit(s: MonthlyReportSnapshot): Promise<MonthlyReportSnapshot | null> {
  const pieces = { ...s.pieces };
  const old = Object.entries(s.pieces).filter(([k, p]) => k.startsWith("shopDays|") && lacksVideoSplit(p?.data as ShopDaysMonthSlice | null));
  await Promise.all(old.map(async ([k, p]) => {
    const { start, end } = monthBounds(k.slice("shopDays|".length)), data = p!.data as ShopDaysMonthSlice;
    const file = new Map((await fetchShopDaysMonthSlice(s.brandId, start, end)).days.map((d) => [d.date, d]));
    pieces[k] = { ...p!, data: { ...data, days: data.days.map((d) => { const f = file.get(d.date); return f && Math.abs(f.video - d.video) < 1 ? { ...d, affVideo: f.affVideo } : d; }) } };
  }));
  return old.length ? { ...s, pieces } : null;
}
function stampTypes(stamp: string): Map<string, string> {
  const [, body = ""] = stamp.split("|");
  return new Map(body.split(";").filter(Boolean).map((part) => {
    const eq = part.indexOf("=");
    return [part.slice(0, eq), part.slice(eq + 1)] as [string, string];
  }));
}

/** Các piece một bản chụp của `month` cần. creatorLive chỉ cần cho tháng CHƯA có ca nào có số — tháng
 *  đã có ca thì Report đọc ca (pickLivePerfSource), file chỉ là dự phòng, tải về là phí. */
function requiredPieces(month: string, sessions: LiveSession[] | SnapshotSession[], brandId: string): { kind: PieceKind; month: string }[] {
  // v2: GMV video/thẻ SP đọc từ shopDays + cardGmv (4 tháng) — piece channelGmv cũ bỏ hẳn.
  const out: { kind: PieceKind; month: string }[] = [
    { kind: "topSku", month },
    { kind: "topPromo", month },
    // 29/11: khuyến mãi tháng trước — ô "Tiền giảm giá khuyến mãi" có ±% so với tháng trước (chỉ so khi tháng report đủ ngày).
    { kind: "topPromo", month: shiftMonth(month, -1) },
    { kind: "skuRank", month },
    { kind: "skuRank", month: shiftMonth(month, -1) },
    { kind: "ads", month },
    { kind: "changes", month },
    { kind: "orders", month },
    { kind: "orders", month: shiftMonth(month, -1) },
    { kind: "traffic", month },
    { kind: "traffic", month: shiftMonth(month, -1) },
    { kind: "customers", month },
    { kind: "customers", month: shiftMonth(month, -1) },
    { kind: "affiliate", month },
    { kind: "affiliate", month: shiftMonth(month, -1) },
    { kind: "ads", month: shiftMonth(month, -1) }
  ];
  for (const m of reportWindow(month)) {
    out.push({ kind: "shopDays", month: m }, { kind: "cardGmv", month: m }, { kind: "gifts", month: m });
    const { start, end } = monthBounds(m);
    if (sessionsInRange(sessions as LiveSession[], brandId, start, end).length === 0) out.push({ kind: "creatorLive", month: m });
  }
  return out;
}

// ---------- dựng bản chụp ----------

export interface BuildSnapshotInput {
  brandId: string;
  month: string;
  sessions: LiveSession[];
  planMonthTotals?: Map<string, number>;
  brandPlatformRates: BrandPlatformRate[];
  /** Bản chụp cũ của chính tháng này (nếu có) — nguồn tái dùng piece. */
  previous?: MonthlyReportSnapshot | null;
  /** Mốc chốt số; undefined = giữ mốc của bản chụp cũ, null = bỏ mốc. */
  cutoff?: string | null;
}

export interface BuildSnapshotResult {
  snapshot: MonthlyReportSnapshot;
  fetched: string[];
  reused: string[];
}

function trimSession(s: LiveSession): SnapshotSession {
  const out: Record<string, unknown> = {};
  for (const f of SNAPSHOT_SESSION_FIELDS) {
    // Bản chụp brand đọc được: ca tăng cường chỉ mang target kế hoạch (0) — target đề xuất là số nội bộ (RLS 0165).
    const v = f === "targetGmv" ? planTargetOf(s) : s[f];
    // Bỏ trống/0-mặc-định để JSON gọn — hydrate trả lại đúng mặc định đó.
    if (v === undefined || v === null || v === "") continue;
    out[f] = v;
  }
  return out as SnapshotSession;
}

const HYDRATE_DEFAULTS: Omit<LiveSession, "id" | "date" | "status" | "brandId"> = {
  title: "", brandName: "", shopTikTokHandle: "", studioId: "", studioName: "", hostId: "", hostName: "",
  assistantName: "", coHostName: "", platform: "TikTok", startTime: "00:00", endTime: "00:00",
  targetGmv: 0, monthPublished: true, actualGmv: 0, totalOrders: 0, avgWatchTimeSeconds: 0, peakViewers: 0,
  totalViews: 0, ctrAvg: 0, cvrAvg: 0
};

export function hydrateSnapshotSessions(snapshot: MonthlyReportSnapshot): LiveSession[] {
  return snapshot.sessions.map((s) => ({ ...HYDRATE_DEFAULTS, ...s, brandId: snapshot.brandId }));
}

// Bản chụp này là Report TikTok (Shopee có bản chụp riêng — shopeeSnapshot.ts, 0139): chỉ giữ ca TikTok. Trước 06/10
// nó giữ cả ca Shopee nên số live của Report TikTok VERA/JOCKEY cộng lẫn GMV Shopee (pickLivePerfSource đọc mọi ca).
function windowSessions(sessions: LiveSession[], brandId: string, month: string, cutoff: string | null = null): LiveSession[] {
  const win = reportWindow(month);
  const start = monthBounds(win[0]).start;
  const end = monthBounds(month).end;
  return sessions.filter(
    (s) =>
      s.brandId === brandId && platformOf(s) === REPORT_PLATFORM_OF_SNAPSHOT && s.date >= start && s.date <= end && s.status !== "Cancelled" && withinCutoff(s.date, month, cutoff)
  );
}

function windowPlanTotals(planMonthTotals: Map<string, number> | undefined, brandId: string, month: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of reportWindow(month)) {
    const v = planMonthTotals?.get(`${brandId}|${m}`);
    if (v !== undefined) out[`${brandId}|${m}`] = v;
  }
  return out;
}

/** Loại file Report Tháng đọc — dòng "Dữ Liệu Gốc tới …" lấy ngày sớm nhất trong các loại này. */
export const COVERAGE_TYPES: DataRawReportType[] = ["product_list", "shop_analytics", "shop_promotion"];

function coverageOf(sessions: LiveSession[], imports: DataRawImportStamp[], brandId: string, month: string, cutoff: string | null = null): SnapshotCoverage {
  const { start } = monthBounds(month);
  const end = cutoff ?? monthBounds(month).end;
  const withNumbers = sessions.filter((s) => s.brandId === brandId && s.date >= start && s.date <= end && hasLiveNumbers(s));
  const sessionsThrough = withNumbers.reduce<string | null>((max, s) => (max === null || s.date > max ? s.date : max), null);
  const datarawThrough: SnapshotCoverage["datarawThrough"] = {};
  for (const t of COVERAGE_TYPES) {
    const ends = overlapping(imports, [t], start, end).map((i) => lastDataDay(t, i.periodEnd!, i.importedAt)).filter((d) => d >= start).map((d) => (d > end ? end : d));
    datarawThrough[t] = ends.length ? ends.sort().at(-1)! : null;
  }
  return { sessionsThrough, datarawThrough };
}

// topSku và skuRank cùng đọc bản tổng hợp product_list của 1 tháng — trong 1 lần dựng chỉ đọc 1 lần.
type AggMemo = Map<string, Promise<{ agg: ProductListAgg; periodStart: string; periodEnd: string } | null>>;

async function fetchPiece(kind: PieceKind, brandId: string, month: string, aggMemo: AggMemo, sessions: LiveSession[], cutoff: string | null): Promise<unknown> {
  const { start, end } = monthBounds(month);
  const agg = () => {
    if (!aggMemo.has(month)) aggMemo.set(month, fetchProductListAggWithPeriod(brandId, start, end));
    return aggMemo.get(month)!;
  };
  switch (kind) {
    case "creatorLive":
      return fetchCreatorLivePerfMonthSlice(brandId, start, end);
    case "topSku":
      return topSkuFromAgg((await agg())?.agg ?? null);
    case "skuRank":
      return skuRankFromAgg(await agg());
    case "gifts":
      return giftSliceFromAgg(await agg());
    case "topPromo":
      // Lưu MỌI chương trình trong tháng (bảng CTKM gom theo loại, 27/11) — trước đây chỉ Top 10.
      return fetchTopPromotionsMonthSlice(brandId, start, end, 500);
    case "shopDays":
      return fetchShopDaysMonthSlice(brandId, start, end);
    case "cardGmv":
      return fetchCardGmvMonthSlice(brandId, start, end);
    case "ads":
      return fetchAdsMonthSlice(brandId, start, end);
    case "changes":
      return buildReportChanges(await loadTimeline("tiktok", brandId, [month]), month, sessions[0]?.brandName ?? "", "TikTok");
    case "orders":
      return loadOrderBook("tiktok", brandId, month, sessions);
    case "traffic": {
      const b = await fetchOverlappingBatchRows(brandId, "product_card_traffic_stats", start, end);
      return bookFromTikTok(b.rows, month, b.periodEnd);
    }
    case "customers": {
      const b = await fetchOverlappingBatchRows(brandId, "tiktok_customers", start, end);
      return customersFromTikTok(b.rows, month, b.periodEnd);
    }
    case "affiliate": {
      const b = await loadAffBook(REPORT_PLATFORM_OF_SNAPSHOT, brandId, month, sessions.flatMap((s) => s.shopTikTokHandle || []), cutoff?.startsWith(`${month}-`) ? cutoff : null);
      return b && reportAffMonth(b);
    }
  }
}

export async function buildMonthlyReportSnapshot(input: BuildSnapshotInput): Promise<BuildSnapshotResult> {
  const { brandId, month } = input;
  const cutoff = normalizeCutoff(month, input.cutoff === undefined ? input.previous?.cutoff : input.cutoff);
  const sessions = windowSessions(input.sessions, brandId, month, cutoff);
  const needed = requiredPieces(month, sessions, brandId);

  const [imports, prevMonthPieces, yfb] = await Promise.all([
    fetchDataRawImportStamps(brandId),
    // Chỉ cần khi có piece của tháng trước (channelGmv prev, creatorLive các tháng cũ) — luôn có.
    fetchSnapshotPieces(brandId, shiftMonth(month, -1)).catch(() => null),
    loadReportYfb(REPORT_PLATFORM_OF_SNAPSHOT, brandId, month, cutoff)
  ]);
  const cache: SnapshotPieces = { ...(prevMonthPieces ?? {}), ...(input.previous?.pieces ?? {}) };

  const pieces: SnapshotPieces = {};
  const aggMemo: AggMemo = new Map();
  const fetched: string[] = [];
  const reused: string[] = [];
  await Promise.all(
    needed.map(async ({ kind, month: m }) => {
      const key = pieceKey(kind, m);
      const stamp = stampOf(kind, m, imports, cutoff);
      const hit = cache[key];
      if (hit && hit.stamp === stamp && !oldShape(kind, hit)) {
        pieces[key] = hit;
        reused.push(key);
        return;
      }
      pieces[key] = { stamp, data: await fetchPiece(kind, brandId, m, aggMemo, sessions, cutoff) };
      fetched.push(key);
    })
  );

  return {
    snapshot: {
      version: SNAPSHOT_VERSION,
      brandId,
      month,
      computedAt: new Date().toISOString(),
      sessions: sessions.map(trimSession),
      planMonthTotals: windowPlanTotals(input.planMonthTotals, brandId, month),
      rates: input.brandPlatformRates.filter((r) => r.brandId === brandId),
      pieces,
      coverage: coverageOf(sessions, imports, brandId, month, cutoff),
      cutoff,
      ...(yfb ? { yfb } : {})
    },
    fetched,
    reused
  };
}

// ---------- đọc bản chụp ----------

export interface SnapshotView {
  liveRaw: Record<string, CreatorLivePerfMonthSlice | null>; // theo tháng trong cửa sổ
  topSku: TopSkuMonthSlice | null;
  topPromo: PromotionMonthSlice | null;
  /** Khuyến mãi tháng trước; null = bản chụp dựng trước 29/11 hoặc tháng trước chưa có file. */
  topPromoPrev: PromotionMonthSlice | null;
  /** Theo tháng trong cửa sổ — null = bản chụp cũ chưa có phần này (v1) hoặc tháng bị che với brand. */
  shopDays: Record<string, ShopDaysMonthSlice | null>;
  cardGmv: Record<string, CardGmvMonthSlice | null>;
  /** Tháng report + tháng trước. null = bản chụp cũ chưa có (trước 2026-09-26). */
  skuRank: Record<string, SkuRankSlice | null>;
  /** Theo tháng trong cửa sổ. null = bản chụp cũ chưa có (trước Report Tháng chuyên sâu). */
  gifts: Record<string, GiftSlice | null>;
  /** Tháng report + tháng trước. null = bản chụp dựng trước 2026-10-05 (chưa có phần Ads). */
  ads: Record<string, AdsMonthSlice | null>;
  /** Trang "Thay đổi trong tháng". null = bản chụp dựng trước 2026-12-27. */
  changes: ReportChanges | null;
  /** Sổ đơn tháng report và tháng trước. null = chưa có file đơn hàng. */
  orders: { cur: OrderBook | null; prev: OrderBook | null };
  /** Nguồn khách, affiliate của tháng report và tháng trước. null = chưa có file, hoặc bản chụp dựng trước 27/12. */
  traffic: { cur: TrafficBook | null; prev: TrafficBook | null };
  affiliate: { cur: ReportAffMonth | null; prev: ReportAffMonth | null };
  /** null = chưa có file Khách hàng, hoặc bản chụp dựng trước 29/12. */
  customers: { cur: CustomerBook | null; prev: CustomerBook | null };
}

export function snapshotView(s: MonthlyReportSnapshot): SnapshotView {
  const raw = <T,>(kind: PieceKind, m: string): T | null => (s.pieces[pieceKey(kind, m)]?.data as T | undefined) ?? null;
  // Piece lưu NGUYÊN số file (tái dùng được khi đổi mốc); số theo ngày của tháng report cắt theo mốc lúc đọc.
  const cut = s.cutoff ?? null;
  const get = <T,>(kind: PieceKind, m: string): T | null => {
    const v = raw<T>(kind, m);
    if (!v || !cut || m !== s.month || (kind !== "shopDays" && kind !== "ads")) return v;
    const days = (v as unknown as { days?: { date: string }[] }).days;
    return Array.isArray(days) ? ({ ...v, days: days.filter((d) => d.date <= cut) } as T) : v;
  };
  const liveRaw: SnapshotView["liveRaw"] = {};
  // Giờ shop live tính lại từ ca trong bản chụp: phần đơn hàng được giữ nguyên khi file không đổi, còn ca thì có thể đã đổi.
  const bookAt = (m: string): OrderBook | null => { const b = raw<OrderBook>("orders", m); return b && { ...b, live: liveMinutes(hydrateSnapshotSessions(s), b.from, b.to) }; };
  const shopDays: SnapshotView["shopDays"] = {};
  const cardGmv: SnapshotView["cardGmv"] = {};
  const gifts: SnapshotView["gifts"] = {};
  for (const m of reportWindow(s.month)) {
    gifts[m] = get<GiftSlice>("gifts", m);
    liveRaw[m] = get<CreatorLivePerfMonthSlice>("creatorLive", m);
    shopDays[m] = get<ShopDaysMonthSlice>("shopDays", m);
    cardGmv[m] = get<CardGmvMonthSlice>("cardGmv", m);
  }
  const skuRank: SnapshotView["skuRank"] = {};
  const ads: SnapshotView["ads"] = {};
  for (const m of [shiftMonth(s.month, -1), s.month]) {
    skuRank[m] = get<SkuRankSlice>("skuRank", m);
    ads[m] = get<AdsMonthSlice>("ads", m);
  }
  return {
    ads,
    shopDays,
    cardGmv,
    skuRank,
    gifts,
    liveRaw,
    topSku: get<TopSkuMonthSlice>("topSku", s.month),
    topPromo: get<PromotionMonthSlice>("topPromo", s.month),
    topPromoPrev: get<PromotionMonthSlice>("topPromo", shiftMonth(s.month, -1)),
    changes: cutChanges(raw<ReportChanges>("changes", s.month), cut),
    orders: { cur: bookAt(s.month), prev: bookAt(shiftMonth(s.month, -1)) },
    traffic: { cur: raw<TrafficBook>("traffic", s.month), prev: raw<TrafficBook>("traffic", shiftMonth(s.month, -1)) },
    customers: { cur: raw<CustomerBook>("customers", s.month), prev: raw<CustomerBook>("customers", shiftMonth(s.month, -1)) },
    affiliate: { cur: raw<ReportAffMonth>("affiliate", s.month), prev: raw<ReportAffMonth>("affiliate", shiftMonth(s.month, -1)) }
  };
}

// ---------- độ mới ----------

// Các trường của ca mà Report Tháng thực sự đọc — đổi trường khác (ghi chú, phòng…) không làm số
// report lệch nên không tính là "có thay đổi".
const SESSION_SIG_FIELDS: (keyof LiveSession)[] = [
  "date", "startTime", "endTime", "status", "platform", "hostId", "hostName", "title",
  "targetGmv", "actualGmv", "totalOrders", "totalViews", "avgWatchTimeSeconds", "dataSource",
  "liveDurationMinutes", "actualStartAt", "actualEndAt", "attributedItemsSold", "attributedSkuOrders",
  "impressions", "productImpressions", "productClicks", "newFollowers", "commentsCount", "sharesCount", "likesCount",
  "liveRoomIds", "coHostId", "coHostName", "staffSegments"
];
// Đoạn người theo giờ: so người + vai + phút, không so nguyên object. Bản chụp nằm trong cột jsonb nên Postgres xếp lại khoá
// (role, toMin, fromMin, talentId…) ⇒ JSON.stringify của bản chụp ≠ của ca đang sống dù không đổi gì — 01/12: CROCS T11 báo
// "Có thay đổi từ lần chốt: 15 ca" ngay sau khi chốt, cả 15 đều là ca chia đoạn. Tên người (talentName) không vào chữ ký.
function segmentsSig(segs: unknown): string | null {
  if (!Array.isArray(segs) || segs.length === 0) return null;
  return segs
    .map((x: { talentId?: string; role?: string; fromMin?: number; toMin?: number }) => `${x.talentId ?? ""}|${x.role ?? ""}|${x.fromMin ?? ""}|${x.toMin ?? ""}`)
    .sort()
    .join(";");
}

function sessionSig(s: SnapshotSession | LiveSession): string {
  // "" / undefined / null coi như nhau — bản chụp đã bỏ trường trống (trimSession).
  return JSON.stringify(SESSION_SIG_FIELDS.map((f) => {
    // Bản chụp lưu target KẾ HOẠCH (ca tăng cường = 0, trimSession) ⇒ so cùng cách, không thì ca tăng cường luôn bị báo "đổi".
    const v = f === "targetGmv" ? planTargetOf(s as LiveSession) : f === "staffSegments" ? segmentsSig(s.staffSegments) : (s as unknown as Record<string, unknown>)[f];
    return v === undefined || v === "" ? null : v;
  }));
}

export interface SnapshotFreshness {
  /** Ca thêm/bớt/đổi số trong cửa sổ 4 tháng kể từ lúc chốt. */
  changedSessions: number;
  /** Trong đó bao nhiêu ca thuộc chính tháng report. */
  changedSessionsThisMonth: number;
  /** Loại file có batch mới up/ghi đè/xoá kể từ lúc chốt (nhãn hiển thị). */
  changedFiles: string[];
  /** Target kế hoạch / rate card / phiên bản công thức đổi. */
  configChanged: boolean;
  upToDate: boolean;
}

export function snapshotFreshness(
  s: MonthlyReportSnapshot,
  live: { sessions: LiveSession[]; planMonthTotals?: Map<string, number>; brandPlatformRates: BrandPlatformRate[]; imports: DataRawImportStamp[] }
): SnapshotFreshness {
  const { start, end } = monthBounds(s.month);
  const before = new Map(s.sessions.map((x) => [x.id, x]));
  const now = windowSessions(live.sessions, s.brandId, s.month, s.cutoff ?? null);
  const changed = new Set<string>();
  const changedThisMonth = new Set<string>();
  const mark = (id: string, date: string) => {
    changed.add(id);
    if (date >= start && date <= end) changedThisMonth.add(id);
  };
  for (const x of now) {
    const old = before.get(x.id);
    if (!old || sessionSig(old) !== sessionSig(x)) mark(x.id, x.date);
    before.delete(x.id);
  }
  for (const gone of before.values()) mark(gone.id, gone.date);

  const changedFiles = new Set<string>();
  let formulaChanged = false;
  for (const { kind, month } of requiredPieces(s.month, now, s.brandId)) {
    const piece = s.pieces[pieceKey(kind, month)];
    const want = stampOf(kind, month, live.imports, s.cutoff ?? null);
    if (piece && oldShape(kind, piece)) formulaChanged = true;
    if (piece && piece.stamp === want) continue;
    if (piece && !piece.stamp.startsWith(`v${PIECE_VERSION}|`)) {
      formulaChanged = true;
      continue;
    }
    const was = piece ? stampTypes(piece.stamp) : new Map<string, string>();
    for (const t of PIECE_SOURCES[kind]) {
      const cur = typeStamp(t, month, live.imports);
      // Piece chưa từng có (vd tháng vừa mất hết ca có số ⇒ cần file dự phòng) mà cũng không có file
      // nào thì không có gì để báo.
      if (!piece && !cur) continue;
      if ((was.get(t) ?? "") !== cur) changedFiles.add(REPORT_TYPE_LABEL[t] ?? t);
    }
    // File không đổi mà phần affiliate chưa cắt theo mốc (bản chụp trước 27/12 tối).
    if (piece && piece.stamp.split("|")[2] !== want.split("|")[2]) formulaChanged = true;
  }

  const plan = windowPlanTotals(live.planMonthTotals, s.brandId, s.month);
  const rates = live.brandPlatformRates.filter((r) => r.brandId === s.brandId);
  const rateSig = (rs: BrandPlatformRate[]) => JSON.stringify(rs.map((r) => [r.platform, r.returnRate]).sort());
  const configChanged = formulaChanged || s.version !== SNAPSHOT_VERSION || JSON.stringify(plan) !== JSON.stringify(s.planMonthTotals) || rateSig(rates) !== rateSig(s.rates);

  return {
    changedSessions: changed.size,
    changedSessionsThisMonth: changedThisMonth.size,
    changedFiles: [...changedFiles],
    configChanged,
    upToDate: changed.size === 0 && changedFiles.size === 0 && !configChanged
  };
}

// ---------- tóm tắt để so trước/sau khi cập nhật report đã phát hành ----------

export interface SnapshotHeadline {
  totalGmv: number;
  sessionsWithNumbers: number;
  liveHours: number;
  shopGmv: number;
  videoGmv: number;
  cardGmv: number;
  topSku: string | null;
}

export function snapshotHeadline(s: MonthlyReportSnapshot): SnapshotHeadline {
  const { start, end } = monthBounds(s.month);
  const inMonth = s.sessions.filter((x) => x.date >= start && x.date <= end);
  const completed = inMonth.filter((x) => x.status === "Completed");
  const numbered = inMonth.filter((x) => hasLiveNumbers(x as LiveSession));
  const v = snapshotView(s);
  return {
    totalGmv: completed.reduce((a, x) => a + (x.actualGmv || 0), 0),
    sessionsWithNumbers: numbered.length,
    // Số phút vượt khung ca quá nhiều là file gán nhầm room (`plausibleLiveMinutes`) ⇒ lấy giờ kế hoạch; ca không có số phút vẫn 0.
    liveHours: numbered.reduce((a, x) => { const planned = sessionDurationHours(x.startTime ?? "", x.endTime ?? ""); return a + (plausibleLiveMinutes(planned * 60, x.liveDurationMinutes) ?? (x.liveDurationMinutes ? planned * 60 : 0)) / 60; }, 0),
    videoGmv: (v.shopDays[s.month]?.days ?? []).reduce((a, d) => a + d.video, 0),
    shopGmv: (v.shopDays[s.month]?.days ?? []).reduce((a, d) => a + d.gmv, 0),
    cardGmv: v.cardGmv[s.month]?.cardGmv ?? 0,
    topSku: v.topSku?.items[0]?.name ?? null
  };
}
