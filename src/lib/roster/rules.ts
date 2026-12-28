import type { LiveSession, ShiftRegistration, ShiftSlot } from "../../types";
import type { SchedulePlatform } from "../reportPlatform";
import { addDays, type DateTimeRange, dateTimeRangesOverlap } from "../dateUtils";
import { busyWindows, earlyOffAtMin, hasStaffSegments, personRoleMinutes, personWindows } from "../staffSegments";
import { hasSessionData } from "../sessionStatus";
import { sessionDurationHours } from "../pnl";

// Điều Phối Lịch Live — luật lịch tuần. Hàm thuần: nhận ca thật + ca mở (kèm người nháp) của một khoảng ngày, trả lỗi/cảnh báo theo ca.
// Ngưỡng ở bảng roster_rules (0176); DB chỉ CHẶN trùng người (0143) — mọi luật còn lại là cảnh báo để trainer tự quyết (user chốt
// 13/10). Quá max_week_hours cũng chỉ cảnh báo từ 09/11 (migration 0206: lịch sheet đã có người vượt 48h, chặn thì không công bố được tuần đó).

export interface RosterRules {
  maxWeekHours: number;
  warnWeekHours: number;
  minRestHours: number;
  /** Ca kết thúc từ giờ này (hoặc qua nửa đêm) là "ca khuya" — sau đó cần nghỉ đủ minRestHours. */
  lateEndTime: string;
  maxDayHours: number;
  maxStreakDays: number;
  /** Nối hai ca khác phòng mà khoảng nghỉ ≤ số phút này ⇒ cảnh báo chạy phòng. */
  minRoomChangeMinutes: number;
}

export const DEFAULT_ROSTER_RULES: RosterRules = {
  maxWeekHours: 48,
  warnWeekHours: 40,
  minRestHours: 10,
  lateEndTime: "23:00",
  maxDayHours: 9,
  maxStreakDays: 6,
  minRoomChangeMinutes: 30
};

export type RosterRole = "host" | "co_host";

export interface RosterShift {
  /** "s:<sessionId>" cho ca đã lên lịch, "o:<slotId>" cho ca mở. */
  key: string;
  kind: "session" | "open";
  sessionId?: string;
  slotId?: string;
  session?: LiveSession;
  brandId: string;
  brandName: string;
  platform: SchedulePlatform;
  channelKey: string;
  date: string;
  startTime: string;
  endTime: string;
  studioId?: string;
  studioName: string;
  hostId?: string;
  coHostId?: string;
  /** Thẻ "No Asst" (0207): ca CHỦ Ý không có trợ live — không tính là thiếu trợ. Ca mở: lấy từ nháp; ca đã công bố: lấy từ ca chờ đăng ký đã chốt. */
  noAssistant?: boolean;
  /** Ca đã công bố: id ca chờ đăng ký (shift_slots) đã sinh ra nó — để bật/tắt thẻ No Asst. Ca nối / nhập từ Sheet không có. */
  finalSlotId?: string;
  /** Ca đã HUỶ (status Cancelled, 0097) — chỉ có trong `buildCancelledShifts` để vẽ gạch ngang trên lưới + file gửi brand; KHÔNG bao giờ lẫn vào
   *  `buildRosterShifts` (bộ xếp/kiểm lịch/giờ/chi phí đều coi ca huỷ là không tồn tại). */
  cancelled?: boolean;
  cancelReason?: string;
  /** Ca mở đã có người nháp (chưa công bố). */
  drafted: boolean;
  /** Ca đã chia đoạn người (0138) — đổi người ở Cửa sổ Ca Live, không ở Điều Phối Lịch Live. */
  segmented: boolean;
  hasData: boolean;
  planId?: string;
  /** Talent đã báo rảnh (chỉ ca mở). */
  registrants: string[];
}

export const channelKeyOf = (brandId: string, platform: string) => `${brandId}|${platform}`;
export const shiftHours = (s: Pick<RosterShift, "startTime" | "endTime">) => sessionDurationHours(s.startTime, s.endTime);

export interface DraftAssignment {
  slotId: string;
  hostId?: string;
  coHostId?: string;
  noAssistant?: boolean;
}

/** Ca đã huỷ trong [from, to] — chỉ để HIỂN THỊ (gạch ngang trên lịch, file gửi brand). Không đưa vào phân tích/xếp người.
 *  Có `slots`: ca huỷ đã được mở lại / tạo lại đúng khung (cùng brand × sàn × ngày × giờ, còn một ca sống hoặc ca mở) thì không vẽ gạch nữa
 *  — "Mở lại thành ca mở" (0233) giữ ca huỷ làm lịch sử, brand không được thấy cả gạch lẫn ca mới cùng giờ. */
export function buildCancelledShifts(
  sessions: readonly LiveSession[],
  from: string,
  to: string,
  slots?: readonly ShiftSlot[],
  planSlotIds?: { has(slotId: string): boolean }
): RosterShift[] {
  const frame = (brandId: string | undefined, platform: string, date: string, start: string, end: string) => `${brandId ?? ""}|${platform}|${date}|${start.slice(0, 5)}|${end.slice(0, 5)}`;
  const alive = new Set<string>();
  if (slots) {
    for (const s of sessions) if (s.status !== "Cancelled" && s.date >= from && s.date <= to) alive.add(frame(s.brandId, s.platform, s.date, s.startTime, s.endTime));
    for (const sl of slots) if (sl.status === "open" && !sl.sessionId && sl.date >= from && sl.date <= to) alive.add(frame(sl.brandId, sl.platform, sl.date, sl.startTime, sl.endTime));
  }
  const out: RosterShift[] = [];
  for (const s of sessions) {
    if (s.status !== "Cancelled" || s.date < from || s.date > to) continue;
    if (alive.has(frame(s.brandId, s.platform, s.date, s.startTime, s.endTime))) continue;
    out.push({
      key: `x:${s.id}`,
      kind: "session",
      sessionId: s.id,
      brandId: s.brandId,
      brandName: s.brandName,
      platform: s.platform,
      channelKey: channelKeyOf(s.brandId, s.platform),
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      studioId: s.studioId || undefined,
      studioName: s.studioName ?? "",
      hostId: s.hostId || undefined,
      coHostId: s.coHostId || undefined,
      session: s,
      cancelled: true,
      cancelReason: s.cancelReason || undefined,
      drafted: false,
      segmented: false,
      hasData: false,
      registrants: []
    });
  }
  // Ca MỞ chưa chốt bị huỷ ở Điều Phối (26/11): slot `cancelled`, chưa có phiên. Chỉ vẽ khi dòng kế hoạch của ca vẫn còn trong kế hoạch ĐÃ CHỐT
  // (`planSlotIds`) — ca bị gỡ khỏi kế hoạch (0220 / xoá kế hoạch) cũng ra `cancelled` nhưng không được hiện gạch ngang cho brand.
  if (slots && planSlotIds) {
    for (const sl of slots) {
      if (sl.status !== "cancelled" || sl.sessionId || !sl.brandId || sl.date < from || sl.date > to || !planSlotIds.has(sl.id)) continue;
      if (alive.has(frame(sl.brandId, sl.platform, sl.date, sl.startTime, sl.endTime))) continue;
      out.push({
        key: `x:o:${sl.id}`,
        kind: "open",
        slotId: sl.id,
        brandId: sl.brandId,
        brandName: sl.brandName,
        platform: sl.platform,
        channelKey: channelKeyOf(sl.brandId, sl.platform),
        date: sl.date,
        startTime: sl.startTime,
        endTime: sl.endTime,
        studioId: sl.studioId || undefined,
        studioName: sl.studioName ?? "",
        cancelled: true,
        planId: sl.planId,
        drafted: false,
        segmented: false,
        hasData: false,
        registrants: []
      });
    }
  }
  return out;
}

/** Ca thật (chưa huỷ) + ca mở chưa chốt trong [from, to], gắn người nháp và người đã báo rảnh. */
export function buildRosterShifts(
  sessions: readonly LiveSession[],
  slots: readonly ShiftSlot[],
  drafts: readonly DraftAssignment[],
  registrations: readonly ShiftRegistration[],
  from: string,
  to: string
): RosterShift[] {
  const draftBySlot = new Map(drafts.map((d) => [d.slotId, d]));
  const regsBySlot = new Map<string, string[]>();
  for (const r of registrations) {
    const list = regsBySlot.get(r.slotId) ?? [];
    list.push(r.talentId);
    regsBySlot.set(r.slotId, list);
  }
  // Ca đã lên lịch vẫn là slot cũ (shift_slots.session_id) ⇒ giữ danh sách người từng đăng ký slot đó để đổi người chỉ gợi ý trong nhóm đã đăng ký.
  const regsBySession = new Map<string, string[]>();
  for (const sl of slots) if (sl.sessionId && regsBySlot.has(sl.id)) regsBySession.set(sl.sessionId, regsBySlot.get(sl.id)!);
  const slotBySession = new Map<string, ShiftSlot>();
  for (const sl of slots) if (sl.sessionId) slotBySession.set(sl.sessionId, sl);
  const out: RosterShift[] = [];
  for (const s of sessions) {
    if (s.status === "Cancelled" || s.date < from || s.date > to) continue;
    out.push({
      key: `s:${s.id}`,
      kind: "session",
      sessionId: s.id,
      session: s,
      brandId: s.brandId,
      brandName: s.brandName,
      platform: s.platform,
      channelKey: channelKeyOf(s.brandId, s.platform),
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      studioId: s.studioId || undefined,
      studioName: s.studioName ?? "",
      hostId: s.hostId || undefined,
      coHostId: s.coHostId || undefined,
      noAssistant: slotBySession.get(s.id)?.noAssistant,
      finalSlotId: slotBySession.get(s.id)?.id,
      drafted: false,
      segmented: hasStaffSegments(s),
      hasData: hasSessionData(s),
      registrants: regsBySession.get(s.id) ?? []
    });
  }
  for (const sl of slots) {
    if (sl.status !== "open" || sl.sessionId || !sl.brandId || sl.date < from || sl.date > to) continue;
    const d = draftBySlot.get(sl.id);
    out.push({
      key: `o:${sl.id}`,
      kind: "open",
      slotId: sl.id,
      brandId: sl.brandId,
      brandName: sl.brandName,
      platform: sl.platform,
      channelKey: channelKeyOf(sl.brandId, sl.platform),
      date: sl.date,
      startTime: sl.startTime,
      endTime: sl.endTime,
      studioId: sl.studioId,
      studioName: sl.studioName,
      hostId: d?.hostId,
      coHostId: d?.coHostId,
      noAssistant: d?.noAssistant && !d.coHostId ? true : undefined,
      drafted: !!d && !!(d.hostId || d.coHostId),
      segmented: false,
      hasData: false,
      planId: sl.planId,
      registrants: regsBySlot.get(sl.id) ?? []
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.key.localeCompare(b.key));
}

/** Vì sao ca này chưa gắn được "No Asst" (0207); `undefined` = gắn / gỡ được. Ca đã có trợ vẫn gắn được: bỏ trợ rồi gắn. */
export function noAssistantBlock(s: Pick<RosterShift, "kind" | "finalSlotId" | "hostId" | "coHostId" | "noAssistant">): string | undefined {
  if (s.kind === "session" && !s.finalSlotId) return "ca nhập từ Sheet, chưa gắn được";
  if (!s.noAssistant && !s.hostId && (s.kind === "open" || s.coHostId)) return "chọn host trước";
  return undefined;
}

// ---- thời gian tuyệt đối (phút) để đo khoảng nghỉ, qua đêm cộng 24h ----
const dayIdx = (date: string) => Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86400000);
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
export function absRange(r: DateTimeRange): [number, number] {
  const base = dayIdx(r.date) * 1440;
  const a = base + toMin(r.startTime);
  let b = base + toMin(r.endTime);
  if (b <= a) b += 1440;
  return [a, b];
}

export interface PersonEntry {
  shift: RosterShift;
  role: RosterRole;
  ranges: DateTimeRange[];
  minutes: number;
  start: number;
  end: number;
}

/** Ca của từng người (cả vai host và trợ). Ca chia đoạn chỉ tính khoảng người đó đứng (staffSegments). */
export function personEntries(shifts: readonly RosterShift[]): Map<string, PersonEntry[]> {
  const out = new Map<string, PersonEntry[]>();
  const push = (tid: string, e: PersonEntry) => {
    const list = out.get(tid) ?? [];
    list.push(e);
    out.set(tid, list);
  };
  for (const sh of shifts) {
    const seen = new Set<string>();
    if (sh.session && sh.segmented) {
      for (const g of sh.session.staffSegments ?? []) {
        const k = `${g.talentId}|${g.role}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const ranges = busyWindows(sh.session, g.talentId);
        // Cả đoạn của người này nằm sau giờ kết thúc sớm ⇒ không bận lúc nào; mốc đầu/cuối vẫn lấy theo lịch để không ra Infinity.
        const abs = (ranges.length ? ranges : personWindows(sh.session, g.talentId)).map(absRange);
        push(g.talentId, {
          shift: sh,
          role: g.role,
          ranges,
          minutes: personRoleMinutes(sh.session, g.talentId, g.role),
          start: Math.min(...abs.map((x) => x[0])),
          end: Math.max(...abs.map((x) => x[1]))
        });
      }
    }
    const whole: DateTimeRange = { date: sh.date, startTime: sh.startTime, endTime: sh.endTime };
    const [a, b] = absRange(whole);
    for (const [tid, role] of [
      [sh.hostId, "host"],
      [sh.coHostId, "co_host"]
    ] as const) {
      if (!tid || seen.has(`${tid}|${role}`)) continue;
      if (sh.segmented && (sh.session?.staffSegments ?? []).some((g) => g.role === role)) continue;
      // Ca đã khai Kết thúc sớm: người rảnh từ giờ off (busyWindows) — kiểm trùng + khoảng nghỉ theo giờ off; giờ vẫn theo lịch.
      const cut = sh.session ? earlyOffAtMin(sh.session) : null;
      const ranges = cut == null ? [whole] : busyWindows(sh.session!, tid);
      push(tid, { shift: sh, role, ranges, minutes: b - a, start: a, end: cut == null ? b : a + cut });
    }
  }
  for (const list of out.values()) list.sort((x, y) => x.start - y.start);
  return out;
}

export type IssueCode = "clash" | "week_over" | "draft_no_host" | "no_host" | "co_pending" | "no_co" | "week_warn" | "rest" | "room" | "day" | "streak" | "new_channel" | "brand_blocked" | "brand_exclusive" | "brand_role" | "same_brand_day";
/** block = lỗi đỏ phải sửa (trùng người) — từ 0234 công bố KHÔNG còn bị chặn, DB giữ ca và gắn cờ trùng; hole = ca còn trống vai (thiếu host ⇒ giữ là ca mở; thiếu trợ vẫn công bố, chốt sau); warn = cảnh báo. */
export type IssueSeverity = "block" | "hole" | "warn";

export const ISSUE_SEVERITY: Record<IssueCode, IssueSeverity> = {
  clash: "block",
  week_over: "warn",
  draft_no_host: "hole",
  no_host: "hole",
  co_pending: "hole",
  no_co: "warn",
  week_warn: "warn",
  rest: "warn",
  room: "warn",
  day: "warn",
  streak: "warn",
  new_channel: "warn",
  brand_blocked: "warn",
  brand_exclusive: "warn",
  brand_role: "warn",
  same_brand_day: "warn"
};

/**
 * Điều khoản về host giữa YFB và brand (brand_talent_rules, 0191): host brand không nhận, host độc quyền cho một brand,
 * host brand muốn ưu tiên. Khoá `${brandId}|${talentId}` cho blocked / preferred; exclusive tra theo talentId.
 */
export interface BrandRuleIndex {
  blocked: ReadonlySet<string>;
  preferred: ReadonlySet<string>;
  /** talentId → brandId mà host chỉ được làm cho brand đó. */
  exclusive: ReadonlyMap<string, string>;
  /** Vai cài cho người này ở brand × sàn (talent_brand_roles, 0221/0222): dòng theo sàn thắng dòng "cả hai sàn". undefined = chưa cài ⇒ không hạn chế. */
  roleKind: (brandId: string, platform: string | undefined, talentId: string) => "host" | "assistant" | "both" | undefined;
  /** true = vai này do bộ xếp TỰ SUY từ lịch sử (chưa ai cài tay cho kênh) — chỉ để ghi chú trong cảnh báo. */
  roleInferred: (brandId: string, platform: string | undefined, talentId: string) => boolean;
  brandName: (brandId: string) => string;
}

export function buildBrandRuleIndex(
  rules: readonly { brandId: string; talentId: string; rule: "preferred" | "blocked" | "exclusive" }[],
  brandName: (brandId: string) => string,
  brandRoles: readonly { brandId: string; talentId: string; role: "host" | "assistant" | "both"; platform?: "all" | "TikTok" | "Shopee" }[] = [],
  /** Vai suy từ lịch sử (`inferRoleRows`) — chỉ dùng khi kênh đó chưa có dòng cài tay nào (theo sàn hoặc chung). */
  inferred: readonly { brandId: string; talentId: string; role: "host" | "assistant" | "both"; platform: "TikTok" | "Shopee" }[] = []
): BrandRuleIndex {
  const blocked = new Set<string>();
  const preferred = new Set<string>();
  const exclusive = new Map<string, string>();
  for (const r of rules) {
    if (r.rule === "blocked") blocked.add(`${r.brandId}|${r.talentId}`);
    else if (r.rule === "preferred") preferred.add(`${r.brandId}|${r.talentId}`);
    else exclusive.set(r.talentId, r.brandId);
  }
  const kinds = new Map<string, "host" | "assistant" | "both">();
  for (const r of brandRoles) kinds.set(`${r.brandId}|${r.platform ?? "all"}|${r.talentId}`, r.role);
  const explicit = (brandId: string, platform: string | undefined, talentId: string) => (platform ? kinds.get(`${brandId}|${platform}|${talentId}`) : undefined) ?? kinds.get(`${brandId}|all|${talentId}`);
  const guess = new Map<string, "host" | "assistant" | "both">();
  for (const r of inferred) guess.set(`${r.brandId}|${r.platform}|${r.talentId}`, r.role);
  const roleKind = (brandId: string, platform: string | undefined, talentId: string) => explicit(brandId, platform, talentId) ?? (platform ? guess.get(`${brandId}|${platform}|${talentId}`) : undefined);
  const roleInferred = (brandId: string, platform: string | undefined, talentId: string) => explicit(brandId, platform, talentId) === undefined && roleKind(brandId, platform, talentId) !== undefined;
  return { blocked, preferred, exclusive, roleKind, roleInferred, brandName };
}

/** Lý do host KHÔNG hợp với brand này theo điều khoản (undefined = hợp lệ). Một chỗ cho cảnh báo lịch và danh sách gợi ý. */
export function brandRuleViolation(idx: BrandRuleIndex | undefined, brandId: string, talentId: string, role?: RosterRole, platform?: string): { code: "brand_blocked" | "brand_exclusive" | "brand_role" | "same_brand_day"; text: string } | undefined {
  if (!idx) return undefined;
  const kind = role ? idx.roleKind(brandId, platform, talentId) : undefined;
  if (role && kind && kind !== "both" && (kind === "host" ? "host" : "co_host") !== role) {
    const where = `${idx.brandName(brandId)}${platform ? ` ${platform}` : ""}${idx.roleInferred(brandId, platform, talentId) ? " (theo lịch sử, chưa đặt thủ công)" : ""}`;
    return { code: "brand_role", text: kind === "host" ? `chỉ được xếp host ở ${where}, không làm trợ` : `chỉ được xếp trợ live ở ${where}, không làm host` };
  }
  if (idx.blocked.has(`${brandId}|${talentId}`)) return { code: "brand_blocked", text: `${idx.brandName(brandId)} không nhận host này` };
  const ex = idx.exclusive.get(talentId);
  if (ex && ex !== brandId) return { code: "brand_exclusive", text: `host độc quyền của ${idx.brandName(ex)}` };
  return undefined;
}

export interface RosterIssue {
  code: IssueCode;
  severity: IssueSeverity;
  shiftKey: string;
  talentId?: string;
  text: string;
}

export interface RosterAnalysis {
  issues: RosterIssue[];
  byShift: Map<string, RosterIssue[]>;
  /** Giờ theo lịch của mỗi người trong tuần đang xét. */
  weekHours: Map<string, number>;
  entries: Map<string, PersonEntry[]>;
}

const fmtH = (h: number) => (Math.round(h * 10) / 10).toString().replace(".", ",");
const ddmm = (d: string) => `${+d.slice(8, 10)}/${+d.slice(5, 7)}`;
const isLateEnd = (e: PersonEntry, lateEnd: string) => {
  const endOfDay = e.end - dayIdx(e.shift.date) * 1440;
  return endOfDay >= 1440 || endOfDay >= toMin(lateEnd);
};

/**
 * Luật lịch cho tuần bắt đầu `weekStart` (thứ Hai). `shifts` nên gồm cả tuần trước để bắt khoảng nghỉ / chuỗi ngày qua tuần.
 * `familiar(talentId, channelKey)` trả số ca 90 ngày của người đó ở kênh — 0 ⇒ cảnh báo host chưa quen kênh.
 */
export function analyzeRoster(
  shifts: readonly RosterShift[],
  rules: RosterRules,
  weekStart: string,
  nameOf: (talentId: string) => string,
  familiar?: (talentId: string, channelKey: string) => number,
  brandRules?: BrandRuleIndex
): RosterAnalysis {
  const weekEnd = addDays(weekStart, 6);
  const inWeek = (sh: RosterShift) => sh.date >= weekStart && sh.date <= weekEnd;
  const issues: RosterIssue[] = [];
  const add = (code: IssueCode, sh: RosterShift, text: string, talentId?: string, severity: IssueSeverity = ISSUE_SEVERITY[code]) => {
    if (!inWeek(sh)) return;
    issues.push({ code, severity, shiftKey: sh.key, talentId, text });
  };
  const entries = personEntries(shifts);
  const weekHours = new Map<string, number>();

  for (const [tid, list] of entries) {
    const name = nameOf(tid);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const cur = list[i];
      if (prev.shift.key === cur.shift.key) continue;
      const overlap = prev.ranges.some((a) => cur.ranges.some((b) => dateTimeRangesOverlap(a, b)));
      if (overlap) {
        // Đỏ khi một trong hai ca là ca mở (nháp sắp chốt). Trùng giữa hai ca đã lên lịch (cờ 0160: lịch nhập từ sheet, hoặc công bố
        // giữ lại từ 0234) báo vàng để trainer gỡ. Công bố không bị chặn ở cả hai trường hợp.
        const draftInvolved = cur.shift.kind === "open" || prev.shift.kind === "open";
        add("clash", cur.shift, `${name} trùng giờ với ca ${prev.shift.brandName} ${prev.shift.startTime}–${prev.shift.endTime} (${ddmm(prev.shift.date)})${draftInvolved ? "" : " — hai ca đã chốt, cần đổi người"}`, tid, draftInvolved ? "block" : "warn");
        continue;
      }
      const gap = cur.start - prev.end;
      const roomChange = prev.shift.studioId && cur.shift.studioId && prev.shift.studioId !== cur.shift.studioId;
      if (gap <= rules.minRoomChangeMinutes && roomChange) {
        add("room", cur.shift, `${name} hết ca ở phòng ${prev.shift.studioName || "khác"} lúc ${prev.shift.endTime}, chỉ có ${gap} phút để sang phòng ${cur.shift.studioName || "này"}`, tid);
      } else if (gap < rules.minRestHours * 60 && isLateEnd(prev, rules.lateEndTime)) {
        add("rest", cur.shift, `${name} hết ca ${prev.shift.endTime} (${ddmm(prev.shift.date)}), chỉ nghỉ ${fmtH(gap / 60)} giờ trước ca này`, tid);
      }
    }
    // Một host hai ca cùng brand × sàn trong một ngày (chị Trainer 18/11): cảnh báo ở ca thứ hai trở đi. Host khác brand/sàn cùng ngày không tính.
    const hostByDayChannel = new Map<string, RosterShift[]>();
    for (const e of list) {
      if (e.role !== "host") continue;
      const k = `${e.shift.date}|${e.shift.channelKey}`;
      const g = hostByDayChannel.get(k) ?? [];
      if (!g.some((x) => x.key === e.shift.key)) g.push(e.shift);
      hostByDayChannel.set(k, g);
    }
    for (const g of hostByDayChannel.values()) {
      for (let i = 1; i < g.length; i++) add("same_brand_day", g[i], `${name} đã có ca host ${g[0].startTime}–${g[0].endTime} cùng ${g[i].brandName} ${g[i].platform} ngày ${ddmm(g[i].date)}`, tid);
    }
    // Giờ theo ngày + chuỗi ngày làm liền.
    const byDay = new Map<string, { h: number; first: RosterShift }>();
    for (const e of list) {
      const cur = byDay.get(e.shift.date) ?? { h: 0, first: e.shift };
      cur.h += e.minutes / 60;
      byDay.set(e.shift.date, cur);
    }
    for (const [d, v] of byDay) {
      if (v.h > rules.maxDayHours) add("day", v.first, `${name} làm ${fmtH(v.h)} giờ ngày ${ddmm(d)} (ngưỡng ${rules.maxDayHours})`, tid);
    }
    const days = [...byDay.keys()].sort();
    let run = 1;
    for (let i = 1; i < days.length; i++) {
      run = addDays(days[i - 1], 1) === days[i] ? run + 1 : 1;
      if (run === rules.maxStreakDays + 1) add("streak", byDay.get(days[i])!.first, `${name} làm ${run} ngày liên tiếp tới ${ddmm(days[i])}`, tid);
    }
    // Giờ tuần.
    const mine = list.filter((e) => inWeek(e.shift));
    const h = mine.reduce((sum, e) => sum + e.minutes / 60, 0);
    if (mine.length > 0) {
      weekHours.set(tid, h);
      if (h > rules.maxWeekHours) add("week_over", mine[0].shift, `${name} có ${fmtH(h)} giờ trong tuần (tối đa ${rules.maxWeekHours})`, tid);
      else if (h > rules.warnWeekHours) add("week_warn", mine[0].shift, `${name} có ${fmtH(h)} giờ trong tuần`, tid);
    }
  }

  for (const sh of shifts) {
    for (const tid of [sh.hostId, sh.coHostId]) {
      if (!tid) continue;
      const v = brandRuleViolation(brandRules, sh.brandId, tid, tid === sh.hostId ? "host" : "co_host", sh.platform);
      if (v) add(v.code, sh, `${nameOf(tid)}: ${v.text}`, tid);
    }
    if (!sh.hostId) {
      if (sh.kind === "open" && sh.drafted) add("draft_no_host", sh, "Nháp có trợ live nhưng chưa có host — ca này vẫn mở, chưa công bố");
      else add("no_host", sh, "Ca chưa có host");
    }
    // 0207: ca CHỦ Ý không trợ (thẻ No Asst) không phải thiếu. Ca mở đã có host mà chưa trợ / No Asst thì công bố sẽ bỏ qua ca đó.
    if (!sh.coHostId && !sh.noAssistant) {
      if (sh.kind === "open" && sh.hostId) add("co_pending", sh, "Chưa có trợ live — vẫn công bố được, chốt trợ (hoặc No Asst) sau");
      else add("no_co", sh, "Ca chưa có trợ live");
    }
    if (sh.hostId && familiar && familiar(sh.hostId, sh.channelKey) === 0) {
      add("new_channel", sh, `${nameOf(sh.hostId)} chưa làm host hay trợ kênh này trong 90 ngày — nên có người kèm`, sh.hostId);
    }
  }

  const byShift = new Map<string, RosterIssue[]>();
  for (const it of issues) {
    const list = byShift.get(it.shiftKey) ?? [];
    list.push(it);
    byShift.set(it.shiftKey, list);
  }
  return { issues, byShift, weekHours, entries };
}

/** Mức nặng nhất của một ca để tô thẻ. */
export function worstSeverity(list: readonly RosterIssue[] | undefined): IssueSeverity | null {
  if (!list || list.length === 0) return null;
  if (list.some((i) => i.severity === "block")) return "block";
  if (list.some((i) => i.severity === "hole")) return "hole";
  return "warn";
}
