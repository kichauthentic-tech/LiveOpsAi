import { supabase } from "../supabaseClient";

// Ghi chú review tháng từng người (0246) — tuỳ chọn. Bảng chưa có (migration chưa chạy) ⇒ đọc trả null, màn ẩn ô ghi chú.
const TABLE_MISSING = new Set(["PGRST205", "42P01"]);

export interface TalentReview {
  month: string;
  talentId: string;
  note: string;
  action: string;
  updatedAt: string;
}

interface Row {
  month: string;
  talent_id: string;
  note: string | null;
  action: string | null;
  updated_at: string;
}

const fromRow = (r: Row): TalentReview => ({ month: r.month, talentId: r.talent_id, note: r.note ?? "", action: r.action ?? "", updatedAt: r.updated_at });

/** Review của một người, các tháng trong khoảng [fromMonth, toMonth]. null = bảng chưa có. */
export async function fetchTalentReviews(talentId: string, fromMonth: string, toMonth: string): Promise<TalentReview[] | null> {
  const { data, error } = await supabase
    .from("talent_reviews")
    .select("month, talent_id, note, action, updated_at")
    .eq("talent_id", talentId)
    .gte("month", fromMonth)
    .lte("month", toMonth)
    .order("month", { ascending: false });
  if (error) {
    if (TABLE_MISSING.has(error.code ?? "")) return null;
    throw error;
  }
  return (data as Row[]).map(fromRow);
}

/** Ghi (hoặc xoá khi cả hai ô trống) review của một người trong một tháng. */
export async function saveTalentReview(month: string, talentId: string, note: string, action: string): Promise<TalentReview | null> {
  const n = note.trim(), a = action.trim();
  if (!n && !a) {
    const { error } = await supabase.from("talent_reviews").delete().eq("month", month).eq("talent_id", talentId);
    if (error) throw error;
    return null;
  }
  const { data, error } = await supabase
    .from("talent_reviews")
    .upsert({ month, talent_id: talentId, note: n, action: a }, { onConflict: "month,talent_id" })
    .select("month, talent_id, note, action, updated_at")
    .single();
  if (error) throw error;
  return fromRow(data as Row);
}
