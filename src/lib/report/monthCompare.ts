import { isBigChange } from "./changeThreshold";
import { fmtVndShort } from "../format";
import { t } from "../displayLang";
import { pctChange, signed } from "./monthlyReportInsights";

// Bảng so tháng của mẫu report gọn (trang Tăng trưởng, Livestream, Kênh bán, Khách): mỗi dòng một chỉ số, so với tháng trước
// và với trung bình các tháng trước đang có số (tối đa 3). Hàm thuần, dùng chung hai sàn — không cộng số giữa hai sàn.

export interface CompareRow {
  key: string;
  label: string;
  /** Các tháng theo thứ tự cũ → mới, phần tử cuối là tháng report. null = tháng không có số (hoặc brand chưa được xem). */
  values: (number | null)[];
  fmt: (v: number) => string;
  /** false = tăng là xấu (hoàn, huỷ); null = không chấm tốt/xấu. */
  goodWhenUp: boolean | null;
  /** Dòng tỷ trọng (đơn vị %): ghi mức đổi bằng ĐIỂM — "10% → 52%" là +42 điểm, ghi "+420%" thì đọc nhầm. Tô màu vẫn theo % đổi. */
  points?: boolean;
}

export interface CompareCells {
  row: CompareRow;
  cur: number | null;
  avg: number | null;
  /** Số tháng góp vào trung bình. */
  avgMonths: number;
  vsPrev: number | null;
  vsAvg: number | null;
}

export type Tone = "up" | "dn" | "nt";
export const changeCellTone = (change: number | null, goodWhenUp: boolean | null): Tone =>
  change == null || goodWhenUp == null || !isBigChange(change) ? "nt" : change > 0 === goodWhenUp ? "up" : "dn";

export function compareCells(row: CompareRow): CompareCells {
  const cur = row.values[row.values.length - 1] ?? null;
  const before = row.values.slice(0, -1).slice(-3);
  const known = before.filter((v): v is number => v != null);
  const avg = known.length >= 2 ? known.reduce((a, v) => a + v, 0) / known.length : null;
  return { row, cur, avg, avgMonths: known.length >= 2 ? known.length : 0, vsPrev: pctChange(before[before.length - 1], cur), vsAvg: pctChange(avg, cur) };
}

/** Chữ ở ô so sánh: % đổi, hoặc điểm với dòng tỷ trọng. */
export function changeText(c: CompareCells, against: "prev" | "avg"): string | null {
  const change = against === "prev" ? c.vsPrev : c.vsAvg;
  if (change == null) return null;
  if (!c.row.points) return Math.abs(change) < 0.5 ? "0%" : signed(change, 0);
  const base = against === "prev" ? c.row.values[c.row.values.length - 2] : c.avg;
  return `${signed(c.cur! - base!, 1).replace("%", "")} ${t("điểm", "pts")}`;
}

/** Bỏ dòng tháng report không có số — thiếu dữ liệu thì ẩn, không vẽ hàng gạch ngang. */
export const compareTable = (rows: CompareRow[]): CompareCells[] => rows.map(compareCells).filter((c) => c.cur != null);

/** "Trung bình 3 tháng" — ghi đúng số tháng thật sự có số. */
export const avgLabel = (cells: CompareCells[]): string => {
  const n = Math.max(0, ...cells.map((c) => c.avgMonths));
  return t(`Trung bình ${n} tháng trước`, `Average of ${n} prior months`);
};

/** Câu kết luận của trang so tháng: chỉ số chính đổi bao nhiêu so với tháng trước và so với trung bình. */
export function compareHeadline(main: CompareCells | undefined, prevLabel: string): string | null {
  if (!main || main.cur == null) return null;
  const value = main.row.fmt(main.cur);
  const parts = [
    main.vsPrev != null ? t(`${signed(main.vsPrev, 0)} so với ${prevLabel}`, `${signed(main.vsPrev, 0)} vs ${prevLabel}`) : null,
    main.vsAvg != null ? t(`${signed(main.vsAvg, 0)} so với trung bình ${main.avgMonths} tháng trước`, `${signed(main.vsAvg, 0)} vs the ${main.avgMonths}-month average`) : null
  ].filter(Boolean);
  return `${main.row.label} ${value}${parts.length ? `, ${parts.join(", ")}` : ""}.`;
}

/** Dòng đổi mạnh nhất so với tháng trước (từ 10%); không dòng nào đổi đủ lớn ⇒ dòng đầu bảng. Dòng tỷ trọng không làm tiêu đề. */
export function biggestMove(cells: CompareCells[]): CompareCells | undefined {
  const moved = cells.filter((c) => !c.row.points && c.vsPrev != null && isBigChange(c.vsPrev)).sort((a, b) => Math.abs(b.vsPrev!) - Math.abs(a.vsPrev!));
  return moved[0] ?? cells[0];
}

/** Trang Livestream: GMV/giờ đổi, kèm yếu tố đổi mạnh nhất CÙNG CHIỀU (không có yếu tố nào từ 10% thì chỉ nói GMV/giờ). */
export function liveHeadline(gph: CompareCells | undefined, factors: CompareCells[], prevLabel: string): string | null {
  const base = compareHeadline(gph, prevLabel);
  if (!base || !gph || gph.vsPrev == null || !isBigChange(gph.vsPrev)) return base;
  const top = factors
    .filter((f) => f.vsPrev != null && isBigChange(f.vsPrev) && f.vsPrev > 0 === gph.vsPrev! > 0)
    .sort((a, b) => Math.abs(b.vsPrev!) - Math.abs(a.vsPrev!))[0];
  return top ? `${base} ${t(`Đổi mạnh nhất: ${top.row.label} ${signed(top.vsPrev!, 0)}.`, `Largest move: ${top.row.label} ${signed(top.vsPrev!, 0)}.`)}` : base;
}

/** Trang Kênh bán: kênh góp nhiều nhất vào mức tăng/giảm so với tháng trước. */
export function channelHeadline(total: CompareCells | undefined, channels: CompareCells[], prevLabel: string): string | null {
  const base = compareHeadline(total, prevLabel);
  if (!base || !total || total.vsPrev == null) return base;
  const down = total.vsPrev < 0;
  const moves = channels.flatMap((c) => {
    const prev = c.row.values[c.row.values.length - 2];
    return prev != null && c.cur != null ? [{ label: c.row.label, delta: c.cur - prev }] : [];
  });
  const top = moves.filter((m) => m.delta < 0 === down && m.delta !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
  if (!top) return base;
  const amount = fmtVndShort(Math.abs(top.delta));
  return `${base} ${down ? t(`Giảm nhiều nhất: ${top.label} (−${amount}).`, `Largest drop: ${top.label} (−${amount}).`) : t(`Tăng nhiều nhất: ${top.label} (+${amount}).`, `Largest gain: ${top.label} (+${amount}).`)}`;
}
