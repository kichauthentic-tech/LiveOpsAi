// Phân loại các phiên KHÔNG khớp ca nào (rổ "chưa gán") thành 3 nhóm, để bảng Chốt số ca chỉ hỏi về nhóm sát giờ ca. Chỉ ĐỌC, hàm thuần, không đọc DB.
//
// Vì sao chia như vậy (đo 15/11 trên 440 dòng ngoài lịch của DB thật — 729 triệu ₫):
//   • ngày brand KHÔNG có ca nào            182 dòng · 31% tiền  → agency không làm hôm đó ⇒ gần như chắc brand tự live
//   • sát ca ≤ 30 phút                      115 dòng · 30% tiền  → thường là lịch lệch giờ / host bật sớm tắt muộn ⇒ phải xem
//   • ngày có ca nhưng cách ca > 30 phút    143 dòng · 40% tiền  → ngoài giờ làm của agency ⇒ nhiều khả năng tự live
// Thước "thời lượng phiên" từng được cân nhắc rồi bỏ: trung vị 113 phút, 69% dòng ≤ 2 giờ — không tách được nhóm nào.

import type { LiveSession } from "../../types";
import type { ReconciliationRow } from "../db/liveReconciliation";
import { sessionWindowMs } from "../sessionStatus";

export type OutsideKind = "no_shift_day" | "near_shift" | "off_hours";

/** Sát ca bao nhiêu phút thì coi là "có thể là ca bị lệch giờ" chứ không phải brand tự live. */
export const NEAR_SHIFT_MIN = 30;

const MIN = 60_000;
/** Ngày theo giờ VN của một mốc thời gian. */
const vnDay = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

export function classifyOutsideRow(row: ReconciliationRow, sessions: LiveSession[]): OutsideKind {
  if (!row.startedAt || !row.endedAt) return "no_shift_day";
  const s0 = Date.parse(row.startedAt), e0 = Date.parse(row.endedAt);
  if (!Number.isFinite(s0) || !Number.isFinite(e0)) return "no_shift_day";
  // Phiên qua đêm chạm 2 ngày — xét ca của cả hai ngày.
  const days = new Set([vnDay(s0), vnDay(e0)]);
  const sameDay = sessions.filter((s) => s.status !== "Cancelled" && days.has(s.date));
  if (sameDay.length === 0) return "no_shift_day";
  let gap = Infinity;
  for (const s of sameDay) {
    const [ss, se] = sessionWindowMs(s);
    // Khoảng cách thật giữa hai khoảng: âm = chồng nhau (không xảy ra ở rổ này vì đã không khớp).
    gap = Math.min(gap, Math.max(ss - e0, s0 - se) / MIN);
  }
  return gap <= NEAR_SHIFT_MIN ? "near_shift" : "off_hours";
}
