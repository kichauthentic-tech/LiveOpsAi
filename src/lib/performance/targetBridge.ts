import { platformOf } from "../reportPlatform";
import type { LiveSession } from "../../types";
import { resolveCampBucketType, type CampDayBucket } from "../campaignDays";
import { addDays } from "../dateUtils";
import { sessionDurationHours } from "../pnl";
import { isCountable, sessionHours } from "./hostPerformance";
import type { PlanRunRate } from "./planRunRate";
import type { AccountRunRate } from "./runRateUpdate";

// "ĐANG THIẾU VÌ ĐÂU" (đề xuất Dashboard 06/12/2026, user chốt cùng ngày): tách phần đang thiếu so với target tới nay
// (đúng mẫu số run-rate của thẻ kênh — `AccountRunRate.days[].expected`) thành phần có người chịu:
//   - Giờ live (OP/trainer): ca huỷ còn giữ target, ca live ngắn/dài hơn lịch, ca mở thêm ngoài kế hoạch (bù lại, âm).
//   - Target (AM/brand): target của các giờ đã live − số giờ đó × GMV/giờ 28 ngày trước ngày 1 của tháng (ngày Campaign: 56 ngày).
//   - Năng suất (host/traffic): giờ đã live × GMV/giờ nền − thực đạt.
//   - Chờ số: target các ca đã qua mà chưa có số (đang nằm trong mẫu số).
// Các phần cộng ĐÚNG bằng target tới nay − thực đạt (dương = thiếu, âm = bù lại). Kênh chưa có nền 28 ngày thì target + năng
// suất gộp một phần (`combined`).
// Đi kèm "Target so với sức bán": GMV/giờ target cần trên cả lịch tháng ÷ GMV/giờ nền — biết ngay từ ngày chốt kế hoạch.

/** Dưới bấy nhiêu giờ ca có số trong cửa sổ nền thì coi như chưa có nền. */
export const BRIDGE_MIN_BASE_HOURS = 10;
export const BRIDGE_DAILY_WINDOW = 28;
export const BRIDGE_CAMP_WINDOW = 56;

export interface BridgeBase {
  /** GMV/giờ ngày Daily trong 28 ngày trước ngày 1; null = chưa đủ giờ. */
  daily: number | null;
  /** GMV/giờ ngày Campaign trong 56 ngày trước ngày 1; null = chưa đủ giờ (khi đó ca Campaign dùng nền Daily). */
  camp: number | null;
}

export interface TargetBridge {
  /** Target tới nay − thực đạt (dương = đang thiếu). */
  gap: number;
  hours: number;
  /** null khi kênh chưa có nền (xem `combined`). */
  target: number | null;
  exec: number | null;
  /** Target + năng suất gộp (kênh chưa có nền); null khi đã tách được. */
  combined: number | null;
  waiting: number;
  base: BridgeBase;
  /** GMV/giờ target cần trên cả lịch tháng (Σ target ÷ Σ giờ lịch). */
  needRate: number | null;
  /** GMV/giờ nền trên đúng lịch đó (mỗi ca theo loại ngày của nó). */
  baseRate: number | null;
}

/** GMV/giờ nền của kênh trước ngày 1 của `month`. Loại ngày theo lịch Campaign mặc định (tháng cũ không có cấu hình riêng ở đây). */
export function bridgeBase(sessions: LiveSession[], month: string): BridgeBase {
  const mStart = `${month}-01`;
  const dFrom = addDays(mStart, -BRIDGE_DAILY_WINDOW), cFrom = addDays(mStart, -BRIDGE_CAMP_WINDOW);
  let dg = 0, dh = 0, cg = 0, ch = 0;
  for (const s of sessions) {
    if (s.date >= mStart || s.date < cFrom || !isCountable(s)) continue;
    const h = sessionHours(s);
    if (resolveCampBucketType(s.date, platformOf(s)) === "daily") {
      if (s.date >= dFrom) { dg += s.actualGmv ?? 0; dh += h; }
    } else { cg += s.actualGmv ?? 0; ch += h; }
  }
  return {
    daily: dh >= BRIDGE_MIN_BASE_HOURS ? dg / dh : null,
    camp: ch >= BRIDGE_MIN_BASE_HOURS / 2 ? cg / ch : null
  };
}

const rateOf = (base: BridgeBase, b: CampDayBucket) => (b === "daily" ? base.daily : base.camp ?? base.daily);

export function targetBridge(rr: PlanRunRate, report: AccountRunRate, sessions: LiveSession[]): TargetBridge {
  const base = bridgeBase(sessions, rr.month);
  const split = base.daily != null;
  const byDate = new Map<string, typeof rr.slots>();
  for (const t of rr.slots) byDate.set(t.planSlot.date, [...(byDate.get(t.planSlot.date) ?? []), t]);

  let hours = 0, target = 0, exec = 0, combined = 0, waiting = 0, gap = 0;
  for (const d of report.days) {
    if (!d.counted) continue;
    const dayGap = d.expected - d.actual;
    gap += dayGap;
    const all = byDate.get(d.date) ?? [];
    const sumAll = all.reduce((a, t) => a + t.target, 0);
    // ≤ ngày đủ số: mẫu số = target cả ngày; sau đó: chỉ ca đã có số (runRateLive).
    const inDen = Math.abs(sumAll - d.expected) < 1 ? all : all.filter((t) => t.state === "done");
    let parts = 0;
    for (const t of inDen) {
      if (t.state === "cancelled") { hours += t.target; parts += t.target; continue; }
      if (t.state !== "done" || !t.session) { waiting += t.target; parts += t.target; continue; }
      const planH = sessionDurationHours(t.planSlot.startTime, t.planSlot.endTime);
      const liveH = sessionHours(t.session);
      const ratio = planH > 0 ? liveH / planH : 1;
      const lost = t.target * (1 - ratio);
      hours += lost;
      const lived = t.target - lost;
      const actual = t.session.actualGmv ?? 0;
      const r = rateOf(base, t.bucket);
      if (split && r != null) {
        const exp = liveH * r;
        target += lived - exp;
        exec += exp - actual;
      } else combined += lived - actual;
      parts += t.target - actual;
    }
    // Phần còn lại của ngày = GMV ca ngoài kế hoạch (ca mở thêm, ca kế hoạch nối lệch ngày) ⇒ giờ live thêm, bù lại.
    hours += dayGap - parts;
  }

  let tSum = 0, hSum = 0, bSum = 0;
  for (const t of rr.slots) {
    if (t.state === "cancelled" && t.target <= 0) continue;
    const h = sessionDurationHours(t.planSlot.startTime, t.planSlot.endTime);
    tSum += t.target;
    hSum += h;
    const r = rateOf(base, t.bucket);
    if (r != null) bSum += h * r;
  }
  return {
    gap,
    hours,
    target: split ? target : null,
    exec: split ? exec : null,
    combined: split ? null : combined,
    waiting,
    base,
    needRate: hSum > 0 && tSum > 0 ? tSum / hSum : null,
    baseRate: split && hSum > 0 ? bSum / hSum : null
  };
}

export interface LastDay {
  date: string;
  gmv: number;
  shifts: number;
  /** Mẫu số run-rate của ngày (target ngày). */
  target: number;
}

/** Ngày gần nhất (≤ số tới) có ca có số. */
export function lastDayOf(report: AccountRunRate, sessions: LiveSession[]): LastDay | null {
  if (!report.asOf) return null;
  const mStart = `${report.month}-01`;
  let date: string | null = null;
  for (const s of sessions) if (s.date >= mStart && s.date <= report.asOf && isCountable(s) && (!date || s.date > date)) date = s.date;
  if (!date) return null;
  const xs = sessions.filter((s) => s.date === date && isCountable(s));
  const day = report.days.find((d) => d.date === date);
  return { date, gmv: xs.reduce((a, s) => a + (s.actualGmv ?? 0), 0), shifts: xs.length, target: day?.expected ?? 0 };
}
