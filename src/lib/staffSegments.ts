import type { LiveSession, StaffSegment } from "../types";
import type { DateTimeRange } from "./dateUtils";
import { addDays } from "./dateUtils";

// Đổi người GIỮA CA (migration 0138). Ca vẫn là MỘT đơn vị (một room, một GMV, một target); thứ thay đổi là "ai làm
// những phút nào". MỘT nơi định nghĩa cho mọi màn — lương (pnl), trùng lịch (conflicts), hiệu suất host,
// hiển thị — để không màn nào tự suy luận riêng.
//
// Quy ước:
//   - Vai nào có đoạn thì đoạn là nguồn sự thật cho vai đó; vai không có đoạn thì host_id / co_host_id làm CẢ CA
//     (cách tính cũ, nên ca không đổi người cho ra đúng số như trước).
//   - fromMin/toMin là phút kể từ giờ bắt đầu ca.
//   - Không có hoa hồng theo GMV (user chốt 06/10): lương = rate theo giờ x giờ của từng người.

export type StaffRole = StaffSegment["role"];

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** Độ dài ca theo phút (ca qua đêm cộng 24h) — cùng luật với DB (set_session_staff_segments). */
export function sessionMinutes(s: Pick<LiveSession, "startTime" | "endTime">): number {
  let m = toMin(s.endTime) - toMin(s.startTime);
  if (m < 0) m += 24 * 60;
  return m;
}

/** Ca có đoạn giờ riêng cho vai này (hoặc cho bất kỳ vai nào nếu không truyền role). */
export function hasStaffSegments(s: Pick<LiveSession, "staffSegments">, role?: StaffRole): boolean {
  const segs = s.staffSegments;
  if (!segs || segs.length === 0) return false;
  return role ? segs.some((g) => g.role === role) : true;
}

/** Danh sách đoạn HIỆU LỰC: đoạn khai báo của vai đó, hoặc (vai không có đoạn) người host_id / co_host_id làm cả ca. */
export function effectiveSegments(s: LiveSession): StaffSegment[] {
  const dur = sessionMinutes(s);
  const out: StaffSegment[] = [];
  for (const role of ["host", "co_host"] as const) {
    const own = (s.staffSegments ?? []).filter((g) => g.role === role);
    if (own.length > 0) {
      out.push(...own);
      continue;
    }
    const id = role === "host" ? s.hostId : s.coHostId;
    if (id && dur > 0) {
      out.push({ talentId: id, talentName: (role === "host" ? s.hostName : s.coHostName) ?? "", role, fromMin: 0, toMin: dur });
    }
  }
  return out;
}

/** Đoạn hiệu lực của một vai, theo thứ tự giờ vào. */
export function segmentsOfRole(s: LiveSession, role: StaffRole): StaffSegment[] {
  return effectiveSegments(s)
    .filter((g) => g.role === role)
    .sort((a, b) => a.fromMin - b.fromMin);
}

/** Một dòng của bảng đổi ca trên thẻ ca. `talentId` null = khoảng vai đó chưa có người. */
export interface TimelineRow {
  talentId: string | null;
  talentName: string;
  fromMin: number;
  toMin: number;
}

/** Ai vào lúc nào trong một vai (bảng đổi ca trên thẻ, user chốt 15/12). null = một người làm trọn ca ⇒ thẻ vẽ chip tên như
 *  thường (gồm cả pass hẳn: DB xoá đoạn và đổi host_id). Đoạn liền nhau của cùng một người gộp một dòng. Khoảng hở thành dòng
 *  "trống", trừ khoảng đầu của người vào muộn (một đoạn duy nhất tới hết ca): giờ của dòng đã nói họ vào lúc nào. */
export function roleTimeline(s: LiveSession, role: StaffRole): TimelineRow[] | null {
  if (!hasStaffSegments(s, role)) return null;
  const dur = sessionMinutes(s);
  const gap = (fromMin: number, toMin: number): TimelineRow => ({ talentId: null, talentName: "", fromMin, toMin });
  const rows: TimelineRow[] = [];
  for (const g of segmentsOfRole(s, role)) {
    const last = rows[rows.length - 1];
    if (last && last.talentId === g.talentId && g.fromMin <= last.toMin) {
      last.toMin = g.toMin;
      continue;
    }
    if (last && g.fromMin > last.toMin) rows.push(gap(last.toMin, g.fromMin));
    rows.push({ talentId: g.talentId, talentName: g.talentName, fromMin: g.fromMin, toMin: g.toMin });
  }
  const first = rows[0];
  const late = rows.length === 1 && first.toMin >= dur;
  if (late && first.fromMin <= 0) return null;
  if (!late && first.fromMin > 0) rows.unshift(gap(0, first.fromMin));
  const end = rows[rows.length - 1].toMin;
  if (end < dur) rows.push(gap(end, dur));
  return rows;
}

/** Số phút một người làm một vai trong ca (cộng mọi đoạn của người đó ở vai đó). */
export function personRoleMinutes(s: LiveSession, talentId: string, role: StaffRole): number {
  return segmentsOfRole(s, role).filter((g) => g.talentId === talentId).reduce((sum, g) => sum + (g.toMin - g.fromMin), 0);
}

/** Đồng hồ HH:MM của phút thứ `min` kể từ giờ bắt đầu ca. */
export function clockAtOffset(s: Pick<LiveSession, "startTime">, min: number): string {
  const t = (toMin(s.startTime) + min) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** Phút kể từ giờ bắt đầu ca của một đồng hồ HH:MM (đồng hồ nhỏ hơn giờ bắt đầu = sau nửa đêm). null nếu sai định dạng. */
export function offsetOfClock(s: Pick<LiveSession, "startTime" | "endTime">, hhmm: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  let d = toMin(hhmm) - toMin(s.startTime);
  if (d < 0) d += 24 * 60;
  return d;
}

/** Khoảng đồng hồ + ngày của một đoạn — để kiểm trùng lịch bằng cùng hàm dateTimeRangesOverlap. */
export function segmentRange(s: Pick<LiveSession, "date" | "startTime">, g: Pick<StaffSegment, "fromMin" | "toMin">): DateTimeRange {
  return {
    date: addDays(s.date, Math.floor((toMin(s.startTime) + g.fromMin) / (24 * 60))),
    startTime: clockAtOffset(s, g.fromMin),
    endTime: clockAtOffset(s, g.toMin)
  };
}

/** Các khoảng thời gian một người thật sự đứng ca (host hoặc trợ). Ca không đổi người = cả ca. */
export function personWindows(s: LiveSession, talentId: string): DateTimeRange[] {
  if (!hasStaffSegments(s)) {
    return s.hostId === talentId || s.coHostId === talentId ? [s] : [];
  }
  return effectiveSegments(s)
    .filter((g) => g.talentId === talentId)
    .map((g) => segmentRange(s, g));
}

/** Phút kể từ đầu ca mà ca dừng vì KẾT THÚC SỚM (ops khai ở giao ca, `report.earlyLeaveMinutes`, live_session_reports
 *  .early_leave_minutes). null = ca không kết thúc sớm. Cùng luật DB `private.person_windows` (0232). */
export function earlyOffAtMin(s: Pick<LiveSession, "startTime" | "endTime" | "report">): number | null {
  const early = s.report?.earlyLeaveMinutes ?? 0;
  const dur = sessionMinutes(s);
  if (!(early > 0) || dur <= 0) return null;
  return Math.max(0, dur - early);
}

/** Khoảng một người BẬN ở ca — dùng cho kiểm trùng người. = `personWindows` nhưng cắt tại giờ ca kết thúc sớm (user 25/11:
 *  ca 13–15 off lúc 14h thì host rảnh từ 14h, xếp được vào ca 14h). Giờ lương / giờ tuần / giờ theo lịch vẫn dùng personWindows. */
export function busyWindows(s: LiveSession, talentId: string): DateTimeRange[] {
  const cut = earlyOffAtMin(s);
  if (cut == null) return personWindows(s, talentId);
  return effectiveSegments(s)
    .filter((g) => g.talentId === talentId && Math.min(g.toMin, cut) > g.fromMin)
    .map((g) => segmentRange(s, { fromMin: g.fromMin, toMin: Math.min(g.toMin, cut) }));
}

export interface StaffShare {
  talentId: string;
  name: string;
  minutes: number;
  /** Phần của người này trong tổng phút của vai (0..1). */
  share: number;
}

/** Ai làm vai này và chiếm bao nhiêu phần. Ca không đổi người: một người, share = 1. Vai trống: []. */
export function roleShares(s: LiveSession, role: StaffRole): StaffShare[] {
  const segs = segmentsOfRole(s, role);
  const by = new Map<string, StaffShare>();
  for (const g of segs) {
    const cur = by.get(g.talentId) ?? { talentId: g.talentId, name: g.talentName, minutes: 0, share: 0 };
    cur.minutes += g.toMin - g.fromMin;
    if (!cur.name && g.talentName) cur.name = g.talentName;
    by.set(g.talentId, cur);
  }
  const total = [...by.values()].reduce((sum, p) => sum + p.minutes, 0);
  return [...by.values()].map((p) => ({ ...p, share: total > 0 ? p.minutes / total : 0 })).sort((a, b) => b.minutes - a.minutes);
}

/** Ô giờ của đoạn đang nằm NGOÀI ca (null = trong ca). Giờ gõ trước lúc ca bắt đầu bị offsetOfClock đọc thành hôm sau (20:00 ở ca
 *  21:00–00:00 = phút 1380), nên đưa về đúng phía: `min` âm = trước ca, lớn hơn độ dài ca = sau ca. */
export function outsideShift(
  s: Pick<LiveSession, "startTime" | "endTime">,
  g: Pick<StaffSegment, "fromMin" | "toMin">
): { field: "from" | "to"; min: number } | null {
  const dur = sessionMinutes(s);
  for (const field of ["from", "to"] as const) {
    const m = field === "from" ? g.fromMin : g.toMin;
    if (!Number.isFinite(m) || (m >= 0 && m <= dur)) continue;
    return { field, min: 1440 - m < m - dur ? m - 1440 : m };
  }
  return null;
}

/** Ca cùng brand + sàn đang giữ giờ ngoài ca đó (người vào sớm / ở lại thì đoạn ghi ở ca ấy). `edge` = đó là giờ vào hay giờ ra. */
export function neighbourShift(all: LiveSession[], s: LiveSession, at: { field: "from" | "to"; min: number }): LiveSession | null {
  const start = (x: LiveSession) => Date.parse(`${x.date}T00:00:00Z`) / 60000 + toMin(x.startTime);
  const t = start(s) + at.min;
  return (
    all.find((x) => {
      if (x.id === s.id || x.brandId !== s.brandId || x.platform !== s.platform || x.status === "Cancelled") return false;
      const a = start(x), b = a + sessionMinutes(x);
      return at.field === "from" ? a <= t && t < b : a < t && t <= b;
    }) ?? null
  );
}

/** Kiểm đoạn trước khi gửi DB — cùng luật với RPC (DB vẫn kiểm lần nữa). Trả lời nhắc tiếng Việt hoặc null. */
export function validateSegments(s: Pick<LiveSession, "startTime" | "endTime">, segs: Pick<StaffSegment, "talentId" | "role" | "fromMin" | "toMin">[]): string | null {
  const dur = sessionMinutes(s);
  for (const g of segs) {
    if (!g.talentId) return "Có đoạn chưa chọn người.";
    if (!Number.isFinite(g.fromMin) || !Number.isFinite(g.toMin)) return "Có đoạn thiếu giờ vào/ra.";
    if (g.fromMin < 0 || g.fromMin > dur || g.toMin > dur) return `Giờ của đoạn phải nằm trong ca (${s.startTime}–${s.endTime}).`;
    if (g.toMin <= g.fromMin) return "Giờ ra phải sau giờ vào.";
  }
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i], b = segs[j];
      if (a.fromMin < b.toMin && b.fromMin < a.toMin && (a.role === b.role || a.talentId === b.talentId)) {
        return a.role === b.role
          ? "Hai người cùng một vai không được làm cùng một lúc."
          : "Một người không thể làm hai vai cùng một lúc.";
      }
    }
  }
  return null;
}

/** Vào muộn (0241 trợ 05/12, 0256 host 11/12): số phút NGƯỜI CHÍNH của vai vào sau lúc ca bắt đầu — mỗi vai tối đa một đoạn
 *  "người chính, từ phút X tới hết ca". 0 = vai đó chưa chia đoạn (làm cả ca). null = vai không có người, hoặc ca đã đổi người giữa
 *  ca kiểu khác: khi đó không sửa ở Giao ca mà ở "Đổi người giữa ca". Cùng luật với RPC `set_role_late_start`. */
function roleLateMinutes(s: Pick<LiveSession, "hostId" | "coHostId" | "startTime" | "endTime" | "staffSegments">, role: StaffRole): number | null {
  const id = role === "host" ? s.hostId : s.coHostId;
  if (!id) return null;
  const segs = s.staffSegments ?? [];
  const dur = sessionMinutes(s);
  let mine = 0;
  for (const g of segs) {
    const primary = g.role === "host" ? s.hostId : s.coHostId;
    if (g.talentId !== primary || g.toMin !== dur) return null;
    if (g.role === role) mine = g.fromMin;
  }
  if (segs.filter((g) => g.role === "host").length > 1 || segs.filter((g) => g.role === "co_host").length > 1) return null;
  return mine;
}

export const coHostLateMinutes = (s: Pick<LiveSession, "hostId" | "coHostId" | "startTime" | "endTime" | "staffSegments">): number | null => roleLateMinutes(s, "co_host");
export const hostLateMinutes = (s: Pick<LiveSession, "hostId" | "coHostId" | "startTime" | "endTime" | "staffSegments">): number | null => roleLateMinutes(s, "host");

/** Hiệu hai đồng hồ HH:MM theo phút, đưa về (−720, 720] — giờ tới qua nửa đêm vẫn đúng. */
function clockDiff(a: string, b: string): number {
  let d = toMin(a) - toMin(b);
  if (d > 720) d -= 1440;
  if (d <= -720) d += 1440;
  return d;
}

/** Phút trợ vào muộn khi trợ tới lúc `arrival` (HH:MM) và ca thật sự bắt đầu lúc `realStart` (HH:MM — giờ room bật / ca trước
 *  giao theo luật 0213; không có thì giờ lịch). Tới trước lúc ca bắt đầu = 0; giữ dưới độ dài ca `durMin`. */
export function lateFromArrival(durMin: number, arrival: string, realStart: string): number {
  if (!/^\d{2}:\d{2}$/.test(arrival) || !/^\d{2}:\d{2}$/.test(realStart)) return 0;
  return Math.min(Math.max(0, clockDiff(arrival, realStart)), Math.max(0, durMin - 1));
}

/** Đồng hồ HH:MM sau `realStart` một số phút. */
export function clockAfter(realStart: string, minutes: number): string {
  const t = (((toMin(realStart) + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** Dòng mô tả người đứng ca theo đoạn, vd "Host: Linh 10:00–11:30 → Thảo 11:30–13:00". Rỗng khi ca không chia đoạn. */
export function describeStaff(s: LiveSession): string[] {
  if (!hasStaffSegments(s)) return [];
  const out: string[] = [];
  for (const role of ["host", "co_host"] as const) {
    if (!hasStaffSegments(s, role)) continue;
    const parts = segmentsOfRole(s, role).map((g) => `${g.talentName || "?"} ${clockAtOffset(s, g.fromMin)}–${clockAtOffset(s, g.toMin)}`);
    out.push(`${role === "host" ? "Host" : "Trợ"}: ${parts.join(" → ")}`);
  }
  return out;
}

/** Tên cũ (0241). */
export const coHostLateFromArrival = lateFromArrival;
