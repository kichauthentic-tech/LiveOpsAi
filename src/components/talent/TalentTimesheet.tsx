import React, { useMemo, useState } from "react";
import { CheckCircle2, Flag } from "lucide-react";
import type { LiveSession, Talent } from "../../types";
import { buildHrMonth, type HrLine, type HrPerson } from "../../lib/hr/timesheet";
import { CONFIRM_FROM, CONFIRM_LABEL, canConfirmMonth, confirmChanges, confirmLines, confirmState, type TimesheetConfirm } from "../../lib/hr/confirm";
import { submitMyTimesheet } from "../../lib/db/timesheetConfirms";
import { isMine } from "../../lib/talent/myShifts";
import { errorMessage } from "../../lib/errorMessage";
import { fmtDateVn } from "../../lib/format";
import { PlatformChip } from "../common/PlatformChip";
import { StatTile } from "../common/StatTile";
import { DayGrid, PersonAccountMatrix, PersonCalendar, hText } from "../hr/TimesheetViews";

// Bảng công của CHÍNH talent (03/01/2027): cùng số và cùng 3 cách nhìn với tab HCNS (buildHrMonth), thêm danh sách từng ca để báo sai.
// Chỉ giờ, không có tiền; không thấy người khác. Xác nhận gửi về HCNS qua 0280.

interface Props {
  sessions: LiveSession[];
  talents: Talent[];
  myTalentId?: string;
  month: string;
  today: string;
  /** null = đang tải hoặc DB chưa có 0280 ⇒ không hiện phần xác nhận. */
  confirms: TimesheetConfirm[] | null;
  confirmError?: string;
  onConfirmed: (c: TimesheetConfirm) => void;
}

type View = "calendar" | "days" | "accounts" | "shifts";
const VIEWS: [View, string][] = [["calendar", "Lịch"], ["days", "Theo ngày"], ["accounts", "Theo account"], ["shifts", "Từng ca"]];
const roleText = (r: HrLine["role"]) => (r === "host" ? "Host" : "Trợ live");
const BTN = "inline-flex items-center justify-center gap-1.5 min-h-10 px-3 rounded-xl text-xs font-bold disabled:opacity-50";

/** "OT 15' · về sớm 30'" */
const declared = (l: HrLine) => [l.ot > 0 && `OT ${l.ot}'`, l.early > 0 && `về sớm ${l.early}'`, l.late > 0 && `trễ ${l.late}'`].filter(Boolean).join(" · ");

export const TalentTimesheet: React.FC<Props> = ({ sessions, talents, myTalentId, month, today, confirms, confirmError, onConfirmed }) => {
  const [view, setView] = useState<View>("calendar");
  const data = useMemo(
    () => buildHrMonth({ month, sessions: sessions.filter((s) => s.date <= today && isMine(s, myTalentId)), talents, commitments: [] }),
    [month, sessions, talents, myTalentId, today]
  );
  const me = data.people.find((p) => p.talentId === myTalentId);
  const accounts = useMemo(() => data.accounts.filter((a) => me?.lines.some((l) => l.accountKey === a.key)), [data, me]);
  const sent = confirms?.find((c) => c.talentId === myTalentId);

  if (!me) return <p className="p-6 text-center text-xs text-[var(--text-muted)]">Tháng này chưa có giờ công.</p>;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile frame="card" label="Tổng giờ công" value={hText(me.minutes)} hint={`${me.shifts} ca`} />
        <StatTile frame="card" label="Giờ host" value={hText(me.hostMinutes)} />
        <StatTile frame="card" label="Giờ trợ live" value={hText(me.coHostMinutes)} />
        <StatTile frame="card" label="Giờ đêm" value={hText(me.night)} hint="host sau 00:00, trợ sau 23:00" />
      </div>

      {/* key: đổi tháng hoặc có bản gửi mới thì bỏ phần đang chọn dở. */}
      <ConfirmPanel key={`${month}|${sent?.submittedAt ?? ""}`} me={me} month={month} today={today} sent={sent} ready={confirms !== null} error={confirmError} onConfirmed={onConfirmed}>
        {(picker) => (
          <section className="bg-[var(--surface)] p-3 sm:p-5 rounded-2xl border border-[var(--border)] space-y-3">
            <div className="flex rounded-lg border border-[var(--border)] overflow-hidden w-fit max-w-full" role="group" aria-label="Cách xem bảng công">
              {VIEWS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={(picker ? "shifts" : view) === id} disabled={!!picker && id !== "shifts"} onClick={() => setView(id)} className={`min-h-10 px-2.5 sm:px-3 text-xs font-bold disabled:opacity-50 ${(picker ? "shifts" : view) === id ? "seg-on" : "text-[var(--text-muted)]"}`}>
                  {label}
                </button>
              ))}
            </div>
            {picker || view === "shifts" ? (
              <ShiftList me={me} picker={picker} sent={sent} />
            ) : view === "calendar" ? (
              <PersonCalendar p={me} month={month} accounts={accounts} />
            ) : view === "days" ? (
              <DayGrid people={[me]} accounts={accounts} month={month} open={null} onToggle={() => setView("calendar")} />
            ) : (
              <PersonAccountMatrix people={[me]} accounts={accounts} />
            )}
          </section>
        )}
      </ConfirmPanel>
    </div>
  );
};

interface Picker {
  notes: Record<string, string>;
  toggle: (sessionId: string) => void;
  write: (sessionId: string, note: string) => void;
}

const ConfirmPanel: React.FC<{
  me: HrPerson;
  month: string;
  today: string;
  sent: TimesheetConfirm | undefined;
  ready: boolean;
  error?: string;
  onConfirmed: (c: TimesheetConfirm) => void;
  children: (picker: Picker | null) => React.ReactNode;
}> = ({ me, month, today, sent, ready, error, onConfirmed, children }) => {
  // null = không ở chế độ báo sai; có khoá = ca đang được đánh dấu sai.
  const [notes, setNotes] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const state = confirmState(me, sent);
  const changes = sent ? confirmChanges(me, sent) : [];
  const monthText = `tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`;
  const lineOf = (id: string) => me.lines.find((l) => l.sessionId === id);

  async function send(disputes: { sessionId: string; note: string }[]) {
    setBusy(true);
    setFailed("");
    try {
      onConfirmed(await submitMyTimesheet(month, confirmLines(me), disputes));
    } catch (e) {
      setFailed(errorMessage(e));
      setBusy(false);
    }
  }

  const picked = Object.entries(notes ?? {});
  const missingNote = picked.some(([, note]) => !note.trim());
  const picker: Picker | null = notes && {
    notes,
    toggle: (id) => setNotes((n) => {
      const next = { ...n };
      if (id in next) delete next[id];
      else next[id] = "";
      return next;
    }),
    write: (id, note) => setNotes((n) => ({ ...n, [id]: note }))
  };

  return (
    <>
      {error && <p role="alert" className="text-xs text-rose-300 px-1">Chưa tải được phần xác nhận: {error}</p>}
      {ready && month >= CONFIRM_FROM && (
        <section aria-label="Xác nhận giờ công" className={`p-4 rounded-2xl border bg-[var(--surface)] space-y-3 ${state === "confirmed" ? "border-emerald-500/40" : "border-amber-500/40"}`}>
          {!canConfirmMonth(month, today) ? (
            <p className="text-xs text-[var(--text-muted)]">Hết tháng thì xác nhận được giờ công {monthText}.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto text-sm font-bold text-[var(--text)]">
                  {state === "none" ? `Giờ công ${monthText} của bạn đúng chưa?` : CONFIRM_LABEL[state]}
                  {sent && <span className="block text-2xs font-normal text-[var(--text-muted)]">Gửi HCNS lúc {new Date(sent.submittedAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</span>}
                </p>
                {notes ? (
                  <>
                    <button type="button" onClick={() => setNotes(null)} disabled={busy} className={`${BTN} border border-[var(--border)] text-[var(--text-muted)]`}>Bỏ</button>
                    <button type="button" onClick={() => void send(picked.map(([sessionId, note]) => ({ sessionId, note: note.trim() })))} disabled={busy || picked.length === 0 || missingNote} className={`${BTN} bg-amber-600 text-white`}>
                      Gửi {picked.length || ""} ca báo sai
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => setNotes(Object.fromEntries((state === "disputed" ? sent!.disputes : []).map((d) => [d.sessionId, d.note])))} disabled={busy} className={`${BTN} border border-[var(--border)] text-[var(--text)]`}>
                      <Flag className="w-3.5 h-3.5" />Báo sai
                    </button>
                    {state !== "confirmed" && (
                      <button type="button" onClick={() => void send([])} disabled={busy} className={`${BTN} bg-[var(--accent)] text-[var(--accent-contrast)]`}>
                        <CheckCircle2 className="w-3.5 h-3.5" />Xác nhận {hText(me.minutes)}
                      </button>
                    )}
                  </>
                )}
              </div>
              {notes && <p className="text-xs text-[var(--text-muted)]">Chọn ca sai ở danh sách dưới và ghi rõ sai ở đâu.</p>}
              {state === "changed" && !notes && (
                <ul className="text-xs text-[var(--text-muted)] space-y-0.5">
                  {changes.slice(0, 8).map((c) => {
                    const l = lineOf(c.sessionId);
                    return (
                      <li key={`${c.sessionId}|${c.role}`}>
                        {l ? `${fmtDateVn(l.date, false)} ${l.start} ${l.brandName}` : "Ca đã bỏ khỏi bảng công"} · {roleText(c.role)}: {hText(c.before)} → <b className="text-[var(--text)]">{hText(c.after)}</b>
                      </li>
                    );
                  })}
                  {changes.length > 8 && <li>và {changes.length - 8} ca khác</li>}
                </ul>
              )}
              {failed && <p role="alert" className="text-xs text-rose-300">Chưa gửi được: {failed}</p>}
            </>
          )}
        </section>
      )}
      {children(picker)}
    </>
  );
};

const ShiftList: React.FC<{ me: HrPerson; picker: Picker | null; sent: TimesheetConfirm | undefined }> = ({ me, picker, sent }) => {
  const told = new Map((sent?.disputes ?? []).map((d) => [d.sessionId, d.note]));
  return (
    <ul className="divide-y divide-[var(--border-muted)] text-xs">
      {me.lines.map((l, i) => {
        const on = !!picker && l.sessionId in picker.notes;
        // Một ca đứng cả hai vai có hai dòng: ô ghi chú chỉ ở dòng đầu.
        const firstOfShift = me.lines.findIndex((x) => x.sessionId === l.sessionId) === i;
        const note = told.get(l.sessionId);
        return (
          <li key={`${l.sessionId}|${l.role}|${i}`} className="py-2 space-y-1.5">
            <div className="flex items-center gap-2">
              {picker && (
                <input type="checkbox" checked={on} onChange={() => picker.toggle(l.sessionId)} aria-label={`Ca ${fmtDateVn(l.date, false)} ${l.start} sai giờ công`} className="w-5 h-5 shrink-0 accent-[var(--accent)]" />
              )}
              <div className="min-w-0 mr-auto">
                <p className="font-bold text-[var(--text)] tabular-nums">{fmtDateVn(l.date, false)} · {l.start}–{l.end}</p>
                <p className="text-[var(--text-muted)]">
                  {l.brandName} <PlatformChip platform={l.platform as LiveSession["platform"]} /> {roleText(l.role)}{declared(l) && ` · ${declared(l)}`}
                </p>
              </div>
              <b className="tabular-nums text-sm text-[var(--text)] shrink-0">{hText(l.minutes)}</b>
            </div>
            {on && firstOfShift && (
              <input
                type="text"
                value={picker!.notes[l.sessionId]}
                maxLength={500}
                onChange={(e) => picker!.write(l.sessionId, e.target.value)}
                aria-label={`Sai ở đâu, ca ${fmtDateVn(l.date, false)} ${l.start}`}
                placeholder="VD: live bù tới 14:15, thiếu 15 phút"
                className="w-full min-h-10 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
            )}
            {!picker && note && firstOfShift && <p className="text-amber-300">Bạn báo: {note}</p>}
          </li>
        );
      })}
    </ul>
  );
};
