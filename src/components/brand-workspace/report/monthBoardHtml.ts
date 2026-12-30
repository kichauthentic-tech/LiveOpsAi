import { numLocale, t } from "../../../lib/displayLang";
import { addDays } from "../../../lib/dateUtils";
import type { Board, BoardDay } from "../../../lib/report/monthBoard";
import { dm, span } from "../../../lib/timeline/dates";
import { esc, fmtM, svg, TX } from "./demoCharts";

// Bảng của trang Diễn biến (28/12/2026): cùng cách đọc với bảng "Toàn cảnh" của Analytics (cột doanh số tách kênh, làn chương trình, làn số
// trên một trục ngày), vẽ thành SVG tĩnh vì còn vào file HTML và PDF gửi brand.

/** Một chương trình trong làn. */
export interface LaneItem {
  name: string;
  /** Chữ sau tên: số đơn, "đã tắt sớm". */
  tail?: string;
  /** Chữ thêm khi rê chuột. */
  tip?: string;
  bars: { start: string; end: string }[];
  /** Đơn của từng ngày: mỗi ngày một ô có số. */
  cells?: Record<string, number>;
  /** Đơn vị của ô khi không phải đơn. */
  unit?: string;
}
export interface Lane { label: string; color: string; items: LaneItem[] }
export interface StageBand { start: string; end: string; label: string; camp: boolean; avg: number; tone: "high" | "low" | "normal" }

export const BOARD_W = 980, BOARD_LEFT = 132, BOARD_OTHER = "#8d8d97";
const W = BOARD_W, LEFT = BOARD_LEFT, BAND = 40, GH = 170, ROW = 23, OTHER = BOARD_OTHER;
const nf = (v: number, d = 0) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
/** Bề rộng ước lượng của chữ 11px. */
const wide = (s: string) => s.length * 6.2;
const cut = (s: string, w: number) => { const n = Math.floor(w / 6.2); return s.length <= n ? s : n > 3 ? `${s.slice(0, n - 1).trimEnd()}…` : ""; };
const tipped = (el: string, tip: string) => el.replace(/<\/text>$/, `<title>${esc(tip)}</title></text>`);

export function monthBoardHtml(b: Board, stages: StageBand[], lanes: Lane[], salesName: string): string {
  const first = b.days[0].date, last = b.days[b.days.length - 1].date, all: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) all.push(d);
  const dw = (W - LEFT) / all.length;
  const clamp = (d: string) => (d < first ? first : d > last ? last : d);
  const x0 = (d: string) => LEFT + all.indexOf(clamp(d)) * dw, x1 = (d: string) => x0(d) + dw;
  const label = (y: number, s: string, sub?: string) => TX(0, y, esc(s), { a: "start", c: "var(--cream)", w: 700, s: 12 }) + (sub ? TX(0, y + 14, esc(sub), { a: "start", s: 10 }) : "");
  const rule = (y: number) => `<line x1="0" x2="${W}" y1="${y}" y2="${y}" style="stroke:var(--line);opacity:.55"/>`;
  const ticks = (y: number) => all.map((d, i) => (dw >= 24 || i % 2 === 0 ? TX(x0(d) + dw / 2, y, String(+d.slice(8)), { s: 10 }) : "")).join("");
  let out = "";

  // ---- giai đoạn: tên và mức mỗi ngày
  for (const s of stages) {
    const a = x0(s.start), w = x1(s.end) - a, c = s.tone === "high" ? "var(--gold)" : s.tone === "low" ? "var(--red)" : "var(--muted)";
    out += tipped(TX(a + 2, 11, esc(cut(s.label, w - 4)), { a: "start", c: s.camp ? "var(--gold)" : undefined, w: s.camp ? 700 : undefined }), s.label);
    if (wide(fmtM(s.avg)) + 4 < w) out += TX(a + 2, 28, fmtM(s.avg), { a: "start", c: "var(--cream)", w: 700, s: 13 });
    out += `<rect x="${a + 1}" y="34" width="${Math.max(2, w - 2)}" height="3" rx="1.5" style="fill:${c}"/>`;
  }

  // ---- cột doanh số tách kênh
  const max = Math.max(...b.days.map((d) => d.gmv), 1), base = BAND + 22 + GH;
  const names = [...b.parts.map((p) => ({ label: p.label, color: p.color })), ...(b.hasOther ? [{ label: b.parts.length ? t("Kênh khác", "Other channels") : t("Mọi kênh", "All channels"), color: OTHER }] : [])];
  out += label(BAND + 22, salesName, t("mỗi ngày", "per day"));
  [...names].reverse().forEach((n, i) => { out += `<rect x="0" y="${BAND + 50 + i * 17}" width="9" height="9" rx="2" style="fill:${n.color}"/>` + TX(14, BAND + 58 + i * 17, esc(n.label), { a: "start", s: 11 }); });
  const peak = b.days.reduce((a, d) => (d.gmv > a.gmv ? d : a));
  for (const d of b.days) {
    let y = base;
    const tip = `${dm(d.date)}: ${fmtM(d.gmv)}. ${names.map((n, i) => [n.label, i < d.parts.length ? d.parts[i] : d.other] as const).filter(([, v]) => v > 0).map(([l, v]) => `${l} ${fmtM(v)}`).join(", ")}`;
    [...d.parts, d.other].forEach((v, i) => {
      const h = (GH * v) / max;
      if (h < 0.3) return;
      y -= h;
      out += `<rect x="${x0(d.date) + dw * 0.1}" y="${y}" width="${dw * 0.8}" height="${Math.max(0.5, h - (h > 4 ? 1 : 0))}" rx="1.5" style="fill:${names[i].color}"><title>${esc(tip)}</title></rect>`;
    });
    if (d === peak) out += TX(x0(d.date) + dw / 2, y - 5, fmtM(d.gmv), { c: "var(--cream)", w: 700 });
  }
  out += ticks(base + 14);
  let y = base + 24;
  const programs = y;

  // ---- làn chương trình
  for (const L of lanes.filter((l) => l.items.length)) {
    out += rule(y) + label(y + 18, L.label);
    y += 4;
    for (const it of L.items) {
      const cells = Object.entries(it.cells ?? {}).filter(([d]) => d >= first && d <= last).sort(([a], [z]) => a.localeCompare(z));
      const text = `${it.name}${it.tail ? ` · ${it.tail}` : ""}`, tip = `${text}${it.tip ? `. ${it.tip}` : ""}`, need = wide(text) + 10;
      const put = (x: number, yy: number, room: number, a = "start") => tipped(TX(x, yy, esc(cut(text, room)), { a, c: "var(--cream)" }), tip);
      const runs = [...it.bars.map((r) => [x0(r.start), x1(r.end)]), ...cells.map(([d]) => [x0(d), x1(d)])];
      const from = Math.min(...runs.map((r) => r[0])), to = Math.max(...runs.map((r) => r[1]));
      // Tên nằm trong thanh, hết chỗ thì sang bên phải, rồi bên trái, sau cùng mới thêm một dòng riêng phía trên.
      const inside = !cells.length && it.bars.length === 1 && to - from >= need;
      const right = !inside && W - to >= need, left = !inside && !right && from - LEFT >= need, above = !inside && !right && !left;
      if (above) { out += put(LEFT + 2, y + 13, W - LEFT - 4); y += 17; }
      for (const r of it.bars) {
        const a = x0(r.start) + 1, w = Math.max(3, x1(r.end) - a - 1);
        out += `<rect x="${a}" y="${y + 2}" width="${w}" height="${ROW - 5}" rx="4" style="fill:${L.color};fill-opacity:.26"><title>${esc(tip)}, ${span(r.start, r.end)}</title></rect>`;
        if (r.start >= first) out += `<rect x="${a}" y="${y + 2}" width="3" height="${ROW - 5}" rx="1.5" style="fill:${L.color}"/>`;
      }
      for (const [d, n] of cells) {
        const say = `<title>${esc(it.name)}, ${dm(d)}: ${nf(n)} ${it.unit ?? t("đơn", "orders")}</title>`;
        out += `<rect x="${x0(d) + 1}" y="${y + 2}" width="${dw - 2}" height="${ROW - 5}" rx="3" style="fill:${L.color};fill-opacity:${n > 0 ? 0.36 : 0.1}">${say}</rect>`;
        out += TX(x0(d) + dw / 2, y + 15, nf(n), { s: 10, w: n > 0 ? 700 : 400, c: n > 0 ? "var(--cream)" : "var(--muted)" }).replace("</text>", `${say}</text>`);
      }
      if (inside) out += put(from + 9, y + 15, to - from - 12);
      else if (right) out += put(to + 5, y + 15, W - to - 5);
      else if (left) out += put(from - 5, y + 15, from - LEFT - 5, "end");
      y += ROW;
    }
    y += 5;
  }

  // ---- làn số
  const bars = (title: string, sub: string | undefined, color: string, val: (d: BoardDay) => number | null, fmt: (v: number) => string, red?: (d: BoardDay) => number) => {
    const vals = b.days.map((d) => [d, val(d)] as const), top = Math.max(...vals.map(([, v]) => v ?? 0));
    if (!(top > 0)) return;
    const H = 58, B = y + H - 4;
    out += rule(y) + label(y + 18, title, sub);
    for (const [d, v] of vals) {
      if (v == null || v <= 0) continue;
      const h = Math.max(1.5, ((H - 22) * v) / top), r = red ? (h * red(d)) / v : 0, x = x0(d.date) + dw * 0.1;
      out += `<rect x="${x}" y="${B - h}" width="${dw * 0.8}" height="${h - r}" rx="1.5" style="fill:${color}"><title>${dm(d.date)}: ${esc(title)} ${esc(fmt(v))}</title></rect>`;
      if (r > 0) out += `<rect x="${x}" y="${B - r}" width="${dw * 0.8}" height="${r}" style="fill:var(--red)"><title>${dm(d.date)}: ${nf(red!(d))} ${t("đơn huỷ", "cancelled")}</title></rect>`;
      out += TX(x0(d.date) + dw / 2, B - h - 3, esc(fmt(v)), { s: 9.5 });
    }
    // File dừng giữa kỳ: nói ra, không để trống như thể bằng 0.
    const end = vals.reduce((a, [, v], i) => (v != null ? i : a), -1);
    if (b.days.length - 1 - end > 2) out += TX(x0(b.days[end + 1].date) + 6, B - 12, t("Chưa có số liệu", "No data yet"), { a: "start", s: 10 });
    y += H;
  };
  if (b.days.some((d) => d.placed != null)) bars(t("Đơn đặt", "Orders placed"), t("đỏ: đơn huỷ", "red: cancelled"), OTHER, (d) => d.placed, nf, (d) => d.cancelled);
  bars(t("Khách thực trả", "Customer paid"), t("mỗi đơn", "per order"), "#6fae52", (d) => d.paid, fmtM);
  bars("Ads", t("mỗi ngày", "per day"), "#5b8def", (d) => d.ads, (v) => (v < 1000 ? "<1K" : fmtM(v)));
  bars(t("Giờ live", "Live hours"), undefined, OTHER, (d) => d.hours, (v) => nf(v, v < 10 && Math.abs(v - Math.round(v)) >= 0.05 ? 1 : 0));
  out += rule(y);
  if (y > programs) { out += ticks(y + 14); y += 20; }
  // Nền ngày campaign, nằm dưới mọi thứ.
  const shade = stages.filter((s) => s.camp).map((s) => `<rect x="${x0(s.start)}" y="${BAND}" width="${x1(s.end) - x0(s.start)}" height="${y - BAND}" style="fill:var(--gold);opacity:.07"/>`).join("");
  return svg(W, y, shade + out);
}
