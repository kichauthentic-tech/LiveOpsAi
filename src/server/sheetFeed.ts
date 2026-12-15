import type express from "express";
import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { nightMinutesOfShift, nightOtApplies } from "../lib/nightOt.js";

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
// File tự chứa như calendarFeed.ts: api/index.ts chạy ESM không qua bundler (tests/serverImports.test.ts).

const VN_OFFSET_MIN = 7 * 60;
/** Cửa sổ tối đa một lần gọi — chặn lỡ tay kéo cả năm (egress). */
export const MAX_RANGE_DAYS = 62;
const ID_CHUNK = 150; // id uuid trong `in.(...)` — giữ URL dưới ~6 KB

export interface FeedSession {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: string;
  platform: string | null;
  brand_name: string | null;
  host_id: string | null;
  host_name: string | null;
  co_host_id: string | null;
  co_host_name: string | null;
  actual_gmv: number | null;
  total_orders: number | null;
  total_views: number | null;
  avg_watch_time_seconds: number | null;
  impressions: number | null;
  product_clicks: number | null;
  actual_start_at: string | null;
  actual_end_at: string | null;
  data_source: string | null;
  cancel_reason: string | null;
  excluded_from_reports: boolean | null;
  live_room_ids: string[] | null;
  tiktok_room_id: string | null;
  is_backfill: boolean | null;
  live_duration_minutes: number | null;
  updated_at: string;
}

export interface FeedReport {
  session_id: string;
  restart_count: number | null;
  cross_live: boolean | null;
  host_late: boolean | null;
  late_minutes: number | null;
  early_leave_minutes: number | null;
  ot_minutes: number | null;
  status_note: string | null;
  gmv_total: number | null;
  dashboard_link_1: string | null;
  dashboard_link_2: string | null;
  atc_count: number | null;
}

export interface FeedSegment {
  session_id: string;
  talent_id: string;
  role: "host" | "co_host";
  from_min: number;
  to_min: number;
}

export interface FeedTalent {
  id: string;
  name: string | null;
  nickname: string | null;
}

/** Một dòng Working File. Tỷ lệ là PHÂN SỐ (0.0265 = 2,65%) — sheet tự định dạng %. null = để trống ô. */
export interface SheetRow {
  id: string;
  /** "VERA|TikTok" — Apps Script đổi ra tên tab. */
  tabKey: string;
  brand: string;
  platform: string;
  date: string; // YYYY-MM-DD (ngày của ca theo lịch, ca qua đêm giữ ngày bắt đầu)
  start: string; // HH:mm — giờ live thực nếu có, không thì giờ lịch
  end: string;
  /** Giờ LỊCH của ca — giờ công tính theo lịch (pnl.ts), tab Chấm công hiện giờ này. */
  planStart: string;
  planEnd: string;
  host: string;
  tro: string;
  /** Có đổi người giữa ca — Apps Script gửi lại id này khi bảng đoạn giờ đổi. */
  segmented: boolean;
  gmvLive: number | null;
  gmv: number | null;
  views: number | null;
  impressions: number | null;
  err: number | null;
  ctrLive: number | null;
  ctor: number | null;
  aov: number | null;
  avgView: number | null;
  atc: number | null;
  gpm: number | null;
  restart: boolean;
  crossLive: boolean;
  late: string;
  statusLive: string;
  link1: string;
  link2: string;
  source: string;
  state: "active" | "cancelled" | "excluded";
  /** Giờ công từng người (tab Chấm công). Rỗng = ca không tính công (huỷ / chưa diễn ra / nạp bù / chưa có bằng chứng live). */
  pay: PayLine[];
}

/** Một dòng công: một người × một vai × một ca — đúng luật `computeSessionPnl().payouts` (src/lib/pnl.ts). */
export interface PayLine {
  pid: string; // talent id — gom người, không gom theo tên (hai người "Thảo")
  name: string; // tên gọi
  fullName: string;
  role: "host" | "co_host";
  /** Phút công = phút theo lịch/đoạn + OT − kết thúc sớm − trễ (OT/sớm/trễ chỉ gắn người đứng tới cuối ca của vai). */
  minutes: number;
  baseMinutes: number;
  otMinutes: number;
  earlyMinutes: number;
  lateMinutes: number;
  /** Phút rơi vào khung OT đêm của vai (lib/nightOt.ts: host sau 00:00, trợ sau 23:00), chỉ ca từ NIGHT_OT_FROM_DATE.
   *  Sheet chỉ ghi GIỜ — không có rate/% (file gửi cho talent). */
  nightMinutes: number;
}

/** Giờ:phút theo giờ Việt Nam của một mốc timestamptz. */
export const vnClock = (iso: string) => {
  const d = new Date(Date.parse(iso) + VN_OFFSET_MIN * 60_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};
/** YYYY-MM-DD hôm nay theo giờ Việt Nam. */
export const vnToday = (nowMs: number) => new Date(nowMs + VN_OFFSET_MIN * 60_000).toISOString().slice(0, 10);

const durLabel = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h > 0 ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m}p`;
};

const nameOf = (t: FeedTalent | undefined, fallback: string | null) => {
  const nick = t?.nickname?.trim();
  if (nick) return nick;
  const full = (t?.name ?? fallback ?? "").trim();
  return full.split(/\s+/).slice(-2).join(" ");
};

/** Tên ô Host/Trợ: không đổi người ⇒ tên ngắn; có đoạn ⇒ "Trang (2h) → Nhật (1h)" như cách team ghi tay. */
function roleCell(s: FeedSession, role: "host" | "co_host", segs: FeedSegment[], talents: Map<string, FeedTalent>): { text: string; segmented: boolean } {
  const own = segs.filter((g) => g.session_id === s.id && g.role === role).sort((a, b) => a.from_min - b.from_min);
  // Ca đổi người ở VAI KIA thì vai này cũng có đoạn (1 người cả ca) ⇒ chỉ ghi tên, không "(3h)".
  if (own.length > 0 && new Set(own.map((g) => g.talent_id)).size === 1) return { text: nameOf(talents.get(own[0].talent_id), null), segmented: false };
  if (own.length > 0) {
    return { text: own.map((g) => `${nameOf(talents.get(g.talent_id), null)} (${durLabel(g.to_min - g.from_min)})`).join(" → "), segmented: true };
  }
  const id = role === "host" ? s.host_id : s.co_host_id;
  const fallback = role === "host" ? s.host_name : s.co_host_name;
  if (!id && !fallback?.trim()) return { text: role === "co_host" ? "No Assistant" : "", segmented: false };
  return { text: nameOf(id ? talents.get(id) : undefined, fallback), segmented: false };
}

const pos = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);
const ratio = (a: number | null | undefined, b: number | null | undefined) => {
  const x = pos(b);
  return x && typeof a === "number" && Number.isFinite(a) ? a / x : null;
};

const SOURCE_LABEL: Record<string, string> = {
  tiktok_reconciled: "Đã đối soát",
  live_snapshot: "Giao ca",
  handover_typed: "Giao ca",
  manual: "Nhập tay trên app"
};

const tiktokLink = (roomId: string) => `https://shop.tiktok.com/workbench/live/overview?room_id=${roomId}&region=VN`;

const clockMin = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
};
/** Phút của ca theo LỊCH (giờ tính lương dựa trên lịch, không dựa giờ live thật — luật đã chốt ở pnl.ts). */
export const planMinutes = (s: Pick<FeedSession, "start_time" | "end_time">) => {
  const d = clockMin(s.end_time) - clockMin(s.start_time);
  return d < 0 ? d + 1440 : d;
};

/** Ca có được tính công không — chép `isPnlSession(s, {includeBackfill:false})` + `hasLiveEvidence` (sessionStatus.ts). */
export function isPayable(s: FeedSession, report: FeedReport | undefined): boolean {
  if (s.status !== "Completed" || s.is_backfill) return false;
  if (s.platform === "Website") return true; // sàn chỉ lịch: qua giờ là đã diễn ra
  return pos(s.actual_gmv) !== null || pos(s.total_orders) !== null || pos(s.total_views) !== null || !!report || pos(s.live_duration_minutes) !== null;
}

/** Công từng người của một ca — CHÉP luật `computeSessionPnl` (pnl.ts): không đổi người ⇒ host + trợ cùng giờ lịch + OT − sớm − trễ;
 *  đổi người ⇒ mỗi người theo đoạn giờ của mình, OT/sớm/trễ gắn người đứng tới cuối ca của vai đó. Đổi luật ở pnl.ts thì đổi ở đây. */
export function payLines(s: FeedSession, report: FeedReport | undefined, segs: FeedSegment[], talents: Map<string, FeedTalent>): PayLine[] {
  if (!isPayable(s, report)) return [];
  const dur = planMinutes(s);
  const ot = report?.ot_minutes ?? 0;
  const early = report?.early_leave_minutes ?? 0;
  const late = report?.late_minutes ?? 0;
  const adj = ot - early - late;
  const own = segs.filter((g) => g.session_id === s.id);
  const out: PayLine[] = [];
  // OT đêm: chép pnl.ts — khoảng làm thật của ca = [trễ, hết ca + OT − off sớm] tính từ giờ bắt đầu theo lịch.
  const workFrom = late;
  const workTo = dur + ot - early;
  const startClock = s.start_time.slice(0, 5);
  const nightOn = nightOtApplies(s.date);
  const night = (role: PayLine["role"], from: number, to: number) => (nightOn ? nightMinutesOfShift(role, startClock, from, to) : 0);
  const line = (pid: string, role: PayLine["role"], base: number, atEnd: boolean, fallback: string | null, nightMin: number): PayLine => ({
    pid,
    name: nameOf(talents.get(pid), fallback),
    fullName: (talents.get(pid)?.name ?? fallback ?? "").trim(),
    role,
    minutes: Math.max(0, base + (atEnd ? adj : 0)),
    baseMinutes: base,
    otMinutes: atEnd ? ot : 0,
    earlyMinutes: atEnd ? early : 0,
    lateMinutes: atEnd ? late : 0,
    nightMinutes: nightMin
  });
  for (const role of ["host", "co_host"] as const) {
    const roleSegs = own.filter((g) => g.role === role);
    if (roleSegs.length === 0) {
      const id = role === "host" ? s.host_id : s.co_host_id;
      if (id && dur > 0) out.push(line(id, role, dur, true, role === "host" ? s.host_name : s.co_host_name, night(role, workFrom, workTo)));
      continue;
    }
    const byPerson = new Map<string, { minutes: number; atEnd: boolean; night: number }>();
    for (const g of roleSegs) {
      const cur = byPerson.get(g.talent_id) ?? { minutes: 0, atEnd: false, night: 0 };
      cur.minutes += g.to_min - g.from_min;
      // Đoạn đầu ca lùi theo trễ, đoạn cuối ca kéo theo OT − off sớm (như pnl.ts).
      cur.night += night(role, g.from_min <= 0 ? workFrom : g.from_min, g.to_min >= dur ? workTo : g.to_min);
      if (g.to_min >= dur) cur.atEnd = true;
      byPerson.set(g.talent_id, cur);
    }
    for (const [pid, v] of byPerson) out.push(line(pid, role, v.minutes, v.atEnd, null, v.night));
  }
  return out;
}

/** Trễ theo giờ room bật thật (session_time_checks, 0213) + lý do người giao ca chọn (session_late_reasons, 0249). */
export interface FeedLate {
  fileLateMinutes: number | null;
  /** Ca nối sau: giờ bắt đầu thật so với lịch (phút), chỉ có khi có ca trước. */
  inheritedPush: number | null;
  reasons: string[];
}
const LATE_TOLERANCE = 5;
const REASON_TEXT: Record<string, string> = { host: "Host", tro: "Trợ", other: "Không do host/trợ" };

/** Chữ cột Trễ: khai tay (trừ công) > room bật trễ thật > lùi do ca trước; kèm "do ai". Dưới 5' bỏ qua như app. */
export function lateCell(report: FeedReport | undefined, late: FeedLate | undefined): string {
  const manual = pos(report?.late_minutes);
  const file = late?.fileLateMinutes && late.fileLateMinutes > LATE_TOLERANCE ? late.fileLateMinutes : 0;
  let text = "";
  if (manual) text = `Trễ ${durLabel(manual)}`;
  else if (file) text = `Trễ ${durLabel(file)}`;
  else if (late?.inheritedPush && late.inheritedPush > LATE_TOLERANCE) return `Lùi ${durLabel(late.inheritedPush)} do ca trước`;
  else if (report?.host_late) return "Có";
  if (text && late?.reasons.length) text += ` · ${late.reasons.map((r) => REASON_TEXT[r] ?? r).join(" + ")}`;
  return text;
}

export function toSheetRow(s: FeedSession, report: FeedReport | undefined, segs: FeedSegment[], talents: Map<string, FeedTalent>, lateInfo?: FeedLate): SheetRow {
  const platform = s.platform || "TikTok";
  const brand = (s.brand_name || "").trim();
  const host = roleCell(s, "host", segs, talents);
  const tro = roleCell(s, "co_host", segs, talents);
  const happened = s.status === "Completed" || s.status === "Live Now";
  const gmvLive = happened || pos(s.actual_gmv) ? (s.actual_gmv ?? null) : null;
  const views = pos(s.total_views);
  const impressions = pos(s.impressions);
  const clicks = pos(s.product_clicks);
  const orders = pos(s.total_orders);

  // Link phòng: TikTok có room id thật; Shopee trong app chỉ có mã tự sinh "SHP-…" (Live List không có id phiên) ⇒ không dựng
  // được link Shopee — dùng link dashboard người khai lúc giao ca nếu có.
  const rooms = [...(s.live_room_ids ?? []), ...(s.tiktok_room_id ? [s.tiktok_room_id] : [])].filter((r, i, a) => /^\d{10,}$/.test(r) && a.indexOf(r) === i);
  const links = platform === "TikTok" ? rooms.map(tiktokLink) : [];
  const link1 = report?.dashboard_link_1?.trim() || links[0] || "";
  const link2 = report?.dashboard_link_2?.trim() || links[1] || "";

  const notes: string[] = [];
  let state: SheetRow["state"] = "active";
  if (s.status === "Cancelled") {
    state = "cancelled";
    notes.push(`HUỶ${s.cancel_reason?.trim() ? `: ${s.cancel_reason.trim()}` : ""}`);
  } else if (s.excluded_from_reports) {
    state = "excluded";
    notes.push("LOẠI KHỎI BÁO CÁO");
  }
  // RESTART gộp vào ghi chú (T11: 22% ca TikTok có restart) — bỏ cột riêng cho gọn; tab bản sao file cũ vẫn có cột RESTART.
  if (pos(report?.restart_count)) notes.push(`Restart ${report!.restart_count} lần`);
  if (pos(report?.early_leave_minutes)) notes.push(`Kết thúc sớm ${durLabel(report!.early_leave_minutes!)}`);
  if (report?.status_note?.trim()) notes.push(report.status_note.trim());

  const late = lateCell(report, lateInfo);

  let source = SOURCE_LABEL[s.data_source ?? ""] ?? "";
  if (!happened && state === "active") source = "Chưa live";
  else if (s.data_source === "manual" && !pos(s.actual_gmv)) source = "Chưa có số";

  return {
    id: s.id,
    tabKey: `${brand}|${platform}`,
    brand,
    platform,
    date: s.date,
    start: s.actual_start_at ? vnClock(s.actual_start_at) : s.start_time.slice(0, 5),
    end: s.actual_end_at ? vnClock(s.actual_end_at) : s.end_time.slice(0, 5),
    planStart: s.start_time.slice(0, 5),
    planEnd: s.end_time.slice(0, 5),
    host: host.text,
    tro: tro.text,
    segmented: host.segmented || tro.segmented,
    gmvLive,
    gmv: pos(report?.gmv_total),
    views,
    impressions,
    // ERR = Views / Impressions; LIVE CTR = click sản phẩm / Views; CTOR = đơn / click (reference_tiktok_clp_metrics) — tính lại
    // từ số đếm của RIÊNG ca, không lấy tỷ lệ cộng dồn của room.
    err: ratio(views, impressions),
    ctrLive: ratio(clicks, views),
    ctor: ratio(orders, clicks),
    aov: ratio(s.actual_gmv, orders),
    avgView: pos(s.avg_watch_time_seconds),
    atc: pos(report?.atc_count),
    // Shopee GPM = GMV trên 1.000 Views (metricGlossary). Ca Shopee thường không có Views ⇒ trống.
    gpm: platform === "Shopee" && views ? (s.actual_gmv ?? 0) / (views / 1000) : null,
    restart: (report?.restart_count ?? 0) > 0,
    crossLive: !!report?.cross_live,
    late,
    statusLive: notes.join(" · "),
    link1,
    link2,
    source,
    state,
    pay: payLines(s, report, segs, talents)
  };
}

export function buildSheetRows(sessions: FeedSession[], reports: FeedReport[], segs: FeedSegment[], talents: FeedTalent[], lates?: Map<string, FeedLate>): SheetRow[] {
  const rep = new Map(reports.map((r) => [r.session_id, r]));
  const tal = new Map(talents.map((t) => [t.id, t]));
  return sessions
    .map((s) => toSheetRow(s, rep.get(s.id), segs, tal, lates?.get(s.id)))
    .sort((a, b) => a.tabKey.localeCompare(b.tabKey) || a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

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
