import { supabase } from "../supabaseClient";
import type { PlannedCostRow } from "../breakEven";

// Công host + trợ DỰ KIẾN từng ca của account % NMV (RPC 0244) — để tính mốc hoà vốn cho cả role operations (không đọc được rate).
// DB chưa chạy 0244 ⇒ trả map rỗng (không hiện mốc), không báo lỗi.
const MISSING = new Set(["PGRST202", "PGRST205", "42883"]);

export async function fetchPlannedStaffCost(from: string, to: string): Promise<Map<string, PlannedCostRow>> {
  const { data, error } = await supabase.rpc("session_planned_staff_cost", { p_from: from, p_to: to });
  if (error) {
    if (MISSING.has((error as { code?: string }).code ?? "")) return new Map();
    throw error;
  }
  const out = new Map<string, PlannedCostRow>();
  for (const r of (data as { session_id: string; cost: number | string | null; missing: boolean | null }[]) ?? []) {
    out.set(r.session_id, { cost: Number(r.cost) || 0, missing: !!r.missing });
  }
  return out;
}
