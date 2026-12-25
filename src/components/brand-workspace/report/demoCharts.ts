import { isEn } from "../../../lib/displayLang";
// Bộ dựng SVG/bảng của bản demo Report Tháng (scratchpad/build/template.html), chuyển nguyên văn sang hàm thuần trả chuỗi HTML.
// Giữ y hệt demo — không tự chỉnh; muốn đổi giao diện thì đổi ở demo trước.
// Dấu thập phân theo ngôn ngữ report: phẩy (Việt) / chấm (Anh) — lib/displayLang.ts.
const dec = (x: string) => (isEn() ? x : x.replace(".", ","));
export const fmtM = (v: number) => { const a = Math.abs(v); const s = v < 0 ? "−" : ""; if (a >= 1e9) return s + dec((a / 1e9).toFixed(2)) + "B"; if (a >= 1e6) return s + dec((a / 1e6).toFixed(a >= 1e8 ? 0 : 1)).replace(/[.,]0$/, "") + "M"; return s + Math.round(a / 1e3) + "K"; };
export const fmtP = (v: number, d = 0, sign = true) => (v < 0 ? "−" : sign && v > 0 ? "+" : "") + dec(Math.abs(v).toFixed(d)) + "%";
export const esc = (s: unknown) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c as "&" | "<" | ">"]));
export const num = (s: unknown) => parseFloat(String(s).replace("−", "-").replace(/\./g, "").replace(",", ".").replace("%", "").replace("+", ""));

// ---------- bảng ----------
/** Ô bảng: chuỗi, hoặc {t: nội dung, c: class (up/dn/nt/w…), s: style}. */
export type Cell = string | { t: string; c?: string; s?: string };
/** Dòng bảng: mảng ô, dòng nhóm {grp}, hoặc dòng tô đậm {hl, c: ô}. */
export type TableRow = Cell[] | { grp: string } | { hl?: boolean; c: Cell[] };
export function tbl(head: string[], rows: TableRow[], wideCols: number[] = []): string {
  const cls = (i: number) => (wideCols.includes(i) ? ' class="w"' : "");
  return `<thead><tr>${head.map((h: string, i: number) => `<th${cls(i)}>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => "grp" in r ? `<tr class="grp"><td colspan="${head.length}">${r.grp}</td></tr>` : `<tr${"hl" in r && r.hl ? ' class="hl"' : ""}>${(Array.isArray(r) ? r : r.c).map((c: Cell, i: number) => typeof c === "object" ? `<td class="${c.c || ""}${wideCols.includes(i) && !/\bw\b/.test(c.c || "") ? " w" : ""}"${c.s ? ` style="${c.s}"` : ""}>${c.t}</td>` : `<td${cls(i)}>${c}</td>`).join("")}</tr>`).join("")}</tbody>`;
}
export const ch = (txt: string, thr: number, neutral?: boolean): Cell => { const v = num(txt); if (isNaN(v)) return txt; const c = neutral || Math.abs(v) <= thr ? "nt" : v > 0 ? "up" : "dn"; return { t: txt, c }; };
export const pill = (t: string, k: string) => `<span class="pill ${k}">${t}</span>`;
export const W = (t: string) => ({ t, c: "w" });

// ---------- biểu đồ SVG ----------
export const TX = (x: number, y: number, t: string, o: { a?: string; c?: string; s?: number; w?: number } = {}) => `<text x="${x}" y="${y}" text-anchor="${o.a || "middle"}" style="fill:${o.c || "var(--muted)"};font-size:${o.s || 11}px;font-weight:${o.w || 500}">${t}</text>`;
export const svg = (w: number, h: number, inner: string) => `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" style="display:block;height:auto">${inner}</svg>`;

// biểu đồ cầu: steps = [{l, v, t: "total"|"delta", txt}]
// Trục cắt (min > 0) để thấy các bậc nhỏ ⇒ cột tổng có dấu ngắt trục ở chân, và `pct` ghi % đổi của cột tổng cuối so với
// cột tổng đầu (audit 29/11: 4,51B → 5,20B vẽ cao gần gấp đôi trong khi chỉ +15%).
export function waterfall(steps: { l: string; v: number; t?: string; txt: string }[], o: { h?: number; max: number; min: number; pct?: boolean }): string {
  const Wd = 640, H = o.h || 270, m = { l: 8, r: 8, t: 28, b: 46 };
  const pw = Wd - m.l - m.r, ph = H - m.t - m.b, n = steps.length, bw = (pw / n) * 0.6;
  const Y = (v: number) => m.t + ((o.max - v) / (o.max - o.min)) * ph;
  const cut = o.min > 0;
  const totals = steps.filter((s) => s.t === "total");
  const firstTotal = totals.length >= 2 ? totals[0].v : null;
  let cur = 0, out = `<line x1="${m.l}" x2="${Wd - m.r}" y1="${H - m.b}" y2="${H - m.b}" style="stroke:var(--line)"/>`;
  steps.forEach((s, i: number) => {
    const cx = m.l + (pw / n) * (i + 0.5);
    let a, b;
    if (s.t === "total") { a = o.min; b = s.v; cur = s.v; } else { a = cur; b = cur + s.v; cur = b; }
    const top = Y(Math.max(a, b)), bot = Y(Math.min(a, b));
    const col = s.t === "total" ? "var(--gold)" : s.v >= 0 ? "var(--green)" : "var(--red)";
    out += `<rect x="${cx - bw / 2}" y="${top}" width="${bw}" height="${Math.max(bot - top, 1.5)}" rx="3" style="fill:${col}"/>`;
    if (cut && s.t === "total" && bot - top > 24) {
      const yb = H - m.b - 12, x0 = cx - bw / 2 - 3, x1 = cx + bw / 2 + 3;
      out += `<rect x="${x0}" y="${yb - 3}" width="${x1 - x0}" height="6" style="fill:var(--panel)"/>`;
      out += `<line x1="${x0}" x2="${x1}" y1="${yb - 1}" y2="${yb - 5}" style="stroke:var(--muted);stroke-width:1.5"/><line x1="${x0}" x2="${x1}" y1="${yb + 5}" y2="${yb + 1}" style="stroke:var(--muted);stroke-width:1.5"/>`;
    }
    if (i < n - 1) { const yy = Y(cur); out += `<line x1="${cx + bw / 2}" x2="${cx + pw / n - bw / 2}" y1="${yy}" y2="${yy}" style="stroke:var(--muted);stroke-dasharray:3 3;opacity:.6"/>`; }
    const neg = s.t !== "total" && s.v < 0;
    const isLast = o.pct && s.t === "total" && i === n - 1 && firstTotal != null && firstTotal > 0;
    const pctTxt = isLast ? ` (${s.v >= firstTotal! ? "+" : "−"}${Math.abs(Math.round((s.v / firstTotal! - 1) * 100))}%)` : "";
    out += TX(cx, neg ? bot + 15 : top - 7, s.txt + pctTxt, { c: "var(--cream)", w: 700, s: 12 });
    s.l.split("\n").forEach((ln: string, k: number) => { out += TX(cx, H - m.b + 17 + k * 13, ln); });
  });
  return svg(Wd, H, out);
}
// cột nhóm có trục 0: groups = [{l, v: [..]}], series = [{color}]
export function columns(
  groups: { l: string; v: (number | null)[]; colors?: (string | undefined)[] }[],
  series: { color: string }[],
  o: { h?: number; max: number; min: number; ref?: number | null; refLabel?: string; base?: number; fmt: (v: number) => string }
): string {
  const Wd = 640, H = o.h || 250, m = { l: 8, r: 8, t: 22, b: 30 };
  const pw = Wd - m.l - m.r, ph = H - m.t - m.b, gw = pw / groups.length;
  const Y = (v: number) => m.t + ((o.max - v) / (o.max - o.min)) * ph;
  const bw = Math.min(46, (gw * 0.78) / series.length);
  let out = "";
  if (o.ref != null) out += `<line x1="${m.l}" x2="${Wd - m.r}" y1="${Y(o.ref)}" y2="${Y(o.ref)}" style="stroke:var(--cream);stroke-dasharray:4 4;opacity:.7"/>` + TX(Wd - m.r, Y(o.ref) - 5, o.refLabel || "", { a: "end", s: 11, c: "var(--cream)" });
  out += `<line x1="${m.l}" x2="${Wd - m.r}" y1="${Y(o.base || 0)}" y2="${Y(o.base || 0)}" style="stroke:var(--muted)"/>`;
  groups.forEach((g, i: number) => {
    const gx = m.l + gw * i + gw / 2 - (bw * series.length) / 2;
    g.v.forEach((v: number | null, j: number) => {
      if (v == null) return;
      const x = gx + j * bw, y0 = Y(o.base || 0), y1 = Y(v);
      const top = Math.min(y0, y1), h = Math.max(Math.abs(y1 - y0), 1.5);
      const col = (g.colors && g.colors[j]) || series[j].color;
      out += `<rect x="${x + 2}" y="${top}" width="${bw - 4}" height="${h}" rx="3" style="fill:${col}"/>`;
      out += TX(x + bw / 2, v >= (o.base || 0) ? top - 6 : top + h + 14, o.fmt(v), { c: "var(--cream)", w: 700, s: 11 });
    });
    g.l.split("\n").forEach((ln: string, k: number) => { out += TX(m.l + gw * i + gw / 2, H - 12 + k * 12 - (g.l.includes("\n") ? 6 : 0), ln, { s: 11 }); });
  });
  return svg(Wd, H, out);
}
// cột chồng 100%: cols = [{l, v: [..]}], segs = [{name, color}]
export function stack100(cols: { l: string; v: number[] }[], segs: { color: string }[], o: { h?: number }): string {
  const Wd = 640, H = o.h || 260, m = { l: 8, r: 8, t: 10, b: 28 };
  const pw = Wd - m.l - m.r, ph = H - m.t - m.b, gw = pw / cols.length, bw = Math.min(90, gw * 0.62);
  let out = "";
  cols.forEach((c, i: number) => {
    const tot = c.v.reduce((a: number, b: number) => a + b, 0); let y = H - m.b; const x = m.l + gw * i + (gw - bw) / 2;
    c.v.forEach((v: number, j: number) => {
      const hh = (v / tot) * ph; y -= hh;
      out += `<rect x="${x}" y="${y}" width="${bw}" height="${hh}" style="fill:${segs[j].color};stroke:var(--panel);stroke-width:1.5"/>`;
      if (hh > 17) out += TX(x + bw / 2, y + hh / 2 + 4, dec(((v / tot) * 100).toFixed(1)) + "%", { c: "#0b0b0d", w: 700, s: 11 });
    });
    out += TX(x + bw / 2, H - 9, c.l, { s: 11 });
  });
  return svg(Wd, H, out);
}
// phân tán: pts = [{x, y, r, l, color, dx, dy, a}]
export function scatter(
  pts: { x: number; y: number; r: number; l: string; color: string; dx?: number; dy?: number | null; a?: string; lead?: boolean }[],
  o: {
    h?: number; x0: number; x1: number; y0: number; y1: number; kx?: number; ky?: number;
    xf: (v: number) => string; yf: (v: number) => string; xl: string; yl: string;
    vx?: number | null; vy?: number | null; quad?: { x: number; y: number; t: string; a?: string }[];
  }
): string {
  const Wd = 640, H = o.h || 320, m = { l: 48, r: 14, t: 14, b: 42 };
  const pw = Wd - m.l - m.r, ph = H - m.t - m.b;
  const X = (v: number) => m.l + ((v - o.x0) / (o.x1 - o.x0)) * pw, Y = (v: number) => m.t + ((o.y1 - v) / (o.y1 - o.y0)) * ph;
  let out = "";
  const ticks = (a: number, b: number, k: number) => Array.from({ length: k + 1 }, (_, i) => a + ((b - a) * i) / k);
  ticks(o.y0, o.y1, o.ky || 4).forEach((v: number) => { out += `<line x1="${m.l}" x2="${Wd - m.r}" y1="${Y(v)}" y2="${Y(v)}" style="stroke:var(--line);stroke-opacity:.35;stroke-dasharray:2 4"/>` + TX(m.l - 6, Y(v) + 4, o.yf(v), { a: "end", s: 10 }); });
  ticks(o.x0, o.x1, o.kx || 4).forEach((v: number) => { out += `<line y1="${m.t}" y2="${H - m.b}" x1="${X(v)}" x2="${X(v)}" style="stroke:var(--line);stroke-opacity:.35;stroke-dasharray:2 4"/>` + TX(X(v), H - m.b + 15, o.xf(v), { s: 10 }); });
  out += TX(m.l + pw / 2, H - 4, o.xl, { s: 11 }) + `<text transform="translate(11 ${m.t + ph / 2}) rotate(-90)" text-anchor="middle" style="fill:var(--muted);font-size:11px">${o.yl}</text>`;
  if (o.vx != null) out += `<line x1="${X(o.vx)}" x2="${X(o.vx)}" y1="${m.t}" y2="${H - m.b}" style="stroke:var(--cream);stroke-dasharray:4 4;opacity:.6"/>`;
  if (o.vy != null) out += `<line x1="${m.l}" x2="${Wd - m.r}" y1="${Y(o.vy)}" y2="${Y(o.vy)}" style="stroke:var(--cream);stroke-dasharray:4 4;opacity:.6"/>`;
  (o.quad || []).forEach((q) => { out += TX(q.x, q.y, q.t, { a: q.a || "start", s: 11, c: "var(--gold-dim)", w: 600 }); });
  // Nhãn đặt xa chấm (cụm dày) ⇒ đường mảnh từ mép chấm tới mép chữ, vẽ dưới chấm và chữ.
  pts.forEach((p) => {
    if (!p.lead) return;
    const cx = X(p.x), cy = Y(p.y), tx = cx + (p.dx || 0), ty = cy + (p.dy || 0) - 4;
    const ex = p.a === "start" ? tx - 3 : p.a === "end" ? tx + 3 : tx, ey = p.a === "middle" || !p.a ? (ty < cy ? ty + 6 : ty - 8) : ty;
    const d = Math.hypot(ex - cx, ey - cy) || 1;
    out += `<line x1="${cx + ((ex - cx) / d) * (p.r + 1)}" y1="${cy + ((ey - cy) / d) * (p.r + 1)}" x2="${ex}" y2="${ey}" style="stroke:var(--muted);stroke-width:.8;opacity:.7"/>`;
  });
  pts.forEach((p) => {
    out += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.r}" style="fill:${p.color};fill-opacity:.75;stroke:${p.color}"/>`;
    out += TX(X(p.x) + (p.dx || 0), Y(p.y) + (p.dy != null ? p.dy : -p.r - 5), p.l, { a: p.a || "middle", s: 11, c: "var(--cream)", w: 600 });
  });
  return svg(Wd, H, out);
}
// thanh ngang / bullet: rows = [{name, sub, value, text, dim, mark, cls}]
export interface HBarRow { name: string; sub?: string; value: number; text: string; dim?: boolean; mark?: number | null; cls?: string }
export function hbars(rows: HBarRow[], max?: number): string {
  const m = max || Math.max(...rows.map((r) => Math.max(r.value, r.mark || 0))) || 1;
  return rows.map((r) => `<div class="nm">${esc(r.name)}${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</div>
      <div class="trk"><div class="fill ${r.dim ? "dim" : ""} ${r.cls || ""}" style="width:${Math.min(100, (r.value / m) * 100)}%"></div>${r.mark != null ? `<div class="mk" style="left:${(r.mark / m) * 100}%"></div>` : ""}</div>
      <div class="v">${r.text}</div>`).join("");
}
// thanh hai chiều quanh vạch 0 (25/12): phải = tăng, trái = giảm. Dấu +/− nằm ở chữ nên không phụ thuộc màu.
export interface DivergeRow { name: string; sub?: string; value: number; text: string }
export function diverge(rows: DivergeRow[]): string {
  const m = Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9);
  return rows.map((r) => `<div class="nm">${esc(r.name)}${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</div>
      <div class="ax"><div class="b ${r.value >= 0 ? "pos" : "neg"}" style="width:${(Math.abs(r.value) / m) * 50}%"></div></div>
      <div class="v">${r.text}</div>`).join("");
}
/** Đường đi của 100 khách: mỗi ô một bước, mũi tên ghi tỷ lệ sang bước sau. */
export interface PathStep { name: string; per100: string; count: string; rate?: string; note?: string; weak?: boolean }
export const path = (steps: PathStep[]) => steps.map((s, i) => `${i ? `<div class="arw${s.weak ? " sig" : ""}"><div class="rtv">${s.rate ?? ""}</div><div class="ar">→</div><div>${s.note ?? ""}</div></div>` : ""}<div class="stg"><div class="n">${esc(s.name)}</div><div class="v">${s.per100}</div><div class="p">${s.count}</div></div>`).join("");
// màu ô nhiệt
export const heat = (v: number, scale: number, base = "var(--green)", neg = "var(--red)") => `background:color-mix(in srgb, ${v >= 0 ? base : neg} ${Math.round(Math.min(Math.abs(v) / scale, 1) * 55)}%, transparent)`;