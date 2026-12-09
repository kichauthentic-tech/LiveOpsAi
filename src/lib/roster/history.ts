// Lịch sử xếp người của một ca (09/12, bảng roster_assignment_log, migration 0252). Hàm thuần: ghép dòng sổ với ca đang hiện,
// tính "ai đã từng xếp", dựng dòng thời gian. DB ghi mọi lần đổi; việc lọc bấm nhầm chỉ làm ở đây.
import type { RosterRole, RosterShift } from "./rules";

export interface AssignmentLogRow {
  id: number;
  slotId?: string;
  sessionId?: string;
  brandId?: string;
  platform?: string;
  date: string;
  startTime: string;
  role: RosterRole;
  fromId?: string;
  toId?: string;
  /** draft = đổi nháp · finalize = lúc ca được chốt vào lịch · published = đổi trên ca đã chốt. */
  stage: "draft" | "finalize" | "published";
  byName?: string;
  /** ISO — trùng changed_at của roster_changes cùng giao dịch, dùng để ghép lý do. */
  at: string;
}

/** Đổi rồi đổi lại trong khoảng này (cùng một người sửa) coi là bấm nhầm, không tính là "đã từng xếp". */
export const MISCLICK_MS = 2 * 60 * 1000;

const naturalKey = (brandId: string | undefined, platform: string | undefined, date: string, startTime: string) =>
  `${brandId ?? ""}|${platform ?? ""}|${date}|${startTime.slice(0, 5)}`;

const byTime = (a: AssignmentLogRow, b: AssignmentLogRow) => Date.parse(a.at) - Date.parse(b.at) || a.id - b.id;

/**
 * Ghép sổ với ca: theo id ca / phiên; dòng của ca không còn trên lịch (huỷ rồi mở ca mới, xoá rồi tạo lại) ghép theo
 * brand + sàn + ngày + giờ bắt đầu. `liveIds` = id mọi phiên và ca đăng ký CHƯA huỷ.
 */
export function buildHistoryIndex(rows: readonly AssignmentLogRow[], liveIds: ReadonlySet<string>) {
  const byId = new Map<string, AssignmentLogRow[]>();
  const orphans = new Map<string, AssignmentLogRow[]>();
  const push = (m: Map<string, AssignmentLogRow[]>, k: string, r: AssignmentLogRow) => {
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  };
  for (const r of rows) {
    if (r.sessionId) push(byId, r.sessionId, r);
    if (r.slotId) push(byId, r.slotId, r);
    if (!(r.sessionId && liveIds.has(r.sessionId)) && !(r.slotId && liveIds.has(r.slotId))) push(orphans, naturalKey(r.brandId, r.platform, r.date, r.startTime), r);
  }
  return (s: Pick<RosterShift, "sessionId" | "slotId" | "finalSlotId" | "brandId" | "platform" | "date" | "startTime">): AssignmentLogRow[] => {
    const found = new Map<number, AssignmentLogRow>();
    for (const id of [s.sessionId, s.slotId, s.finalSlotId]) if (id) for (const r of byId.get(id) ?? []) found.set(r.id, r);
    for (const r of orphans.get(naturalKey(s.brandId, s.platform, s.date, s.startTime)) ?? []) found.set(r.id, r);
    return [...found.values()].sort(byTime);
  };
}

export interface PastPerson {
  talentId: string;
  /** Lúc người này bị thay / gỡ gần nhất. */
  at: string;
}

/** Người từng đứng vai này của ca mà hiện không còn — mới bị thay nhất lên đầu. `rows` đã sắp theo thời gian. */
export function pastPeople(rows: readonly AssignmentLogRow[], role: RosterRole, currentId: string | undefined): PastPerson[] {
  const left = new Map<string, string>();
  let holder: { id: string; at: number; prev?: string; by?: string } | undefined;
  for (const r of rows) {
    if (r.role !== role) continue;
    const next = r.toId;
    if (holder && holder.id === next) continue;
    const leaving = holder?.id ?? r.fromId;
    if (leaving && leaving !== next) {
      const misclick = !!holder && Date.parse(r.at) - holder.at < MISCLICK_MS && next === holder.prev && r.byName === holder.by;
      if (!misclick) left.set(leaving, r.at);
    }
    holder = next ? { id: next, at: Date.parse(r.at), prev: leaving, by: r.byName } : undefined;
  }
  if (currentId) left.delete(currentId);
  return [...left].map(([talentId, at]) => ({ talentId, at })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** Nhãn ↺ trên thẻ ca: số người từng xếp (cộng hai vai) + câu rê chuột. count 0 ⇒ không hiện. */
export function pastSummary(rows: readonly AssignmentLogRow[], hostId: string | undefined, coHostId: string | undefined, nameOf: (id: string) => string): { count: number; title: string } {
  const host = pastPeople(rows, "host", hostId);
  const co = pastPeople(rows, "co_host", coHostId);
  const part = (label: string, list: PastPerson[]) => (list.length ? `${label} từng xếp: ${list.map((x) => nameOf(x.talentId)).join(", ")}` : "");
  return { count: host.length + co.length, title: [part("Host", host), part("Trợ", co)].filter(Boolean).join(" · ") };
}

export type TimelineEntry =
  | { kind: "change"; key: string; at: string; byName?: string; row: AssignmentLogRow }
  | { kind: "finalize"; key: string; at: string; byName?: string; hostId?: string; coHostId?: string };

/** Dòng thời gian mới nhất trước; hai dòng chốt của cùng một lần chốt gộp làm một mốc. */
export function historyTimeline(rows: readonly AssignmentLogRow[]): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const marks = new Map<string, Extract<TimelineEntry, { kind: "finalize" }>>();
  for (const r of rows) {
    if (r.stage !== "finalize") {
      out.push({ kind: "change", key: String(r.id), at: r.at, byName: r.byName, row: r });
      continue;
    }
    let m = marks.get(r.at);
    if (!m) {
      m = { kind: "finalize", key: `f${r.id}`, at: r.at, byName: r.byName };
      marks.set(r.at, m);
      out.push(m);
    }
    if (r.role === "host") m.hostId = r.toId;
    else m.coHostId = r.toId;
  }
  return out.reverse();
}

/** "08/12 21:04" theo giờ máy. */
export function historyTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
