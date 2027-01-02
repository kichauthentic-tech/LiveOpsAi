import { useCallback, useEffect, useState } from "react";
import { fetchTimesheetConfirms, isTimesheetConfirmMissing } from "../lib/db/timesheetConfirms";
import type { TimesheetConfirm } from "../lib/hr/confirm";
import { errorMessage } from "../lib/errorMessage";

/** Xác nhận công của một tháng (RLS tự lọc theo người xem). `confirms` = null khi đang tải, lỗi, hoặc DB chưa có 0280. */
export function useTimesheetConfirms(month: string, enabled = true) {
  const [state, setState] = useState<{ month: string; confirms: TimesheetConfirm[] | null; error?: string } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetchTimesheetConfirms(month)
      .then((confirms) => alive && setState({ month, confirms }))
      .catch((e) => alive && setState({ month, confirms: null, error: isTimesheetConfirmMissing(e) ? undefined : errorMessage(e) }));
    return () => {
      alive = false;
    };
  }, [month, enabled]);
  const put = useCallback((c: TimesheetConfirm) => {
    setState((s) => (s?.month === c.month ? { ...s, confirms: [...(s.confirms ?? []).filter((x) => x.talentId !== c.talentId), c] } : s));
  }, []);
  const mine = state?.month === month ? state : null;
  return { confirms: mine?.confirms ?? null, error: mine?.error, put };
}
