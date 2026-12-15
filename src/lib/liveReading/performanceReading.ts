// "Đọc hiệu suất" (15/12, bản chạy thử): đọc một ca / một ngày / một đợt của MỘT kênh brand × sàn — đạt hay hụt, vì chỉ số nào,
// lệch bao nhiêu tiền, việc cho phiên sau và mức "đạt" để hôm sau tự chấm lại. Hàm thuần: code tính số, AI chỉ đọc lại.
//
// Phép tách và chẩn đoán dùng chung với Báo Cáo Tuần (weeklyAnalysis: driverParts + diagnose). Khác một điểm: "mức thường" so ĐÚNG
// GIAI ĐOẠN — ngày D-2 / D-1 / ngày đôi so với đúng vị trí đó ở 3 tháng trước, thiếu ca thì mới dùng chung cả đợt D-Day.
import type { LiveSession } from "../../types";
import { DDAY_POSITION_LABEL, CAMP_DAY_BUCKET_LABEL, ddayPosition, type CampDayBucket } from "../campaignDays";
import { isCountable } from "../performance/hostPerformance";
import { planTargetOf } from "../performance/targetAllocation";
import { aggOf, baseMonthsOf, diagnose, driverParts, plannedHoursOf, WA, WEEK_SPEC, type Agg, type DriverPart, type FactorKey } from "../performance/weeklyAnalysis";
import type { ReportPlatform } from "../reportPlatform";

/** Lệch từ mức này mới gọi là được / hỏng (cùng ngưỡng 10% của Report Tháng). */
export const NOTABLE = 0.1;
/** Dưới số đơn này thì chỉ coi là gợi ý. */
export const ENOUGH_ORDERS = 30;
/** Số ngày live trước đó được xét khi đếm "mấy ngày liền". */
const STREAK_DAYS = 5;

export type BucketOf = (date: string) => CampDayBucket;

export interface ChannelSessions {
  /** Ca của MỘT kênh brand × sàn. */
  sessions: LiveSession[];
  platform: ReportPlatform;
  bucketOf: BucketOf;
}

export interface Factor {
  key: FactorKey;
  label: string;
  /** Tiền chênh do riêng chỉ số này. */
  money: number;
  change: number;
  now: number;
  usual: number;
  reason: string;
  action: string;
}

export interface Signal {
  key: "err" | "watch" | "comments" | "shares" | "followers";
  label: string;
  now: number;
  usual: number;
  change: number;
}

export interface ShiftLine {
  id: string;
  date: string;
  time: string;
  host: string;
  gmv: number;
  target: number;
  usual: number | null;
  orders: number;
  /** Chỉ số kéo GMV xuống nhiều nhất (nếu lệch đủ lớn). */
  worst: { label: string; change: number } | null;
}

export interface Reading {
  from: string;
  to: string;
  phase: string;
  shifts: ShiftLine[];
  hours: number;
  orders: number;
  gmv: number;
  /** Target của các ca CÓ target, và GMV của đúng các ca đó. */
  target: number;
  gmvOfTarget: number;
  usual: number | null;
  /** Mức thường của riêng các ca CÓ target — để so target với mức thường trên cùng bộ ca. */
  usualOfTarget: number | null;
  /** Ca cùng kỳ đã huỷ hoặc chưa có số. */
  missing: { count: number; target: number };
  factors: Factor[];
  signals: Signal[];
  enough: boolean;
}

const phaseKey = (date: string, bucketOf: BucketOf) => {
  const bucket = bucketOf(date);
  const pos = bucket === "dday" ? ddayPosition(date) : -1;
  return { bucket, key: pos >= 0 ? `dday${pos}` : bucket, label: pos >= 0 ? `D-Day · ${DDAY_POSITION_LABEL[pos]}` : CAMP_DAY_BUCKET_LABEL[bucket] };
};

/** Ca của 3 tháng tròn liền trước, nhóm theo giai đoạn: đúng vị trí → cả loại ngày → mọi ngày. Nhóm dưới `WA.minBase` ca bị bỏ. */
function baselineFor(ch: ChannelSessions, month: string): (date: string) => LiveSession[] | null {
  const months = new Set(baseMonthsOf(month));
  const list = ch.sessions.filter((s) => months.has(s.date.slice(0, 7)) && isCountable(s));
  const groups = new Map<string, LiveSession[]>();
  const add = (k: string, s: LiveSession) => groups.set(k, [...(groups.get(k) ?? []), s]);
  for (const s of list) {
    const p = phaseKey(s.date, ch.bucketOf);
    add(p.key, s);
    if (p.key !== p.bucket) add(p.bucket, s);
    add("all", s);
  }
  return (date) => {
    const p = phaseKey(date, ch.bucketOf);
    for (const k of [p.key, p.bucket, "all"]) {
      const g = groups.get(k);
      if (g && g.length >= WA.minBase) return g;
    }
    return null;
  };
}

/** Mức thường của một ca: số mỗi giờ của nhóm so sánh × giờ kế hoạch của ca. */
function usualOf(base: Agg, hours: number): Agg {
  const k = hours / (base.hours || 1);
  return { sessions: 0, hours, plannedHours: hours, gmv: base.gmv * k, impressions: base.impressions * k, views: base.views * k, clicks: base.clicks * k, orders: base.orders * k, watchSec: base.watchSec * k };
}

const sumAgg = (list: Agg[]): Agg =>
  list.reduce((a, b) => ({ sessions: a.sessions + b.sessions, hours: a.hours + b.hours, plannedHours: a.plannedHours + b.plannedHours, gmv: a.gmv + b.gmv, impressions: a.impressions + b.impressions, views: a.views + b.views, clicks: a.clicks + b.clicks, orders: a.orders + b.orders, watchSec: a.watchSec + b.watchSec }));

function factorsOf(expected: Agg, actual: Agg, platform: ReportPlatform): Factor[] {
  const parts: DriverPart[] = driverParts(expected, actual, platform) ?? [];
  return parts.map((p) => {
    const def = WEEK_SPEC[platform].chain.find((f) => f.key === p.key);
    const value = (a: Agg, planned: boolean) => (def ? def.of(a, planned) : a.gmv / (a.views || 1));
    return { key: p.key, label: p.label, money: p.value, change: p.change, now: value(actual, false), usual: value(expected, p.key === "hours"), ...diagnose(p, actual, expected, platform) };
  });
}

const worstOf = (factors: Factor[]) => factors.filter((f) => f.change <= -NOTABLE).sort((a, b) => a.money - b.money)[0] ?? null;

/** Dấu hiệu khán giả: tỷ lệ trên lượt xem (hoặc lượt hiển thị), so với nhóm cùng giai đoạn của từng ca, cân theo lượt xem của ca đó. */
const SIGNALS: { key: Signal["key"]; label: string; top: (s: LiveSession) => number; bottom: (s: LiveSession) => number; per: number }[] = [
  { key: "err", label: "Lướt thấy rồi vào phòng", top: (s) => s.totalViews ?? 0, bottom: (s) => s.impressions ?? 0, per: 100 },
  { key: "watch", label: "Giây xem trung bình", top: (s) => (s.avgWatchTimeSeconds ?? 0) * (s.totalViews ?? 0), bottom: (s) => (s.avgWatchTimeSeconds ? (s.totalViews ?? 0) : 0), per: 1 },
  { key: "comments", label: "Bình luận / 1.000 lượt xem", top: (s) => s.commentsCount ?? 0, bottom: (s) => (s.commentsCount == null ? 0 : (s.totalViews ?? 0)), per: 1000 },
  { key: "shares", label: "Chia sẻ / 1.000 lượt xem", top: (s) => s.sharesCount ?? 0, bottom: (s) => (s.sharesCount == null ? 0 : (s.totalViews ?? 0)), per: 1000 },
  { key: "followers", label: "Theo dõi mới / 1.000 lượt xem", top: (s) => s.newFollowers ?? 0, bottom: (s) => (s.newFollowers == null ? 0 : (s.totalViews ?? 0)), per: 1000 }
];

function signalsOf(list: LiveSession[], groupOf: (s: LiveSession) => LiveSession[] | null): Signal[] {
  return SIGNALS.flatMap(({ key, label, top, bottom, per }) => {
    let nowTop = 0, nowBottom = 0, usualTop = 0;
    for (const s of list) {
      const g = groupOf(s);
      const b = bottom(s);
      if (!g || b <= 0) continue;
      const gTop = g.reduce((n, x) => n + (bottom(x) > 0 ? top(x) : 0), 0);
      const gBottom = g.reduce((n, x) => n + bottom(x), 0);
      if (gBottom <= 0) continue;
      nowTop += top(s);
      nowBottom += b;
      usualTop += (b * gTop) / gBottom;
    }
    if (nowBottom <= 0 || usualTop <= 0 || nowTop <= 0) return [];
    return [{ key, label, now: (nowTop / nowBottom) * per, usual: (usualTop / nowBottom) * per, change: nowTop / usualTop - 1 }];
  });
}

const phaseText = (labels: string[]) => {
  const distinct = [...new Set(labels)];
  return distinct.length > 2 ? "nhiều loại ngày" : distinct.join(", ");
};

/** Đọc các ca có số trong [from, to] (hoặc đúng một ca `sessionId`). null = không có ca nào có số. */
export function readPerformance(ch: ChannelSessions, from: string, to: string, sessionId?: string): Reading | null {
  const inRange = ch.sessions.filter((s) => s.date >= from && s.date <= to && (!sessionId || s.id === sessionId));
  const list = inRange.filter(isCountable).sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  if (!list.length) return null;

  const bases = new Map<string, ReturnType<typeof baselineFor>>();
  const groupOf = (s: LiveSession) => {
    const month = s.date.slice(0, 7);
    if (!bases.has(month)) bases.set(month, baselineFor(ch, month));
    return bases.get(month)!(s.date);
  };

  const usuals: Agg[] = [];
  const actuals: Agg[] = [];
  const shifts: ShiftLine[] = list.map((s) => {
    const actual = aggOf([s], ch.platform);
    const group = groupOf(s);
    const usual = group ? usualOf(aggOf(group, ch.platform), plannedHoursOf(s)) : null;
    if (usual) {
      usuals.push(usual);
      actuals.push(actual);
    }
    const worst = usual ? worstOf(factorsOf(usual, actual, ch.platform)) : null;
    return {
      id: s.id,
      date: s.date,
      time: `${s.startTime}–${s.endTime}`,
      host: s.hostName ?? "",
      gmv: actual.gmv,
      target: planTargetOf(s),
      usual: usual?.gmv ?? null,
      orders: actual.orders,
      worst: worst && { label: worst.label, change: worst.change }
    };
  });

  const total = aggOf(list, ch.platform);
  const withTarget = shifts.filter((s) => s.target > 0);
  const lost = inRange.filter((s) => !isCountable(s));
  const usualSum = usuals.length === list.length ? sumAgg(usuals) : null;
  return {
    from: list[0].date,
    to: list[list.length - 1].date,
    phase: phaseText(list.map((s) => phaseKey(s.date, ch.bucketOf).label)),
    shifts,
    hours: total.hours,
    orders: total.orders,
    gmv: total.gmv,
    target: withTarget.reduce((n, s) => n + s.target, 0),
    gmvOfTarget: withTarget.reduce((n, s) => n + s.gmv, 0),
    usual: usualSum?.gmv ?? null,
    usualOfTarget: usualSum ? withTarget.reduce((n, s) => n + (s.usual ?? 0), 0) : null,
    missing: { count: lost.length, target: lost.reduce((n, s) => n + planTargetOf(s), 0) },
    factors: usualSum ? factorsOf(usualSum, sumAgg(actuals), ch.platform) : [],
    signals: signalsOf(list, groupOf),
    enough: total.orders >= ENOUGH_ORDERS
  };
}

/** Các ngày có ca đã có số, tăng dần. */
export const liveDays = (sessions: LiveSession[]) => [...new Set(sessions.filter(isCountable).map((s) => s.date))].sort();

/** Đợt campaign gần nhất đã có số (các ngày liền nhau cùng loại ngày camp). */
export function lastCampWindow(ch: ChannelSessions): { from: string; to: string; label: string } | null {
  const days = liveDays(ch.sessions);
  let i = days.length - 1;
  while (i >= 0 && ch.bucketOf(days[i]) === "daily") i--;
  if (i < 0) return null;
  const bucket = ch.bucketOf(days[i]);
  let j = i;
  while (j > 0 && ch.bucketOf(days[j - 1]) === bucket && Date.parse(days[j]) - Date.parse(days[j - 1]) <= 3 * 86_400_000) j--;
  return { from: days[j], to: days[i], label: CAMP_DAY_BUCKET_LABEL[bucket] };
}

export interface DayFollow {
  /** Ngày có lỗi được giao việc. */
  date: string;
  label: string;
  before: number;
  now: number;
  /** "đạt" = đã về trong ngưỡng 10% so mức thường. */
  status: "đạt" | "đỡ hơn" | "chưa đỡ";
}

export interface DayReading {
  reading: Reading;
  /** Chỉ số hỏng nặng nhất của ngày đã hỏng liền mấy ngày live (kể cả ngày đang đọc). */
  streak: number;
  streakLabel: string | null;
  /** Chỉ số hỏng nặng nhất của ngày live liền trước, hôm nay ra sao. */
  follow: DayFollow | null;
}

/** Đọc một ngày, kèm chấm lại việc của ngày live trước đó. */
export function readDay(ch: ChannelSessions, date: string): DayReading | null {
  const reading = readPerformance(ch, date, date);
  if (!reading) return null;
  const earlier = liveDays(ch.sessions).filter((d) => d < date).reverse().slice(0, STREAK_DAYS);
  const past = earlier.map((d) => readPerformance(ch, d, d)!);

  const worst = worstOf(reading.factors);
  let streak = worst ? 1 : 0;
  for (const p of past) {
    if (!worst || !p.factors.some((f) => f.key === worst.key && f.change <= -NOTABLE)) break;
    streak++;
  }

  const prevWorst = past[0] ? worstOf(past[0].factors) : null;
  const same = prevWorst && reading.factors.find((f) => f.key === prevWorst.key);
  const follow: DayFollow | null =
    prevWorst && same
      ? { date: earlier[0], label: prevWorst.label, before: prevWorst.change, now: same.change, status: same.change > -NOTABLE ? "đạt" : same.change - prevWorst.change >= 0.05 ? "đỡ hơn" : "chưa đỡ" }
      : null;
  return { reading, streak, streakLabel: worst?.label ?? null, follow };
}

/** Việc cho phiên sau: tối đa ba chỉ số hỏng, nặng tiền trước. `passAt` = mức tối thiểu để tính là đạt (mức thường trừ 10%). */
export function actionsOf(reading: Reading): (Factor & { passAt: number | null })[] {
  return reading.factors
    .filter((f) => f.change <= -NOTABLE)
    .sort((a, b) => a.money - b.money)
    .slice(0, 3)
    .map((f) => ({ ...f, passAt: f.key === "hours" ? null : f.usual * (1 - NOTABLE) }));
}
