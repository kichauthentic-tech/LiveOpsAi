// Kế Hoạch Tháng — engine gợi ý phân bổ ca (giai đoạn B, thiết kế ở docs/WORKSPACE_HISTORY.md, mục Kế Hoạch Tháng).
// THUẦN: vào là lịch sử ca đã đối soát + ràng buộc, ra là danh sách ca kèm dự báo + lý do. Không DB,
// không import.meta.env — chạy được trong unit test.
//
// Lớp 1 — tín hiệu: ma trận thứ-trong-tuần × khối giờ, mỗi ca rải giờ/GMV/người xem/đơn vào các khối
//   nó phủ (đều theo phút). Trọng số thời gian giảm mũ theo tháng; winsorize GMV/giờ theo p95; ô ít
//   quan sát kéo về trung bình brand (shrinkage). Lợi suất giảm dần theo thứ tự ca trong ngày học từ
//   lịch sử. Hệ số camp học từ lịch sử (D-Day/Mid/Pay so với ngày thường).
// Lớp 3 — tối ưu ràng buộc: tham lam theo điểm biên (marginal), ứng viên = mọi (ngày, giờ bắt đầu)
//   trong khung; ràng buộc cứng: Σ giờ = cam kết, khung giờ, tối đa ca/ngày, không chồng, ngày cấm;
//   mềm: tỷ trọng khung camp theo tab 05, rải đều tuần, thưởng khung neo lặp lại (đều đặn).
// Lớp 4 — giải thích: lý do từng ca, đường cong biên, khả thi target, độ tin cậy.
import { channelPlatform, type SchedulePlatform } from "../reportPlatform";
import { LiveSession } from "../../types";
import { CampDayBucket, CampOverrides, DDAY_POSITION_LABEL, ddayPosition, resolveCampBucketType, campNames } from "../campaignDays";
import { DEFAULT_ENGINE_PARAMS, EngineParams } from "./engineParams";
import { sessionDurationHours } from "../pnl";
import { windowBounds } from "./monthPlanGrid";
import { assertOnePlatform } from "../platforms/perf";

import { fmtFixed, fmtVndShort, fmtVndFull } from "../format";
import { dataSourceTier } from "../dataSource";
import { FRAME_BANDS, FrameEffects, frameBandOf, frameProven, learnFrameEffects } from "./frameEffects";
export const BLOCK_HOURS = 2; // khối giờ 2h → 12 khối/ngày
const MIN_CELL_MINUTES = 30; // ca phủ ô ít hơn chừng này phút thì không tính vào số ca của ô
// Các hằng số học/xếp nằm ở engineParams.ts (admin vặn được trong AI Training Center).

export interface HistoryCell {
  weekday: number; // 0=CN; -1 = ô gộp mọi thứ (`blockCells`)
  block: number; // 0..11
  hours: number; // giờ có trọng số
  gmv: number; // GMV có trọng số
  views: number;
  orders: number;
  n: number; // số ca chạm ô (không trọng số)
  gmvPerHour: number; // đã shrink
  rawGmvPerHour: number;
  viewsPerHour: number;
  conversion: number; // đơn / người xem
  tag: "strong" | "traffic_low_cvr" | "weak" | "thin"; // nhãn giải thích
}

export type CalendarEventKind = "holiday" | "mega_sale" | "event";
export interface CalendarEvent {
  date: string;
  kind: CalendarEventKind;
  label: string;
}
export interface DateRange {
  start: string;
  end: string;
  label?: string;
}

export interface HistorySummary {
  /** Sàn của kênh — chọn lịch Campaign khi chấm ngày. */
  platform: SchedulePlatform;
  sessions: number;
  months: number;
  firstDate?: string;
  lastDate?: string;
  brandGmvPerHour: number;
  /** Mức nền ngày thường (đã chia hệ số camp/lễ/scheme) — mức mà ô thứ × khung giờ quy về; dùng cho ô thiếu dữ liệu. */
  baseGmvPerHour: number;
  campMultipliers: Record<CampDayBucket, number>;
  campLearned: Record<CampDayBucket, boolean>;
  /**
   * Hệ số ngày D-2 / D-1 / ngày đôi so với D-Day trung bình (04/12/2026, `allocUseDdayPos`) — `campMultipliers.dday` gộp cả đợt nên
   * tháng chỉ có một phần đợt (31/1 = D-2 của 2.2) bị chấm như ngày đôi. Toàn 1 khi tắt / chưa có lịch sử D-Day.
   */
  ddayPosMultipliers: number[];
  diminishing: number[]; // hệ số ca thứ 1, 2, 3… trong ngày
  // Giờ live/ngày (median) theo loại ngày, học từ lịch sử (≥ 3 ngày). Hệ số camp ở trên đo TRÊN
  // TOÀN BỘ số giờ này (CROCS: D-Day ~12h/ngày liên tục), nên trong khuôn giờ đó không áp lợi suất
  // giảm dần, và trần ca/ngày của ngày camp được nới cho đủ số giờ.
  campHoursPerDay: Record<CampDayBucket, number>;
  campHoursLearned: Record<CampDayBucket, boolean>;
  cells: HistoryCell[];
  /**
   * Ô theo KHUNG 2 GIỜ gộp mọi thứ trong tuần (06/11) — bộ xếp ca + `estimateSlots` chấm điểm bằng ô này, nhân hệ số loại ngày
   * (`campMultipliers`). Ô thứ × khung (`cells`) chỉ còn cho benchmark từng ca (opsSupport) và màn giải thích. Lý do: chấm theo thứ
   * làm CROCS T12 (270h) thứ 7 Daily chỉ còn 1 ca/ngày, trong khi backtest 5 kênh T7–T10 thứ × khung sai 28,1% vs chỉ khung 28,2%
   * và thứ hạng giữa các thứ đổi theo tháng (CROCS T4 ×0,75–1,92) — tín hiệu thứ là nhiễu.
   */
  blockCells: HistoryCell[];
  /**
   * Như `blockCells` nhưng CHỈ từ ngày Daily (06/11): ca ngày Daily chấm bằng ô này, khung Daily chưa từng live ⇒ 70% mức nền (như ô chưa
   * có lịch sử). VERA TikTok khối 16–18h chỉ có 5 ca, đều ngày Campaign, mà đứng đầu ô gộp ⇒ 20 ca 15–18 ngày Daily. Backtest 13
   * tháng-kênh: riêng Daily 30,6% = gộp 30,6% theo ca, đúng hơn 9/13 tháng. Rỗng (kênh chưa live ngày Daily) ⇒ dùng ô gộp.
   */
  dailyBlockCells: HistoryCell[];
  /**
   * Giờ BẮT ĐẦU đội hay dùng (06/11): tỷ trọng so với giờ hay dùng nhất, riêng ngày Daily / ngày Campaign. Chỉ để phá thế ngang điểm —
   * xem HABIT_BONUS. VERA TikTok ngày Campaign: ca 15–18 chỉ 5 ca (đều ngày D-Day lớn), so cùng ngày ×0,94, mà điểm khung chênh ±3% ⇒
   * bộ xếp ca vẫn ra 15–18 cho Pay Day.
   */
  startHabit: { daily: Record<number, number>; camp: Record<number, number> };
  /**
   * Hiệu suất khung giờ bắt đầu RIÊNG của kênh, so cùng ngày, tách ngày thường / ngày Campaign, có tự kiểm theo tháng (04/12/2026,
   * `frameByChannel`) — xem lib/scheduling/frameEffects.ts. Chỉ để XẾP HẠNG ca, không vào dự báo. Thiếu = lịch sử mượn / cũ.
   */
  frameEffects?: FrameEffects;
  enough: boolean;
  // Lớp 2 — học từ lịch sử nếu đủ ca (≥ 5), không thì 1.0 và chỉ ghi nhãn.
  eventMultipliers: Record<CalendarEventKind, number>;
  eventLearned: Record<CalendarEventKind, boolean>;
  schemeMultiplier: number; // ngày trùng chương trình khuyến mãi so với ngày không
  schemeLearned: boolean;
  /** Đ12 (2026-09-24) — lịch sử này KHÔNG phải của brand đang xem: hình dạng (ô thứ×giờ, hệ số
   *  camp/lễ/scheme, lợi suất giảm dần) mượn của toàn agency, còn MỨC (`brandGmvPerHour`) là con số
   *  ops tự nhập. Có mặt trường này = mọi con số dự báo đi kèm là GIẢ ĐỊNH, không phải học từ brand.
   *  Đọc kỹ: đừng dùng nó cho benchmark từng ca (opsSupport) — ở đó câu hỏi là "ca này so với chính
   *  brand này thế nào", mượn brand khác trả lời là trả lời sai câu hỏi. */
  borrowedFrom?: { sessions: number; brands: number; months: number; levelSource: string };
}

/** Truyền vào `buildHistory` thay cho một brandId cụ thể để gộp lịch sử MỌI brand. */
export const ALL_BRANDS = "*";

export interface HistoryContext {
  events?: CalendarEvent[]; // lịch sự kiện dùng chung (calendar_events)
  schemes?: DateRange[]; // chương trình khuyến mãi của brand (quá khứ lẫn tương lai)
  params?: EngineParams; // thiếu = mặc định
}

export interface SuggestConstraints {
  month: string; // "YYYY-MM"
  today: string;
  committedHours: number;
  targetGmv: number; // 0 = chưa có
  // "hours" (mặc định): xếp đủ committedHours. "target": xếp tới khi dự báo chạm targetGmv (hoặc hết
  // chỗ trong khung) — trả về số giờ cần; committedHours chỉ dùng để so trong ghi chú.
  mode?: "hours" | "target";
  camp?: CampOverrides; // khoảng ngày Campaign riêng của kế hoạch (trống = lịch Campaign cố định)
  liveWindowStart: string;
  liveWindowEnd: string;
  defaultSlotHours: number;
  maxSlotsPerDay: number;
  blackoutDates?: string[];
  fixedSlots?: { date: string; startTime: string; endTime: string }[]; // ca ops đã đặt tay, giữ nguyên
  events?: CalendarEvent[];
  schemes?: DateRange[];
  // Giai đoạn D: hệ số hiệu chỉnh theo ô "weekday|block" học từ kế hoạch vs thực tế các tháng trước.
  calibration?: Map<string, number>;
  // "max": tối đa GMV kỳ vọng (mặc định). "balanced": rải đều tuần/ngày, thưởng đều đặn mạnh, tối
  // đa 2 ca/ngày. "lean": ít ca dài hơn (ca = mặc định + 1h), dồn ngày đã có ca.
  strategy?: SuggestStrategy;
  params?: EngineParams; // thiếu = mặc định
}

export type SuggestStrategy = "max" | "balanced" | "lean";
export const STRATEGY_LABEL: Record<SuggestStrategy, string> = { max: "Tối đa GMV", balanced: "Cân bằng", lean: "Tiết kiệm" };

export interface SuggestedSlot {
  date: string;
  startTime: string;
  endTime: string;
  hours: number;
  expectedGmv: number;
  targetGmv: number;
  bucket: CampDayBucket;
  reason: string;
  highExpectation: boolean; // target > dự báo × 1.3
  fixed: boolean;
  dayLabel?: string; // ngày lễ / sự kiện / scheme trùng ngày (để lưới ghi nhãn)
}

export interface MarginalPoint {
  hours: number; // luỹ kế
  gmv: number; // luỹ kế
}

export interface SuggestResult {
  slots: SuggestedSlot[];
  totalHours: number;
  forecastGmv: number;
  marginal: MarginalPoint[];
  // Khả thi target: cần bao nhiêu giờ để dự báo đạt target (theo cùng thuật toán), null nếu không tới.
  hoursToHitTarget: number | null;
  targetGapGmv: number; // target − dự báo (dương = thiếu)
  confidence: "none" | "low" | "medium" | "high";
  notes: string[];
}

const pad2 = (n: number) => `${n}`.padStart(2, "0");
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
/** Giờ ảo kéo hệ số vị trí D-Day về 1 (2 ca 3h) và biên cắt — vị trí có ít ca không được lệch xa D-Day chung. */
const DDAY_POS_SHRINK_H = 6;
const DDAY_POS_MIN = 0.3;
const DDAY_POS_MAX = 2.5;
const ddayPosOf = (history: HistorySummary, bucket: CampDayBucket, date: string): number => {
  if (bucket !== "dday") return 1;
  const p = ddayPosition(date, history.platform);
  return p >= 0 ? history.ddayPosMultipliers?.[p] ?? 1 : 1;
};
/** Hệ số loại ngày của MỘT ngày: hệ số camp × vị trí trong đợt D-Day (ngày khác = 1). Mọi chỗ chấm ca dùng hàm này. */
const campFactor = (history: HistorySummary, bucket: CampDayBucket, date: string): number => history.campMultipliers[bucket] * ddayPosOf(history, bucket, date);
const ddayPosNote = (history: HistorySummary, bucket: CampDayBucket, date: string): string => {
  const f = ddayPosOf(history, bucket, date);
  return Math.abs(f - 1) < 0.005 ? "" : ` · ${DDAY_POSITION_LABEL[ddayPosition(date, history.platform)]} ×${fmtFixed(f, 2)}`;
};
const toHhmm = (min: number) => `${pad2(Math.floor(min / 60) % 24)}:${pad2(min % 60)}`;
const monthsBetween = (fromDate: string, toDate: string) => {
  const [y1, m1] = fromDate.split("-").map(Number);
  const [y2, m2] = toDate.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};
const weekdayOf = (date: string) => new Date(`${date}T00:00:00`).getDay();
const percentile = (xs: number[], p: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))));
  return s[i];
};

// ============ Lớp 1: lịch sử → ma trận ============
export function buildHistory(sessions: LiveSession[], brandId: string, asOf: string, ctx: HistoryContext = {}): HistorySummary {
  const P = ctx.params ?? DEFAULT_ENGINE_PARAMS;
  const eventKindOf = (date: string): CalendarEventKind | null => {
    const hit = (ctx.events ?? []).find((e) => e.date === date);
    return hit ? hit.kind : null;
  };
  const inScheme = (date: string) => (ctx.schemes ?? []).some((r) => date >= r.start && date <= r.end);
  const usable = sessions.filter(
    (s) =>
      (brandId === ALL_BRANDS || s.brandId === brandId) &&
      s.status === "Completed" &&
      dataSourceTier(s) === "reconciled" &&
      s.actualGmv > 0 &&
      sessionDurationHours(s.startTime, s.endTime) > 0
  );
  // Lịch sử của một brand là lịch sử của MỘT kênh: GMV/giờ hai sàn khác bản chất (07/10). Màn gọi phải lọc sàn trước.
  assertOnePlatform(usable, "buildHistory");
  const platform = channelPlatform(usable.length ? usable : sessions.filter((s) => brandId === ALL_BRANDS || s.brandId === brandId));
  const empty: HistorySummary = {
    platform,
    sessions: usable.length,
    months: 0,
    brandGmvPerHour: 0,
    baseGmvPerHour: 0,
    campMultipliers: { daily: 1, dday: 1, midmonth: 1, payday: 1 },
    campLearned: { daily: false, dday: false, midmonth: false, payday: false },
    ddayPosMultipliers: [1, 1, 1],
    diminishing: [1, 0.85, 0.7, 0.6],
    campHoursPerDay: { daily: 0, dday: 0, midmonth: 0, payday: 0 },
    campHoursLearned: { daily: false, dday: false, midmonth: false, payday: false },
    cells: [],
    blockCells: [],
    dailyBlockCells: [],
    startHabit: { daily: {}, camp: {} },
    enough: false,
    eventMultipliers: { holiday: 1, mega_sale: 1, event: 1 },
    eventLearned: { holiday: false, mega_sale: false, event: false },
    schemeMultiplier: 1,
    schemeLearned: false
  };
  if (usable.length === 0) return empty;

  const dates = usable.map((s) => s.date).sort();
  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];
  const months = new Set(usable.map((s) => s.date.slice(0, 7))).size;

  // GMV/giờ từng ca, winsorize p95 để 1 ca viral không kéo cả ô.
  const perHour = usable.map((s) => s.actualGmv / sessionDurationHours(s.startTime, s.endTime));
  const cap = percentile(perHour, P.winsorizePct);
  const weightOf = (s: LiveSession) => Math.exp(-P.recencyLambda * Math.max(0, monthsBetween(s.date.slice(0, 7), asOf.slice(0, 7))));

  // Rải từng ca vào ô thứ × khối theo phút phủ.
  const acc = new Map<string, { hours: number; gmv: number; views: number; orders: number; n: Set<string> }>();
  let totalW = 0;
  let totalGmvW = 0;
  const bucketAcc: Record<CampDayBucket, { h: number; g: number; n: number }> = {
    daily: { h: 0, g: 0, n: 0 }, dday: { h: 0, g: 0, n: 0 }, midmonth: { h: 0, g: 0, n: 0 }, payday: { h: 0, g: 0, n: 0 }
  };
  const ddayPosAcc = [0, 1, 2].map(() => ({ h: 0, g: 0 }));
  const byDate = new Map<string, LiveSession[]>();
  const eventAcc: Record<CalendarEventKind, { h: number; g: number; n: number }> = { holiday: { h: 0, g: 0, n: 0 }, mega_sale: { h: 0, g: 0, n: 0 }, event: { h: 0, g: 0, n: 0 } };
  const plainAcc = { h: 0, g: 0 };
  const schemeAcc = { h: 0, g: 0, n: 0 };
  const noSchemeAcc = { h: 0, g: 0 };
  for (const s of usable) {
    const hours = sessionDurationHours(s.startTime, s.endTime);
    const gph = Math.min(s.actualGmv / hours, cap);
    const gmvCapped = gph * hours;
    const w = weightOf(s);
    totalW += hours * w;
    totalGmvW += gmvCapped * w;
    const b = resolveCampBucketType(s.date, platform);
    bucketAcc[b].h += hours * w;
    bucketAcc[b].g += gmvCapped * w;
    bucketAcc[b].n += 1;
    const dp = b === "dday" ? ddayPosition(s.date, platform) : -1;
    if (dp >= 0) { ddayPosAcc[dp].h += hours * w; ddayPosAcc[dp].g += gmvCapped * w; }
    const ek = eventKindOf(s.date);
    if (ek) { eventAcc[ek].h += hours * w; eventAcc[ek].g += gmvCapped * w; eventAcc[ek].n += 1; }
    else { plainAcc.h += hours * w; plainAcc.g += gmvCapped * w; }
    if (inScheme(s.date)) { schemeAcc.h += hours * w; schemeAcc.g += gmvCapped * w; schemeAcc.n += 1; }
    else { noSchemeAcc.h += hours * w; noSchemeAcc.g += gmvCapped * w; }
    const list = byDate.get(s.date) ?? [];
    list.push(s);
    byDate.set(s.date, list);
  }
  const brandGmvPerHour = totalW > 0 ? totalGmvW / totalW : 0;

  // Hệ số camp học từ lịch sử — cần ≥ 3 ca trong khung và có ngày thường để so; clamp [0.8, 3].
  const dailyGph = bucketAcc.daily.h > 0 ? bucketAcc.daily.g / bucketAcc.daily.h : brandGmvPerHour;
  const defaults: Record<CampDayBucket, number> = { daily: 1, dday: P.campDefaultDday, midmonth: P.campDefaultMidmonth, payday: P.campDefaultPayday };
  const campMultipliers = { ...defaults };
  const campLearned: Record<CampDayBucket, boolean> = { daily: true, dday: false, midmonth: false, payday: false };
  for (const b of ["dday", "midmonth", "payday"] as CampDayBucket[]) {
    const a = bucketAcc[b];
    if (a.n >= P.minCampSessions && a.h > 0 && dailyGph > 0) {
      campMultipliers[b] = Math.min(P.campMultMax, Math.max(P.campMultMin, a.g / a.h / dailyGph));
      campLearned[b] = true;
    }
  }
  // Vị trí ngày trong đợt D-Day: GMV/giờ từng vị trí ÷ GMV/giờ D-Day chung, co về 1 bằng DDAY_POS_SHRINK_H giờ ảo.
  const ddayRate = bucketAcc.dday.h > 0 ? bucketAcc.dday.g / bucketAcc.dday.h : 0;
  const ddayPosMultipliers = ddayPosAcc.map((a) =>
    P.allocUseDdayPos && ddayRate > 0 ? Math.min(DDAY_POS_MAX, Math.max(DDAY_POS_MIN, (a.g + DDAY_POS_SHRINK_H * ddayRate) / (a.h + DDAY_POS_SHRINK_H) / ddayRate)) : 1
  );
  const campOf = (date: string) => {
    const b = resolveCampBucketType(date, platform);
    const dp = b === "dday" ? ddayPosition(date, platform) : -1;
    return campMultipliers[b] * (dp >= 0 ? ddayPosMultipliers[dp] : 1);
  };

  // Giờ live/ngày theo loại ngày — median các ngày có ca (không trọng số: đây là thói quen vận hành,
  // không phải hiệu suất).
  const dayHoursByBucket: Record<CampDayBucket, number[]> = { daily: [], dday: [], midmonth: [], payday: [] };
  for (const [date, list] of byDate) {
    dayHoursByBucket[resolveCampBucketType(date, platform)].push(list.reduce((a, x) => a + sessionDurationHours(x.startTime, x.endTime), 0));
  }
  const campHoursPerDay = { ...empty.campHoursPerDay };
  const campHoursLearned = { ...empty.campHoursLearned };
  for (const b of Object.keys(dayHoursByBucket) as CampDayBucket[]) {
    if (P.campPatternEnabled && dayHoursByBucket[b].length >= P.minCampDays) {
      campHoursPerDay[b] = percentile(dayHoursByBucket[b], 0.5);
      campHoursLearned[b] = true;
    }
  }

  // Lợi suất giảm dần: GMV/giờ của ca thứ k trong ngày so với ca thứ 1 (cùng ngày, thứ tự theo giờ).
  const byPos: { g: number; h: number }[] = [];
  for (const list of byDate.values()) {
    const sorted = [...list].sort((a, b) => a.startTime.localeCompare(b.startTime));
    sorted.forEach((s, i) => {
      const h = sessionDurationHours(s.startTime, s.endTime);
      byPos[i] = byPos[i] ?? { g: 0, h: 0 };
      byPos[i].g += Math.min(s.actualGmv / h, cap) * h;
      byPos[i].h += h;
    });
  }
  const diminishing = [...empty.diminishing];
  if (byPos[0] && byPos[0].h > 0) {
    const first = byPos[0].g / byPos[0].h;
    for (let k = 1; k < Math.min(byPos.length, 4); k++) {
      if (byPos[k].h >= P.diminishingMinHours && first > 0) diminishing[k] = Math.min(1, Math.max(P.diminishingMin, byPos[k].g / byPos[k].h / first));
    }
  }

  // Lớp 2: ngày lễ/sự kiện & scheme — so GMV/giờ ngày có vs không, cần ≥ 5 ca, clamp [0.6, 2.5].
  const plainGph = plainAcc.h > 0 ? plainAcc.g / plainAcc.h : brandGmvPerHour;
  const eventMultipliers: Record<CalendarEventKind, number> = { holiday: 1, mega_sale: 1, event: 1 };
  const eventLearned: Record<CalendarEventKind, boolean> = { holiday: false, mega_sale: false, event: false };
  for (const k of ["holiday", "mega_sale", "event"] as CalendarEventKind[]) {
    const a = eventAcc[k];
    if (a.n >= P.minEventSessions && a.h > 0 && plainGph > 0) {
      eventMultipliers[k] = Math.min(P.eventMultMax, Math.max(P.eventMultMin, a.g / a.h / plainGph));
      eventLearned[k] = true;
    }
  }
  const noSchemeGph = noSchemeAcc.h > 0 ? noSchemeAcc.g / noSchemeAcc.h : brandGmvPerHour;
  let schemeMultiplier = 1;
  let schemeLearned = false;
  if (schemeAcc.n >= P.minEventSessions && schemeAcc.h > 0 && noSchemeGph > 0) {
    schemeMultiplier = Math.min(P.schemeMultMax, Math.max(P.schemeMultMin, schemeAcc.g / schemeAcc.h / noSchemeGph));
    schemeLearned = true;
  }

  // Ô thứ × khối 2h = mức NỀN của ngày thường (10/10, engine target v3): GMV của ca chia cho hệ số loại ngày × lễ/sự kiện × scheme
  // của chính ngày đó trước khi rải vào ô. Trước đây ô học từ GMV thô (gồm cả uplift ngày camp) rồi `estimateSlots`/xếp lịch lại
  // nhân hệ số camp ⇒ đếm uplift hai lần: VERA Shopee T8 ngày thường dự báo 4,31tr/giờ so với lịch sử ngày thường 2,96; sai số tổng
  // tháng lúc lập 31% (CROCS+VERA). Dự báo tổng tháng nay ở lib/performance/monthForecast.ts; ô ở đây còn để xếp lịch chọn giờ.
  let baseG = 0;
  let baseH = 0;
  // Ô khung 2h chỉ từ ngày Daily (06/11) — ca ngày Daily chấm bằng ô này (xem `dailyBlockCells`).
  const accDaily = new Map<number, { hours: number; gmv: number; views: number; orders: number; n: Set<string> }>();
  const habit = { daily: {} as Record<number, number>, camp: {} as Record<number, number> };
  for (const s of usable) {
    const hk = resolveCampBucketType(s.date, platform) === "daily" ? habit.daily : habit.camp;
    const sh = Math.floor(toMin(s.startTime) / 60) % 24;
    hk[sh] = (hk[sh] ?? 0) + weightOf(s);
    const hours = sessionDurationHours(s.startTime, s.endTime);
    const w = weightOf(s);
    const ek = eventKindOf(s.date);
    const season = campOf(s.date) * (ek ? eventMultipliers[ek] : 1) * (inScheme(s.date) ? schemeMultiplier : 1);
    const gmvCapped = (Math.min(s.actualGmv / hours, cap) * hours) / (season > 0 ? season : 1);
    baseG += gmvCapped * w;
    baseH += hours * w;
    const wd = weekdayOf(s.date);
    let cur = toMin(s.startTime);
    let end = toMin(s.endTime);
    if (end <= cur) end += 24 * 60;
    const totalMin = end - cur;
    while (cur < end) {
      const blockEnd = (Math.floor(cur / (BLOCK_HOURS * 60)) + 1) * BLOCK_HOURS * 60;
      const seg = Math.min(blockEnd, end) - cur;
      const frac = seg / totalMin;
      const block = Math.floor((cur % (24 * 60)) / (BLOCK_HOURS * 60));
      const wdAdj = cur >= 24 * 60 ? (wd + 1) % 7 : wd;
      const key = `${wdAdj}|${block}`;
      const c = acc.get(key) ?? { hours: 0, gmv: 0, views: 0, orders: 0, n: new Set<string>() };
      c.hours += (seg / 60) * w;
      c.gmv += gmvCapped * frac * w;
      c.views += (s.totalViews || 0) * frac * w;
      c.orders += (s.totalOrders || 0) * frac * w;
      // Số ca của ô chỉ đếm ca phủ ô đó ≥ 30 phút. Trước 05/10 ca tắt lúc 00:01 cũng tính là "1 ca" của khối
      // 0–2h hôm sau ⇒ AI Training hiện "T4 0–2h (6 ca) 26,9M/h" là khung giờ mạnh, trong khi cả 6 ca chỉ chạm
      // ô đó 1 phút (GMV/giờ của ô = GMV/giờ trung bình cả ca, nhưng độ tin theo số ca lại đếm đủ 6).
      if (seg >= MIN_CELL_MINUTES) c.n.add(s.id);
      acc.set(key, c);
      if (resolveCampBucketType(s.date, platform) === "daily") {
        const d = accDaily.get(block) ?? { hours: 0, gmv: 0, views: 0, orders: 0, n: new Set<string>() };
        d.hours += (seg / 60) * w;
        d.gmv += gmvCapped * frac * w;
        d.views += (s.totalViews || 0) * frac * w;
        d.orders += (s.totalOrders || 0) * frac * w;
        if (seg >= MIN_CELL_MINUTES) d.n.add(s.id);
        accDaily.set(block, d);
      }
      cur += seg;
    }
  }
  const baseGmvPerHour = baseH > 0 ? baseG / baseH : brandGmvPerHour;

  const cells: HistoryCell[] = [];
  for (const [key, c] of acc) {
    const [wd, block] = key.split("|").map(Number);
    const raw = c.hours > 0 ? c.gmv / c.hours : 0;
    const n = c.n.size;
    const shrunk = (n * raw + P.shrinkK * baseGmvPerHour) / (n + P.shrinkK);
    const viewsPerHour = c.hours > 0 ? c.views / c.hours : 0;
    const conversion = c.views > 0 ? c.orders / c.views : 0;
    cells.push({ weekday: wd, block, hours: c.hours, gmv: c.gmv, views: c.views, orders: c.orders, n, gmvPerHour: shrunk, rawGmvPerHour: raw, viewsPerHour, conversion, tag: "thin" });
  }
  // Nhãn: so với trung vị brand.
  const medGph = percentile(cells.map((c) => c.gmvPerHour), 0.5);
  const medVph = percentile(cells.filter((c) => c.views > 0).map((c) => c.viewsPerHour), 0.5);
  const medConv = percentile(cells.filter((c) => c.views > 0).map((c) => c.conversion), 0.5);
  for (const c of cells) {
    if (c.n < 2) c.tag = "thin";
    else if (c.gmvPerHour >= medGph * 1.15) c.tag = "strong";
    else if (medVph > 0 && c.viewsPerHour >= medVph * 1.15 && c.conversion < medConv * 0.85) c.tag = "traffic_low_cvr";
    else c.tag = c.gmvPerHour < medGph * 0.85 ? "weak" : "thin";
  }

  return {
    platform,
    sessions: usable.length,
    months,
    firstDate,
    lastDate,
    brandGmvPerHour,
    baseGmvPerHour,
    campMultipliers,
    campLearned,
    ddayPosMultipliers,
    diminishing,
    campHoursPerDay,
    campHoursLearned,
    cells: cells.sort((a, b) => b.gmvPerHour - a.gmvPerHour),
    blockCells: poolByBlock(cells, baseGmvPerHour, P.shrinkK),
    startHabit: { daily: shareOfMax(habit.daily), camp: shareOfMax(habit.camp) },
    frameEffects: learnFrameEffects(
      usable.map((s) => {
        const h = sessionDurationHours(s.startTime, s.endTime);
        return { date: s.date, startMin: toMin(s.startTime), hours: h, gmv: Math.min(s.actualGmv / h, cap) * h, kind: resolveCampBucketType(s.date, platform) === "daily" ? ("daily" as const) : ("camp" as const) };
      }),
      asOf,
      P.frameShrinkK,
      P.frameHalfLifeDays
    ),
    dailyBlockCells: poolByBlock(
      [...accDaily].map(([block, d]) => ({ weekday: -1, block, hours: d.hours, gmv: d.gmv, views: d.views, orders: d.orders, n: d.n.size, gmvPerHour: 0, rawGmvPerHour: 0, viewsPerHour: 0, conversion: 0, tag: "thin" as const })),
      baseGmvPerHour,
      P.shrinkK
    ),
    enough: usable.length >= P.minHistorySessions && months >= P.minHistoryMonths,
    eventMultipliers,
    eventLearned,
    schemeMultiplier,
    schemeLearned
  };
}

// ============ Đ12 — lịch sử "mượn hình dạng" cho brand chưa có dữ liệu ============
//
// Bài toán: brand mới có 0 ca đối soát ⇒ `brandGmvPerHour = 0` ⇒ `suggestMonthPlan` trả mảng rỗng.
// 3/4 brand trong DB đang ở tình trạng đó, và `recurring_shift_templates` cũng 0 dòng, nên Kế Hoạch
// Tháng không còn đường tự động nào.
//
// Vì sao KHÔNG mượn thẳng cả ma trận của agency (phương án đã cân nhắc và loại): nguồn dữ liệu duy
// nhất hiện nay là CROCS. Mượn nguyên si nghĩa là lấy GMV/giờ của một brand giày đắp cho brand đồ
// lót — con số ra trông rất tự tin mà sai to, và đó là kiểu sai tệ nhất vì ops sẽ tin nó.
//
// Nên tách làm hai phần theo mức độ phụ thuộc ngành hàng:
//   • HÌNH DẠNG — thứ mấy × khung giờ nào tốt hơn, hệ số D-Day/mid/payday, hệ số lễ & khuyến mãi,
//     lợi suất giảm dần khi live nhiều ca trong ngày. Đây là hành vi NGƯỜI XEM TikTok theo nhịp
//     tuần/tháng, dùng chung giữa các brand hợp lý hơn nhiều so với mức tuyệt đối.
//   • MỨC — `brandGmvPerHour`. Cái này thì ops nhập, vì brand mới thường ĐÃ có con số kỳ vọng từ
//     cam kết hợp đồng. Engine không bịa nó ra.
//
// Kết quả: mọi ô được nhân cùng một hệ số k = mức_ops_nhập / mức_agency, nên TỶ LỆ giữa các ô giữ
// nguyên (đó chính là "hình dạng") còn tổng thì đúng bằng giả định của ops.
export function buildBorrowedHistory(
  sessions: LiveSession[],
  asOf: string,
  ctx: HistoryContext,
  levelGmvPerHour: number,
  levelSource: string
): HistorySummary | null {
  if (!(levelGmvPerHour > 0)) return null;
  const agency = buildHistory(sessions, ALL_BRANDS, asOf, ctx);
  if (agency.brandGmvPerHour <= 0) return null; // cả agency cũng chưa có gì để mượn
  const k = levelGmvPerHour / agency.brandGmvPerHour;
  const brands = new Set(
    sessions.filter((s) => s.status === "Completed" && dataSourceTier(s) === "reconciled" && s.actualGmv > 0).map((s) => s.brandId)
  ).size;
  return {
    ...agency,
    brandGmvPerHour: levelGmvPerHour,
    baseGmvPerHour: agency.baseGmvPerHour * k,
    // Chỉ các cột TIỀN được scale. `viewsPerHour`/`conversion` giữ nguyên của agency: chúng không
    // suy ra được từ mức GMV ops nhập (cùng GMV/giờ có thể tới từ ít người xem giá cao hoặc ngược
    // lại), và engine xếp lịch không đọc tới chúng — chỉ benchmark từng ca mới đọc, mà benchmark
    // thì cố ý KHÔNG dùng lịch sử mượn (xem chú thích ở `borrowedFrom`).
    cells: agency.cells.map((c) => ({ ...c, gmv: c.gmv * k, gmvPerHour: c.gmvPerHour * k, rawGmvPerHour: c.rawGmvPerHour * k })),
    blockCells: agency.blockCells.map((c) => ({ ...c, gmv: c.gmv * k, gmvPerHour: c.gmvPerHour * k, rawGmvPerHour: c.rawGmvPerHour * k })),
    dailyBlockCells: agency.dailyBlockCells.map((c) => ({ ...c, gmv: c.gmv * k, gmvPerHour: c.gmvPerHour * k, rawGmvPerHour: c.rawGmvPerHour * k })),
    // `enough` = false có chủ đích dù agency có 228 ca: độ tin cậy phải bị kẹp xuống "low", và nhãn
    // "lịch sử mỏng" bị thay bằng nhãn "đang mượn" ở `suggestMonthPlan`.
    enough: false,
    borrowedFrom: { sessions: agency.sessions, brands, months: agency.months, levelSource }
  };
}

// ============ Lớp 3: tối ưu ============
interface Candidate {
  date: string;
  start: number; // phút
  end: number;
  hours: number;
  bucket: CampDayBucket;
  baseGph: number; // GMV/giờ kỳ vọng trung bình các ô phủ (đã shrink), chưa nhân camp
  cellRefs: HistoryCell[];
}

const fmtM = fmtVndShort;

function cellLookup(h: HistorySummary) {
  const m = new Map<string, HistoryCell>();
  for (const c of h.cells) m.set(`${c.weekday}|${c.block}`, c);
  return (wd: number, block: number) => m.get(`${wd}|${block}`);
}

/**
 * Co ô khung 2h gộp về mức nền bằng ít nhất 20 ca "ảo" (06/11): VERA TikTok khối 16–18h chỉ 5 ca (gần như toàn ngày Campaign) mà đứng đầu
 * với K = 3 ⇒ engine xếp ca 15–18 cả ngày Daily dù Daily chưa từng live khung đó. Backtest 13 tháng-kênh (ngày Daily, lúc lập): K = 10/20
 * sai theo ca 30,6% vs K = 3 30,7%, đúng hơn 9/13 tháng — co mạnh không làm mất gì. Ô thứ × khung (benchmark ca) vẫn dùng `shrinkK`.
 */
const BLOCK_SHRINK_K = 20;
/** Khung có ít hơn chừng này ca lịch sử = "chưa đủ tin cậy" (06/11, user): màn giải thích tách riêng, không xếp chung với khung mạnh/yếu. */
export const RELIABLE_BLOCK_MIN_CA = 10;
/**
 * Ô ít ca co về 85% mức nền (không phải 100%) — khung đội ít khi live được coi là hơi kém hơn khung đã chứng minh, cùng tinh thần "ô chưa có
 * lịch sử = 70%". VERA TikTok Daily mọi khung 1,9–2,3M/giờ: khối 14–16h 3 ca co về 100% vẫn ngang khung 18–21 (134 ca) ⇒ 17 ca 13:00–16:00.
 */
const BLOCK_PRIOR = 0.85;
/**
 * Thưởng tối đa +5% cho giờ bắt đầu đội hay dùng (theo loại ngày) — CHỈ khi xếp hạng ca, không vào dự báo. Nhỏ hơn mức dao động giữa các
 * khung (backtest: biết khung giờ chỉ giảm sai số theo ca 31,1% → 30,5%), nên chỉ đổi kết quả khi các khung gần ngang nhau.
 */
const HABIT_BONUS = 0.05;
const shareOfMax = (m: Record<number, number>): Record<number, number> => {
  const max = Math.max(0, ...Object.values(m));
  return max > 0 ? Object.fromEntries(Object.entries(m).map(([h, v]) => [h, v / max])) : {};
};

/** Gộp ô thứ × khung thành ô theo khung (mọi thứ), co về mức nền; nhãn giải thích tính lại trên ô gộp. */
function poolByBlock(cells: readonly HistoryCell[], base: number, shrinkParam: number): HistoryCell[] {
  const shrinkK = Math.max(shrinkParam, BLOCK_SHRINK_K);
  const acc = new Map<number, { hours: number; gmv: number; views: number; orders: number; n: number }>();
  for (const c of cells) {
    const a = acc.get(c.block) ?? { hours: 0, gmv: 0, views: 0, orders: 0, n: 0 };
    a.hours += c.hours;
    a.gmv += c.gmv;
    a.views += c.views;
    a.orders += c.orders;
    a.n += c.n;
    acc.set(c.block, a);
  }
  const out: HistoryCell[] = [...acc].map(([block, a]) => {
    const raw = a.hours > 0 ? a.gmv / a.hours : 0;
    return { weekday: -1, block, hours: a.hours, gmv: a.gmv, views: a.views, orders: a.orders, n: a.n, gmvPerHour: (a.n * raw + shrinkK * base * BLOCK_PRIOR) / (a.n + shrinkK), rawGmvPerHour: raw, viewsPerHour: a.hours > 0 ? a.views / a.hours : 0, conversion: a.views > 0 ? a.orders / a.views : 0, tag: "thin" as HistoryCell["tag"] };
  });
  const medGph = percentile(out.map((c) => c.gmvPerHour), 0.5);
  const medVph = percentile(out.filter((c) => c.views > 0).map((c) => c.viewsPerHour), 0.5);
  const medConv = percentile(out.filter((c) => c.views > 0).map((c) => c.conversion), 0.5);
  for (const c of out) {
    if (c.n < 2) c.tag = "thin";
    else if (c.gmvPerHour >= medGph * 1.15) c.tag = "strong";
    else if (medVph > 0 && c.viewsPerHour >= medVph * 1.15 && c.conversion < medConv * 0.85) c.tag = "traffic_low_cvr";
    else c.tag = c.gmvPerHour < medGph * 0.85 ? "weak" : "thin";
  }
  return out.sort((a, b) => b.gmvPerHour - a.gmvPerHour);
}

/** Ô theo khung (mọi thứ) + hệ số hiệu chỉnh kế hoạch-vs-thực tế gộp theo khung (trung bình các thứ có dữ liệu). */
function blockLookup(h: HistorySummary, calibration?: Map<string, number>) {
  const m = new Map<number, HistoryCell>();
  for (const c of h.blockCells ?? []) m.set(c.block, c);
  const md = new Map<number, HistoryCell>();
  for (const c of h.dailyBlockCells ?? []) md.set(c.block, c);
  const cal = new Map<number, { sum: number; n: number }>();
  for (const [key, f] of calibration ?? []) {
    const block = Number(key.split("|")[1]);
    const a = cal.get(block) ?? { sum: 0, n: 0 };
    a.sum += f;
    a.n += 1;
    cal.set(block, a);
  }
  return {
    cell: (block: number, bucket: CampDayBucket) => (bucket === "daily" && md.size > 0 ? md.get(block) : m.get(block)),
    cal: (block: number) => { const a = cal.get(block); return a ? a.sum / a.n : 1; }
  };
}

function expectedGphFor(start: number, end: number, h: HistorySummary, look: ReturnType<typeof blockLookup>, bucket: CampDayBucket): { gph: number; cells: HistoryCell[] } {
  let cur = start;
  let sum = 0;
  const cells: HistoryCell[] = [];
  while (cur < end) {
    const blockEnd = (Math.floor(cur / (BLOCK_HOURS * 60)) + 1) * BLOCK_HOURS * 60;
    const seg = Math.min(blockEnd, end) - cur;
    const block = Math.floor((cur % (24 * 60)) / (BLOCK_HOURS * 60));
    const c = look.cell(block, bucket);
    // Ô chưa có lịch sử: 70% trung bình brand — vẫn chọn được nhưng thua ô đã chứng minh.
    sum += (c ? c.gmvPerHour : h.baseGmvPerHour * 0.7) * look.cal(block) * (seg / 60);
    if (c) cells.push(c);
    cur += seg;
  }
  const hours = (end - start) / 60;
  return { gph: hours > 0 ? sum / hours : 0, cells };
}

// Các ô lịch sử (thứ × khối 2h) mà một khung giờ chạm tới, kèm số giờ chạm từng ô — cho module hỗ trợ
// vận hành dựng benchmark view/CVR/AOV của ca sắp live từ đúng những ô engine dùng để dự báo GMV.
export function cellsForWindow(history: HistorySummary, date: string, startTime: string, endTime: string): { cell: HistoryCell | undefined; block: number; hours: number }[] {
  const get = cellLookup(history);
  const wd = weekdayOf(date);
  const start = toMin(startTime);
  let end = toMin(endTime);
  if (end <= start) end += 24 * 60;
  const out: { cell: HistoryCell | undefined; block: number; hours: number }[] = [];
  let cur = start;
  while (cur < end) {
    const blockEnd = (Math.floor(cur / (BLOCK_HOURS * 60)) + 1) * BLOCK_HOURS * 60;
    const seg = Math.min(blockEnd, end) - cur;
    const block = Math.floor((cur % (24 * 60)) / (BLOCK_HOURS * 60));
    out.push({ cell: get(wd, block), block, hours: seg / 60 });
    cur += seg;
  }
  return out;
}

export function suggestMonthPlan(history: HistorySummary, c: SuggestConstraints): SuggestResult {
  const P = c.params ?? DEFAULT_ENGINE_PARAMS;
  const notes: string[] = [];
  const [y, m] = c.month.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const blackout = new Set(c.blackoutDates ?? []);
  // Khung qua 0h (09:00–01:00 ngày main campaign): giờ đóng tính sang rạng sáng hôm sau ⇒ ứng viên được vắt qua 0h (06/11).
  const { start: winStart, end: winEnd } = windowBounds(c);
  const strategy: SuggestStrategy = c.strategy ?? "max";
  const slotHoursEff = strategy === "lean" ? c.defaultSlotHours + P.leanExtraHours : c.defaultSlotHours;
  const maxPerDay = strategy === "balanced" ? Math.min(c.maxSlotsPerDay, P.balancedMaxPerDay) : c.maxSlotsPerDay;
  const slotMin = Math.round(slotHoursEff * 60);
  // Ngày camp: trần ca/ngày nới theo giờ/ngày học từ lịch sử (không bao giờ thấp hơn trần ops đặt).
  const dayCapOf = (bucket: CampDayBucket) => {
    const goal = history.campHoursPerDay[bucket];
    if (bucket === "daily" || goal <= 0) return maxPerDay;
    return Math.max(maxPerDay, Math.round(goal / slotHoursEff));
  };
  // Lợi suất giảm dần chỉ áp NGOÀI khuôn giờ/ngày đã đo hệ số camp — trong khuôn thì hệ số camp đã
  // gồm cả giờ thứ 10–12 của ngày đó rồi, áp thêm là phạt hai lần.
  const dimFor = (cand: Candidate, before: Candidate[]) => {
    const goal = history.campHoursPerDay[cand.bucket];
    const hoursBefore = before.reduce((a, s) => a + s.hours, 0);
    if (goal > 0 && hoursBefore + cand.hours <= goal + 0.01) return 1;
    return history.diminishing[Math.min(before.length, history.diminishing.length - 1)];
  };
  // Lớp 2: hệ số theo ngày (lễ/sự kiện × scheme) + nhãn để giải thích.
  const eventByDate = new Map<string, CalendarEvent>();
  for (const e of c.events ?? []) if (!eventByDate.has(e.date)) eventByDate.set(e.date, e);
  const schemeOf = (date: string) => (c.schemes ?? []).find((r) => date >= r.start && date <= r.end);
  const dayFactor = (date: string) => {
    const e = eventByDate.get(date);
    const sch = schemeOf(date);
    return (e ? history.eventMultipliers[e.kind] : 1) * (sch ? history.schemeMultiplier : 1);
  };
  const dayLabelOf = (date: string) => {
    const e = eventByDate.get(date);
    const sch = schemeOf(date);
    return [e?.label, sch ? `Khuyến mãi: ${sch.label ?? "scheme"}` : ""].filter(Boolean).join(" · ") || undefined;
  };
  const look = blockLookup(history, c.calibration);
  const brandGph = history.brandGmvPerHour;

  if (history.borrowedFrom) {
    // Nói thẳng cái gì đi mượn và cái gì là giả định của người — không có câu này thì ops đọc con số
    // dự báo y như dự báo học từ chính brand mình, và đó mới là chỗ nguy hiểm thật sự của Đ12.
    const b = history.borrowedFrom;
    notes.push(
      `Brand chưa có ca đối soát nào. Đang tham khảo PHÂN BỔ lịch sử toàn agency (${b.sessions} ca · ${b.brands} brand · ${b.months} tháng): khung giờ/thứ nào tốt hơn, hệ số D-Day/lễ/khuyến mãi, lợi suất giảm dần.`
    );
    notes.push(
      `MỨC GMV/giờ không tham khảo được — đang dùng ${fmtVndFull(history.brandGmvPerHour)}/giờ ${b.levelSource}. Toàn bộ số tiền dưới đây tỷ lệ thuận với con số đó: đây là GIẢ ĐỊNH của bạn, không phải dự báo của engine.`
    );
  } else if (!history.enough) {
    notes.push(
      history.sessions === 0
        ? "Brand chưa có ca đối soát nào — không có lịch sử để gợi ý. Dùng quy tắc lặp, hoặc tham khảo phân bổ toàn agency (nhập GMV/giờ kỳ vọng)."
        : `Lịch sử còn ít (${history.sessions} ca, ${history.months} tháng; cần ≥ ${P.minHistorySessions} ca và ≥ ${P.minHistoryMonths} tháng) — gợi ý chỉ để tham khảo.`
    );
  }
  if (brandGph <= 0) {
    return { slots: [], totalHours: 0, forecastGmv: 0, marginal: [], hoursToHitTarget: null, targetGapGmv: c.targetGmv, confidence: "none", notes };
  }

  // Ca ops đã đặt tay: giữ nguyên, chiếm chỗ + giờ.
  const chosen: Candidate[] = [];
  const fixedKeys = new Set<string>();
  for (const f of c.fixedSlots ?? []) {
    const start = toMin(f.startTime);
    // Ca qua nửa đêm (21:00–00:00, 21:00–00:30): giờ kết thúc nhỏ hơn giờ bắt đầu — cộng 24h, không bỏ ca
    // (trước 01/11/2026 `continue` làm engine coi ca tối mạnh nhất không tồn tại và bù thừa giờ ở chỗ khác).
    const rawEnd = toMin(f.endTime);
    const end = rawEnd < start || rawEnd === 0 ? 24 * 60 + rawEnd : rawEnd;
    if (end <= start) continue;
    const { gph, cells } = expectedGphFor(start, end, history, look, resolveCampBucketType(f.date, history.platform, c.camp));
    chosen.push({ date: f.date, start, end, hours: (end - start) / 60, bucket: resolveCampBucketType(f.date, history.platform, c.camp), baseGph: gph, cellRefs: cells });
    fixedKeys.add(`${f.date}|${f.startTime}`);
  }

  // Ứng viên: mọi ngày ≥ hôm nay, giờ bắt đầu bước 60' trong khung, dài = mặc định.
  const candidates: Candidate[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${y}-${pad2(m)}-${pad2(d)}`;
    if (date < c.today || blackout.has(date)) continue;
    const bucket = resolveCampBucketType(date, history.platform, c.camp);
    for (let start = winStart; start + slotMin <= winEnd; start += 60) {
      const end = start + slotMin;
      // Ca kết thúc SAU 00:00 chỉ TỰ gợi ý ở ngày Campaign (06/11, user: "campaign main live tới 00:30–01:00"; T6–T11 VERA TikTok
      // 36/38 ca qua 0h là ngày Campaign). Kết thúc đúng 00:00 (21–00, CROCS hay dùng ngày Daily) thì mọi ngày. Ngày Daily vẫn thêm tay được.
      if (end > 24 * 60 && bucket === "daily") continue;
      const { gph, cells } = expectedGphFor(start, end, history, look, bucket);
      candidates.push({ date, start, end, hours: slotMin / 60, bucket, baseGph: gph, cellRefs: cells });
    }
  }

  const weekOf = (date: string) => Math.floor((Number(date.slice(-2)) - 1 + weekdayOf(`${y}-${pad2(m)}-01`)) / 7);
  // Phần giờ "công bằng" của mỗi tuần = theo SỐ NGÀY còn xếp được của tuần đó (04/12). Trước đây = giờ ÷ số tuần ⇒ tuần lẻ đầu/cuối
  // tháng (T1/2027: tuần 1–2/1 chỉ 2 ngày, tuần 31/1 chỉ 1 ngày) được hạn mức như tuần 7 ngày: tuần đủ 7 ngày bị phạt ×0,9 còn tuần
  // lẻ không bao giờ chạm trần ⇒ CROCS T1 dồn ca thứ 4 14–17 vào thứ 7 2/1 (42tr) thay vì ca 11–14 thứ 7 9/1 (~50tr).
  const candDays = [...new Set(candidates.map((x) => x.date))];
  const weekDays = new Map<number, number>();
  for (const d of candDays) weekDays.set(weekOf(d), (weekDays.get(weekOf(d)) ?? 0) + 1);
  const weekShare = (wk: number) => (candDays.length > 0 ? (weekDays.get(wk) ?? 0) / candDays.length : 0);

  // Số ngày còn xếp được của mỗi tuần × loại ngày — mẫu số khi rải ca bằng điểm (xem `take`).
  const bucketDays = new Map<string, number>();
  for (const d of new Set(candidates.map((x) => x.date))) {
    const key = `${weekOf(d)}|${resolveCampBucketType(d, history.platform, c.camp)}`;
    bucketDays.set(key, (bucketDays.get(key) ?? 0) + 1);
  }
  const overlaps = (a: Candidate, b: Candidate) => a.date === b.date && a.start < b.end && b.start < a.end;

  // Điểm biên của 1 ứng viên trong trạng thái hiện tại.
  // GMV/giờ kỳ vọng thật của ứng viên trong trạng thái hiện tại (đã nhân camp + lợi suất giảm dần).
  const expectedGph = (cand: Candidate, state: Candidate[]) => {
    const dim = dimFor(cand, state.filter((s) => s.date === cand.date && s.start < cand.start));
    return cand.baseGph * campFactor(history, cand.bucket, cand.date) * dim * dayFactor(cand.date);
  };

  // Điểm biên = kỳ vọng × các phạt/thưởng mềm — chỉ để XẾP HẠNG, không phải dự báo.
  // Thói quen giờ bắt đầu theo loại ngày — chỉ để xếp hạng (HABIT_BONUS).
  const habitOf = (cand: Candidate) => 1 + HABIT_BONUS * ((cand.bucket === "daily" ? history.startHabit?.daily : history.startHabit?.camp)?.[Math.floor(cand.start / 60) % 24] ?? 0);
  // Khung giờ theo hiệu suất RIÊNG của kênh (04/12, `frameByChannel`): thay phần chênh giữa các ô 2h (co về mức nền, mọi kênh ra
  // 18–21 + 21–00) bằng hệ số so cùng ngày đã tự kiểm × "khung đã chứng minh". Chỉ để xếp hạng — dự báo vẫn là baseGph/v3.
  // Lịch sử mượn của agency thì không dùng: khung của brand khác không nói gì về brand này.
  const fe = P.frameByChannel && !history.borrowedFrom ? history.frameEffects : undefined;
  const frameKind = (cand: Candidate) => (cand.bucket === "daily" ? "daily" : "camp") as "daily" | "camp";
  const frameRank = (cand: Candidate) => {
    if (!fe || !(cand.baseGph > 0)) return 1;
    const k = frameKind(cand);
    const band = frameBandOf(cand.start);
    return (history.baseGmvPerHour * (fe[k].on ? fe[k].mult[band] : 1) * frameProven(fe, k, band)) / cand.baseGph;
  };
  const rankOf = (cand: Candidate) => cand.baseGph * habitOf(cand) * frameRank(cand);
  const frameNote = (cand: Candidate) => {
    if (!fe) return "";
    const k = frameKind(cand);
    const band = frameBandOf(cand.start);
    const parts: string[] = [];
    if (fe[k].on && Math.abs(fe[k].mult[band] - 1) >= 0.03) {
      parts.push(`khung ${FRAME_BANDS[band].label} ×${fmtFixed(fe[k].mult[band], 2)} so cùng ngày (${k === "daily" ? "ngày Daily" : "ngày Campaign"}${fe[k].check ? "" : ", chưa đủ tháng để kiểm"})`);
    }
    const pr = frameProven(fe, k, band);
    if (pr < 1) parts.push(pr >= 0.93 ? `khung chưa live ${k === "daily" ? "ngày Daily" : "ngày Campaign"}` : pr >= 0.85 ? "khung mới live 1–2 ca" : "khung chưa từng live");
    return parts.join(" · ");
  };
  const marginalScore = (cand: Candidate, state: Candidate[], targetHours: number) => {
    const sameDay = state.filter((s) => s.date === cand.date);
    if (sameDay.length >= dayCapOf(cand.bucket)) return -1;
    if (sameDay.some((s) => overlaps(s, cand))) return -1;
    const target = targetHours;
    let score = expectedGph(cand, state) * habitOf(cand) * frameRank(cand);
    // Phương án: "lean" dồn vào ngày đã có ca (mở ngày mới ×0.92); "balanced" phạt ngày ≥ 2 ca ×0.9.
    if (strategy === "lean" && sameDay.length === 0 && state.length > 0) score *= P.leanNewDayPenalty;
    if (strategy === "balanced" && sameDay.length >= 1) score *= P.balancedSecondSlotPenalty;
    // Mềm: rải đều tuần — tuần đã > 130% mức trung bình thì giảm 10%.
    if (target > 0) {
      const wk = weekOf(cand.date);
      const weekHours = state.filter((s) => weekOf(s.date) === wk).reduce((a, s) => a + s.hours, 0);
      const cap = strategy === "balanced" ? P.balancedWeekCap : P.weekEvenCap;
      if ((weekHours + cand.hours) > target * weekShare(wk) * cap) score *= strategy === "balanced" ? P.balancedWeekPenalty : P.weekEvenPenalty;
    }
    // Mềm: đều đặn — cùng giờ bắt đầu đã có ≥ 3 ngày khác → +5% (cân bằng: +10%).
    // Khung theo kênh bật: chỉ đếm giờ neo cùng loại ngày — không thì ca ngày Campaign (xếp trước ở Pha 1) "lây" giờ neo sang ngày
    // thường (CROCS T1: ngày camp có 10–13 ⇒ ngày thường ra 10–13 thay vì 11–14 đội quen).
    const anchors = state.filter((s) => s.start === cand.start && s.date !== cand.date && (!fe || (s.bucket === "daily") === (cand.bucket === "daily"))).length;
    if (anchors >= P.anchorMinDays) score *= strategy === "balanced" ? P.balancedAnchorBonus : P.anchorBonus;
    return score;
  };

  const stopAtTarget = c.mode === "target" && c.targetGmv > 0;
  const greedy = (targetHours: number): { picked: Candidate[]; curve: MarginalPoint[] } => {
    const state = [...chosen];
    const picked: Candidate[] = [];
    let hours = state.reduce((a, s) => a + s.hours, 0);
    const curve: MarginalPoint[] = [];
    let cum = state.reduce((a, s) => a + expectedGph(s, state.filter((x) => x !== s)) * s.hours, 0);
    if (hours > 0) curve.push({ hours, gmv: cum });

    // Chọn ứng viên tốt nhất trong `pool` rồi đưa vào lưới; ca cuối cắt cho vừa giờ còn lại nếu ≥ 1h.
    const take = (pool: Candidate[]): boolean => {
      let best: Candidate | null = null;
      let bestScore = 0;
      let bestLoad = Infinity;
      // Điểm bằng nhau (ngày Daily cùng khung giờ — từ 06/11 ô không theo thứ nên rất hay bằng) ⇒ chọn tuần có ÍT ca / ngày cùng loại hơn.
      // Trước đó chọn ngày sớm nhất: CROCS T12 270h dồn ca thứ 3 vào 1–5/12. Đếm theo ngày cùng loại (không theo tổng giờ tuần): tuần
      // đầu tháng 12 chỉ 6 ngày và tuần có ngày Campaign luôn nhiều giờ — so tổng giờ vẫn dồn về tuần đầu.
      // Cùng tải tuần thì ưu tiên THỨ đang ít ca nhất cả tháng — không thì trong tuần luôn lấy ngày sớm nhất, hết giờ là thứ 7 mất ca.
      let bestWd = Infinity;
      const slotsByKey = new Map<string, number>();
      const byWeekday = new Map<string, number>();
      for (const s of state) {
        slotsByKey.set(`${weekOf(s.date)}|${s.bucket}`, (slotsByKey.get(`${weekOf(s.date)}|${s.bucket}`) ?? 0) + 1);
        byWeekday.set(`${weekdayOf(s.date)}|${s.bucket}`, (byWeekday.get(`${weekdayOf(s.date)}|${s.bucket}`) ?? 0) + 1);
      }
      for (const cand of pool) {
        const sc = marginalScore(cand, state, targetHours);
        if (sc <= 0) continue;
        const key = `${weekOf(cand.date)}|${cand.bucket}`;
        const load = (slotsByKey.get(key) ?? 0) / (bucketDays.get(key) ?? 1);
        const wd = byWeekday.get(`${weekdayOf(cand.date)}|${cand.bucket}`) ?? 0;
        const tie = Math.abs(sc - bestScore) <= bestScore * 1e-9;
        const better = !tie ? sc > bestScore : load < bestLoad - 1e-9 || (Math.abs(load - bestLoad) <= 1e-9 && wd < bestWd);
        if (better) {
          bestScore = sc;
          best = cand;
          bestLoad = load;
          bestWd = wd;
        }
      }
      if (!best) return false;
      const remaining = targetHours - hours;
      let pick = best;
      if (remaining < best.hours) {
        if (remaining < 1) return false;
        const end = best.start + Math.round(remaining * 60);
        const { gph, cells } = expectedGphFor(best.start, end, history, look, best.bucket);
        pick = { ...best, end, hours: remaining, baseGph: gph, cellRefs: cells };
      }
      const exp = expectedGph(pick, state) * pick.hours;
      state.push(pick);
      picked.push(pick);
      hours += pick.hours;
      cum += exp;
      curve.push({ hours, gmv: cum });
      return true;
    };

    // Pha 1 — khuôn ngày camp: lịch sử cho thấy brand live đủ ~N giờ mỗi ngày camp bất kể loại
    // (Mid-Month GMV/giờ thấp hơn ngày thường vẫn live 12h). Số ca của ngày theo khuôn giờ; ca nào thì chọn k ca tốt nhất (không bắt liền).
    // Đó là cách vận hành, không phải hiệu suất, nên lấp ngày camp đủ giờ TRƯỚC — bằng bộ k ca có tổng GMV/giờ cao nhất trong khung —
    // rồi mới chia phần còn lại; nếu tổng giờ cam kết không đủ cho mọi ngày camp thì co đều các ngày camp lại.
    const campDates = [...new Set(candidates.filter((x) => x.bucket !== "daily" && history.campHoursPerDay[x.bucket] > 0).map((x) => x.date))].sort();
    const campGoalTotal = campDates.reduce((a, d) => a + history.campHoursPerDay[resolveCampBucketType(d, history.platform, c.camp)], 0);
    const campScale = campGoalTotal > 0 ? Math.min(1, Math.max(0, targetHours - hours) / campGoalTotal) : 0;
    // Dừng theo DỰ BÁO THẬT của cả lưới (tính lại thứ tự ca trong ngày), không theo `cum` cộng dồn —
    // ca thêm sau nhưng giờ sớm hơn làm ca trước tụt vị trí, cum hơi cao hơn thật, dễ hụt target vài chục triệu.
    const trueForecast = () => state.reduce((a, s) => a + expectedGph(s, state) * s.hours, 0);
    const reached = () => stopAtTarget && trueForecast() >= c.targetGmv;
    for (const date of campDates) {
      if (hours + 0.01 >= targetHours || reached()) break;
      const bucket = resolveCampBucketType(date, history.platform, c.camp);
      const goal = history.campHoursPerDay[bucket] * campScale;
      const already = state.filter((x) => x.date === date);
      const k = Math.min(Math.round(goal / slotHoursEff), Math.floor((winEnd - winStart) / slotMin), dayCapOf(bucket)) - already.length;
      if (k <= 0) continue;
      // k ca KHÔNG cần liền nhau, không chồng nhau, không đè ca ops đã đặt, tổng GMV/giờ nền cao nhất (quy hoạch động trên lưới bắt đầu
      // 60'). 06/11: bản cũ bắt khối LIỀN MẠCH (theo CROCS live kín ngày) ⇒ VERA TikTok Pay Day 3 ca luôn ra 15–18 + 18–21 + 21–00 (khối
      // muộn nhất vừa khung), trong khi lịch thật là ca sáng + ca tối, bỏ trống 15–18 trừ D-Day lớn. Chọn đúng k ca tối ưu nên không còn
      // khe 1–2h "kẹt" như khi nhặt từng ca tốt nhất (lý do bản cũ dùng khối liền).
      const slots: Candidate[] = [];
      for (let st = winStart; st + slotMin <= winEnd; st += 60) {
        const { gph, cells } = expectedGphFor(st, st + slotMin, history, look, bucket);
        const cand: Candidate = { date, start: st, end: st + slotMin, hours: slotHoursEff, bucket, baseGph: gph, cellRefs: cells };
        if (!already.some((a) => overlaps(a, cand))) slots.push(cand);
      }
      const nextFree = slots.map((x, i) => { let j = i + 1; while (j < slots.length && slots[j].start < x.end) j++; return j; });
      const memo = new Map<string, number>();
      const best = (i: number, left: number): number => {
        if (left === 0) return 0;
        if (i >= slots.length) return -Infinity;
        const key = `${i}|${left}`;
        const hit = memo.get(key);
        if (hit !== undefined) return hit;
        const v = Math.max(best(i + 1, left), rankOf(slots[i]) + best(nextFree[i], left - 1));
        memo.set(key, v);
        return v;
      };
      let bestBlock: Candidate[] | null = null;
      if (Number.isFinite(best(0, k))) {
        bestBlock = [];
        for (let i = 0, left = k; left > 0 && i < slots.length; ) {
          if (best(i, left) === rankOf(slots[i]) + best(nextFree[i], left - 1)) {
            bestBlock.push(slots[i]);
            left--;
            i = nextFree[i];
          } else i++;
        }
      }
      if (!bestBlock) continue;
      for (const slot of bestBlock) {
        if (hours + 0.01 >= targetHours || reached()) break;
        if (!take([slot])) break;
      }
    }

    // Pha 2 — phần còn lại theo điểm biên trên toàn tháng.
    let guard = 0;
    while (hours + 0.01 < targetHours && !reached() && guard++ < 400) {
      if (!take(candidates)) break;
    }
    return { picked, curve };
  };

  const committed = c.committedHours > 0 ? c.committedHours : 0;
  if (committed <= 0 && c.mode !== "target") notes.push("Chưa có giờ cam kết tháng này — nhập ở ô Giờ cam kết của Kế Hoạch Tháng (mặc định lấy từ hợp đồng ở CRM) để engine biết phải xếp bao nhiêu giờ.");
  {
    const raised = (["dday", "midmonth", "payday"] as CampDayBucket[]).filter((b) => dayCapOf(b) > maxPerDay);
    if (raised.length > 0) {
      const label: Record<CampDayBucket, string> = { daily: "Daily", dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day" };
      notes.push(`Khuôn ngày Campaign học từ lịch sử: ${raised.map((b) => `${campNames(label, candidates[0]?.date.slice(0, 7) ?? "", history.platform)[b]} ~${fmtFixed(history.campHoursPerDay[b], 0)}h/ngày`).join(", ")} → xếp đủ giờ ngày Campaign trước (tới ${raised.map((b) => `${dayCapOf(b)} ca`).join("/")}), phần còn lại mới chia cho ngày Daily (tối đa ${maxPerDay} ca); tối đa ca/ngày của kế hoạch được nâng theo khi áp gợi ý.`);
    }
  }
  if (c.calibration && c.calibration.size > 0) notes.push(`Đã hiệu chỉnh GMV/giờ theo kế hoạch và thực tế các tháng trước (${c.calibration.size} khung 2 giờ có dữ liệu, so với lệch chung của kênh).`);
  // Chế độ target: trần giờ = sức chứa khung (mọi ngày còn lại × giờ khung), dừng khi dự báo chạm target.
  const capacityHours = [...new Set(candidates.map((x) => x.date))].length * ((winEnd - winStart) / 60);
  const main = greedy(stopAtTarget ? capacityHours : committed);

  // Dự báo + target/ca.
  const all = [...chosen, ...main.picked];
  const expected = all.map((s) => {
    const dim = dimFor(s, all.filter((x) => x.date === s.date && x.start < s.start));
    return s.baseGph * campFactor(history, s.bucket, s.date) * dim * dayFactor(s.date) * s.hours;
  });
  const forecastGmv = expected.reduce((a, b) => a + b, 0);
  const scale = c.targetGmv > 0 && forecastGmv > 0 ? c.targetGmv / forecastGmv : 0;

  // Target/ca làm tròn từng ca, phần dư dồn vào ca cuối để tổng cộng đúng bằng target.
  const targetsRounded = expected.map((e) => Math.round(e * scale));
  if (scale > 0 && targetsRounded.length > 0) targetsRounded[targetsRounded.length - 1] += Math.round(c.targetGmv - targetsRounded.reduce((a, b) => a + b, 0));
  const slots: SuggestedSlot[] = all.map((s, i) => {
    const exp = expected[i];
    const target = targetsRounded[i];
    const top = s.cellRefs[0];
    const reasonParts = [
      `GMV/giờ kỳ vọng ${fmtM(s.baseGph)} (${top ? `${top.n} ca lịch sử` : "ô chưa có lịch sử"}, ${history.months} tháng)`,
      brandGph > 0 ? `${s.baseGph >= brandGph ? "+" : "−"}${Math.abs(Math.round((s.baseGph / brandGph - 1) * 100))}% so với trung bình brand` : "",
      s.bucket !== "daily" ? `${campNames({ daily: "Daily", dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day" }, s.date.slice(0, 7), history.platform)[s.bucket]} ×${fmtFixed(history.campMultipliers[s.bucket], 2)}${history.campLearned[s.bucket] ? "" : " (mặc định)"}${ddayPosNote(history, s.bucket, s.date)}` : "",
      frameNote(s),
      top?.tag === "traffic_low_cvr" ? "traffic cao, CVR thấp — ca tăng New followers / giới thiệu sản phẩm" : "",
      eventByDate.get(s.date) ? `${eventByDate.get(s.date)!.label} ×${fmtFixed(history.eventMultipliers[eventByDate.get(s.date)!.kind], 2)}${history.eventLearned[eventByDate.get(s.date)!.kind] ? "" : " (chưa có lịch sử, chỉ ghi nhãn)"}` : "",
      schemeOf(s.date) ? `trùng khuyến mãi ×${fmtFixed(history.schemeMultiplier, 2)}${history.schemeLearned ? "" : " (chưa học được)"}` : "",
      fixedKeys.has(`${s.date}|${toHhmm(s.start)}`) ? "OPS đặt tay" : ""
    ].filter(Boolean);
    return {
      date: s.date,
      startTime: toHhmm(s.start),
      endTime: toHhmm(s.end),
      hours: s.hours,
      expectedGmv: Math.round(exp),
      targetGmv: target,
      bucket: s.bucket,
      reason: reasonParts.join(" · "),
      highExpectation: target > exp * (s.bucket === "daily" ? P.highExpectationRatio : P.highExpectationRatioCamp),
      fixed: fixedKeys.has(`${s.date}|${toHhmm(s.start)}`),
      dayLabel: dayLabelOf(s.date)
    };
  }).sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

  // Khả thi target: chạy tiếp thuật toán tới khi dự báo chạm target (tối đa 2× cam kết).
  let hoursToHitTarget: number | null = null;
  if (c.targetGmv > 0) {
    if (forecastGmv >= c.targetGmv) hoursToHitTarget = all.reduce((a, s) => a + s.hours, 0);
    else if (stopAtTarget) hoursToHitTarget = null; // đã chạy hết sức chứa mà chưa chạm
    else {
      const ext = greedy(Math.max(committed * P.hoursToHitMultiplier, committed + 40));
      const hit = ext.curve.find((p) => p.gmv >= c.targetGmv);
      hoursToHitTarget = hit ? hit.hours : null;
    }
  }

  const totalHours = all.reduce((a, s) => a + s.hours, 0);
  if (stopAtTarget) {
    if (forecastGmv >= c.targetGmv) notes.push(`Xếp theo target: cần ${totalHours.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}h để dự báo đạt ${fmtM(c.targetGmv)}${committed > 0 ? ` (cam kết ${committed}h → ${totalHours > committed ? "thiếu" : "dư"} ${Math.abs(totalHours - committed).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}h)` : ""}.`);
    else notes.push(`Xếp theo target: xếp kín chỗ (${totalHours.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}h trong khung giờ / tối đa ca/ngày) vẫn chỉ dự báo ${fmtM(forecastGmv)} / ${fmtM(c.targetGmv)} — target vượt năng lực theo lịch sử; nới khung giờ, tăng CVR/AOV hoặc hạ target.`);
  } else if (committed > 0 && totalHours + 0.01 < committed) notes.push(`Chỉ xếp được ${totalHours.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}h / ${committed}h — hết chỗ trong khung giờ hoặc chạm tối đa ca/ngày; nới khung hoặc số ca/ngày.`);
  if (c.targetGmv > 0 && !stopAtTarget) {
    const gap = c.targetGmv - forecastGmv;
    if (gap > 0) notes.push(hoursToHitTarget ? `Dự báo thiếu ${fmtM(gap)} so với target — cần ~${Math.ceil(hoursToHitTarget)}h (thay vì ${committed}h) theo cùng cách xếp.` : `Dự báo thiếu ${fmtM(gap)} so với target — thêm giờ trong khung giờ hiện có cũng không đạt được; cần tăng CVR/AOV hoặc hạ target.`);
    else notes.push(`Dự báo vượt target ${fmtM(-gap)} — có dư địa giảm giờ hoặc nâng target.`);
  }
  // Lịch sử mượn luôn kẹp ở "low" bất kể agency có bao nhiêu ca: `enough` đã là false nên nhánh đầu
  // đúng sẵn, nhưng ghi rõ ra đây để lần sau ai sửa `enough` không vô tình thổi nó lên "high".
  const confidence: SuggestResult["confidence"] = history.borrowedFrom
    ? "low"
    : !history.enough
      ? history.sessions > 0 ? "low" : "none"
      : history.sessions >= 100 && history.months >= 3 ? "high" : "medium";

  return {
    slots,
    totalHours,
    forecastGmv: Math.round(forecastGmv),
    marginal: main.curve,
    hoursToHitTarget,
    targetGapGmv: c.targetGmv > 0 ? Math.round(c.targetGmv - forecastGmv) : 0,
    confidence,
    notes
  };
}

// Dự báo GMV cho một lưới ca đã có (không xếp gì thêm) — cùng công thức với gợi ý, để "Chia target"
// trên lưới ops tự vẽ ra cùng một con số với lưới engine vẽ. Không có lịch sử → trả toàn 0, người
// gọi tự rơi về chia theo giờ.
export function estimateSlots(
  history: HistorySummary,
  slots: { date: string; startTime: string; endTime: string }[],
  ctx: Pick<SuggestConstraints, "camp" | "events" | "schemes" | "calibration">
): number[] {
  if (history.brandGmvPerHour <= 0) return slots.map(() => 0);
  const look = blockLookup(history, ctx.calibration);
  const eventByDate = new Map<string, CalendarEvent>();
  for (const e of ctx.events ?? []) if (!eventByDate.has(e.date)) eventByDate.set(e.date, e);
  const dayFactor = (date: string) => {
    const e = eventByDate.get(date);
    const sch = (ctx.schemes ?? []).some((r) => date >= r.start && date <= r.end);
    return (e ? history.eventMultipliers[e.kind] : 1) * (sch ? history.schemeMultiplier : 1);
  };
  // Ca qua nửa đêm (21:00–00:00, 21:00–00:30): giờ kết thúc nhỏ hơn giờ bắt đầu ⇒ cộng 24h. Trước đây độ dài ra âm nên dự báo = 0
  // và cả lưới thiếu dự báo của mọi ca tối muộn (07/10: CROCS T10 16/86 ca → "thiếu 6% so với target" sai chiều).
  const parsed = slots.map((s) => {
    const start = toMin(s.startTime);
    let end = toMin(s.endTime);
    if (end <= start) end += 24 * 60;
    return { ...s, start, end, bucket: resolveCampBucketType(s.date, history.platform, ctx.camp) };
  });
  return parsed.map((s) => {
    const hours = (s.end - s.start) / 60;
    if (hours <= 0) return 0;
    const { gph } = expectedGphFor(s.start, s.end, history, look, s.bucket);
    const before = parsed.filter((x) => x.date === s.date && x.start < s.start);
    const hoursBefore = before.reduce((a, x) => a + Math.max(0, (x.end - x.start) / 60), 0);
    const goal = history.campHoursPerDay[s.bucket];
    const dim = goal > 0 && hoursBefore + hours <= goal + 0.01 ? 1 : history.diminishing[Math.min(before.length, history.diminishing.length - 1)];
    return gph * campFactor(history, s.bucket, s.date) * dim * dayFactor(s.date) * hours;
  });
}
