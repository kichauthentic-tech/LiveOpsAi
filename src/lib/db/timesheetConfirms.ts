import { supabase } from "../supabaseClient";
import { fetchAllPages } from "./fetchAllPages";
import type { ConfirmLine, TimesheetConfirm, TimesheetDispute } from "../hr/confirm";

// Bảng timesheet_confirmations (0280). RLS: talent đọc dòng của mình, CEO/admin đọc hết. Ghi chỉ qua RPC submit_my_timesheet.

interface DbRow {
  talent_id: string;
  month: string;
  status: TimesheetConfirm["status"];
  lines: { session_id: string; role: ConfirmLine["role"]; minutes: number; night: number }[];
  disputes: { session_id: string; note: string }[];
  submitted_at: string;
}

const fromDb = (r: DbRow): TimesheetConfirm => ({
  talentId: r.talent_id,
  month: r.month,
  status: r.status,
  lines: r.lines.map((l) => ({ sessionId: l.session_id, role: l.role, minutes: Number(l.minutes), night: Number(l.night) })),
  disputes: r.disputes.map((d) => ({ sessionId: d.session_id, note: d.note })),
  submittedAt: r.submitted_at
});

/** 0280 chưa chạy trên DB ⇒ màn ẩn phần xác nhận thay vì báo lỗi. */
export function isTimesheetConfirmMissing(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01";
}

export async function fetchTimesheetConfirms(month: string): Promise<TimesheetConfirm[]> {
  const rows = await fetchAllPages<DbRow>((from, to) =>
    supabase
      .from("timesheet_confirmations")
      .select("talent_id, month, status, lines, disputes, submitted_at")
      .eq("month", month)
      .order("talent_id", { ascending: true })
      .range(from, to)
  );
  return rows.map(fromDb);
}

export async function submitMyTimesheet(month: string, lines: ConfirmLine[], disputes: TimesheetDispute[]): Promise<TimesheetConfirm> {
  const { data, error } = await supabase.rpc("submit_my_timesheet", {
    p_month: month,
    p_lines: lines.map((l) => ({ session_id: l.sessionId, role: l.role, minutes: l.minutes, night: l.night })),
    p_disputes: disputes.map((d) => ({ session_id: d.sessionId, note: d.note }))
  });
  if (error) throw error;
  return fromDb(data as DbRow);
}
