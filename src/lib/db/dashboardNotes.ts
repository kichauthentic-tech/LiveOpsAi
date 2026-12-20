import { supabase } from "../supabaseClient";
import { addDays } from "../dateUtils";

// Ghi chú insight dưới từng phần của Dashboard, GIỮ THEO TUẦN (20/12/2026; bảng 0260, chỉ ceo/operations/admin). Tuần = thứ Hai→Chủ nhật,
// `week` = ngày thứ Hai "YYYY-MM-DD". Không đổi bảng 0260: dòng lưu month = tháng của thứ Hai, note_key = "<thứ Hai>|<khoá phần>"
// (vd "2026-12-14|all:table"), nên đọc một tuần = lọc note_key theo tiền tố ngày. Mỗi tuần một bản riêng, tuần sau không đè tuần trước.
// Bảng chưa có ⇒ lưu tạm trên máy này (localStorage, theo tuần); khi bảng có, lần đọc đầu chuyển ghi chú lưu tạm của tuần đó lên DB.

export interface DashboardNote { text: string; updatedAt: string }
export type DashboardNotes = Record<string, DashboardNote>;
export interface DashboardNotesRead { notes: DashboardNotes; prev: DashboardNotes; shared: boolean }

const MISSING = new Set(["42P01", "PGRST205", "PGRST200"]);
const lsKey = (week: string) => `liveops.dashboardNotes.w.${week}`;
const SEP = "|";

function readLocal(week: string): DashboardNotes {
  try {
    const raw = localStorage.getItem(lsKey(week));
    return raw ? (JSON.parse(raw) as DashboardNotes) : {};
  } catch {
    return {};
  }
}
function writeLocal(week: string, notes: DashboardNotes): void {
  try { localStorage.setItem(lsKey(week), JSON.stringify(notes)); } catch { /* đầy bộ nhớ: bỏ qua */ }
}

/** Ghi chú lưu tạm (lúc bảng chưa có) → DB. Khoá đã có trên DB giữ bản DB. Lỗi ghi ⇒ giữ bản tạm, lần sau thử lại. */
async function moveLocalToDb(week: string, notes: DashboardNotes): Promise<void> {
  const local = readLocal(week);
  const keys = Object.keys(local).filter((k) => !notes[k] && local[k].text.trim());
  if (keys.length === 0) { if (Object.keys(local).length) localStorage.removeItem(lsKey(week)); return; }
  const { data: auth } = await supabase.auth.getUser();
  const rows = keys.map((k) => ({ month: week.slice(0, 7), note_key: `${week}${SEP}${k}`, body: local[k].text, updated_by: auth.user?.id ?? null, updated_at: local[k].updatedAt }));
  const { error } = await supabase.from("dashboard_notes").upsert(rows, { onConflict: "month,note_key" });
  if (error) { console.warn("[LiveOps] chưa chuyển được ghi chú Dashboard lưu tạm lên DB:", error.message); return; }
  for (const k of keys) notes[k] = local[k];
  localStorage.removeItem(lsKey(week));
}

/** Ghi chú của tuần `week` (thứ Hai) và của tuần liền trước (để "Chép từ tuần trước"). */
export async function fetchDashboardNotes(week: string): Promise<DashboardNotesRead> {
  const prevWeek = addDays(week, -7);
  // Khoá của hai tuần đều bắt đầu bằng ngày thứ Hai: [tuần trước, tuần này + "}") ('}' đứng sau '|').
  const { data, error } = await supabase.from("dashboard_notes").select("note_key, body, updated_at").gte("note_key", prevWeek).lt("note_key", `${week}}`).limit(4000);
  if (error) {
    if (MISSING.has(error.code ?? "")) return { notes: readLocal(week), prev: readLocal(prevWeek), shared: false };
    throw error;
  }
  const notes: DashboardNotes = {}, prev: DashboardNotes = {};
  for (const r of data as { note_key: string; body: string; updated_at: string }[]) {
    const i = r.note_key.indexOf(SEP);
    if (i < 0) continue;
    const day = r.note_key.slice(0, i), key = r.note_key.slice(i + 1);
    if (day === week) notes[key] = { text: r.body, updatedAt: r.updated_at };
    else if (day === prevWeek) prev[key] = { text: r.body, updatedAt: r.updated_at };
  }
  await moveLocalToDb(week, notes);
  return { notes, prev, shared: true };
}

/** text rỗng/null = xoá ghi chú. Trả bản ghi đã lưu (null nếu đã xoá). */
export async function saveDashboardNote(week: string, key: string, text: string | null, shared: boolean): Promise<DashboardNote | null> {
  const body = (text ?? "").trim();
  const updatedAt = new Date().toISOString();
  if (!shared) {
    const all = readLocal(week);
    if (body) all[key] = { text: body, updatedAt };
    else delete all[key];
    writeLocal(week, all);
    return body ? all[key] : null;
  }
  const noteKey = `${week}${SEP}${key}`;
  if (!body) {
    const { error } = await supabase.from("dashboard_notes").delete().eq("month", week.slice(0, 7)).eq("note_key", noteKey);
    if (error) throw error;
    return null;
  }
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("dashboard_notes")
    .upsert({ month: week.slice(0, 7), note_key: noteKey, body, updated_by: auth.user?.id ?? null, updated_at: updatedAt }, { onConflict: "month,note_key" })
    .select("note_key")
    .single();
  if (error) throw error;
  return { text: body, updatedAt };
}
