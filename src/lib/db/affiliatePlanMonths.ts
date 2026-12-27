import { supabase } from "../supabaseClient";
import { AffiliatePlanMonth } from "../../types";
import { DEFAULT_FX_RATE } from "../affiliate/plan";
import type { VideoTarget } from "../affiliate/videoTarget";
import { featureOffError } from "../featureOff";

// Trạng thái kế hoạch Affiliate theo (brand, tháng) — migration 0155: tỷ giá cho cột "Đơn vị $" và "Chốt, gửi brand".
// Brand chỉ đọc được tháng ĐÃ CHỐT (RLS), nên với role brand "không có dòng" = chưa chốt.

interface DbPlanMonth {
  brand_id: string;
  period_month: string;
  fx_rate: number;
  published_at: string | null;
}

const fromDb = (r: DbPlanMonth): AffiliatePlanMonth => ({
  brandId: r.brand_id,
  periodMonth: r.period_month,
  fxRate: Number(r.fx_rate) || DEFAULT_FX_RATE,
  publishedAt: r.published_at ?? undefined
});

/** periodMonth "YYYY-MM-01". Chưa có dòng → null (chưa lập/chưa chốt). Ném lỗi khi DB chưa chạy 0155. */
export async function fetchAffiliatePlanMonth(brandId: string, periodMonth: string): Promise<AffiliatePlanMonth | null> {
  const { data, error } = await supabase
    .from("brand_affiliate_plan_months")
    .select("*")
    .eq("brand_id", brandId)
    .eq("period_month", periodMonth)
    .maybeSingle();
  if (error) throw error;
  return data ? fromDb(data as DbPlanMonth) : null;
}

/** Chỉ ghi những khoá được truyền: đổi tỷ giá không đụng tới trạng thái chốt và ngược lại. `published` true = chốt, false = thu hồi. */
export async function upsertAffiliatePlanMonth(
  brandId: string,
  periodMonth: string,
  patch: { fxRate?: number; published?: boolean }
): Promise<AffiliatePlanMonth> {
  const row: Record<string, unknown> = { brand_id: brandId, period_month: periodMonth };
  if (patch.fxRate != null) row.fx_rate = patch.fxRate;
  if (patch.published !== undefined) {
    row.published_at = patch.published ? new Date().toISOString() : null;
    row.published_by = patch.published ? (await supabase.auth.getSession()).data.session?.user.id ?? null : null;
  }
  const { data, error } = await supabase
    .from("brand_affiliate_plan_months")
    .upsert(row, { onConflict: "brand_id,period_month" })
    .select()
    .single();
  if (error) throw error;
  return fromDb(data as DbPlanMonth);
}

// Target video của tháng (migration 0270), cùng dòng (brand, tháng) nhưng đọc/ghi riêng: DB chưa có hai cột này thì phần còn lại của kế hoạch vẫn chạy.

const noVideoColumns = (e: { code?: string; message?: string }) => e.code === "42703" || e.code === "PGRST204" || /video_target_/.test(e.message ?? "");

/** null = DB chưa chạy 0270. Tháng chưa đặt target → {}. */
export async function fetchVideoTarget(brandId: string, periodMonth: string): Promise<VideoTarget | null> {
  const { data, error } = await supabase
    .from("brand_affiliate_plan_months")
    .select("video_target_gmv, video_target_posts")
    .eq("brand_id", brandId)
    .eq("period_month", periodMonth)
    .maybeSingle();
  if (error) {
    if (noVideoColumns(error)) return null;
    throw error;
  }
  const r = data as { video_target_gmv: number | null; video_target_posts: number | null } | null;
  return { gmv: r?.video_target_gmv == null ? undefined : Number(r.video_target_gmv), posts: r?.video_target_posts ?? undefined };
}

export async function saveVideoTarget(brandId: string, periodMonth: string, t: VideoTarget): Promise<void> {
  const { error } = await supabase
    .from("brand_affiliate_plan_months")
    .upsert({ brand_id: brandId, period_month: periodMonth, video_target_gmv: t.gmv ?? null, video_target_posts: t.posts ?? null }, { onConflict: "brand_id,period_month" });
  if (error) throw noVideoColumns(error) ? featureOffError("lưu target video", `migration 0270: ${error.message}`) : error;
}
