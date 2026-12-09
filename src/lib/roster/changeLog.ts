// Nhật ký đổi lịch (roster_changes) → cấu trúc để vẽ: gom theo ngày sửa rồi theo ca, chỉ giữ vai THẬT SỰ đổi, lý do mặc
// định không nhắc lại, các lần lưu y hệt liền nhau gộp một dòng "×n" (09/12: màn cũ là một khối chữ, 4 dòng giống hệt nhau).
import type { RosterChange } from "../db/roster";
import { DEFAULT_CHANGE_REASON } from "../scheduling/changeReasons";
import type { RosterRole } from "./rules";

export interface PersonRef {
  id?: string;
  /** Tên ghi lúc đổi — dùng khi hồ sơ không còn id. */
  name?: string;
}
export interface RoleChange {
  role: RosterRole;
  from?: PersonRef;
  to?: PersonRef;
}
export type ChangeBody =
  | { type: "people"; roles: RoleChange[]; released: boolean }
  | { type: "move"; from: { date: string; start: string }; to: { date: string; start: string; end: string } }
  | { type: "segments"; people: { talentId: string; stand: string }[] }
  | { type: "reopen"; roles: RoleChange[] };

export type ChangeFilter = "all" | "people" | "move" | "reopen";
export const filterOfKind = (kind: RosterChange["kind"]): Exclude<ChangeFilter, "all"> => (kind === "move" ? "move" : kind === "restore" ? "reopen" : "people");

const str = (v: unknown) => (typeof v === "string" ? v : "");
const person = (o: Record<string, unknown>, role: RosterRole): PersonRef | undefined => {
  const id = str(o[`${role}_id`]);
  const name = str(o[`${role}_name`]);
  return id || name ? { id: id || undefined, name: name || undefined } : undefined;
};
const same = (a?: PersonRef, b?: PersonRef) => (a?.id ?? a?.name) === (b?.id ?? b?.name);
const ROLES = ["host", "co_host"] as const;

export function changeBody(c: Pick<RosterChange, "kind" | "before" | "after">): ChangeBody {
  if (c.kind === "move") {
    return {
      type: "move",
      from: { date: str(c.before.date), start: str(c.before.start_time).slice(0, 5) },
      to: { date: str(c.after.date), start: str(c.after.start_time).slice(0, 5), end: str(c.after.end_time).slice(0, 5) }
    };
  }
  if (c.kind === "segments") {
    const ppl = c.after.people && typeof c.after.people === "object" ? (c.after.people as Record<string, unknown>) : {};
    return { type: "segments", people: Object.entries(ppl).map(([talentId, stand]) => ({ talentId, stand: str(stand) })) };
  }
  if (c.kind === "restore") {
    // mode "open" = mở lại thành ca mở, chưa có người.
    const roles = str(c.after.mode) === "open" ? [] : ROLES.map((role) => ({ role, to: person(c.after, role) })).filter((r) => r.to);
    return { type: "reopen", roles };
  }
  const roles = ROLES.map((role) => ({ role, from: person(c.before, role), to: person(c.after, role) })).filter((r) => !same(r.from, r.to));
  return { type: "people", roles, released: c.kind === "release" };
}

export interface LogItem {
  id: string;
  at: string;
  body: ChangeBody;
  /** Chỉ có khi khác lý do mặc định. */
  reason?: string;
  changedBy?: string;
  /** Số lần lưu y hệt liền nhau. */
  times: number;
}
export interface LogShift {
  sessionId?: string;
  key: string;
  items: LogItem[];
}
export interface LogDay {
  /** Ngày SỬA, giờ máy, YYYY-MM-DD. */
  day: string;
  count: number;
  shifts: LogShift[];
}

const localDay = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** `changes` mới nhất trước (đúng thứ tự `fetchRosterChanges`). Ca trong ngày xếp theo lần sửa mới nhất của nó. */
export function groupChangeLog(changes: readonly RosterChange[]): LogDay[] {
  const days = new Map<string, LogDay>();
  for (const c of changes) {
    const dayKey = localDay(c.changedAt);
    let day = days.get(dayKey);
    if (!day) days.set(dayKey, (day = { day: dayKey, count: 0, shifts: [] }));
    day.count += 1;
    const key = c.sessionId ?? c.id;
    let shift = day.shifts.find((s) => s.key === key);
    if (!shift) day.shifts.push((shift = { key, sessionId: c.sessionId, items: [] }));
    const reason = c.reason.trim() === DEFAULT_CHANGE_REASON ? undefined : c.reason.trim();
    const body = changeBody(c);
    const last = shift.items[shift.items.length - 1];
    if (last && last.reason === reason && last.changedBy === c.changedBy && JSON.stringify(last.body) === JSON.stringify(body)) last.times += 1;
    else shift.items.push({ id: c.id, at: c.changedAt, body, reason, changedBy: c.changedBy, times: 1 });
  }
  return [...days.values()];
}
