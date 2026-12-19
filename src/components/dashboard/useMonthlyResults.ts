import { useEffect, useMemo, useState } from "react";
import type { BrandMonthPlan, BrandMonthPlanSlot, LiveSession, ShiftSlot } from "../../types";
import { monthPlanRead, planStatusesRead } from "../../lib/db/monthPlans";
import { channelMonthResult, type MonthResult } from "../../lib/performance/monthlyResults";
import { brandPlatformKey, platformOf } from "../../lib/reportPlatform";
import type { ChannelRef } from "./useChannelCards";

// Nạp kế hoạch chốt của NHIỀU tháng một lượt để dựng bảng "% KPI qua các tháng" (lib/performance/monthlyResults.ts).
// Chỉ đọc: trạng thái kế hoạch từng tháng + ca kế hoạch của kênh đã chốt (cùng lượt đọc có cache của useChannelCards).

export const resultKey = (brandId: string, platform: string, month: string) => `${brandPlatformKey(brandId, platform as never)}|${month}`;

export function useMonthlyResults(opts: { months: string[]; today: string; refs: ChannelRef[]; sessions: LiveSession[]; shiftSlots: ShiftSlot[] }): { results: Map<string, MonthResult>; loading: boolean } {
  const { months, today, refs, sessions, shiftSlots } = opts;
  const monthKey = months.join(",");
  const refKey = refs.map((r) => brandPlatformKey(r.brand.id, r.platform)).join(",");
  const [data, setData] = useState<{ key: string; plans: Map<string, BrandMonthPlan>; slots: Map<string, BrandMonthPlanSlot[]> } | null>(null);
  const key = `${monthKey}|${refKey}`;

  useEffect(() => {
    if (refs.length === 0) return;
    let alive = true;
    (async () => {
      const plans = new Map<string, BrandMonthPlan>();
      const slots = new Map<string, BrandMonthPlanSlot[]>();
      const perMonth = await Promise.all(months.map((m) => planStatusesRead.take(m).then((map) => [m, map] as const).catch(() => [m, new Map<string, BrandMonthPlan>()] as const)));
      const jobs: Promise<void>[] = [];
      for (const [m, map] of perMonth) {
        for (const r of refs) {
          const plan = map.get(brandPlatformKey(r.brand.id, r.platform));
          if (!plan) continue;
          const k = resultKey(r.brand.id, r.platform, m);
          plans.set(k, plan);
          if (plan.status === "locked") jobs.push(monthPlanRead.take(r.brand.id, m, r.platform).then((x) => { slots.set(k, x?.slots ?? []); }).catch(() => { slots.set(k, []); }));
        }
      }
      await Promise.all(jobs);
      if (alive) setData({ key, plans, slots });
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- monthKey/refKey là khoá thật của months/refs
  }, [key]);

  const ready = data?.key === key;
  const results = useMemo(() => {
    const out = new Map<string, MonthResult>();
    if (!ready || !data) return out;
    for (const r of refs) {
      const ch = sessions.filter((s) => s.brandId === r.brand.id && platformOf(s) === r.platform);
      for (const m of months) {
        const k = resultKey(r.brand.id, r.platform, m);
        out.set(k, channelMonthResult({ month: m, today, sessions: ch, shiftSlots: shiftSlots.filter((sl) => sl.brandId === r.brand.id), plan: data.plans.get(k) ?? null, planSlots: data.slots.get(k) ?? null }));
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refKey/monthKey là khoá của refs/months
  }, [ready, data, sessions, shiftSlots, today, key]);

  return { results, loading: !ready && refs.length > 0 };
}
