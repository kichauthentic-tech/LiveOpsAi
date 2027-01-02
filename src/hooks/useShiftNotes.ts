import { useCallback, useEffect, useState } from "react";
import { fetchShiftNotes } from "../lib/db/shiftNotes";
import type { ShiftNote } from "../lib/shiftNotes";

const REFRESH_MS = 3 * 60_000;

/**
 * Lưu ý ca của một ngày. `notes`: undefined = đang tải, null = DB chưa có bảng (ẩn khối). Tự tải lại mỗi 3 phút khi tab đang mở và khi
 * quay lại tab, để báo hết hàng giữa ca tới được cả host lẫn trợ. `date` rỗng = không tải.
 */
export function useShiftNotes(date: string | undefined) {
  // Giữ theo từng ngày: đổi ngày qua lại nhanh thì câu trả lời về sau của ngày cũ không đè ngày đang xem.
  const [byDate, setByDate] = useState<Record<string, ShiftNote[] | null>>({});
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    if (!date) return;
    try {
      const notes = await fetchShiftNotes(date);
      setByDate((m) => ({ ...m, [date]: notes }));
      setFailed(false);
    } catch (e) {
      console.warn("[LiveOps] không tải được lưu ý ca", e);
      setFailed(true);
    }
  }, [date]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [reload]);

  return { notes: date ? byDate[date] : undefined, failed, reload };
}
