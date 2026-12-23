import { supabase } from "../supabaseClient";
import type { CostEstimate, CostItem } from "../pnlOverhead";

// Phí quản lý account (bảng 0250, đổi nghĩa 19/12 — lib/pnlOverhead; chỉ ceo/admin đọc/ghi bảng). DB chưa chạy 0250 ⇒ trả null, màn P&L giữ nguyên lãi gộp.

const missingTable = (code?: string) => code === "42P01" || code === "PGRST205";

export async function fetchCostEstimates(): Promise<CostEstimate[] | null> {
  const { data, error } = await supabase.from("company_cost_estimates").select("effective_month, items").order("effective_month").limit(200);
  if (error) {
    if (missingTable(error.code)) return null;
    throw error;
  }
  return (data as { effective_month: string; items: CostItem[] }[]).map((r) => ({ effectiveMonth: r.effective_month, items: r.items.map((i) => ({ ...i, amount: Number(i.amount) || 0 })) }));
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

/** Chỉ TỔNG mỗi bản (0251) — cho màn tính "Hoà vốn" mà role không đọc được bảng. DB chưa chạy 0251 ⇒ đọc thẳng bảng (chỉ ceo/admin ra dòng). */
export async function fetchCompanyCostTotals(): Promise<CostEstimate[]> {
  const { data, error } = await supabase.rpc("company_cost_totals");
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return (await fetchCostEstimates()) ?? [];
    throw error;
  }
  return (data as { effective_month: string; total: number }[]).map((r) => ({ effectiveMonth: r.effective_month, items: [{ label: "", amount: Number(r.total) }] }));
}

/**
 * Phí theo account cho mọi role thấy mức Hoà vốn (0259: chỉ dòng có khoá, bản cũ chỉ ra tổng). DB chưa chạy 0259 ⇒ rơi về tổng (0251): app
 * chia đều tổng cho các account — đúng với bản cũ, còn bản theo account thì chưa đúng tới khi chạy 0259.
 */
export async function fetchAccountFees(): Promise<CostEstimate[]> {
  const { data, error } = await supabase.rpc("company_account_fees");
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return fetchCompanyCostTotals();
    throw error;
  }
  return (data as { effective_month: string; items: CostItem[] }[]).map((r) => ({
    effectiveMonth: r.effective_month,
    items: (r.items ?? []).map((i) => ({ ...i, amount: Number(i.amount) || 0 }))
  }));
}
