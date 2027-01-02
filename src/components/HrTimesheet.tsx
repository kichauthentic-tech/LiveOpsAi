import React, { useEffect, useMemo, useState } from "react";
import { ClipboardList, Download } from "lucide-react";
import type { BrandMonthlyCommitment, LiveSession, Talent } from "../types";
import { accountKeyOf, buildHrMonth, type HrPerson } from "../lib/hr/timesheet";
import { roomSpans, type LiveRoomSpan } from "../lib/hr/platformHours";
import { fetchBackfillPayloads } from "../lib/dataraw/backfillRooms";
import { platformOf, isScheduleOnly } from "../lib/reportPlatform";
import { addDays } from "../lib/dateUtils";
import { monthLastDay } from "../lib/roster/monthRules";
import { downloadHrWorkbook } from "../lib/hr/timesheetExport";
import { fetchBrandMonthlyCommitments } from "../lib/db/brandContracts";
import { xlsxFailText } from "../lib/exportXlsx";
import { defaultViewMonth } from "../lib/defaultMonth";
import { todayVn } from "../lib/performance/brandCommitment";
import { errorMessage } from "../lib/errorMessage";
import { fmtFixed, fmtMonth } from "../lib/format";
import { useToast } from "../hooks/useToast";
import { MonthPicker } from "./common/MonthPicker";
import { PageHeader } from "./common/PageHeader";
import { PlatformChip } from "./common/PlatformChip";
import { StatTile } from "./common/StatTile";
import { useTimesheetConfirms } from "../hooks/useTimesheetConfirms";
import { canConfirmMonth, confirmState } from "../lib/hr/confirm";
import { confirmColumn } from "./hr/ConfirmStatus";
import { DayGrid, PersonAccountMatrix, hText } from "./hr/TimesheetViews";

const TH = "py-2 px-2 font-semibold text-[var(--text-muted)] whitespace-nowrap";
const TD = "py-2 px-2";
const NUM = `${TD} text-right tabular-nums whitespace-nowrap`;

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

type View = "people" | "accounts" | "checks";

interface HrTimesheetProps {
  sessions: LiveSession[];
  talents: Talent[];
}

export const HrTimesheet: React.FC<HrTimesheetProps> = ({ sessions, talents }) => {
  const { showToast } = useToast();
  const [month, setMonth] = useState(() => defaultViewMonth(todayVn(), sessions));
  const [view, setView] = useState<View>("people");
  const [open, setOpen] = useState<string | null>(null);
  const [rooms, setRooms] = useState<{ month: string; byAccount: Map<string, LiveRoomSpan[]> } | null>(null);
  const [commitments, setCommitments] = useState<BrandMonthlyCommitment[]>([]);

  useEffect(() => {
    let alive = true;
    fetchBrandMonthlyCommitments()
      .then((c) => alive && setCommitments(c))
      .catch((e) => alive && showToast(`Không tải được giờ cam kết: ${errorMessage(e)}`));
    return () => {
      alive = false;
    };
  }, [showToast]);

  // Account có ca đã chạy trong tháng — chuỗi khoá ổn định để không tải lại mỗi lần `sessions` đổi.
  const accountKeys = useMemo(
    () => [...new Set(sessions.filter((s) => s.date.startsWith(month) && s.status === "Completed" && !s.isBackfill && !isScheduleOnly(s)).map(accountKeyOf))].sort().join(","),
    [sessions, month]
  );
  useEffect(() => {
    let alive = true;
    const keys = accountKeys ? accountKeys.split(",") : [];
    // Rộng thêm một ngày mỗi đầu: ca đêm cuối tháng chạy sang tháng sau.
    const from = addDays(`${month}-01`, -1);
    const to = addDays(monthLastDay(month), 1);
    Promise.all(
      keys.map(async (key) => {
        const [brandId, platform] = key.split("|");
        return [key, roomSpans(await fetchBackfillPayloads(brandId, platformOf({ platform: platform as LiveSession["platform"] }), from, to))] as const;
      })
    )
      .then((r) => alive && setRooms({ month, byAccount: new Map(r) }))
      .catch((e) => alive && showToast(`Không tải được giờ live từ Dữ Liệu Gốc: ${errorMessage(e)}`));
    return () => {
      alive = false;
    };
  }, [accountKeys, month, showToast]);

  const data = useMemo(
    () => buildHrMonth({ month, sessions, talents, commitments, rooms: rooms?.month === month ? rooms.byAccount : undefined }),
    [month, sessions, talents, commitments, rooms]
  );
  // Talent xác nhận giờ công (0280) — chỉ hỏi khi tháng đã hết.
  const { confirms: loaded, error: confirmError } = useTimesheetConfirms(month, canConfirmMonth(month, todayVn()));
  const confirms = canConfirmMonth(month, todayVn()) ? loaded : null;
  const states = confirms ? data.people.map((p) => confirmState(p, confirms.find((c) => c.talentId === p.talentId))) : [];
  const count = (s: (typeof states)[number]) => states.filter((x) => x === s).length;
  const disputes = (confirms ?? []).flatMap((c) => {
    const p = data.people.find((x) => x.talentId === c.talentId);
    // Đã sửa giờ sau khi báo sai ⇒ chờ người đó xác nhận lại, không còn là việc của HCNS.
    if (!p || confirmState(p, c) !== "disputed") return [];
    return c.disputes.map((d) => ({ ...d, name: p.name, line: p.lines.find((l) => l.sessionId === d.sessionId) }));
  });
  const todo = data.checks.length + disputes.length;
  const shifts = data.accounts.filter((x) => !isScheduleOnly(x)).reduce((a, x) => a + x.shifts, 0);
  const compared = data.accounts.reduce((a, x) => a + x.compared, 0);
  const total = (pick: (p: HrPerson) => number) => data.people.reduce((a, p) => a + pick(p), 0);

  function exportXlsx() {
    downloadHrWorkbook(data, month, confirms ?? []).catch((e) => showToast(xlsxFailText(e)));
  }

  const TABS: { id: View; label: string }[] = [
    { id: "people", label: "Nhân sự" },
    { id: "accounts", label: "Account" },
    { id: "checks", label: todo ? `Cần kiểm (${todo})` : "Cần kiểm" }
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ClipboardList}
        title="HCNS · Chấm công"
        description="Giờ công tháng của host và trợ live, lấy từ lịch ca và khai báo lúc giao ca. Giờ công tròn xuống mốc 5 phút; OT, về sớm, trễ dưới 5 phút thì bỏ qua."
        tabs={
          <div role="tablist" className="inline-flex rounded-xl border border-[var(--border)] p-0.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={view === t.id}
                onClick={() => setView(t.id)}
                className={`px-3 py-1 rounded-lg text-xs font-bold min-h-[28px] ${view === t.id ? "bg-[var(--surface)] text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        }
        actions={
          <>
            <MonthPicker value={month} onChange={setMonth} size="sm" />
            <button
              type="button"
              onClick={exportXlsx}
              disabled={data.people.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)] min-h-[32px] disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />Tải Excel
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile frame="card" label="Tổng giờ công" value={hText(total((p) => p.minutes))} hint={`${data.people.length} người`} />
        <StatTile frame="card" label="Giờ host" value={hText(total((p) => p.hostMinutes))} />
        <StatTile frame="card" label="Giờ trợ live" value={hText(total((p) => p.coHostMinutes))} />
        <StatTile frame="card" label="Giờ đêm" value={hText(total((p) => p.night))} hint="host sau 00:00, trợ sau 23:00" />
      </div>

      <section className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)]">
        {view === "checks" && shifts > 0 && (
          <p className="text-xs text-[var(--text-muted)] mb-3">
            Đã so {compared}/{shifts} ca với giờ live trong Dữ Liệu Gốc. Ca còn lại chờ file mới của sàn.
          </p>
        )}
        {(view === "checks" ? todo : data.people.length) === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            {view === "checks" ? `Tháng ${fmtMonth(month)} không có ca nào cần kiểm.` : `Tháng ${fmtMonth(month)} chưa có ca nào đã chạy.`}
          </p>
        ) : view === "people" ? (
          <div className="space-y-3">
            {confirms && (
              <p className="text-xs text-[var(--text-muted)]">
                Đã xác nhận <b className="text-[var(--text)]">{count("confirmed")}/{data.people.length}</b> người · Báo sai <b className="text-[var(--text)]">{count("disputed")}</b> · Chờ xác nhận lại <b className="text-[var(--text)]">{count("changed")}</b>
              </p>
            )}
            {confirmError && <p role="alert" className="text-xs text-rose-300">Chưa tải được phần xác nhận: {confirmError}</p>}
            <DayGrid people={data.people} accounts={data.accounts} month={month} open={open} onToggle={(id) => setOpen(open === id ? null : id)} status={confirms ? confirmColumn(confirms) : undefined} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              {view === "accounts" && (
                <>
                  <thead>
                    <tr className="text-left border-b border-[var(--border)]">
                      <th className={TH}>Brand · sàn</th>
                      {["Ca", "Giờ ca / cam kết", "Giờ host", "Giờ trợ live", "Ca không có trợ", "Ca đã so với sàn", "Sàn lệch giờ công"].map((c) => (
                        <th key={c} className={`${TH} text-right`}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-muted)]">
                    {data.accounts.map((a) => (
                      <tr key={a.key}>
                        <td className={`${TD} font-semibold text-[var(--text)]`}>
                          {a.brandName} <PlatformChip platform={a.platform as LiveSession["platform"]} />
                        </td>
                        <td className={NUM}>{a.shifts}</td>
                        <td className={NUM}>
                          {hText(a.caMinutes)} / {a.committedHours != null ? fmtFixed(a.committedHours, 0) : "—"}
                        </td>
                        <td className={NUM}>{hText(a.hostMinutes)}</td>
                        <td className={NUM}>{hText(a.coHostMinutes)}</td>
                        <td className={NUM}>{a.noAssistant || "—"}</td>
                        <td className={NUM}>{a.compared ? `${a.compared}/${a.shifts}` : "—"}</td>
                        <td className={NUM}>{a.compared ? `${a.platformDiff < 0 ? "−" : "+"}${Math.abs(Math.round(a.platformDiff))} phút` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {view === "checks" && (
                <>
                  <thead>
                    <tr className="text-left border-b border-[var(--border)]">
                      {["Ngày", "Ca", "Brand · sàn", "Host / Trợ", "Cần kiểm"].map((c) => (
                        <th key={c} className={TH}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-muted)]">
                    {disputes.map((d) => (
                      <tr key={`${d.name}|${d.sessionId}`}>
                        <td className={`${TD} whitespace-nowrap`}>{d.line ? dm(d.line.date) : "—"}</td>
                        <td className={`${TD} whitespace-nowrap`}>{d.line ? `${d.line.start}–${d.line.end}` : "—"}</td>
                        <td className={`${TD} text-[var(--text)]`}>
                          {d.line && <>{d.line.brandName} <PlatformChip platform={d.line.platform as LiveSession["platform"]} /></>}
                        </td>
                        <td className={TD}>{d.name}</td>
                        <td className={`${TD} text-rose-300`}>{d.name} báo sai: {d.note}</td>
                      </tr>
                    ))}
                    {data.checks.map((c) => (
                      <tr key={`${c.sessionId}|${c.reason}`}>
                        <td className={`${TD} whitespace-nowrap`}>{dm(c.date)}</td>
                        <td className={`${TD} whitespace-nowrap`}>{c.start}–{c.end}</td>
                        <td className={`${TD} text-[var(--text)]`}>
                          {c.brandName} <PlatformChip platform={c.platform as LiveSession["platform"]} />
                        </td>
                        <td className={TD}>{c.people || "—"}</td>
                        <td className={`${TD} text-amber-300`}>{c.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </table>
          </div>
        )}
      </section>

      {view === "accounts" && data.people.length > 0 && (
        <section className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] space-y-3">
          <h3 className="font-bold text-[var(--text)] text-base">Giờ công từng người theo account</h3>
          <PersonAccountMatrix people={data.people} accounts={data.accounts} />
        </section>
      )}
    </div>
  );
};
