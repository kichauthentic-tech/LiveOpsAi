import React from "react";
import { AlertTriangle, UserPlus } from "lucide-react";
import { PlatformChip } from "../common/PlatformChip";
import { getBrandTheme } from "../../lib/brandTheme";
import type { RosterAnalysis, RosterRole, RosterShift } from "../../lib/roster/rules";
import { dayLabel } from "./ShiftPanel";

// Hàng đợi ca cần xử lý đặt cạnh lưới khi lọc "Thiếu người" hoặc "Có lỗi":
// liệt kê ca theo thứ tự ngày/giờ để trainer bấm xếp lần lượt không phải dò trên lưới.

interface Props {
  mode: "short" | "issues";
  shifts: RosterShift[];
  analysis: RosterAnalysis;
  selectedKey: string | null;
  readOnly: boolean;
  onSelect: (key: string) => void;
  onQuickPick?: (key: string, role: RosterRole, anchor: HTMLElement) => void;
}

export const TriageQueue: React.FC<Props> = ({ mode, shifts, analysis, selectedKey, readOnly, onSelect, onQuickPick }) => {
  const ordered = [...shifts].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.brandName.localeCompare(b.brandName));

  return (
    <aside className="w-full lg:w-[310px] shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] flex flex-col max-h-[72vh]" aria-label="Hàng đợi ca cần xử lý">
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border)]">
        <h3 className="flex items-center gap-1.5 text-xs font-black text-[var(--text)]">
          {mode === "short" ? <UserPlus className="w-3.5 h-3.5 text-[var(--warning)]" /> : <AlertTriangle className="w-3.5 h-3.5 text-[var(--danger)]" />}
          {mode === "short" ? "Ca thiếu người tuần này" : "Ca có lỗi / cảnh báo"}
        </h3>
        <span className="text-2xs font-bold tabular-nums text-[var(--text-muted)]">{ordered.length} ca</span>
      </div>
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border)]">
        {ordered.map((s) => {
          const issues = analysis.byShift.get(s.key) ?? [];
          const needRole: RosterRole = !s.hostId ? "host" : "co_host";
          const missingLabel = !s.hostId ? "Thiếu host" : !s.coHostId && !s.noAssistant ? "Thiếu trợ" : "";
          const active = selectedKey === s.key;
          return (
            <div key={s.key} className={`p-2.5 space-y-1.5 text-xs ${active ? "bg-[var(--accent)]/10" : "hover:bg-[var(--surface-hover)]"}`}>
              <div className="flex items-center justify-between gap-1.5">
                <button type="button" onClick={() => onSelect(s.key)} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-1.5 font-bold text-[var(--text)]">
                    <i className="inline-block h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: getBrandTheme(s.brandName).accent }} aria-hidden="true" />
                    <span className="truncate">{s.brandName}</span>
                    <PlatformChip platform={s.platform} />
                  </span>
                  <span className="block text-2xs text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                    {dayLabel(s.date)} · {s.startTime}–{s.endTime}
                    {s.registrants.length > 0 && <span className="font-sans text-[var(--success)]"> · {s.registrants.length} đăng ký</span>}
                  </span>
                </button>
                {!readOnly && mode === "short" && onQuickPick && !s.segmented ? (
                  <button
                    type="button"
                    onClick={(e) => onQuickPick(s.key, needRole, e.currentTarget)}
                    className="shrink-0 px-2 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-2xs font-black"
                  >
                    Xếp {needRole === "host" ? "host" : "trợ"}
                  </button>
                ) : (
                  <button type="button" onClick={() => onSelect(s.key)} className="shrink-0 px-2 py-1 rounded-lg border border-[var(--border)] text-2xs font-bold text-[var(--text)] hover:border-[var(--accent)]">
                    Mở ca
                  </button>
                )}
              </div>
              {missingLabel && mode === "short" && (
                <p className={`text-2xs font-bold ${!s.hostId ? "text-[var(--danger)]" : "text-[var(--warning)]"}`}>
                  {missingLabel}
                  {s.kind === "open" ? (s.drafted ? " · nháp" : " · ca mở") : " · đã công bố"}
                </p>
              )}
              {issues.length > 0 && mode === "issues" && (
                <ul className="space-y-0.5 text-2xs">
                  {issues.slice(0, 2).map((i, idx) => (
                    <li key={idx} className={i.severity === "warn" ? "text-[var(--warning)]" : "text-[var(--danger)]"}>
                      • {i.text}
                    </li>
                  ))}
                  {issues.length > 2 && <li className="text-[var(--text-faint)]">+{issues.length - 2} cảnh báo khác</li>}
                </ul>
              )}
            </div>
          );
        })}
        {ordered.length === 0 && <p className="p-4 text-center text-xs text-[var(--text-muted)]">Không còn ca nào cần xử lý.</p>}
      </div>
    </aside>
  );
};
