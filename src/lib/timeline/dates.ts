export { eachDay as daysBetween } from "../dateUtils";

/** "2026-11-08" → "8/11". */
export const dm = (d: string): string => `${+d.slice(8, 10)}/${+d.slice(5, 7)}`;
export const span = (a: string, b: string): string => (a === b ? dm(a) : a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8, 10)}–${dm(b)}` : `${dm(a)}–${dm(b)}`);
export const vn = (n: number, digits = 0): string => n.toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Triệu, một chữ số lẻ khi dưới 100. */
export const mil = (n: number): string => { const m = n / 1e6; return `${vn(m, Math.abs(m) < 99.95 ? 1 : 0)}M`; };
