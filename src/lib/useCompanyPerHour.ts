import { useEffect, useMemo, useState } from "react";
import type { LiveSession } from "../types";
import { fetchCompanyCostTotals } from "./db/companyCosts";
import { monthOverheads, type CostEstimate } from "./pnlOverhead";

/** Chi phí công ty mỗi giờ live của một tháng, cho mức "Hoà vốn". `sessions` = TOÀN BỘ ca công ty, không phải danh sách đã lọc brand. */
export function useCompanyPerHour(sessions: LiveSession[], enabled: boolean): (month: string) => number {
  const [costs, setCosts] = useState<CostEstimate[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let off = false;
    fetchCompanyCostTotals().then((x) => { if (!off) setCosts(x); }).catch(() => { if (!off) setCosts([]); });
    return () => { off = true; };
  }, [enabled]);
  return useMemo(() => {
    const map = monthOverheads(sessions, costs, [...new Set(sessions.map((s) => s.date.slice(0, 7)))]);
    return (month: string) => map.get(month)?.perHour ?? 0;
  }, [sessions, costs]);
}
