import { supabase } from "../supabaseClient";
import { fetchAllPages } from "./fetchAllPages";
import { isRosterBackendMissing } from "./roster";
import type { AssignmentLogRow } from "../roster/history";

// Đọc sổ lịch sử xếp người (0252). Chưa chạy migration ⇒ trả null, màn ẩn phần lịch sử thay vì báo lỗi.

interface DbRow {
  id: number;
  slot_id: string | null;
  session_id: string | null;
  brand_id: string | null;
  platform: string | null;
  date: string;
  start_time: string;
  role: AssignmentLogRow["role"];
  from_talent_id: string | null;
  to_talent_id: string | null;
  stage: AssignmentLogRow["stage"];
  changed_by_name: string | null;
  changed_at: string;
}

const COLS = "id, slot_id, session_id, brand_id, platform, date, start_time, role, from_talent_id, to_talent_id, stage, changed_by_name, changed_at";

/** Các dòng của ca trong khoảng ngày; `afterId` ⇒ chỉ dòng mới hơn (nạp thêm sau mỗi lần đổi, đỡ tải lại cả tháng). */
export async function fetchAssignmentLog(from: string, to: string, afterId = 0): Promise<AssignmentLogRow[] | null> {
  try {
    const rows = await fetchAllPages<DbRow>((a, b) =>
      supabase.from("roster_assignment_log").select(COLS).gte("date", from).lte("date", to).gt("id", afterId).order("id").range(a, b)
    );
    return rows.map((r) => ({
      id: r.id,
      slotId: r.slot_id ?? undefined,
      sessionId: r.session_id ?? undefined,
      brandId: r.brand_id ?? undefined,
      platform: r.platform ?? undefined,
      date: r.date,
      startTime: r.start_time.slice(0, 5),
      role: r.role,
      fromId: r.from_talent_id ?? undefined,
      toId: r.to_talent_id ?? undefined,
      stage: r.stage,
      byName: r.changed_by_name ?? undefined,
      at: r.changed_at
    }));
  } catch (e) {
    if (isRosterBackendMissing(e)) return null;
    throw e;
  }
}

/** Lý do các lần đổi của một ca đã chốt, khoá theo changed_at (trùng với dòng sổ cùng giao dịch). */
export async function fetchSessionChangeReasons(sessionId: string): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("roster_changes").select("changed_at, reason").eq("session_id", sessionId).limit(200);
  if (error) throw error;
  return new Map((data as { changed_at: string; reason: string }[]).map((r) => [r.changed_at, r.reason]));
}

/** id tài khoản → tên người sửa, lấy từ sổ (trainer không đọc được bảng profiles). */
export async function fetchEditorNames(fromIso: string): Promise<Map<string, string>> {
  const { data, error } = await supabase
    .from("roster_assignment_log")
    .select("changed_by, changed_by_name")
    .gte("changed_at", fromIso)
    .not("changed_by_name", "is", null)
    .order("id", { ascending: false })
    .limit(1000);
  if (error) {
    if (isRosterBackendMissing(error)) return new Map();
    throw error;
  }
  return new Map((data as { changed_by: string; changed_by_name: string }[]).map((r) => [r.changed_by, r.changed_by_name]));
}
