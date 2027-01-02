// Giờ live thật trên sàn của từng ca, để HCNS đối chiếu với giờ công (03/01/2027). Nguồn: Dữ Liệu Gốc — Creator-Live-Performance
// (TikTok) và Live List (Shopee), đọc bằng `fetchBackfillPayloads`. Chỉ để ĐỐI CHIẾU: giờ công không lấy từ đây.
// Logic thuần, không import supabase.

const MIN = 60_000;
/** Ca cuối của file thường tắt live sớm vài phút so với giờ kết thúc ca — vẫn coi là file đã tới ca đó. */
const LAST_SHIFT_SLACK_MIN = 15;

export interface LiveRoomSpan {
  startMs: number;
  endMs: number;
}

/** Khoảng làm thật của ca (giờ lịch đã cộng trừ OT, về sớm, trễ), cùng một brand × sàn. */
export interface WorkedSpan {
  id: string;
  startMs: number;
  endMs: number;
}

export function roomSpans(rooms: ({ started_at: string; ended_at: string } | null)[]): LiveRoomSpan[] {
  const sorted = rooms
    .flatMap((r) => (r ? [{ startMs: Date.parse(r.started_at), endMs: Date.parse(r.ended_at) }] : []))
    .filter((r) => r.endMs > r.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  // Hai phòng chạy chồng giờ (đổi máy) chỉ tính một lần.
  const out: LiveRoomSpan[] = [];
  let last = -Infinity;
  for (const r of sorted) {
    if (r.endMs <= last) continue;
    out.push({ startMs: Math.max(r.startMs, last), endMs: r.endMs });
    last = r.endMs;
  }
  return out;
}

/**
 * Phút live trên sàn của từng ca. Một phòng chạy qua nhiều ca thì cắt ở mốc giao ca đã khai (giữa giờ kết thúc ca trước và giờ bắt
 * đầu ca sau); phòng không chạm ca nào (brand tự live) bỏ qua. `null` = file của sàn chưa tới ca này nên không so được.
 */
export function liveMinutesByShift(rooms: LiveRoomSpan[], shifts: WorkedSpan[]): Map<string, number | null> {
  const until = rooms.length ? rooms[rooms.length - 1].endMs : -Infinity;
  const ordered = [...shifts].sort((a, b) => a.startMs - b.startMs);
  const out = new Map<string, number | null>(ordered.map((s) => [s.id, s.endMs - LAST_SHIFT_SLACK_MIN * MIN <= until ? 0 : null]));
  for (const r of rooms) {
    const touched = ordered.filter((s) => s.startMs < r.endMs && s.endMs > r.startMs);
    let from = r.startMs;
    touched.forEach((s, i) => {
      const next = touched[i + 1];
      const to = next ? Math.min(r.endMs, Math.max(from, (s.endMs + next.startMs) / 2)) : r.endMs;
      const cur = out.get(s.id);
      if (cur != null) out.set(s.id, cur + (to - from) / MIN);
      from = to;
    });
  }
  return out;
}
