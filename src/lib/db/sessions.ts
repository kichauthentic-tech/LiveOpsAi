import { supabase } from "../supabaseClient";
import { assertAffected } from "./assertAffected";
import { fetchAllPages } from "./fetchAllPages";
import { EarlyLeaveReason, LiveSession, LiveSessionReport, StaffCheckpoint, StaffSegment, UserRole } from "../../types";
import { schedulePlatformOf } from "../reportPlatform";
import { featureOffError } from "../featureOff";
import { readSessionDisk, writeSessionDisk } from "./sessionDisk";

// brands/studios/talents are all real Supabase tables now (Phases 1/3) and every
// UI form selects these IDs from the real lists — no more free-text fallback, so
// a plain empty-string-to-null coercion is enough (see Phase 5 in PROJECT_STATUS.md).
const orNull = (v: string | undefined | null) => (v ? v : null);

// ĐỌC ca luôn qua view, GHI luôn vào bảng. View `live_sessions_secure` (migration 0107) che cột
// theo role: brand không thấy phần nội bộ agency (target/studio/trợ live/room id) và không thấy
// SỐ LIỆU của tháng chưa phát hành, nhưng vẫn thấy LỊCH.
//
// Đừng "tối ưu" chỗ này về lại `live_sessions`: từ 0107 bảng gốc đã ĐÓNG hẳn với role brand
// (policy `live_sessions_read_no_brand`), nên đọc thẳng bảng sẽ trả 0 ca cho mọi tài khoản brand
// — màn hình trắng chứ không phải rò rỉ, nhưng vẫn là hỏng.
const READ_VIEW = "live_sessions_secure";

// PostgREST trả PGRST205 ("Could not find the table ... in the schema cache") khi view chưa tồn
// tại. Tình huống này chỉ xảy ra đúng một lần: client đã deploy nhưng migration 0107 CHƯA chạy
// trên Supabase (2 việc tách rời nhau — migration phải dán tay vào SQL Editor).
//
// Không có fallback thì hậu quả là TOÀN BỘ app mất sạch ca cho MỌI role cho tới khi ai đó nhớ ra
// phải chạy migration. Có fallback thì app chạy y như trước khi có 0107 — tức không an toàn hơn,
// nhưng cũng không kém đi một chút nào so với hiện trạng, vì bảng gốc lúc đó vẫn đang mở cho brand
// đúng như từ trước tới giờ. Đổi "hỏng toàn bộ" lấy "chưa siết được", rõ ràng là đáng.
//
// Cảnh báo ra console CHỨ KHÔNG nuốt im: fallback này là trạng thái tạm, không phải thiết kế.
const VIEW_MISSING = "PGRST205";
let warnedViewMissing = false;
function warnViewMissing(): void {
  if (warnedViewMissing) return;
  warnedViewMissing = true;
  console.warn(
    `[LiveOps] View "${READ_VIEW}" chưa có trên Supabase — đang đọc tạm từ bảng live_sessions. ` +
      "Role brand vì vậy VẪN thấy số liệu của tháng chưa phát hành. Chạy migration 0107 để đóng lại."
  );
}

interface DbLiveSession {
  id: string;
  title: string;
  brand_id: string | null;
  brand_name: string;
  shop_tiktok_handle: string;
  studio_id: string | null;
  studio_name: string;
  host_id: string | null;
  host_name: string;
  assistant_id: string | null;
  assistant_name: string;
  co_host_id: string | null;
  co_host_name: string;
  platform: LiveSession["platform"];
  date: string;
  start_time: string;
  end_time: string;
  status: LiveSession["status"];
  target_gmv: number;
  actual_gmv: number;
  total_orders: number;
  avg_watch_time_seconds: number;
  peak_viewers: number;
  total_views: number;
  ctr_avg: number;
  cvr_avg: number;
  // Danh sách ca không còn đọc cột này (SESSION_READ_COLUMNS) — chỉ có ở row thô từ RPC/đọc một ca.
  ai_analysis?: LiveSession["aiAnalysis"] | null;
  data_source: LiveSession["dataSource"] | null;
  reconciled_at: string | null;
  cancel_reason?: string | null;
  cancelled_at?: string | null;
  tiktok_room_id: string | null;
  // Snapshot theo ca (migration 0078) — chỉ đọc ở đây, đường ghi duy nhất là RPC
  // apply_session_live_snapshot/delete_session_live_snapshot (xem sessionToDb bên dưới).
  actual_start_at: string | null;
  actual_end_at: string | null;
  live_duration_minutes: number | null;
  attributed_items_sold: number | null;
  attributed_sku_orders: number | null;
  impressions: number | null;
  product_impressions: number | null;
  product_clicks: number | null;
  new_followers: number | null;
  comments_count: number | null;
  shares_count: number | null;
  likes_count: number | null;
  live_room_ids: string[] | null;
  is_backfill: boolean | null;
  // Cột CHỈ CÓ ở view `live_sessions_secure` (migration 0107): tháng của ca này đã phát hành cho
  // brand chưa. Các đường trả về row thô từ RPC (cancel_session, submit_live_session_report…)
  // không có cột này — đó đều là đường của ops, và ops thì luôn thấy số, nên mặc định `true`.
  month_published?: boolean | null;
  // 0178 — cờ "ca có bằng chứng diễn ra" (chỉ view có). Vắng ở row thô của RPC.
  live_evidence?: boolean | null;
  // 0114 — cờ "đã loại khỏi báo cáo". Có ở cả bảng gốc và view, nhưng row thô do RPC cũ trả về
  // (update_session_with_children, submit_live_session_report…) có sẵn vì chúng `returning *`.
  excluded_from_reports?: boolean | null;
  excluded_reason?: string | null;
  excluded_at?: string | null;
}

interface DbSessionReport {
  session_id: string;
  restart_count: number;
  cross_live: boolean;
  host_late: boolean;
  ot_minutes: number;
  early_leave_minutes: number;
  late_minutes?: number | null;
  early_leave_reason?: EarlyLeaveReason | null;
  status_note: string;
  gmv_total: number | null;
  dashboard_link_1: string | null;
  dashboard_link_2: string | null;
  impression_count: number | null;
  ads_cost: number | null;
  enter_room_rate: number | null;
  ctor: number | null;
  avg_order_value: number | null;
  atc_count: number | null;
  gpm: number | null;
  checkout_count: number | null;
  coin_spent: number | null;
  live_ref?: string | null;
  cum_gmv?: number | null;
  cum_orders?: number | null;
  cum_views?: number | null;
  cum_atc?: number | null;
  handover_at?: string | null;
  handover_prev_session_id?: string | null;
  submitted_by_talent_id: string | null;
  submitted_by_role: UserRole | null;
  submitted_at: string | null;
}

// Postgres `time` columns come back from PostgREST as "HH:MM:SS" (e.g. "17:00:00"), but every
// consumer in the app (FIXED_TIME_SLOTS, <input type="time">, conflict-checking string compares)
// works in "HH:MM". Left un-normalized, a session's end_time "20:00:00" reads as lexicographically
// GREATER than a slot boundary "20:00" (longer string beats its own prefix), so a session ending
// exactly at a slot boundary was matching both that slot and the next one in the Day Matrix view.
const toHhMm = (t: string) => t.slice(0, 5);

function reportFromDb(row: DbSessionReport): LiveSessionReport {
  return {
    sessionId: row.session_id,
    restartCount: row.restart_count,
    crossLive: row.cross_live,
    hostLate: row.host_late,
    otMinutes: row.ot_minutes ?? 0,
    earlyLeaveMinutes: row.early_leave_minutes ?? 0,
    lateMinutes: row.late_minutes ?? 0,
    earlyLeaveReason: row.early_leave_reason ?? undefined,
    statusNote: row.status_note,
    gmvTotal: row.gmv_total ?? undefined,
    dashboardLink1: row.dashboard_link_1 ?? undefined,
    dashboardLink2: row.dashboard_link_2 ?? undefined,
    impressionCount: row.impression_count ?? undefined,
    adsCost: row.ads_cost ?? undefined,
    enterRoomRate: row.enter_room_rate ?? undefined,
    ctor: row.ctor ?? undefined,
    avgOrderValue: row.avg_order_value ?? undefined,
    atcCount: row.atc_count ?? undefined,
    gpm: row.gpm ?? undefined,
    checkoutCount: row.checkout_count ?? undefined,
    coinSpent: row.coin_spent ?? undefined,
    liveRef: row.live_ref ?? undefined,
    cumGmv: row.cum_gmv ?? undefined,
    cumOrders: row.cum_orders ?? undefined,
    cumViews: row.cum_views ?? undefined,
    cumAtc: row.cum_atc ?? undefined,
    handoverAt: row.handover_at ?? undefined,
    handoverPrevSessionId: row.handover_prev_session_id ?? undefined,
    submittedByTalentId: row.submitted_by_talent_id ?? undefined,
    submittedByRole: row.submitted_by_role ?? undefined,
    submittedAt: row.submitted_at ?? undefined
  };
}

function sessionFromDb(row: DbLiveSession): Omit<LiveSession, "report"> {
  return {
    id: row.id,
    title: row.title,
    brandId: row.brand_id ?? "",
    brandName: row.brand_name,
    shopTikTokHandle: row.shop_tiktok_handle,
    studioId: row.studio_id ?? "",
    studioName: row.studio_name,
    hostId: row.host_id ?? "",
    hostName: row.host_name,
    assistantId: row.assistant_id ?? undefined,
    assistantName: row.assistant_name,
    coHostId: row.co_host_id ?? undefined,
    coHostName: row.co_host_name,
    platform: row.platform,
    date: row.date,
    startTime: toHhMm(row.start_time),
    endTime: toHhMm(row.end_time),
    status: row.status,
    // View trả NULL cho các cột bị che (brand + tháng chưa phát hành). Ép về 0 để giữ kiểu
    // `number` của LiveSession — nếu không phải sửa lan ra hàng chục component. Số 0 này KHÔNG
    // được hiện thẳng cho brand ("0 đ" đọc như agency bán được 0 đồng): UI phải xét `monthPublished`
    // trước rồi mới quyết hiện số hay hiện "chưa phát hành".
    targetGmv: row.target_gmv ?? 0,
    actualGmv: row.actual_gmv ?? 0,
    totalOrders: row.total_orders ?? 0,
    avgWatchTimeSeconds: row.avg_watch_time_seconds ?? 0,
    peakViewers: row.peak_viewers ?? 0,
    totalViews: row.total_views ?? 0,
    ctrAvg: row.ctr_avg ?? 0,
    cvrAvg: row.cvr_avg ?? 0,
    aiAnalysis: row.ai_analysis ?? undefined,
    dataSource: row.data_source ?? "manual",
    reconciledAt: row.reconciled_at ?? undefined,
    cancelReason: row.cancel_reason || undefined,
    cancelledAt: row.cancelled_at ?? undefined,
    excludedFromReports: row.excluded_from_reports ?? false,
    excludedReason: row.excluded_reason || undefined,
    excludedAt: row.excluded_at ?? undefined,
    tiktokRoomId: row.tiktok_room_id ?? undefined,
    actualStartAt: row.actual_start_at ?? undefined,
    actualEndAt: row.actual_end_at ?? undefined,
    liveDurationMinutes: row.live_duration_minutes ?? undefined,
    attributedItemsSold: row.attributed_items_sold ?? undefined,
    attributedSkuOrders: row.attributed_sku_orders ?? undefined,
    impressions: row.impressions ?? undefined,
    productImpressions: row.product_impressions ?? undefined,
    productClicks: row.product_clicks ?? undefined,
    newFollowers: row.new_followers ?? undefined,
    commentsCount: row.comments_count ?? undefined,
    sharesCount: row.shares_count ?? undefined,
    likesCount: row.likes_count ?? undefined,
    liveRoomIds: row.live_room_ids ?? undefined,
    isBackfill: row.is_backfill ?? false,
    monthPublished: row.month_published ?? true,
    ...(row.live_evidence != null ? { liveEvidence: row.live_evidence } : {})
  };
}

function sessionToDb(s: LiveSession) {
  return {
    title: s.title,
    brand_id: orNull(s.brandId),
    brand_name: s.brandName ?? "",
    shop_tiktok_handle: s.shopTikTokHandle ?? "",
    studio_id: orNull(s.studioId),
    studio_name: s.studioName ?? "",
    host_id: orNull(s.hostId),
    host_name: s.hostName ?? "",
    assistant_id: orNull(s.assistantId),
    assistant_name: s.assistantName ?? "",
    co_host_id: orNull(s.coHostId),
    co_host_name: s.coHostName ?? "",
    platform: schedulePlatformOf(s),
    date: s.date,
    start_time: s.startTime,
    end_time: s.endTime,
    status: s.status,
    target_gmv: s.targetGmv ?? 0,
    actual_gmv: s.actualGmv ?? 0,
    total_orders: s.totalOrders ?? 0,
    avg_watch_time_seconds: s.avgWatchTimeSeconds ?? 0,
    peak_viewers: s.peakViewers ?? 0,
    total_views: s.totalViews ?? 0,
    ctr_avg: s.ctrAvg ?? 0,
    cvr_avg: s.cvrAvg ?? 0,
    ai_analysis: s.aiAnalysis ?? null
  };
}

// Report của từng ca. (Ba bảng con session_skus/checklist/minute_metrics — di sản Live Sessions Hub,
// 0 dòng, không màn nào đọc — đã bỏ hẳn ở migration 0132.)
async function fetchChildRowsForSessions(sessionIds: string[]): Promise<{ reports: DbSessionReport[]; segments: DbStaffSegment[]; checkpoints: DbCheckpoint[] }> {
  if (sessionIds.length === 0) return { reports: [], segments: [], checkpoints: [] };
  // Đường MỞ MỘT CA (SessionWindow, sau khi lưu): lọc đúng ca đó. Danh sách luôn ngắn nên không
  // cần chia lô — đường nạp cả Sổ Ca đã tách sang fetchAllReports() bên dưới.
  const [rep, seg, cp] = await Promise.all([
    supabase.from("live_session_reports").select("*").in("session_id", sessionIds),
    supabase.from("session_staff_segments").select("*").in("session_id", sessionIds),
    supabase.from("session_segment_checkpoints").select("*").in("session_id", sessionIds)
  ]);
  if (rep.error) throw rep.error;
  return { reports: (rep.data as DbSessionReport[]) ?? [], segments: segmentsOrEmpty(seg), checkpoints: checkpointsOrEmpty(cp) };
}

// Đường NẠP CẢ SỔ CA — KHÔNG lọc theo session_id, chỉ cuộn trang.
//
// Đo trên production 2026-10-01 bằng chính phiên admin đang đăng nhập, máy rảnh, 3 lượt mỗi bên
// (bỏ lượt đầu vì kết nối lạnh), 229 ca:
//
//     cách cũ — 5 lô `.in()` song song : 578 / 993 / 1405 ms
//     cách này — 1 request cuộn trang  : 119 /  172 /  489 ms      ⇒ nhanh ~4,9× và ổn định hơn hẳn
//
// Trên lần nạp Sổ Ca thật, 5 lô đó chiếm 1.528ms của tổng 1.920ms wall-clock — tức gần như TOÀN BỘ
// đường găng, và `live_session_reports` hôm nay còn đang RỖNG (0 dòng): y hệt thứ audit 2026-09-23
// đã bắt được ở 3 bảng con kia ("gần 2 giây chỉ để nhận về 0 dòng"). Lần đó bỏ hẳn 3 bảng vì không
// màn nào đọc; bảng này thì CÓ đọc thật (sessionIncidents trong lib/sessionLedger.ts, SessionWindow)
// nên không bỏ được — chỉ bỏ cách chia lô.
//
// Vì sao bỏ bộ lọc mà vẫn ra đúng kết quả:
//   • policy của bảng này là `live_session_reports_read_no_brand` (0112) — gate THEO ROLE, không
//     theo ca: role không phải brand thấy tất, brand không thấy gì. Lọc theo session_id không thêm
//     một lớp quyền nào.
//   • `fetchSessions()` vốn nạp TOÀN BỘ ca (fetchAllSessionRows cuộn hết trang), và assembleSessions
//     ghép bằng Map theo id — report của ca không nằm trong danh sách thì bị bỏ qua, không gây sai.
//   • bảng là 1-1 với live_sessions (`session_id` là primary key) nên số dòng không bao giờ vượt
//     số ca; cuộn trang lo phần tăng trưởng.
async function fetchAllReports(): Promise<DbSessionReport[]> {
  return fetchAllPages<DbSessionReport>((from, to) =>
    supabase.from("live_session_reports").select("*").order("session_id", { ascending: true }).range(from, to)
  );
}

// Đoạn giờ đổi người giữa ca (0138). Bảng mới có thể CHƯA có trên production (client deploy trước migration) —
// khi đó coi như không ca nào đổi người, đúng hành vi cũ, thay vì làm hỏng cả màn nạp ca.
interface DbStaffSegment {
  session_id: string;
  talent_id: string;
  talent_name: string;
  role: StaffSegment["role"];
  from_min: number;
  to_min: number;
}
const TABLE_MISSING = new Set(["PGRST205", "42P01"]);
function segmentsOrEmpty(res: { data: unknown; error: { code?: string } | null }): DbStaffSegment[] {
  if (res.error) {
    if (res.error.code && TABLE_MISSING.has(res.error.code)) return [];
    throw res.error;
  }
  return (res.data as DbStaffSegment[]) ?? [];
}

// Số lúc đổi host giữa ca (0147) — cùng cách chịu thiếu bảng như đoạn giờ.
interface DbCheckpoint {
  session_id: string;
  at_min: number;
  dashboard_link: string | null;
  live_ref: string | null;
  source: "link" | "file";
  file_name: string | null;
  cum_gmv: number;
  cum_views: number | null;
  cum_orders: number | null;
  cum_atc: number | null;
  base_gmv: number;
  base_views: number;
  base_orders: number;
  base_atc: number;
  reported_at: string;
}
function checkpointsOrEmpty(res: { data: unknown; error: { code?: string } | null }): DbCheckpoint[] {
  return segmentsOrEmpty(res) as unknown as DbCheckpoint[];
}

async function fetchAllCheckpoints(): Promise<DbCheckpoint[]> {
  const out: DbCheckpoint[] = [];
  for (let from = 0; ; from += PAGE) {
    const res = await supabase
      .from("session_segment_checkpoints")
      .select("*")
      .order("session_id", { ascending: true })
      .order("at_min", { ascending: true })
      .range(from, from + PAGE - 1);
    const rows = checkpointsOrEmpty(res);
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

async function fetchAllSegments(): Promise<DbStaffSegment[]> {
  const out: DbStaffSegment[] = [];
  for (let from = 0; ; from += PAGE) {
    const res = await supabase
      .from("session_staff_segments")
      .select("*")
      .order("session_id", { ascending: true })
      .order("from_min", { ascending: true })
      .range(from, from + PAGE - 1);
    const rows = segmentsOrEmpty(res);
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

function assembleSessions(rows: DbLiveSession[], reports: DbSessionReport[], segments: DbStaffSegment[] = [], checkpoints: DbCheckpoint[] = []): LiveSession[] {
  // Index trước thay vì .find() trong vòng lặp — assemble chạy trên toàn bộ ca mỗi lần nạp lại.
  const reportBySessionId = new Map<string, DbSessionReport>();
  for (const r of reports) reportBySessionId.set(r.session_id, r);
  const segBySessionId = new Map<string, StaffSegment[]>();
  for (const g of segments) {
    const list = segBySessionId.get(g.session_id) ?? [];
    list.push({ talentId: g.talent_id, talentName: g.talent_name ?? "", role: g.role, fromMin: g.from_min, toMin: g.to_min });
    segBySessionId.set(g.session_id, list);
  }
  const cpBySessionId = new Map<string, StaffCheckpoint[]>();
  for (const c of checkpoints) {
    const list = cpBySessionId.get(c.session_id) ?? [];
    list.push({
      atMin: c.at_min,
      source: c.source ?? "link",
      fileName: c.file_name ?? undefined,
      link: c.dashboard_link ?? undefined,
      liveRef: c.live_ref ?? undefined,
      cumGmv: Number(c.cum_gmv),
      cumViews: c.cum_views ?? undefined,
      cumOrders: c.cum_orders ?? undefined,
      cumAtc: c.cum_atc ?? undefined,
      baseGmv: Number(c.base_gmv),
      baseViews: c.base_views,
      baseOrders: c.base_orders,
      baseAtc: c.base_atc,
      reportedAt: c.reported_at
    });
    cpBySessionId.set(c.session_id, list);
  }
  return rows.map((row) => {
    const report = reportBySessionId.get(row.id);
    const staffSegments = segBySessionId.get(row.id);
    const staffCheckpoints = cpBySessionId.get(row.id);
    return {
      ...sessionFromDb(row),
      report: report ? reportFromDb(report) : undefined,
      ...(staffSegments ? { staffSegments } : {}),
      ...(staffCheckpoints ? { staffCheckpoints } : {})
    };
  });
}

// PostgREST trên Supabase cắt mỗi request ở 1000 dòng (max-rows) và KHÔNG báo lỗi — trước khi có
// nạp bù ca từ file (0086) tổng ca chưa bao giờ chạm ngưỡng, nhưng 4 brand × 6 tháng × ~60 room là
// vượt ngay. Phân trang bằng range() tới khi trang trả về ít hơn PAGE.
const PAGE = 1000;
// Bắn PAGES_PER_WAVE trang CÙNG LÚC rồi mới xét có cần đợt kế (đo 07/10: 1.501 ca = 2 trang; đọc nối tiếp thì
// trang 2 chỉ bắt đầu khi trang 1 xong, cộng thêm cả một chặng chờ vào cổng `coreDataReady`). Trang thừa ngoài
// cuối bảng chỉ trả mảng rỗng (PostgREST dùng offset/limit nên không lỗi 416) — rẻ hơn một chặng mạng.
const PAGES_PER_WAVE = 2;

// Cột view `live_sessions_secure` mà `sessionFromDb` thực sự đọc. Không `select *`: bỏ `created_at`, `updated_at`
// (không map vào LiveSession) và `ai_analysis` (không màn nào đọc) — ~9% dung lượng danh sách ca (đo 07/10:
// 1,3 MB/1.000 dòng). Thêm cột mới vào DbLiveSession/sessionFromDb thì thêm vào đây (test canh).
export const SESSION_READ_COLUMNS = [
  "id", "title", "brand_id", "brand_name", "shop_tiktok_handle", "studio_id", "studio_name", "host_id", "host_name",
  "assistant_id", "assistant_name", "co_host_id", "co_host_name", "platform", "date", "start_time", "end_time", "status",
  "target_gmv", "actual_gmv", "total_orders", "avg_watch_time_seconds", "peak_viewers", "total_views", "ctr_avg", "cvr_avg",
  "data_source", "reconciled_at", "cancel_reason", "cancelled_at", "tiktok_room_id",
  "actual_start_at", "actual_end_at", "live_duration_minutes", "attributed_items_sold", "attributed_sku_orders",
  "impressions", "product_impressions", "product_clicks", "new_followers", "comments_count", "shares_count", "likes_count",
  "live_room_ids", "is_backfill", "month_published", "excluded_from_reports", "excluded_reason", "excluded_at", "live_evidence"
].join(",");
// DB chưa chạy 0178 ⇒ view chưa có `live_evidence` (Postgres 42703) — đọc lại không có cột đó thay vì làm hỏng cả danh sách ca.
const SESSION_READ_COLUMNS_PRE_0178 = SESSION_READ_COLUMNS.replace(",live_evidence", "");
const UNDEFINED_COLUMN = "42703";
// Nhớ cho cả phiên: đã biết view thiếu cột thì các lượt nạp lại nền (mỗi 5 phút) không bắn lại request lỗi.
let readColumns = SESSION_READ_COLUMNS;

// Lọc dòng cho danh sách ca theo phạm vi (app talent, egress 22/11) — dữ liệu thuần để không phải truyền builder có kiểu sâu.
interface RowFilter {
  fromDate?: string; // date >= fromDate
  beforeDate?: string; // date < beforeDate
  or?: string; // biểu thức or() của PostgREST
  brandId?: string;
  ids?: string[];
}

async function fetchAllSessionRows(f?: RowFilter): Promise<DbLiveSession[]> {
  const out: DbLiveSession[] = [];
  // Rơi về bảng gốc một lần rồi giữ nguyên cho các đợt sau — không thử lại view mỗi đợt.
  let source: string = READ_VIEW;
  for (let from = 0; ; from += PAGE * PAGES_PER_WAVE) {
    const wave = () =>
      Promise.all(
        Array.from({ length: PAGES_PER_WAVE }, (_, i) => {
          const start = from + i * PAGE;
          let q = supabase.from(source).select(source === READ_VIEW ? readColumns : "*");
          if (f?.fromDate) q = q.gte("date", f.fromDate);
          if (f?.beforeDate) q = q.lt("date", f.beforeDate);
          if (f?.or) q = q.or(f.or);
          if (f?.brandId) q = q.eq("brand_id", f.brandId);
          if (f?.ids) q = q.in("id", f.ids);
          return q
            .order("date", { ascending: false })
            .order("start_time", { ascending: false })
            .order("id", { ascending: true })
            .range(start, start + PAGE - 1);
        })
      );
    let results = await wave();
    if (source === READ_VIEW && readColumns === SESSION_READ_COLUMNS && results.some((r) => r.error?.code === UNDEFINED_COLUMN)) {
      readColumns = SESSION_READ_COLUMNS_PRE_0178;
      results = await wave();
    }
    if (source === READ_VIEW && results.some((r) => r.error?.code === VIEW_MISSING)) {
      warnViewMissing();
      source = "live_sessions";
      results = await wave();
    }
    // Ghép đúng thứ tự trang; trang ngắn đầu tiên là cuối bảng (các trang sau nó, nếu có, rỗng).
    for (const { data, error } of results) {
      if (error) throw error;
      const rows = (data as unknown as DbLiveSession[]) ?? [];
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }
}

// Đóng ca đã qua giờ kết thúc mà chưa ai ghi số (0096). Gọi lúc app mở; lỗi thì bỏ qua — client vẫn
// suy trạng thái theo giờ để hiển thị (lib/sessionStatus.ts).
export async function completePastSessions(): Promise<number> {
  const { data, error } = await supabase.rpc("complete_past_sessions");
  if (error) throw error;
  return Number(data ?? 0);
}

// "Dấu thay đổi" của danh sách ca (0214): chuỗi ngắn đổi mỗi khi ca / report / đoạn / mốc / trạng thái phát hành đổi. Lượt làm
// mới nền so dấu trước, giống lần nạp trước thì KHÔNG tải lại cả bảng (egress). null = DB chưa chạy 0214 hoặc lỗi ⇒ tải như cũ.
let stampRpcMissing = false; // DB chưa chạy 0214: nhớ cho cả phiên, không bắn lại request 404 mỗi nhịp làm mới
export async function fetchSessionsChangeStamp(): Promise<string | null> {
  if (stampRpcMissing) return null;
  const { data, error } = await supabase.rpc("sessions_change_stamp");
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") stampRpcMissing = true;
    return null;
  }
  return typeof data === "string" && data !== "" ? data : null;
}


// ── Làm mới danh sách ca THEO PHẦN ĐÃ ĐỔI (11/11) ────────────────────────────────────────────────────────────────────
// Đo 11/11 trên app thật (admin, 2.059 ca): MỘT lượt làm mới nền = 2,7 MB live_sessions_secure + 0,4 MB report (JSON đã giải
// nén), lặp mỗi 5 phút + mỗi lần quay lại tab cho mọi người đang mở app — nguồn egress lớn nhất. Từ 0214:
//   1. hỏi dấu (~200 byte); giống lần trước ⇒ không tải gì;
//   2. khác ⇒ chỉ tải ca / report có updated_at mới hơn mốc lần trước (lùi 2 phút cho giao dịch commit trễ), đoạn + mốc
//      (hai bảng nhỏ) tải lại trọn khi md5 đổi;
//   3. đối chiếu số dòng với dấu — lệch (có xoá; role không thấy hết dòng như brand; ghi chen giữa) ⇒ tải lại cả bảng.
// Kho dưới đây là bản THÔ từ server của lượt nạp gần nhất; ghi cục bộ không sửa vào kho (mọi lần ghi đều chạm server và
// đẩy updated_at nên lượt làm mới sau tự kéo về).
interface ParsedStamp { raw: string; sCount: number; sMax: string; rCount: number; rMax: string; seg: string; cp: string; pub: string; snap: string }
export function parseStamp(raw: string | null): ParsedStamp | null {
  if (!raw) return null;
  const p = raw.split("|");
  if (p.length !== 6) return null;
  const [sc, sMax = ""] = p[0].split("@");
  const [rc, rMax = ""] = p[1].split("@");
  const sCount = Number(sc), rCount = Number(rc);
  if (!Number.isInteger(sCount) || !Number.isInteger(rCount)) return null;
  return { raw, sCount, sMax, rCount, rMax, seg: p[2], cp: p[3], pub: p[4], snap: p[5] };
}

interface SessionStore { stamp: ParsedStamp; rows: DbLiveSession[]; reports: DbSessionReport[]; segments: DbStaffSegment[]; checkpoints: DbCheckpoint[]; deltaOk: boolean; unapplied: boolean; scope: SessionScope | null; fullAt: number }
let store: SessionStore | null = null;
/** Test + đăng xuất/đổi người dùng: bỏ kho để lượt sau tải trọn. */
export function __resetSessionStore(): void {
  store = null;
  stampRpcMissing = false;
  sessionScope = null;
  viewer = null;
  opening = null;
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = null;
  persistedAt = 0;
}

/** Ai đang xem — hook đặt lúc biết hồ sơ. `month_published` / `live_evidence` của view chỉ có nghĩa với role brand (nhân viên và
 *  talent luôn thấy đủ, code cũng chỉ đọc hai cột này khi `monthPublished === false`) ⇒ phần `pub` / `snap` của dấu đổi thì người
 *  khác brand không phải tải lại cả bảng. Role brand không lưu danh sách trên máy. */
export interface SessionViewer { userId: string; role: UserRole }
let viewer: SessionViewer | null = null;
export function setSessionViewer(v: SessionViewer): void {
  viewer = v;
}
const seesAll = () => !!viewer && viewer.role !== "brand";

// ── Bản trên máy (27/12, sessionDisk.ts) ───────────────────────────────────────────────────────────────────────────
const DISK_VERSION = 1; // tăng khi đổi nghĩa/hình của dữ liệu lưu mà bộ cột không đổi
/** Quá hạn thì tải trọn dù dấu khớp: chặn trên cho thay đổi không đẩy `updated_at` (cột thêm bằng migration, sửa tay tắt trigger). */
export const SESSION_DISK_MAX_AGE_MS = 7 * 86_400_000;
const PERSIST_DELAY_MS = 1_500;
const PERSIST_EVERY_MS = 10 * 60_000; // máy để mở cả ngày: phần đổi ghi xuống máy tối đa 10 phút một lần
interface DiskData { stamp: string; from: string | null; rows: DbLiveSession[]; reports: DbSessionReport[]; segments: DbStaffSegment[]; checkpoints: DbCheckpoint[] }
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistedAt = 0;
const diskKey = (v: SessionViewer, sc: SessionScope | null) => [DISK_VERSION, v.role, sc ? `talent:${sc.talentId}` : "all", SESSION_READ_COLUMNS].join("|");

/** Đặt kho mới — chỉ khi vẫn là người và phạm vi lúc bắt đầu tải (đổi tài khoản giữa chừng ⇒ bỏ). */
function commit(next: SessionStore | null, v: SessionViewer | null, sc: SessionScope | null): boolean {
  if (viewer !== v || sessionScope !== sc) return false;
  store = next;
  if (next) schedulePersist();
  return true;
}
function schedulePersist(): void {
  if (!seesAll() || persistTimer !== null) return;
  const v = viewer!;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const s = store;
    // Số dòng lệch dấu (deltaOk = false) hoặc DB thiếu cột ⇒ không có gì để tải theo phần đổi, không lưu.
    if (viewer !== v || !s || !s.deltaOk || readColumns !== SESSION_READ_COLUMNS) return;
    persistedAt = Date.now();
    const data: DiskData = { stamp: s.stamp.raw, from: s.scope?.from ?? null, rows: s.rows, reports: s.reports, segments: s.segments, checkpoints: s.checkpoints };
    void writeSessionDisk<DiskData>({ owner: v.userId, key: diskKey(v, s.scope), fullAt: s.fullAt, data });
  }, Math.max(PERSIST_DELAY_MS, persistedAt + PERSIST_EVERY_MS - Date.now()));
}

/** Dựng kho từ bản trên máy. null = không có / không dùng được ⇒ tải trọn. */
async function storeFromDisk(v: SessionViewer, sc: SessionScope | null): Promise<SessionStore | null> {
  const rec = await readSessionDisk<DiskData>(v.userId, diskKey(v, sc));
  const d = rec?.data, stamp = parseStamp(d?.stamp ?? null);
  if (!rec || !d || !stamp) return null;
  const age = Date.now() - rec.fullAt;
  if (!(age >= 0 && age < SESSION_DISK_MAX_AGE_MS)) return null;
  let { rows, reports } = d;
  if (sc) {
    // Cửa sổ của talent trượt theo ngày: bản cũ phủ từ ngày sớm hơn ⇒ chỉ cần bỏ ca người khác đã ra khỏi cửa sổ.
    if (d.from === null || d.from > sc.from) return null;
    const segOwned = segOwnedIds(sc, d.segments);
    rows = rows.filter((r) => r.date >= sc.from || isOwnRow(sc, r, segOwned));
    const ids = new Set(rows.map((r) => r.id));
    reports = reports.filter((r) => ids.has(r.session_id));
  } else if (rows.length !== stamp.sCount || reports.length !== stamp.rCount) return null;
  return { stamp, rows, reports, segments: d.segments, checkpoints: d.checkpoints, deltaOk: true, unapplied: false, scope: sc, fullAt: rec.fullAt };
}

let opening: Promise<LiveSession[]> | null = null;
/** Nạp lúc MỞ APP: có bản trên máy ⇒ hỏi dấu rồi chỉ tải phần đã đổi; không có / lệch ⇒ tải trọn. */
export function openSessions(): Promise<LiveSession[]> {
  const p: Promise<LiveSession[]> = openNow().finally(() => {
    if (opening === p) opening = null;
  });
  opening = p;
  return p;
}
async function openNow(): Promise<LiveSession[]> {
  const v = viewer, sc = sessionScope;
  if (!v || !seesAll()) return loadSessionsFull();
  const kept = await storeFromDisk(v, sc).catch(() => null);
  if (!kept || viewer !== v || sessionScope !== sc) return loadSessionsFull();
  store = kept;
  return listNow();
}

// ── Phạm vi danh sách ca của app talent (egress 22/11) ─────────────────────────────────────────────────────────────
// Đo 22/11 (2.305 ca): danh sách trọn ≈ 2,87 MB ca + 0,49 MB report MỖI lần mở app, mọi role. Talent chỉ dùng ca người khác
// ở lịch "Cả agency" (tuần đang xem), chuẩn bị ca (ca trước cùng kênh / phòng trước mình), đổi-nhường ca (ca sắp tới), ca nối —
// đều quanh hiện tại; tab Tôi chỉ dùng ca CỦA MÌNH nhưng cả lịch sử. ⇒ phạm vi talent = mọi ca từ hôm nay − 7 ngày + mọi ca của
// mình (host / trợ / có tên trong đoạn giờ). Trung vị 744 KB thay vì 3,4 MB. QUYỀN đọc không đổi (user chốt 05/11 talent đọc
// được mọi ca) — chỉ là app không tải sẵn ca cũ của người khác; lùi lịch "Cả agency" quá 7 ngày chỉ còn thấy ca của mình.
export interface SessionScope {
  talentId: string; // "" = tài khoản talent chưa gắn hồ sơ ⇒ chỉ cửa sổ
  from: string; // YYYY-MM-DD — mọi ca từ ngày này
}
let sessionScope: SessionScope | null = null;
export const TALENT_SESSION_WINDOW_DAYS = 7;
export function talentSessionWindowStart(today: string): string {
  const t = Date.parse(`${today}T00:00:00Z`) - TALENT_SESSION_WINDOW_DAYS * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
/** null = mọi ca (ops/trainer/brand). Đổi phạm vi ⇒ bỏ kho để lượt sau tải trọn theo phạm vi mới. */
export function setSessionScope(next: SessionScope | null): void {
  if ((sessionScope?.talentId ?? null) === (next?.talentId ?? null) && (sessionScope?.from ?? null) === (next?.from ?? null)) return;
  sessionScope = next;
  store = null;
}
const ownOr = (sc: SessionScope) => `host_id.eq.${sc.talentId},co_host_id.eq.${sc.talentId}`;
const isOwnRow = (sc: SessionScope, r: DbLiveSession, segOwned: Set<string>) =>
  !!sc.talentId && (r.host_id === sc.talentId || r.co_host_id === sc.talentId || segOwned.has(r.id));
const segOwnedIds = (sc: SessionScope, segments: DbStaffSegment[]) =>
  new Set(sc.talentId ? segments.filter((g) => g.talent_id === sc.talentId).map((g) => g.session_id) : []);
const ID_CHUNK = 150; // id uuid 36 ký tự ⇒ ~5,5 KB URL mỗi lô

/** Ca trong phạm vi talent: cửa sổ + ca cũ của mình (host/trợ) + ca cũ mình chỉ có tên trong đoạn giờ. */
async function fetchScopedSessionRows(sc: SessionScope, segments: DbStaffSegment[]): Promise<DbLiveSession[]> {
  const [recent, ownOld] = await Promise.all([
    fetchAllSessionRows({ fromDate: sc.from }),
    sc.talentId ? fetchAllSessionRows({ beforeDate: sc.from, or: ownOr(sc) }) : Promise.resolve([] as DbLiveSession[])
  ]);
  const byId = new Map([...recent, ...ownOld].map((r) => [r.id, r]));
  const missing = [...segOwnedIds(sc, segments)].filter((id) => !byId.has(id));
  for (let i = 0; i < missing.length; i += ID_CHUNK) {
    for (const r of await fetchAllSessionRows({ ids: missing.slice(i, i + ID_CHUNK) })) byId.set(r.id, r);
  }
  return [...byId.values()].sort(bySessionOrder);
}

/** Report của đúng các ca đã nạp (theo lô id) — bảng report 1-1 với ca. */
async function fetchReportsFor(ids: string[]): Promise<DbSessionReport[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) chunks.push(ids.slice(i, i + ID_CHUNK));
  const parts = await Promise.all(
    chunks.map((c) => fetchAllPages<DbSessionReport>((from, to) => supabase.from("live_session_reports").select("*").in("session_id", c).order("session_id", { ascending: true }).range(from, to)))
  );
  return parts.flat();
}
/**
 * Ca cũ của MỘT brand trong MỘT tháng, trước cửa sổ của app talent (user 23/12: talent lọc lịch theo brand để xem lại kết quả). Chỉ tải khi
 * talent chọn brand rồi lùi tới tháng đó — danh sách mở app vẫn nhẹ như setSessionScope. Đoạn đổi người của ca cũ người khác bị RLS 0257 chặn
 * ⇒ thẻ hiện host/trợ chính của ca.
 */
export async function fetchBrandMonthSessions(brandId: string, month: string, before: string): Promise<LiveSession[]> {
  const [y, m] = month.split("-").map(Number);
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const rows = await fetchAllSessionRows({ brandId, fromDate: `${month}-01`, beforeDate: before < nextMonth ? before : nextMonth });
  return assembleSessions(rows, await fetchReportsFor(rows.map((r) => r.id)));
}
/** Hook đã BỎ kết quả của lượt nạp vừa rồi (có ghi cục bộ chen giữa) ⇒ lượt làm mới sau phải trả danh sách dù dấu không đổi. */
export function markSessionsUnapplied(): void {
  if (store) store.unapplied = true;
}

const OVERLAP_MS = 2 * 60_000;
const sinceOf = (iso: string): string | null => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t - OVERLAP_MS).toISOString();
};
const bySessionOrder = (a: DbLiveSession, b: DbLiveSession) =>
  (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || (a.start_time < b.start_time ? 1 : a.start_time > b.start_time ? -1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Nạp trọn (lúc mở app / khi không làm mới theo phần được). Dấu lấy TRƯỚC dữ liệu: có ghi chen giữa thì lượt sau tải thừa, không sót. */
export async function loadSessionsFull(stampRaw?: string | null): Promise<LiveSession[]> {
  const stampP = stampRaw !== undefined ? Promise.resolve(stampRaw) : fetchSessionsChangeStamp().catch(() => null);
  const sc = sessionScope, v = viewer, fullAt = Date.now();
  if (sc) {
    // Phạm vi talent: đoạn giờ về trước (cần để biết ca cũ nào "của mình"), rồi ca, rồi report của đúng các ca đó.
    const [st, segments, checkpoints] = await Promise.all([stampP, fetchAllSegments(), fetchAllCheckpoints()]);
    const rows = await fetchScopedSessionRows(sc, segments);
    const reports = await fetchReportsFor(rows.map((r) => r.id));
    const stamp = parseStamp(st);
    commit(stamp ? { stamp, rows, reports, segments, checkpoints, deltaOk: true, unapplied: false, scope: sc, fullAt } : null, v, sc);
    return assembleSessions(rows, reports, segments, checkpoints);
  }
  const [st, rows, reports, segments, checkpoints] = await Promise.all([stampP, fetchAllSessionRows(), fetchAllReports(), fetchAllSegments(), fetchAllCheckpoints()]);
  const stamp = parseStamp(st);
  commit(
    stamp ? { stamp, rows, reports, segments, checkpoints, deltaOk: rows.length === stamp.sCount && reports.length === stamp.rCount, unapplied: false, scope: null, fullAt } : null,
    v, sc
  );
  return assembleSessions(rows, reports, segments, checkpoints);
}

/**
 * Làm mới theo phần đổi cho danh sách THEO PHẠM VI (talent). Dấu 0214 đếm cả bảng nên không so được số dòng của danh sách thiếu —
 * thay bằng: ca đổi trong phạm vi (cửa sổ OR của mình) + đếm số ca trong PHẠM VI (HEAD, cùng bộ lọc) so với kho. Lệch ⇒ tải trọn
 * (27/12: đếm cả ca cũ của mình — kho nay sống qua nhiều ngày trên máy, ca cũ bị xoá hoặc chuyển sang người khác phải lộ ra).
 * Không bắt được (chấp nhận, tối đa SESSION_DISK_MAX_AGE_MS): xoá report.
 */
async function applyScopedDelta(cur: SessionStore, next: ParsedStamp, sc: SessionScope): Promise<boolean> {
  const v = viewer;
  if (next.pub !== cur.stamp.pub && !seesAll()) return false;
  const sessionsChanged = next.sCount !== cur.stamp.sCount || next.sMax !== cur.stamp.sMax;
  if (next.snap !== cur.stamp.snap && !sessionsChanged && !seesAll()) return false;
  let rows = cur.rows, reports = cur.reports, segments = cur.segments, checkpoints = cur.checkpoints;
  if (next.seg !== cur.stamp.seg) segments = await fetchAllSegments();
  if (next.cp !== cur.stamp.cp) checkpoints = await fetchAllCheckpoints();
  const known = new Set(cur.rows.map((r) => r.id));
  if (sessionsChanged) {
    const since = sinceOf(cur.stamp.sMax);
    if (!since) return false;
    const inScope = sc.talentId ? `date.gte.${sc.from},${ownOr(sc)}` : null;
    const changedQ = supabase.from(READ_VIEW).select(readColumns).gt("updated_at", since);
    const countQ = supabase.from(READ_VIEW).select("id", { count: "exact", head: true });
    const [{ data, error }, head] = await Promise.all([
      (inScope ? changedQ.or(inScope) : changedQ.gte("date", sc.from)).limit(PAGE),
      inScope ? countQ.or(inScope) : countQ.gte("date", sc.from)
    ]);
    if (error || head.error || head.count === null) return false;
    const changed = (data as unknown as DbLiveSession[]) ?? [];
    if (changed.length >= PAGE) return false;
    const byId = new Map(cur.rows.map((r) => [r.id, r]));
    for (const r of changed) byId.set(r.id, r);
    // Ca người khác dời ra ngoài cửa sổ ⇒ bỏ khỏi kho (ca của mình giữ cả lịch sử).
    const segOwned = segOwnedIds(sc, segments);
    for (const [id, r] of byId) if (r.date < sc.from && !isOwnRow(sc, r, segOwned)) byId.delete(id);
    // Ca chỉ có tên mình trong đoạn giờ không nằm trong bộ lọc đếm ⇒ không tính.
    const mine = new Set<string>();
    const counted = [...byId.values()].filter((r) => r.date >= sc.from || isOwnRow(sc, r, mine)).length;
    if (counted !== head.count) return false;
    rows = [...byId.values()].sort(bySessionOrder);
  }
  if (segments !== cur.segments) {
    // Vừa được xếp vào đoạn giờ của một ca cũ: bản thân ca có thể không đổi ⇒ lấy riêng ca đó. Bị rút khỏi đoạn thì bỏ ca.
    const segOwned = segOwnedIds(sc, segments);
    rows = rows.filter((r) => r.date >= sc.from || isOwnRow(sc, r, segOwned));
    const have = new Set(rows.map((r) => r.id));
    const missing = [...segOwned].filter((id) => !have.has(id));
    for (let i = 0; i < missing.length; i += ID_CHUNK) rows = [...rows, ...(await fetchAllSessionRows({ ids: missing.slice(i, i + ID_CHUNK) }))];
    if (missing.length > 0) rows.sort(bySessionOrder);
  }
  const ids = new Set(rows.map((r) => r.id));
  if (next.rCount !== cur.stamp.rCount || next.rMax !== cur.stamp.rMax) {
    const since = sinceOf(cur.stamp.rMax);
    if (!since) reports = await fetchReportsFor([...ids]);
    else {
      const { data, error } = await supabase.from("live_session_reports").select("*").gt("updated_at", since).limit(PAGE);
      if (error) return false;
      const changed = (data as DbSessionReport[]) ?? [];
      if (changed.length >= PAGE || !sameShape(changed[0], reports[0])) return false;
      const byId = new Map(reports.map((r) => [r.session_id, r]));
      for (const r of changed) if (ids.has(r.session_id)) byId.set(r.session_id, r);
      reports = [...byId.values()];
    }
  }
  // Ca mới vào phạm vi (dời ngày vào cửa sổ, ca mới của mình) có thể đã có report từ trước mốc ⇒ lấy report của riêng chúng.
  const added = [...ids].filter((id) => !known.has(id));
  if (added.length > 0) {
    const have = new Set(reports.map((r) => r.session_id));
    reports = [...reports.filter((r) => ids.has(r.session_id)), ...(await fetchReportsFor(added)).filter((r) => !have.has(r.session_id))];
  } else reports = reports.filter((r) => ids.has(r.session_id));
  return commit({ ...cur, stamp: next, rows, reports, segments, checkpoints, deltaOk: true }, v, sc);
}

/** Bảng report đọc `*`: migration thêm cột không đẩy `updated_at` ⇒ dòng cũ trong kho thiếu cột đó. Hình khác nhau ⇒ tải trọn. */
function sameShape(a: object | undefined, b: object | undefined): boolean {
  if (!a || !b) return true;
  const ka = Object.keys(a), kb = new Set(Object.keys(b));
  return ka.length === kb.size && ka.every((k) => kb.has(k));
}

async function applyDelta(cur: SessionStore, next: ParsedStamp): Promise<boolean> {
  const v = viewer;
  // month_published (phát hành/thu hồi report) và live_evidence đổi mà dòng ca không đổi ⇒ không dò được theo updated_at. Chỉ role brand cần.
  if (next.pub !== cur.stamp.pub && !seesAll()) return false;
  const sessionsChanged = next.sCount !== cur.stamp.sCount || next.sMax !== cur.stamp.sMax;
  if (next.snap !== cur.stamp.snap && !sessionsChanged && !seesAll()) return false;
  let rows = cur.rows, reports = cur.reports, segments = cur.segments, checkpoints = cur.checkpoints;

  if (sessionsChanged) {
    const since = sinceOf(cur.stamp.sMax);
    if (!since || next.sCount < cur.rows.length) return false;
    const { data, error } = await supabase.from(READ_VIEW).select(readColumns).gt("updated_at", since).limit(PAGE);
    if (error) return false;
    const changed = (data as unknown as DbLiveSession[]) ?? [];
    if (changed.length >= PAGE) return false;
    const byId = new Map(cur.rows.map((r) => [r.id, r]));
    for (const r of changed) byId.set(r.id, r);
    if (byId.size !== next.sCount) return false;
    rows = [...byId.values()].sort(bySessionOrder);
  }
  if (next.rCount !== cur.stamp.rCount || next.rMax !== cur.stamp.rMax) {
    const since = sinceOf(cur.stamp.rMax);
    // Chưa có report nào (mốc rỗng) thì tải trọn bảng report — vẫn nhỏ hơn nhiều so với cả danh sách ca.
    if (!since) reports = await fetchAllReports();
    else {
      if (next.rCount < cur.reports.length) return false;
      const { data, error } = await supabase.from("live_session_reports").select("*").gt("updated_at", since).limit(PAGE);
      if (error) return false;
      const changed = (data as DbSessionReport[]) ?? [];
      if (changed.length >= PAGE || !sameShape(changed[0], cur.reports[0])) return false;
      const byId = new Map(cur.reports.map((r) => [r.session_id, r]));
      for (const r of changed) byId.set(r.session_id, r);
      reports = [...byId.values()];
    }
    if (reports.length !== next.rCount) return false;
  }
  if (next.seg !== cur.stamp.seg) segments = await fetchAllSegments();
  if (next.cp !== cur.stamp.cp) checkpoints = await fetchAllCheckpoints();
  return commit({ ...cur, stamp: next, rows, reports, segments, checkpoints, deltaOk: true }, v, null);
}

/** Danh sách ca mới nhất (đường "tải lại sau khi ghi" của App). Đã có kho ⇒ chỉ tải phần đã đổi; chưa có ⇒ nạp trọn. */
export async function fetchSessions(): Promise<LiveSession[]> {
  await waitOpening();
  return listNow();
}
async function listNow(): Promise<LiveSession[]> {
  const fresh = await refreshNow();
  if (fresh) return fresh;
  const s = store!; // refreshNow trả null chỉ khi có kho và dấu không đổi
  return assembleSessions(s.rows, s.reports, s.segments, s.checkpoints);
}

/** Lượt làm mới nền. null = không gì đổi kể từ lượt nạp trước (không tải gì). */
export async function refreshSessions(): Promise<LiveSession[] | null> {
  await waitOpening();
  return refreshNow();
}
/** Đang mở app dở thì chờ: nạp chồng lên nhau là tải trọn hai lần. */
const waitOpening = async () => {
  if (opening) await opening.catch(() => {});
};
async function refreshNow(): Promise<LiveSession[] | null> {
  const raw = await fetchSessionsChangeStamp().catch(() => null);
  const next = parseStamp(raw);
  const cur = store;
  if (!next || !cur || cur.scope !== sessionScope) return loadSessionsFull(raw);
  if (next.raw !== cur.stamp.raw) {
    const ok = cur.deltaOk && (await (cur.scope ? applyScopedDelta(cur, next, cur.scope) : applyDelta(cur, next)).catch(() => false));
    if (!ok) return loadSessionsFull(raw);
  } else if (!cur.unapplied) return null;
  const s = store!;
  s.unapplied = false;
  return assembleSessions(s.rows, s.reports, s.segments, s.checkpoints);
}

// Chốt người cho ca chờ đăng ký (0133): tạo ca + đánh dấu slot "finalized" trong MỘT transaction, khoá dòng
// slot. Trước đây client ghi 2 bước (insert ca rồi update slot) không kiểm slot còn mở — hai người bấm chốt
// cùng một ca là ra 2 ca, bước 2 lỗi thì phải tự xoá ca mồ côi.
export async function finalizeShiftSlot(slotId: string, hostId: string, coHostId: string | null): Promise<LiveSession> {
  const { data, error } = await supabase.rpc("finalize_shift_slot", { p_slot_id: slotId, p_host_id: hostId, p_co_host_id: coHostId });
  if (error) throw error;
  return { ...sessionFromDb(data as DbLiveSession), report: undefined };
}

// Cột lịch + người mà ops sửa được trên ca (khớp phần `update_session_fields` ghi, 0178).
const SCHEDULE_FIELDS = ["date", "start_time", "end_time", "studio_id", "studio_name", "host_id", "host_name", "co_host_id", "co_host_name"] as const;

/** Khoá lịch/người khác nhau giữa bản sửa và bản gốc lúc bắt đầu sửa — chỉ những khoá này được ghi (0178). */
export function sessionSchedulePatch(next: LiveSession, base: LiveSession): Record<string, unknown> {
  const a = sessionToDb(next) as Record<string, unknown>, b = sessionToDb(base) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const k of SCHEDULE_FIELDS) if ((a[k] ?? null) !== (b[k] ?? null)) patch[k] = a[k];
  // Tên đi kèm id: đổi người/phòng thì ghi cả tên (tên có thể đã lệch trong bản gốc).
  if ("studio_id" in patch) patch.studio_name = a.studio_name;
  if ("host_id" in patch) patch.host_name = a.host_name;
  if ("co_host_id" in patch) patch.co_host_name = a.co_host_name;
  return patch;
}

/**
 * Sửa lịch/người của ca. `base` = bản ca lúc người dùng bắt đầu sửa: chỉ ghi các trường KHÁC base (0178
 * `update_session_fields`), nên bản client cũ không ghi đè người/phòng mà máy khác — hoặc "Đổi người giữa ca" — vừa đổi
 * (14/10 CROCS 12–15: lưu form Sửa ca sau khi đổi người giữa ca đã trả trợ về người cũ). DB chưa chạy 0178 ⇒ quay về
 * `update_session_with_children` (ghi cả bộ cột lịch/người như trước).
 */
export async function updateSession(session: LiveSession, base?: LiveSession): Promise<LiveSession> {
  let row: DbLiveSession | null = null;
  if (base) {
    const patch = sessionSchedulePatch(session, base);
    if (Object.keys(patch).length === 0) return session;
    const { data, error } = await supabase.rpc("update_session_fields", { p_session_id: session.id, p_patch: patch });
    if (!error) row = data as DbLiveSession;
    else if (!(error.code === "PGRST202" || error.code === "42883")) throw error;
  }
  if (!row) {
    // RPC thay vì `.update()` thẳng: hàm tự raise khi RLS lọc còn 0 dòng (PostgREST thì im lặng trả 204).
    // Từ 0133 hàm CHỈ ghi cột lịch + người (ngày/giờ/phòng/host/trợ) — các cột số liệu trong payload bị bỏ qua.
    // Trạng thái do DB tự suy; ca đã có số thì DB không cho dời ngày/giờ.
    const { data, error } = await supabase.rpc("update_session_with_children", {
      p_session_id: session.id,
      p_session: sessionToDb(session)
    });
    if (error) throw error;
    row = data as DbLiveSession;
  }
  const { reports, segments, checkpoints } = await fetchChildRowsForSessions([row.id]);
  return assembleSessions([row], reports, segments, checkpoints)[0];
}

/** Đổi sàn của ca (0199) — kéo ca sang phòng của brand ở sàn kia. DB tách ca khỏi kế hoạch sàn cũ, gắn vào ca kế hoạch sàn
 *  mới đúng giờ nếu còn trống, chặn ca đã có số. */
export async function switchSessionPlatform(sessionId: string, platform: LiveSession["platform"], studioId: string): Promise<LiveSession> {
  const { error } = await supabase.rpc("switch_session_platform", { p_session_id: sessionId, p_platform: platform, p_studio_id: studioId });
  if (error) throw error;
  return fetchSessionById(sessionId);
}

/** Ops gõ tay "Thực tế" của ca (0152): GMV + giờ live thật (HH:MM, cả hai hoặc không). DB chỉ nhận khi ca chưa có số từ
 *  file/giao ca/đối soát — file up sau tự ghi đè. */
export async function setSessionActuals(sessionId: string, v: { gmv: number; liveStart?: string; liveEnd?: string }): Promise<LiveSession> {
  const { error } = await supabase.rpc("set_session_actuals", {
    p_session_id: sessionId,
    p_gmv: v.gmv,
    p_live_start: v.liveStart || null,
    p_live_end: v.liveEnd || null
  });
  if (error) throw error;
  return fetchSessionById(sessionId);
}

/** Ops xác nhận ca đã qua giờ "có live, bán 0" (0201): giờ live = giờ kế hoạch, GMV/đơn = 0 ⇒ ca có bằng chứng diễn ra, vào run-rate và
 *  lịch sử dự báo như kết quả thật. DB chỉ nhận ca Completed chưa có số nào (không file, không giờ live, không lượt xem). */
export async function confirmZeroSales(sessionId: string): Promise<LiveSession> {
  const { error } = await supabase.rpc("confirm_zero_sales", { p_session_id: sessionId });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") throw featureOffError("xác nhận ca không có đơn", "migration 0201 — rpc confirm_zero_sales");
    throw error;
  }
  return fetchSessionById(sessionId);
}

// Dùng sau khi gọi RPC submit_session_handover (src/lib/db/handovers.ts) — RPC đó chỉ
// trả về row live_sessions thô, cần assemble lại đầy đủ (kèm .report) trước khi cập nhật state.
export async function fetchSessionById(id: string): Promise<LiveSession> {
  let { data, error } = await supabase.from(READ_VIEW).select("*").eq("id", id).single();
  if (error?.code === VIEW_MISSING) {
    warnViewMissing();
    ({ data, error } = await supabase.from("live_sessions").select("*").eq("id", id).single());
  }
  if (error) throw error;
  const row = data as DbLiveSession;
  const { reports, segments, checkpoints } = await fetchChildRowsForSessions([row.id]);
  return assembleSessions([row], reports, segments, checkpoints)[0];
}

// Huỷ ca (0097): ca -> Cancelled + slot đã chốt -> cancelled trong 1 transaction; chặn nếu ca đã có số.
// reopenSlot (0113): true = ca chờ đăng ký gắn với ca này về "mở" để ops chốt người khác, giữ
// nguyên đăng ký rảnh cũ + liên kết với ca kế hoạch. false = huỷ hẳn cả slot (hành vi của 0097).
export async function cancelSession(id: string, reason: string, reopenSlot = false): Promise<LiveSession> {
  const { data, error } = await supabase.rpc("cancel_session", { p_session_id: id, p_reason: reason, p_reopen_slot: reopenSlot });
  if (error) throw error;
  const rows = [data as DbLiveSession];
  const { reports, segments, checkpoints } = await fetchChildRowsForSessions([id]);
  return assembleSessions(rows, reports, segments, checkpoints)[0];
}

// Loại ca khỏi báo cáo / đưa trở lại (0114). Đường THAY THẾ cho việc xoá cứng khi ca đã có số:
// `cancel_session` cố ý chặn ca có số, `deleteSession` thì ẩn nút ở UI — nên trước 0114 ca nhập
// nhầm chỉ gỡ được bằng SQL tay. Lý do là bắt buộc khi loại (DB tự chặn, errcode 22023).
export async function setSessionExcluded(id: string, excluded: boolean, reason = ""): Promise<LiveSession> {
  const { data, error } = await supabase.rpc("set_session_excluded", {
    p_session_id: id,
    p_excluded: excluded,
    p_reason: reason
  });
  if (error) throw error;
  const { reports, segments, checkpoints } = await fetchChildRowsForSessions([id]);
  return assembleSessions([data as DbLiveSession], reports, segments, checkpoints)[0];
}

export async function deleteSession(id: string): Promise<void> {
  const { data, error } = await supabase.from("live_sessions").delete().eq("id", id).select("id");
  if (error) throw error;
  assertAffected(data, "xoá ca");
}

/** Tách ca đổi host giữa ca thành các ca nối tiếp thật, mỗi host một ca (0216). Chỉ ca chưa có số liệu; DB từ chối nếu đã có. Trả các ca sau khi tách (ca gốc đứng đầu). */
export async function splitSessionAtHostChange(sessionId: string): Promise<LiveSession[]> {
  const { data, error } = await supabase.rpc("split_session_at_host_change", { p_session_id: sessionId });
  if (error) {
    if (error.code === "PGRST202") throw featureOffError("tách ca đổi host", "migration 0216 — rpc split_session_at_host_change");
    throw error;
  }
  const ids = ((data as { session_ids?: string[] } | null)?.session_ids ?? [sessionId]);
  return Promise.all(ids.map((id) => fetchSessionById(id)));
}

// Đổi người giữa ca (0138): thay TOÀN BỘ đoạn giờ của ca trong một transaction; mảng rỗng = về cách tính cũ (host/trợ
// làm cả ca). RPC tự đồng bộ host_id/co_host_id về người chính của vai có đoạn nên trả lại ca đã nạp lại đầy đủ.
export async function setSessionStaffSegments(sessionId: string, segments: Pick<StaffSegment, "talentId" | "role" | "fromMin" | "toMin">[]): Promise<LiveSession> {
  const { error } = await supabase.rpc("set_session_staff_segments", {
    p_session_id: sessionId,
    p_segments: segments.map((g) => ({ talent_id: g.talentId, role: g.role, from_min: g.fromMin, to_min: g.toMin }))
  });
  if (error) throw error;
  return fetchSessionById(sessionId);
}
