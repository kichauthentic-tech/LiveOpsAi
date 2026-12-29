import React, { useMemo, useRef, useState } from "react";
import type { Talent } from "../../types";
import { addDays, getTodayDate } from "../../lib/dateUtils";
import { talentShortName } from "../../lib/talentName";
import { getBrandTheme } from "../../lib/brandTheme";
import { PlatformLogo } from "../ui/PlatformLogo";
import { shiftHours, worstSeverity, type RosterAnalysis, type RosterRules, type RosterShift } from "../../lib/roster/rules";
import { dayLabel } from "./ShiftPanel";

// Cách xem "Theo người" (hàng = talent, cột = 7 ngày): trả lời nhanh ai quá tải, ai còn rảnh, ai trống cả tuần.

const fmtH = (h: number) => (Math.round(h * 10) / 10).toString().replace(".", ",");
const shortClock = (t: string) => (t.slice(3, 5) === "00" ? `${Number(t.slice(0, 2))}h` : t.slice(0, 5));

interface Props {
  weekStart: string;
  month?: string;
  shifts: RosterShift[];
  talents: readonly Talent[];
  analysis: RosterAnalysis;
  rules: RosterRules;
  selectedKey: string | null;
  compact?: boolean;
  onSelect: (key: string) => void;
}

export const PersonWeekGrid: React.FC<Props> = ({ weekStart, month, shifts, talents, analysis, rules, selectedKey, compact = true, onSelect }) => {
  const today = getTodayDate();
  const [roleFilter, setRoleFilter] = useState<"all" | "Host" | "Assistant">("all");
  const [showIdle, setShowIdle] = useState(false);
  const headRef = useRef<HTMLDivElement>(null);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const outside = (d: string) => !!month && d.slice(0, 7) !== month;

  const { busyRows, idleRows } = useMemo(() => {
    const byPerson = new Map<string, { shift: RosterShift; role: "host" | "co_host" }[]>();
    for (const s of shifts) {
      if (s.hostId) byPerson.set(s.hostId, [...(byPerson.get(s.hostId) ?? []), { shift: s, role: "host" }]);
      if (s.coHostId) byPerson.set(s.coHostId, [...(byPerson.get(s.coHostId) ?? []), { shift: s, role: "co_host" }]);
    }
    const pool = talents
      .filter((t) => (t.role === "Host" || t.role === "Assistant") && (roleFilter === "all" || t.role === roleFilter))
      .map((t) => {
        const list = (byPerson.get(t.id) ?? []).sort((a, b) => a.shift.date.localeCompare(b.shift.date) || a.shift.startTime.localeCompare(b.shift.startTime));
        const hrs = analysis.weekHours.get(t.id) ?? list.reduce((sum, x) => sum + shiftHours(x.shift), 0);
        return { talent: t, list, hrs };
      });
    const busy = pool.filter((r) => r.list.length > 0).sort((a, b) => b.hrs - a.hrs || talentShortName(a.talent).localeCompare(talentShortName(b.talent), "vi"));
    const idle = pool.filter((r) => r.list.length === 0).sort((a, b) => talentShortName(a.talent).localeCompare(talentShortName(b.talent), "vi"));
    return { busyRows: busy, idleRows: idle };
  }, [shifts, talents, analysis, roleFilter]);

  const rows = showIdle ? [...busyRows, ...idleRows] : busyRows;
  const labelW = compact ? 136 : 168;
  const colW = compact ? 116 : 160;
  const gridStyle = { minWidth: labelW + days.length * colW, gridTemplateColumns: `${labelW}px repeat(${days.length}, minmax(${colW}px, 1fr))` };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group" aria-label="Lọc vai theo người">
          {(
            [
              ["all", "Tất cả"],
              ["Host", "Host"],
              ["Assistant", "Trợ live"]
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={roleFilter === k} onClick={() => setRoleFilter(k)} className={`px-2.5 py-1 rounded-lg ${roleFilter === k ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              {l}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-[var(--text-muted)] tabular-nums">
          <span>
            <b className="text-[var(--text)]">{busyRows.length}</b> người có ca · <b className="text-[var(--text)]">{idleRows.length}</b> người trống tuần
          </span>
          {idleRows.length > 0 && (
            <button type="button" aria-pressed={showIdle} onClick={() => setShowIdle((v) => !v)} className="px-2.5 py-1 rounded-lg border border-[var(--border)] font-bold text-[var(--text)] hover:border-[var(--accent)]">
              {showIdle ? "Ẩn người trống tuần" : `Hiện ${idleRows.length} người trống tuần`}
            </button>
          )}
        </div>
      </div>

      <div className="@container rounded-xl border border-[var(--border)]">
        <div ref={headRef} className="sticky -top-3 sm:-top-6 z-20 overflow-hidden rounded-t-[11px] bg-[var(--surface-elevated)]">
          <div className="grid" style={gridStyle}>
            <div className="sticky left-0 z-10 bg-[var(--surface-elevated)] px-2 py-2 text-xs font-bold text-[var(--text-muted)] border-b border-r border-[var(--border)]">Nhân sự</div>
            {days.map((d) => {
              const isToday = d === today;
              return (
                <div key={d} className={`px-2 py-2 text-xs font-bold border-b border-r border-[var(--border)] flex items-center justify-between gap-1 ${outside(d) ? "bg-[var(--surface-elevated)] text-[var(--text-faint)] opacity-50" : isToday ? "bg-[var(--accent)]/15 text-[var(--accent-text)]" : "bg-[var(--surface-elevated)] text-[var(--text)]"}`}>
                  <span>{dayLabel(d)}</span>
                  {isToday && <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-2xs font-black leading-none text-[var(--accent-contrast)]">Hôm nay</span>}
                </div>
              );
            })}
          </div>
        </div>

        <div className={`overflow-x-auto ${compact ? "@min-[950px]:overflow-x-visible" : "@min-[1288px]:overflow-x-visible"}`} onScroll={(e) => { if (headRef.current) headRef.current.scrollLeft = e.currentTarget.scrollLeft; }}>
          <div className="grid" style={gridStyle}>
            {rows.map(({ talent, list, hrs }, rowIdx) => {
              const over = hrs > rules.maxWeekHours;
              const warn = hrs > rules.warnWeekHours;
              const pct = Math.min(100, (hrs / Math.max(rules.maxWeekHours, 1)) * 100);
              const zebra = rowIdx % 2 === 1 ? "bg-[var(--surface-elevated)]/25" : "";
              return (
                <React.Fragment key={talent.id}>
                  <div className="sticky left-0 z-10 bg-[var(--surface-elevated)] px-2 py-2 border-b border-r border-[var(--border)] text-xs">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-black text-[var(--text)] truncate" title={talentShortName(talent)}>
                        {talentShortName(talent)}
                      </span>
                      <span className="text-2xs text-[var(--text-faint)] shrink-0">{talent.role === "Assistant" ? "Trợ" : "Host"}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5" title={`Tổng giờ tuần: ${fmtH(hrs)}h / tối đa ${rules.maxWeekHours}h (${list.length} ca)`}>
                      <span className="flex-1 h-1.5 rounded-full bg-[var(--surface-base)] overflow-hidden">
                        <i className={`block h-full ${over ? "bg-[var(--danger)]" : warn ? "bg-[var(--warning)]" : "bg-[var(--success)]"}`} style={{ width: `${pct}%` }} />
                      </span>
                      <span className={`text-2xs font-bold tabular-nums shrink-0 ${over ? "text-[var(--danger)]" : warn ? "text-[var(--warning)]" : "text-[var(--text-muted)]"}`}>
                        {fmtH(hrs)}h
                      </span>
                    </div>
                  </div>
                  {days.map((d) => {
                    if (outside(d)) return <div key={d} aria-hidden className="border-b border-r border-[var(--border)] bg-[var(--surface-elevated)]/40" />;
                    const dayItems = list.filter((x) => x.shift.date === d);
                    const isToday = d === today;
                    return (
                      <div key={d} className={`p-1.5 border-b border-r border-[var(--border)] space-y-1.5 min-w-0 ${isToday ? "bg-[var(--accent)]/[0.04]" : zebra}`}>
                        {dayItems.map(({ shift: s, role }) => {
                          const sev = worstSeverity(analysis.byShift.get(s.key)) ?? "ok";
                          const brandColor = getBrandTheme(s.brandName).accent;
                          const hasAlert = sev === "block" || sev === "hole" || sev === "warn";
                          return (
                            <button
                              key={`${s.key}|${role}`}
                              type="button"
                              onClick={() => onSelect(s.key)}
                              title={`${s.brandName} ${s.platform} · ${s.startTime}–${s.endTime} (${role === "host" ? "Host" : "Trợ"}${s.kind === "open" ? ", nháp" : ""})`}
                              style={
                                hasAlert
                                  ? undefined
                                  : {
                                      backgroundColor: `color-mix(in srgb, ${brandColor} 12%, var(--surface-base))`,
                                      borderLeftColor: brandColor
                                    }
                              }
                              className={`block w-full text-left rounded-lg border border-l-[3px] px-1.5 py-1.5 text-2xs leading-tight transition-colors hover:brightness-95 dark:hover:brightness-110 ${selectedKey === s.key ? "ring-2 ring-[var(--accent)]" : ""} ${s.kind === "open" ? "border-dashed border-[var(--text-faint)]" : "border-[var(--border)]"} ${sev === "block" || sev === "hole" ? "bg-[var(--danger)]/12 border-l-[var(--danger)]" : sev === "warn" ? "bg-[var(--warning)]/12 border-l-[var(--warning)]" : ""}`}
                            >
                              <span className="flex items-center justify-between gap-1">
                                <span className="font-mono font-bold text-[var(--text)] whitespace-nowrap">{shortClock(s.startTime)}–{shortClock(s.endTime)}</span>
                                <span className={`shrink-0 rounded px-1 py-0.5 text-2xs font-black leading-none ${role === "host" ? "bg-[var(--accent)]/20 text-[var(--accent-text)]" : "bg-[var(--surface-elevated)] text-[var(--text-muted)]"}`}>
                                  {role === "host" ? "Host" : "Trợ"}
                                </span>
                              </span>
                              <span className="mt-1 flex items-center justify-between gap-1">
                                <span className="truncate font-black text-[var(--text)]">{s.brandName}</span>
                                <span className="shrink-0 inline-flex items-center gap-1">
                                  {s.kind === "open" && <span className="text-[var(--accent-text)] font-bold">nháp</span>}
                                  <PlatformLogo platform={s.platform} size="xs" />
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            })}
            {rows.length === 0 && (
              <div className="col-span-full px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Chưa có ai được xếp ca trong tuần này.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
