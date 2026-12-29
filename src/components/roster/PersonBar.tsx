import React from "react";
import { X } from "lucide-react";
import type { RosterRole } from "../../lib/roster/rules";

// Thanh ngữ cảnh khi đang lọc theo 1 người (thống nhất "Chỉ xem" và "Xếp nhanh" vào một cửa).

const fmtH = (h: number) => (Math.round(h * 10) / 10).toString().replace(".", ",");

interface Props {
  name: string;
  mode: "find" | "xep";
  onMode: (m: "find" | "xep") => void;
  role: RosterRole;
  onRole: (r: RosterRole) => void;
  /** Giờ tháng đã xếp / mức tối thiểu–tối đa của người đang chọn (chế độ xếp nhanh). */
  hours?: { placed: number; min: number; max: number; addIfAll: number };
  bulkCount: number;
  readOnly: boolean;
  busy: boolean;
  onBulk: () => void;
  onClose: () => void;
}

export const PersonBar: React.FC<Props> = ({ name, mode, onMode, role, onRole, hours, bulkCount, readOnly, busy, onBulk, onClose }) => (
  <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[var(--accent)]/50 bg-[var(--surface-base)] px-3 py-2 text-xs" aria-label="Lọc và xếp theo người">
    <span className="font-black text-[var(--text)]">{name}</span>
    <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5 font-bold" role="group" aria-label="Chế độ xem theo người">
      <button type="button" aria-pressed={mode === "find"} onClick={() => onMode("find")} className={`px-2.5 py-1 rounded-lg ${mode === "find" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
        Chỉ xem ca đang giữ
      </button>
      <button type="button" aria-pressed={mode === "xep"} onClick={() => onMode("xep")} className={`px-2.5 py-1 rounded-lg ${mode === "xep" ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
        Xếp nhanh trên lưới
      </button>
    </div>
    {mode === "xep" ? (
      <>
        <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5 font-bold" role="group" aria-label="Vai">
          {(["host", "co_host"] as const).map((r) => (
            <button key={r} type="button" aria-pressed={role === r} onClick={() => onRole(r)} className={`px-2.5 py-1 rounded-lg ${role === r ? "seg-on" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              {r === "host" ? "Host" : "Trợ"}
            </button>
          ))}
        </div>
        {hours && (
          <span className="text-[var(--text-muted)] tabular-nums">
            {fmtH(hours.placed)}h / {hours.min}–{hours.max}h
            {hours.addIfAll > 0 && <> → <b className={hours.placed + hours.addIfAll > hours.max ? "text-[var(--warning)]" : "text-[var(--text)]"}>{fmtH(hours.placed + hours.addIfAll)}h</b></>}
          </span>
        )}
        <span className="text-[var(--text-muted)]">
          <b className="text-sky-600 dark:text-sky-300">Viền xanh dương</b>: bấm xếp · <b className="text-[var(--success)]">xanh lá</b>: bấm bỏ
        </span>
        <button type="button" disabled={readOnly || busy || bulkCount === 0} onClick={onBulk} title="Chỉ ô còn trống, không trùng giờ, không cảnh báo. Không bao giờ thay người đã có." className="ml-auto px-2.5 py-1 rounded-lg border border-[var(--border)] font-bold text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-40">
          {bulkCount > 0 ? `Xếp hết ${bulkCount} ca hợp lệ` : "Không còn ca hợp lệ"}
        </button>
      </>
    ) : (
      <span className="text-[var(--text-muted)]">Đang ẩn các ca người này không giữ.</span>
    )}
    <button type="button" onClick={onClose} className={`${mode === "xep" ? "" : "ml-auto"} p-1.5 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]`} aria-label="Bỏ lọc người">
      <X className="w-3.5 h-3.5" />
    </button>
  </div>
);
