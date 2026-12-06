// OT ĐÊM (user chốt 06/12/2026): phần giờ làm rơi vào khung đêm được cộng thêm % trên rate theo giờ của vai đó.
//   - Host:     từ 00:00 (12h đêm) → +30%
//   - Trợ live: từ 23:00 (11h đêm) → +50%
// Khung đêm kéo tới 06:00 sáng hôm sau (ca sáng sớm bắt đầu trước 06:00 cũng tính). Tính theo GIỜ ĐỒNG HỒ của phần giờ
// người đó thật sự làm (giờ lịch + OT khai báo − off sớm − trễ), không phải số giờ làm trong ngày.
//
// MỘT nơi định nghĩa cho mọi màn: lương thật (lib/pnl.ts → Finance, P&L, thu nhập tab Tôi, Bản Tin CEO), công dự kiến
// (lib/roster/candidates.ts → Điều Phối) và RPC session_planned_staff_cost (migration 0245, hằng số chép y ở SQL).
// Chỉ áp khi người đó ăn rate THEO GIỜ (rate/phiên hay override tay ở Finance là số cố định cả ca — không cộng).
// Áp từ ca ngày NIGHT_OT_FROM_DATE: lương các tháng trước đã chốt ngoài app, không tính lại.

// Vai chép y StaffRole (lib/staffSegments.ts) — không import để file này không kéo staffSegments/dateUtils vào bundle server (sheetFeed).
type StaffRole = "host" | "co_host";

export const NIGHT_OT_FROM_DATE = "2026-12-01";

export const NIGHT_OT: Record<StaffRole, { fromMin: number; pct: number; label: string }> = {
  host: { fromMin: 24 * 60, pct: 30, label: "sau 00:00" },
  co_host: { fromMin: 23 * 60, pct: 50, label: "sau 23:00" }
};

/** Khung đêm kết thúc 06:00 sáng hôm sau (phút tính từ 00:00 của ngày ca). */
const NIGHT_END_MIN = 30 * 60;

const clockMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * Số phút trong khoảng [fromAbs, toAbs) (phút kể từ 00:00 ngày ca, có thể > 1440 khi qua đêm) rơi vào khung đêm của vai.
 * Hai khung: đêm của ngày ca (fromMin → 06:00 hôm sau) và phần sáng sớm của chính ngày ca (fromMin − 24h → 06:00) — cho ca
 * bắt đầu sau nửa đêm, vd 00:30–02:00 ghi ngày D.
 */
export function nightMinutesIn(role: StaffRole, fromAbs: number, toAbs: number): number {
  if (toAbs <= fromAbs) return 0;
  const f = NIGHT_OT[role].fromMin;
  return overlap(fromAbs, toAbs, f, NIGHT_END_MIN) + overlap(fromAbs, toAbs, f - 24 * 60, 6 * 60);
}

/** Phút đêm của một khoảng làm việc tính bằng phút kể từ giờ bắt đầu ca. */
export function nightMinutesOfShift(role: StaffRole, startTime: string, fromOffset: number, toOffset: number): number {
  const s = clockMin(startTime);
  return nightMinutesIn(role, s + fromOffset, s + toOffset);
}

export function nightOtApplies(date: string): boolean {
  return date >= NIGHT_OT_FROM_DATE;
}

/** Tiền OT đêm = rate/giờ × giờ đêm × %. 0 khi ca trước ngày áp luật. */
export function nightPremium(role: StaffRole, date: string, hourRate: number, nightMinutes: number): number {
  if (!nightOtApplies(date) || hourRate <= 0 || nightMinutes <= 0) return 0;
  return (hourRate * (nightMinutes / 60) * NIGHT_OT[role].pct) / 100;
}
