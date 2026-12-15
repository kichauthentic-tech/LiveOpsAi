import { supabase } from "../supabaseClient";
import { featureOffError } from "../featureOff";
import type { SkuPlatform } from "../sku/skuHistory";
import type { PricePlan } from "../pricePlan/pricePlan";

export interface BrandPricePlanRow {
  id: string;
  brandId: string;
  platform: SkuPlatform;
  month: string; // "YYYY-MM"
  plan: PricePlan;
  updatedAt: string;
}

interface DbRow {
  id: string;
  brand_id: string;
  platform: SkuPlatform;
  month: string;
  payload: PricePlan;
  updated_at: string;
}

const MISSING = new Set(["42P01", "PGRST205", "PGRST200"]);

export async function fetchBrandPricePlans(brandId: string): Promise<BrandPricePlanRow[]> {
  const { data, error } = await supabase.from("brand_price_plans").select("*").eq("brand_id", brandId).order("month", { ascending: false });
  if (error) {
    if (MISSING.has(error.code ?? "")) throw featureOffError("bảng giá dự kiến", `brand_price_plans chưa có (migration 0254): ${error.message}`);
    throw error;
  }
  return (data as DbRow[]).map((r) => ({ id: r.id, brandId: r.brand_id, platform: r.platform, month: r.month, plan: r.payload, updatedAt: r.updated_at }));
}

/** Một bản cho mỗi (brand, sàn, tháng): nhập lại thì thay bản cũ. */
export async function savePricePlan(brandId: string, platform: SkuPlatform, month: string, plan: PricePlan, userId?: string | null): Promise<void> {
  const { error } = await supabase
    .from("brand_price_plans")
    .upsert({ brand_id: brandId, platform, month, payload: plan, updated_by: userId ?? null, updated_at: new Date().toISOString() }, { onConflict: "brand_id,platform,month" });
  if (error) {
    if (MISSING.has(error.code ?? "")) throw featureOffError("lưu bảng giá dự kiến", `brand_price_plans chưa có (migration 0254): ${error.message}`);
    throw error;
  }
}

export async function deletePricePlan(id: string): Promise<void> {
  const { data, error } = await supabase.from("brand_price_plans").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Không xoá được — tài khoản của bạn không có quyền, hoặc bản này đã bị xoá.");
}
