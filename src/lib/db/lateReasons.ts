import { supabase } from "../supabaseClient";
import type { LateReason } from "../shiftTime";

// Lý do trễ / restart của ca (migration 0249). Brand không đọc được. DB chưa chạy 0249 ⇒ trả null, app coi như chưa có tính năng
// (không hỏi, không khoá nút Giao ca).

export interface LateReasonRow {
  reasons: LateReason[];
  /** OPS đã sửa ⇒ trợ không ghi đè được. */
  byOps: boolean;
}

const missingTable = (code?: string) => code === "42P01" || code === "PGRST205";

/** Không truyền `sessionIds` = mọi ca (một dòng mỗi ca có khai, rất nhẹ). */
export async function fetchLateReasons(sessionIds?: string[]): Promise<Map<string, LateReasonRow> | null> {
  let q = supabase.from("session_late_reasons").select("session_id, reasons, by_ops");
  if (sessionIds) q = q.in("session_id", sessionIds);
  const { data, error } = await q.limit(5000);
  if (error) {
    if (missingTable(error.code)) return null;
    throw error;
  }
  return new Map((data as { session_id: string; reasons: LateReason[]; by_ops: boolean }[]).map((r) => [r.session_id, { reasons: r.reasons, byOps: r.by_ops }]));
}

/** Mảng rỗng = xoá lý do. */
export async function setLateReasons(sessionId: string, reasons: LateReason[]): Promise<void> {
  const { error } = await supabase.rpc("set_session_late_reasons", { p_session_id: sessionId, p_reasons: reasons });
  if (error) throw error;
}

/**
 * Ca từng khai "Trợ vào muộn" ở Giao ca (0241 ghi sổ roster_changes). Chỉ dựa vào đoạn giờ thì lẫn với ca chia đoạn trợ có chủ ý,
 * nên phải có dòng sổ này. Chỉ ceo / operations / admin / trainer đọc được sổ; người khác nhận danh sách rỗng.
 */
export async function fetchTroLateMarks(): Promise<Set<string>> {
  const { data, error } = await supabase.from("roster_changes").select("session_id").eq("kind", "segments").like("reason", "Trợ vào muộn%").limit(5000);
  if (error) throw error;
  return new Set((data as { session_id: string }[]).map((r) => r.session_id));
}
