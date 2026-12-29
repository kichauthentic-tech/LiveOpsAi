import type { ReportChanges } from "./monthChanges";
import type { OrderBook } from "../orders/orderView";
import type { ReportAffMonth } from "../affiliate/reportAffiliate";
import type { ReportAffYfb } from "../affiliate/reportYfb";
import type { TrafficBook } from "../traffic/trafficBook";
import { METRIC_SHOPEE as SM } from "../metricGlossary";
import type { LiveSession } from "../../types";
import { resolveCampBucketType, type CampOverrides } from "../campaignDays";
import { byHost, filterSessions, splitUnassignedHost, dataQuality, type DataQuality } from "../performance/hostPerformance";
import { SHOPEE_FILE_TYPES, type ShopeeDay, type ShopeeOverview, type ShopeeProduct, type ShopeeStream } from "../dataraw/shopeeFiles";
import type { DataRawImportStamp } from "../db/brandDataRaw";
import type { SectionInsight } from "./sectionInsights";
import { fmtVndShort } from "../format";
import { METRIC } from "../metricGlossary";
import { SHOPEE_SHOP_KINDS } from "../dataraw/shopeeShop";
import type { ShopeeShopMonth, ShopeeShopSnapshot } from "./shopeeShopReport";
import { hasShopeeAds, shopeeAdsTotals, type ShopeeAdsStats, type ShopeeAdsSuite } from "../dataraw/shopeeAds";
import { PLATFORM_PROFILES } from "../platforms/profiles";
import { platformOf } from "../reportPlatform";
import { numLocale } from "../displayLang";

// Bản chụp Report Tháng SHOPEE (migration 0139, 2026-10-06). Hàm thuần — không import supabaseClient nên test được không
// cần .env. Cùng nguyên tắc với report TikTok: dựng MỘT lần khi ops bấm "Tạo/Cập nhật", mở report chỉ đọc bản chụp.
//
// Quy ước (user chốt 06/10):
//   - GMV Shopee = doanh số ĐẶT (Placed Order), như GMV TikTok là trước huỷ/hoàn. Doanh số XÁC NHẬN là số thực nhận;
//     chênh giữa hai số = đơn huỷ theo giá trị.
//   - Nguồn số theo thứ tự: file overview (cả tháng) → file theo ngày → Live List. Giờ live luôn từ Live List.
//   - Phần Host lấy từ CA trong app (đã gán host); số của ca là số đối soát nếu đã đối soát bằng Live List, còn lại là số tạm.
//   - Shopee không có: GMV trực tiếp/gián tiếp, lý do huỷ/hoàn, bảng chấm KPI theo nhóm.
//   - Ads (bản 2, 06/10): file "Shopee Live Ads Report" (shopee_ads, 0142) — tổng cả tháng theo chiến dịch, không theo ngày.
//     Khuyến mãi: Xu (Coins Claimed) và voucher đã nhận lấy từ file overview — Shopee chỉ cho SỐ LƯỢNG, coi 1 xu = 1đ.
//   - Loại ngày camp theo khung campaign của Kế Hoạch Tháng Shopee (bản 4, 27/10); tháng không có kế hoạch ⇒ lịch cố định.

const SHOPEE = PLATFORM_PROFILES.Shopee.id;

// Bản 3 (07/10): đổi tên chỉ số theo đúng cột file Shopee (Viewers, ABS, Sales (Confirmed Order)…) + thêm GPM/PCU/Avg. Viewing Duration/Engagement.
// Bản 4 (27/10): khung camp theo Kế Hoạch Tháng + `campDays`; nhận xét/ghi chú tách bản brand và ghi chú chỉ ops.
// Bản 5 (29/10, report Shopee theo khung trang của TikTok): phiên mang thêm ATC/Engaged/Comments/Items/Avg. Viewing Duration,
// `history` = Live List 3 tháng trước (Key Metrics nhiều tháng + tách nguyên nhân), `planSlots` = ca Kế Hoạch Tháng có target.
// Bản 6 (29/10 tối): `prevProducts` = Product List tháng trước (hạng + Sales) cho cột hạng của bảng Top sản phẩm như TikTok.
// Bản 8 (27/12): `changes` = trang "Thay đổi trong tháng" (chương trình bật tắt, doanh số trừ quà tặng và đơn hủy); `orders` = trang "Đơn hàng".
// Bản 9 (27/12): `traffic` = trang "Nguồn khách", `affiliate` = trang Affiliate (KOL), `changes` thêm campaign sàn và Flash Sale.
// Bản 10 (27/12): phần cả shop tự trừ hàng quà tặng bị Shopee ghi giá (withoutGiftSales).
// Bản 11 (27/12): doanh số và ROAS Ads cũng trừ quà tặng (withoutGiftAds).
// Bản 12 (27/12): tháng có quà tặng hiện lại bảng khoảng giá khi file Thành phần doanh số đã loại quà.
// Bản 13 (29/12): "phiên" = ca YFB — một phiên Live List nối dài qua 5 ca đếm là 5 (shiftCounts).
export const SHOPEE_SNAPSHOT_VERSION = 13;

export interface ShopeeHeadline {
  gmv: number; // doanh số đặt
  confirmed: number; // doanh số xác nhận
  orders: number;
  ordersConfirmed: number;
  items: number;
  abs: number | null; // ABS(Placed Order) = GMV ÷ đơn đặt
  liveHours: number;
  liveSessions: number;
  gmvPerHour: number | null;
  viewers: number;
  views: number;
  /** Số ngày có doanh số trong file (để so cùng kỳ). */
  days: number;
  lastDay: string | null;
}

export interface ShopeeSlotRow {
  key: string;
  label: string;
  sessions: number;
  hours: number;
  gmv: number;
  gmvPerHour: number | null;
  avgViewers: number | null;
}

export interface ShopeeCampRow {
  key: "daily" | "dday" | "midmonth" | "payday";
  label: string;
  days: number;
  sessions: number;
  hours: number;
  gmv: number;
  share: number | null;
  gmvPerHour: number | null;
}

export interface ShopeeHostRow {
  key: string;
  name: string;
  sessions: number;
  hours: number;
  gmv: number;
  gmvPerHour: number | null;
}

export interface ShopeeReportSnapshot {
  version: number;
  platform: "Shopee";
  brandId: string;
  month: string; // YYYY-MM
  computedAt: string;
  /** Dấu file + ca lúc dựng — so với hiện tại để biết bản chụp còn mới không. */
  stamps: string[];
  /** Dấu Live List của 3 tháng trước (Key Metrics / Nguyên nhân đọc chúng). Bản chụp trước 30/11 không có ⇒ không so phần này. */
  historyStamps?: string[];
  sessionsSig: string;
  /** Mốc chốt số (30/11, lib/report/reportCutoff.ts) — ca + file theo ngày của tháng chỉ tới ngày này. Thiếu/null = tới ngày mới nhất có số. */
  cutoff?: string | null;
  files: { live: boolean; daily: boolean; products: boolean; overview: boolean };
  headline: ShopeeHeadline;
  /** Headline tháng trước (từ bản chụp Shopee tháng trước) — null nếu chưa có. */
  prev: ShopeeHeadline | null;
  days: ShopeeDay[];
  noLiveDays: string[];
  streams: ShopeeStreamRow[];
  /** Live List các tháng TRƯỚC (cũ → mới, tối đa 3 tháng; bản 5) — mỗi tháng kèm khung camp của chính tháng đó. */
  history?: ShopeeHistoryMonth[];
  /** Ca của Kế Hoạch Tháng Shopee tháng này (bản 5) — target từng loại ngày. null = chưa có kế hoạch; thiếu = bản chụp cũ. */
  planSlots?: { date: string; hours: number; target: number }[] | null;
  /** Target tháng + trạng thái Kế Hoạch Tháng Shopee (bản 5). */
  planTarget?: { total: number; locked: boolean } | null;
  overview: ShopeeOverview | null;
  products: { top: ShopeeProduct[]; count: number; withSales: number; totalSales: number; top3Share: number | null };
  /** Product List tháng trước, xếp theo Sales(Placed Order) (bản 6; tối đa 50 dòng). null = tháng trước chưa có file; thiếu = bản chụp cũ. */
  prevProducts?: { name: string; rank: number; sales: number }[] | null;
  slots: ShopeeSlotRow[];
  camps: ShopeeCampRow[];
  /** Ngày campaign của tháng → loại (bản 4; ngày Daily không có trong map). Thiếu = bản chụp cũ, đọc lịch cố định. */
  campDays?: Record<string, "dday" | "midmonth" | "payday">;
  /** Khung camp lấy từ Kế Hoạch Tháng (true) hay lịch cố định (false). */
  campFromPlan?: boolean;
  hosts: ShopeeHostRow[];
  unassigned: { sessions: number; gmv: number } | null;
  plan: { sessions: number; hours: number; completed: number };
  /** Ads Shopee Live của tháng (bản 2) — null = chưa có file Ads. Thiếu hẳn (bản chụp bản 1) = chưa đọc Ads. */
  ads?: { expense: number; gmv: number; orders: number; roas: number | null; costPerOrder: number | null; campaigns: number; shopName: string | null } | null;
  /** 3 loại Ads của tháng (31/10, Franklin whole shop): Livestream Ads + Shop+ Ads + Product Ads, mỗi loại null = chưa tải file. Thiếu hẳn = bản chụp cũ. `ads` ở trên giữ phần Livestream Ads. */
  adsSuite?: ShopeeAdsSuite | null;
  /** File overview và Ads của bản chụp THÁNG TRƯỚC (29/11) — để trang Nguyên nhân/Ads có ±% so với tháng trước. null/thiếu = tháng trước chưa có bản chụp hoặc chưa có file. */
  overviewPrev?: ShopeeOverview | null;
  adsSuitePrev?: ShopeeAdsSuite | null;
  /** Phần CẢ SHOP (bản 7, 0193): Total GMV, kênh, khuyến mãi, người mua, sản phẩm cả shop. null = chưa tải Shop Stats; thiếu = bản chụp cũ. */
  shop?: ShopeeShopSnapshot | null;
  /** Phần cả shop của bản chụp tháng trước (để so cùng ngày); null = tháng trước chưa có. */
  shopPrev?: ShopeeShopSnapshot | null;
  /** Tóm tắt tối đa 2 tháng trước nữa của phần cả shop (cũ → mới) để so 3 tháng gần nhất; chuỗi nối qua các bản chụp. */
  shopHistory?: ShopeeShopMonth[];
  /** Trang "Thay đổi trong tháng" (27/12). null = chưa có Shop Stats; thiếu = bản chụp cũ, bấm Cập nhật là có. */
  changes?: ReportChanges | null;
  /** Trang "Đơn hàng": sổ đơn tháng report và tháng trước. */
  orders?: { cur: OrderBook | null; prev: OrderBook | null };
  /** Trang "Nguồn khách" và "Affiliate". Thiếu = bản chụp cũ. */
  traffic?: { cur: TrafficBook | null; prev: TrafficBook | null };
  affiliate?: { cur: ReportAffMonth | null; prev: ReportAffMonth | null };
  /** YFB có book KOL trong tháng không (28/12). Thiếu = bản chụp cũ hoặc lúc chốt không đọc được. */
  yfb?: ReportAffYfb;
  /** Khuyến mãi từ file overview (bản 2): xu khách nhận (1 xu = 1đ), voucher shop / voucher live đã nhận. */
  promo?: { coins: number; vouchers: number; liveVouchers: number } | null;
  quality: DataQuality;
  /** Số tính từ ca trong app (cộng GMV các ca Completed của sàn) để đối chiếu với số của file. */
  appGmv: number;
  insights: Record<ShopeeSection, SectionInsight | null>;
  notes: string[];
}

/** Một phiên trong Live List (giờ VN). Trường từ `items` trở đi có từ bản 5 — bản chụp cũ thiếu ⇒ chỉ số đó không hiện. */
export interface ShopeeStreamRow {
  date: string;
  time: string;
  hours: number;
  gmv: number;
  confirmed: number;
  orders: number;
  viewers: number;
  items?: number;
  atc?: number;
  engaged?: number;
  comments?: number;
  avgViewSec?: number;
  /** Số phiên (ca) dòng này được đếm: nối dài qua 5 ca = 5; phiên ngoài ca YFB = 1; bật lại trong ca đã đếm = 0. Thiếu = 1. */
  ca?: number;
}

/** Số phiên của một nhóm dòng Live List — đếm theo ca, không theo số dòng. */
export const phienCount = (rows: readonly { ca?: number }[]): number => rows.reduce((n, r) => n + (r.ca ?? 1), 0);

const streamId = (s: Pick<ShopeeStream, "date" | "time">) => `SHP-${s.date}-${s.time.replace(":", "")}`;
const MIN_OVERLAP_MS = 30 * 60_000;

/**
 * Mỗi ca tính đúng một phiên, gắn vào dòng Live List sớm nhất của ca (mã `live_room_ids` sau đối soát).
 * Ca xong chưa có mã thì gắn theo giờ: dòng chồng giờ nhiều nhất, tối thiểu 30 phút.
 */
export function shiftCounts(streams: ShopeeStream[], sessions: LiveSession[]): number[] {
  const at = (date: string, hm: string) => new Date(`${date}T${hm.slice(0, 5)}:00+07:00`).getTime();
  const byId = new Map(streams.map((s, i) => [streamId(s), i]));
  const spans = streams.map((s) => [at(s.date, s.time), at(s.date, s.time) + s.durationSec * 1000]);
  const count = streams.map(() => 0);
  const covered = new Set<number>();
  for (const x of sessions) {
    if (x.status === "Cancelled") continue;
    let mine = (x.liveRoomIds ?? []).flatMap((id) => byId.get(id) ?? []).sort((a, b) => spans[a][0] - spans[b][0]);
    if (!mine.length && !x.liveRoomIds?.length && x.status === "Completed") {
      const from = at(x.date, x.startTime);
      let to = at(x.date, x.endTime);
      if (to <= from) to += 86_400_000; // ca qua nửa đêm
      let best = -1, most = 0;
      spans.forEach(([a, b], i) => {
        const overlap = Math.min(b, to) - Math.max(a, from);
        if (overlap >= MIN_OVERLAP_MS && overlap > most) { best = i; most = overlap; }
      });
      mine = best >= 0 ? [best] : [];
    }
    if (!mine.length) continue;
    count[mine[0]] += 1;
    mine.forEach((i) => covered.add(i));
  }
  return count.map((n, i) => (covered.has(i) ? n : 1));
}

export interface ShopeeHistoryMonth {
  month: string;
  campDays: Record<string, "dday" | "midmonth" | "payday">;
  streams: ShopeeStreamRow[];
}

export type ShopeeSection = "summary" | "daily" | "funnel" | "schedule" | "people" | "products";

const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const hoursOf = (s: ShopeeStream) => s.durationSec / 3600;

/** Chữ ký rẻ của tập ca Shopee trong tháng — đổi khi ca thêm/bớt/đổi số/đổi người. */
export function shopeeSessionsSig(sessions: LiveSession[], brandId: string, month: string): string {
  const rows = sessions
    .filter((s) => s.brandId === brandId && platformOf(s) === SHOPEE && s.date.startsWith(month) && s.status !== "Cancelled")
    .map((s) => [s.id, s.status, s.hostId, s.coHostId ?? "", s.actualGmv ?? 0, s.dataSource ?? "", s.startTime, s.endTime, s.excludedFromReports ? 1 : 0].join("|"))
    .sort();
  let h = 5381;
  for (const ch of rows.join("\n")) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
  return `${rows.length}:${(h >>> 0).toString(36)}`;
}

export function monthDays(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

const MIN_SAMPLE = 3;

const SLOTS: { key: string; label: string; from: number; to: number }[] = [
  { key: "morning", label: "Sáng/Trưa (10h–16h)", from: 10, to: 16 },
  { key: "evening", label: "Tối (16h–24h)", from: 16, to: 24 },
  { key: "early", label: "Khuya/Sáng sớm (0h–10h)", from: 0, to: 10 }
];

const CAMP_LABEL: Record<ShopeeCampRow["key"], string> = { daily: "Daily", dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day" };

export interface ShopeeSnapshotInput {
  brandId: string;
  month: string;
  sessions: LiveSession[]; // mọi ca trong app (hàm tự lọc brand/sàn/tháng)
  streams: ShopeeStream[];
  days: ShopeeDay[];
  products: ShopeeProduct[];
  overview: ShopeeOverview | null;
  files: ShopeeSnapshot_Files;
  prev: ShopeeHeadline | null;
  stamps: string[];
  historyStamps?: string[];
  /** File Ads Shopee của tháng (0142) — null = chưa tải. */
  ads?: ShopeeAdsStats | null;
  /** Shop+ Ads / Product Ads của tháng (0192) — null = chưa tải. */
  adsSuite?: ShopeeAdsSuite | null;
  overviewPrev?: ShopeeOverview | null;
  adsSuitePrev?: ShopeeAdsSuite | null;
  /** Phần cả shop đã dựng từ 5 file cả shop (shopeeShopReport.ts). */
  shop?: ShopeeShopSnapshot | null;
  shopPrev?: ShopeeShopSnapshot | null;
  shopHistory?: ShopeeShopMonth[];
  /** Khung camp của Kế Hoạch Tháng Shopee (effectiveCamp) — thiếu/rỗng = lịch cố định. */
  campOverrides?: CampOverrides | null;
  /** Live List các tháng trước (cũ → mới) + khung camp của từng tháng. */
  history?: { month: string; streams: ShopeeStream[]; campOverrides?: CampOverrides | null }[];
  /** Product List tháng trước (null = chưa có file). */
  prevProducts?: ShopeeProduct[] | null;
  /** Ca Kế Hoạch Tháng Shopee của tháng (null = chưa có kế hoạch). */
  plan?: { targetGmv: number; locked: boolean; slots: { date: string; startTime: string; endTime: string; targetGmv: number }[] } | null;
  computedAt?: string;
}
type ShopeeSnapshot_Files = ShopeeReportSnapshot["files"];

export function shopeeHeadline(streams: ShopeeStream[], days: ShopeeDay[], overview: ShopeeOverview | null): ShopeeHeadline {
  const fromDays = days.length > 0;
  const gmv = overview?.salesPlaced || (fromDays ? sum(days, (d) => d.salesPlaced) : sum(streams, (s) => s.salesPlaced));
  const confirmed = overview?.salesConfirmed || (fromDays ? sum(days, (d) => d.salesConfirmed) : sum(streams, (s) => s.salesConfirmed));
  const orders = overview?.ordersPlaced || (fromDays ? sum(days, (d) => d.ordersPlaced) : sum(streams, (s) => s.ordersPlaced));
  const ordersConfirmed = overview?.ordersConfirmed || (fromDays ? sum(days, (d) => d.ordersConfirmed) : sum(streams, (s) => s.ordersConfirmed));
  const items = overview?.itemsPlaced || (fromDays ? sum(days, (d) => d.itemsPlaced) : sum(streams, (s) => s.itemsPlaced));
  const liveHours = streams.length > 0 ? sum(streams, hoursOf) : (overview?.durationSec ?? 0) / 3600;
  const liveSessions = streams.length > 0 ? streams.length : overview?.sessions ?? 0;
  const dayRows = days.filter((d) => d.salesPlaced > 0 || d.ordersPlaced > 0);
  return {
    gmv,
    confirmed,
    orders,
    ordersConfirmed,
    items,
    abs: ratio(gmv, orders),
    liveHours,
    liveSessions,
    gmvPerHour: ratio(gmv, liveHours),
    viewers: overview?.viewers || sum(days, (d) => d.viewers) || sum(streams, (s) => s.viewers),
    views: overview?.views || sum(days, (d) => d.views),
    days: dayRows.length,
    lastDay: days.length ? days[days.length - 1].date : streams.length ? [...streams].sort((a, b) => a.date.localeCompare(b.date)).at(-1)!.date : null
  };
}

export function streamRow(s: ShopeeStream): ShopeeStreamRow {
  return {
    date: s.date,
    time: s.time,
    hours: hoursOf(s),
    gmv: s.salesPlaced,
    confirmed: s.salesConfirmed,
    orders: s.ordersPlaced,
    viewers: s.viewers,
    items: s.itemsPlaced,
    atc: s.atc,
    engaged: s.engaged,
    comments: s.comments,
    avgViewSec: s.avgViewSec
  };
}

/** Ngày campaign của tháng → loại, theo khung camp (thiếu khung = lịch cố định). Ngày Daily không có trong map. */
export function campDaysOf(month: string, overrides?: CampOverrides | null): Record<string, "dday" | "midmonth" | "payday"> {
  const out: Record<string, "dday" | "midmonth" | "payday"> = {};
  for (const d of monthDays(month)) {
    const b = resolveCampBucketType(d, "Shopee", overrides ?? undefined);
    if (b !== "daily") out[d] = b;
  }
  return out;
}

const slotHoursOf = (startTime: string, endTime: string) => {
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  let m = eh * 60 + em - (sh * 60 + sm);
  if (m <= 0) m += 1440;
  return m / 60;
};

const fmtM = (v: number) => fmtVndShort(v);
const pct = (v: number, d = 1) => `${v.toLocaleString(numLocale(), { maximumFractionDigits: d })}%`;
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function buildShopeeSnapshot(input: ShopeeSnapshotInput): ShopeeReportSnapshot {
  const { brandId, month, streams, days, products, overview } = input;
  const prev = input.prev;
  const mineShopee = input.sessions.filter((s) => s.brandId === brandId && platformOf(s) === SHOPEE);
  const rowsOf = (list: ShopeeStream[]): ShopeeStreamRow[] => {
    const n = shiftCounts(list, mineShopee);
    return list.map((s, i) => ({ ...streamRow(s), ca: n[i] }));
  };
  const streamRows = rowsOf(streams);
  const caOf = new Map(streams.map((s, i) => [s, streamRows[i].ca!]));
  const countOf = (list: ShopeeStream[]) => list.reduce((n, s) => n + caOf.get(s)!, 0);
  const base = shopeeHeadline(streams, days, overview);
  const headline = streams.length > 0 ? { ...base, liveSessions: phienCount(streamRows) } : base;

  // ---- ca trong app
  const appSessions = input.sessions.filter((s) => s.brandId === brandId && platformOf(s) === SHOPEE && s.date.startsWith(month) && s.status !== "Cancelled");
  const completed = appSessions.filter((s) => s.status === "Completed" && !s.excludedFromReports);
  const countable = filterSessions(completed, {});
  const hostRowsAll = byHost(countable);
  const { ranked, unassigned } = splitUnassignedHost(hostRowsAll);
  const hosts: ShopeeHostRow[] = ranked
    .map((r) => ({ key: r.key, name: r.label, sessions: r.sessionCount, hours: r.hours, gmv: r.gmv, gmvPerHour: r.gmvPerHour }))
    .sort((a, b) => (b.gmvPerHour ?? 0) - (a.gmvPerHour ?? 0));
  const plan = {
    sessions: appSessions.length,
    hours: sum(appSessions, (s) => {
      const [sh, sm] = s.startTime.split(":").map(Number);
      const [eh, em] = s.endTime.split(":").map(Number);
      let m = eh * 60 + em - (sh * 60 + sm);
      if (m < 0) m += 1440;
      return m / 60;
    }),
    completed: completed.length
  };
  const appGmv = sum(countable, (s) => s.actualGmv ?? 0);

  // ---- khung giờ (theo giờ bắt đầu phiên, Live List)
  const slots: ShopeeSlotRow[] = SLOTS.map((sl) => {
    const rows = streams.filter((s) => {
      const h = Number(s.time.slice(0, 2));
      return h >= sl.from && h < sl.to;
    });
    const hours = sum(rows, hoursOf);
    const gmv = sum(rows, (s) => s.salesPlaced);
    return { key: sl.key, label: sl.label, sessions: countOf(rows), hours, gmv, gmvPerHour: ratio(gmv, hours), avgViewers: rows.length ? sum(rows, (s) => s.viewers) / rows.length : null };
  }).filter((r) => r.sessions > 0);

  // ---- loại ngày camp: khung của Kế Hoạch Tháng Shopee, không có thì lịch cố định (cùng hàm với report TikTok)
  const overrides = input.campOverrides ?? undefined;
  const bucketOf = (date: string): ShopeeCampRow["key"] => resolveCampBucketType(date, "Shopee", overrides);
  const campDays = campDaysOf(month, overrides);
  const campFromPlan = !!overrides && Object.values(overrides).some((r) => r?.start && r?.end);
  const campKeys: ShopeeCampRow["key"][] = ["daily", "dday", "midmonth", "payday"];
  const totalGmvForShare = streams.length > 0 ? sum(streams, (s) => s.salesPlaced) : headline.gmv;
  const camps: ShopeeCampRow[] = campKeys
    .map((k) => {
      const rows = streams.filter((s) => bucketOf(s.date) === k);
      const hours = sum(rows, hoursOf);
      const gmv = sum(rows, (s) => s.salesPlaced);
      return {
        key: k,
        label: CAMP_LABEL[k],
        days: new Set(rows.map((s) => s.date)).size,
        sessions: countOf(rows),
        hours,
        gmv,
        share: ratio(gmv, totalGmvForShare),
        gmvPerHour: ratio(gmv, hours)
      };
    })
    .filter((r) => r.sessions > 0);

  // ---- ngày không live
  const liveDates = new Set(streams.map((s) => s.date));
  const noLiveDays = streams.length > 0 ? monthDays(month).filter((d) => !liveDates.has(d) && d <= (headline.lastDay ?? d)) : [];

  // ---- sản phẩm
  const sorted = [...products].sort((a, b) => b.salesPlaced - a.salesPlaced);
  const totalSales = sum(products, (p) => p.salesPlaced);
  const productInfo = {
    top: sorted.slice(0, 20),
    count: products.length,
    withSales: products.filter((p) => p.salesPlaced > 0).length,
    totalSales,
    top3Share: ratio(sum(sorted.slice(0, 3), (p) => p.salesPlaced), totalSales)
  };

  const snapshot: ShopeeReportSnapshot = {
    version: SHOPEE_SNAPSHOT_VERSION,
    platform: "Shopee",
    brandId,
    month,
    computedAt: input.computedAt ?? new Date().toISOString(),
    stamps: input.stamps,
    ...(input.historyStamps ? { historyStamps: input.historyStamps } : {}),
    sessionsSig: shopeeSessionsSig(input.sessions, brandId, month),
    files: input.files,
    headline,
    prev,
    days,
    noLiveDays,
    streams: streamRows,
    history: (input.history ?? []).map((h) => ({ month: h.month, campDays: campDaysOf(h.month, h.campOverrides), streams: rowsOf(h.streams) })),
    planSlots: input.plan ? input.plan.slots.map((x) => ({ date: x.date, hours: slotHoursOf(x.startTime, x.endTime), target: x.targetGmv || 0 })) : null,
    planTarget: input.plan ? { total: input.plan.targetGmv, locked: input.plan.locked } : null,
    overview,
    products: productInfo,
    prevProducts: input.prevProducts
      ? [...input.prevProducts].filter((x) => x.salesPlaced > 0).sort((a, b) => b.salesPlaced - a.salesPlaced).slice(0, 50).map((x, i) => ({ name: x.name, rank: i + 1, sales: x.salesPlaced }))
      : null,
    slots,
    camps,
    campDays,
    campFromPlan,
    hosts,
    unassigned: unassigned ? { sessions: unassigned.sessionCount, gmv: unassigned.gmv } : null,
    plan,
    ads: input.ads
      ? { expense: input.ads.expense, gmv: input.ads.gmv, orders: input.ads.orders, roas: input.ads.roas, costPerOrder: input.ads.costPerOrder, campaigns: input.ads.campaigns.length, shopName: input.ads.shopName }
      : null,
    adsSuite: input.adsSuite && hasShopeeAds(input.adsSuite) ? input.adsSuite : null,
    overviewPrev: input.overviewPrev ?? null,
    adsSuitePrev: input.adsSuitePrev && hasShopeeAds(input.adsSuitePrev) ? input.adsSuitePrev : null,
    shop: input.shop ?? null,
    shopPrev: input.shopPrev ?? null,
    shopHistory: input.shopHistory ?? [],
    promo: overview ? { coins: overview.coinsClaimed, vouchers: overview.voucherClaimed, liveVouchers: overview.specialVoucherClaimed } : null,
    quality: dataQuality(completed),
    appGmv,
    insights: { summary: null, daily: null, funnel: null, schedule: null, people: null, products: null },
    notes: []
  };
  snapshot.insights = shopeeInsights(snapshot);
  // Bản lưu giữ đủ hai phần (cho bản đọc cũ); màn report tách lại brand / chỉ ops bằng shopeeNotes(s, audience).
  snapshot.notes = [...shopeeNotes(snapshot, "brand"), ...shopeeNotes(snapshot, "ops")];
  return snapshot;
}

// ---------- nhận xét tự sinh ----------

export function shopeeInsights(s: ShopeeReportSnapshot): Record<ShopeeSection, SectionInsight | null> {
  const h = s.headline;
  const out: Record<ShopeeSection, SectionInsight | null> = { summary: null, daily: null, funnel: null, schedule: null, people: null, products: null };
  if (h.gmv > 0) {
    const points: string[] = [];
    if (h.confirmed > 0) points.push(`${METRIC.salesConfirmed} (thực nhận, đã trừ đơn huỷ) ${fmtM(h.confirmed)} — đơn huỷ chiếm ${pct((1 - h.confirmed / h.gmv) * 100)} giá trị.`);
    if (h.liveHours > 0) points.push(`${h.liveSessions} phiên live, ${h.liveHours.toLocaleString(numLocale(), { maximumFractionDigits: 1 })} giờ → ${SM.gmvPerHour} ${fmtM(h.gmvPerHour ?? 0)}.`);
    let headline = `Sales Shopee ${fmtM(h.gmv)} từ ${h.orders.toLocaleString(numLocale())} ${METRIC.orders}.`;
    if (s.prev && s.prev.gmv > 0) {
      const d = (h.gmv / s.prev.gmv - 1) * 100;
      headline = `Sales Shopee ${fmtM(h.gmv)}, ${d >= 0 ? "tăng" : "giảm"} ${pct(Math.abs(d))} so với tháng trước (${fmtM(s.prev.gmv)}).`;
      if (s.prev.gmvPerHour && h.gmvPerHour) points.push(`Sales/giờ live ${h.gmvPerHour >= s.prev.gmvPerHour ? "tăng" : "giảm"} ${pct(Math.abs((h.gmvPerHour / s.prev.gmvPerHour - 1) * 100))} so với tháng trước.`);
    }
    if (hasShopeeAds(s.adsSuite) && (s.adsSuite!.shop || s.adsSuite!.product)) {
      const t = shopeeAdsTotals(s.adsSuite!);
      points.push(`Ads Shopee (${[s.adsSuite!.live && "Livestream", s.adsSuite!.shop && "Shop+", s.adsSuite!.product && "Product"].filter(Boolean).join(" + ")}): ${METRIC.expense} ${fmtM(t.expense)}, doanh số ghi nhận ${fmtM(t.gmv)} (${METRIC.roas} ${t.roas != null ? t.roas.toLocaleString(numLocale(), { maximumFractionDigits: 1 }) : "—"}x, đơn trực tiếp ${t.roasDirect != null ? t.roasDirect.toLocaleString(numLocale(), { maximumFractionDigits: 1 }) : "—"}x).`);
    } else if (s.ads && s.ads.expense > 0) {
      points.push(`Ads Shopee Live: ${METRIC.expense} ${fmtM(s.ads.expense)}, Sales từ Ads ${fmtM(s.ads.gmv)} (${METRIC.roas} ${s.ads.roas != null ? s.ads.roas.toLocaleString(numLocale(), { maximumFractionDigits: 1 }) : "—"}x)${s.ads.costPerOrder != null ? `, ${fmtM(s.ads.costPerOrder)}/${METRIC.orders}` : ""} — Sales từ Ads chiếm ${pct((s.ads.gmv / h.gmv) * 100)} Sales live.`);
    }
    if (s.promo && s.promo.coins > 0) points.push(`${METRIC.coinsClaimed} ${s.promo.coins.toLocaleString(numLocale())} (≈ ${fmtM(s.promo.coins)}, ${pct((s.promo.coins / h.gmv) * 100, 2)} Sales).`);
    out.summary = { headline, points, action: null };
  }
  if (s.days.length > 0) {
    const top = [...s.days].sort((a, b) => b.salesPlaced - a.salesPlaced).slice(0, 3);
    const topSum = top.reduce((a, d) => a + d.salesPlaced, 0);
    const points = [`Ba ngày cao nhất: ${top.map((d) => `${dm(d.date)} (${fmtM(d.salesPlaced)})`).join(", ")} — chiếm ${pct(h.gmv > 0 ? (topSum / h.gmv) * 100 : 0)} Sales tháng.`];
    if (s.noLiveDays.length) points.push(`${s.noLiveDays.length} ngày không có phiên live: ${s.noLiveDays.slice(0, 6).map(dm).join(", ")}${s.noLiveDays.length > 6 ? "…" : ""}.`);
    out.daily = { headline: `Doanh số tập trung vào vài ngày Campaign: ${dm(top[0].date)} là ngày cao nhất với ${fmtM(top[0].salesPlaced)}.`, points, action: null };
  }
  const o = s.overview;
  if (o && o.views > 0) {
    const best = [...o.sources].filter((x) => x.salesPlaced > 0).sort((a, b) => b.salesPlaced - a.salesPlaced)[0];
    const points: string[] = [];
    if (o.productImpressions > 0) points.push(`Product Impressions ${o.productImpressions.toLocaleString(numLocale())} → Product Clicks ${o.productClicks.toLocaleString(numLocale())} (${METRIC.ctr} ${pct(o.ctrPct, 2)}) → ${METRIC.orders} ${o.ordersPlaced.toLocaleString(numLocale())} (${METRIC.orderRate} ${pct(o.orderRatePlacedPct, 2)}).`);
    if (best) points.push(`Traffic Source mang nhiều Sales nhất: ${best.key} (${METRIC.salesRatio} ${pct(best.salesRatioPct, 0)}).`);
    out.funnel = { headline: `${o.viewers.toLocaleString(numLocale())} ${METRIC.viewers}, ${o.views.toLocaleString(numLocale())} ${METRIC.views}; ${METRIC.engagedViewers} ${o.engaged.toLocaleString(numLocale())} (${pct(o.viewers > 0 ? (o.engaged / o.viewers) * 100 : 0)} ${METRIC.viewers}).`, points, action: null };
  }
  if (s.slots.length > 0 || s.camps.length > 0) {
    // Khung giờ chỉ được nêu khi đủ mẫu (một phiên marathon 16 giờ không đại diện cho cả khung).
    const bestSlot = [...s.slots].filter((x) => x.gmvPerHour != null && x.sessions >= MIN_SAMPLE).sort((a, b) => (b.gmvPerHour ?? 0) - (a.gmvPerHour ?? 0))[0];
    const bestCamp = [...s.camps].filter((x) => x.gmvPerHour != null && x.hours >= 3).sort((a, b) => (b.gmvPerHour ?? 0) - (a.gmvPerHour ?? 0))[0];
    const points: string[] = [];
    if (bestSlot) points.push(`Khung ${bestSlot.label} hiệu quả nhất: ${fmtM(bestSlot.gmvPerHour ?? 0)}/giờ (${bestSlot.sessions} phiên).`);
    if (bestCamp) points.push(`${bestCamp.label}: ${fmtM(bestCamp.gmvPerHour ?? 0)}/giờ, chiếm ${pct((bestCamp.share ?? 0) * 100)} Sales.`);
    if (s.plan.hours > 0 && h.liveHours > 0) points.push(`Giờ live thực tế ${h.liveHours.toLocaleString(numLocale(), { maximumFractionDigits: 1 })}h so với ${s.plan.hours.toLocaleString(numLocale(), { maximumFractionDigits: 1 })}h theo lịch đã lên.`);
    out.schedule = { headline: bestSlot ? `Khung giờ ${bestSlot.label} cho Sales/giờ cao nhất.` : "Lịch live theo khung giờ và loại ngày (khung nào cũng dưới 3 phiên nên chưa so sánh được).", points, action: null };
  }
  const rankable = s.hosts.filter((x) => x.sessions >= 2);
  if (s.hosts.length > 0 && rankable.length === 0) {
    out.people = { headline: "Chưa đủ phiên để xếp hạng host (cần từ 2 phiên mỗi host).", points: [], action: null };
  } else if (rankable.length > 0) {
    const [first] = rankable;
    out.people = {
      headline: `${first.name} dẫn đầu Sales/giờ: ${fmtM(first.gmvPerHour ?? 0)} (${first.sessions} phiên, ${first.hours.toLocaleString(numLocale(), { maximumFractionDigits: 1 })}h).`,
      // Số tạm / đối soát là việc nội bộ — nằm ở ghi chú chỉ ops (shopeeNotes "ops"), không vào nhận xét gửi brand.
      points: [],
      action: null
    };
  }
  if (s.products.count > 0 && s.products.top.length > 0) {
    const t = s.products.top[0];
    out.products = {
      headline: `Sản phẩm số 1: ${t.name.slice(0, 70)} — ${fmtM(t.salesPlaced)} (${pct(s.products.totalSales > 0 ? (t.salesPlaced / s.products.totalSales) * 100 : 0)} Sales(Placed Order) của live).`,
      points: [
        s.products.top3Share != null ? `Ba sản phẩm đầu chiếm ${pct(s.products.top3Share * 100)} Sales(Placed Order) của live.` : "",
        `${s.products.withSales}/${s.products.count} sản phẩm có Sales trong live.`
      ].filter(Boolean),
      action: null
    };
  }
  return out;
}

// ---------- cách tính và điểm cần xác nhận ----------

/** Ghi chú cuối report. "brand" = cách tính (gửi brand được); "ops" = điểm cần xác nhận nội bộ (file thiếu, ca trong app,
 *  đối soát, ca chưa gán host) — trước 27/10 cả hai nằm chung một danh sách brand đọc được. */
export function shopeeNotes(s: ShopeeReportSnapshot, audience: "brand" | "ops" = "brand"): string[] {
  const h = s.headline;
  if (audience === "ops") {
    const n: string[] = [];
    const miss = [!s.files.overview && "overview (tổng quan tháng)", !s.files.daily && "theo ngày", !s.files.live && "Live List", !s.files.products && "Product List"].filter(Boolean);
    if (miss.length) n.push(`Chưa có file: ${miss.join(", ")} — các phần dùng file đó đang trống hoặc lấy từ file khác.`);
    if (s.files.live && s.files.daily) {
      const sl = s.streams.reduce((a, x) => a + x.gmv, 0);
      const sd = s.days.reduce((a, d) => a + d.salesPlaced, 0);
      if (Math.abs(sl - sd) > Math.max(1000, sd * 0.001)) n.push(`Tổng doanh số theo phiên (${fmtM(sl)}) chênh lệch với tổng theo ngày (${fmtM(sd)}) — hai file có thể không cùng kỳ tải.`);
    }
    if (s.plan.sessions > 0) {
      n.push(`Phần Host tính từ ${s.plan.completed} ca Shopee đã diễn ra trong app (${s.quality.reconciled} đã đối soát bằng Live List, ${s.quality.manual} là số tạm tính). Số của ca là số chia cho từng ca, có thể lệch số phiên của Shopee khi một phiên dài chia cho nhiều ca.`);
      if (s.appGmv > 0 && h.gmv > 0 && Math.abs(s.appGmv / h.gmv - 1) > 0.02) n.push(`Cộng Sales các ca trong app là ${fmtM(s.appGmv)} so với ${fmtM(h.gmv)} theo file — ${s.appGmv < h.gmv ? "đối soát Live List để số ca khớp file" : "kiểm tra lại ca nhập bổ sung"}.`);
    } else {
      n.push("Chưa có ca Shopee nào trong app cho tháng này nên không có xếp hạng host.");
    }
    if (s.unassigned && s.unassigned.sessions > 0) n.push(`${s.unassigned.sessions} ca chưa gán host (${fmtM(s.unassigned.gmv)} Sales) không nằm trong xếp hạng.`);
    if (!s.campFromPlan) n.push("Tháng này chưa có khung campaign ở Kế Hoạch Tháng Shopee — loại ngày đang theo lịch cố định.");
    if (s.ads === null && !hasShopeeAds(s.adsSuite)) n.push("Chưa có file Ads Shopee của tháng (tải ở Nhập Ads, chọn sàn Shopee) — report chưa có chi phí Ads.");
    return n;
  }
  const n: string[] = [];
  n.push("Sales(Placed Order) là doanh số đơn đã đặt của live; Sales(Confirmed Order) là số liệu thực tế nhận sau đơn huỷ. Shopee không cung cấp lý do huỷ/hoàn.");
  n.push(
    s.campFromPlan
      ? "Loại ngày campaign theo khung campaign đã thống nhất trong kế hoạch tháng."
      : "Loại ngày campaign theo lịch cố định (D-Day = ngày trùng tháng và 2 ngày trước, Mid-Month 13–15, Pay Day 23–25)."
  );
  if (hasShopeeAds(s.adsSuite) && (s.adsSuite!.shop || s.adsSuite!.product)) n.push("Ads lấy từ file Seller Centre (Livestream Ads, Shop+ Ads, Product Ads), tổng cả tháng theo chiến dịch/sản phẩm — Shopee không cung cấp số liệu theo ngày nên không tách ROAS theo loại ngày. Doanh số của Shop+ và Product Ads có thể trùng đơn với nhau, và là một phần Sales của shop, không cộng thêm vào Sales live.");
  else if (s.ads) n.push(`Ads lấy từ file "Livestream Ads"${s.ads.shopName ? ` của shop ${s.ads.shopName}` : ""}: ${s.ads.campaigns} chiến dịch, tổng cả tháng — Shopee không cung cấp số liệu theo ngày nên không tách ROAS theo loại ngày. Sales trong file Ads là một phần của Sales live, không cộng thêm.`);
  if (s.promo) n.push("Coins Claimed và voucher (Shop Voucher Claimed, Special Live Voucher Claimed) lấy từ file overview: Shopee chỉ cung cấp số lượng đã nhận; mỗi xu quy ra 1 đồng, chưa biết xu do shop hay Shopee tài trợ.");
  n.push("Tên chỉ số trong report này lấy đúng tên cột file Shopee (Viewers, Views, ATC, ABS, GPM…). Shopee không có Sales trực tiếp/gián tiếp, LIVE impressions, CTOR hay bảng chấm KPI theo nhóm (video, KOL). Viewers là người xem riêng biệt, không cùng cách đếm với Views của TikTok; GPM của Shopee tính trên Views, không phải Viewers.");
  return n;
}

// ---------- độ mới ----------

export interface ShopeeFreshness {
  upToDate: boolean;
  sessionsChanged: boolean;
  filesChanged: boolean;
  /** Bản chụp dựng bằng công thức cũ (vd bản 1 chưa có Ads/xu) — cập nhật để lấy phần mới. */
  formulaChanged: boolean;
}

export function shopeeSnapshotFreshness(snapshot: ShopeeReportSnapshot, live: { sessions: LiveSession[]; stamps: string[]; historyStamps?: string[] }): ShopeeFreshness {
  const cut = snapshot.cutoff ?? null;
  const liveSessions = cut ? live.sessions.filter((s) => !s.date.startsWith(snapshot.month) || s.date <= cut) : live.sessions;
  const sessionsChanged = snapshot.sessionsSig !== shopeeSessionsSig(liveSessions, snapshot.brandId, snapshot.month);
  const same = (a: string[], b: string[]) => [...a].sort().join(",") === [...b].sort().join(",");
  // 30/11: Live List tháng trước bị ghép/khôi phục mà report tháng này vẫn "Đã mới nhất" ⇒ so cả Live List các tháng lịch sử (khi bản chụp có lưu).
  // Bản chụp trước 30/11 chưa lưu historyStamps ⇒ chỉ tính file lịch sử UP SAU lúc chốt (không báo giả cho mọi report cũ).
  const historyChanged =
    live.historyStamps == null
      ? false
      : snapshot.historyStamps != null
        ? !same(snapshot.historyStamps, live.historyStamps)
        : live.historyStamps.some((x) => x.slice(x.indexOf("@") + 1) > snapshot.computedAt);
  const filesChanged = !same(snapshot.stamps, live.stamps) || historyChanged;
  const aff = snapshot.affiliate?.cur;
  // Bản chụp trước 27/12 (tối) để trang Affiliate chạy quá mốc chốt ⇒ phải cập nhật lại.
  const affOverCut = !!cut && !!aff?.cells && aff.to > cut;
  // Trang Diễn biến thêm đơn từng ngày theo loại khuyến mãi (28/12).
  const noDays = !!snapshot.changes?.hasPromo && !snapshot.changes.promoDays;
  const formulaChanged = affOverCut || noDays || snapshot.version !== SHOPEE_SNAPSHOT_VERSION;
  return { upToDate: !sessionsChanged && !filesChanged && !formulaChanged, sessionsChanged, filesChanged, formulaChanged };
}

/** Dấu file các tháng trước mà report này đọc: Live List `months` tháng trước (Key Metrics / Nguyên nhân) + 5 file cả shop
 *  2 tháng trước (Kênh bán 3 tháng, đọc thẳng file khi tháng đó chưa có report). */
export function shopeeHistoryStampsFor(imports: DataRawImportStamp[], month: string, months = 3): string[] {
  const [y, m] = month.split("-").map(Number);
  const from = (n: number) => new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 10);
  const before = `${month}-01`;
  const shopKinds = SHOPEE_SHOP_KINDS as string[];
  return imports
    .filter((i) => !!i.periodStart && !!i.periodEnd && i.periodStart < before)
    .filter((i) => (i.reportType === "shopee_live_list" && i.periodEnd! >= from(months)) || (shopKinds.includes(i.reportType) && i.periodEnd! >= from(2)))
    .map((i) => `${i.id}@${i.importedAt}`)
    .sort();
}

/** Dấu các file Shopee phủ tháng này — "id@giờ up". Đổi khi up thêm / ghi đè / xoá file. */
export function shopeeStampsFor(imports: DataRawImportStamp[], month: string): string[] {
  const start = `${month}-01`;
  const end = `${month}-31`;
  return imports
    .filter((i) => ([...SHOPEE_FILE_TYPES, "shopee_ads", "shopee_shop_ads", "shopee_product_ads", "shopee_orders", "shopee_campaigns", "shopee_flash_sale", "shopee_kol", "shopee_affiliate_orders", ...SHOPEE_SHOP_KINDS] as string[]).includes(i.reportType) && !!i.periodStart && !!i.periodEnd && i.periodStart <= end && i.periodEnd >= start)
    .map((i) => `${i.id}@${i.importedAt}`)
    .sort();
}
