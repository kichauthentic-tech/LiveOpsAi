import type { OrderBook } from "../orders/orderView";
import type { ReportChanges } from "./monthChanges";

// Số từng ngày cho bảng của trang Diễn biến (28/12/2026): bảng "Toàn cảnh" của Analytics, đọc từ bản chụp report. Thuần, không gọi DB.

/** Một phần của cột doanh số ngày. */
export interface BoardPart { key: string; label: string; color: string; daily: Map<string, number> }
export interface BoardInput {
  /** Các kênh biết được số từng ngày, từ dưới lên. Phần còn lại của cột là "Kênh khác". */
  parts: BoardPart[];
  /** Tiền Ads mỗi ngày. null = không có số, hoặc Ads ngoài phạm vi hợp đồng. */
  ads: Map<string, number> | null;
  book: OrderBook | null;
}
export interface BoardDay {
  date: string;
  gmv: number;
  parts: number[];
  other: number;
  /** null = file không phủ ngày này. */
  placed: number | null;
  cancelled: number;
  paid: number | null;
  ads: number | null;
  hours: number;
}
export interface DailyLiveMetrics {
  gmv: number;
  hours: number;
  gmvPerHour: number | null;
  viewsPerHour: number | null;
  err: number | null;
  liveCtr: number | null;
  ctor: number | null;
  aov: number | null;
}

export interface Board { parts: BoardPart[]; days: BoardDay[]; hasOther: boolean }

/** % sàn trợ giá theo ngày từ file đơn hàng (sàn giảm ÷ (khách trả + sàn giảm)). */
export function platformSubsidyByDate(book: OrderBook | null): Map<string, number> {
  const out = new Map<string, number>();
  if (!book) return out;
  const acc = new Map<string, { plat: number; paid: number }>();
  for (const [d, , , , plat, , paid] of book.prices) {
    const cur = acc.get(d) ?? { plat: 0, paid: 0 };
    cur.plat += plat;
    cur.paid += paid;
    acc.set(d, cur);
  }
  for (const [d, v] of acc) {
    const denom = v.paid + v.plat;
    if (v.plat > 0 && denom > 0) out.set(d, (v.plat / denom) * 100);
  }
  return out;
}

/** Kênh dưới mức này của cả kỳ thì vẽ ra không thấy: dồn vào "Kênh khác". */
const MIN_SHARE = 0.02;

export function boardOf(c: ReportChanges, live: Map<string, { hours: number }>, x: BoardInput): Board {
  const total = c.days.reduce((a, d) => a + d.gmv, 0);
  const parts = x.parts.filter((p) => c.days.reduce((a, d) => a + (p.daily.get(d.date) ?? 0), 0) >= total * MIN_SHARE && total > 0);
  const orders = new Map<string, { n: number; x: number; kept: number; paid: number }>();
  const at = (d: string) => { const o = orders.get(d) ?? { n: 0, x: 0, kept: 0, paid: 0 }; orders.set(d, o); return o; };
  for (const [d, , , n, cut] of x.book?.cells ?? []) { const o = at(d); o.n += n; o.x += cut; }
  for (const [d, , n, , , , paid] of x.book?.prices ?? []) { const o = at(d); o.kept += n; o.paid += paid; }
  const days = c.days.map((d): BoardDay => {
    // Tổng các kênh không được vượt cột của ngày (file kênh và file cả shop có thể lệch vài đồng).
    let left = d.gmv;
    const vals = parts.map((p) => { const v = Math.min(left, Math.max(0, p.daily.get(d.date) ?? 0)); left -= v; return v; });
    const covered = !!x.book && d.date >= x.book.from && d.date <= x.book.to, o = orders.get(d.date);
    return { date: d.date, gmv: d.gmv, parts: vals, other: left, placed: covered ? o?.n ?? 0 : null, cancelled: covered ? o?.x ?? 0 : 0, paid: covered && o?.kept ? o.paid / o.kept : null, ads: x.ads?.get(d.date) ?? null, hours: live.get(d.date)?.hours ?? 0 };
  });
  return { parts, days, hasOther: days.some((d) => d.other > 0) };
}
