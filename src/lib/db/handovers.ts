import { supabase } from "../supabaseClient";
import { EarlyLeaveReason, LiveSession } from "../../types";
import { fetchSessionById } from "./sessions";
import type { SnapshotRoomRow } from "../liveSnapshot/extractRooms";
import { featureOffError } from "../featureOff";

// Giao ca + số lúc đổi host: CẢ HAI SÀN bằng file (TikTok Creator-Live-Performance, Shopee Live List — migration 0154). Phần gõ tay
// (0144/0147: submit_session_handover, submit_segment_checkpoint, handover_previous) còn trong DB nhưng client không gọi nữa.

/** Giao ca: file số liệu đã up ở bước 1 (apply_session_live_snapshot) — bước này chỉ ghi sự cố/OT/ghi chú và đánh dấu đã giao.
 *  DB từ chối khi ca chưa có file. */
export async function submitFileHandover(
  sessionId: string,
  v: { otMinutes: number; earlyLeaveMinutes: number; lateMinutes: number; earlyLeaveReason?: EarlyLeaveReason | null; restartCount: number; hostLate: boolean; statusNote: string }
): Promise<LiveSession> {
  // p_early_leave_reason (0180) chỉ gửi khi có — DB chưa chạy 0180 vẫn nhận lời gọi 6 tham số như cũ.
  const { error } = await supabase.rpc("submit_file_handover", {
    p_session_id: sessionId,
    p_ot_minutes: v.otMinutes,
    p_early_leave_minutes: v.earlyLeaveMinutes,
    p_restart_count: v.restartCount,
    p_host_late: v.hostLate,
    p_status_note: v.statusNote,
    ...(v.earlyLeaveMinutes > 0 && v.earlyLeaveReason ? { p_early_leave_reason: v.earlyLeaveReason } : {}),
    // p_late_minutes (0213) chỉ gửi khi có — DB chưa chạy 0213 vẫn nhận lời gọi cũ.
    ...(v.lateMinutes > 0 ? { p_late_minutes: v.lateMinutes } : {})
  });
  if (error) throw error;
  return fetchSessionById(sessionId);
}

/** Trợ vào muộn (0241): ghi trợ chính làm từ phút `lateMinutes` tới hết ca; 0 = bỏ, trợ làm cả ca. Người giao ca gọi được. */
export async function setCoHostLateStart(sessionId: string, lateMinutes: number): Promise<void> {
  const { error } = await supabase.rpc("set_co_host_late_start", { p_session_id: sessionId, p_late_minutes: Math.max(0, Math.round(lateMinutes)) });
  if (error) throw error;
}

/** Host vào muộn (0256): như trên nhưng cho host chính của ca. */
export async function setHostLateStart(sessionId: string, lateMinutes: number): Promise<void> {
  const { error } = await supabase.rpc("set_host_late_start", { p_session_id: sessionId, p_late_minutes: Math.max(0, Math.round(lateMinutes)) });
  if (error) throw error;
}

/** Số lúc đổi host giữa ca: up file số liệu tải đúng lúc host xuống — không gõ tay. atMin = phút kể từ giờ bắt đầu ca. */
export async function applySegmentCheckpointFile(sessionId: string, atMin: number, fileName: string, rows: SnapshotRoomRow[]): Promise<LiveSession> {
  const { error } = await supabase.rpc("apply_segment_checkpoint_file", {
    p_session_id: sessionId,
    p_at_min: atMin,
    p_file_name: fileName,
    p_rows: rows
  });
  if (error) throw error;
  return fetchSessionById(sessionId);
}

/** Gõ GMV đúng của host xuống giữa ca khi file tải trễ (0215). Đơn/lượt xem chia theo % GMV so với số file cũ. */
export async function setSegmentCheckpointGmv(sessionId: string, atMin: number, gmv: number): Promise<LiveSession> {
  const { error } = await supabase.rpc("set_segment_checkpoint_gmv", { p_session_id: sessionId, p_at_min: atMin, p_gmv: gmv });
  if (error) {
    if (error.code === "PGRST202") throw featureOffError("nhập tay GMV lúc đổi host", "migration 0215 — rpc set_segment_checkpoint_gmv");
    throw error;
  }
  return fetchSessionById(sessionId);
}

/** Ads cost của ca (0262): host/trợ của ca hoặc OPS ghi, lúc giao ca hay sau đó. null = xoá số đã nhập. */
export async function setSessionAdsCost(sessionId: string, adsCost: number | null): Promise<LiveSession> {
  const { error } = await supabase.rpc("set_session_ads_cost", { p_session_id: sessionId, p_ads_cost: adsCost });
  if (error) {
    if (error.code === "PGRST202") throw featureOffError("nhập Ads cost từng ca", "migration 0262 — rpc set_session_ads_cost");
    throw error;
  }
  return fetchSessionById(sessionId);
}
