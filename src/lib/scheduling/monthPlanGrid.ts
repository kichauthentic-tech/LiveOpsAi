// Kế Hoạch Tháng — phần thuần cho lưới ngày × ca (giai đoạn A, 0090). Không gọi DB.
import { BrandMonthPlan, BrandMonthPlanSlot, LiveSession, PlanGroupTargets, ShiftSlot } from "../../types";
import type { CampDayBucket } from "../campaignDays";
import { sessionDurationHours } from "../pnl";
import { floorGroupAmounts, type CampFloors, type GroupAmounts } from "./campFloor";
import { dateTimeRangesOverlap } from "../dateUtils";
import { platformOf, type ReportPlatform } from "../reportPlatform";

export interface PlanDraftSlot {
  key: string; // khoá cục bộ cho React/diff — dòng đã có = id DB, dòng mới = "new-…"
  id?: string;
  date: string;
  startTime: string;
  endTime: string;
  targetGmv: number;
  note: string;
  slotId?: string;
  // Chỉ có khi ca đến từ engine gợi ý (giai đoạn B) — không lưu DB, chỉ để hiển thị/giải thích.
  expectedGmv?: number;
  reason?: string;
  highExpectation?: boolean;
}

let seq = 0;
export const newKey = () => `new-${Date.now()}-${seq++}`;

export const pad2 = (n: number) => `${n}`.padStart(2, "0");

export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${y}-${pad2(m)}-${pad2(i + 1)}`);
}

export function addHours(hhmm: string, h: number): string {
  const [hh, mm] = hhmm.split(":").map(Number);
  const total = Math.min(hh * 60 + mm + Math.round(h * 60), 23 * 60 + 59);
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

export const slotHours = (s: Pick<PlanDraftSlot, "startTime" | "endTime">) =>
  Math.max(sessionDurationHours(s.startTime, s.endTime), 0);

export const draftKeyOf = (s: Pick<PlanDraftSlot, "date" | "startTime" | "endTime">) => `${s.date}|${s.startTime}|${s.endTime}`;

export function draftsFromSaved(slots: BrandMonthPlanSlot[]): PlanDraftSlot[] {
  return slots.map((s) => ({ key: s.id, id: s.id, date: s.date, startTime: s.startTime, endTime: s.endTime, targetGmv: s.targetGmv, note: s.note, slotId: s.slotId, expectedGmv: s.expectedGmv > 0 ? s.expectedGmv : undefined }));
}

/**
 * Khung live tính bằng phút từ 0h ngày ca. Giờ đóng khung ≤ 06:00 và sớm hơn giờ mở = rạng sáng HÔM SAU (06/11, user: ca main campaign
 * live tới 00:30–01:00): 09:00–01:00 ⇒ 540..1500. Trước đó khung chỉ tới 23:59 nên engine không bao giờ gợi ý ca qua 0h, còn gõ
 * 00:30 vào ô giờ đóng thì mọi ca bị báo "ngoài khung". Cùng luật rạng sáng với `endsAfterMidnight`.
 */
export function windowBounds(plan: Pick<BrandMonthPlan, "liveWindowStart" | "liveWindowEnd">): { start: number; end: number } {
  const start = toMin(plan.liveWindowStart);
  const raw = toMin(plan.liveWindowEnd);
  return { start, end: raw < start && plan.liveWindowEnd <= "06:00" ? raw + 24 * 60 : raw };
}
/** Phút kết thúc của ca tính từ 0h ngày ca (ca qua 0h cộng 24h). */
export const slotEndMin = (s: Pick<PlanDraftSlot, "startTime" | "endTime">) => toMin(s.endTime) + (endsAfterMidnight(s) ? 24 * 60 : 0);
const fromMin = (m: number) => `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;

/** Nới khung live cho vừa mọi ca (dựng lưới từ ca đã nhập / lịch dán): mở sớm nhất, đóng muộn nhất — ca tới 00:30 thì khung đóng 00:30
 *  hôm sau (trước 06/11 ghi "23:59", nên engine vẫn không gợi ý được ca qua 0h của chính kênh đó). */
export function widenWindow(base: Pick<BrandMonthPlan, "liveWindowStart" | "liveWindowEnd">, slots: readonly Pick<PlanDraftSlot, "startTime" | "endTime">[]): Pick<BrandMonthPlan, "liveWindowStart" | "liveWindowEnd"> {
  const liveWindowStart = [base.liveWindowStart, ...slots.map((d) => d.startTime)].sort()[0];
  const end = Math.max(windowBounds({ liveWindowStart, liveWindowEnd: base.liveWindowEnd }).end, ...slots.map(slotEndMin));
  return { liveWindowStart, liveWindowEnd: fromMin(Math.min(end, 30 * 60)) };
}

/**
 * Tham số cho tháng CHƯA có kế hoạch, học từ lịch thật gần đây của kênh (06/11, user: "dựng cái lịch vô lý" — tháng mới lấy mặc định
 * 09:00–23:00 · 3 ca/ngày trong khi CROCS live 09:00–00:30 ngày Campaign, ~4,7 ca/ngày). Khung = giờ mở sớm nhất / đóng muộn nhất có ít
 * nhất `minUse` ca dùng; ca/ngày = nhiều nhất trong lịch; độ dài ca = trung vị (làm tròn 0,5h). Không đủ ca thì giữ `base`.
 */
export function settingsFromHistory<T extends Pick<BrandMonthPlan, "liveWindowStart" | "liveWindowEnd" | "maxSlotsPerDay" | "defaultSlotHours">>(base: T, sessions: readonly Pick<PlanDraftSlot, "date" | "startTime" | "endTime">[], minUse = 3): T {
  if (sessions.length < 10) return base;
  const count = <K>(xs: K[]) => { const m = new Map<K, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };
  const starts = [...count(sessions.map((s) => s.startTime))].filter(([, n]) => n >= minUse).map(([t]) => t).sort();
  const ends = [...count(sessions.map(slotEndMin))].filter(([, n]) => n >= minUse).map(([m]) => m).sort((a, b) => a - b);
  const perDay = count(sessions.map((s) => s.date));
  const lens = sessions.map(slotHours).filter((h) => h > 0).sort((a, b) => a - b);
  const med = lens[Math.floor(lens.length / 2)] ?? base.defaultSlotHours;
  return {
    ...base,
    liveWindowStart: starts[0] ?? base.liveWindowStart,
    liveWindowEnd: ends.length ? fromMin(Math.min(ends[ends.length - 1], 30 * 60)) : base.liveWindowEnd,
    maxSlotsPerDay: Math.min(8, Math.max(base.maxSlotsPerDay, ...perDay.values())),
    defaultSlotHours: Math.max(1, Math.round(med * 2) / 2)
  };
}

// Ca mới cho 1 ngày: nối sau ca cuối của ngày (hoặc đầu khung giờ), dài = mặc định, không vượt cuối khung (khung qua 0h thì ca mới
// được vắt sang hôm sau). Sau ca cuối không đủ một ca trọn (audit 27/10: ngày chỉ có ca 19–22 ⇒ "+ ca" ra ca 1 giờ 22–23) thì lấp
// khoảng trống ĐỦ dài đầu tiên trong khung; không có thì mới cắt ngắn như cũ.
// Trả null nếu đã đủ số ca tối đa hoặc hết chỗ trong khung.
export function nextSlotForDay(day: string, drafts: PlanDraftSlot[], plan: Pick<BrandMonthPlan, "defaultSlotHours" | "liveWindowStart" | "liveWindowEnd" | "maxSlotsPerDay">): PlanDraftSlot | null {
  const sameDay = drafts.filter((d) => d.date === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
  if (sameDay.length >= plan.maxSlotsPerDay) return null;
  const w = windowBounds(plan);
  const len = Math.round(plan.defaultSlotHours * 60);
  const make = (a: number, b: number): PlanDraftSlot => ({ key: newKey(), date: day, startTime: fromMin(a), endTime: fromMin(b), targetGmv: 0, note: "" });
  const last = sameDay.at(-1);
  const after = last ? slotEndMin(last) : w.start;
  if (len > 0 && after + len <= w.end) return make(after, after + len);
  // Khoảng trống đủ một ca trọn, từ đầu khung giờ.
  let cursor = w.start;
  for (const s of sameDay) {
    if (len > 0 && toMin(s.startTime) >= cursor + len) return make(cursor, cursor + len);
    cursor = Math.max(cursor, slotEndMin(s));
  }
  if (after >= w.end) return null;
  return make(after, Math.min(after + len, w.end));
}

// Dựng lưới từ CA ĐÃ NHẬP (live_sessions nạp từ file/tạo tay trước khi có kế hoạch — 07/10: lịch T10 của 6 kênh). Mỗi ca chưa huỷ
// thành một ca kế hoạch theo (ngày, giờ bắt đầu, giờ kết thúc); khoá trùng (hai ca nhập hệt nhau) chỉ lấy một. Target ca = target đã
// ghi trên ca thật nếu có (file lịch có cột target), không thì 0 — để ops nhập target tháng rồi "Chia target". Ca đã có trong lưới giữ
// nguyên (id, target); `base` mặc định là lưới hiện tại, truyền [] để dựng lại từ đầu.
export function draftsFromSessions(
  sessions: Pick<LiveSession, "date" | "startTime" | "endTime" | "status" | "targetGmv">[],
  base: PlanDraftSlot[]
): { next: PlanDraftSlot[]; added: number; duplicates: number } {
  const have = new Set(base.map(draftKeyOf));
  const added: PlanDraftSlot[] = [];
  let duplicates = 0;
  const ordered = [...sessions].filter((x) => x.status !== "Cancelled").sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  for (const x of ordered) {
    const slot = { date: x.date, startTime: x.startTime.slice(0, 5), endTime: x.endTime.slice(0, 5) };
    const k = draftKeyOf(slot);
    if (have.has(k)) {
      duplicates++;
      continue;
    }
    have.add(k);
    added.push({ key: newKey(), ...slot, targetGmv: Math.max(0, Math.round(x.targetGmv || 0)), note: "" });
  }
  const next = [...base, ...added].sort((a, b) => draftKeyOf(a).localeCompare(draftKeyOf(b)));
  return { next, added: added.length, duplicates };
}

// Chia target tổng xuống từng ca theo trọng số — một công thức duy nhất cho cả lưới ops tự vẽ lẫn lưới
// engine gợi ý. Ca cuối nhận phần dư làm tròn. Trọng số từ 2026-09-28 (user chốt): giờ × GMV/giờ loại
// ngày × chỉ số khung giờ / vị trí ngày camp (`targetWeights`, slotInsights.ts) khi brand đủ 2 tháng
// lịch sử; chưa đủ thì dự báo engine; không có gì thì theo giờ. `forecasts` (dự báo engine) chỉ để
// ghi `expectedGmv` — cột "dự báo" và cờ "target cao" của từng ca vẫn là của engine.
export function allocateDraftTargets(drafts: PlanDraftSlot[], targetTotal: number, weights: number[], forecasts: number[] = weights, groups?: GroupTargetSpec): PlanDraftSlot[] {
  const w = weights.some((x) => x > 0) ? weights : drafts.map(slotHours);
  if (groups && drafts.length > 0) return allocateByGroup(drafts, targetTotal, w, forecasts, groups);
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0 || targetTotal <= 0) return drafts.map((d) => ({ ...d, targetGmv: 0 }));
  let assigned = 0;
  return drafts.map((d, i) => {
    const t = i === drafts.length - 1 ? Math.round(targetTotal - assigned) : Math.round((targetTotal * w[i]) / sum);
    assigned += t;
    return { ...d, targetGmv: t, expectedGmv: forecasts[i] > 0 ? Math.round(forecasts[i]) : d.expectedGmv };
  });
}

// ---------------------------------------------------------------------------
// Target theo nhóm ngày (0161, 09/10): ops chốt trước target D-Day / Mid-Month / Pay Day / ngày thường, rồi chia từng nhóm
// xuống ca theo trọng số của engine. Nhóm KHÔNG nhập chia chung phần còn lại của target tháng (tháng − tổng các nhóm đã nhập).
// ---------------------------------------------------------------------------

export const GROUP_BUCKETS: CampDayBucket[] = ["dday", "midmonth", "payday", "daily"];
export const GROUP_LABEL: Record<CampDayBucket, string> = { dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day", daily: "Daily" };

export interface GroupTargetSpec {
  /** Loại ngày của ca — nhớ truyền khung camp nhập tay của tháng (resolveCampBucketType(d, campRanges)). */
  bucketOf: (date: string) => CampDayBucket;
  targets: PlanGroupTargets;
  /** Sàn target/giờ ngày camp (lần ngày thường), áp cho các nhóm KHÔNG nhập tay khi chia phần còn lại (floorGroupAmounts). */
  floors?: CampFloors;
}

export const sumGroupTargets = (g: PlanGroupTargets | undefined): number => GROUP_BUCKETS.reduce((a, b) => a + Math.max(0, g?.[b] ?? 0), 0);

/** Chia `amount` cho các ca theo trọng số; ca có trọng số lớn nhất nhận phần dư làm tròn nên tổng khớp từng đồng. */
function splitPool(amount: number, idx: number[], w: number[], hoursOf: (i: number) => number): Map<number, number> {
  const out = new Map<number, number>();
  if (idx.length === 0 || amount <= 0) return out;
  let weights = idx.map((i) => w[i]);
  if (!(weights.reduce((a, b) => a + b, 0) > 0)) weights = idx.map(hoursOf);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) weights = idx.map(() => 1);
  const total = weights.reduce((a, b) => a + b, 0);
  let assigned = 0;
  let big = 0;
  idx.forEach((i, k) => {
    const v = Math.round((amount * weights[k]) / total);
    out.set(i, v);
    assigned += v;
    if (weights[k] > weights[big]) big = k;
  });
  out.set(idx[big], (out.get(idx[big]) ?? 0) + Math.round(amount - assigned));
  return out;
}

// Tỷ lệ chia target tháng CỐ ĐỊNH cho mọi brand/mọi sàn (user chốt 01/12): tháng bình thường có đúng 3 ngày mỗi loại camp
// (D-Day, Mid-Month, Pay Day) thì chia 21/16/18/45%. Camp nhiều/ít ngày hơn 3 (khung camp nhập tay) thì % của loại đó tăng/giảm
// theo số ngày (÷3 × %), Daily nhận phần còn lại. Chỉ chia các nhóm thật sự có ca trong lưới (chuẩn hoá lại về 100%).
export const FIXED_GROUP_SHARE: Record<CampDayBucket, number> = { dday: 21, midmonth: 16, payday: 18, daily: 45 };
export const CAMP_BASE_DAYS = 3;

const monthDatesOf = (anyDate: string): string[] => {
  const [y, m] = anyDate.split("-").map(Number);
  if (!y || !m) return [];
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${anyDate.slice(0, 7)}-${String(i + 1).padStart(2, "0")}`);
};

/** % (0–100) mỗi nhóm theo số ngày camp của tháng chứa `anyDate`; chỉ trả về nhóm trong `present`, cộng lại = 100. */
export function groupShares(anyDate: string, bucketOf: (date: string) => CampDayBucket, present: Set<CampDayBucket>): Partial<Record<CampDayBucket, number>> {
  const dates = monthDatesOf(anyDate);
  const raw: Record<CampDayBucket, number> = { dday: 0, midmonth: 0, payday: 0, daily: 0 };
  let campSum = 0;
  for (const b of ["dday", "midmonth", "payday"] as CampDayBucket[]) {
    const days = dates.filter((d) => bucketOf(d) === b).length;
    raw[b] = (FIXED_GROUP_SHARE[b] * days) / CAMP_BASE_DAYS;
    campSum += raw[b];
  }
  raw.daily = Math.max(0, 100 - campSum);
  const keys = GROUP_BUCKETS.filter((b) => present.has(b));
  const total = keys.reduce((a, b) => a + raw[b], 0);
  const out: Partial<Record<CampDayBucket, number>> = {};
  if (!(total > 0)) {
    keys.forEach((b) => (out[b] = 100 / keys.length));
    return out;
  }
  keys.forEach((b) => (out[b] = (raw[b] * 100) / total));
  return out;
}

function allocateByGroup(drafts: PlanDraftSlot[], targetTotal: number, w: number[], forecasts: number[], groups: GroupTargetSpec): PlanDraftSlot[] {
  const bucket = drafts.map((d) => groups.bucketOf(d.date));
  const pools = new Map<CampDayBucket, number[]>();
  bucket.forEach((b, i) => pools.set(b, [...(pools.get(b) ?? []), i]));
  const given = (b: CampDayBucket) => Math.max(0, groups.targets[b] ?? 0);
  const rest = pools.size > 0 ? [...pools.keys()].filter((b) => given(b) <= 0) : [];
  const out = new Array<number>(drafts.length).fill(0);
  const hoursOf = (i: number) => slotHours(drafts[i]);
  for (const [b, idx] of pools) {
    if (given(b) <= 0) continue;
    for (const [i, v] of splitPool(given(b), idx, w, hoursOf)) out[i] = v;
  }
  // Phần còn lại của target tháng chia cho các nhóm không nhập theo % cố định (FIXED_GROUP_SHARE, tăng/giảm theo số ngày camp),
  // trong từng nhóm chia xuống ca theo trọng số engine. Nhóm đã nhập chưa có ca thì phần của nó không chia đi đâu (báo ở UI).
  const remain = Math.max(0, targetTotal - sumGroupTargets(groups.targets));
  const shares = groupShares(drafts[0].date, groups.bucketOf, new Set(rest));
  const shareSum = rest.reduce((a, b) => a + (shares[b] ?? 0), 0);
  // Chia % cố định không nhìn giờ nên camp có thể ra thấp hơn ngày thường mỗi giờ ⇒ nâng lên sàn (02/12). Chỉ các nhóm đang chia
  // chung phần còn lại và chỉ khi Daily cũng nằm trong đó: nhóm ops đã nhập tay là con số họ chốt, không đụng; Daily nhập tay
  // thì không có hồ để lấy phần bù.
  let amounts: GroupAmounts = {};
  for (const b of rest) amounts[b] = shareSum > 0 ? Math.round((remain * (shares[b] ?? 0)) / shareSum) : 0;
  if (groups.floors) {
    const hours: GroupAmounts = {};
    for (const b of rest) hours[b] = (pools.get(b) ?? []).reduce((a, i) => a + hoursOf(i), 0);
    amounts = floorGroupAmounts(amounts, hours, groups.floors);
  }
  let assigned = 0;
  let lastIdx: number[] = [];
  for (const b of rest) {
    const idx = pools.get(b) ?? [];
    const amount = Math.round(amounts[b] ?? 0);
    assigned += amount;
    lastIdx = idx;
    for (const [i, v] of splitPool(amount, idx, w, hoursOf)) out[i] = v;
  }
  // Phần dư làm tròn dồn vào nhóm cuối để tổng khớp từng đồng.
  const diff = Math.round(remain - assigned);
  if (rest.length > 0 && diff !== 0 && lastIdx.length > 0) {
    const k = lastIdx.reduce((best, i) => (w[i] > w[best] ? i : best), lastIdx[0]);
    out[k] += diff;
  }
  return drafts.map((d, i) => ({ ...d, targetGmv: out[i], expectedGmv: forecasts[i] > 0 ? Math.round(forecasts[i]) : d.expectedGmv }));
}

export interface GroupBreakdownRow {
  bucket: CampDayBucket;
  slots: number;
  hours: number;
  /** Tổng target các ca của nhóm đang có trong lưới. */
  slotTarget: number;
  /** Target nhóm ops đã nhập (undefined = không nhập). */
  given?: number;
  /** Nhóm đã nhập target nhưng lưới chưa có ca nào của nhóm ⇒ phần này chưa được chia đi đâu. */
  orphaned: boolean;
}

export function groupBreakdown(drafts: PlanDraftSlot[], bucketOf: (date: string) => CampDayBucket, targets: PlanGroupTargets): GroupBreakdownRow[] {
  return GROUP_BUCKETS.map((b) => {
    const xs = drafts.filter((d) => bucketOf(d.date) === b);
    const given = (targets[b] ?? 0) > 0 ? targets[b] : undefined;
    return { bucket: b, slots: xs.length, hours: xs.reduce((a, d) => a + slotHours(d), 0), slotTarget: xs.reduce((a, d) => a + d.targetGmv, 0), given, orphaned: given !== undefined && xs.length === 0 };
  });
}

export interface PlanTotals {
  slots: number;
  days: number;
  hours: number;
  target: number;
}

export function totalsOf(drafts: PlanDraftSlot[]): PlanTotals {
  return {
    slots: drafts.length,
    days: new Set(drafts.map((d) => d.date)).size,
    hours: drafts.reduce((a, d) => a + slotHours(d), 0),
    target: drafts.reduce((a, d) => a + d.targetGmv, 0)
  };
}

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** Ca kết thúc SAU nửa đêm (21:00–00:30, 22:03–00:03): giờ kết thúc nhỏ hơn giờ bắt đầu và rơi vào rạng sáng. Giờ kết thúc
 *  sớm hơn giờ bắt đầu mà KHÔNG rạng sáng (11:00–09:00) vẫn là nhập ngược. */
export const endsAfterMidnight = (s: Pick<PlanDraftSlot, "startTime" | "endTime">) => s.endTime < s.startTime && s.endTime <= "06:00";

// Lỗi chặn lưu: giờ kết thúc ≤ bắt đầu (trừ ca qua nửa đêm), ngoài khung, trùng/chồng giờ trong ngày, quá số ca/ngày.
export function validateDrafts(drafts: PlanDraftSlot[], plan: Pick<BrandMonthPlan, "liveWindowStart" | "liveWindowEnd" | "maxSlotsPerDay">): string[] {
  const errors: string[] = [];
  const byDay = new Map<string, PlanDraftSlot[]>();
  for (const d of drafts) {
    const overnight = endsAfterMidnight(d);
    if (d.endTime <= d.startTime && !overnight) errors.push(`${d.date}: ca ${d.startTime}-${d.endTime} kết thúc trước khi bắt đầu`);
    // Khung đóng trong ngày mà ca qua 0h: chỉ giờ BẮT ĐẦU phải nằm trong khung (như trước 06/11). Khung qua 0h: cả giờ kết thúc.
    const w = windowBounds(plan);
    const st = toMin(d.startTime);
    const out = st < w.start || (overnight && w.end <= 24 * 60 ? st >= w.end : slotEndMin(d) > w.end);
    if (out) errors.push(`${d.date}: ca ${d.startTime}-${d.endTime} ngoài khung ${plan.liveWindowStart}-${plan.liveWindowEnd}${w.end > 24 * 60 ? " hôm sau" : ""}`);
    const list = byDay.get(d.date) ?? [];
    list.push(d);
    byDay.set(d.date, list);
  }
  for (const [day, list] of byDay) {
    if (list.length > plan.maxSlotsPerDay) errors.push(`${day}: ${list.length} ca, vượt tối đa ${plan.maxSlotsPerDay}`);
    const sorted = [...list].sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const prevEnd = slotEndMin(prev);
      if (toMin(sorted[i].startTime) < prevEnd) errors.push(`${day}: ca ${sorted[i].startTime} chồng giờ với ca ${prev.startTime}-${prev.endTime}`);
    }
  }
  return errors;
}

// Đổ kết quả engine vào lưới: ca cố định (ops đặt tay, engine giữ nguyên) khớp theo ngày|giờ với
// draft đang có để giữ id/slotId; ca mới sinh key mới.
export function draftsFromSuggestion(
  current: PlanDraftSlot[],
  suggested: { date: string; startTime: string; endTime: string; targetGmv: number; expectedGmv: number; reason: string; highExpectation: boolean }[]
): PlanDraftSlot[] {
  const byKey = new Map(current.map((d) => [draftKeyOf(d), d]));
  return suggested.map((s) => {
    const cur = byKey.get(draftKeyOf(s));
    return {
      key: cur?.key ?? newKey(),
      id: cur?.id,
      slotId: cur?.slotId,
      note: cur?.note ?? "",
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      targetGmv: s.targetGmv,
      expectedGmv: s.expectedGmv,
      reason: s.reason,
      highExpectation: s.highExpectation
    };
  });
}

// ---------------------------------------------------------------------------------------------------------
// Kiểm chéo với BRAND KHÁC (audit workflow 2026-10-04 #12). Kế hoạch lập riêng từng brand, chốt thì mọi ca gắn
// phòng mặc định của brand mà DB không kiểm phòng đó đang bị brand khác giữ, cũng không ai cộng nhu cầu cả
// agency so với số phòng/người. Hàm này chỉ ĐỀ XUẤT cảnh báo, không chặn — ops quyết.
// ---------------------------------------------------------------------------------------------------------

export interface CrossBrandClash {
  key: string; // PlanDraftSlot.key
  date: string;
  startTime: string;
  endTime: string;
  /** Ca của brand khác đang giữ đúng phòng mặc định của brand này trong khung giờ đó. */
  roomTakenBy?: string;
  /** Số ca chạy CÙNG LÚC toàn agency nếu thêm ca này (gồm chính nó). */
  concurrent: number;
}

export function crossBrandCheck(
  drafts: PlanDraftSlot[],
  opts: { brandId: string; platform: ReportPlatform; studioId?: string; sessions: LiveSession[]; shiftSlots: ShiftSlot[]; today: string }
): { clashes: CrossBrandClash[]; peak: CrossBrandClash | null } {
  // Ca chưa huỷ của KÊNH khác + ca chờ đăng ký còn mở của kênh khác (ca chờ đã gắn ca thật thì ca thật đại diện). Kênh khác gồm cả
  // chính brand này ở sàn kia (audit 27/10: VERA TikTok và VERA Shopee live cùng giờ — người và phòng là vật lý, không theo sàn).
  const otherChannel = (x: { brandId?: string; platform?: string | null }) => x.brandId !== opts.brandId || platformOf(x) !== opts.platform;
  const tag = (x: { brandId?: string; brandName?: string; platform?: string | null }) =>
    x.brandId === opts.brandId ? `${x.brandName ?? ""} ${platformOf(x)}` : x.brandName ?? "";
  const others: { label: string; studioId?: string; date: string; startTime: string; endTime: string }[] = [
    ...opts.sessions
      .filter((s) => otherChannel(s) && s.status !== "Cancelled" && s.date >= opts.today)
      .map((s) => ({ label: `${tag(s)} ${s.startTime}–${s.endTime}`, studioId: s.studioId, date: s.date, startTime: s.startTime, endTime: s.endTime })),
    ...opts.shiftSlots
      .filter((sl) => otherChannel(sl) && sl.status === "open" && !sl.sessionId && sl.date >= opts.today)
      .map((sl) => ({ label: `${tag(sl)} ${sl.startTime}–${sl.endTime} (chờ đăng ký)`, studioId: sl.studioId, date: sl.date, startTime: sl.startTime, endTime: sl.endTime }))
  ];
  const clashes: CrossBrandClash[] = [];
  let peak: CrossBrandClash | null = null;
  for (const d of drafts) {
    if (d.date < opts.today) continue;
    const overlapping = others.filter((o) => dateTimeRangesOverlap(o, d));
    const room = opts.studioId ? overlapping.find((o) => o.studioId === opts.studioId) : undefined;
    const c: CrossBrandClash = { key: d.key, date: d.date, startTime: d.startTime, endTime: d.endTime, roomTakenBy: room?.label, concurrent: overlapping.length + 1 };
    if (room) clashes.push(c);
    if (!peak || c.concurrent > peak.concurrent) peak = c;
  }
  return { clashes, peak };
}
