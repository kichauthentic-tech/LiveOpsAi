import type { LiveSession } from "../../types";
import { LATE_REASON_FROM, TIME_TOLERANCE_MIN, type LateReason } from "../shiftTime";
import type { CampOverrides } from "../campaignDays";
import { accountsOf, shiftRatios, type AwardAccount } from "../leaderboard/awards";
import { platformOf, type ReportPlatform } from "../reportPlatform";
import { coHostLateMinutes, roleShares, segmentsOfRole, type StaffRole } from "../staffSegments";
import { hostPortions, sessionHours } from "./hostPerformance";

// Review Đội Live (06/12, thay bảng xếp hạng của Hiệu Suất Host). User: trainer vào xem đội live thay đổi gì qua từng tháng, rồi đi vào
// từng người để đánh giá + hành động. Đo 06/12 trên 2.023 ca T6–T11 (docs/DE_XUAT_REVIEW_DOI_LIVE_2026-12-06.html):
//   - Hạng GMV/giờ một tháng gần như ngẫu nhiên: top 3 còn top 3 tháng sau 5/13; tương quan chỉ số tháng → tháng 0,06–0,27.
//   - Host chỉ giải thích 0–6% chênh lệch giữa các ca (ICC sau khi trừ tháng × khung × loại ngày) — mọi chỉ số phễu đều vậy.
//   - Gộp 3 tháng chỉ 7/38 cặp host × kênh tách được khỏi mức chung.
// ⇒ Màn KHÔNG xếp hạng tháng. Hiệu suất chỉ nói khi dải tin cậy của chỉ số nhiều tháng nằm hẳn một phía 1,0; phần còn lại là số chắc
// (đội hình, giờ, kênh, trễ, nhượng ca). Chỉ số từng ca dùng chung `shiftRatios` với Leader Board. Không cộng hiệu suất hai sàn: mọi chỉ số
// tính trong MỘT kênh (brand × sàn); giờ và người là số đếm nhân sự, không phải hiệu suất, nên cộng mọi kênh.

/** Kênh = brand × sàn (khoá giống Leader Board). */
export interface ReviewChannel {
  key: string;
  brandId: string;
  brandName: string;
  platform: ReportPlatform;
}

/** Ca ít hơn bấy nhiêu trong một kênh-tháng ⇒ chấm mờ, không kết luận. */
export const MIN_SHIFTS_MONTH = 5;
/** Gộp cửa sổ nhiều tháng: cần bấy nhiêu ca trong kênh mới đưa ra "rõ trên / rõ dưới". */
export const MIN_SHIFTS_POOLED = 10;
/** Dải 80% (±1,28 sai số chuẩn) — cùng mức với "vượt rõ" của Leader Board. */
const Z80 = 1.28;
/** Ca trễ tính cho một người từ bấy nhiêu ca trong tháng ⇒ lên danh sách "Cần xem". */
export const LATE_WATCH = 3;
/** Giờ tháng (host + trợ) trên mức này ⇒ quá tải. */
export const OVERLOAD_HOURS = 150;
/** Giờ đổi quá tỉ lệ này so tháng trước ⇒ lên danh sách. */
export const HOURS_SWING = 0.4;
/** Kênh còn ≤ bấy nhiêu host chạy được (≥ MIN_SHIFTS_MONTH ca) ⇒ băng ghế mỏng. */
export const THIN_BENCH = 4;
/** Người mới = trong bấy nhiêu tháng kể từ tháng có ca đầu tiên (tính cả tháng đó). */
export const NEWCOMER_MONTHS = 3;

export function shiftMonth(month: string, delta: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + delta;
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** `n` tháng liên tiếp kết thúc ở `month` (cũ → mới). */
export const monthWindow = (month: string, n: number): string[] => Array.from({ length: n }, (_, i) => shiftMonth(month, i - n + 1));

const doneIn = (s: LiveSession, month: string) => s.status === "Completed" && s.date.startsWith(month);

// ---------------------------------------------------------------------------------------------------------------------------
// Chỉ số host theo kênh
// ---------------------------------------------------------------------------------------------------------------------------

export interface IndexCell {
  /** Chỉ số đã căn về mức chung của kênh-tháng = 1,0 (trung bình nhân theo phần phút). */
  value: number;
  shifts: number;
}

export interface PooledIndex {
  value: number;
  lo: number;
  hi: number;
  shifts: number;
  verdict: "above" | "below" | "even" | "few";
}

interface RatioPoint {
  log: number;
  weight: number;
  s: LiveSession;
  ratio: number;
}

/**
 * Chỉ số ca của mọi host trong các tháng `months`, căn theo kênh-tháng: log(ratio) trừ trung bình log (theo phần phút) của cả kênh-tháng,
 * để 1,0 = mức chung (tỉ số ca so trung vị lệch phải, không căn thì ai cũng "trên 1").
 * Trả map `talentId|channelKey` → các điểm theo tháng.
 */
export function hostChannelPoints(
  sessions: readonly LiveSession[],
  months: readonly string[],
  campOf?: (channel: AwardAccount, month: string) => CampOverrides | undefined
): { points: Map<string, Map<string, RatioPoint[]>>; channels: Map<string, ReviewChannel> } {
  const points = new Map<string, Map<string, RatioPoint[]>>();
  const channels = new Map<string, ReviewChannel>();
  for (const month of months) {
    for (const acc of accountsOf(sessions, month)) {
      const rows = shiftRatios(sessions, acc, month, campOf?.(acc, month));
      if (rows.length === 0) continue;
      channels.set(acc.key, { key: acc.key, brandId: acc.brandId, brandName: acc.brandName, platform: acc.platform });
      let sw = 0, swl = 0;
      for (const r of rows) for (const p of r.people) if (p.role === "host" && p.share > 0) { sw += p.share; swl += p.share * Math.log(r.ratio); }
      if (!(sw > 0)) continue;
      const center = swl / sw;
      for (const r of rows) {
        for (const p of r.people) {
          if (p.role !== "host" || p.share <= 0) continue;
          const k = `${p.talentId}|${acc.key}`;
          const byMonth = points.get(k) ?? new Map<string, RatioPoint[]>();
          const list = byMonth.get(month) ?? [];
          list.push({ log: Math.log(r.ratio) - center, weight: p.share, s: r.s, ratio: r.ratio });
          byMonth.set(month, list);
          points.set(k, byMonth);
        }
      }
    }
  }
  return { points, channels };
}

export function poolIndex(list: readonly { log: number; weight: number }[], minShifts = MIN_SHIFTS_POOLED): PooledIndex | null {
  const sw = list.reduce((a, x) => a + x.weight, 0);
  if (!(sw > 0)) return null;
  const mu = list.reduce((a, x) => a + x.weight * x.log, 0) / sw;
  const variance = Math.max(0, list.reduce((a, x) => a + x.weight * x.log * x.log, 0) / sw - mu * mu);
  const se = Math.sqrt(variance / Math.max(1, sw));
  const lo = Math.exp(mu - Z80 * se), hi = Math.exp(mu + Z80 * se);
  const verdict = list.length < minShifts ? "few" : lo > 1 ? "above" : hi < 1 ? "below" : "even";
  return { value: Math.exp(mu), lo, hi, shifts: list.length, verdict };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Phễu so kênh (tỉ số thô, chưa trừ khung giờ — để biết hỏi gì, không để chấm điểm)
// ---------------------------------------------------------------------------------------------------------------------------

export type FunnelKey = "vph" | "ctr" | "ctor" | "aov" | "opv" | "gph";
export const FUNNEL_KEYS: Record<ReportPlatform, FunnelKey[]> = {
  TikTok: ["vph", "ctr", "ctor", "aov", "gph"],
  Shopee: ["vph", "opv", "aov", "gph"]
};

interface Counts { gmv: number; views: number; orders: number; clicks: number; hours: number; n: number }
const zero = (): Counts => ({ gmv: 0, views: 0, orders: 0, clicks: 0, hours: 0, n: 0 });
const ratioOf = (c: Counts): Record<FunnelKey, number | null> => ({
  vph: c.hours > 0 && c.views > 0 ? c.views / c.hours : null,
  ctr: c.views > 0 && c.clicks > 0 ? c.clicks / c.views : null,
  ctor: c.clicks > 0 && c.orders > 0 ? c.orders / c.clicks : null,
  aov: c.orders > 0 ? c.gmv / c.orders : null,
  opv: c.views > 0 && c.orders > 0 ? c.orders / c.views : null,
  gph: c.hours > 0 ? c.gmv / c.hours : null
});

/** Tỉ số từng khâu của host so cả kênh trong một tháng. null nếu host < MIN_SHIFTS_MONTH ca có số ở kênh đó. */
export function funnelVsChannel(sessions: readonly LiveSession[], talentId: string, channelKey: string, month: string): Record<FunnelKey, number | null> | null {
  const all = zero(), mine = zero();
  for (const s of sessions) {
    if (!doneIn(s, month) || `${s.brandId}|${platformOf(s)}` !== channelKey || !((s.actualGmv || 0) > 0)) continue;
    for (const p of hostPortions(s)) {
      const h = sessionHours(p);
      if (!(h > 0)) continue;
      for (const c of p.hostId === talentId ? [all, mine] : [all]) {
        c.gmv += p.actualGmv || 0;
        c.views += p.totalViews || 0;
        c.orders += p.totalOrders || 0;
        c.clicks += p.productClicks || 0;
        c.hours += h;
        c.n += 1;
      }
    }
  }
  if (mine.n < MIN_SHIFTS_MONTH) return null;
  const a = ratioOf(all), m = ratioOf(mine);
  const out = {} as Record<FunnelKey, number | null>;
  for (const k of Object.keys(a) as FunnelKey[]) out[k] = a[k] && m[k] ? m[k]! / a[k]! : null;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Giờ, kênh, kỷ luật từng người
// ---------------------------------------------------------------------------------------------------------------------------

export interface PersonMonth {
  hostHours: number;
  assistantHours: number;
  hostShifts: number;
  assistantShifts: number;
  /** Giờ theo kênh × vai: `channelKey|role` → giờ. */
  channelHours: Map<string, number>;
  /** Ca trễ / restart tính cho người này (xem `blamed`). */
  late: number;
}

const emptyPerson = (): PersonMonth => ({ hostHours: 0, assistantHours: 0, hostShifts: 0, assistantShifts: 0, channelHours: new Map(), late: 0 });

export type LateReasonMap = ReadonlyMap<string, readonly LateReason[]> | null;

/**
 * Ca này có tính trễ cho vai `role` không (0249): có lý do ⇒ chỉ đúng vai được chọn; chưa có lý do ⇒ ca
 * trước LATE_REASON_FROM (hoặc DB chưa chạy 0249) tính cả hai như cũ, ca sau đó không tính cho ai.
 */
function blamed(s: LiveSession, role: StaffRole, late: boolean, reasons: LateReasonMap | undefined): boolean {
  const r = reasons?.get(s.id);
  if (r) return r.includes(role === "host" ? "host" : "tro");
  return late && (!reasons || s.date < LATE_REASON_FROM);
}

/** Người đứng ĐẦU ca ở vai đó: room bật trễ là chuyện lúc vào ca, người nhận nửa sau không bị tính. */
function startsShift(s: LiveSession, role: StaffRole, talentId: string): boolean {
  const segs = segmentsOfRole(s, role);
  return segs.some((g) => g.talentId === talentId && g.fromMin === segs[0].fromMin);
}

/** Giờ theo vai của từng người trong tháng (qua staffSegments — đúng luật lương/giờ). `lateStarts`: sessionId → phút trễ (đã lọc ngưỡng). */
export function peopleMonth(sessions: readonly LiveSession[], month: string, lateStarts?: ReadonlyMap<string, number>, reasons?: LateReasonMap, troMarks?: ReadonlySet<string>): Map<string, PersonMonth> {
  const out = new Map<string, PersonMonth>();
  for (const s of sessions) {
    if (!doneIn(s, month)) continue;
    const hours = sessionHours(s);
    const ch = `${s.brandId}|${platformOf(s)}`;
    const late = (lateStarts?.get(s.id) ?? 0) > 0;
    const counted = new Set<string>();
    // "Trợ vào muộn" khai ở Giao ca (user 08/12): room có thể đúng giờ nhưng trợ chính tới muộn quá 5' ⇒ vẫn là một ca trễ của trợ.
    const lateTro = troMarks?.has(s.id) && (coHostLateMinutes(s) ?? 0) > TIME_TOLERANCE_MIN ? s.coHostId : undefined;
    for (const role of ["host", "co_host"] as StaffRole[]) {
      for (const p of roleShares(s, role)) {
        if (!p.talentId) continue;
        const o = out.get(p.talentId) ?? emptyPerson();
        const h = hours * p.share;
        if (role === "host") { o.hostHours += h; o.hostShifts += 1; } else { o.assistantHours += h; o.assistantShifts += 1; }
        const k = `${ch}|${role}`;
        o.channelHours.set(k, (o.channelHours.get(k) ?? 0) + h);
        if (!counted.has(p.talentId) && ((role === "co_host" && p.talentId === lateTro) || (blamed(s, role, late, reasons) && startsShift(s, role, p.talentId)))) {
          o.late += 1;
          counted.add(p.talentId);
        }
        out.set(p.talentId, o);
      }
    }
  }
  return out;
}

export const totalHours = (p: PersonMonth | undefined) => (p ? p.hostHours + p.assistantHours : 0);

// ---------------------------------------------------------------------------------------------------------------------------
// Tổng quan đội theo tháng
// ---------------------------------------------------------------------------------------------------------------------------

export interface TeamMonth {
  month: string;
  people: Map<string, PersonMonth>;
  hosts: number;
  assistants: number;
  hostHours: number;
  assistantHours: number;
  joined: string[];
  left: string[];
  late: number;
  /** Ca trễ từ LATE_REASON_FROM chưa chọn lý do. */
  lateNoReason: number;
  /** Kênh → số host đứng ≥ MIN_SHIFTS_MONTH ca. */
  bench: Map<string, number>;
}

export function teamMonths(sessions: readonly LiveSession[], months: readonly string[], lateStarts?: ReadonlyMap<string, number>, reasons?: LateReasonMap, troMarks?: ReadonlySet<string>): TeamMonth[] {
  // Người "mới" = chưa có ca nào TRƯỚC tháng đó (xét toàn bộ lịch sử đã nạp, không chỉ cửa sổ).
  const firstMonth = firstShiftMonths(sessions);
  // Tháng đầu tiên có dữ liệu: ai cũng "mới" ⇒ không tính vào/nghỉ (chưa biết). Tháng đầu cửa sổ so với tháng ngay trước nó.
  const dataStart = [...firstMonth.values()].sort()[0] ?? "";
  const out: TeamMonth[] = [];
  let prev: Map<string, PersonMonth> | null = months.length && months[0] > dataStart ? peopleMonth(sessions, shiftMonth(months[0], -1), lateStarts, reasons, troMarks) : null;
  for (const month of months) {
    const people = peopleMonth(sessions, month, lateStarts, reasons, troMarks);
    const bench = new Map<string, number>();
    const hostShifts = new Map<string, Map<string, number>>();
    let late = 0;
    let lateNoReason = 0;
    for (const s of sessions) {
      if (!doneIn(s, month)) continue;
      if ((lateStarts?.get(s.id) ?? 0) > 0) {
        late += 1;
        if (reasons && !reasons.has(s.id) && s.date >= LATE_REASON_FROM) lateNoReason += 1;
      }
      const ch = `${s.brandId}|${platformOf(s)}`;
      for (const p of roleShares(s, "host")) {
        const m = hostShifts.get(ch) ?? new Map<string, number>();
        m.set(p.talentId, (m.get(p.talentId) ?? 0) + 1);
        hostShifts.set(ch, m);
      }
    }
    for (const [ch, m] of hostShifts) bench.set(ch, [...m.values()].filter((n) => n >= MIN_SHIFTS_MONTH).length);
    const vals = [...people.values()];
    out.push({
      month,
      people,
      hosts: vals.filter((p) => p.hostShifts > 0).length,
      assistants: vals.filter((p) => p.assistantShifts > 0).length,
      hostHours: vals.reduce((a, p) => a + p.hostHours, 0),
      assistantHours: vals.reduce((a, p) => a + p.assistantHours, 0),
      joined: month > dataStart ? [...people.keys()].filter((id) => firstMonth.get(id) === month) : [],
      left: prev ? [...prev.keys()].filter((id) => !people.has(id)) : [],
      late,
      lateNoReason,
      bench
    });
    prev = people;
  }
  return out;
}

/** Tháng có ca hoàn thành đầu tiên của từng người (mọi vai). */
export function firstShiftMonths(sessions: readonly LiveSession[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of sessions) {
    if (s.status !== "Completed") continue;
    const m = s.date.slice(0, 7);
    for (const role of ["host", "co_host"] as StaffRole[])
      for (const p of roleShares(s, role)) if (p.talentId && (!out.has(p.talentId) || m < out.get(p.talentId)!)) out.set(p.talentId, m);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Danh sách "Cần xem" — luật rõ ràng, không xếp hạng
// ---------------------------------------------------------------------------------------------------------------------------

export type WatchTone = "warn" | "watch" | "good";
export type WatchKind = "perfBelow" | "perfAbove" | "rising" | "overload" | "swing" | "late" | "newcomer";

export interface WatchItem {
  talentId: string;
  kind: WatchKind;
  tone: WatchTone;
  channelKey?: string;
  /** Số để hiện: chỉ số / giờ / số ca trễ tuỳ loại. */
  pooled?: PooledIndex;
  series?: (IndexCell | null)[];
  hours?: number;
  prevHours?: number;
  late?: number;
  monthNo?: number;
}

/** Chuỗi chỉ số theo tháng của một host trong một kênh. */
export function seriesOf(byMonth: Map<string, RatioPoint[]> | undefined, months: readonly string[]): (IndexCell | null)[] {
  return months.map((m) => {
    const list = byMonth?.get(m);
    if (!list?.length) return null;
    const p = poolIndex(list, 1)!;
    return { value: p.value, shifts: list.length };
  });
}

export function watchList(input: {
  months: readonly string[]; // cửa sổ dài (vd. 6 tháng), tháng cuối = tháng đang review
  points: Map<string, Map<string, RatioPoint[]>>;
  team: TeamMonth[]; // cùng `months`
  firstMonth: Map<string, string>;
  poolMonths?: number; // số tháng gộp để kết luận hiệu suất (mặc định 3)
}): WatchItem[] {
  const { months, points, team, firstMonth } = input;
  const month = months[months.length - 1];
  const pool = months.slice(-(input.poolMonths ?? 3));
  const cur = team[team.length - 1]?.people ?? new Map<string, PersonMonth>();
  const prev = team.length > 1 ? team[team.length - 2].people : new Map<string, PersonMonth>();
  const out: WatchItem[] = [];
  for (const [k, byMonth] of points) {
    const [talentId, ...rest] = k.split("|");
    const channelKey = rest.join("|");
    if (!byMonth.has(month)) continue; // chỉ người còn đứng kênh đó tháng này
    const list = pool.flatMap((m) => byMonth.get(m) ?? []);
    const p = poolIndex(list);
    const series = seriesOf(byMonth, months);
    if (p?.verdict === "below") out.push({ talentId, kind: "perfBelow", tone: "warn", channelKey, pooled: p, series });
    else if (p?.verdict === "above") out.push({ talentId, kind: "perfAbove", tone: "good", channelKey, pooled: p, series });
    else {
      // Tăng đều 3 tháng gần nhất, mỗi tháng đủ ca, tháng cuối trên 1 ⇒ ghi nhận.
      const last3 = series.slice(-3);
      if (last3.every((c) => c && c.shifts >= MIN_SHIFTS_MONTH) && last3[0]!.value < last3[1]!.value && last3[1]!.value < last3[2]!.value && last3[2]!.value > 1)
        out.push({ talentId, kind: "rising", tone: "good", channelKey, series });
    }
  }
  for (const [talentId, p] of cur) {
    const h = totalHours(p), ph = totalHours(prev.get(talentId));
    if (h > OVERLOAD_HOURS) out.push({ talentId, kind: "overload", tone: "warn", hours: h, prevHours: ph });
    else if (ph >= 20 && Math.abs(h - ph) / ph > HOURS_SWING) out.push({ talentId, kind: "swing", tone: "watch", hours: h, prevHours: ph });
    if (p.late >= LATE_WATCH) out.push({ talentId, kind: "late", tone: "warn", late: p.late });
    const fm = firstMonth.get(talentId);
    if (fm) {
      const no = months.indexOf(month) - months.indexOf(fm) + 1;
      if (months.includes(fm) && no >= 1 && no <= NEWCOMER_MONTHS) out.push({ talentId, kind: "newcomer", tone: "watch", monthNo: no, hours: h });
    }
  }
  const order: Record<WatchTone, number> = { warn: 0, watch: 1, good: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Ca nên xem lại
// ---------------------------------------------------------------------------------------------------------------------------

export interface ReviewShift {
  session: LiveSession;
  channelKey: string;
  ratio: number;
}

/** Tháng gần nhất (trong `months`, mới → cũ) có ≥ 3 ca host: tối đa 3 ca kém nhất + 3 ca tốt nhất so mức của ca cùng khung, cùng loại ngày. */
export function reviewShifts(points: Map<string, Map<string, RatioPoint[]>>, talentId: string, months: readonly string[]): { month: string; worst: ReviewShift[]; best: ReviewShift[] } | null {
  for (const month of [...months].reverse()) {
    const all: ReviewShift[] = [];
    for (const [k, byMonth] of points) {
      if (!k.startsWith(`${talentId}|`)) continue;
      for (const p of byMonth.get(month) ?? []) all.push({ session: p.s, channelKey: k.slice(talentId.length + 1), ratio: p.ratio });
    }
    if (all.length < 3) continue;
    const sorted = all.sort((a, b) => a.ratio - b.ratio);
    const n = Math.min(3, Math.floor(sorted.length / 2));
    return { month, worst: sorted.slice(0, n), best: sorted.slice(-n).reverse() };
  }
  return null;
}
