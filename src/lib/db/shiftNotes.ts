import { supabase } from "../supabaseClient";
import type { ReportPlatform } from "../reportPlatform";
import type { DraftLine, ShiftNote, ShiftNoteKind, ShiftNoteSource } from "../shiftNotes";
import { assertAffected } from "./assertAffected";

// Lưu ý ca (0279). RLS: OPS, trainer ghi; talent chỉ đọc và báo qua RPC; brand không đọc được.

interface DbShiftNote {
  id: string;
  brand_id: string;
  platform: ReportPlatform;
  kind: ShiftNoteKind;
  body: string;
  from_date: string;
  to_date: string;
  source: ShiftNoteSource;
  data_at: string | null;
  sort_no: number;
  created_by_name: string;
  created_at: string;
  wrong_by_name: string | null;
}

const fromDb = (r: DbShiftNote): ShiftNote => ({
  id: r.id,
  brandId: r.brand_id,
  platform: r.platform,
  kind: r.kind,
  body: r.body,
  fromDate: r.from_date,
  toDate: r.to_date,
  source: r.source,
  dataAt: r.data_at,
  sortNo: r.sort_no,
  byName: r.created_by_name,
  createdAt: r.created_at,
  wrongByName: r.wrong_by_name
});

/** Lưu ý áp dụng trong ngày `date`. null = DB chưa chạy 0279 ⇒ màn ẩn khối này. */
export async function fetchShiftNotes(date: string): Promise<ShiftNote[] | null> {
  const { data, error } = await supabase
    .from("shift_notes")
    .select("id, brand_id, platform, kind, body, from_date, to_date, source, data_at, sort_no, created_by_name, created_at, wrong_by_name")
    .lte("from_date", date)
    .gte("to_date", date)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return null;
    throw error;
  }
  return (data as DbShiftNote[]).map(fromDb);
}

export async function addShiftNotes(brandId: string, platform: ReportPlatform, fromDate: string, toDate: string, lines: DraftLine[]): Promise<void> {
  const rows = lines.map((l, i) => ({ brand_id: brandId, platform, kind: l.kind, body: l.body, from_date: fromDate, to_date: toDate, sort_no: i + 1 }));
  const { data, error } = await supabase.from("shift_notes").insert(rows).select("id");
  if (error) throw error;
  assertAffected(data, "ghi lưu ý");
}

/** Thay toàn bộ dòng từ sàn của kênh bằng bản mới lấy. */
export async function replaceShopNotes(brandId: string, platform: ReportPlatform, dataAt: string, lines: DraftLine[]): Promise<void> {
  const { error } = await supabase.rpc("replace_shop_notes", { p_brand_id: brandId, p_platform: platform, p_data_at: dataAt, p_lines: lines });
  if (error) throw error;
}

export async function updateShiftNote(id: string, body: string): Promise<void> {
  const { data, error } = await supabase.from("shift_notes").update({ body: body.trim(), wrong_by_name: null, wrong_at: null }).eq("id", id).select("id");
  if (error) throw error;
  assertAffected(data, "sửa lưu ý");
}

export async function deleteShiftNote(id: string): Promise<void> {
  const { data, error } = await supabase.from("shift_notes").delete().eq("id", id).select("id");
  if (error) throw error;
  assertAffected(data, "xoá lưu ý");
}

export async function reportOutOfStock(brandId: string, platform: ReportPlatform, date: string, body: string): Promise<void> {
  const { error } = await supabase.rpc("report_out_of_stock", { p_brand_id: brandId, p_platform: platform, p_date: date, p_body: body });
  if (error) throw error;
}

export async function flagShiftNote(id: string): Promise<void> {
  const { error } = await supabase.rpc("flag_shift_note", { p_id: id });
  if (error) throw error;
}
