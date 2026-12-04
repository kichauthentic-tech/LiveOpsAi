import React, { useState } from "react";
import { PlatformChip } from "../common/PlatformChip";
import type { RosterShift } from "../../lib/roster/rules";
import type { NeedFilter, NeedKind } from "../../lib/roster/vacancies";
import { dayLabel } from "./ShiftPanel";

// Bộ lọc "Ca thiếu người" của Điều Phối Lịch Live (04/12): thay lưới tuần bằng danh sách CẢ THÁNG các ca còn trống vai, nhóm theo ngày.
// Bấm một ca ⇒ nhảy tới tuần của ca và mở ngăn chi tiết để chọn người; xếp xong ca tự rời danh sách.

type Short = RosterShift & { needs: NeedKind[] };

interface Props {
  list: readonly Short[];
  monthLabel: string;
  today: string;
  selectedKey: string | null;
  nameOf: (id: string) => string;
  onOpen: (key: string, date: string) => void;
}

const NEEDS: { key: NeedFilter; label: string }[] = [
  { key: "all", label: "Cả hai" },
  { key: "host", label: "Thiếu host" },
  { key: "co_host", label: "Thiếu trợ" }
];

export const ShortShiftList: React.FC<Props> = ({ list, monthLabel, today, selectedKey, nameOf, onOpen }) => {
  const [need, setNeed] = useState<NeedFilter>("all");
  const shown = need === "all" ? list : list.filter((s) => s.needs.includes(need));
  const dates = [...new Set(shown.map((s) => s.date))];
  const count = (n: NeedFilter) => (n === "all" ? list.length : list.filter((s) => s.needs.includes(n)).length);

  return (
    <div className="space-y-3" aria-label="Ca thiếu người trong tháng">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-black text-[var(--text)]">
          {monthLabel}: {list.length} ca thiếu người
        </span>
        <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-1 font-bold" role="group" aria-label="Thiếu vai nào">
          {NEEDS.map((n) => (
            <button key={n.key} type="button" aria-pressed={need === n.key} onClick={() => setNeed(n.key)} className={`px-2.5 py-1 rounded-lg tabular-nums ${need === n.key ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              {n.label} ({count(n.key)})
            </button>
          ))}
        </div>
        <span className="text-2xs text-[var(--text-muted)]">Từ hôm nay · bấm ca để chọn người</span>
      </div>
      {dates.length === 0 ? (
        <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] p-6 text-center text-sm text-[var(--text-muted)]">
          {list.length === 0 ? "Tháng này không còn ca nào thiếu người." : "Không có ca nào khớp bộ lọc."}
        </p>
      ) : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
          {dates.map((date) => {
            const xs = shown.filter((s) => s.date === date);
            const isToday = date === today;
            return (
              <section key={date} aria-label={dayLabel(date)} className={`min-w-0 overflow-hidden rounded-2xl border ${isToday ? "border-[var(--accent)]" : "border-[var(--border)]"} bg-[var(--surface-elevated)]`}>
                <h3 className={`flex items-baseline gap-2 px-3 py-2 border-b border-[var(--border)] text-sm font-black ${isToday ? "text-[var(--accent-text)]" : "text-[var(--text)]"}`}>
                  {isToday ? "Hôm nay" : dayLabel(date)}
                  <span className="ml-auto text-2xs font-bold text-[var(--text-faint)]">{xs.length} ca</span>
                </h3>
                <div className="p-1.5 space-y-1.5">
                  {xs.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => onOpen(s.key, s.date)}
                      aria-pressed={selectedKey === s.key}
                      className={`w-full text-left rounded-xl border px-2.5 py-2 text-xs hover:border-[var(--accent)] ${selectedKey === s.key ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-[var(--surface)]"}`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-sm font-black text-[var(--text)]">
                          {s.startTime.slice(0, 5)}–{s.endTime.slice(0, 5)}
                        </span>
                        <span className="min-w-0 truncate font-bold text-[var(--text)]">{s.brandName}</span>
                        <PlatformChip platform={s.platform} className="ml-auto shrink-0" />
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1">
                        {s.needs.map((n) => (
                          <span key={n} className="whitespace-nowrap text-2xs font-bold px-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300">
                            {n === "host" ? "Thiếu host" : "Thiếu trợ"}
                          </span>
                        ))}
                        {s.hostId && <span className="text-2xs text-[var(--text-muted)]">Host {nameOf(s.hostId)}</span>}
                        {s.coHostId && <span className="text-2xs text-[var(--text-muted)]">{s.hostId ? "· " : ""}Trợ {nameOf(s.coHostId)}</span>}
                        <span
                          className={`ml-auto text-2xs font-bold ${s.registrants.length > 0 ? "text-emerald-300" : "text-[var(--text-faint)]"}`}
                          title={s.registrants.length > 0 ? `Đã báo rảnh: ${s.registrants.map(nameOf).join(", ")}` : "Chưa ai đăng ký ca này"}
                        >
                          {s.kind === "open" ? (s.drafted ? "Nháp" : "Chưa xếp") : "Đã chốt"} · ĐK {s.registrants.length}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
