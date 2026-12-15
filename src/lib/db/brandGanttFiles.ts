import { supabase } from "../supabaseClient";
import { featureOffError } from "../featureOff";

export interface BrandGanttFile {
  id: string;
  brandId: string;
  month: string; // "YYYY-MM"
  fileName: string;
  html: string;
  updatedAt: string;
}

interface DbRow {
  id: string;
  brand_id: string;
  month: string;
  file_name: string;
  html: string;
  updated_at: string;
}

const MISSING = new Set(["42P01", "PGRST205", "PGRST200"]);

export async function fetchBrandGanttFiles(brandId: string): Promise<BrandGanttFile[]> {
  const { data, error } = await supabase.from("brand_gantt_files").select("*").eq("brand_id", brandId).order("month", { ascending: false });
  if (error) {
    if (MISSING.has(error.code ?? "")) throw featureOffError("sơ đồ Gantt", `brand_gantt_files chưa có (migration 0255): ${error.message}`);
    throw error;
  }
  return (data as DbRow[]).map((r) => ({ id: r.id, brandId: r.brand_id, month: r.month, fileName: r.file_name, html: r.html, updatedAt: r.updated_at }));
}

/** Một file cho mỗi (brand, tháng): đưa lên lại thì thay bản cũ. */
export async function saveBrandGanttFile(brandId: string, month: string, fileName: string, html: string): Promise<void> {
  const { error } = await supabase
    .from("brand_gantt_files")
    .upsert({ brand_id: brandId, month, file_name: fileName, html, updated_at: new Date().toISOString() }, { onConflict: "brand_id,month" });
  if (error) {
    if (MISSING.has(error.code ?? "")) throw featureOffError("lưu sơ đồ Gantt", `brand_gantt_files chưa có (migration 0255): ${error.message}`);
    throw error;
  }
}

export async function deleteBrandGanttFile(id: string): Promise<void> {
  const { data, error } = await supabase.from("brand_gantt_files").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Không xoá được — tài khoản của bạn không có quyền, hoặc file đã bị xoá.");
}

/** Tháng "YYYY-MM" đọc từ tiêu đề file Gantt ("… T12/2026 …"); null nếu không thấy. */
export function monthFromGanttHtml(html: string): string | null {
  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "";
  const m = title.match(/T(\d{1,2})\s*\/\s*(\d{4})/) ?? html.slice(0, 4000).match(/T(\d{1,2})\s*\/\s*(\d{4})/);
  if (!m) return null;
  const mo = Number(m[1]);
  return mo >= 1 && mo <= 12 ? `${m[2]}-${String(mo).padStart(2, "0")}` : null;
}
