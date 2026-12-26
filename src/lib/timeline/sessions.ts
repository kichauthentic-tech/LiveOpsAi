import type { LiveSession } from "../../types";
import { liveHoursOf } from "../performance/brandCommitment";
import { assertOnePlatform } from "../platforms/perf";
import { hasLiveEvidence, hasSessionData } from "../sessionStatus";

export interface LiveDay { hours: number; zeroHours: number; liveGmv: number }

/** Giờ live và doanh số phiên theo ngày, từ Sổ Ca. Ca có số mà không đơn nào = "giờ live không ra đơn". */
export function liveDays(sessions: LiveSession[], start: string, end: string): Map<string, LiveDay> {
  assertOnePlatform(sessions, "liveDays");
  const out = new Map<string, LiveDay>();
  for (const s of sessions) {
    if (s.date < start || s.date > end || s.status === "Cancelled" || s.status === "Upcoming" || !hasLiveEvidence(s)) continue;
    const h = liveHoursOf(s);
    const d = out.get(s.date) ?? { hours: 0, zeroHours: 0, liveGmv: 0 };
    d.hours += h;
    d.liveGmv += s.actualGmv || 0;
    if (hasSessionData(s) && !(s.totalOrders > 0) && !(s.actualGmv > 0)) d.zeroHours += h;
    out.set(s.date, d);
  }
  return out;
}
