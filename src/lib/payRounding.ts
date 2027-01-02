// LÀM TRÒN GIỜ CÔNG (user chốt 03/01/2027): giờ công của ca luôn chẵn 5 phút và tròn XUỐNG — "2h34 thì là 2h30, 2h36 thì là 2h35".
//   - Lệch so với lịch (OT, về sớm, trễ) dưới 5 phút: bỏ, giữ đủ giờ lịch ("dưới 5p thì làm tròn 0").
//   - Từ 5 phút: OT tròn xuống (21' = 20'), phần bị trừ tròn lên (về sớm 21' = 25') để giờ công ra đúng mốc 5' bên dưới.
//   - Mốc đổi người giữa ca về mốc 5' bên dưới; hai người chung một mốc nên tổng giờ của vai không đổi.
// Hai luật đã bị user bác: bậc 30 phút (OT 15' mất trắng) và "từ 5' tính đúng từng phút" (còn 2h39, 2h06).
// Áp từ ca ngày PAY_ROUNDING_FROM (tháng 12/2026 chưa chốt lương); ca trước đó giữ số phút đã khai.
// Dùng chung cho lib/pnl.ts (lương, P&L, thu nhập talent) và lib/shiftLog/sheetRows.ts (HCNS, sheet chấm công).
// Không import gì: file nằm trong bundle server (sheetFeed).

export const PAY_ROUNDING_FROM = "2026-12-01";
/** Bậc làm tròn, cũng là mức lệch tối thiểu được tính. */
export const PAY_STEP_MIN = 5;

const floorStep = (min: number) => Math.floor(min / PAY_STEP_MIN) * PAY_STEP_MIN;
const ceilStep = (min: number) => Math.ceil(min / PAY_STEP_MIN) * PAY_STEP_MIN;

export interface PayAdjust {
  ot: number;
  early: number;
  late: number;
}

/** OT / về sớm / trễ khai ở report → số phút tính công. ot − early − late luôn bằng phần lệch thật tròn xuống mốc 5'. */
export function payAdjust(date: string, r: { ot?: number | null; early?: number | null; late?: number | null }): PayAdjust {
  const raw: PayAdjust = { ot: r.ot ?? 0, early: r.early ?? 0, late: r.late ?? 0 };
  if (date < PAY_ROUNDING_FROM) return raw;
  const keep = (m: number) => (m >= PAY_STEP_MIN ? m : 0);
  const [otRaw, earlyRaw, lateRaw] = [keep(raw.ot), keep(raw.early), keep(raw.late)];
  const ot = floorStep(otRaw);
  const cut = ot - floorStep(otRaw - earlyRaw - lateRaw); // tổng phải trừ, chia lại cho trễ rồi tới về sớm
  const late = Math.min(cut, ceilStep(lateRaw));
  return { ot, early: cut - late, late };
}

/** Mốc đổi người (phút từ đầu ca); đoạn dưới 5' ở đầu hoặc cuối ca thì bỏ. */
export function payBoundary(date: string, min: number, durationMin: number): number {
  if (min <= 0) return 0;
  if (min >= durationMin) return durationMin;
  if (date < PAY_ROUNDING_FROM) return min;
  return durationMin - min < PAY_STEP_MIN ? durationMin : floorStep(min);
}
