import type express from "express";
import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildSheetRows, vnToday, type FeedLate, type FeedReport, type FeedSegment, type FeedSession, type FeedTalent } from "../lib/shiftLog/sheetRows.js";

export * from "../lib/shiftLog/sheetRows.js";

// Bản sao Working File trên Google Sheet (01/12/2026) — lưới an toàn 1–2 tháng đầu: app lỗi thì team gõ tiếp ở sheet, cần tra nhanh
// thì mở sheet. Chỉ MỘT CHIỀU app → sheet; sheet tự KÉO (Apps Script `scripts/sheets/WorkingFileSync.gs`, trigger 15 phút + menu),
// app không đẩy, không giữ khoá Google nào.
//
// EGRESS (Supabase Free 5 GB là rủi ro số 1, xem WORKSPACE §5.3): đo trên DB thật 01/12 —
//   • mỗi lượt hỏi = 1 lần gọi `sessions_change_stamp()` (~0,2 KB). Dấu không đổi ⇒ dừng, không đọc bảng nào.
//   • đổi ⇒ chỉ đọc id các ca / report có updated_at mới hơn mốc lần trước, rồi đọc ĐÚNG các ca đó (~0,7 KB/ca kèm report).
//   • "Đồng bộ lại cả tháng" = cả tháng ca đã diễn ra (~500 ca ≈ 0,3 MB thô + report ≈ 0,2 MB) — chỉ khi người bấm.
//   KHÔNG đọc ca tương lai (lịch T12 đã lên sẵn ~420 ca): chỉ tới hết hôm nay.
//
// Quyền: mã bí mật `SHEET_FEED_TOKEN` (env Vercel) gửi trong header Authorization. Trả đúng các cột Working File cần — không
// lương, rate, target. Lộ mã ⇒ đổi env trên Vercel + dán mã mới vào Apps Script.
//
// Dựng dòng + giờ công: lib/shiftLog/sheetRows.ts (dùng chung với màn "Lịch sử ca"). api/index.ts chạy ESM không qua bundler (tests/serverImports.test.ts).

/** Cửa sổ tối đa một lần gọi — chặn lỡ tay kéo cả năm (egress). */
export const MAX_RANGE_DAYS = 62;
const ID_CHUNK = 150; // id uuid trong `in.(...)` — giữ URL dưới ~6 KB

/** Dấu 0214 có 6 phần cách "|": [0] ca, [1] report, [2] đoạn giờ, [3] mốc đổi người, [4] phát hành, [5] snapshot. */
export function stampParts(stamp: string | undefined | null): string[] {
  return (stamp ?? "").split("|");
}

export interface FeedRequest {
  mode: "delta" | "full";
  stamp?: string;
  since?: string;
  from: string;
  to?: string;
  /** Id các ca sheet đang ghi là "đổi người giữa ca". Chỉ dùng khi bảng đoạn giờ đổi: đoạn bị XOÁ thì ca đó không còn trong
   *  session_staff_segments nữa, server không tự biết phải viết lại tên — sheet nhắc. */
  ids?: string[];
  /** Số ca trong cửa sổ lần trước server trả. Khác số hiện tại ⇒ gửi kèm danh sách id cửa sổ để sheet đánh dấu ca đã xoá.
   *  KHÔNG dùng số dòng trong dấu 0214: số đó đổi mỗi lần trainer thêm ca TƯƠNG LAI (ngoài cửa sổ) ⇒ tải id thừa ~25 KB/lần. */
  windowCount?: number;
}

export interface FeedPlan {
  /** Dấu không đổi ⇒ trả "unchanged" luôn, không đọc bảng nào. */
  unchanged: boolean;
  full: boolean;
  needSegmentSessions: boolean;
}

/** Quyết định phải đọc gì — tách riêng để test được mà không cần DB. */
export function planFeed(req: FeedRequest, newStamp: string): FeedPlan {
  const full = req.mode === "full" || !req.since || !req.stamp;
  if (full) return { unchanged: false, full: true, needSegmentSessions: false };
  const oldP = stampParts(req.stamp);
  const newP = stampParts(newStamp);
  if (req.stamp === newStamp) return { unchanged: true, full: false, needSegmentSessions: false };
  return { unchanged: false, full: false, needSegmentSessions: oldP[2] !== newP[2] || oldP[3] !== newP[3] };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;

/** Kiểm + kẹp yêu cầu: `to` không quá hôm nay (VN), cửa sổ ≤ MAX_RANGE_DAYS. Lỗi ⇒ trả chuỗi lỗi. */
export function normalizeRequest(body: unknown, nowMs: number): FeedRequest | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const mode = b.mode === "full" ? "full" : "delta";
  const from = typeof b.from === "string" ? b.from : "";
  if (!DAY_RE.test(from)) return "from phải dạng YYYY-MM-DD";
  const today = vnToday(nowMs);
  let to = typeof b.to === "string" && DAY_RE.test(b.to) ? b.to : today;
  if (to > today) to = today;
  if (from > to) return "from sau to";
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days > MAX_RANGE_DAYS) return `cửa sổ tối đa ${MAX_RANGE_DAYS} ngày`;
  const since = typeof b.since === "string" && !Number.isNaN(Date.parse(b.since)) ? b.since : undefined;
  const stamp = typeof b.stamp === "string" && b.stamp.length < 600 ? b.stamp : undefined;
  const windowCount = typeof b.windowCount === "number" && Number.isFinite(b.windowCount) ? b.windowCount : undefined;
  const ids = Array.isArray(b.ids) ? (b.ids.filter((x) => typeof x === "string" && UUID_RE.test(x)) as string[]).slice(0, 2000) : undefined;
  return { mode, from, to, since, stamp, ids, windowCount };
}

const SESSION_COLS =
  "id,date,start_time,end_time,status,platform,brand_name,host_id,host_name,co_host_id,co_host_name,actual_gmv,total_orders,total_views,avg_watch_time_seconds,impressions,product_clicks,actual_start_at,actual_end_at,data_source,cancel_reason,excluded_from_reports,live_room_ids,tiktok_room_id,is_backfill,live_duration_minutes,updated_at";
const REPORT_COLS =
  "session_id,restart_count,cross_live,host_late,late_minutes,early_leave_minutes,ot_minutes,status_note,gmv_total,dashboard_link_1,dashboard_link_2,atc_count";

const chunks = <T>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** Mã trong env sau khi bỏ khoảng trắng + ngoặc bao ngoài. */
export const cleanToken = (v: string | undefined) => (v ?? "").trim().replace(/^["']+|["']+$/g, "").trim();

/** So mã bí mật không lộ thời gian. Chưa cấu hình env ⇒ luôn từ chối. */
export function tokenOk(header: string | undefined, rawExpected: string | undefined): boolean {
  // Dán mã vào Vercel hay dính khoảng trắng / xuống dòng / ngoặc kép (02/12: 401 dù đã đặt biến) ⇒ bỏ trước khi so.
  const expected = cleanToken(rawExpected);
  if (!expected || expected.length < 20) return false;
  const got = (header ?? "").replace(/^Bearer\s+/i, "").trim();
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function registerSheetFeedRoutes(
  app: express.Express,
  deps: { supabaseAdmin: SupabaseClient | null; rateLimit: (windowMs: number, max: number) => express.RequestHandler }
) {
  const { supabaseAdmin: db, rateLimit } = deps;

  app.post("/api/sheet-feed", rateLimit(60_000, 20), async (req, res) => {
    if (!tokenOk(req.headers.authorization, process.env.SHEET_FEED_TOKEN)) return res.status(401).json({ error: "Sai hoặc thiếu mã đồng bộ" });
    if (!db) return res.status(503).json({ error: "Server chưa cấu hình Supabase" });
    const now = Date.now();
    const parsed = normalizeRequest(req.body, now);
    if (typeof parsed === "string") return res.status(400).json({ error: parsed });
    const { from, to } = parsed as Required<Pick<FeedRequest, "from" | "to">> & FeedRequest;

    try {
      const st = await db.rpc("sessions_change_stamp");
      if (st.error) throw new Error(st.error.message);
      const stamp = String(st.data ?? "");
      const plan = planFeed(parsed, stamp);
      // `now` trả về làm mốc lần sau; lùi 2 phút cho giao dịch commit trễ (giống delta của app, 0214).
      const nextSince = new Date(now - 2 * 60_000).toISOString();
      if (plan.unchanged) return res.json({ unchanged: true, stamp, since: nextSince, from, to, windowCount: parsed.windowCount });

      let sessions: FeedSession[] = [];
      let windowIds: string[] | undefined;
      let windowCount: number | undefined;
      if (plan.full) {
        const r = await db.from("live_sessions").select(SESSION_COLS).gte("date", from).lte("date", to).limit(5000);
        if (r.error) throw new Error(r.error.message);
        sessions = (r.data ?? []) as unknown as FeedSession[];
        windowCount = sessions.length;
      } else {
        const since = new Date(Date.parse(parsed.since!) - 2 * 60_000).toISOString();
        const ids = new Set<string>(plan.needSegmentSessions ? (parsed.ids ?? []) : []);
        const [ch, rp, wc, sg] = await Promise.all([
          db.from("live_sessions").select("id").gt("updated_at", since).gte("date", from).lte("date", to).limit(5000),
          db.from("live_session_reports").select("session_id").gt("updated_at", since).limit(5000),
          // Chỉ đếm (head: không trả dòng nào) — số ca cửa sổ đổi mới tải danh sách id.
          db.from("live_sessions").select("id", { count: "exact", head: true }).gte("date", from).lte("date", to),
          plan.needSegmentSessions ? db.from("session_staff_segments").select("session_id").limit(5000) : Promise.resolve(null)
        ]);
        for (const q of [ch, rp, wc, sg]) if (q?.error) throw new Error(q.error.message);
        windowCount = wc.count ?? undefined;
        if (windowCount !== parsed.windowCount) {
          const wi = await db.from("live_sessions").select("id").gte("date", from).lte("date", to).limit(5000);
          if (wi.error) throw new Error(wi.error.message);
          windowIds = ((wi.data ?? []) as { id: string }[]).map((r) => r.id);
        }
        for (const r of (ch.data ?? []) as { id: string }[]) ids.add(r.id);
        for (const r of (rp.data ?? []) as { session_id: string }[]) ids.add(r.session_id);
        for (const r of (sg?.data ?? []) as { session_id: string }[]) ids.add(r.session_id);
        for (const part of chunks([...ids], ID_CHUNK)) {
          const r = await db.from("live_sessions").select(SESSION_COLS).in("id", part).gte("date", from).lte("date", to);
          if (r.error) throw new Error(r.error.message);
          sessions.push(...((r.data ?? []) as unknown as FeedSession[]));
        }
      }

      const sids = sessions.map((s) => s.id);
      const reports: FeedReport[] = [];
      const segs: FeedSegment[] = [];
      for (const part of chunks(sids, ID_CHUNK)) {
        const [r, g] = await Promise.all([
          db.from("live_session_reports").select(REPORT_COLS).in("session_id", part),
          db.from("session_staff_segments").select("session_id,talent_id,role,from_min,to_min").in("session_id", part)
        ]);
        if (r.error) throw new Error(r.error.message);
        reports.push(...((r.data ?? []) as unknown as FeedReport[]));
        // Bảng đoạn giờ chưa có (DB cũ) ⇒ coi như không đổi người, không làm hỏng cả lượt.
        if (!g.error) segs.push(...((g.data ?? []) as unknown as FeedSegment[]));
      }
      // Trễ thật: giờ room bật (0213) + lý do (0249). Bảng chưa có / lỗi ⇒ bỏ qua, cột Trễ như cũ.
      const lates = new Map<string, FeedLate>();
      const byId = new Map(sessions.map((x) => [x.id, x]));
      for (const part of chunks(sids, ID_CHUNK)) {
        const [tc, lr] = await Promise.all([
          db.from("session_time_checks").select("session_id,prev_session_id,start_at,file_late_minutes").in("session_id", part),
          db.from("session_late_reasons").select("session_id,reasons").in("session_id", part)
        ]);
        if (!tc.error)
          for (const c of (tc.data ?? []) as { session_id: string; prev_session_id: string | null; start_at: string; file_late_minutes: number | null }[]) {
            const ss = byId.get(c.session_id);
            const plan = ss ? Date.parse(`${ss.date}T${ss.start_time.slice(0, 5)}:00+07:00`) : NaN;
            const push = c.prev_session_id && !Number.isNaN(plan) ? Math.round((Date.parse(c.start_at) - plan) / 60000) : null;
            lates.set(c.session_id, { fileLateMinutes: c.file_late_minutes, inheritedPush: push, reasons: [] });
          }
        if (!lr.error)
          for (const r of (lr.data ?? []) as { session_id: string; reasons: string[] }[]) {
            const cur = lates.get(r.session_id) ?? { fileLateMinutes: null, inheritedPush: null, reasons: [] };
            lates.set(r.session_id, { ...cur, reasons: r.reasons });
          }
      }
      const talentIds = [...new Set([...sessions.flatMap((s) => [s.host_id, s.co_host_id]), ...segs.map((g) => g.talent_id)].filter(Boolean) as string[])];
      const talents: FeedTalent[] = [];
      for (const part of chunks(talentIds, ID_CHUNK)) {
        const t = await db.from("talents").select("id,name,nickname").in("id", part);
        if (t.error) throw new Error(t.error.message);
        talents.push(...((t.data ?? []) as FeedTalent[]));
      }

      res.setHeader("Cache-Control", "no-store");
      res.json({ unchanged: false, full: plan.full, stamp, since: nextSince, from, to, rows: buildSheetRows(sessions, reports, segs, talents, lates), windowIds, windowCount });
    } catch (e) {
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });
}
