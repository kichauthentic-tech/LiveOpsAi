import { supabase } from "../supabaseClient";
import { snapshotRowsFromParsed } from "../liveSnapshot/extractRooms";
import type { ParsedDataRawImport } from "../dataraw/parseDataRawExcel";
import { platformOf, type ReportPlatform } from "../reportPlatform";
import { featureOffError } from "../featureOff";
import type { ChannelHit } from "../reconciliation/finalize";

export type ReconciliationBucket = "agency" | "review" | "unassigned" | "inhouse";

export interface ReconciliationBatch {
  id: string;
  /** Brand của tài khoản trong file (0133). Lô nạp trước 0133 không có ⇒ không áp dụng được nữa. */
  brandId?: string;
  /** Sàn của file (0139): file Creator-Live-Performance là TikTok, file Live List của Shopee là Shopee. */
  platform: ReportPlatform;
  fileName?: string;
  periodLabel?: string;
  periodStart?: string;
  periodEnd?: string;
  rowCount: number;
  appliedAt?: string;
  createdAt: string;
}

export interface ReconciliationRow {
  id: string;
  roomId: string;
  roomTitle?: string;
  startedAt?: string;
  endedAt?: string;
  gmv: number;
  orders: number;
  views: number;
  durationMinutes: number;
  bucket: ReconciliationBucket;
  matchedSessionIds: string[];
  /** 0166: dòng bị loại khỏi lần áp dụng — ca khớp với nó giữ nguyên số hiện có. */
  excluded: boolean;
}

interface DbBatch {
  id: string;
  brand_id: string | null;
  platform?: ReportPlatform | null;
  file_name: string | null;
  period_label: string | null;
  period_start: string | null;
  period_end: string | null;
  row_count: number;
  applied_at: string | null;
  created_at: string;
}

interface DbRow {
  id: string;
  room_id: string;
  room_title: string | null;
  started_at: string | null;
  ended_at: string | null;
  gmv: number;
  orders: number;
  views: number;
  duration_minutes: number;
  bucket: ReconciliationBucket;
  matched_session_ids: string[] | null;
  excluded?: boolean | null;
}

function batchFromDb(b: DbBatch): ReconciliationBatch {
  return {
    id: b.id,
    brandId: b.brand_id ?? undefined,
    platform: platformOf(b),
    fileName: b.file_name ?? undefined,
    periodLabel: b.period_label ?? undefined,
    periodStart: b.period_start ?? undefined,
    periodEnd: b.period_end ?? undefined,
    rowCount: b.row_count,
    appliedAt: b.applied_at ?? undefined,
    createdAt: b.created_at
  };
}

/** Các lần tải có kỳ chạm khoảng ngày [from, to], mới nhất trước. Không truyền kênh = mọi kênh (bảng Chốt số ca). */
export async function fetchReconciliationBatches(from: string, to: string, channel?: { brandId: string; platform: ReportPlatform }): Promise<ReconciliationBatch[]> {
  let q = supabase
    .from("live_reconciliation_batches")
    .select("*")
    .not("brand_id", "is", null)
    .lte("period_start", to)
    .gte("period_end", from)
    .order("created_at", { ascending: false });
  if (channel) q = q.eq("brand_id", channel.brandId).eq("platform", channel.platform);
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as DbBatch[]).map(batchFromDb);
}

const ROW_COLS = "id, room_id, room_title, started_at, ended_at, gmv, orders, views, duration_minutes, bucket, matched_session_ids";

const rowFromDb = (r: DbRow): ReconciliationRow => ({
  id: r.id,
  roomId: r.room_id,
  roomTitle: r.room_title ?? undefined,
  startedAt: r.started_at ?? undefined,
  endedAt: r.ended_at ?? undefined,
  gmv: Number(r.gmv) || 0,
  orders: Number(r.orders) || 0,
  views: Number(r.views) || 0,
  durationMinutes: Number(r.duration_minutes) || 0,
  bucket: r.bucket,
  matchedSessionIds: r.matched_session_ids ?? [],
  excluded: r.excluded === true
});

export async function fetchReconciliationRows(batchId: string): Promise<ReconciliationRow[]> {
  const query = (cols: string) => supabase.from("live_reconciliation_rows").select(cols).eq("batch_id", batchId).order("started_at", { ascending: true });
  let res = await query(`${ROW_COLS}, excluded`);
  // Chưa chạy migration 0166 ⇒ chưa có cột `excluded`: đọc như cũ (mọi dòng được đối soát).
  if (res.error && res.error.code === "42703") res = await query(ROW_COLS);
  if (res.error) throw res.error;
  return ((res.data ?? []) as unknown as DbRow[]).map(rowFromDb);
}

// Chỉ nạp + tự khớp room với ca, CHƯA ghi gì vào live_sessions — ops xem rổ rồi mới bấm áp dụng.
// Nhận dữ liệu đã đọc (file vừa up ở Dữ Liệu Gốc, hoặc batch đã lưu ở đó): một file chỉ up MỘT lần.
// `brandId` bắt buộc (0133): file Creator-Live-Performance là của MỘT tài khoản; khớp theo giờ với mọi brand thì
// phiên của CROCS rơi vào ca JOCKEY cùng giờ và GMV bị chia sang đó.
export async function importReconciliationFromParsed(
  fileName: string | undefined,
  parsed: ParsedDataRawImport,
  brandId: string,
  platform: ReportPlatform
): Promise<string> {
  // Mỗi sàn một cách đọc dòng (TikTok: Room ID cộng dồn; Shopee: phiên Live List, GMV = doanh số đặt) — cùng đường với snapshot theo ca.
  const rows = snapshotRowsFromParsed(parsed, platform).rows;
  const { data, error } = await supabase.rpc("import_live_reconciliation", {
    p_file_name: fileName ?? null,
    p_period_label: parsed.periodLabel ?? null,
    p_period_start: parsed.periodStart ?? null,
    p_period_end: parsed.periodEnd ?? null,
    p_rows: rows,
    p_brand_id: brandId,
    p_platform: platform
  });
  if (error) throw error;
  return data as string;
}

/** Cách một phiên được chia cho một ca (0171): trọn phiên / theo mốc snapshot (ranh giới ca có mốc ±15 phút) / có phần ước lượng
 *  theo giờ / OPS gõ tay (0174). */
export type ReconShareMethod = "whole" | "snapshot" | "time" | "manual";

export interface ReconShare {
  rowId: string;
  sessionId: string;
  method: ReconShareMethod;
  gmv: number;
  orders: number;
  /** Số đang ghi trên ca + nguồn số — để báo ca đã đối soát nhưng lệch bản chia mới (có snapshot mới sau lần Áp dụng). */
  currentGmv: number;
  currentSource?: string;
}

/** Bản chia mà Áp dụng sẽ ghi (cùng hàm private.recon_shares). DB chưa có 0171 ⇒ null (màn hiện như cũ, không số chia). */
export async function fetchReconciliationPreview(batchId: string): Promise<ReconShare[] | null> {
  const { data, error } = await supabase.rpc("preview_live_reconciliation", { p_batch_id: batchId });
  if (error) {
    if (error.code === "PGRST202") return null;
    throw error;
  }
  return ((data ?? []) as Array<{ row_id: string; session_id: string; method: ReconShareMethod; gmv: number; orders: number; current_gmv: number | null; current_source: string | null }>).map((r) => ({
    rowId: r.row_id,
    sessionId: r.session_id,
    method: r.method,
    gmv: Number(r.gmv) || 0,
    orders: Number(r.orders) || 0,
    currentGmv: Number(r.current_gmv) || 0,
    currentSource: r.current_source ?? undefined
  }));
}

/** Gõ GMV đúng của MỘT ca trong phiên khớp nhiều ca (0174); phần còn lại chia cho các ca kia, chỉ số khác theo % GMV.
 *  Lưu theo (ca, room) nên lô file mới hơn của cùng room giữ số. `null` = bỏ số gõ. */
export async function setReconGmvOverride(rowId: string, sessionId: string, gmv: number | null): Promise<void> {
  const { error } = await supabase.rpc("set_recon_gmv_override", { p_row_id: rowId, p_session_id: sessionId, p_gmv: gmv });
  if (error) {
    if (error.code === "PGRST202") throw featureOffError("sửa GMV ở đối soát", "migration 0174");
    throw error;
  }
}

export async function applyReconciliation(batchId: string): Promise<number> {
  const { data, error } = await supabase.rpc("apply_live_reconciliation", { p_batch_id: batchId });
  if (error) throw error;
  return (data as number) ?? 0;
}

/** Một lần ghi số file sàn vào ca, kèm số trước và sau (0271). */
export interface ReconWrite {
  id: string;
  batchId?: string;
  brandId: string;
  platform: ReportPlatform;
  periodStart?: string;
  periodEnd?: string;
  writtenAt: string;
  sessionCount: number;
  gmvBefore: number;
  gmvAfter: number;
}

/** Bảng / hàm của 0271 chưa có trong DB. */
/** GMV mỗi ca lúc giao ca (cộng các phòng của file giao ca, RPC 0276). Ca không có file thì không có khoá; DB chưa có 0276 thì rỗng. */
export async function fetchHandoverGmv(sessionIds: string[]): Promise<Map<string, number>> {
  if (sessionIds.length === 0) return new Map();
  const { data, error } = await supabase.rpc("recon_handover_gmv", { p_session_ids: sessionIds });
  if (error) {
    if (error.code === "PGRST202") return new Map();
    throw error;
  }
  return new Map(((data ?? []) as Array<{ session_id: string; gmv: number | null }>).map((r) => [r.session_id, Number(r.gmv) || 0]));
}

const missing0271 = (code?: string) => code === "42P01" || code === "PGRST205" || code === "PGRST202";

/** Các lần ghi còn trả về được, mới nhất trước. null = DB chưa có 0271 (app không tự ghi, hỏi trước như cũ). */
export async function fetchReconWrites(from: string, to: string): Promise<ReconWrite[] | null> {
  const { data, error } = await supabase
    .from("live_reconciliation_writes")
    .select("id, batch_id, brand_id, platform, period_start, period_end, written_at, session_count, gmv_before, gmv_after")
    .is("undone_at", null)
    .lte("period_start", to)
    .gte("period_end", from)
    .order("written_at", { ascending: false });
  if (error) {
    if (missing0271(error.code)) return null;
    throw error;
  }
  return (data ?? []).map((w) => ({
    id: w.id,
    batchId: w.batch_id ?? undefined,
    brandId: w.brand_id,
    platform: platformOf(w),
    periodStart: w.period_start ?? undefined,
    periodEnd: w.period_end ?? undefined,
    writtenAt: w.written_at,
    sessionCount: w.session_count,
    gmvBefore: Number(w.gmv_before) || 0,
    gmvAfter: Number(w.gmv_after) || 0
  }));
}

/** Trả các ca của lần ghi này về số trước đó. Trả số ca đã trả về (ca đã có lần ghi sau đè lên thì bỏ qua). */
export async function undoReconWrite(writeId: string): Promise<number> {
  const { data, error } = await supabase.rpc("undo_live_reconciliation_write", { p_write_id: writeId });
  if (error) {
    if (missing0271(error.code)) throw featureOffError("khôi phục số trước đó", "migration 0271");
    throw error;
  }
  return (data as number) ?? 0;
}

/** File chứa các mã phiên này là của kênh nào. DB chưa có 0271 ⇒ danh sách rỗng (màn hỏi người chọn). */
export async function guessReconChannel(platform: ReportPlatform, roomIds: string[], shopId?: string): Promise<ChannelHit[]> {
  const { data, error } = await supabase.rpc("guess_recon_channel", { p_platform: platform, p_room_ids: roomIds, p_shop_id: shopId ?? null });
  if (error) {
    if (missing0271(error.code)) return [];
    throw error;
  }
  return ((data ?? []) as { brand_id: string; hits: number; same_shop: boolean }[]).map((r) => ({ brandId: r.brand_id, hits: r.hits, sameShop: r.same_shop }));
}
