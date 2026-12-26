import { supabase } from "../supabaseClient";
import { featureOffError } from "../featureOff";

// Ghi chú theo ngày của Toàn Cảnh Tháng: lý do mà số liệu không cho biết (Brand cắt ngân sách, hàng về trễ…). Dùng chung bảng
// `dashboard_notes` (0260, chỉ ceo/operations/admin): month = tháng của ngày, note_key = "tl|<brandId>|<sàn>|<ngày>". Tiền tố
// "tl|" đứng sau mọi khoá theo tuần ("2026-…") nên không lẫn vào ghi chú Dashboard.

const keyOf = (brandId: string, platform: string, date: string) => `tl|${brandId}|${platform}|${date}`;

export async function fetchTimelineNotes(brandId: string, platform: string, months: string[]): Promise<Record<string, string>> {
  const prefix = `tl|${brandId}|${platform}|`;
  const { data, error } = await supabase.from("dashboard_notes").select("note_key, body").in("month", months).gte("note_key", prefix).lt("note_key", `${prefix}~`).limit(400);
  if (error) throw error;
  return Object.fromEntries((data as { note_key: string; body: string }[]).map((r) => [r.note_key.slice(prefix.length), r.body]));
}

export async function saveTimelineNote(brandId: string, platform: string, date: string, text: string): Promise<void> {
  const month = date.slice(0, 7), note_key = keyOf(brandId, platform, date), body = text.trim();
  if (!body) {
    const { error } = await supabase.from("dashboard_notes").delete().eq("month", month).eq("note_key", note_key);
    if (error) throw error;
    return;
  }
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("dashboard_notes")
    .upsert({ month, note_key, body, updated_by: auth.user?.id ?? null, updated_at: new Date().toISOString() }, { onConflict: "month,note_key" })
    .select("note_key")
    .single();
  if (error) throw error.code === "42P01" ? featureOffError("ghi chú ngày", `dashboard_notes chưa có (0260): ${error.message}`) : error;
}
