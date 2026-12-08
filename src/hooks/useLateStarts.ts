import { useEffect, useState } from "react";
import { fetchLateStarts } from "../lib/db/sessionTimeChecks";
import { fetchLateReasons, fetchTroLateMarks } from "../lib/db/lateReasons";
import { TIME_TOLERANCE_MIN, type LateReason } from "../lib/shiftTime";

// Phút room bật trễ của ca đầu chuỗi (session_time_checks.file_late_minutes) cho huy hiệu "Trễ" trên thẻ ca (user 01/12), kèm lý do
// đã chọn ở Giao ca (0249).
// Dùng chung một lần tải cho mọi lịch/thẻ đang mở (thẻ talent gọi hook theo từng thẻ): cache 60 giây, `refreshKey` đổi (danh sách
// ca nạp lại sau giao ca) thì tải lại khi cache đã cũ. Lỗi / bảng chưa có ⇒ Map rỗng, thẻ như cũ.

const TTL_MS = 60_000;
interface Late {
  starts: Map<string, number>;
  /** null = DB chưa chạy 0249. */
  reasons: Map<string, LateReason[]> | null;
  /** Ca từng khai "Trợ vào muộn". */
  troMarks: Set<string>;
}
let cache: { at: number; p: Promise<Late> } | null = null;

async function fetchLate(): Promise<Late> {
  const [starts, rows, troMarks] = await Promise.all([
    fetchLateStarts(TIME_TOLERANCE_MIN).catch(() => new Map<string, number>()),
    fetchLateReasons().catch(() => null),
    fetchTroLateMarks().catch(() => new Set<string>())
  ]);
  const reasons = rows ? new Map([...rows].map(([id, r]) => [id, r.reasons])) : null;
  return { starts, reasons, troMarks };
}

function load(): Promise<Late> {
  if (!cache || Date.now() - cache.at > TTL_MS) cache = { at: Date.now(), p: fetchLate() };
  return cache.p;
}

const EMPTY: Late = { starts: new Map(), reasons: null, troMarks: new Set() };

function useLate(enabled: boolean, refreshKey?: unknown): Late {
  const [late, setLate] = useState<Late>(EMPTY);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void load().then((m) => alive && setLate(m));
    return () => { alive = false; };
  }, [enabled, refreshKey]);
  return enabled ? late : EMPTY;
}

export const useLateStarts = (enabled: boolean, refreshKey?: unknown): Map<string, number> => useLate(enabled, refreshKey).starts;
export const useLateReasons = (enabled: boolean, refreshKey?: unknown): Map<string, LateReason[]> | null => useLate(enabled, refreshKey).reasons;
export const useTroLateMarks = (enabled: boolean, refreshKey?: unknown): Set<string> => useLate(enabled, refreshKey).troMarks;
