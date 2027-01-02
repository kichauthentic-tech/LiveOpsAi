// Xác nhận giờ công tháng (0280). Talent gửi kèm số phút từng ca lúc bấm; so lại với giờ công hiện tại để biết HCNS đã sửa ca nào
// sau đó. Logic thuần, dùng chung cho màn talent và tab HCNS.
import type { HrLine, HrPerson } from "./timesheet";

export interface ConfirmLine {
  sessionId: string;
  role: HrLine["role"];
  minutes: number;
  night: number;
}

export interface TimesheetDispute {
  sessionId: string;
  note: string;
}

export interface TimesheetConfirm {
  talentId: string;
  month: string;
  status: "confirmed" | "disputed";
  lines: ConfirmLine[];
  disputes: TimesheetDispute[];
  submittedAt: string;
}

/** none = chưa gửi; changed = đã gửi nhưng giờ công đổi sau đó nên phải xác nhận lại. */
export type ConfirmState = "none" | "confirmed" | "disputed" | "changed";

export const CONFIRM_LABEL: Record<ConfirmState, string> = {
  none: "Chưa xác nhận",
  confirmed: "Đã xác nhận",
  disputed: "Báo sai",
  changed: "Chờ xác nhận lại"
};

export interface LineChange {
  sessionId: string;
  role: HrLine["role"];
  /** Phút lúc gửi / phút hiện tại; 0 = ca không có ở phía đó. */
  before: number;
  after: number;
}

const keyOf = (l: { sessionId: string; role: string }) => `${l.sessionId}|${l.role}`;
const round = (min: number) => Math.round(min * 100) / 100;

/** Gộp theo ca × vai: một người đứng hai đoạn cùng vai vẫn là một dòng. */
export function confirmLines(person: Pick<HrPerson, "lines">): ConfirmLine[] {
  const by = new Map<string, ConfirmLine>();
  for (const l of person.lines) {
    const cur = by.get(keyOf(l)) ?? { sessionId: l.sessionId, role: l.role, minutes: 0, night: 0 };
    by.set(keyOf(l), { ...cur, minutes: round(cur.minutes + l.minutes), night: round(cur.night + l.night) });
  }
  return [...by.values()];
}

export function confirmChanges(person: Pick<HrPerson, "lines">, sent: TimesheetConfirm): LineChange[] {
  const now = new Map(confirmLines(person).map((l) => [keyOf(l), l]));
  const old = new Map(sent.lines.map((l) => [keyOf(l), l]));
  const out: LineChange[] = [];
  for (const key of new Set([...old.keys(), ...now.keys()])) {
    const a = old.get(key);
    const b = now.get(key);
    if (a && b && round(a.minutes) === round(b.minutes) && round(a.night) === round(b.night)) continue;
    const l = (b ?? a)!;
    out.push({ sessionId: l.sessionId, role: l.role, before: a?.minutes ?? 0, after: b?.minutes ?? 0 });
  }
  return out;
}

export function confirmState(person: Pick<HrPerson, "lines">, sent: TimesheetConfirm | undefined): ConfirmState {
  if (!sent) return "none";
  return confirmChanges(person, sent).length > 0 ? "changed" : sent.status;
}

/** Tháng đầu tiên lấy xác nhận (tháng trước đó đã trả lương). */
export const CONFIRM_FROM = "2026-12";
/** Hết tháng mới xác nhận được (cùng luật với RPC 0280). */
export const canConfirmMonth = (month: string, today: string) => month >= CONFIRM_FROM && month < today.slice(0, 7);
