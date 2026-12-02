import type { Talent } from "../../../types";
import { evaluateRow, withAssignment } from "../byPerson";
import type { RankContext } from "../candidates";
import { personEntries, shiftHours, type RosterRole, type RosterShift } from "../rules";

// Trợ lý lịch — Đợt 2 (02/12/2026): ĐỀ XUẤT xếp nháp. Model chỉ ĐỀ XUẤT (công cụ `de_xuat_xep`); không có gì được ghi cho tới khi người
// dùng tick từng dòng và bấm Áp dụng. Hàm này chạy HAI lần với cùng luật: lúc model đề xuất (loại dòng sai) và lúc người dùng bấm Áp dụng
// (lịch có thể đã đổi trong lúc đọc) — nên người dùng không bao giờ ghi một dòng mà luật hiện tại chặn.

export const MAX_PROPOSAL_ROWS = 12;

export interface ProposalInput {
  /** `RosterShift.key` của ca. */
  key: string;
  role: RosterRole;
  talentId: string;
  reason?: string;
}

export interface ProposalRow {
  key: string;
  slotId: string;
  date: string;
  /** "FUJIWA 11/12 21:00–00:00" */
  label: string;
  role: RosterRole;
  talentId: string;
  talentName: string;
  reason: string;
  /** Người đang đứng nháp ở đúng chỗ này (sẽ bị thay). */
  replaces?: string;
  /** Giờ tuần của người đó SAU khi xếp ca này. */
  weekHoursAfter: number;
  /** Lỗi mềm của luật (nghỉ giữa ca, trần giờ…): vẫn xếp được nhưng người dùng nên đọc. */
  warnings: string[];
}

export interface ProposalReject {
  key: string;
  label: string;
  talentName: string;
  role: RosterRole;
  why: string;
}

export interface ProposalCheck {
  ok: ProposalRow[];
  rejected: ProposalReject[];
}

const dd = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;
export const shiftLabel = (s: RosterShift) => `${s.brandName} ${dd(s.date)} ${s.startTime}–${s.endTime}`;

interface CheckEnv {
  shifts: readonly RosterShift[];
  ctx: RankContext;
  talents: readonly Talent[];
  nameOf: (talentId: string) => string;
  today: string;
}

/**
 * Kiểm lần lượt từng dòng trên lịch HIỆN CÓ + các dòng đã nhận trước đó (nên hai dòng cùng một người trùng giờ / quá giờ tuần được bắt).
 * Chỉ nhận ca MỞ (chưa công bố — ghi nháp, không báo ai), từ hôm nay trở đi. Chỗ đã có người thì thay nháp; ca công bố không đụng.
 */
export function checkProposal(env: CheckEnv, rows: readonly ProposalInput[]): ProposalCheck {
  const talentById = new Map(env.talents.map((t) => [t.id, t]));
  let cur: readonly RosterShift[] = env.shifts;
  const ok: ProposalRow[] = [];
  const rejected: ProposalReject[] = [];
  const seen = new Set<string>();
  for (const r of rows.slice(0, MAX_PROPOSAL_ROWS)) {
    const base = cur.find((s) => s.key === r.key);
    const talent = talentById.get(r.talentId);
    const talentName = talent ? env.nameOf(talent.id) : "?";
    const reject = (why: string) => rejected.push({ key: r.key, label: base ? shiftLabel(base) : r.key, talentName, role: r.role, why });
    if (!base) {
      reject("Không thấy ca.");
      continue;
    }
    if (!talent) {
      reject("Không thấy người.");
      continue;
    }
    if (base.kind !== "open") {
      reject("Ca đã công bố — đổi người ở thẻ ca.");
      continue;
    }
    if (base.date < env.today) {
      reject("Ca đã qua.");
      continue;
    }
    if (r.role === "co_host" && base.noAssistant) {
      reject("Ca No Asst không có chỗ trợ.");
      continue;
    }
    if (r.role === "co_host" && !base.hostId) {
      reject("Ca chưa có host — xếp host trước.");
      continue;
    }
    const dupKey = `${r.key}|${r.role}`;
    if (seen.has(dupKey)) {
      reject("Hai người cho cùng một chỗ.");
      continue;
    }
    if (base.hostId === talent.id || base.coHostId === talent.id) {
      reject("Người này đã trong ca.");
      continue;
    }
    const prev = r.role === "host" ? base.hostId : base.coHostId;
    // Người đang ở chỗ này bị thay ⇒ tính luật trên lịch SAU khi gỡ họ (không để họ chặn chính chỗ của mình).
    const without = prev ? withAssignment(cur, base.key, r.role, undefined) : cur;
    const target = without.find((s) => s.key === base.key)!;
    const ev = evaluateRow(target, talent, r.role, { ...env.ctx, shifts: without as RosterShift[] }, personEntries(without));
    if (ev.blocked) {
      reject(ev.blocked);
      continue;
    }
    const weekHoursBefore = weekHoursOf(without, talent.id, target);
    seen.add(dupKey);
    cur = withAssignment(without, base.key, r.role, talent.id);
    ok.push({
      key: base.key,
      slotId: base.slotId!,
      date: base.date,
      label: shiftLabel(base),
      role: r.role,
      talentId: talent.id,
      talentName,
      reason: (r.reason ?? "").trim().slice(0, 160),
      ...(prev ? { replaces: env.nameOf(prev) } : {}),
      weekHoursAfter: Math.round((weekHoursBefore + shiftHours(target)) * 10) / 10,
      warnings: ev.issues
    });
  }
  return { ok, rejected };
}

/** Giờ trong tuần chứa ca (T2–CN) của một người, trước khi thêm ca này. */
function weekHoursOf(shifts: readonly RosterShift[], talentId: string, shift: RosterShift): number {
  const d = new Date(`${shift.date}T00:00:00Z`);
  const mondayOffset = (d.getUTCDay() + 6) % 7;
  const start = new Date(d.getTime() - mondayOffset * 86_400_000).toISOString().slice(0, 10);
  const end = new Date(d.getTime() + (6 - mondayOffset) * 86_400_000).toISOString().slice(0, 10);
  let h = 0;
  for (const s of shifts) if (s.date >= start && s.date <= end && (s.hostId === talentId || s.coHostId === talentId)) h += shiftHours(s);
  return h;
}
