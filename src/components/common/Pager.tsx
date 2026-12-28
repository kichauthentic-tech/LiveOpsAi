import React, { useState } from "react";
import { fmtNum } from "../../lib/format";

// Chia trang ngay trong ô của danh sách dài (28/12/2026): chỉ vẽ một trang, không cuộn cả trăm dòng.

export interface Paged<T> { rows: T[]; page: number; pages: number; size: number; total: number; go: (page: number) => void }

/** Một trang của danh sách. `reset` đổi (đổi bộ lọc, đổi tháng) thì về trang đầu; danh sách ngắn lại thì lùi về trang cuối còn có. */
export function usePaged<T>(list: T[], size: number, reset = ""): Paged<T> {
  const [at, setAt] = useState({ reset, page: 0 });
  const pages = Math.max(1, Math.ceil(list.length / size)), page = Math.min(at.reset === reset ? at.page : 0, pages - 1);
  return { rows: list.slice(page * size, (page + 1) * size), page, pages, size, total: list.length, go: (p) => setAt({ reset, page: Math.min(Math.max(p, 0), pages - 1) }) };
}

const btn = "min-h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-xs font-bold disabled:opacity-40";

/** Hàng nút chuyển trang. Vừa một trang thì không hiện. */
export const Pager: React.FC<{ of: Pick<Paged<unknown>, "page" | "pages" | "size" | "total" | "go">; label: string }> = ({ of: { page, pages, size, total, go }, label }) => {
  if (pages < 2) return null;
  return (
    <nav aria-label={`Trang của ${label}`} className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
      <span className="tabular-nums">{fmtNum(page * size + 1, 0)}–{fmtNum(Math.min((page + 1) * size, total), 0)} trong {fmtNum(total, 0)}</span>
      <span className="flex items-center gap-1.5">
        <button className={btn} disabled={page === 0} onClick={() => go(page - 1)}>Trước</button>
        {pages > 2 && (
          <select aria-label={`Chọn trang của ${label}`} value={page} onChange={(e) => go(+e.target.value)} className="min-h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-xs text-[var(--text)] tabular-nums">
            {Array.from({ length: pages }, (_, i) => <option key={i} value={i}>Trang {i + 1}/{pages}</option>)}
          </select>
        )}
        <button className={btn} disabled={page === pages - 1} onClick={() => go(page + 1)}>Sau</button>
      </span>
    </nav>
  );
};
