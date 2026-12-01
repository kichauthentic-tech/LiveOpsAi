import { useEffect, useState } from "react";
import { fetchLateStarts } from "../lib/db/sessionTimeChecks";
import { TIME_TOLERANCE_MIN } from "../lib/shiftTime";

// Phút room bật trễ của ca đầu chuỗi (session_time_checks.file_late_minutes) cho huy hiệu "Trễ" trên thẻ ca (user 01/12).
// Dùng chung một lần tải cho mọi lịch/thẻ đang mở (thẻ talent gọi hook theo từng thẻ): cache 60 giây, `refreshKey` đổi (danh sách
// ca nạp lại sau giao ca) thì tải lại khi cache đã cũ. Lỗi / bảng chưa có ⇒ Map rỗng, thẻ như cũ.

const TTL_MS = 60_000;
let cache: { at: number; p: Promise<Map<string, number>> } | null = null;

function load(): Promise<Map<string, number>> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    cache = { at: Date.now(), p: fetchLateStarts(TIME_TOLERANCE_MIN).catch(() => new Map<string, number>()) };
  }
  return cache.p;
}

const EMPTY = new Map<string, number>();

export function useLateStarts(enabled: boolean, refreshKey?: unknown): Map<string, number> {
  const [map, setMap] = useState<Map<string, number>>(EMPTY);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void load().then((m) => alive && setMap(m));
    return () => { alive = false; };
  }, [enabled, refreshKey]);
  return enabled ? map : EMPTY;
}
