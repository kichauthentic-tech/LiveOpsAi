import type { LiveSession, Talent } from "../../types";
import { hasLiveEvidence } from "../sessionStatus";
import type { SessionTimeCheck } from "../shiftTime";
import { isMine } from "../talent/myShifts";
import { isScheduleOnly } from "../reportPlatform";
import { payLines, toSheetRow, type FeedLate, type FeedReport, type FeedSegment, type FeedSession, type FeedTalent, type SheetRow } from "./sheetRows";

// Màn "Lịch sử ca" của app talent (23/12, host/trợ xin): cùng dòng, cùng cột với Google Sheet REPORT_Tracking. Mọi con số đi qua
// toSheetRow / payLines (sheetRows.ts) — chỗ này chỉ đổi LiveSession về dạng dòng DB mà hai hàm đó đọc.

export interface HistoryRow extends SheetRow {
  session: LiveSession;
  mine: boolean;
  /** Giờ live thật (phút) theo cột Bắt đầu – Kết thúc. */
  liveMinutes: number;
  gmvPerHour: number | null;
  /** Ca của tôi, đã có số liệu ⇒ được nhập Ads cost (cùng luật với RPC 0262). */
  canEnterAds: boolean;
}

const n = (x: number | undefined) => x ?? null;

export function feedSession(s: LiveSession): FeedSession {
  return {
    id: s.id, date: s.date, start_time: s.startTime, end_time: s.endTime, status: s.status, platform: s.platform, brand_name: s.brandName,
    host_id: s.hostId || null, host_name: s.hostName ?? null, co_host_id: s.coHostId ?? null, co_host_name: s.coHostName ?? null,
    actual_gmv: n(s.actualGmv), total_orders: n(s.totalOrders), total_views: n(s.totalViews), avg_watch_time_seconds: n(s.avgWatchTimeSeconds),
    impressions: n(s.impressions), product_clicks: n(s.productClicks), actual_start_at: s.actualStartAt ?? null, actual_end_at: s.actualEndAt ?? null,
    data_source: s.dataSource ?? null, cancel_reason: s.cancelReason ?? null, excluded_from_reports: s.excludedFromReports ?? false,
    live_room_ids: s.liveRoomIds ?? null, tiktok_room_id: s.tiktokRoomId ?? null, is_backfill: s.isBackfill ?? false,
    live_duration_minutes: n(s.liveDurationMinutes), updated_at: ""
  };
}

export function feedReport(s: LiveSession): FeedReport | undefined {
  const r = s.report;
  if (!r) return undefined;
  return {
    session_id: s.id, restart_count: r.restartCount, cross_live: r.crossLive, host_late: r.hostLate, late_minutes: r.lateMinutes,
    early_leave_minutes: r.earlyLeaveMinutes, ot_minutes: r.otMinutes, status_note: r.statusNote, gmv_total: n(r.gmvTotal),
    dashboard_link_1: r.dashboardLink1 ?? null, dashboard_link_2: r.dashboardLink2 ?? null, atc_count: n(r.atcCount)
  };
}

export const feedSegments = (s: LiveSession): FeedSegment[] =>
  (s.staffSegments ?? []).map((g) => ({ session_id: s.id, talent_id: g.talentId, role: g.role, from_min: g.fromMin, to_min: g.toMin }));

export function talentMap(talents: Talent[]): Map<string, FeedTalent> {
  return new Map(talents.map((t) => [t.id, { id: t.id, name: t.name, nickname: t.nickname ?? null }]));
}

/** Trễ thật của các ca đọc được (RLS: talent chỉ thấy ca của mình) — cùng phép tính với server/sheetFeed.ts. */
export function lateMap(sessions: LiveSession[], checks: SessionTimeCheck[], reasons: ReadonlyMap<string, { reasons: string[] }> | null): Map<string, FeedLate> {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const out = new Map<string, FeedLate>();
  for (const c of checks) {
    const s = byId.get(c.sessionId);
    if (!s) continue;
    const plan = Date.parse(`${s.date}T${s.startTime.slice(0, 5)}:00+07:00`);
    out.set(c.sessionId, {
      fileLateMinutes: c.fileLateMinutes ?? null,
      inheritedPush: c.prevSessionId ? Math.round((Date.parse(c.startAt) - plan) / 60_000) : null,
      reasons: reasons?.get(c.sessionId)?.reasons ?? []
    });
  }
  return out;
}

const clock = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Kênh = brand × sàn. */
export const channelKey = (s: Pick<LiveSession, "brandId" | "platform">) => `${s.brandId}|${s.platform || "TikTok"}`;

/** Ca đã diễn ra (hoặc đã huỷ) tới hôm nay của một tháng, mới nhất trên cùng. channel = null ⇒ ca của tôi ở mọi kênh. */
export function historyRows(o: {
  sessions: LiveSession[];
  month: string;
  channel: string | null;
  today: string;
  myTalentId: string | undefined;
  talents: Map<string, FeedTalent>;
  lates?: Map<string, FeedLate>;
}): HistoryRow[] {
  return o.sessions
    .filter((s) => s.date.startsWith(o.month) && s.date <= o.today && s.status !== "Upcoming")
    .filter((s) => (o.channel === null ? isMine(s, o.myTalentId) : channelKey(s) === o.channel))
    .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime))
    .map((s) => {
      const row = toSheetRow(feedSession(s), feedReport(s), feedSegments(s), o.talents, o.lates?.get(s.id));
      const liveMinutes = (clock(row.end) - clock(row.start) + 1440) % 1440;
      const mine = isMine(s, o.myTalentId);
      return {
        ...row, session: s, mine, liveMinutes,
        gmvPerHour: row.gmvLive != null && liveMinutes > 0 ? row.gmvLive / (liveMinutes / 60) : null,
        canEnterAds: mine && s.status === "Completed" && !isScheduleOnly(s) && hasLiveEvidence(s)
      };
    });
}

/** Một dòng bảng công tháng (tab "Công MM/YYYY" của sheet): một vai của tôi. Đơn vị: phút. */
export interface TimesheetRow {
  role: "host" | "co_host";
  shifts: number;
  days: number[]; // [0] = ngày 1
  minutes: number;
  night: number;
  ot: number;
  early: number;
  lateCount: number;
}

export function myTimesheet(sessions: LiveSession[], month: string, today: string, myTalentId: string | undefined, talents: Map<string, FeedTalent>): TimesheetRow[] {
  const [y, m] = month.split("-").map(Number);
  const dayCount = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byRole = new Map<TimesheetRow["role"], TimesheetRow>();
  for (const s of sessions) {
    if (!myTalentId || !s.date.startsWith(month) || s.date > today || !isMine(s, myTalentId)) continue;
    for (const l of payLines(feedSession(s), feedReport(s), feedSegments(s), talents)) {
      if (l.pid !== myTalentId) continue;
      const r = byRole.get(l.role) ?? { role: l.role, shifts: 0, days: Array.from({ length: dayCount }, () => 0), minutes: 0, night: 0, ot: 0, early: 0, lateCount: 0 };
      r.shifts += 1;
      r.days[Number(s.date.slice(8, 10)) - 1] += l.minutes;
      r.minutes += l.minutes;
      r.night += l.nightMinutes;
      r.ot += l.otMinutes;
      r.early += l.earlyMinutes;
      if (l.lateMinutes > 0) r.lateCount += 1;
      byRole.set(l.role, r);
    }
  }
  return (["host", "co_host"] as const).flatMap((k) => byRole.get(k) ?? []);
}

/** Tháng chọn được: từ tháng có ca đầu tiên đã tải (ít nhất 3 tháng gần nhất) tới tháng này, mới nhất trước. */
export function historyMonths(sessions: LiveSession[], today: string): string[] {
  const shift = (ym: string, d: number) => {
    const [y, m] = ym.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 + d, 1)).toISOString().slice(0, 7);
  };
  const cur = today.slice(0, 7);
  let first = shift(cur, -2);
  for (const s of sessions) if (s.date.slice(0, 7) < first) first = s.date.slice(0, 7);
  const out: string[] = [];
  for (let x = cur; x >= first; x = shift(x, -1)) out.push(x);
  return out;
}
