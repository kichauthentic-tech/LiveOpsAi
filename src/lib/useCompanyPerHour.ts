import { useEffect, useMemo, useState } from "react";
import type { LiveSession } from "../types";
import { fetchAccountFees } from "./db/companyCosts";
import { accountPerHour, monthOverheads, type CostEstimate } from "./pnlOverhead";

/**
 * Phần phí quản lý account mỗi giờ (lib/pnlOverhead) của một account trong một tháng, cho mức "Hoà vốn". `sessions` = TOÀN BỘ ca công ty
 * (không phải danh sách đã lọc brand) để biết account nào đang chạy và giờ lịch của nó. Khoá account = `brandId|sàn`.
 */
export function useCompanyPerHour(sessions: LiveSession[], enabled: boolean): (month: string, accountKey: string) => number {
  const [costs, setCosts] = useState<CostEstimate[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let off = false;
    fetchAccountFees().then((x) => { if (!off) setCosts(x); }).catch(() => { if (!off) setCosts([]); });
    return () => { off = true; };
  }, [enabled]);
  return useMemo(() => {
    const map = monthOverheads(sessions, costs, [...new Set(sessions.map((s) => s.date.slice(0, 7)))]);
    return (month: string, accountKey: string) => accountPerHour(map, month, accountKey);
  }, [sessions, costs]);
}
