import { supabase } from "../supabaseClient";
import type { CostEstimate, CostItem } from "../pnlOverhead";

// Chi phí công ty ước tính (migration 0250, chỉ ceo/admin). DB chưa chạy 0250 ⇒ trả null, màn P&L giữ nguyên lãi gộp.

const missingTable = (code?: string) => code === "42P01" || code === "PGRST205";

export async function fetchCostEstimates(): Promise<CostEstimate[] | null> {
  const { data, error } = await supabase.from("company_cost_estimates").select("effective_month, items").order("effective_month").limit(200);
  if (error) {
    if (missingTable(error.code)) return null;
    throw error;
  }
  return (data as { effective_month: string; items: CostItem[] }[]).map((r) => ({ effectiveMonth: r.effective_month, items: r.items }));
}

export async function saveCostEstimate(e: CostEstimate): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("company_cost_estimates")
    .upsert({ effective_month: e.effectiveMonth, items: e.items, updated_by: auth.user?.id ?? null, updated_at: new Date().toISOString() }, { onConflict: "effective_month" })
    .select("effective_month")
    .single();
  if (error) throw error;
}
