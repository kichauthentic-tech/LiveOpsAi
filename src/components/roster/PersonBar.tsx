import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, UserCheck, X } from "lucide-react";
import { foldVi } from "../ui/SearchSelect";
import type { Talent } from "../../types";
import { talentShortName } from "../../lib/talentName";
import type { RosterRole } from "../../lib/roster/rules";

// Nút "Xếp theo người" dạng popover gọn: không đẩy lưới xuống, không chiếm cột trái bóp lưới.
// Chưa chọn người ⇒ bấm mở danh sách talent (xếp theo số ca đăng ký giảm dần).
// Đã chọn người ⇒ thành 1 cụm gọn ngay trên thanh công cụ: [Tên · giờ ▾] [Host|Trợ] [Xếp hết N ca] [×].

const fmtH = (h: number) => (Math.round(h * 10) / 10).toString().replace(".", ",");

interface Props {
  people: { talent: Talent; registered: number }[];
  personId: string;
  mode: "find" | "xep";
  onMode: (m: "find" | "xep") => void;
  role: RosterRole;
  onPerson: (id: string) => void;
  onRole: (r: RosterRole) => void;
  hours?: { placed: number; min: number; max: number; addIfAll: number };
  bulkCount: number;
  readOnly: boolean;
  busy: boolean;
  onBulk: () => void;
  onClose: () => void;
}

export const PersonBar: React.FC<Props> = ({ people, personId, mode, onMode, role, onPerson, onRole, hours, bulkCount, readOnly, busy, onBulk, onClose }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const q = foldVi(query.trim());
  const filtered = useMemo(() => {
    if (!q) return people;
    return people.filter(({ talent }) =>
      [talentShortName(talent), talent.name, talent.nickname].some((v) => !!v && foldVi(v).includes(q))
    );
  }, [people, q]);

  const selected = people.find((x) => x.talent.id === personId);

  return (
    <div ref={boxRef} className="relative inline-flex flex-wrap items-center gap-1.5 text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title="Chọn talent theo số ca đã đăng ký: lưới chỉ còn ca họ đăng ký / đang giữ, bấm ô để xếp hoặc bỏ"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-bold ${
          selected || open
            ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]"
            : "border-[var(--border)] bg-[var(--surface-base)] text-[var(--text-muted)] hover:text-[var(--text)]"
        }`}
      >
        <UserCheck className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
        {selected ? (
          <>
            <span>{talentShortName(selected.talent)}</span>
            {mode === "xep" && hours && (
              <span className="font-normal text-[var(--text-muted)] tabular-nums">
                · {fmtH(hours.placed)}/{hours.min}–{hours.max}h
              </span>
            )}
          </>
        ) : (
          <span>Tìm / Xếp theo người</span>
        )}
        <ChevronDown className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {selected && (
        <>
          <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group" aria-label="Chế độ lọc người">
            <button type="button" aria-pressed={mode === "find"} onClick={() => onMode("find")} className={`px-2 py-0.5 rounded-md ${mode === "find" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              Ca đang giữ
            </button>
            <button type="button" aria-pressed={mode === "xep"} onClick={() => onMode("xep")} className={`px-2 py-0.5 rounded-md ${mode === "xep" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              Xếp ca
            </button>
          </div>
          {mode === "xep" && (
            <>
              <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-base)] p-0.5 font-bold" role="group" aria-label="Vai xếp">
                {(["host", "co_host"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={role === r}
                    onClick={() => onRole(r)}
                    className={`px-2 py-0.5 rounded-md ${role === r ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
                  >
                    {r === "host" ? "Host" : "Trợ"}
                  </button>
                ))}
              </div>
              {bulkCount > 0 && (
                <button
                  type="button"
                  disabled={readOnly || busy}
                  onClick={onBulk}
                  title="Chỉ ô còn trống, không trùng giờ, không cảnh báo. Không thay người đã có."
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] font-black disabled:opacity-40"
                >
                  Xếp hết {bulkCount} ca
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => { setOpen(false); onClose(); }}
            aria-label="Thoát lọc theo người"
            className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Chọn talent để tìm ca hoặc xếp lịch"
          className="absolute left-0 top-full mt-1 z-30 w-[336px] max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden"
        >
          <div className="p-2 space-y-2 border-b border-[var(--border)]">
            <div className="grid grid-cols-2 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] p-0.5 text-2xs font-bold" role="group" aria-label="Chọn chế độ">
              <button type="button" aria-pressed={mode === "find"} onClick={() => onMode("find")} className={`px-2 py-1 rounded-md whitespace-nowrap ${mode === "find" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                Tìm ca đang giữ
              </button>
              <button type="button" aria-pressed={mode === "xep"} onClick={() => onMode("xep")} className={`px-2 py-1 rounded-md whitespace-nowrap ${mode === "xep" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
                Xếp theo đăng ký
              </button>
            </div>
            <label className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] focus-within:border-[var(--accent)]">
              <Search className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm tên talent…"
                aria-label="Tìm talent để xếp"
                className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")} aria-label="Xoá tìm kiếm" className="p-1.5 -m-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text)]">
                  <X className="w-3 h-3" />
                </button>
              )}
            </label>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border)]/50">
            {filtered.map(({ talent, registered }) => {
              const active = talent.id === personId;
              return (
                <button
                  key={talent.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onPerson(talent.id);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                    active ? "bg-[var(--accent)]/15 font-black text-[var(--text)]" : "text-[var(--text)] hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-bold">{talentShortName(talent)}</span>
                    <span className="ml-1.5 text-2xs font-medium text-[var(--text-faint)]">{talent.role === "Assistant" ? "Trợ" : "Host"}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-2xs font-bold tabular-nums ${registered > 0 ? "bg-[var(--success)]/15 text-[var(--success)]" : "text-[var(--text-faint)]"}`}>
                    {registered} đăng ký
                  </span>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <p className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">Không thấy talent nào khớp.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
