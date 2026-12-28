import { channelPlatform, platformOf, type SchedulePlatform } from "../reportPlatform";
import { LiveSession } from "../../types";
import { CampDayBucket, ddayPosition, getCampaignDayInfo, campPosition } from "../campaignDays";
import { sessionDurationHours } from "../pnl";
import { assertOnePlatform } from "../platforms/perf";
import { fmtFixed } from "../format";
import type { EngineParams } from "../scheduling/engineParams";
import { floorGroupAmounts, type GroupAmounts } from "../scheduling/campFloor";
import { isCountable, sessionHours } from "./hostPerformance";
import { TargetWeightModel, targetWeightModel, targetWeights } from "./slotInsights";

// ENGINE CHIA TARGET CA v2 (2026-10-09) — chia Target GMV tháng của một kênh (brand × sàn) xuống từng ca của Kế Hoạch Tháng.
// Toàn hàm thuần, test ở tests/allocationModel.test.ts; tham số chỉnh ở AI Training Center (EngineParams `alloc*`), cũng ở đó
// có bảng backtest để thấy mỗi lần vặn tham số sai số đổi ra sao.
//
// Trọng số ca = số giờ × exp(loại ngày + khung giờ bắt đầu + vị trí ngày trong đợt Mid-Month/Pay Day). Ba nhóm hệ số được fit ĐỒNG
// THỜI bằng hồi quy Poisson có phạt ridge (mô hình nhân), mỗi tháng một mức nền riêng nên tháng yếu (T9) không kéo lệch hệ số.
// Sau đó trộn với cách cũ (`targetWeights` của slotInsights) — hai cách sai theo hướng khác nhau nên trung bình bù cho nhau.
//
// Số đo backtest walk-forward (CROCS TikTok T8+T9, chỉ dùng tháng TRƯỚC để đoán tháng sau, chia đúng tổng tháng; sai số tuyệt đối
// ÷ GMV thật theo ca): chia theo giờ 27,2% · cách cũ 22,8% · công thức nhân hệ số gộp biên 23,0–23,3% · GLM 22,0% · trộn 50/50 21,8%.
// Mỗi nhóm hệ số đóng góp ~1,3 điểm %; cả hai ~3 điểm %. Phần sai số còn lại (~22%, trần fit ngay trên tháng test 18%) là nhiễu từng
// ca. Đã thử và KHÔNG giúp (đừng thử lại không có lý do mới): thứ trong tuần, tuần trong tháng, tương tác loại ngày × khung, ô trực
// tiếp khi n ≥ 5, vị trí ngày trong D-Day (*), log giờ, trọng số tháng gần, cắt ngoại lệ, cập nhật bằng nửa đầu tháng, học chung nhiều brand.
// Đo lại "thứ trong tuần" 06/11 (user nghi T7–CN bị target thấp): 5 kênh × T8–T10, 14 tháng-kênh — thêm hệ số T7–CN (ngày Daily, so
// trong cùng khung, co về 1) sai số ca 28,60% → 28,57–28,61%, theo ngày 21,5% → 21,6%. GMV/giờ T7–CN ÷ T2–T6 cùng khung: CROCS 0,99,
// VERA Shopee 1,06, VERA TikTok 1,08, Franklin TikTok 0,87 — đổi dấu giữa các tháng (VERA TikTok 0,70–1,30). Vẫn không giúp.
// 08/11 (user hỏi lại "T7–CN traffic cao sao chia như Daily"): đưa hệ số T7–CN vào chính GLM (`allocUseWeekend`, co riêng
// `allocWeekendRidge`, cũng nhân vào nửa "cách cũ" của phần trộn). Mô tả thô gộp kênh: GMV/giờ ×1,03 (95%: 0,96–1,11), lượt xem/giờ
// ×1,04. Hệ số GLM học được (đã khử tháng + khung): CROCS 0,96, Franklin TT 0,91, VERA TT 1,04, JOCKEY TT 1,03, VERA Shopee 1,00.
// Backtest 6 kênh tháng đủ ngày: tắt ca 28,60% / ngày 21,48%; bật co 0→150: ca 28,76→28,59%, ngày 21,96→21,53% ⇒ mặc định TẮT.
// (*) 04/12/2026 BẬT lại vị trí D-Day (`allocUseDdayPos`): bài đo cũ chỉ CROCS (vị trí gần 1 thật: 0,95/1,02/1,02), còn tháng chỉ có
// một phần đợt (T1: 1/1 + 31/1 = D-2 của 2.2) thì gộp cả đợt chấm 31/1 như ngày đôi. Backtest walk-forward v2 T8–T11 (sai số ca / ngày):
// VERA Shopee 45,7→40,8% / 36,1→31,0%; VERA TikTok 34,3→33,6 / 25,2→24,2; Franklin TikTok 68,9→68,8 / 54,7→52,8; CROCS 27,4→27,5 /
// 21,0→21,4 (nhiễu). Mô phỏng tháng thiếu D-1: sai số ngày D-Day VERA Shopee 18,0→7,4%, VERA TikTok 5,5→4,0%.

type BucketOf = (date: string) => CampDayBucket;
export type SlotLike = { date: string; startTime: string; endTime: string };
export type AllocParams = Pick<EngineParams, "allocEnsembleShare" | "allocRidge" | "allocMinMonths" | "allocUseBand" | "allocUseCampPos"> &
  Partial<Pick<EngineParams, "allocUseDdayPos" | "allocUseWeekend" | "allocWeekendRidge" | "allocFloorDday" | "allocFloorMidmonth" | "allocFloorPayday" | "allocProfileMode" | "allocProfileShrinkH" | "allocProfileMargin" | "allocProfileMinFolds">>;

/** T7–CN của NGÀY DAILY (ngày Campaign rơi vào cuối tuần không tính — hệ số loại ngày đã lo). */
const WEEKEND_DOW = new Set([0, 6]);
export const isWeekendDate = (date: string): boolean => WEEKEND_DOW.has(new Date(`${date}T00:00:00`).getDay());

/** Khung theo GIỜ BẮT ĐẦU ca. Ranh giới không ảnh hưởng độ chính xác (21,9–22,5% với mọi cách cắt đã thử) — chọn theo vận hành. */
export const ALLOC_BAND_LABEL = ["Sáng (đến 11h)", "Trưa 11–14h", "Chiều 14–18h", "Giờ vàng 18–21h", "Đêm từ 21h"] as const;
const BAND_CUTS = [11, 14, 18, 21];
const BANDS = ALLOC_BAND_LABEL.length;
export const allocBand = (startTime: string): number => {
  const h = Number(startTime.slice(0, 2)) + Number(startTime.slice(3, 5) || 0) / 60;
  if (h < 6) return BANDS - 1; // 0–6h là đêm khuya hôm trước
  return BAND_CUTS.filter((cut) => h >= cut).length;
};

/** Lịch sử luôn xếp loại theo lịch cố định (quy ước 07/10: khung camp nhập tay của THÁNG ĐANG LẬP không áp lên tháng cũ). */
const bucketOfFixed = (platform: SchedulePlatform): BucketOf => (d) => getCampaignDayInfo(d, platform)?.type ?? "daily";

const MIN_ROWS = 15;
const POS = 3;
const isPosBucket = (b: CampDayBucket) => b === "midmonth" || b === "payday";

interface Row { month: string; bucket: CampDayBucket; band: number; pos: number; dpos: number; wkd: boolean; hours: number; y: number }

/** Vị trí D-Day (0 = D-2 … 2 = ngày đôi) — xem `ddayPosition` ở campaignDays. */
const ddayPos = (date: string, platform: SchedulePlatform): number => Math.min(POS - 1, ddayPosition(date, platform));

/** Vị trí 0..2 trong đợt từ lịch cố định; ngày camp tay (ngoài lịch) thì -1 và để caller xếp theo thứ tự ngày. */
const calendarPos = (date: string, bucket: CampDayBucket, platform: SchedulePlatform): number => {
  if (!isPosBucket(bucket)) return -1;
  const info = getCampaignDayInfo(date, platform);
  return info && info.type === bucket ? Math.min(POS - 1, campPosition(info)) : -1;
};

const validHistory = (s: LiveSession) => !s.excludedFromReports && s.status === "Completed" && isCountable(s) && (s.actualGmv ?? 0) > 0 && sessionHours(s) > 0.5;

export interface AllocationModel {
  /** Sàn của lịch sử đã học — quyết định lịch Campaign khi chấm ca. */
  platform: SchedulePlatform;
  /** Hệ số so với ngày thường (=1). */
  bucket: Record<CampDayBucket, number>;
  /** Hệ số từng khung, chuẩn hoá để trung bình theo giờ lịch sử = 1. Tắt khung ⇒ toàn 1. */
  band: number[];
  bandSessions: number[];
  /** Hệ số vị trí ngày 1/2/3 trong đợt Mid-Month/Pay Day, chuẩn hoá trung bình = 1. Tắt ⇒ toàn 1. */
  pos: number[];
  /** Hệ số ngày D-2 / D-1 / ngày đôi so với D-Day trung bình (chuẩn hoá trung bình theo giờ = 1). Tắt ⇒ toàn 1. */
  ddayPos: number[];
  ddayPosSessions: number[];
  useDdayPos: boolean;
  /** Hệ số T7–CN ngày Daily so với T2–T6 ngày Daily (=1 khi tắt). */
  weekend: number;
  /** Số ca Daily T7–CN / T2–T6 trong lịch sử đã học. */
  weekendSessions: { weekend: number; weekday: number };
  useWeekend: boolean;
  months: string[];
  sessions: number;
  useBand: boolean;
  useCampPos: boolean;
  /** log-hệ số thô, đúng thứ tự cột — dùng để tính trọng số. */
  coef: { bucket: Record<CampDayBucket, number>; band: number[]; pos: number[]; ddayPos: number[]; weekend: number };
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    const d = M[i][i] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r][i] / d;
      if (f) for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
    }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-12));
}

/** Hồi quy Poisson (quasi) có phạt ridge: y ~ exp(β·x) · giờ, mỗi tháng một mức nền (không phạt). */
export function fitAllocationModel(history: LiveSession[], month: string, params: AllocParams): AllocationModel | null {
  const rows: Row[] = history
    .filter((s) => s.date < `${month}-01` && validHistory(s))
    .map((s) => {
      const platform = platformOf(s);
      const bucket = bucketOfFixed(platform)(s.date);
      return { month: s.date.slice(0, 7), bucket, band: allocBand(s.startTime), pos: Math.max(0, calendarPos(s.date, bucket, platform)), dpos: bucket === "dday" ? ddayPos(s.date, platform) : -1, wkd: bucket === "daily" && isWeekendDate(s.date), hours: sessionDurationHours(s.startTime, s.endTime), y: s.actualGmv / 1e6 };
    })
    .filter((r) => r.hours > 0);
  const months = [...new Set(rows.map((r) => r.month))].sort();
  if (months.length < Math.max(1, params.allocMinMonths) || rows.length < MIN_ROWS) return null;

  const { allocUseBand: useBand, allocUseCampPos: useCampPos } = params;
  const useWeekend = params.allocUseWeekend ?? false;
  const useDdayPos = params.allocUseDdayPos ?? false;
  const weekendRidge = params.allocWeekendRidge ?? params.allocRidge;
  const nMonth = months.length - 1;
  const cols = 1 + nMonth + 3 + (useBand ? BANDS : 0) + (useCampPos ? POS : 0) + (useDdayPos ? POS : 0) + (useWeekend ? 1 : 0);
  const pen = new Array<number>(cols).fill(0);
  const x = rows.map((r) => {
    const v = new Array<number>(cols).fill(0);
    let c = 0;
    v[c++] = 1;
    for (let m = 1; m < months.length; m++) v[c++] = r.month === months[m] ? 1 : 0;
    for (const b of ["dday", "midmonth", "payday"] as CampDayBucket[]) { pen[c] = params.allocRidge; v[c++] = r.bucket === b ? 1 : 0; }
    if (useBand) for (let k = 0; k < BANDS; k++) { pen[c] = params.allocRidge; v[c++] = r.band === k ? 1 : 0; }
    if (useCampPos) for (let p = 0; p < POS; p++) { pen[c] = params.allocRidge; v[c++] = isPosBucket(r.bucket) && r.pos === p ? 1 : 0; }
    if (useDdayPos) for (let p = 0; p < POS; p++) { pen[c] = params.allocRidge; v[c++] = r.dpos === p ? 1 : 0; }
    if (useWeekend) { pen[c] = weekendRidge; v[c] = r.wkd ? 1 : 0; }
    return v;
  });
  const off = rows.map((r) => Math.log(r.hours));
  let beta = new Array<number>(cols).fill(0);
  beta[0] = Math.log(rows.reduce((a, r) => a + r.y, 0) / rows.reduce((a, r) => a + r.hours, 0));
  for (let it = 0; it < 30; it++) {
    const A = Array.from({ length: cols }, () => new Array<number>(cols).fill(0));
    const b = new Array<number>(cols).fill(0);
    let mw = 0;
    rows.forEach((r, i) => {
      const eta = x[i].reduce((a, v, j) => a + v * beta[j], 0) + off[i];
      const mu = Math.exp(Math.min(eta, 40));
      mw += mu;
      const z = eta - off[i] + (r.y - mu) / mu;
      for (let j = 0; j < cols; j++) {
        if (!x[i][j]) continue;
        b[j] += mu * z;
        for (let k = 0; k < cols; k++) if (x[i][k]) A[j][k] += mu;
      }
    });
    mw /= rows.length;
    // λ tính theo đơn vị "quan sát ảo" nên nhân với trọng số trung bình
    for (let j = 0; j < cols; j++) A[j][j] += pen[j] * mw;
    beta = solve(A, b);
    if (beta.some((v) => !Number.isFinite(v))) return null;
  }

  let c = 1 + nMonth;
  const coefBucket: Record<CampDayBucket, number> = { daily: 0, dday: beta[c++], midmonth: beta[c++], payday: beta[c++] };
  const coefBand = useBand ? beta.slice(c, (c += BANDS)) : new Array<number>(BANDS).fill(0);
  const coefPos = useCampPos ? beta.slice(c, (c += POS)) : new Array<number>(POS).fill(0);
  const coefDdayPos = useDdayPos ? beta.slice(c, (c += POS)) : new Array<number>(POS).fill(0);
  const coefWeekend = useWeekend ? beta[c] : 0;

  // Chuẩn hoá hệ số hiển thị: trung bình theo giờ lịch sử = 1 (hệ số thô chỉ có nghĩa tương đối).
  const hrs = rows.reduce((a, r) => a + r.hours, 0);
  const bandMean = rows.reduce((a, r) => a + r.hours * Math.exp(coefBand[r.band]), 0) / hrs;
  const posRows = rows.filter((r) => isPosBucket(r.bucket));
  const posHrs = posRows.reduce((a, r) => a + r.hours, 0);
  const posMean = posHrs > 0 ? posRows.reduce((a, r) => a + r.hours * Math.exp(coefPos[r.pos]), 0) / posHrs : 1;
  // Hệ số vị trí D-Day chuẩn hoá để trung bình theo giờ lịch sử của các ngày D-Day = 1, và dồn phần chung vào hệ số loại ngày
  // "dday" — nhờ vậy `bucket.dday` vẫn đọc như trước (D-Day trung bình so với ngày thường), còn ngày lẻ trong đợt lệch theo vị trí.
  const dRows = rows.filter((r) => r.dpos >= 0);
  const dHrs = dRows.reduce((a, r) => a + r.hours, 0);
  const dMean = useDdayPos && dHrs > 0 ? dRows.reduce((a, r) => a + r.hours * Math.exp(coefDdayPos[r.dpos]), 0) / dHrs : 1;
  const coefDdayPosN = coefDdayPos.map((v) => v - Math.log(dMean));
  coefBucket.dday += Math.log(dMean);
  return {
    platform: channelPlatform(history),
    bucket: { daily: 1, dday: Math.exp(coefBucket.dday), midmonth: Math.exp(coefBucket.midmonth), payday: Math.exp(coefBucket.payday) },
    band: coefBand.map((v) => Math.exp(v) / bandMean),
    bandSessions: Array.from({ length: BANDS }, (_, k) => rows.filter((r) => r.band === k).length),
    pos: coefPos.map((v) => Math.exp(v) / posMean),
    ddayPos: coefDdayPosN.map((v) => Math.exp(v)),
    ddayPosSessions: Array.from({ length: POS }, (_, p) => dRows.filter((r) => r.dpos === p).length),
    useDdayPos,
    weekend: Math.exp(coefWeekend),
    weekendSessions: { weekend: rows.filter((r) => r.wkd).length, weekday: rows.filter((r) => r.bucket === "daily" && !r.wkd).length },
    useWeekend,
    months,
    sessions: rows.length,
    useBand,
    useCampPos,
    coef: { bucket: coefBucket, band: coefBand, pos: coefPos, ddayPos: coefDdayPosN, weekend: coefWeekend }
  };
}

/** Trọng số chia target của từng ca theo mô hình đã fit. `bucketOf` của các ca có thể mang khung camp nhập tay của tháng. */
export function glmWeights(slots: SlotLike[], model: AllocationModel, bucketOf: BucketOf): number[] {
  // Ngày camp ngoài lịch cố định (khung nhập tay): vị trí = thứ tự ngày trong chính lưới.
  const campDays = new Map<string, string[]>();
  for (const s of slots) {
    const b = bucketOf(s.date);
    if (!isPosBucket(b) || calendarPos(s.date, b, model.platform) >= 0) continue;
    const l = campDays.get(b) ?? [];
    if (!l.includes(s.date)) l.push(s.date);
    campDays.set(b, l.sort());
  }
  return slots.map((s) => {
    const b = bucketOf(s.date);
    let logw = model.coef.bucket[b] + model.coef.band[allocBand(s.startTime)];
    if (b === "daily" && model.coef.weekend && isWeekendDate(s.date)) logw += model.coef.weekend;
    if (isPosBucket(b)) {
      const cal = calendarPos(s.date, b, model.platform);
      const p = cal >= 0 ? cal : Math.min(POS - 1, Math.max(0, (campDays.get(b) ?? []).indexOf(s.date)));
      logw += model.coef.pos[p];
    }
    // D-Day: chỉ ngày thuộc lịch cố định mới có vị trí; khung D-Day nhập tay giữ hệ số trung bình (không đoán vị trí).
    if (b === "dday" && model.coef.ddayPos) {
      const p = ddayPos(s.date, model.platform);
      if (p >= 0) logw += model.coef.ddayPos[p];
    }
    return sessionDurationHours(s.startTime, s.endTime) * Math.exp(Math.max(-5, Math.min(5, logw)));
  });
}

// ---------------------------------------------------------------------------
// HỒ SƠ ACCOUNT (01/12/2026) — GMV/giờ thật theo "lớp ngày" của CHÍNH kênh (brand × sàn)
// ---------------------------------------------------------------------------
// Lớp ngày = Daily · D-Day vị trí 0/1/2 (2 = ngày đôi) · Mid-Month 13/14/15 · Pay Day 23/24/25. Trọng số ca = giờ × GMV/giờ của lớp
// (co về GMV/giờ chung của loại ngày khi lớp có ít giờ). Khác v2: không có hệ số khung giờ, nhưng mỗi ngày trong đợt có mức riêng
// (VERA Shopee: ngày đôi gấp 2–3 lần ngày liền trước, GLM v2 gộp cả đợt nên không thấy).
// Backtest walk-forward 01/12 (docs/TARGET_RULES_PER_ACCOUNT.md §7): gộp 4 kênh KHÔNG hơn v2, nhưng hơn rõ ở VERA Shopee / VERA TikTok /
// Franklin TikTok và kém ở CROCS TikTok ⇒ không thay v2, mà để cổng `profileGate` chọn hồ sơ theo từng kênh bằng chính lịch sử của kênh.
// Cổng chạy thật trên 6 kênh (01/12, có áp sàn camp cho cả hai bên): chỉ VERA Shopee qua cổng (4/4 tháng thử, sai số ca 44,6% → 36–40% tuỳ giờ ảo);
// VERA TikTok hơn có 0,9 điểm %, Franklin TikTok thắng 1/2, CROCS 0/4 ⇒ v2; Franklin Shopee và FUJIWA chưa đủ tháng thử ⇒ v2.
// Quét giờ ảo (0/3/6/10/20): VERA Shopee 36,5/37,4/38,3/39,2/40,8% — chọn 5; ≥ 20 thì Franklin TikTok (chỉ 2 tháng thử) đổi quyết định ⇒ nhiễu.

export interface AccountProfile {
  platform: SchedulePlatform;
  /** Tổng GMV (đồng) và giờ của từng lớp ngày trong lịch sử. */
  cls: Record<string, { g: number; h: number }>;
  bucket: Partial<Record<CampDayBucket, { g: number; h: number }>>;
  /** GMV/giờ chung của kênh (đồng). */
  overall: number;
  months: string[];
  sessions: number;
  /** Số giờ "ảo" kéo lớp ít giờ về mức chung của loại ngày. */
  shrinkH: number;
}

const campClassKey = (bucket: CampDayBucket, pos: number): string => (bucket === "daily" ? "daily" : `${bucket}${Math.min(POS - 1, Math.max(0, pos))}`);
const spanPos = (date: string, bucket: CampDayBucket, platform: SchedulePlatform): number => {
  const info = getCampaignDayInfo(date, platform);
  return info && info.type === bucket ? campPosition(info) : -1;
};

export function fitAccountProfile(history: LiveSession[], month: string, params: AllocParams): AccountProfile | null {
  const rows = history
    .filter((s) => s.date < `${month}-01` && validHistory(s))
    .map((s) => ({ month: s.date.slice(0, 7), bucket: bucketOfFixed(platformOf(s))(s.date), date: s.date, hours: sessionDurationHours(s.startTime, s.endTime), g: s.actualGmv }))
    .filter((r) => r.hours > 0);
  const months = [...new Set(rows.map((r) => r.month))].sort();
  if (months.length < Math.max(1, params.allocMinMonths) || rows.length < MIN_ROWS) return null;
  const cls: AccountProfile["cls"] = {};
  const bucket: AccountProfile["bucket"] = {};
  let G = 0;
  let H = 0;
  for (const r of rows) {
    const key = campClassKey(r.bucket, spanPos(r.date, r.bucket, channelPlatform(history)));
    const c = (cls[key] ??= { g: 0, h: 0 });
    c.g += r.g; c.h += r.hours;
    const b = (bucket[r.bucket] ??= { g: 0, h: 0 });
    b.g += r.g; b.h += r.hours;
    G += r.g; H += r.hours;
  }
  if (!(H > 0) || !(G > 0)) return null;
  return { platform: channelPlatform(history), cls, bucket, overall: G / H, months, sessions: rows.length, shrinkH: Math.max(0, params.allocProfileShrinkH ?? 5) };
}

/** GMV/giờ (đồng) kỳ vọng của lớp ngày — chỗ duy nhất tính, dùng cho cả trọng số và bảng hiển thị. */
export function profileRate(profile: AccountProfile, bucket: CampDayBucket, pos: number): number {
  const b = profile.bucket[bucket];
  const prior = b && b.h > 0 ? b.g / b.h : profile.overall;
  const c = profile.cls[campClassKey(bucket, pos)];
  const m = profile.shrinkH;
  return ((c?.g ?? 0) + m * prior) / ((c?.h ?? 0) + m || 1);
}

/** Trọng số chia target của từng ca theo hồ sơ (chưa áp sàn camp). Ngày camp ngoài lịch cố định (khung nhập tay): vị trí = thứ tự ngày trong lưới. */
export function profileWeights(slots: SlotLike[], profile: AccountProfile, bucketOf: BucketOf): number[] {
  const campDays = new Map<string, string[]>();
  for (const s of slots) {
    const b = bucketOf(s.date);
    if (b === "daily" || spanPos(s.date, b, profile.platform) >= 0) continue;
    const l = campDays.get(b) ?? [];
    if (!l.includes(s.date)) l.push(s.date);
    campDays.set(b, l.sort());
  }
  return slots.map((s) => {
    const b = bucketOf(s.date);
    const cal = b === "daily" ? 0 : spanPos(s.date, b, profile.platform);
    const pos = b === "daily" ? 0 : cal >= 0 ? cal : (campDays.get(b) ?? []).indexOf(s.date);
    return sessionDurationHours(s.startTime, s.endTime) * profileRate(profile, b, pos);
  });
}

// --- Cổng chọn hồ sơ theo kênh ---------------------------------------------

export interface ProfileGate {
  use: boolean;
  /** Số tháng thử đủ điều kiện (cả v2 và hồ sơ đều chia được). */
  folds: number;
  /** Số tháng hồ sơ có sai số ca thấp hơn v2. */
  wins: number;
  /** Sai số ca trung bình các tháng thử (đơn vị tỷ lệ, 0,3 = 30%). */
  v2: number | null;
  profile: number | null;
  reason: string;
}

const GATE_WIN_SHARE = 0.6;

/** Luật cổng — một chỗ, cho cả engine lẫn thẻ AI Training Center: hồ sơ thắng ≥ 60% số tháng thử VÀ sai số ca trung bình thấp hơn v2 ≥ margin. */
export function decideProfileFromFolds(folds: BacktestFold[], params: AllocParams): ProfileGate {
  const mode = params.allocProfileMode ?? 1;
  const minFolds = Math.max(1, params.allocProfileMinFolds ?? 2);
  const margin = params.allocProfileMargin ?? 0.02;
  const pairs = folds.filter((f) => f.slot.v2 != null && f.slot.profile != null);
  const n = pairs.length;
  const v2 = n ? pairs.reduce((a, f) => a + f.slot.v2!, 0) / n : null;
  const profile = n ? pairs.reduce((a, f) => a + f.slot.profile!, 0) / n : null;
  const wins = pairs.filter((f) => f.slot.profile! < f.slot.v2!).length;
  const base = { folds: n, wins, v2, profile };
  if (mode === 0) return { ...base, use: false, reason: "Đã tắt hồ sơ account" };
  if (mode >= 2) return { ...base, use: true, reason: "Ép dùng hồ sơ account" };
  if (n < minFolds) return { ...base, use: false, reason: `Chưa đủ tháng để thử (${n}/${minFolds}) — dùng cách mặc định` };
  if (wins < Math.ceil(GATE_WIN_SHARE * n)) return { ...base, use: false, reason: `Hồ sơ chỉ hơn cách mặc định ${wins}/${n} tháng thử — dùng cách mặc định` };
  if (v2! - profile! < margin) return { ...base, use: false, reason: `Chỉ hơn cách mặc định ${fmtFixed((v2! - profile!) * 100, 1)} điểm % (cần ≥ ${fmtFixed(margin * 100, 0)})` };
  return { ...base, use: true, reason: `Hơn cách mặc định ${wins}/${n} tháng, sai số ${fmtFixed(profile! * 100, 1)}% so với ${fmtFixed(v2! * 100, 1)}%` };
}

const gateCache = new Map<string, ProfileGate>();

/** Dấu vân tay nhẹ của dữ liệu quá khứ (để nhớ tạm cổng quyết định) — không phải số liệu hiệu suất để hiển thị. */
function dataHash(rows: LiveSession[]): number {
  let h = 0;
  for (const s of rows) h = (Math.imul(h, 31) ^ Math.round(s.actualGmv / 1000)) | 0;
  return h;
}

/** Chạy backtest walk-forward của chính kênh rồi áp `decideProfileFromFolds`. Có nhớ tạm theo (kênh, tháng, lượng dữ liệu, tham số). */
export function profileGate(history: LiveSession[], month: string, params: AllocParams): ProfileGate {
  const mode = params.allocProfileMode ?? 1;
  if (mode !== 1) return decideProfileFromFolds([], params);
  const past = history.filter((s) => s.date < `${month}-01` && validHistory(s));
  const key = [past[0]?.brandId, past[0]?.platform, month, past.length, dataHash(past), params.allocMinMonths, params.allocEnsembleShare, params.allocRidge, params.allocUseBand, params.allocUseCampPos, params.allocUseDdayPos, params.allocFloorDday, params.allocFloorMidmonth, params.allocFloorPayday, params.allocProfileShrinkH, params.allocProfileMargin, params.allocProfileMinFolds].join("|");
  const hit = gateCache.get(key);
  if (hit) return hit;
  const prepared = prepareBacktest(past, Math.max(1, params.allocMinMonths));
  const res = scoreBacktest(prepared, { ...params, allocProfileMode: 0 }, "9999-12-31");
  const g = decideProfileFromFolds(res.folds, params);
  if (gateCache.size > 40) gateCache.clear();
  gateCache.set(key, g);
  return g;
}

/** Bộ chia đang dùng thật: v2 trộn cách cũ, hoặc hồ sơ account nếu cổng cho qua. */
export function buildAccountAllocator(history: LiveSession[], month: string, params: AllocParams, old?: TargetWeightModel | null): Allocator | null {
  const a = buildAllocator(history, month, params, old);
  if (!a) return null;
  const profile = fitAccountProfile(history, month, params);
  if (!profile) return { ...a, gate: { use: false, folds: 0, wins: 0, v2: null, profile: null, reason: "Chưa đủ lịch sử để lập hồ sơ — dùng cách mặc định" } };
  const gate = profileGate(history, month, params);
  return { ...a, profile, useProfile: gate.use, gate };
}

// ---------------------------------------------------------------------------
// Bộ chia: mô hình v2 trộn với cách cũ
// ---------------------------------------------------------------------------

export interface Allocator {
  glm: AllocationModel | null;
  old: TargetWeightModel | null;
  /** Tỷ trọng mô hình v2 trong phần trộn (0 = chỉ cách cũ, 1 = chỉ v2). */
  share: number;
  /** Sàn target/giờ ngày camp so với ngày thường (luật vận hành — xem applyCampFloor). */
  floors: Partial<Record<CampDayBucket, number>>;
  /** Hồ sơ account (xem fitAccountProfile). Chỉ có khi dựng bằng buildAccountAllocator. */
  profile: AccountProfile | null;
  /** Kênh này đang chia theo hồ sơ account (cổng walk-forward cho qua hoặc ép bật). */
  useProfile: boolean;
  gate: ProfileGate | null;
}

/** `old` truyền vào (kể cả null) để backtest không dựng lại mô hình cũ mỗi lần vặn tham số. Không có gì để chia ⇒ null. */
export function buildAllocator(history: LiveSession[], month: string, params: AllocParams, old?: TargetWeightModel | null): Allocator | null {
  assertOnePlatform(history, "buildAllocator");
  const oldModel = old !== undefined ? old : targetWeightModel(history, month, bucketOfFixed(channelPlatform(history)));
  const glm = fitAllocationModel(history, month, params);
  if (!glm && !oldModel) return null;
  return {
    glm,
    old: oldModel,
    share: Math.min(1, Math.max(0, params.allocEnsembleShare)),
    floors: { dday: params.allocFloorDday ?? 0, midmonth: params.allocFloorMidmonth ?? 0, payday: params.allocFloorPayday ?? 0 },
    profile: null,
    useProfile: false,
    gate: null
  };
}

const normalize = (w: number[]): number[] => {
  const s = w.reduce((a, b) => a + b, 0);
  return s > 0 ? w.map((x) => x / s) : w.map(() => 0);
};

/**
 * Sàn target ngày Campaign (15/11) — luật VẬN HÀNH, không phải dự báo: ngày camp phải nhận target mỗi giờ ít nhất
 * `floor` lần ngày thường. Lịch sử nhiều kênh TikTok cho Mid-Month/Pay Day ngang hoặc dưới ngày thường, nên kế hoạch
 * in ra một ngày "Campaign" thấp hơn ngày thường — không giải thích được với brand. Phần nâng lên lấy từ ca ngày
 * thường nên TỔNG target tháng không đổi; hạ ngày thường lại kéo sàn xuống theo nên lặp vài vòng cho hội tụ.
 * Chỉ áp cho bộ CHIA TARGET. Dự báo (monthForecast) và run-rate không gọi hàm này.
 */
export function applyCampFloor(w: number[], slots: SlotLike[], bucketOf: BucketOf, floors: Partial<Record<CampDayBucket, number>>): number[] {
  const CAMP: CampDayBucket[] = ["dday", "midmonth", "payday"];
  if (!CAMP.some((b) => (floors[b] ?? 0) > 0)) return w;
  const bucket = slots.map((s) => bucketOf(s.date));
  const cur: GroupAmounts = {};
  const hours: GroupAmounts = {};
  slots.forEach((s, i) => {
    cur[bucket[i]] = (cur[bucket[i]] ?? 0) + w[i];
    hours[bucket[i]] = (hours[bucket[i]] ?? 0) + sessionDurationHours(s.startTime, s.endTime);
  });
  const want = floorGroupAmounts(cur, hours, floors);
  if (want === cur) return w;
  const out = w.map((v, i) => {
    const b = bucket[i];
    return (cur[b] ?? 0) > 0 ? (v * (want[b] ?? 0)) / (cur[b] as number) : v;
  });
  return normalize(out);
}

export interface AllocatorWeights {
  glm: number[] | null;
  old: number[] | null;
  /** Trọng số theo hồ sơ account (chưa áp sàn camp); null khi kênh không dùng hồ sơ. */
  profile: number[] | null;
  /** Nguồn của `blended`: hồ sơ account hay v2 trộn cách cũ. */
  source: "v2" | "profile";
  /** Trọng số dùng thật (đã chuẩn hoá tổng 1). Thiếu một nguồn thì dùng nguồn còn lại. */
  blended: number[];
}

export function allocatorWeights(a: Allocator, slots: SlotLike[], bucketOf: BucketOf): AllocatorWeights {
  const glm = a.glm ? normalize(glmWeights(slots, a.glm, bucketOf)) : null;
  if (a.useProfile && a.profile) {
    const profile = normalize(profileWeights(slots, a.profile, bucketOf));
    const oldRaw = a.old ? targetWeights(slots, a.old, bucketOf) : null;
    return { glm, old: oldRaw ? normalize(oldRaw) : null, profile, source: "profile", blended: applyCampFloor(profile, slots, bucketOf, a.floors) };
  }
  // Cách cũ không biết thứ trong tuần ⇒ nhân hệ số T7–CN của v2 vào nó luôn, để phần trộn mang đủ hệ số (không bị chia đôi).
  const wk = a.glm?.coef.weekend ? Math.exp(a.glm.coef.weekend) : 1;
  const oldRaw = a.old ? targetWeights(slots, a.old, bucketOf) : null;
  const old = oldRaw ? normalize(wk === 1 ? oldRaw : oldRaw.map((v, i) => (bucketOf(slots[i].date) === "daily" && isWeekendDate(slots[i].date) ? v * wk : v))) : null;
  const mixed = glm && old ? glm.map((v, i) => a.share * v + (1 - a.share) * old[i]) : glm ?? old ?? slots.map(() => 0);
  const blended = applyCampFloor(mixed, slots, bucketOf, a.floors);
  return { glm, old, profile: null, source: "v2", blended };
}

// ---------------------------------------------------------------------------
// Backtest walk-forward (cùng phương pháp đã dùng để chọn v2) — chạy ngay trong AI Training Center
// ---------------------------------------------------------------------------

export type AllocMethod = "hours" | "old" | "glm" | "v2" | "profile";
export const ALLOC_METHOD_LABEL: Record<AllocMethod, string> = {
  hours: "Chia đều theo giờ",
  old: "Cách đơn giản (loại ngày + khung Daily + vị trí ngày)",
  glm: "Chỉ học hệ số",
  v2: "Trộn 2 cách (mặc định)",
  profile: "Hồ sơ account (GMV/giờ từng ngày)"
};
export const ALLOC_METHODS: AllocMethod[] = ["hours", "old", "glm", "v2", "profile"];

export interface PreparedFold {
  month: string;
  hist: LiveSession[];
  test: LiveSession[];
  old: TargetWeightModel | null;
}

export interface BacktestFold {
  month: string;
  sessions: number;
  historyMonths: number;
  /** Tháng chưa đủ ngày (còn ca chưa diễn ra) — số chỉ để tham khảo. */
  partial: boolean;
  slot: Record<AllocMethod, number | null>;
  day: Record<AllocMethod, number | null>;
}

export interface BacktestResult {
  folds: BacktestFold[];
  /** Cộng tất cả fold (mỗi fold chuẩn hoá về tổng GMV thật của nó rồi cộng sai số tuyệt đối). */
  pooled: Record<AllocMethod, { slot: number; day: number } | null>;
}

const MIN_TEST_SESSIONS = 15;

/** Bước nặng (mô hình cũ có bootstrap) — làm một lần cho mỗi kênh, không làm lại khi vặn tham số. */
export function prepareBacktest(channelSessions: LiveSession[], minMonths: number): PreparedFold[] {
  assertOnePlatform(channelSessions, "prepareBacktest");
  const valid = channelSessions.filter(validHistory);
  const months = [...new Set(valid.map((s) => s.date.slice(0, 7)))].sort();
  const out: PreparedFold[] = [];
  for (const m of months) {
    const test = valid.filter((s) => s.date.slice(0, 7) === m);
    const hist = valid.filter((s) => s.date < `${m}-01`);
    if (test.length < MIN_TEST_SESSIONS || new Set(hist.map((s) => s.date.slice(0, 7))).size < Math.max(1, minMonths)) continue;
    out.push({ month: m, hist, test, old: targetWeightModel(hist, m, bucketOfFixed(channelPlatform(hist))) });
  }
  return out;
}

export function scoreBacktest(prepared: PreparedFold[], params: AllocParams, today: string): BacktestResult {
  const sumAbs: Record<AllocMethod, { slot: number; day: number; y: number } | null> = { hours: null, old: null, glm: null, v2: null, profile: null };
  const folds: BacktestFold[] = [];
  for (const f of prepared) {
    const fixed = bucketOfFixed(channelPlatform(f.test));
    const slots = f.test.map((s) => ({ date: s.date, startTime: s.startTime, endTime: s.endTime }));
    const y = f.test.map((s) => s.actualGmv);
    const Y = y.reduce((a, b) => a + b, 0);
    const hours = normalize(slots.map((s) => sessionDurationHours(s.startTime, s.endTime)));
    const a = buildAllocator(f.hist, f.month, params, f.old);
    const parts = a ? allocatorWeights(a, slots, fixed) : null;
    const pm = fitAccountProfile(f.hist, f.month, params);
    const floors = { dday: params.allocFloorDday ?? 0, midmonth: params.allocFloorMidmonth ?? 0, payday: params.allocFloorPayday ?? 0 };
    const profileW = pm ? applyCampFloor(normalize(profileWeights(slots, pm, fixed)), slots, fixed, floors) : null;
    const weights: Record<AllocMethod, number[] | null> = { hours, old: parts?.old ?? null, glm: parts?.glm ?? null, v2: parts?.blended ?? null, profile: profileW };
    const fold: BacktestFold = {
      month: f.month,
      sessions: f.test.length,
      historyMonths: new Set(f.hist.map((s) => s.date.slice(0, 7))).size,
      partial: f.test.some((s) => s.date > today) || today.slice(0, 7) === f.month,
      slot: { hours: null, old: null, glm: null, v2: null, profile: null },
      day: { hours: null, old: null, glm: null, v2: null, profile: null }
    };
    for (const k of ALLOC_METHODS) {
      const w = weights[k];
      if (!w) continue;
      const alloc = w.map((v) => v * Y);
      const abs = alloc.reduce((acc, v, i) => acc + Math.abs(v - y[i]), 0);
      const byDay = new Map<string, number>();
      f.test.forEach((s, i) => byDay.set(s.date, (byDay.get(s.date) ?? 0) + alloc[i] - y[i]));
      const absDay = [...byDay.values()].reduce((acc, v) => acc + Math.abs(v), 0);
      fold.slot[k] = abs / Y;
      fold.day[k] = absDay / Y;
      const cur = sumAbs[k] ?? { slot: 0, day: 0, y: 0 };
      sumAbs[k] = { slot: cur.slot + abs, day: cur.day + absDay, y: cur.y + Y };
    }
    folds.push(fold);
  }
  const pooled = Object.fromEntries(ALLOC_METHODS.map((k) => [k, sumAbs[k] ? { slot: sumAbs[k]!.slot / sumAbs[k]!.y, day: sumAbs[k]!.day / sumAbs[k]!.y } : null])) as BacktestResult["pooled"];
  return { folds, pooled };
}
