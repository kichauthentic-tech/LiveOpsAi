import type { CampDayBucket } from "../campaignDays";

/** Sàn target/giờ của từng nhóm ngày camp so với ngày thường (lần). 0 hoặc thiếu = tắt. */
export type CampFloors = Partial<Record<CampDayBucket, number>>;
export type GroupAmounts = Partial<Record<CampDayBucket, number>>;

const CAMP: CampDayBucket[] = ["dday", "midmonth", "payday"];

/**
 * Sàn target ngày Campaign ở CẤP NHÓM (15/11 user chốt "campaign thì target phải cao hơn"; 02/12 đưa xuống cấp nhóm).
 * `cur` = target đang có của từng nhóm, `hours` = tổng giờ của nhóm. Nhóm camp có sàn `f` phải nhận target mỗi giờ ít nhất
 * `f` lần ngày thường; phần nâng lấy từ ngày thường nên TỔNG không đổi. Rút ngày thường làm chính nó thấp đi ⇒ giải điểm cân
 * bằng bằng chia đôi. Không rút ngày thường quá nửa (sàn đặt quá cao so với phần có để chia). Không có ngày thường (thiếu
 * nhóm daily hoặc 0 giờ) thì không có chỗ lấy phần bù ⇒ trả nguyên. Dùng chung cho trọng số từng ca (`applyCampFloor`) và
 * cho phần chia target tháng xuống nhóm (`allocateByGroup`) — trước 02/12 phần chia nhóm chia % cố định mà không nhìn giờ,
 * nên Mid-Month/Pay Day có thể thấp hơn ngày thường (Franklin TikTok T12: ×0,77 và ×0,66).
 */
export function floorGroupAmounts(cur: GroupAmounts, hours: GroupAmounts, floors: CampFloors): GroupAmounts {
  const dailyCur = cur.daily ?? 0;
  const dailyHours = hours.daily ?? 0;
  if (!(dailyCur > 0) || !(dailyHours > 0)) return cur;
  const camps = CAMP.map((b) => ({ b, f: floors[b] ?? 0, h: hours[b] ?? 0, cur: cur[b] ?? 0 })).filter((c) => c.f > 0 && c.h > 0 && c.b in cur);
  if (camps.length === 0) return cur;
  // Chỉ xáo trong "hồ" ngày thường + các nhóm camp có sàn; nhóm camp tắt sàn giữ nguyên phần của nó.
  const total = dailyCur + camps.reduce((a, c) => a + c.cur, 0);
  const campAt = (d: number) => camps.map((c) => Math.max(c.cur, c.f * (d / dailyHours) * c.h));
  const lhs = (d: number) => d + campAt(d).reduce((a, v) => a + v, 0);
  if (lhs(dailyCur) <= total + 1e-12) return cur; // mọi nhóm camp đã trên sàn
  const floorD = dailyCur * 0.5;
  let d: number;
  let want: number[];
  if (lhs(floorD) > total) {
    // Sàn cao tới mức không đạt được trong giới hạn: rút đúng phần cho phép, chia theo tỷ lệ phần còn thiếu của từng nhóm.
    d = floorD;
    const full = campAt(d);
    const need = full.reduce((a, v, k) => a + v - camps[k].cur, 0);
    const share = need > 0 ? (dailyCur - d) / need : 0;
    want = full.map((v, k) => camps[k].cur + (v - camps[k].cur) * share);
  } else {
    let lo = floorD;
    let hi = dailyCur;
    for (let it = 0; it < 60; it++) {
      const mid = (lo + hi) / 2;
      if (lhs(mid) > total) hi = mid;
      else lo = mid;
    }
    d = (lo + hi) / 2;
    want = campAt(d);
  }
  const out: GroupAmounts = { ...cur, daily: d };
  camps.forEach((c, k) => (out[c.b] = want[k]));
  return out;
}
