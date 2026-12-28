import type { LiveSession } from "../../types";
import { CAMP_DAY_BUCKET_LABEL, resolveCampBucketType, type CampDayBucket, campNames } from "../campaignDays";
import { addDays, eachDay } from "../dateUtils";
import { monthEndOf, prevMonthOf } from "./ceoBrief";
import { fmtVndShort } from "../format";
import { METRIC } from "../metricGlossary";
import { assertOnePlatform } from "../platforms/perf";
import { profileOf } from "../platforms/profiles";
import { sessionDurationHours } from "../pnl";
import { isBigChange } from "../report/changeThreshold";
import type { ReportPlatform } from "../reportPlatform";
import type { ChannelCard } from "./channelCard";
import { LANDING_LABEL } from "./forecastCone";
import { isCountable, sessionHours } from "./hostPerformance";
import { prevRange, spanLabel, type WeeklyChannel, type WeeklyEvent } from "./weeklyReport";

// PHÂN TÍCH BÁO CÁO TUẦN (07/12/2026) — áp logic đọc số của Report Tháng (docs/performance-mastery/SO_TAY_CHI_SO.md) cho một tuần:
//   1. So CÙNG LOẠI NGÀY: mỗi ca / mỗi tuần so với "mức thường" = năng suất các ca cùng loại ngày (Daily / D-Day / Mid-Month / Pay Day)
//      trong 3 tháng tròn liền trước tháng của kỳ (WA.baseMonths — vd kỳ tháng 12 so TB T9–T11). Tuần có ngày sale không bị so với tuần toàn Daily (và ngược lại) — sổ tay §3.2, bẫy §4.1.
//   2. Cây nguyên nhân: GMV = Giờ live × Views/giờ × LIVE CTR × CTOR × AOV (Shopee: Viewers/giờ × Orders/Viewer × ABS). Khoảng
//      chênh quy ra TIỀN theo tỷ trọng log (logShareBreakdown — cùng phép tách của Report Tháng), các phần cộng đúng bằng chênh lệch.
//   3. Khoảng hụt target của tuần = Lịch (ca huỷ / chưa có số) + Mức target (target so với năng suất thường) + Hiệu suất (từng chỉ số)
//      + Ca mở thêm. Đọc được "hụt vì lịch, vì đặt target, hay vì làm kém".
//   4. Ngưỡng tô màu 10% (changeThreshold — luật user chốt 27/11 cho Report Tháng); ca "phát huy / cần lưu ý" lệch ≥ 20% mức thường.
// Hàm thuần: không đọc DB, không đọc đồng hồ. Dự báo cuối tháng KHÔNG tính lại — lấy `card.forecast` (một đường dự báo duy nhất).

export const WA = {
  /** "Mức thường" = năng suất cùng loại ngày của N tháng tròn liền trước tháng của kỳ (user 07/12: "đổi cả báo cáo" sang TB 3 tháng). */
  baseMonths: 3,
  /** Ca tối thiểu của một loại ngày để dám lấy làm mức thường; thiếu thì dùng mức chung mọi loại ngày. */
  minBase: 4,
  /** Ca lệch mức thường từ ±20% GMV/giờ trở lên ⇒ "phát huy" / "cần lưu ý". */
  flag: 0.2,
  /** Ca đạt dưới mức này của target cũng vào "cần lưu ý" dù năng suất bình thường (lý do = target cao). */
  lowPct: 0.6,
  /** Nhóm (buổi / host) lệch từ ±15% mới nêu. */
  groupFlag: 0.15,
  /** Một phần của cây chênh nhỏ hơn tỷ lệ này của target tuần thì không nêu riêng. */
  minShare: 0.03,
  topItems: 5
} as const;

// ---------------------------------------------------------------------------
// Số cộng dồn + chỉ số
// ---------------------------------------------------------------------------

export interface Agg {
  sessions: number;
  hours: number;
  plannedHours: number;
  gmv: number;
  impressions: number;
  views: number;
  /** TikTok: Product clicks; Shopee: ATC (chỉ ca có file Live List). */
  clicks: number;
  orders: number;
  /** Avg. view × Views — để lấy trung bình có trọng số. */
  watchSec: number;
}

const EMPTY: Agg = { sessions: 0, hours: 0, plannedHours: 0, gmv: 0, impressions: 0, views: 0, clicks: 0, orders: 0, watchSec: 0 };
export const plannedHoursOf = (s: Pick<LiveSession, "startTime" | "endTime">) => sessionDurationHours(s.startTime, s.endTime);

export function aggOf(list: LiveSession[], platform: ReportPlatform): Agg {
  assertOnePlatform(list, "weeklyAnalysis.aggOf");
  const a = { ...EMPTY };
  const clicksOf = WEEK_SPEC[platform].clicksOf;
  for (const s of list) {
    a.sessions++;
    a.hours += sessionHours(s);
    a.plannedHours += plannedHoursOf(s);
    a.gmv += s.actualGmv ?? 0;
    a.impressions += s.impressions ?? 0;
    a.views += s.totalViews ?? 0;
    a.clicks += clicksOf(s);
    a.orders += s.totalOrders ?? 0;
    a.watchSec += (s.avgWatchTimeSeconds ?? 0) * (s.totalViews ?? 0);
  }
  return a;
}

const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);
/** Số mỗi giờ của một tập ca — để dựng "mức thường" cho số giờ bất kỳ. */
const perHour = (a: Agg): Agg => {
  const h = a.hours || 1;
  return { sessions: a.sessions, hours: 1, plannedHours: a.plannedHours / h, gmv: a.gmv / h, impressions: a.impressions / h, views: a.views / h, clicks: a.clicks / h, orders: a.orders / h, watchSec: a.watchSec / h };
};
const scale = (a: Agg, k: number): Agg => ({ sessions: a.sessions, hours: a.hours * k, plannedHours: a.plannedHours * k, gmv: a.gmv * k, impressions: a.impressions * k, views: a.views * k, clicks: a.clicks * k, orders: a.orders * k, watchSec: a.watchSec * k });
const plus = (a: Agg, b: Agg): Agg => ({ sessions: a.sessions + b.sessions, hours: a.hours + b.hours, plannedHours: a.plannedHours + b.plannedHours, gmv: a.gmv + b.gmv, impressions: a.impressions + b.impressions, views: a.views + b.views, clicks: a.clicks + b.clicks, orders: a.orders + b.orders, watchSec: a.watchSec + b.watchSec });

export type MetricKind = "money" | "int" | "pct1" | "pct2" | "sec" | "hours";
export interface WeekMetricDef {
  key: string;
  label: string;
  kind: MetricKind;
  /** true = tăng là tốt; null = trung tính (số quy mô đi theo giờ live — không tô). */
  goodWhenUp: boolean | null;
  of: (a: Agg) => number | null;
}

const TIKTOK_DEFS: WeekMetricDef[] = [
  { key: "gmv", label: METRIC.gmv, kind: "money", goodWhenUp: null, of: (a) => (a.sessions ? a.gmv : null) },
  { key: "hours", label: METRIC.liveHours, kind: "hours", goodWhenUp: null, of: (a) => (a.sessions ? a.hours : null) },
  { key: "gmvPerHour", label: METRIC.gmvPerHour, kind: "money", goodWhenUp: true, of: (a) => div(a.gmv, a.hours) },
  { key: "impressionsPerHour", label: METRIC.impressionsPerHour, kind: "int", goodWhenUp: true, of: (a) => (a.impressions > 0 ? div(a.impressions, a.hours) : null) },
  { key: "err", label: METRIC.err, kind: "pct2", goodWhenUp: true, of: (a) => (a.impressions > 0 ? (a.views / a.impressions) * 100 : null) },
  { key: "viewsPerHour", label: METRIC.viewsPerHour, kind: "int", goodWhenUp: true, of: (a) => div(a.views, a.hours) },
  { key: "avgView", label: METRIC.avgView, kind: "sec", goodWhenUp: true, of: (a) => (a.watchSec > 0 ? div(a.watchSec, a.views) : null) },
  { key: "liveCtr", label: METRIC.liveCtr, kind: "pct1", goodWhenUp: true, of: (a) => (a.views > 0 && a.clicks > 0 ? (a.clicks / a.views) * 100 : null) },
  { key: "ctor", label: METRIC.ctor, kind: "pct2", goodWhenUp: true, of: (a) => (a.clicks > 0 ? (a.orders / a.clicks) * 100 : null) },
  { key: "aov", label: METRIC.aov, kind: "money", goodWhenUp: true, of: (a) => div(a.gmv, a.orders) }
];
const SHOPEE_DEFS: WeekMetricDef[] = [
  { key: "gmv", label: profileOf("Shopee").names.gmv, kind: "money", goodWhenUp: null, of: (a) => (a.sessions ? a.gmv : null) },
  { key: "hours", label: METRIC.liveHours, kind: "hours", goodWhenUp: null, of: (a) => (a.sessions ? a.hours : null) },
  { key: "gmvPerHour", label: profileOf("Shopee").names.gmvPerHour, kind: "money", goodWhenUp: true, of: (a) => div(a.gmv, a.hours) },
  { key: "viewsPerHour", label: METRIC.viewersPerHour, kind: "int", goodWhenUp: true, of: (a) => div(a.views, a.hours) },
  { key: "ordersPerViewer", label: `${METRIC.orders}/${METRIC.viewers}`, kind: "pct2", goodWhenUp: true, of: (a) => (a.views > 0 && a.orders > 0 ? (a.orders / a.views) * 100 : null) },
  { key: "aov", label: METRIC.abs, kind: "money", goodWhenUp: true, of: (a) => div(a.gmv, a.orders) }
];

// ---- cây nguyên nhân: các thừa số mà tích đúng bằng GMV ----

export type FactorKey = "hours" | "viewsPerHour" | "liveCtr" | "ctor" | "aov" | "ordersPerViewer" | "gmvPerView";
interface FactorDef { key: FactorKey; label: string; of: (a: Agg, planned: boolean) => number }
const F_HOURS: FactorDef = { key: "hours", label: METRIC.liveHours, of: (a, planned) => (planned ? a.plannedHours : a.hours) };
const TIKTOK_CHAIN: FactorDef[] = [
  F_HOURS,
  { key: "viewsPerHour", label: METRIC.viewsPerHour, of: (a) => a.views / (a.hours || 1) },
  { key: "liveCtr", label: METRIC.liveCtr, of: (a) => a.clicks / (a.views || 1) },
  { key: "ctor", label: METRIC.ctor, of: (a) => a.orders / (a.clicks || 1) },
  { key: "aov", label: METRIC.aov, of: (a) => a.gmv / (a.orders || 1) }
];
const SHOPEE_CHAIN: FactorDef[] = [
  F_HOURS,
  { key: "viewsPerHour", label: METRIC.viewersPerHour, of: (a) => a.views / (a.hours || 1) },
  { key: "ordersPerViewer", label: `${METRIC.orders}/${METRIC.viewers}`, of: (a) => a.orders / (a.views || 1) },
  { key: "aov", label: METRIC.abs, of: (a) => a.gmv / (a.orders || 1) }
];
/** Thiếu đơn / click thì rút về chuỗi ngắn (vẫn đúng tích): Giờ × Views/giờ × GMV/View. */
const SHORT_CHAIN: FactorDef[] = [
  F_HOURS,
  { key: "viewsPerHour", label: METRIC.viewsPerHour, of: (a) => a.views / (a.hours || 1) },
  { key: "gmvPerView", label: METRIC.gmvPerView, of: (a) => a.gmv / (a.views || 1) }
];

/** Mọi chỗ khác nhau giữa hai sàn của Báo Cáo Tuần — một Record theo sàn (không rẽ nhánh theo tên sàn). */
export interface WeekSpec {
  defs: WeekMetricDef[];
  chain: FactorDef[];
  /** TikTok: Product clicks; Shopee: ATC (file Live List). */
  clicksOf: (s: LiveSession) => number;
  /** Sàn có LIVE impressions ⇒ tách Views/giờ thành ERR / Impressions/giờ khi chẩn đoán. */
  hasImpressions: boolean;
  /** Cột chỉ số của bảng từng ca. */
  sessionCols: string[];
  /** Công thức in dưới tiêu đề Key metrics. */
  formula: string;
}
export const WEEK_SPEC: Record<ReportPlatform, WeekSpec> = {
  TikTok: {
    defs: TIKTOK_DEFS, chain: TIKTOK_CHAIN, clicksOf: (s) => s.productClicks ?? 0, hasImpressions: true,
    sessionCols: ["viewsPerHour", "err", "liveCtr", "ctor", "aov"],
    formula: `${METRIC.gmvPerHour} = ${METRIC.viewsPerHour} × ${METRIC.liveCtr} × ${METRIC.ctor} × ${METRIC.aov}`
  },
  Shopee: {
    defs: SHOPEE_DEFS, chain: SHOPEE_CHAIN, clicksOf: (s) => s.report?.atcCount ?? 0, hasImpressions: false,
    sessionCols: ["viewsPerHour", "ordersPerViewer", "aov"],
    formula: `${profileOf("Shopee").names.gmvPerHour} = ${METRIC.viewersPerHour} × ${METRIC.orders}/${METRIC.viewers} × ${METRIC.abs}`
  }
};
export const weekMetricDefs = (p: ReportPlatform) => WEEK_SPEC[p].defs;

export interface DriverPart {
  key: FactorKey;
  label: string;
  /** Tiền GMV chênh do riêng thừa số này (các phần cộng đúng tổng chênh). */
  value: number;
  /** % đổi của thừa số so mức thường. */
  change: number;
}

/**
 * Tách `actual.gmv − expected.gmv` theo thừa số. `expected` = mức thường quy về giờ KẾ HOẠCH của chính các ca đó
 * (thừa số Giờ live = giờ thực ÷ giờ kế hoạch: ca nghỉ sớm / lên trễ hiện ở đây). Thiếu số ⇒ null (không bịa).
 */
export function driverParts(expected: Agg, actual: Agg, platform: ReportPlatform): DriverPart[] | null {
  const full = WEEK_SPEC[platform].chain;
  const fits = (chain: FactorDef[]) => chain.every((f) => f.of(expected, f.key === "hours") > 0 && f.of(actual, false) > 0);
  const chain = fits(full) ? full : fits(SHORT_CHAIN) ? SHORT_CHAIN : null;
  if (!chain || expected.gmv <= 0 || actual.gmv <= 0) return null;
  const delta = actual.gmv - expected.gmv;
  const logs = chain.map((f) => Math.log(f.of(actual, false) / f.of(expected, f.key === "hours")));
  const total = logs.reduce((a, l) => a + l, 0);
  return chain.map((f, i) => ({
    key: f.key,
    label: f.label,
    value: Math.abs(total) < 1e-9 ? expected.gmv * logs[i] : (delta * logs[i]) / total,
    change: Math.exp(logs[i]) - 1
  }));
}

// ---------------------------------------------------------------------------
// Mức thường theo loại ngày
// ---------------------------------------------------------------------------

export interface Baseline {
  from: string;
  to: string;
  /** Số mỗi giờ theo loại ngày (chỉ loại ngày đủ `minBase` ca) + "all" (mọi loại ngày). */
  rate: Map<CampDayBucket | "all", Agg>;
  count: Map<CampDayBucket | "all", number>;
}

/** Các tháng tròn làm mức thường của tháng `month`: gần nhất trước (T11, T10, T9 cho kỳ tháng 12). */
export function baseMonthsOf(month: string): string[] {
  const out: string[] = [];
  let m = month;
  for (let i = 0; i < WA.baseMonths; i++) out.push((m = prevMonthOf(m)));
  return out;
}
const mLabel = (m: string) => `T${Number(m.slice(5, 7))}`;
/** Nhãn mức thường, vd "TB T9–T11". */
export const baseLabelOf = (month: string) => { const ms = baseMonthsOf(month); return `Trung bình ${mLabel(ms[ms.length - 1])}–${mLabel(ms[0])}`; };

/** Mức thường của cả báo cáo: trung bình (theo giờ) các ca cùng loại ngày trong 3 tháng tròn liền trước. */
export function buildBaseline(sessions: LiveSession[], month: string, bucketAt: (d: string) => CampDayBucket, platform: ReportPlatform): Baseline {
  const ms = baseMonthsOf(month);
  return baselineOfRange(sessions, `${ms[ms.length - 1]}-01`, monthEndOf(`${ms[0]}-01`), bucketAt, platform);
}

/** Mức thường theo loại ngày của các ca trong [from, to] (vd một tháng tròn — bảng so 3 tháng). */
export function baselineOfRange(sessions: LiveSession[], from: string, to: string, bucketAt: (d: string) => CampDayBucket, platform: ReportPlatform): Baseline {
  const list = sessions.filter((s) => s.date >= from && s.date <= to && isCountable(s));
  const rate = new Map<CampDayBucket | "all", Agg>();
  const count = new Map<CampDayBucket | "all", number>();
  const byBucket = new Map<CampDayBucket, LiveSession[]>();
  for (const s of list) byBucket.set(bucketAt(s.date), [...(byBucket.get(bucketAt(s.date)) ?? []), s]);
  for (const [b, l] of byBucket) {
    count.set(b, l.length);
    const a = aggOf(l, platform);
    if (l.length >= WA.minBase && a.hours > 0) rate.set(b, perHour(a));
  }
  count.set("all", list.length);
  const all = aggOf(list, platform);
  if (list.length >= WA.minBase && all.hours > 0) rate.set("all", perHour(all));
  return { from, to, rate, count };
}

/** Mức thường cho `hours` giờ của loại ngày `b`; `fallback` = phải dùng mức chung (loại ngày này chưa đủ ca). */
export function expectedFor(base: Baseline, b: CampDayBucket, hours: number, plannedHours = hours): { agg: Agg; fallback: boolean } | null {
  const own = base.rate.get(b);
  const r = own ?? base.rate.get("all");
  if (!r) return null;
  const a = scale(r, hours);
  return { agg: { ...a, sessions: 0, hours, plannedHours }, fallback: !own };
}

// ---------------------------------------------------------------------------
// Chẩn đoán một thừa số (sổ tay §2 — bảng triệu chứng → khâu hỏng → hướng kiểm tra)
// ---------------------------------------------------------------------------

const sp = (x: number) => `${x >= 0 ? "+" : "−"}${Math.round(Math.abs(x) * 100)}%`;

export function diagnose(part: Pick<DriverPart, "key" | "change">, cur: Agg, exp: Agg, platform: ReportPlatform): { reason: string; action: string } {
  const up = part.change >= 0;
  const errCur = cur.impressions > 0 ? cur.views / cur.impressions : null;
  const errExp = exp.impressions > 0 ? exp.views / exp.impressions : null;
  const impCur = cur.hours > 0 ? cur.impressions / cur.hours : null;
  const impExp = exp.hours > 0 ? exp.impressions / exp.hours : null;
  const errCh = errCur != null && errExp ? errCur / errExp - 1 : null;
  const impCh = impCur != null && impExp ? impCur / impExp - 1 : null;
  switch (part.key) {
    case "hours":
      return up
        ? { reason: "Live dài hơn lịch", action: "Ghi nhận OT nếu có" }
        : { reason: `Giờ live thực ít hơn lịch (${sp(part.change)})`, action: "Kiểm tra vào trễ / kết thúc sớm / gián đoạn phòng" };
    case "viewsPerHour": {
      if (!WEEK_SPEC[platform].hasImpressions) return up ? { reason: "Thu hút người xem tốt", action: "Giữ khung giờ, cách mở phiên" } : { reason: "Ít người xem mỗi giờ", action: "Kiểm tra khung giờ, thông báo phiên, voucher live" };
      if (!up && errCh != null && errCh <= -0.1) return { reason: `${METRIC.err} ${sp(errCh)}: phiên được hiển thị nhưng ít người vào`, action: "Ảnh bìa, tiêu đề, cảnh mở đầu, ưu đãi treo" };
      if (!up && impCh != null && impCh <= -0.1) return { reason: `${METRIC.liveImpressions}/giờ ${sp(impCh)}: TikTok phân phối phiên ít hơn`, action: "Ngân sách Ads, giữ chân người xem (Avg. view)" };
      if (up && errCh != null && errCh >= 0.1) return { reason: `${METRIC.err} ${sp(errCh)}: thu hút người xem vào phiên tốt`, action: "Giữ ảnh bìa / cảnh mở, áp cho ca khác" };
      if (up && impCh != null && impCh >= 0.1) return { reason: `${METRIC.liveImpressions}/giờ ${sp(impCh)}: phiên được phân phối rộng hơn`, action: "Xem Ads / giữ chân đã làm gì để lặp lại" };
      return up ? { reason: "Traffic vào phòng cao hơn thường", action: "Giữ khung giờ và cách mở phiên" } : { reason: "Traffic vào phòng thấp hơn thường", action: "Kiểm tra Ads, ảnh bìa, giữ chân" };
    }
    case "liveCtr":
      return up
        ? { reason: "Tỷ lệ click sản phẩm cao hơn", action: "Giữ cách ghim / CTA, nhân rộng" }
        : { reason: "Tỷ lệ click sản phẩm thấp", action: "Ghim đúng sản phẩm đang nói, CTA rõ, deal treo" };
    case "ctor": {
      const ctrUp = cur.views > 0 && exp.views > 0 && cur.clicks / cur.views > (exp.clicks / exp.views) * 1.05;
      return up
        ? { reason: "Tỷ lệ chốt đơn sau click tốt", action: "Giữ giá cuối / voucher / SKU đang ghim" }
        : { reason: ctrUp ? "Click nhiều nhưng ít chốt đơn" : "Tỷ lệ chốt đơn sau click thấp", action: "Giá cuối sau voucher, size / tồn kho SKU ghim" };
    }
    case "ordersPerViewer":
      return up ? { reason: "Tỷ lệ chốt đơn tốt", action: "Giữ voucher / SKU chủ lực" } : { reason: "Tỷ lệ chốt đơn thấp", action: "Giá cuối, voucher live, tồn kho SKU ghim" };
    case "aov":
      return up ? { reason: "Đơn lớn hơn (combo / SKU giá cao)", action: "Giữ combo, ngưỡng voucher" } : { reason: "Đơn nhỏ hơn", action: "Quá nhiều SKU giá thấp, ngưỡng voucher / combo quá thấp" };
    case "gmvPerView":
      return up ? { reason: `${METRIC.gmvPerView} cao hơn`, action: "Giữ cách bán" } : { reason: `${METRIC.gmvPerView} thấp hơn`, action: "Thiếu số click / đơn để tách sâu hơn" };
  }
}

// ---------------------------------------------------------------------------
// Từng ca
// ---------------------------------------------------------------------------

export type SessionVerdict = "up" | "down" | "normal" | "nodata";

export interface WeekSession {
  session: LiveSession;
  bucket: CampDayBucket;
  target: number;
  pct: number | null;
  hours: number;
  plannedHours: number;
  agg: Agg;
  /** Mức thường của chính ca này (giờ kế hoạch × năng suất cùng loại ngày). */
  expected: Agg | null;
  fallback: boolean;
  /** GMV thực ÷ GMV mức thường. */
  ratio: number | null;
  /** Chỉ số của ca ÷ mức thường − 1, theo `weekMetricDefs`. */
  delta: Record<string, number | null>;
  parts: DriverPart[] | null;
  verdict: SessionVerdict;
  /** Một dòng lý do + gợi ý (đã chẩn đoán). */
  reason: string | null;
  action: string | null;
  /** Ca đạt thấp so target dù năng suất bình thường ⇒ target cao. */
  targetHigh: boolean;
  state: "done" | "no_data" | "cancelled";
  offPlan: boolean;
}

const slotOf = (h: number) => (h < 12 ? "Sáng" : h < 18 ? "Chiều" : "Tối");
export const dayPartOf = (s: Pick<LiveSession, "startTime">) => slotOf(Number(s.startTime.slice(0, 2)));

// ---------------------------------------------------------------------------
// Kết quả tổng
// ---------------------------------------------------------------------------

export interface GapBar {
  key: "target" | "lost" | "level" | "offplan" | FactorKey | "actual";
  label: string;
  value: number;
  kind: "total" | "delta";
  note?: string;
}

export interface Finding {
  tone: "good" | "bad";
  /** Dòng kết quả cả kỳ — luôn đứng đầu cột của nó. */
  headline?: boolean;
  title: string;
  evidence: string;
  reason?: string;
  action?: string;
  /** Tiền tác động (để xếp); null = không quy ra tiền được. */
  amount: number | null;
}

/** Bảng Key metrics: kỳ này so trung bình 3 tháng trước và từng tháng (user 07/12: "so 3 tháng"). Mỗi cột so = năng suất cùng
 *  loại ngày của tháng đó, quy về đúng số giờ × cơ cấu loại ngày của kỳ này — tháng nhiều ngày sale không làm cột đó "đẹp" giả. */
export interface MetricCompare {
  /** Nhóm ngày của kỳ: "Cả kỳ" + từng loại ngày khi kỳ có ngày campaign. */
  groups: { key: string; label: string; sessions: number }[];
  /** Cột so: "avg" (trung bình 3 tháng) rồi tháng gần nhất → xa nhất. `sessions` = ca có số của tháng / 3 tháng. */
  cols: { key: string; label: string; from: string; to: string; sessions: number }[];
  rows: {
    key: string;
    label: string;
    kind: MetricKind;
    goodWhenUp: boolean | null;
    /** Theo `groups`. `vals` theo `cols`: giá trị so + % kỳ này đổi so giá trị đó. */
    byGroup: { cur: number | null; vals: { v: number | null; change: number | null; big: boolean; fallback: boolean }[] }[];
  }[];
}

export interface CampaignLine {
  key: string;
  bucket: CampDayBucket;
  label: string;
  from: string | null;
  to: string | null;
  status: "done" | "live" | "next";
  target: number;
  actual: number;
  pct: number | null;
  /** Ca còn lại (chưa diễn ra) trong lịch. */
  remainingSlots: number;
  remainingHours: number;
  remainingTarget: number;
  /** Thực đạt + phần còn lại × mức thường cùng loại ngày. */
  forecast: number | null;
  forecastPct: number | null;
  /** GMV/giờ cần trên giờ còn lại để chạm target; usual = mức thường cùng loại ngày. */
  needPerHour: number | null;
  usualPerHour: number | null;
  noHost: number;
  inRange: boolean;
}

export interface NextWeek {
  from: string;
  to: string;
  /** Tuần sau rơi sang tháng khác — kế hoạch tháng đó chưa đọc ở đây. */
  otherMonth: boolean;
  slots: number;
  hours: number;
  target: number;
  /** Giờ × mức thường cùng loại ngày. */
  base: number | null;
  /** `base` × phong độ tuần này (thực ÷ mức thường, kẹp 0,6–1,4). */
  momentum: number | null;
  momentumRatio: number | null;
  needPerHour: number | null;
  usualPerHour: number | null;
  noHost: number;
  campDays: { bucket: CampDayBucket; from: string; to: string }[];
  byDay: { date: string; bucket: CampDayBucket; target: number; base: number | null; slots: number; noHost: number }[];
}

export interface MonthPace {
  target: number | null;
  actual: number;
  targetToDate: number;
  runRate: number | null;
  asOf: string | null;
  forecast: { p50: number; lo: number; hi: number } | null;
  forecastPct: number | null;
  landing: string | null;
  /** Dự báo chưa có (kênh mới) ⇒ giữ nhịp. */
  keepPace: number | null;
  remainingTarget: number;
  remainingHours: number;
  needPerHour: number | null;
  usualPerHour: number | null;
}

/** Tăng trưởng THỰC so THỰC (khác Key metrics: ở đó là so năng suất thường): kỳ này đặt cạnh đúng những ngày đó của tháng trước
 *  ("cùng kỳ") và kỳ liền trước cùng số ngày. Kỳ này cắt ở ngày cuối có số để không đặt nửa kỳ cạnh cả kỳ. */
export interface Growth {
  from: string;
  to: string;
  campDays: number;
  /** [0] = cùng kỳ tháng trước, [1] = kỳ liền trước. `change` là %. */
  windows: { key: "month" | "prev"; label: string; from: string; to: string; sessions: number; campDays: number }[];
  rows: { key: string; label: string; kind: MetricKind; goodWhenUp: boolean | null; cur: number | null; vals: { v: number | null; change: number | null; big: boolean }[] }[];
}

/** Cùng ngày của tháng trước; ngày tháng trước không có (31, 30/02) lùi về cuối tháng; kỳ kết ở cuối tháng thì lấy tới cuối tháng trước. */
export function samePeriodLastMonth(from: string, to: string): { from: string; to: string } {
  const prev = prevMonthOf(from.slice(0, 7));
  const end = monthEndOf(`${prev}-01`);
  const clamp = (d: string) => { const x = `${prev}-${d.slice(8, 10)}`; return x > end ? end : x; };
  return { from: clamp(from), to: to === monthEndOf(`${to.slice(0, 7)}-01`) ? end : clamp(to) };
}

export function growthOf(sessions: LiveSession[], from: string, to: string, bucketAt: (d: string) => CampDayBucket, platform: ReportPlatform): Growth {
  const inWin = (f: string, t: string) => sessions.filter((s) => s.date >= f && s.date <= t && isCountable(s));
  const campDays = (f: string, t: string) => eachDay(f, t).filter((d) => bucketAt(d) !== "daily").length;
  const month = samePeriodLastMonth(from, to);
  const wins = [
    { key: "month" as const, label: `Cùng kỳ ${mLabel(month.from.slice(0, 7))}`, ...month },
    { key: "prev" as const, label: "Kỳ liền trước", ...prevRange(from, to) }
  ].map((w) => ({ ...w, list: inWin(w.from, w.to) }));
  const cur = aggOf(inWin(from, to), platform);
  const aggs = wins.map((w) => aggOf(w.list, platform));
  const defs = weekMetricDefs(platform);
  const def = (key: string) => defs.find((d) => d.key === key) as WeekMetricDef;
  const count = (key: string, label: string, of: (a: Agg) => number): WeekMetricDef => ({ key, label, kind: "int", goodWhenUp: null, of: (a) => (a.sessions ? of(a) : null) });
  const list: WeekMetricDef[] = [
    { ...def("gmv"), goodWhenUp: true },
    count("sessions", "Số ca", (a) => a.sessions),
    def("hours"),
    def("gmvPerHour"),
    def("viewsPerHour"),
    { ...count("orders", METRIC.orders, (a) => a.orders), goodWhenUp: true },
    def("aov")
  ];
  return {
    from, to, campDays: campDays(from, to),
    windows: wins.map((w) => ({ key: w.key, label: w.label, from: w.from, to: w.to, sessions: w.list.length, campDays: campDays(w.from, w.to) })),
    rows: list.map((d) => {
      const c = d.of(cur);
      return {
        key: d.key, label: d.label, kind: d.kind, goodWhenUp: d.goodWhenUp, cur: c,
        vals: aggs.map((a) => {
          const v = d.of(a);
          const change = v == null || c == null || !(v > 0) ? null : (c / v - 1) * 100;
          return { v, change, big: isBigChange(change) };
        })
      };
    })
  };
}

export interface WeeklyAnalysis {
  platform: ReportPlatform;
  /** null khi kỳ chưa có ngày nào có số. */
  growth: Growth | null;
  /** GMV live cả tháng trước — để so dự báo cuối tháng; null = tháng trước không chạy. */
  prevMonthGmv: number | null;
  /** Năng suất tuần = thực ÷ mức thường (ca trong kế hoạch); null khi không đo được. */
  productivity: number | null;
  expectedGmv: number | null;
  gap: GapBar[] | null;
  baseline: Baseline;
  metrics: MetricCompare;
  sessions: WeekSession[];
  highlights: Finding[];
  improvements: Finding[];
  campaigns: CampaignLine[];
  month: MonthPace;
  next: NextWeek;
  /** Câu chốt một dòng cho bảng account. */
  oneLine: string;
}

const BUCKET_SHORT: Record<CampDayBucket, string> = { daily: "Daily", dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day" };
export const bucketShort = (b: CampDayBucket, date: string, platform: ReportPlatform) => campNames(BUCKET_SHORT, date.slice(0, 7), platform)[b];

/**
 * Phân tích một kênh cho một kỳ. `w` = kết quả buildWeeklyChannel của cùng kỳ (target / thực đạt / đợt); `sessions` = ca của đúng kênh
 * (mọi tháng — mức thường cần lùi 6 tuần); `next` = khoảng ngày "tuần sau".
 */
export function analyzeWeek(x: { w: WeeklyChannel; card: ChannelCard; sessions: LiveSession[]; next: { from: string; to: string } }): WeeklyAnalysis {
  const { w, card, sessions } = x;
  const platform = w.platform;
  const month = w.month;
  const bucketAt = (d: string) => (d.startsWith(month) ? card.bucketOf(d) : resolveCampBucketType(d, platform));
  const through = w.through;
  const upTo = (d: string) => through != null && d <= through;
  const rr = card.rr;
  const defs = weekMetricDefs(platform);

  const base = buildBaseline(sessions, month, bucketAt, platform);

  // ---- ca trong kỳ ----
  const slotBySession = new Map<string, { target: number }>();
  if (rr) for (const t of rr.slots) if (t.session) slotBySession.set(t.session.id, { target: t.target });
  const inRange = sessions.filter((s) => s.date >= w.from && s.date <= w.to);
  const countable = inRange.filter((s) => isCountable(s) && upTo(s.date));
  const ws: WeekSession[] = countable.map((s) => {
    const bucket = bucketAt(s.date);
    const own = slotBySession.get(s.id);
    const offPlan = rr ? !own : false;
    const target = rr ? own?.target ?? 0 : Math.max(0, s.targetGmv || 0);
    const agg = aggOf([s], platform);
    const ex = expectedFor(base, bucket, agg.hours, agg.plannedHours);
    // Mức thường của ca theo GIỜ KẾ HOẠCH (ca nghỉ sớm thì thừa số Giờ live hiện ra).
    const expected = ex ? { ...scale(ex.agg, agg.plannedHours / (agg.hours || 1)), hours: agg.plannedHours, plannedHours: agg.plannedHours } : null;
    const ratio = expected && expected.gmv > 0 ? agg.gmv / expected.gmv : null;
    const exRate = ex?.agg ?? null; // cùng giờ thực — để so tỷ lệ (Views/giờ, CTOR…) không lẫn số giờ
    const delta: Record<string, number | null> = {};
    for (const d of defs) {
      const c = d.of(agg), b = exRate ? d.of(exRate) : null;
      delta[d.key] = d.goodWhenUp == null || c == null || b == null || !(b > 0) ? null : c / b - 1;
    }
    const parts = expected ? driverParts(expected, agg, platform) : null;
    const pct = target > 0 ? agg.gmv / target : null;
    let verdict: SessionVerdict = ratio == null ? "normal" : ratio >= 1 + WA.flag ? "up" : ratio <= 1 - WA.flag ? "down" : "normal";
    const targetHigh = verdict === "normal" && pct != null && pct < WA.lowPct;
    if (targetHigh) verdict = "down";
    let reason: string | null = null, action: string | null = null;
    if (verdict !== "normal" && parts && exRate) {
      const pick = [...parts].filter((p) => (verdict === "up" ? p.value > 0 : p.value < 0)).sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
      if (targetHigh) {
        reason = `Năng suất bình thường (${Math.round((ratio ?? 0) * 100)}% mức thường) nhưng target ca cao`;
        action = "Xem lại target ca / phân bổ";
      } else if (pick) {
        const dg = diagnose(pick, agg, pick.key === "hours" ? (expected as Agg) : exRate, platform);
        reason = `${pick.label} ${sp(pick.change)} (${pick.value >= 0 ? "+" : "−"}${fmtVndShort(Math.abs(pick.value))}) · ${dg.reason}`;
        action = dg.action;
      }
    }
    return { session: s, bucket, target, pct, hours: agg.hours, plannedHours: agg.plannedHours, agg, expected, fallback: ex?.fallback ?? false, ratio, delta, parts, verdict, reason, action, targetHigh, state: "done", offPlan };
  });
  // Ca có target mà chưa có số / huỷ — vẫn hiện trong bảng (không có chỉ số).
  const extra: WeekSession[] = rr
    ? rr.slots
        .filter((t) => t.planSlot.date >= w.from && t.planSlot.date <= w.to && upTo(t.planSlot.date) && (t.state === "no_data" || t.state === "cancelled") && t.target > 0)
        .map((t) => {
          const s = t.session ?? ({ id: `plan-${t.planSlot.id}`, date: t.planSlot.date, startTime: t.planSlot.startTime, endTime: t.planSlot.endTime, hostName: "", status: "Cancelled" } as LiveSession);
          return { session: s, bucket: t.bucket, target: t.target, pct: null, hours: 0, plannedHours: plannedHoursOf(t.planSlot), agg: { ...EMPTY }, expected: null, fallback: false, ratio: null, delta: {}, parts: null, verdict: "nodata" as const, reason: t.state === "cancelled" ? "Ca huỷ" : "Đã qua, chưa có số liệu", action: null, targetHigh: false, state: t.state as "no_data" | "cancelled", offPlan: false };
        })
    : [];
  const allRows = [...ws, ...extra].sort((a, b) => (a.session.date + a.session.startTime).localeCompare(b.session.date + b.session.startTime));

  // ---- tổng tuần: thực vs mức thường (ca trong kế hoạch) ----
  const planRows = ws.filter((r) => !r.offPlan);
  const planAgg = aggOf(planRows.map((r) => r.session), platform);
  const planExpected = planRows.every((r) => r.expected) && planRows.length > 0 ? planRows.reduce((a, r) => plus(a, r.expected as Agg), { ...EMPTY }) : null;
  const productivity = planExpected && planExpected.gmv > 0 ? planAgg.gmv / planExpected.gmv : null;
  const perf = planExpected ? driverParts(planExpected, planAgg, platform) : null;
  const offPlanGmv = ws.filter((r) => r.offPlan).reduce((a, r) => a + r.agg.gmv, 0);

  // ---- cây khoảng hụt: Target → Lịch → Mức target → hiệu suất (từng thừa số) → Ca mở thêm → Thực đạt ----
  let gap: GapBar[] | null = null;
  const T = w.range.targetToDate;
  if (rr && T > 0 && planExpected && perf) {
    const tRun = planRows.reduce((a, r) => a + r.target, 0);
    const lostN = extra.length;
    gap = [
      { key: "target", label: "Target tới nay", value: T, kind: "total" },
      { key: "lost", label: "Ca huỷ / chưa có số liệu", value: tRun - T, kind: "delta", note: lostN ? `${lostN} ca` : undefined },
      { key: "level", label: "Mức target", value: planExpected.gmv - tRun, kind: "delta", note: "target so năng suất thường" },
      ...perf.map((p) => ({ key: p.key, label: p.label, value: p.value, kind: "delta" as const, note: sp(p.change) })),
      ...(offPlanGmv > 0 ? [{ key: "offplan" as const, label: "Ca mở thêm", value: offPlanGmv, kind: "delta" as const }] : []),
      { key: "actual", label: "Thực đạt", value: planAgg.gmv + offPlanGmv, kind: "total" }
    ];
  }

  // ---- key metrics: so trung bình 3 tháng trước + từng tháng, cùng loại ngày ----
  const ORDER: CampDayBucket[] = ["daily", "dday", "midmonth", "payday"];
  const bucketsIn = [...new Set(ws.map((r) => r.bucket))].sort((x1, x2) => ORDER.indexOf(x1) - ORDER.indexOf(x2));
  const groupRows: { key: string; label: string; rows: WeekSession[] }[] = [{ key: "all", label: "Cả kỳ", rows: ws }];
  if (bucketsIn.length > 1 || (bucketsIn.length === 1 && bucketsIn[0] !== "daily")) for (const bk of bucketsIn) groupRows.push({ key: bk, label: bucketShort(bk, w.from, platform), rows: ws.filter((r) => r.bucket === bk) });
  const baseMs = baseMonthsOf(month);
  // Cột đầu CHÍNH LÀ mức thường của cả báo cáo (`base`) — bảng và các phần khác cùng một thước.
  const cmpCols = [
    { key: "avg", label: baseLabelOf(month), from: base.from, to: base.to, base },
    ...baseMs.map((m) => ({ key: m, label: mLabel(m), from: `${m}-01`, to: monthEndOf(`${m}-01`), base: baselineOfRange(sessions, `${m}-01`, monthEndOf(`${m}-01`), bucketAt, platform) }))
  ];
  const expectedOfRows = (rows: WeekSession[], bl: Baseline): { agg: Agg; fallback: boolean } | null => {
    if (rows.length === 0) return null;
    let agg = { ...EMPTY }, fallback = false;
    for (const r of rows) {
      const e = expectedFor(bl, r.bucket, r.hours);
      if (!e) return null;
      agg = plus(agg, e.agg);
      fallback ||= e.fallback;
    }
    return { agg, fallback };
  };
  const grid = groupRows.map((g) => ({ cur: aggOf(g.rows.map((r) => r.session), platform), exp: cmpCols.map((c) => expectedOfRows(g.rows, c.base)) }));
  const metrics: MetricCompare = {
    groups: groupRows.map((g) => ({ key: g.key, label: g.label, sessions: g.rows.length })),
    cols: cmpCols.map((c) => ({ key: c.key, label: c.label, from: c.from, to: c.to, sessions: c.base.count.get("all") ?? 0 })),
    rows: defs.map((d) => ({
      key: d.key, label: d.label, kind: d.kind, goodWhenUp: d.goodWhenUp,
      byGroup: grid.map((g) => {
        const cur = d.of(g.cur);
        return {
          cur,
          vals: g.exp.map((e) => {
            // Giờ live không so. GMV: cột tháng = GMV nếu chạy đúng mức tháng đó với đúng số giờ × cơ cấu ngày kỳ này
            // (quy về cùng giờ nên so được, % trùng GMV/giờ) — vẫn trung tính, không tô để khỏi tô đôi với GMV/giờ.
            const v = !e ? null : d.key === "gmv" ? (e.agg.gmv > 0 ? e.agg.gmv : null) : d.goodWhenUp == null ? null : d.of(e.agg);
            const change = v == null || cur == null || !(v > 0) ? null : (cur / v - 1) * 100;
            return { v, change, big: isBigChange(change), fallback: e?.fallback ?? false };
          })
        };
      })
    }))
  };

  // ---- campaign: từng đợt + Daily ----
  const usualOf = (b: CampDayBucket) => base.rate.get(b)?.gmv ?? base.rate.get("all")?.gmv ?? null;
  const futureSlots = rr ? rr.slots.filter((t) => t.state === "pending" || (t.state !== "cancelled" && !upTo(t.planSlot.date) && t.state !== "done")) : [];
  const campLine = (key: string, bucket: CampDayBucket, label: string, days: (d: string) => boolean, e: WeeklyEvent | null, target: number, actual: number): CampaignLine => {
    const rem = futureSlots.filter((t) => days(t.planSlot.date));
    const remainingHours = rem.reduce((a, t) => a + plannedHoursOf(t.planSlot), 0);
    const remainingTarget = rem.reduce((a, t) => a + t.target, 0);
    const usual = usualOf(bucket);
    const forecast = usual != null ? actual + rem.reduce((a, t) => a + plannedHoursOf(t.planSlot) * (usualOf(t.bucket) ?? usual), 0) : null;
    const status: CampaignLine["status"] = e ? e.status : rem.length === 0 ? "done" : actual > 0 ? "live" : "next";
    return {
      key, bucket, label, from: e?.from ?? null, to: e?.to ?? null, status, target, actual, pct: target > 0 ? actual / target : null,
      remainingSlots: rem.length, remainingHours, remainingTarget, forecast, forecastPct: forecast != null && target > 0 ? forecast / target : null,
      needPerHour: remainingHours > 0 && target > 0 ? Math.max(0, target - actual) / remainingHours : null, usualPerHour: usual,
      noHost: rem.filter((t) => !t.session?.hostId && !t.session?.hostName).length, inRange: e ? e.inRange : true
    };
  };
  const campaigns: CampaignLine[] = [
    ...w.events.map((e) => campLine(`${e.bucket}-${e.from}`, e.bucket, `${bucketShort(e.bucket, `${month}-01`, platform)} ${spanLabel(e.from, e.to)}`, (d) => d >= e.from && d <= e.to, e, e.target, e.actual)),
    campLine("daily", "daily", "Daily (cả tháng)", (d) => bucketAt(d) === "daily", null, w.daily.target, w.daily.actual)
  ].filter((c) => c.target > 0 || c.actual > 0);

  // ---- cả tháng ----
  const report = card.report;
  const remAll = futureSlots;
  const remainingHours = remAll.reduce((a, t) => a + plannedHoursOf(t.planSlot), 0);
  const mTarget = card.target ?? (w.monthTotal.target || null);
  const mActual = report ? report.total.actual : w.monthTotal.actual;
  const mPace: MonthPace = {
    target: mTarget,
    actual: mActual,
    targetToDate: report ? report.total.targetToDate : w.monthTotal.targetToDate,
    runRate: report ? report.total.runRate : w.monthTotal.targetToDate > 0 ? w.monthTotal.actual / w.monthTotal.targetToDate : null,
    asOf: card.pace?.asOf ?? through,
    forecast: card.forecast,
    forecastPct: card.forecast && mTarget ? card.forecast.p50 / mTarget : null,
    landing: card.landing ? LANDING_LABEL[card.landing.key] : null,
    keepPace: w.monthTotal.keepPace,
    remainingTarget: mTarget != null ? Math.max(0, mTarget - mActual) : 0,
    remainingHours,
    needPerHour: card.need?.perHour ?? (remainingHours > 0 && mTarget ? Math.max(0, mTarget - mActual) / remainingHours : null),
    usualPerHour: (() => {
      const e = remAll.reduce((a, t) => a + plannedHoursOf(t.planSlot) * (usualOf(t.bucket) ?? 0), 0);
      return remainingHours > 0 && e > 0 ? e / remainingHours : base.rate.get("all")?.gmv ?? null;
    })()
  };

  // ---- tuần sau ----
  const nx = x.next;
  const otherMonth = !nx.from.startsWith(month);
  const nSlots = rr && !otherMonth ? rr.slots.filter((t) => t.planSlot.date >= nx.from && t.planSlot.date <= nx.to && t.state !== "cancelled") : [];
  const nHours = nSlots.reduce((a, t) => a + plannedHoursOf(t.planSlot), 0);
  const nTarget = nSlots.reduce((a, t) => a + t.target, 0);
  const nBaseOk = nSlots.every((t) => usualOf(t.bucket) != null);
  const nBase = nSlots.length && nBaseOk ? nSlots.reduce((a, t) => a + plannedHoursOf(t.planSlot) * (usualOf(t.bucket) as number), 0) : null;
  const momentumRatio = productivity != null ? Math.min(1.4, Math.max(0.6, productivity)) : null;
  const days: NextWeek["byDay"] = [];
  for (let d = nx.from; d <= nx.to; d = addDays(d, 1)) {
    const sl = nSlots.filter((t) => t.planSlot.date === d);
    const b = bucketAt(d);
    days.push({ date: d, bucket: b, target: sl.reduce((a, t) => a + t.target, 0), base: nBaseOk ? sl.reduce((a, t) => a + plannedHoursOf(t.planSlot) * (usualOf(t.bucket) ?? 0), 0) : null, slots: sl.length, noHost: sl.filter((t) => !t.session?.hostId && !t.session?.hostName).length });
  }
  const campDays: NextWeek["campDays"] = [];
  for (const d of days) {
    if (d.bucket === "daily") continue;
    const last = campDays[campDays.length - 1];
    if (last && last.bucket === d.bucket && addDays(last.to, 1) === d.date) last.to = d.date;
    else campDays.push({ bucket: d.bucket, from: d.date, to: d.date });
  }
  const next: NextWeek = {
    from: nx.from, to: nx.to, otherMonth, slots: nSlots.length, hours: nHours, target: nTarget, base: nBase,
    momentum: nBase != null && momentumRatio != null ? nBase * momentumRatio : null, momentumRatio,
    needPerHour: nHours > 0 && nTarget > 0 ? nTarget / nHours : null, usualPerHour: nBase != null && nHours > 0 ? nBase / nHours : null,
    noHost: days.reduce((a, d) => a + d.noHost, 0), campDays, byDay: days
  };

  // ---- highlight / cần cải thiện ----
  const findings: Finding[] = [];
  const A = w.range.actual;
  const pctWeek = T > 0 ? A / T : null;
  const minAmt = Math.max(T, A) * WA.minShare;
  if (pctWeek != null) {
    const top = gap ? gap.filter((g) => g.kind === "delta").sort((a, b) => (pctWeek >= 1 ? b.value - a.value : a.value - b.value))[0] : null;
    const tail = top && Math.abs(top.value) >= minAmt ? `chủ yếu do ${top.label} (${top.value >= 0 ? "+" : "−"}${fmtVndShort(Math.abs(top.value))})` : undefined;
    if (pctWeek >= 1) findings.push({ tone: "good", headline: true, title: `Đạt ${Math.round(pctWeek * 100)}% target kỳ`, evidence: `${fmtVndShort(A)} / ${fmtVndShort(T)} (+${fmtVndShort(A - T)})`, reason: tail, amount: A - T });
    else if (pctWeek < 0.95) findings.push({ tone: "bad", headline: true, title: `Hụt ${fmtVndShort(T - A)} target kỳ (đạt ${Math.round(pctWeek * 100)}%)`, evidence: `${fmtVndShort(A)} / ${fmtVndShort(T)}`, reason: tail, amount: A - T });
  }
  if (gap) {
    for (const g of gap) {
      if (g.kind !== "delta" || Math.abs(g.value) < minAmt) continue;
      const good = g.value > 0;
      const money = `${good ? "+" : "−"}${fmtVndShort(Math.abs(g.value))}`;
      if (g.key === "lost") findings.push({ tone: "bad", title: `Mất ${fmtVndShort(-g.value)} target vì ca không live / chưa có số liệu`, evidence: g.note ?? "", reason: "Lịch, không phải hiệu suất", action: "Nhập số ca thiếu; ca huỷ thì dời target sang ca khác", amount: g.value });
      else if (g.key === "level") {
        const usual = planExpected && planAgg.plannedHours > 0 ? planExpected.gmv / planAgg.plannedHours : null;
        const need = planAgg.plannedHours > 0 ? planRows.reduce((a, r) => a + r.target, 0) / planAgg.plannedHours : null;
        findings.push({
          tone: good ? "good" : "bad",
          title: good ? `Target kỳ thấp hơn năng suất thường (${money})` : `Target kỳ cao hơn năng suất thường (${money})`,
          evidence: `Target cần ${fmtVndShort(need)}/giờ · thường đạt ${fmtVndShort(usual)}/giờ (cùng loại ngày)`,
          reason: good ? "Dư địa vượt target nếu giữ mức thường" : "Làm đúng mức thường vẫn hụt phần này",
          action: good ? undefined : "Bù bằng cách cụ thể (giờ, Ads, deal) hoặc dời target sang campaign",
          amount: g.value
        });
      } else if (g.key === "offplan") findings.push({ tone: "good", title: `Ca mở thêm mang về ${fmtVndShort(g.value)}`, evidence: "Ngoài kế hoạch, target 0", amount: g.value });
      else if (perf && planExpected) {
        const p = perf.find((q) => q.key === g.key);
        if (!p || Math.abs(p.change) < 0.05) continue;
        const dg = diagnose(p, planAgg, p.key === "hours" ? planExpected : scale(planExpected, planAgg.hours / (planExpected.hours || 1)), platform);
        findings.push({ tone: good ? "good" : "bad", title: `${p.label} ${sp(p.change)} so với mức thường (${money})`, evidence: `${planRows.length} ca trong kế hoạch, so ${baseLabelOf(month)} cùng loại ngày`, reason: dg.reason, action: dg.action, amount: g.value });
      }
    }
  }
  // Lỗi chung: cùng một chỉ số là lý do chính ở ≥ 50% ca cần lưu ý ⇒ không phải chuyện từng host.
  const downs = ws.filter((r) => r.verdict === "down" && !r.targetHigh && r.parts);
  if (downs.length >= 2) {
    const cnt = new Map<FactorKey, number>();
    for (const r of downs) {
      const k = [...(r.parts as DriverPart[])].sort((a, b) => a.value - b.value)[0]?.key;
      if (k) cnt.set(k, (cnt.get(k) ?? 0) + 1);
    }
    const [k, c] = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (k && c && c >= 2 && c / downs.length >= 0.5 && k !== "hours") {
      const label = (downs[0].parts as DriverPart[]).find((p) => p.key === k)?.label ?? k;
      const loss = downs.reduce((a, r) => a + ((r.parts as DriverPart[]).find((p) => p.key === k)?.value ?? 0), 0);
      const hosts = new Set(downs.filter((r) => [...(r.parts as DriverPart[])].sort((a, b) => a.value - b.value)[0]?.key === k).map((r) => r.session.hostName)).size;
      const note = `Yếu ở ${c}/${downs.length} ca cần lưu ý, ${hosts} host khác nhau ⇒ lỗi chung của kênh (giá, deal, SKU, Ads) hơn là lỗi từng host`;
      // Đã có dòng của cùng chỉ số (từ cây tuần) thì gắn thêm bằng chứng vào đó, không thêm dòng trùng ý.
      const same = findings.find((f) => f.tone === "bad" && f.title.startsWith(`${label} `));
      if (same) same.reason = `${same.reason ? `${same.reason}. ` : ""}${note}`;
      else findings.push({ tone: "bad", title: `${label} là điểm yếu chung: ${c}/${downs.length} ca cần lưu ý`, evidence: `${hosts} host khác nhau (${fmtVndShort(Math.abs(loss))})`, reason: note, action: diagnose({ key: k, change: -1 }, planAgg, planExpected ?? planAgg, platform).action, amount: loss });
    }
  }
  // Buổi và host: nhóm ≥ 2 ca lệch ≥ 15% mức thường.
  const group = (keyOf: (r: WeekSession) => string, what: string) => {
    const m = new Map<string, WeekSession[]>();
    for (const r of ws) if (r.expected) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]);
    for (const [k, rows] of m) {
      if (!k || rows.length < 2) continue;
      const act = rows.reduce((a, r) => a + r.agg.gmv, 0), exp = rows.reduce((a, r) => a + (r.expected as Agg).gmv, 0);
      if (exp <= 0) continue;
      const ratio = act / exp;
      // So với CHÍNH kỳ này (cả kỳ kém thì buổi nào cũng "dưới mức thường" — chỉ nêu nhóm lệch khỏi trung bình của kỳ).
      const rel = ratio / (productivity ?? 1);
      if (Math.abs(rel - 1) < WA.groupFlag) continue;
      const good = rel > 1;
      const agg = aggOf(rows.map((r) => r.session), platform);
      const ex = rows.reduce((a, r) => plus(a, r.expected as Agg), { ...EMPTY });
      const parts = driverParts(ex, agg, platform);
      const pick = parts ? [...parts].filter((p) => (good ? p.value > 0 : p.value < 0)).sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0] : null;
      findings.push({
        tone: good ? "good" : "bad",
        title: productivity != null && Math.abs(productivity - 1) >= 0.05
          ? `${what} ${k} ${good ? "tốt" : "kém"} hơn trung bình kỳ ${sp(rel - 1)} (${rows.length} ca)`
          : `${what} ${k}: ${Math.round(ratio * 100)}% mức thường (${rows.length} ca)`,
        evidence: `${Math.round(ratio * 100)}% mức thường${productivity != null && Math.abs(productivity - 1) >= 0.05 ? `, cả kỳ ${Math.round(productivity * 100)}%` : ""} · ${fmtVndShort(act)}${rows.length < 5 ? " · mẫu nhỏ, theo dõi thêm" : ""}`,
        reason: pick ? `${pick.label} ${sp(pick.change)} · ${diagnose(pick, agg, ex, platform).reason}` : undefined,
        action: good ? "Phát huy: giữ cách làm / xếp thêm ca phù hợp" : pick ? diagnose(pick, agg, ex, platform).action : undefined,
        amount: act - exp * (productivity ?? 1)
      });
    }
  };
  group((r) => dayPartOf(r.session), "Buổi");
  group((r) => r.session.hostName || "", "Host");
  for (const e of w.events) {
    if (!e.inRange || e.status !== "done" || e.pct == null) continue;
    if (e.pct >= 1) findings.push({ tone: "good", title: `${bucketShort(e.bucket, `${month}-01`, platform)} ${spanLabel(e.from, e.to)} đạt ${Math.round(e.pct * 100)}%`, evidence: `${fmtVndShort(e.actual)} / ${fmtVndShort(e.target)}`, amount: e.actual - e.target });
    else if (e.pct < 0.95) findings.push({ tone: "bad", title: `${bucketShort(e.bucket, `${month}-01`, platform)} ${spanLabel(e.from, e.to)} chỉ đạt ${Math.round(e.pct * 100)}%`, evidence: `${fmtVndShort(e.actual)} / ${fmtVndShort(e.target)}`, amount: e.actual - e.target });
  }
  const byAmt = (a: Finding, b: Finding) => Number(!!b.headline) - Number(!!a.headline) || Math.abs(b.amount ?? 0) - Math.abs(a.amount ?? 0);
  const highlights = findings.filter((f) => f.tone === "good").sort(byAmt).slice(0, WA.topItems);
  const improvements = findings.filter((f) => f.tone === "bad").sort(byAmt).slice(0, WA.topItems);

  // ---- tăng trưởng so cùng kỳ ----
  const growth = through != null && through >= w.from ? growthOf(sessions, w.from, through < w.to ? through : w.to, bucketAt, platform) : null;
  const pm = prevMonthOf(month);
  const pmList = sessions.filter((s) => s.date.startsWith(pm) && isCountable(s));
  const prevMonthGmv = pmList.length ? aggOf(pmList, platform).gmv : null;

  // ---- một dòng cho bảng account ----
  const worst = improvements.find((f) => !f.headline) ?? improvements[0], best = highlights.find((f) => !f.headline) ?? highlights[0];
  const oneLine = worst ? worst.title : best ? best.title : w.range.sessions ? "Không có chỉ số nào lệch rõ so với mức thường" : "Chưa có ca có số liệu trong kỳ";

  return {
    platform, growth, prevMonthGmv, productivity, expectedGmv: planExpected?.gmv ?? null, gap, baseline: base,
    metrics, sessions: allRows, highlights, improvements, campaigns, month: mPace, next, oneLine
  };
}

/** Nhãn loại ngày dài (tooltip, Excel). */
export const bucketLong = (b: CampDayBucket) => CAMP_DAY_BUCKET_LABEL[b];
