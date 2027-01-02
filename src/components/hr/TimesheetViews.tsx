import React from "react";
import { ChevronRight } from "lucide-react";
import type { LiveSession } from "../../types";
import { HEAVY_DAY_MIN, accountMinutes, type HrAccount, type HrLine, type HrPerson } from "../../lib/hr/timesheet";
import { fmtFixed } from "../../lib/format";
import { PlatformChip } from "../common/PlatformChip";

// Ba cách nhìn cùng một bảng công (02/01/2027, user chọn "kết hợp cả 3"): lưới người × ngày, lịch một người (mở từ tên), người × account.

/** 180 → "3", 155 → "2h35": giờ phút thật, không ra số lẻ kiểu 2,58. */
export const hText = (min: number) => (min === 0 ? "—" : `${fmtFixed(Math.floor(min / 60), 0)}${min % 60 ? `h${String(min % 60).padStart(2, "0")}` : ""}`);
const roleText = (r: HrLine["role"]) => (r === "host" ? "Host" : "Trợ live");
const dayTone = (min: number) => (min >= HEAVY_DAY_MIN ? "bg-amber-950 text-amber-300 font-bold" : min > 0 ? "bg-[var(--accent)]/15 text-[var(--text)]" : "text-[var(--text-faint)]");

/** Thứ của ngày 1: 0 = T2 … 6 = CN. */
const firstWeekday = (month: string) => (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
const WEEK = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const TH = "py-2 px-1 font-semibold text-[var(--text-muted)] whitespace-nowrap";
const STICKY = "sticky left-0 z-10 bg-[var(--surface)]";

export const PersonCalendar: React.FC<{ p: HrPerson; month: string; accounts: HrAccount[] }> = ({ p, month, accounts }) => {
  const facts: [string, number][] = [["Host", p.hostMinutes], ["Trợ live", p.coHostMinutes], ["Giờ đêm", p.night], ["OT", p.ot], ["Về sớm", p.early], ["Trễ", p.late]];
  const mine = accounts.map((a) => ({ a, min: accountMinutes(p, a.key) })).filter((x) => x.min > 0).sort((x, y) => y.min - x.min);
  return (
    <div className="p-3 space-y-3 bg-[var(--surface-base)] rounded-xl text-xs">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[var(--text-muted)]">
        <span className="font-semibold text-[var(--text)]">{p.fullName || p.name}</span>
        <span>{p.shifts} ca</span>
        {facts.filter(([, min]) => min > 0).map(([label, min]) => (
          <span key={label}>{label} <b className="text-[var(--text)] tabular-nums">{hText(min)}</b></span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {mine.map(({ a, min }) => (
          <span key={a.key} className="inline-flex items-center gap-1 text-[var(--text-muted)]">
            {a.brandName} <PlatformChip platform={a.platform as LiveSession["platform"]} /> <b className="text-[var(--text)] tabular-nums">{hText(min)}</b>
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:min-w-[640px]">
        {WEEK.map((w) => <div key={w} className="text-center text-[var(--text-muted)]">{w}</div>)}
        {Array.from({ length: firstWeekday(month) }, (_, i) => <div key={`blank-${i}`} />)}
        {p.days.map((min, i) => {
          const date = `${month}-${String(i + 1).padStart(2, "0")}`;
          return (
            <div key={date} className={`rounded-lg border border-[var(--border-muted)] p-1.5 min-h-[56px] ${min >= HEAVY_DAY_MIN ? "bg-amber-950" : "bg-[var(--surface)]"}`}>
              <div className="flex flex-col sm:flex-row sm:justify-between">
                <span className="text-[var(--text-muted)]">{i + 1}</span>
                {min > 0 && <b className={`tabular-nums ${min >= HEAVY_DAY_MIN ? "text-amber-300" : "text-[var(--text)]"}`}>{hText(min)}</b>}
              </div>
              {p.lines.filter((l) => l.date === date).map((l) => (
                <div key={`${l.sessionId}|${l.role}`} className="hidden sm:block mt-1 text-2xs leading-tight text-[var(--text-muted)]" title={`${roleText(l.role)} · ${l.platform} · ${hText(l.minutes)} giờ công`}>
                  <span className="tabular-nums">{l.start}–{l.end}</span> {l.brandName} · {roleText(l.role)}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Cột thêm ở cuối lưới (HCNS: kết quả xác nhận) + phần hiện khi mở một người. */
export interface RowStatus {
  label: string;
  cell: (p: HrPerson) => React.ReactNode;
  detail: (p: HrPerson) => React.ReactNode;
}

export const DayGrid: React.FC<{ people: HrPerson[]; accounts: HrAccount[]; month: string; open: string | null; onToggle: (id: string) => void; status?: RowStatus }> = ({ people, accounts, month, open, onToggle, status }) => {
  const days = people[0]?.days.length ?? 0;
  const first = firstWeekday(month);
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full text-xs tabular-nums">
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th className={`${TH} text-left ${STICKY}`}>Tên</th>
              {Array.from({ length: days }, (_, i) => (
                <th key={i} className={`${TH} text-center ${(first + i) % 7 === 6 ? "text-red-400" : ""}`} title={WEEK[(first + i) % 7]}>{i + 1}</th>
              ))}
              <th className={`${TH} text-right`}>Tổng</th>
              {status && <th className={`${TH} text-left pl-3`}>{status.label}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-muted)]">
            {people.map((p) => {
              const isOpen = open === p.talentId;
              return (
                <React.Fragment key={p.talentId}>
                  <tr>
                    <td className={`py-1 pr-2 font-semibold text-[var(--text)] whitespace-nowrap ${STICKY}`}>
                      <button type="button" onClick={() => onToggle(p.talentId)} aria-expanded={isOpen} className="inline-flex items-center gap-1 min-h-[24px] hover:text-[var(--accent-text)]">
                        <ChevronRight className={`w-3.5 h-3.5 transition-transform ${isOpen ? "rotate-90" : ""}`} />
                        {p.name}
                      </button>
                    </td>
                    {p.days.map((min, i) => (
                      <td key={i} className={`py-1 px-0.5 text-center min-w-[26px] ${min % 60 ? "text-2xs" : ""} ${dayTone(min)}`}>{min > 0 ? hText(min) : ""}</td>
                    ))}
                    <td className="py-1 pl-2 text-right font-bold text-[var(--text)]">{hText(p.minutes)}</td>
                    {status && <td className="py-1 pl-3 whitespace-nowrap">{status.cell(p)}</td>}
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={days + (status ? 3 : 2)} className="py-2 space-y-2">{status?.detail(p)}<PersonCalendar p={p} month={month} accounts={accounts} /></td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-4 text-2xs text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[var(--accent)]/15 border border-[var(--border)]" />Có ca</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-amber-950 border border-amber-300" />Từ {HEAVY_DAY_MIN / 60} giờ công một ngày</span>
      </div>
    </div>
  );
};

export const PersonAccountMatrix: React.FC<{ people: HrPerson[]; accounts: HrAccount[] }> = ({ people, accounts }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-xs tabular-nums">
      <thead>
        <tr className="border-b border-[var(--border)]">
          <th className={`${TH} text-left ${STICKY}`}>Tên</th>
          {accounts.map((a) => (
            <th key={a.key} className={`${TH} text-right`}>{a.brandName} <PlatformChip platform={a.platform as LiveSession["platform"]} /></th>
          ))}
          <th className={`${TH} text-right`}>Tổng</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border-muted)]">
        {people.map((p) => {
          const row = accounts.map((a) => accountMinutes(p, a.key));
          const top = Math.max(...row);
          return (
            <tr key={p.talentId}>
              <td className={`py-1.5 pr-2 font-semibold text-[var(--text)] whitespace-nowrap ${STICKY}`}>{p.name}</td>
              {row.map((min, i) => (
                <td key={accounts[i].key} className={`py-1.5 px-1 text-right ${min > 0 && min === top ? "font-bold text-[var(--text)] bg-[var(--accent)]/15" : min > 0 ? "text-[var(--text)]" : "text-[var(--text-faint)]"}`}>{hText(min)}</td>
              ))}
              <td className="py-1.5 pl-2 text-right font-bold text-[var(--text)]">{hText(p.minutes)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
