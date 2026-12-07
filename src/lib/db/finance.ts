import { supabase } from "../supabaseClient";
import { fetchAllPages } from "./fetchAllPages";
import { SessionFinance } from "../../types";

interface DbSessionFinance {
  session_id: string;
  agency_commission_rate: number;
  studio_cost: number;
  ads_cost: number;
  host_fix_rate_override: number | null;
  host_commission_rate_override: number | null;
  approval_status: SessionFinance["approvalStatus"];
  approved_by: string | null;
  approved_at: string | null;
  notes: string | null;
}

function fromDb(row: DbSessionFinance): SessionFinance {
  return {
    sessionId: row.session_id,
    agencyCommissionRate: row.agency_commission_rate,
    studioCost: row.studio_cost,
    adsCost: row.ads_cost,
    hostFixRateOverride: row.host_fix_rate_override ?? undefined,
    hostCommissionRateOverride: row.host_commission_rate_override ?? undefined,
    approvalStatus: row.approval_status,
    approvedByUserId: row.approved_by ?? undefined,
    approvedAt: row.approved_at ?? undefined,
    notes: row.notes ?? ""
  };
}

// session_finance is a sidecar 1-row-per-session table (like rolePermissions' 1-row-per-role) —
// rows are upserted, never freely created/deleted independent of their live_session.
export async function fetchSessionFinances(): Promise<SessionFinance[]> {
  // Một dòng cho mỗi ca có số — nền cho toàn bộ P&L, mất dòng là số sai mà không ai biết.
  // Xem src/lib/db/fetchAllPages.ts.
  const rows = await fetchAllPages<DbSessionFinance>((from, to) =>
    supabase.from("session_finance").select("*").order("session_id", { ascending: true }).range(from, to)
  );
  return rows.map(fromDb);
}

// Ghi session_finance (chi phí studio, nút Duyệt) gỡ cùng màn Finance 07/12 — bảng 0 dòng; client chỉ còn đọc cho pnl.ts.
