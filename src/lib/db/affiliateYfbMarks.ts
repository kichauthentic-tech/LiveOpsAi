import { supabase } from "../supabaseClient";
import { featureOffError } from "../featureOff";
import { fetchAllPages } from "./fetchAllPages";
import type { AffMark } from "../affiliate/yfbMarks";
import type { ReportPlatform } from "../reportPlatform";

// Dấu "do YFB book" của creator và video (migration 0272). Theo (brand, sàn), dùng chung mọi tháng.

interface DbRow { kind: AffMark["kind"]; key: string; yfb: boolean; from_date: string | null }
const missing = (e: unknown): boolean => ["42P01", "PGRST205", "PGRST200"].includes((e as { code?: string })?.code ?? "");

/** null = DB chưa chạy 0272. */
export async function fetchYfbMarks(brandId: string, platform: ReportPlatform): Promise<AffMark[] | null> {
  try {
    const rows = await fetchAllPages<DbRow>((from, to) => supabase.from("brand_affiliate_yfb_marks").select("kind, key, yfb, from_date")
      .eq("brand_id", brandId).eq("platform", platform).order("kind").order("key").range(from, to));
    return rows.map((r) => ({ kind: r.kind, key: r.key, yfb: r.yfb, ...(r.from_date ? { from: r.from_date } : {}) }));
  } catch (e) {
    if (missing(e)) return null;
    throw e;
  }
}

export async function saveYfbMarks(brandId: string, platform: ReportPlatform, marks: AffMark[]): Promise<void> {
  const at = new Date().toISOString();
  const rows = marks.map((m) => ({ brand_id: brandId, platform, kind: m.kind, key: m.key, yfb: m.yfb, from_date: m.from ?? null, updated_at: at }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("brand_affiliate_yfb_marks").upsert(rows.slice(i, i + 500), { onConflict: "brand_id,platform,kind,key" });
    if (error) throw missing(error) ? featureOffError("tách creator YFB", `brand_affiliate_yfb_marks chưa có (migration 0272): ${error.message}`) : error;
  }
}
