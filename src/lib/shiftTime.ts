import type { LiveSession } from "../types";

// Giờ ca theo luật user chốt 10/11 (migration 0213): ca đầu bắt đầu lúc room bật trong file, mỗi ca live đủ giờ lịch + OT − kết thúc
// sớm − trễ (không bù), ca sau nối tiếp; ca cuối kết thúc lúc room tắt thật. Giờ tải file không dùng ở đâu. DB tính, app chỉ đọc
// để (1) gợi ý ở bước "Ca có gì khác?" và (2) cảnh báo ở Cần xử lý.

export interface SessionTimeCheck {
  sessionId: string;
  headSessionId: string;
  prevSessionId?: string;
  /** Ca cuối chuỗi (hoặc ca đơn): kết thúc lúc room tắt thật. */
  isLast: boolean;
  startAt: string;
  endAt: string;
  liveMinutes: number;
  /** Số phút phải live = giờ lịch + OT − kết thúc sớm − trễ đã khai. */
  targetMinutes: number;
  /** Room còn live lúc xuất file: giờ kết thúc chưa biết, không gắn nhãn gì. */
  endPending: boolean;
  /** Chỉ ca đầu chuỗi: room bật trễ bao nhiêu phút so với lịch (âm = bật sớm). */
  fileLateMinutes?: number;
  /** Chỉ ca cuối chuỗi, room đã tắt: phút live thật − phút phải live. Dương = live dài hơn đã khai, âm = thiếu. */
  endGapMinutes?: number;
}

/** Lệch trong khoảng này coi như khớp (user: trễ 3' không cần khai). */
export const TIME_TOLERANCE_MIN = 5;
/** Room bật trễ từ mức này ⇒ cảnh báo kiểm lý do (có thể là sự cố, không mặc định lỗi team — user 10/11). */
export const LATE_CHECK_MIN = 30;

export interface TimeSuggestion {
  /** Live dài hơn đã khai (ca cuối / ca đơn) ⇒ gợi ý OT. */
  otMinutes?: number;
  /** Live ngắn hơn (ca cuối / ca đơn) ⇒ gợi ý kết thúc sớm. */
  earlyMinutes?: number;
  /** Ca đầu chuỗi room bật trễ quá ngưỡng (chỉ để hiện số; trễ không bù chỉ hỏi ở ca có ca nối sau — `lateQuestionMinutes`). */
  lateMinutes?: number;
}

/** Gợi ý cho bước "Ca có gì khác?" từ giờ ca đã tính (trước khi trợ khai gì). */
export function timeSuggestion(c: SessionTimeCheck | null | undefined): TimeSuggestion {
  if (!c) return {};
  const out: TimeSuggestion = {};
  if ((c.fileLateMinutes ?? 0) > TIME_TOLERANCE_MIN) out.lateMinutes = c.fileLateMinutes;
  if (c.isLast && !c.endPending && c.endGapMinutes != null) {
    if (c.endGapMinutes > TIME_TOLERANCE_MIN) out.otMinutes = c.endGapMinutes;
    else if (c.endGapMinutes < -TIME_TOLERANCE_MIN) out.earlyMinutes = -c.endGapMinutes;
  }
  return out;
}

// Lý do trễ (user 08/12, migration 0249, bản rút gọn): room bật trễ thì người giao ca chạm chọn "do ai". Chỉ ca đầu chuỗi (ca nối
// sau chỉ thấy một dòng thừa hưởng). Restart không hỏi. Lý do không đổi giờ ca hay tiền công.
/** Ca từ ngày này: trễ chỉ tính cho đúng người được chọn. Ca trước đó chưa có lý do thì giữ cách cũ (tính cả host lẫn trợ). */
export const LATE_REASON_FROM = "2026-12-09";

export type LateReason = "host" | "tro" | "other";
export const LATE_REASON_LABEL: Record<LateReason, string> = { host: "Host", tro: "Trợ", other: "Không do host/trợ" };

/** Chạm một chip: Host và Trợ chọn cùng được; "Không do host/trợ" loại trừ hai chip kia. */
export function toggleLateReason(value: readonly LateReason[], r: LateReason): LateReason[] {
  if (value.includes(r)) return value.filter((x) => x !== r);
  return r === "other" ? ["other"] : [...value.filter((x) => x !== "other"), r];
}

/** Có phải khai "do ai" không: room bật trễ quá 5' (fileLateMinutes chỉ ca đầu chuỗi mới có). */
export function needsLateReason(c: SessionTimeCheck): boolean {
  return (c.fileLateMinutes ?? 0) > TIME_TOLERANCE_MIN;
}

/** Ca nối sau bắt đầu lùi quá 5' so với lịch: một dòng để biết, không hỏi gì. */
export function inheritedDelayText(c: SessionTimeCheck, planStartIso: string): string | undefined {
  if (!c.prevSessionId) return undefined;
  const push = Math.round((Date.parse(c.startAt) - Date.parse(planStartIso)) / 60000);
  return push > TIME_TOLERANCE_MIN ? `Lùi ${push}' do ca trước` : undefined;
}

/**
 * Luật trễ (user 01/12): trợ không nhập số phút trễ. Chỉ hỏi "Ca sau lùi X'" / "Giao đúng giờ, mất X'" khi room bật trễ > 5' VÀ có ca
 * nối sau: DB đã thấy chuỗi (`!isLast`), hoặc room còn live lúc xuất file mà lịch có ca liền sau (chưa đủ file để thấy chuỗi). Ca không
 * có ca nối sau / room đã tắt: file tự cho biết — đủ giờ = đã bù, thiếu = gợi ý Kết thúc sớm. Trả số phút để hỏi, không hỏi thì undefined.
 */
export function lateQuestionMinutes(c: SessionTimeCheck | null | undefined, hasNextShift: boolean): number | undefined {
  const late = c?.fileLateMinutes ?? 0;
  if (!c || late <= TIME_TOLERANCE_MIN) return undefined;
  return !c.isLast || (c.endPending && hasNextShift) ? late : undefined;
}

export type TimeIssueKind = "late" | "gap" | "pending";
export interface TimeIssue {
  session: LiveSession;
  kind: TimeIssueKind;
  minutes: number;
}

/**
 * Cần xử lý: (1) ca đầu chuỗi room bật trễ mà chưa rõ lý do — từ LATE_REASON_FROM: trễ > 5', đã giao ca, chưa chọn "do ai" (cần
 * `explained`, tức DB đã chạy 0249); trước đó hoặc chưa chạy 0249: trễ ≥ 30' như cũ; (2) ca cuối chuỗi đã giao ca mà giờ live thật
 * lệch giờ đã khai quá 5' — có ca trong chuỗi khai thiếu/thừa; (3) ca cuối chuỗi qua ngày (`today`) mà room vẫn "còn live lúc xuất
 * file" — chưa có file sau giờ tắt nên chưa biết giờ kết thúc (01/12). Ghi lý do vào ghi chú giao ca thì tắt (2), (3) và dòng trễ kiểu cũ.
 */
export function timeIssues(checks: SessionTimeCheck[], sessions: LiveSession[], today?: string, explained?: ReadonlySet<string>): TimeIssue[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const out: TimeIssue[] = [];
  for (const c of checks) {
    const s = byId.get(c.sessionId);
    if (!s || s.status === "Cancelled" || s.excludedFromReports) continue;
    const noted = !!s.report?.statusNote?.trim();
    const late = c.fileLateMinutes ?? 0;
    const askWho = !!explained && s.date >= LATE_REASON_FROM;
    const lateOpen = askWho ? needsLateReason(c) && !!s.report?.handoverAt : late >= LATE_CHECK_MIN && !noted;
    if (lateOpen && !explained?.has(s.id)) out.push({ session: s, kind: "late", minutes: late });
    if (noted) continue;
    if (c.isLast && !c.endPending && s.report?.handoverAt && Math.abs(c.endGapMinutes ?? 0) > TIME_TOLERANCE_MIN) {
      out.push({ session: s, kind: "gap", minutes: c.endGapMinutes! });
    }
    if (today && c.isLast && c.endPending && s.date < today) out.push({ session: s, kind: "pending", minutes: 0 });
  }
  return out.sort((a, b) => a.session.date.localeCompare(b.session.date) || a.session.startTime.localeCompare(b.session.startTime));
}
