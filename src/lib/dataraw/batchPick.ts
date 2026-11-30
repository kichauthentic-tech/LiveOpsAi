// Hàm thuần (không import supabaseClient) để test chạy không cần .env.

/** Batch phủ nhiều ngày của tháng nhất; bằng nhau thì batch kết thúc muộn hơn, rồi tải sau hơn.
 *  (Trước 30/11 chỉ lấy batch kết thúc muộn nhất ⇒ file 30/10–01/11 thắng file 01–29/10 khi đọc tháng 10.) */
export function pickMostOverlap<T extends { period_start: string | null; period_end: string | null; imported_at?: string | null }>(batches: T[], monthStart: string, monthEnd: string): T {
  const days = (b: T) => {
    const s = b.period_start! < monthStart ? monthStart : b.period_start!;
    const e = b.period_end! > monthEnd ? monthEnd : b.period_end!;
    // Date.UTC tự tràn ngày ("2026-11-31" = 01/12) — tháng được gọi với đuôi "-31" cho mọi tháng; Date.parse thì Safari trả NaN.
    const n = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
    return (n(e) - n(s)) / 86_400_000;
  };
  return [...batches].sort((a, b) => days(b) - days(a) || (b.period_end! > a.period_end! ? 1 : b.period_end! < a.period_end! ? -1 : 0) || ((b.imported_at ?? "") > (a.imported_at ?? "") ? 1 : -1))[0];
}
