import { supabase } from "../supabaseClient";
import { fetchAllPages } from "./fetchAllPages";
import { deltaSince, mergeDelta, type DeltaStore } from "./deltaTable";
import { registrationWindowStart } from "./shiftRegistrations";
import { assertAffected } from "./assertAffected";
import { ShiftSlot } from "../../types";
import { LEGACY_PLATFORM } from "../reportPlatform";

const orNull = (v: string | undefined | null) => (v ? v : null);

interface DbShiftSlot {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  brand_id: string | null;
  brand_name: string;
  platform: ShiftSlot["platform"];
  studio_id: string | null;
  studio_name: string;
  notes: string;
  status: ShiftSlot["status"];
  session_id: string | null;
  created_by: string | null;
  template_id: string | null;
  plan_id: string | null;
  signup_deadline?: string | null;
  no_assistant?: boolean | null;
  open_need?: "host" | "co_host" | null;
}

// Cột đọc tường minh = đúng các khoá của DbShiftSlot (bỏ created_at/updated_at không màn nào dùng). Egress 22/11: bảng đọc TRỌN mỗi
// lần mở app với mọi role (talent cũng đọc). Test `tests/pagedQueries.test.ts` canh khớp fromDb.
export const SHIFT_SLOT_READ_COLUMNS = [
  "id", "date", "start_time", "end_time", "brand_id", "brand_name", "platform", "studio_id", "studio_name", "notes", "status",
  "session_id", "created_by", "template_id", "plan_id", "signup_deadline", "no_assistant", "open_need"
] as const;

const SHIFT_SLOT_SELECT = SHIFT_SLOT_READ_COLUMNS.join(",");

const toHhMm = (t: string) => t.slice(0, 5);

function fromDb(row: DbShiftSlot): ShiftSlot {
  return {
    id: row.id,
    date: row.date,
    startTime: toHhMm(row.start_time),
    endTime: toHhMm(row.end_time),
    brandId: row.brand_id ?? undefined,
    brandName: row.brand_name,
    platform: row.platform,
    studioId: row.studio_id ?? undefined,
    studioName: row.studio_name,
    notes: row.notes,
    status: row.status,
    sessionId: row.session_id ?? undefined,
    createdBy: row.created_by ?? undefined,
    templateId: row.template_id ?? undefined,
    planId: row.plan_id ?? undefined,
    signupDeadline: row.signup_deadline ?? undefined,
    noAssistant: row.no_assistant ? true : undefined,
    openNeed: row.open_need ?? undefined
  };
}

function toDb(s: ShiftSlot) {
  return {
    date: s.date,
    start_time: s.startTime,
    end_time: s.endTime,
    brand_id: orNull(s.brandId),
    brand_name: s.brandName ?? "",
    platform: s.platform,
    studio_id: orNull(s.studioId),
    studio_name: s.studioName ?? "",
    notes: s.notes ?? "",
    status: s.status,
    session_id: orNull(s.sessionId),
    created_by: orNull(s.createdBy),
    template_id: orNull(s.templateId),
    plan_id: orNull(s.planId)
  };
}

// Kho thô cho lượt nạp lại theo phần đã đổi (deltaTable.ts). Nạp trọn = đặt lại kho; người khác đăng nhập ⇒ __resetShiftSlotStore.
let slotStore: DeltaStore<DbShiftSlot> | null = null;
export function __resetShiftSlotStore(): void {
  slotStore = null;
}

/** Thứ tự như truy vấn trọn: ngày, giờ bắt đầu, id (uuid chữ thường so chuỗi = thứ tự byte của Postgres). */
function sortedSlots(rows: Iterable<DbShiftSlot>): ShiftSlot[] {
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...rows].sort((a, b) => cmp(a.date, b.date) || cmp(a.start_time, b.start_time) || cmp(a.id, b.id)).map(fromDb);
}

/** Dấu thời gian lớn nhất của bảng — lượt nhỏ chạy CÙNG lúc nạp trọn; dòng đổi xen giữa nằm trong biên 2 phút của lượt sau. */
async function latestSlotStamp(): Promise<string | null> {
  const { data, error } = await supabase.from("shift_slots").select("updated_at").order("updated_at", { ascending: false }).limit(1);
  if (error) throw error;
  return ((data as { updated_at: string }[] | null) ?? [])[0]?.updated_at ?? null;
}

/** Nạp TRỌN (mở app). Nạp lại sau khi ghi thì dùng `refreshShiftSlots`. */
export async function fetchShiftSlots(): Promise<ShiftSlot[]> {
  // Một dòng cho mỗi ca đã xếp — chỉ tăng. Cuộn trang để không âm thầm mất ca khi qua 1.000
  // (xem src/lib/db/fetchAllPages.ts). Xếp ASC nên trần cắt mất đúng các ca MỚI nhất.
  const [mark, rows] = await Promise.all([
    latestSlotStamp().catch(() => undefined),
    fetchAllPages<DbShiftSlot>((from, to) =>
      supabase
        .from("shift_slots")
        .select(SHIFT_SLOT_SELECT)
        .order("date", { ascending: true })
        .order("start_time", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<DbShiftSlot[]>()
    )
  ]);
  // Không đọc được mốc ⇒ không giữ kho (lượt làm mới sau sẽ tải trọn như cũ).
  slotStore = mark === undefined ? null : { byId: new Map(rows.map((r) => [r.id, r])), mark };
  return rows.map(fromDb);
}

/**
 * App talent (egress 22/11): 4 tab talent chỉ cần (1) ca MỞ từ hôm nay — Đăng ký ca, chấm đỏ, ca mở trên lịch — và (2) cặp slot → ca
 * để gắn target kế hoạch / tăng cường vào ca thật ("Target ca" ở Ca của tôi, thẻ ca). Đọc trọn bảng (~690 KB) ⇒ ~250 KB.
 * Cặp slot → ca chỉ từ đầu tháng trước (cùng cửa sổ đăng ký ca): ca cũ hơn trên lịch talent không hiện target nữa — có chủ ý.
 * Không giữ kho làm mới theo phần đổi (bản thiếu) — nơi gọi `refreshShiftSlots` (chỉ màn ops) sẽ tải trọn.
 */
async function fetchTalentSlotLinkRows(linksFrom: string): Promise<{ id: string; session_id: string }[]> {
  return fetchAllPages<{ id: string; session_id: string }>((from, to) =>
    supabase
      .from("shift_slots")
      .select("id,session_id")
      .not("session_id", "is", null)
      .gte("date", linksFrom)
      .order("id", { ascending: true })
      .range(from, to)
      .returns<{ id: string; session_id: string }[]>()
  );
}

/**
 * Chỉ cặp slot → ca (không kèm ca mở): app talent nạp lại khi danh sách ca ĐỔI (trainer công bố / chốt thêm ca lúc talent đang mở
 * app) — nếu không, ca mới hiện ra mà không có cặp ⇒ thẻ không có target tới khi tải lại trang.
 */
export async function fetchTalentSlotSessionLinks(today: string): Promise<Map<string, string>> {
  const links = await fetchTalentSlotLinkRows(registrationWindowStart(today));
  return new Map(links.map((r) => [r.id, r.session_id]));
}

export async function fetchTalentShiftSlots(today: string, talentId?: string): Promise<{ slots: ShiftSlot[]; sessionBySlot: Map<string, string> }> {
  const linksFrom = registrationWindowStart(today);
  const [open, links, mine] = await Promise.all([
    fetchAllPages<DbShiftSlot>((from, to) =>
      supabase
        .from("shift_slots")
        .select(SHIFT_SLOT_SELECT)
        // 0237: ca đã chốt còn thiếu host/trợ (open_need) cũng nhận đăng ký.
        .or("status.eq.open,and(status.eq.finalized,open_need.not.is.null)")
        .gte("date", today)
        .order("date", { ascending: true })
        .order("start_time", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<DbShiftSlot[]>()
    ),
    fetchTalentSlotLinkRows(linksFrom),
    // Ca talent ĐÃ đăng ký nhưng không còn "mở" (trainer chốt / huỷ) — giữ lại để "Ca đã đăng ký" vẫn cho xem lại sau hạn.
    // Chỉ từ đầu tháng này; đầy đủ cột (khác `links`), lọc qua embed session_availability!inner.
    talentId
      ? fetchAllPages<DbShiftSlot>((from, to) =>
          supabase
            .from("shift_slots")
            .select(`${SHIFT_SLOT_SELECT},session_availability!inner(talent_id)`)
            .eq("session_availability.talent_id", talentId)
            .neq("status", "open")
            .gte("date", `${today.slice(0, 7)}-01`)
            .order("date", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to)
            .returns<DbShiftSlot[]>()
        )
      : Promise.resolve([] as DbShiftSlot[])
  ]);
  slotStore = null;
  const seen = new Set(open.map((r) => r.id));
  const slots = [...open, ...mine.filter((r) => !seen.has(r.id))];
  return { slots: slots.map(fromDb), sessionBySlot: new Map(links.map((r) => [r.id, r.session_id])) };
}

/**
 * Nạp lại theo phần đã đổi (egress 22/11): ~1 KB thay vì ~690 KB khi chỉ vài ca đổi. Chưa có kho / số dòng lệch server
 * (ca bị xoá) ⇒ tải trọn. Dùng ở mọi chỗ nạp lại sau khi ghi (Điều Phối công bố/mở đăng ký, chốt kế hoạch, chốt ca lỗi).
 */
export async function refreshShiftSlots(): Promise<ShiftSlot[]> {
  const base = slotStore;
  if (!base) return fetchShiftSlots();
  type Stamped = DbShiftSlot & { updated_at: string };
  const [changed, head] = await Promise.all([
    fetchAllPages<Stamped>((from, to) =>
      supabase
        .from("shift_slots")
        .select(`${SHIFT_SLOT_SELECT},updated_at`)
        .gt("updated_at", deltaSince(base.mark))
        .order("updated_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<Stamped[]>()
    ),
    supabase.from("shift_slots").select("id", { count: "exact", head: true })
  ]);
  if (head.error) throw head.error;
  const next = mergeDelta<DbShiftSlot, Stamped>(base, changed, head.count, (r) => r.updated_at, ({ updated_at: _u, ...r }) => r);
  if (!next || slotStore !== base) return fetchShiftSlots();
  slotStore = next;
  return sortedSlots(next.byId.values());
}

// Index idx_shift_slots_natural_key (0088): cùng brand + ngày + giờ + nền tảng đã có ca chưa huỷ.
const isDuplicateSlotError = (e: { code?: string } | null) => e?.code === "23505";

export async function createShiftSlot(s: ShiftSlot): Promise<ShiftSlot> {
  const { data, error } = await supabase.from("shift_slots").insert(toDb(s)).select().single();
  if (isDuplicateSlotError(error)) {
    throw new Error(`${s.brandName || "Brand này"} đã có ca ${s.startTime}-${s.endTime} ngày ${s.date} rồi (chưa huỷ).`);
  }
  if (error) throw error;
  return fromDb(data as DbShiftSlot);
}

/**
 * Mở nhiều ca mở một lần ("Chép khung giờ tuần trước", Điều Phối Lịch Live 25/10) qua RPC create_open_slots (0181): một
 * transaction, bỏ ca trùng khoá tự nhiên, MỘT tin tóm tắt cho mỗi talent thay vì một tin mỗi ca (34 ca ≈ 900 tin trước 0181).
 * DB chưa chạy 0181 ⇒ lỗi PGRST202 (isRosterBackendMissing) — nơi gọi chặn, không rơi về insert từng ca.
 */
export async function createOpenSlots(list: ShiftSlot[], notify = true): Promise<{ created: number; skipped: number; notified: number }> {
  const { data, error } = await supabase.rpc("create_open_slots", {
    p_slots: list.map((s) => ({
      date: s.date,
      start_time: s.startTime,
      end_time: s.endTime,
      brand_id: s.brandId ?? "",
      brand_name: s.brandName ?? "",
      platform: s.platform ?? LEGACY_PLATFORM,
      studio_id: s.studioId ?? "",
      studio_name: s.studioName ?? "",
      notes: s.notes ?? ""
    })),
    p_notify: notify
  });
  if (error) throw error;
  const d = (data as { created?: number; skipped?: number; notified?: number } | null) ?? {};
  return { created: Number(d.created ?? 0), skipped: Number(d.skipped ?? 0), notified: Number(d.notified ?? 0) };
}

// Sinh ca hàng loạt: RPC generate_shift_slots (0088) vẫn tồn tại nhưng app không gọi từ 0090 —
// Kế Hoạch Tháng chốt qua lock_month_plan (tự sinh shift_slots cùng khoá chống trùng).

export async function deleteShiftSlot(id: string): Promise<void> {
  const { data, error } = await supabase.from("shift_slots").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) {
    // Người khác đã xoá ca này trong lúc màn đang mở: việc cần làm đã xong ⇒ cho nơi gọi bỏ ca khỏi màn, không báo lỗi
    // (trước 25/12 thẻ ca đứng lại mãi, bấm xoá lần nào cũng lỗi). Ca còn trên DB ⇒ thiếu quyền thật, báo lỗi bên dưới.
    const left = await supabase.from("shift_slots").select("id").eq("id", id);
    if (left.error) throw left.error;
    if (left.data.length === 0) return;
  }
  assertAffected(data, "xoá ca chờ đăng ký");
}

/**
 * Huỷ (không xoá) một ca MỞ chưa chốt của kế hoạch tháng — Điều Phối Lịch Live 26/11. Ca về `cancelled` (cột/CHECK có từ 0014, 0185/0220
 * đã dùng): dòng kế hoạch + target giữ nguyên, lượt báo rảnh giữ lại (mở lại thì còn), vẽ gạch ngang như ca đã chốt bị huỷ, và "Chốt lại"
 * ở Kế Hoạch Tháng KHÔNG tự mở lại (0185 "giữ huỷ"). Không cần migration.
 */
export async function cancelOpenSlot(id: string): Promise<void> {
  const { data, error } = await supabase.from("shift_slots").update({ status: "cancelled" }).eq("id", id).eq("status", "open").is("session_id", null).select("id");
  if (error) throw error;
  assertAffected(data, "huỷ ca mở");
}

/** Mở lại ca mở đã huỷ ở Điều Phối (về `open`, giữ lượt báo rảnh). Đã có ca sống/ca mở cùng khung ⇒ chỉ mục tự nhiên (0088) báo trùng. */
export async function reopenCancelledSlot(id: string): Promise<ShiftSlot> {
  const { data, error } = await supabase.from("shift_slots").update({ status: "open" }).eq("id", id).eq("status", "cancelled").is("session_id", null).select();
  if (isDuplicateSlotError(error)) throw new Error("Khung giờ này đã có ca khác (đang sống hoặc đang mở) — không mở lại ca huỷ được.");
  if (error) throw error;
  assertAffected(data, "mở lại ca mở đã huỷ");
  return fromDb((data as DbShiftSlot[])[0]);
}

/** Dời ngày/giờ một ca CÒN MỞ (chưa chốt người) — Điều Phối Lịch Live. Ca đã chốt thì dời qua RPC roster_move_session (có lý do). */
export async function updateOpenSlotTime(id: string, v: { date: string; startTime: string; endTime: string }): Promise<ShiftSlot> {
  const { data, error } = await supabase
    .from("shift_slots")
    .update({ date: v.date, start_time: v.startTime, end_time: v.endTime })
    .eq("id", id)
    .eq("status", "open")
    .is("session_id", null)
    .select();
  if (isDuplicateSlotError(error)) throw new Error(`Brand này đã có ca ${v.startTime}-${v.endTime} ngày ${v.date} rồi (chưa huỷ).`);
  if (error) throw error;
  assertAffected(data, "dời giờ ca chờ đăng ký");
  return fromDb((data as DbShiftSlot[])[0]);
}
