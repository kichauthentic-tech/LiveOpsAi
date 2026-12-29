import type { Talent } from "../../types";

// Màu cố định và DUY NHẤT cho từng người trên lịch Điều Phối: bảng màu pastel dịu mắt + chữ đậm đồng tông
// (không dùng nền quá đậm/gắt để lưới 7 ngày thoáng và không lấn át cảnh báo đỏ/vàng).

export interface PersonColor {
  bg: string;
  fg: string;
}

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r: number, g: number, b: number;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const hex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

// 3 tầng độ sáng dịu (pastel sáng / pastel vừa / trung tính dịu) × vòng sắc theo góc vàng (137.508°):
// mọi talent đều có màu riêng biệt, hài hoà, chữ đậm cùng tông đạt tương phản ≥ 6:1 trên cả nền sáng lẫn tối.
const BANDS: readonly { s: number; l: number; fgS: number; fgL: number }[] = [
  { s: 72, l: 89, fgS: 58, fgL: 24 }, // pastel sáng dịu
  { s: 58, l: 82, fgS: 55, fgL: 21 }, // pastel vừa
  { s: 42, l: 87, fgS: 44, fgL: 25 }  // trung tính dịu (ấm / lạnh nhẹ)
];

function pastelColorFor(index: number): PersonColor {
  const band = BANDS[index % BANDS.length];
  // Bước góc vàng giúp hai người liền kề luôn khác hẳn tông màu (vàng → xanh lá → tím → cam → xanh dương...).
  const h = (index * 137.508 + 34) % 360;
  return {
    bg: hslToHex(h, band.s, band.l),
    fg: hslToHex(h, band.fgS, band.fgL)
  };
}

/** Ô "No Asst" (ca chủ ý không trợ) — xám trầm trung tính để tách biệt với tên người. */
export const NO_ASSISTANT_COLOR: PersonColor = { bg: "#4b5563", fg: "#f9fafb" };

/** Gán màu pastel duy nhất & ổn định cho từng talent theo thứ tự id (không lặp màu). */
export function buildPersonColors(talents: readonly Pick<Talent, "id">[]): ReadonlyMap<string, PersonColor> {
  const out = new Map<string, PersonColor>();
  [...talents]
    .sort((a, b) => a.id.localeCompare(b.id))
    .forEach((t, i) => out.set(t.id, pastelColorFor(i)));
  return out;
}
