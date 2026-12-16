import { LiveSession, LiveSessionReport } from "../types";
import { dataSourceTier } from "./dataSource";
import { isScheduleOnly } from "./reportPlatform";

// Trạng thái HIỂN THỊ của ca theo giờ thật (audit N1, 0096). DB chỉ ghi 'Completed' khi có số liệu
// hoặc job quét chạy; giữa hai lần đó client tự suy để Bảng Vận Hành / Ca Của Tôi / Sổ Ca không
// hiện "Sắp tới" cho ca đã xong, và có "Đang live" trong khung giờ. 'Cancelled' không bao giờ đổi.
// Ca qua đêm (end <= start) kết thúc vào ngày hôm sau — cùng quy ước session_end_at() trong DB.
function atVn(date: string, hhmm: string, plusDays = 0): number {
  const d = new Date(`${date}T${hhmm.slice(0, 5)}:00+07:00`);
  return d.getTime() + plusDays * 86400000;
}

export function sessionWindowMs(s: Pick<LiveSession, "date" | "startTime" | "endTime">): [number, number] {
  const start = atVn(s.date, s.startTime);
  let end = atVn(s.date, s.endTime);
  if (end <= start) end += 86400000;
  return [start, end];
}

export function effectiveStatus(s: LiveSession, nowMs: number): LiveSession["status"] {
  if (s.status === "Cancelled" || s.status === "Completed") return s.status;
  const [start, end] = sessionWindowMs(s);
  if (nowMs >= end) return "Completed";
  if (nowMs >= start) return endedEarly(s, nowMs) ? "Completed" : "Live Now";
  return "Upcoming";
}

// Ca off sớm đã có kết quả (report "Kết thúc sớm" hoặc file số liệu cho thấy room đã tắt, live ngắn hơn kế hoạch ≥ 10p):
// không chờ tới giờ kế hoạch mới thôi "Đang live" nhấp nháy — hiện luôn % Target.
function endedEarly(s: LiveSession, nowMs: number): boolean {
  if ((s.report?.earlyLeaveMinutes ?? 0) > 0) return true;
  const endMs = s.actualEndAt ? Date.parse(s.actualEndAt) : NaN;
  if (!Number.isFinite(endMs) || endMs > nowMs || !hasSessionData(s)) return false;
  return durationDeviationInfo(s)?.kind === "early";
}

// Trả về ĐÚNG mảng đầu vào khi không ca nào đổi trạng thái — không phải tiết kiệm vài phép map,
// mà để giữ IDENTITY của mảng.
//
// App.tsx tick `nowMs` mỗi 60 giây để "Đang live"/"Đã xong" tự đổi khi mở lâu. Bản cũ luôn
// `.map()` ra mảng mới, nên mỗi phút `sessions` lại là một tham chiếu khác — kéo theo ~33 useMemo
// trong các component con (đều có `sessions` trong mảng dependency) invalidate và tính lại toàn
// bộ, dù 59/60 lần tick chẳng có gì đổi. Giữ identity là cắt đứt đúng dây chuyền đó ngay gốc.
export function withEffectiveStatus(sessions: LiveSession[], nowMs: number): LiveSession[] {
  let changed = false;
  const next = sessions.map((s) => {
    const st = effectiveStatus(s, nowMs);
    if (st === s.status) return s;
    changed = true;
    return { ...s, status: st };
  });
  return changed ? next : sessions;
}

/**
 * Ca đã có số liệu ở DB — CÙNG vế `v_has_data` của `update_session_with_children` (0133): DB không cho dời
 * ngày/giờ của ca này (ranh giới snapshot + đối soát tính theo giờ ca), form Sửa ca khoá sẵn ô ngày/giờ.
 */
export function hasSessionData(s: Pick<LiveSession, "dataSource" | "actualGmv" | "totalViews">): boolean {
  return dataSourceTier(s) !== "manual" || (s.actualGmv ?? 0) > 0 || (s.totalViews ?? 0) > 0;
}

/**
 * Có bằng chứng ca đã THẬT SỰ diễn ra: có số, có report của host, có giờ live thật, hoặc nạp bù từ file.
 * Ca quá giờ tự sang "Completed" (0096) dù có ai live hay không — thiếu bằng chứng thì chưa được coi là đã
 * giao giờ cho brand (Cam kết hợp đồng) hay đã làm công (P&L): đó là ca "chờ xác nhận" — ops up số/nhập
 * report nếu ca có diễn ra, hoặc huỷ ca nếu không.
 */
export function hasLiveEvidence(s: LiveSession): boolean {
  // Sàn chỉ lịch (Website, 20/11): không có file/số nào để làm bằng chứng — ca đã qua giờ (Completed) là đã diễn ra, công tính
  // theo giờ kế hoạch. Có sai khác (đổi người, huỷ) thì sửa ở Cửa sổ ca như mọi ca khác.
  if (isScheduleOnly(s)) return true;
  // Role brand, tháng chưa phát hành: số bị che ⇒ tin cờ của DB (0178), đừng suy từ số rỗng.
  if (s.monthPublished === false && s.liveEvidence !== undefined) return s.liveEvidence;
  return hasSessionData(s) || !!s.report || (s.liveDurationMinutes ?? 0) > 0 || !!s.isBackfill;
}

/**
 * Ca đã qua giờ (Completed), chưa huỷ, chưa có bằng chứng diễn ra — xem `hasLiveEvidence`. Role brand ở tháng
 * chưa phát hành bị view che số (`monthPublished === false`) nên client không tự suy được — dùng cờ `liveEvidence`
 * của view (0178); DB chưa có cờ thì coi là đã chạy như trước.
 */
export function isUnconfirmedPast(s: LiveSession): boolean {
  if (s.status !== "Completed") return false;
  // Tháng chưa phát hành với brand: chỉ biết khi DB gửi cờ bằng chứng (0178). Thiếu cờ (DB cũ) thì như trước — coi là đã chạy.
  if (s.monthPublished === false) return s.liveEvidence === false;
  return !hasLiveEvidence(s);
}

// OT / off sớm theo THỜI LƯỢNG LIVE: `liveDurationMinutes` (tổng thời lượng các room đã TRỪ mốc ca trước, 0078/0153) − thời
// lượng kế hoạch. Team live luôn phải đủ duration đã đặt ⇒ vào trễ thì cuối ca tự OT, nên không có nhãn "vào trễ" riêng; con số
// quan trọng (và là số tính công) là tổng giờ live so với kế hoạch. Khác cách đo bằng giờ kết thúc thật: `actual_end_at` là giờ
// kết thúc MUỘN NHẤT của room nên ca nối cùng room bị báo OT bừa, còn thời lượng đã tách riêng từng ca. Giờ vào/ra thật
// (`actual_start_at`/`actual_end_at`, giờ của room) chỉ đưa vào tooltip để tham khảo.
// Ngưỡng 10 phút để không báo nhiễu; OT quá 3 giờ nhiều khả năng là room khác/ca chưa tách chứ không phải host kéo dài.
// Ca nạp bù: giờ thật chính là giờ kế hoạch (sinh từ room) nên không có gì để so.
export const DURATION_DEVIATION_MIN = 10;
export const OT_MAX_MIN = 180;

/** Giờ live "tin được" để cộng vào báo cáo: số phút từ file đối soát đôi khi gán nhầm room khác vào ca (VERA Shopee 11/11:
 *  ca 3 giờ ra 543 phút, cả ngày 16 giờ lịch ra 23 giờ) ⇒ giờ live T11 phình, GMV/giờ thấp giả. Ca không thể live dài hơn khung
 *  của nó nhiều: quá khung hơn max(45 phút, 25%) coi là gán nhầm ⇒ `null` (nơi gọi dùng giờ kế hoạch như ca chưa có số phút).
 *  Đo 1.661 ca xong từ T8: 1.542 ca ≤ 110% khung; chỉ 41 ca > 125% (đuôi lỗi). `null` cũng khi chưa có số phút. */
export const LIVE_OVER_PLAN_MIN = 45;
export const LIVE_OVER_PLAN_RATIO = 0.25;
export function plausibleLiveMinutes(plannedMinutes: number, liveMinutes: number | null | undefined): number | null {
  if (!liveMinutes || !(liveMinutes > 0)) return null;
  return liveMinutes - plannedMinutes > Math.max(LIVE_OVER_PLAN_MIN, plannedMinutes * LIVE_OVER_PLAN_RATIO) ? null : liveMinutes;
}

export interface DurationDeviationInfo {
  kind: "ot" | "early";
  /** Phút lệch (luôn dương). */
  minutes: number;
  plannedMinutes: number;
  liveMinutes: number;
  /** Số lấy từ Report ca ops đã khai (không phải suy ra từ file). */
  declared?: boolean;
  /** HH:MM giờ VN của room trong file — chỉ để tham khảo, có thể thiếu. */
  actualStart?: string;
  actualEnd?: string;
}

const vnClock = (ms: number) => new Date(ms + 7 * 3600000).toISOString().slice(11, 16);

export function durationDeviationInfo(
  s: Pick<LiveSession, "date" | "startTime" | "endTime" | "status" | "isBackfill" | "liveDurationMinutes" | "actualStartAt" | "actualEndAt"> & { report?: Pick<LiveSessionReport, "otMinutes" | "earlyLeaveMinutes"> }
): DurationDeviationInfo | null {
  if (s.isBackfill || s.status === "Cancelled") return null;
  const [start, end] = sessionWindowMs(s);
  const plannedMinutes = Math.round((end - start) / 60000);
  // OT / off sớm ops đã khai ở Report ca là số tính công ⇒ ưu tiên hơn số suy ra từ file (file có thể thiếu hoặc ngắn hơn room).
  const declared = (s.report?.otMinutes ?? 0) > 0 ? "ot" : (s.report?.earlyLeaveMinutes ?? 0) > 0 ? "early" : null;
  if (declared) {
    const minutes = Math.round(declared === "ot" ? s.report!.otMinutes : s.report!.earlyLeaveMinutes);
    const clockOf = (iso?: string) => {
      const ms = iso ? Date.parse(iso) : NaN;
      return Number.isFinite(ms) ? vnClock(ms) : undefined;
    };
    return {
      kind: declared,
      declared: true,
      minutes,
      plannedMinutes,
      liveMinutes: plannedMinutes + (declared === "ot" ? minutes : -minutes),
      actualStart: clockOf(s.actualStartAt),
      actualEnd: clockOf(s.actualEndAt)
    };
  }
  if (!((s.liveDurationMinutes ?? 0) > 0)) return null;
  const liveMinutes = Math.round(s.liveDurationMinutes!);
  const diff = liveMinutes - plannedMinutes;
  const kind = diff >= DURATION_DEVIATION_MIN && diff <= OT_MAX_MIN ? "ot" : -diff >= DURATION_DEVIATION_MIN ? "early" : null;
  if (!kind) return null;
  const clock = (iso?: string) => {
    const ms = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(ms) ? vnClock(ms) : undefined;
  };
  return { kind, minutes: Math.abs(diff), plannedMinutes, liveMinutes, actualStart: clock(s.actualStartAt), actualEnd: clock(s.actualEndAt) };
}

/** "25p", "1h05", "8h" — phút → nhãn ngắn (dấu +/− do nơi vẽ thêm). */
export function minutesLabel(minutes: number): string {
  return minutes < 60 ? `${minutes}p` : minutes % 60 === 0 ? `${minutes / 60}h` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

// % Target của ca ĐÃ XONG có số liệu = Thực đạt ÷ Target (tên chuẩn trong metricGlossary). Ngưỡng màu là mốc hiển thị, không
// phải luật nghiệp vụ: ≥100 đạt, 60–99 trung tính, <60 thấp. Mốc đỏ hạ 70 → 60 ngày 09/10 (user chốt) sau backtest chia target ca:
// ngay cả khi target đúng kỳ vọng thì ~14% ca vẫn dưới 70% (và ~12% trên 130%) chỉ vì nhiễu từng ca; mốc 60% còn ~10% ca (p10 của
// GMV/target = 0,62). Một ca đỏ KHÔNG nói host kém — đánh giá host trên nhiều ca cộng dồn.
export const PCT_TARGET_HIT = 100;
export const PCT_TARGET_LOW = 60;

export interface TargetPct {
  pct: number;
  level: "hit" | "mid" | "low";
}

export function targetPct(
  s: Pick<LiveSession, "status" | "targetGmv" | "actualGmv" | "dataSource" | "totalViews" | "isBackfill" | "excludedFromReports" | "monthPublished">
): TargetPct | null {
  if (s.status !== "Completed" || s.monthPublished === false || s.excludedFromReports) return null;
  if (!(s.targetGmv > 0) || !hasSessionData(s)) return null;
  const pct = Math.round(((s.actualGmv ?? 0) / s.targetGmv) * 100);
  return { pct, level: pct >= PCT_TARGET_HIT ? "hit" : pct >= PCT_TARGET_LOW ? "mid" : "low" };
}
