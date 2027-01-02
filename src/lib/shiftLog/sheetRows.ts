import { nightMinutesOfShift, nightOtApplies } from "../nightOt.js";
import { payBoundary, payMinutes } from "../payRounding.js";

// Một dòng sổ ca (Google Sheet "REPORT_Tracking" + màn "Lịch sử ca" của app talent) và giờ công từng người. Tách khỏi
// server/sheetFeed.ts 23/12 để màn trong app và sheet ra CÙNG số từ cùng một hàm. Không import gì nặng: file này nằm trong
// bundle API trên Vercel (ESM, import phải có đuôi .js — tests/serverImports.test.ts).

const VN_OFFSET_MIN = 7 * 60;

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
  // Làm tròn như pnl.ts (lib/payRounding.ts).
  const ot = payMinutes(s.date, report?.ot_minutes);
  const early = payMinutes(s.date, report?.early_leave_minutes);
  const late = payMinutes(s.date, report?.late_minutes);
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
      const from = payBoundary(s.date, g.from_min, dur);
      const to = payBoundary(s.date, g.to_min, dur);
      cur.minutes += to - from;
      // Đoạn đầu ca lùi theo trễ, đoạn cuối ca kéo theo OT − off sớm (như pnl.ts).
      cur.night += night(role, from <= 0 ? workFrom : from, to >= dur ? workTo : to);
      if (to >= dur) cur.atEnd = true;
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
  else if (s.data_source === "manual" && !pos(s.actual_gmv)) source = "Chưa có số liệu";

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
