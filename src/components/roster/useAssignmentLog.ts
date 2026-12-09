import { useEffect, useRef, useState } from "react";
import { fetchAssignmentLog } from "../../lib/db/rosterHistory";
import type { AssignmentLogRow } from "../../lib/roster/history";

/**
 * Sổ lịch sử xếp người cho khoảng ngày đang xem. Đổi khoảng ⇒ tải lại; `signal` đổi (ca / nháp vừa đổi) ⇒ chỉ tải dòng mới.
 * Lỗi hay chưa có bảng ⇒ danh sách rỗng, không chặn việc xếp lịch.
 */
export function useAssignmentLog(from: string, to: string, signal: unknown): AssignmentLogRow[] {
  const [state, setState] = useState<{ range: string; rows: AssignmentLogRow[] }>({ range: "", rows: [] });
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);
  const range = `${from}|${to}`;
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const known = latest.current.range === range ? latest.current.rows : [];
      const after = known.reduce((m, r) => Math.max(m, r.id), 0);
      fetchAssignmentLog(from, to, after)
        .then((rows) => {
          if (cancelled || !rows) return;
          if (latest.current.range === range && rows.length === 0) return;
          setState({ range, rows: [...known, ...rows] });
        })
        .catch((e) => console.error("Không tải được lịch sử xếp người:", e));
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [from, to, range, signal]);
  return state.range === range ? state.rows : [];
}
