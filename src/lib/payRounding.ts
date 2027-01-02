// LÀM TRÒN GIỜ CÔNG (user chốt 03/01/2027: "dưới 5 phút thì làm tròn 0, từ 5 phút là cần tính tiền, tính cho đủ").
// Áp cho phần khai lệch so với lịch (OT, kết thúc sớm, trễ) và mốc đổi người giữa ca:
//   - từ 5 phút trở lên: tính ĐÚNG số phút đã khai (21' = 21', 45' = 45');
//   - lẻ dưới 5 phút quanh mốc nửa giờ thì bỏ: 2' = 0, 29' = 30', 34' = 30', 58' = 1h — để không ra 2,03 giờ.
// Bậc 30 phút (≤ 15' bỏ qua) thử ngày 02/01 đã bị user bác: OT 15' mất trắng, về sớm 16' bị trừ 30'.
// Áp từ ca ngày PAY_ROUNDING_FROM (tháng 12/2026 chưa chốt lương); ca trước đó giữ số phút đã khai.
// Dùng chung cho lib/pnl.ts (lương, P&L, thu nhập talent) và lib/shiftLog/sheetRows.ts (sheet chấm công + lịch sử ca).
// Không import gì: file nằm trong bundle server (sheetFeed).

export const PAY_ROUNDING_FROM = "2026-12-01";
/** Lẻ dưới mức này thì bỏ. */
export const PAY_IGNORE_MIN = 5;
const MARK_MIN = 30;

/** Phút (≥ 0): cách mốc nửa giờ gần nhất dưới 5' thì về mốc đó, còn lại giữ nguyên. */
export function roundPayMinutes(min: number): number {
  const mark = Math.round(min / MARK_MIN) * MARK_MIN;
  return Math.max(0, Math.abs(min - mark) < PAY_IGNORE_MIN ? mark : min);
}

/** Số phút khai ở report sau khi áp luật của ngày ca. */
export function payMinutes(date: string, min: number | null | undefined): number {
  const m = min ?? 0;
  return date >= PAY_ROUNDING_FROM ? roundPayMinutes(m) : m;
}

/** Mốc đổi người (phút từ đầu ca). Đầu/cuối ca giữ nguyên, mốc giữa làm tròn — hai người chung một mốc nên tổng không đổi. */
export function payBoundary(date: string, min: number, durationMin: number): number {
  if (min <= 0) return 0;
  if (min >= durationMin) return durationMin;
  return Math.min(durationMin, payMinutes(date, min));
}
