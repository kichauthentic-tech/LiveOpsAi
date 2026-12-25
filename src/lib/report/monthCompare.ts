import { pctChange } from "./monthlyReportInsights";

// Một chỉ số qua các tháng, so với tháng liền trước. Hàm thuần, không cộng số giữa hai sàn.

export interface CompareRow {
  key: string;
  label: string;
  /** Các tháng theo thứ tự cũ → mới, phần tử cuối là tháng report. null = tháng không có số (hoặc brand chưa được xem). */
  values: (number | null)[];
  fmt: (v: number) => string;
}
export interface CompareCells { row: CompareRow; cur: number | null; vsPrev: number | null }

export function compareCells(row: CompareRow): CompareCells {
  const cur = row.values[row.values.length - 1] ?? null;
  return { row, cur, vsPrev: pctChange(row.values[row.values.length - 2], cur) };
}

/** Bỏ dòng tháng report không có số. */
export const compareTable = (rows: CompareRow[]): CompareCells[] => rows.map(compareCells).filter((c) => c.cur != null);
