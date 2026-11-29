import React, { useState } from "react";
import { fmtVndShort } from "../../../lib/format";
import { METRIC as BASE_METRIC, METRIC_SHOPEE } from "../../../lib/metricGlossary";
import { HOST_DAY_TYPE_ORDER, DAY_TYPE_DIFF_THRESHOLD, dayTypeMetrics, sumDayTypeParts, vsTeam, type DayTypeMetrics, type DayTypePart, type HostDayTypeRow } from "../../../lib/performance/hostPerformance";
import { reliabilityText, type HostReliability } from "../../../lib/report/deepAnalysis";
import type { CampDayBucket } from "../../../lib/campaignDays";
import type { SessionSpread } from "../../../lib/report/rhythm";
import { DAY_TYPE_SHORT } from "./theme";
import { fmtHours, fmtInt, fmtPct, fmtSessionStart } from "./format";
import { ch, columns, scatter, tbl, type Cell } from "./demoCharts";
import type { PageMetric } from "./ui";
import { numLocale, t as tr } from "../../../lib/displayLang";

// Trang 6 "Host & khung giờ" dựng theo demo (scratchpad/build/template.html, #p6): KPI → hồ sơ host (4 cặp chỉ số) + GMV/giờ theo khung giờ
// → Host PFM cả tháng → Host PFM theo loại ngày (tab) → phân bố GMV/giờ + bảng khung giờ → Top phiên. Markup/class lấy nguyên từ demo.

/** Tên chỉ số theo sàn của trang (Shopee: doanh số là "Sales"). */
const metricOf = (d: { variant?: string }): typeof BASE_METRIC => (d.variant === "shopee" ? METRIC_SHOPEE : BASE_METRIC);
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c as "&" | "<" | ">" | '"']));
const dec = (v: number, d: number) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const M1 = (v: number) => dec(v / 1e6, 1) + "M";
const pctSigned = (v: number, d = 0) => `${v >= 0 ? "+" : "−"}${dec(Math.abs(v), d)}%`;
const GREY = "#8a8a94";
const pctOfChange = (prev: number | null | undefined, cur: number | null | undefined) => (prev != null && cur != null && prev > 0 ? (cur / prev - 1) * 100 : null);
export const MIN_RANK_SESSIONS = 5; // demo: "Chưa xếp hạng host dưới 5 phiên"

export interface HostSlotRow {
  label: string;
  prevN: number;
  curN: number;
  prev: number | null;
  cur: number | null;
  change: number | null;
  tone: "up" | "down" | "flat";
}

export interface HostTopSession {
  roomId?: string | null;
  startTime: string;
  /** Tên host của phiên (TikTok: từ ca; Shopee Live List không có host). */
  host?: string;
  /** Nhãn loại ngày (Daily / D-Day / …). */
  dayType?: string;
  hours: number;
  gmv: number;
  gmvPerHour: number;
  orders: number;
  views: number;
  ctr: number | null;
  ctor: number | null;
}

export interface HostPageData {
  rows: HostDayTypeRow[];
  team: Record<CampDayBucket, DayTypePart>;
  vsPeer: Map<string, number | null>;
  reliability: Map<string, HostReliability>;
  relMonths: number;
  shortName: (full: string) => string;
  slots: HostSlotRow[];
  spread: SessionSpread | null;
  top: HostTopSession[];
  prevPeriod: string; // "1–26/09" hoặc "T9"
  curPeriod: string;
  prevMonthLabel: string; // "T9"
  curMonthLabel: string; // "T10"
  /** Tháng trước, cùng cửa sổ ngày: GMV/giờ từng host (khoá = host key), cả team và trung vị mỗi phiên — để các ô đầu trang và bảng host có ±% so với tháng trước. Vắng = không so. */
  prev?: { gphByHost: Map<string, number | null>; teamGph: number | null; medianGph: number | null };
  /** Report Shopee: phiên không có Product clicks ⇒ bỏ LIVE CTR/CTOR, Views đọc là Viewers; cột Top phiên dùng ATC/Viewer, Orders/ATC (ctr/ctor của HostTopSession). */
  variant?: "shopee";
}

type HostAll = { key: string; name: string; m: DayTypeMetrics };

const hostsAll = (rows: HostDayTypeRow[]): HostAll[] =>
  rows
    .map((r) => ({ key: r.key, name: r.name, m: dayTypeMetrics(sumDayTypeParts(r.byBucket)) }))
    .filter((h) => h.m.sessions > 0 && h.m.hours > 0)
    .sort((a, b) => b.m.gmv - a.m.gmv);

const teamAll = (team: Record<CampDayBucket, DayTypePart>) => dayTypeMetrics(sumDayTypeParts(team));

/** Bốn ô KPI đầu trang (thứ tự demo): host đứng đầu GMV/giờ · trung bình team · khung giờ lệch rõ nhất · trung vị GMV/giờ mỗi phiên. */
export function hostKpis(d: HostPageData): PageMetric[] {
  const METRIC = metricOf(d);
  const out: PageMetric[] = [];
  const hs = hostsAll(d.rows).filter((h) => h.m.gmvPerHour != null);
  const ranked = hs.filter((h) => h.m.sessions >= MIN_RANK_SESSIONS);
  // Ô "Top host" = đúng host mà tiêu đề/Insight nêu: host cao hơn trung bình có ý nghĩa thống kê (tỷ lệ cao nhất); không có thì
  // host tỷ lệ so trung bình nhiều tháng cao nhất; chưa có số tin cậy mới lấy GMV/giờ thô (audit 29/11: ô chọn Thiện 6 phiên
  // +121% trong khi tiêu đề khen Hùng +17% có ý nghĩa).
  const rel = (h: HostAll) => d.reliability.get(h.key);
  const pool = ranked.length ? ranked : hs;
  const above = pool.filter((h) => rel(h)?.verdict === "above").sort((a, b) => rel(b)!.ratio - rel(a)!.ratio);
  const withRel = pool.filter((h) => rel(h) != null).sort((a, b) => rel(b)!.ratio - rel(a)!.ratio);
  const best = above[0] ?? withRel[0] ?? [...pool].sort((a, b) => b.m.gmvPerHour! - a.m.gmvPerHour!)[0];
  if (best) {
    const r = d.reliability.get(best.key);
    out.push({
      label: `${d.shortName(best.name)} · ${METRIC.gmvPerHour}`,
      value: fmtVndShort(best.m.gmvPerHour),
      change: best.m.sessions >= MIN_RANK_SESSIONS ? pctOfChange(d.prev?.gphByHost.get(best.key), best.m.gmvPerHour) : null,
      note: `${r ? `${reliabilityText({ ratio: r.ratio, lo: null, hi: null })} ${tr(`so với trung bình ${d.relMonths} tháng`, `vs the ${d.relMonths}-month average`)} · ` : ""}${best.m.sessions} ${tr("phiên", "sessions")}`
    });
  }
  const t = teamAll(d.team);
  if (t.sessions > 0 && t.gmvPerHour != null) out.push({ label: `${tr("Trung bình team", "Team average")} · ${METRIC.gmvPerHour}`, value: fmtVndShort(t.gmvPerHour), change: pctOfChange(d.prev?.teamGph, t.gmvPerHour), note: `${t.sessions} ${tr("phiên", "sessions")} · ${dec(t.hours, 1)} ${tr("giờ", "h")}` });
  const slot = [...d.slots].filter((s) => s.cur != null).sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0))[0];
  if (slot && slot.cur != null) {
    out.push({ label: slot.label, value: fmtVndShort(slot.cur), note: slot.change != null ? pctSigned(slot.change) : undefined });
  }
  if (d.spread) out.push({ label: tr(`Trung vị ${METRIC.gmvPerHour} mỗi phiên`, `Median ${METRIC.gmvPerHour} per session`), value: fmtVndShort(d.spread.median), change: pctOfChange(d.prev?.medianGph, d.spread.median), note: `${tr("nửa giữa", "middle half")}: ${fmtVndShort(d.spread.p25)}–${fmtVndShort(d.spread.p75)}` });
  return out;
}

// ---- Hồ sơ host: 4 cặp chỉ số ----
type PairKey = "a" | "b" | "c" | "d";

function pairHtml(k: PairKey, hs: HostAll[], t: DayTypeMetrics, shortName: (n: string) => string, viewsLabel: string = BASE_METRIC.viewsPerHour, METRIC: typeof BASE_METRIC = BASE_METRIC) {
  const f2 = (v: number) => dec(v, 2) + "%";
  const num0 = (v: number) => Math.round(v).toLocaleString(numLocale());
  const gph = (h: HostAll) => (h.m.gmvPerHour ?? 0) / 1e6;
  const lo = tr("thấp", "low"), hi = tr("cao", "high");
  const spec = {
    a: { name: `${viewsLabel} × ${METRIC.ctor}`, title: `${tr("Traffic và chuyển đổi", "Traffic and conversion")}: ${viewsLabel} × ${METRIC.ctor}`, sub: tr("Host nào kéo nhiều người xem, host nào chuyển đơn tốt. Đường nét đứt = trung bình team.", "Which hosts draw the most viewers and which convert best. Dashed line = team average."), x: (h: HostAll) => h.m.viewsPerHour, y: (h: HostAll) => h.m.ctor, xf: num0, yf: f2, xl: viewsLabel, yl: METRIC.ctor, vx: t.viewsPerHour, vy: t.ctor, quad: [`${viewsLabel} ${lo} · ${METRIC.ctor} ${hi}`, `${viewsLabel} ${hi} · ${METRIC.ctor} ${lo}`] as [string, string] },
    b: { name: `${viewsLabel} × ${METRIC.gmvPerHour}`, title: `${tr("Traffic và doanh thu", "Traffic and revenue")}: ${viewsLabel} × ${METRIC.gmvPerHour}`, sub: tr(`${METRIC.gmvPerHour} đi theo ${viewsLabel} ra sao. Đường nét đứt = trung bình team.`, `How ${METRIC.gmvPerHour} follows ${viewsLabel}. Dashed line = team average.`), x: (h: HostAll) => h.m.viewsPerHour, y: (h: HostAll) => gph(h), xf: num0, yf: (v: number) => dec(v, 0) + "M", xl: viewsLabel, yl: `${METRIC.gmvPerHour} (${tr("triệu", "M")})`, vx: t.viewsPerHour, vy: (t.gmvPerHour ?? 0) / 1e6, quad: [`${viewsLabel} ${lo} · ${METRIC.gmvPerHour} ${hi}`, `${viewsLabel} ${hi} · ${METRIC.gmvPerHour} ${lo}`] as [string, string] },
    c: { name: `${METRIC.liveCtr} × ${METRIC.ctor}`, title: `${tr("Hai bước chuyển đổi", "Two conversion steps")}: ${METRIC.liveCtr} × ${METRIC.ctor}`, sub: `${METRIC.liveCtr} = Product clicks ÷ Views; ${METRIC.ctor} = Orders ÷ Product clicks. ${tr("Đường nét đứt = trung bình team.", "Dashed line = team average.")}`, x: (h: HostAll) => h.m.liveCtr, y: (h: HostAll) => h.m.ctor, xf: (v: number) => dec(v, 0) + "%", yf: f2, xl: METRIC.liveCtr, yl: METRIC.ctor, vx: t.liveCtr, vy: t.ctor, quad: [`${METRIC.liveCtr} ${lo} · ${METRIC.ctor} ${hi}`, `${METRIC.liveCtr} ${hi} · ${METRIC.ctor} ${lo}`] as [string, string] },
    d: { name: `${METRIC.liveHours} × ${METRIC.gmvPerHour}`, title: `${tr("Quy mô và hiệu suất", "Scale and performance")}: ${METRIC.liveHours} × ${METRIC.gmvPerHour}`, sub: tr(`Host làm nhiều giờ có giữ được hiệu suất không. Host dưới ${MIN_RANK_SESSIONS} phiên để màu xám. Đường nét đứt = ${METRIC.gmvPerHour} trung bình team.`, `Do hosts with more hours keep their performance? Hosts with fewer than ${MIN_RANK_SESSIONS} sessions are grey. Dashed line = team average ${METRIC.gmvPerHour}.`), x: (h: HostAll) => h.m.hours, y: (h: HostAll) => gph(h), xf: (v: number) => dec(v, 0) + "h", yf: (v: number) => dec(v, 0) + "M", xl: METRIC.liveHours, yl: `${METRIC.gmvPerHour} (${tr("triệu", "M")})`, vx: null as number | null, vy: (t.gmvPerHour ?? 0) / 1e6, quad: [`${tr("Ít giờ", "Few hours")} · ${METRIC.gmvPerHour} ${hi}`, `${tr("Nhiều giờ", "Many hours")} · ${METRIC.gmvPerHour} ${lo}`] as [string, string] }
  }[k];
  const raw = hs.map((h) => ({ h, x: spec.x(h), y: spec.y(h) })).filter((p): p is { h: HostAll; x: number; y: number } => p.x != null && p.y != null);
  const extent = (a: number[], extra: (number | null)[], step: number, forceZero = false) => {
    const all = [...a, ...extra.filter((v): v is number => v != null)];
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const g = Math.max((hi - lo) * 0.12, step / 2);
    // Mọi giá trị ≥ 0 (doanh số/giờ, lượt xem, tỷ lệ) thì đáy trục không xuống dưới 0 — audit 29/11: Shopee "Sales/giờ −2M".
    const floor = Math.floor((lo - g) / step) * step;
    return [forceZero || (lo >= 0 && floor < 0) ? 0 : floor, Math.ceil((hi + g) / step) * step] as const;
  };
  const stepX = k === "d" ? 10 : k === "c" ? 1 : k === "a" || k === "b" ? 200 : 1;
  const stepY = k === "b" || k === "d" ? 2 : 0.04;
  const [x0, x1] = extent(raw.map((p) => p.x), [spec.vx], stepX, k === "d");
  const [y0, y1] = extent(raw.map((p) => p.y), [spec.vy], stepY);
  const pts = raw.map((p, i) => {
    const r = Math.sqrt(Math.max(p.h.m.hours, 0)) * 2.4;
    const above = i % 2 === 0;
    return { x: p.x, y: p.y, r, l: esc(shortNameOf(shortName, p.h)), color: p.h.m.sessions < MIN_RANK_SESSIONS ? GREY : "var(--gold)", dx: 0, dy: above ? -r - 5 : r + 13, a: "middle" as string };
  });
  const svg = scatter(pts, { x0, x1, kx: 7, y0, y1, ky: 4, xf: spec.xf, yf: spec.yf, xl: spec.xl, yl: spec.yl, vx: spec.vx ?? undefined, vy: spec.vy, h: 330, quad: [{ x: 56, y: 28, t: spec.quad[0] }, { x: 628, y: 292, t: spec.quad[1], a: "end" }] });
  // Câu nhận xét dưới biểu đồ: nêu host nổi nhất của đúng cặp đang xem, số lấy từ dữ liệu.
  const top = (f: (h: HostAll) => number | null, dir: 1 | -1 = 1, from: HostAll[] = hs) => [...from].filter((h) => f(h) != null).sort((a, b) => dir * (f(b)! - f(a)!))[0];
  const nm = (h?: HostAll) => (h ? shortNameOf(shortName, h) : "—");
  let cap = "";
  // Câu nêu host "cao nhất / thấp nhất" chỉ xét host đủ phiên — một phiên đẹp từng đủ để được nêu tên.
  const enough = hs.filter((h) => h.m.sessions >= MIN_RANK_SESSIONS && spec.x(h) != null && spec.y(h) != null);
  const basisNote = tr(` Chỉ xét host từ ${MIN_RANK_SESSIONS} phiên, chưa chỉnh theo loại ngày và buổi.`, ` Only hosts with ${MIN_RANK_SESSIONS}+ sessions; not adjusted for day type or time of day.`);
  if (hs.length && k !== "d" && !enough.length) {
    cap = tr(`Chưa host nào đủ ${MIN_RANK_SESSIONS} phiên trong tháng để so.`, `No host has ${MIN_RANK_SESSIONS} sessions this month yet.`);
  } else if (hs.length) {
    if (k === "a") {
      const v = top((h) => h.m.viewsPerHour, 1, enough);
      const c = top((h) => h.m.ctor, 1, enough);
      cap = tr(
        `${nm(v)} kéo nhiều người xem nhất (${num0(v.m.viewsPerHour!)} ${viewsLabel}) với ${METRIC.ctor} ${f2(v.m.ctor ?? 0)}, trung bình team ${f2(t.ctor ?? 0)}; ${nm(c)} có ${METRIC.ctor} cao nhất (${f2(c.m.ctor!)}).`,
        `${nm(v)} draws the most viewers (${num0(v.m.viewsPerHour!)} ${viewsLabel}) with ${METRIC.ctor} ${f2(v.m.ctor ?? 0)} vs a team average of ${f2(t.ctor ?? 0)}; ${nm(c)} has the highest ${METRIC.ctor} (${f2(c.m.ctor!)}).`
      );
    } else if (k === "b") {
      const g = top((h) => h.m.gmvPerHour, 1, enough);
      const v = top((h) => h.m.viewsPerHour, -1, enough);
      cap = tr(
        `${nm(g)} có ${METRIC.gmvPerHour} cao nhất (${M1(g.m.gmvPerHour!)}); ${nm(v)} có ${viewsLabel} thấp nhất (${num0(v.m.viewsPerHour!)}), ${METRIC.gmvPerHour} ${M1(v.m.gmvPerHour ?? 0)}.`,
        `${nm(g)} has the highest ${METRIC.gmvPerHour} (${M1(g.m.gmvPerHour!)}); ${nm(v)} has the lowest ${viewsLabel} (${num0(v.m.viewsPerHour!)}), ${METRIC.gmvPerHour} ${M1(v.m.gmvPerHour ?? 0)}.`
      );
    } else if (k === "c") {
      const l = top((h) => h.m.liveCtr, 1, enough);
      const c = top((h) => h.m.ctor, 1, enough);
      cap = tr(`${nm(l)} có ${METRIC.liveCtr} cao nhất (${dec(l.m.liveCtr!, 1)}%); ${nm(c)} có ${METRIC.ctor} cao nhất (${f2(c.m.ctor!)}).`, `${nm(l)} has the highest ${METRIC.liveCtr} (${dec(l.m.liveCtr!, 1)}%); ${nm(c)} has the highest ${METRIC.ctor} (${f2(c.m.ctor!)}).`);
    } else {
      const h = top((x) => x.m.hours);
      cap = tr(
        `${nm(h)} có nhiều ${METRIC.liveHours} nhất (${dec(h.m.hours, 1)}) với ${METRIC.gmvPerHour} ${M1(h.m.gmvPerHour ?? 0)}. Host dưới ${MIN_RANK_SESSIONS} phiên chưa đủ mẫu để kết luận.`,
        `${nm(h)} has the most ${METRIC.liveHours} (${dec(h.m.hours, 1)}) with ${METRIC.gmvPerHour} ${M1(h.m.gmvPerHour ?? 0)}. Hosts with fewer than ${MIN_RANK_SESSIONS} sessions are too small a sample to conclude.`
      );
    }
    if (k !== "d") cap += basisNote;
  }
  return { name: spec.name, title: spec.title, sub: spec.sub, svg, cap };
}
const shortNameOf = (shortName: (n: string) => string, h: HostAll) => shortName(h.name);

// ---- Bảng Host PFM ----
// 27/11 (user: "theo layout ngang như bảng Host PFM theo loại ngày"): host là CỘT, chỉ số là DÒNG, cột "Cả team" đứng đầu —
// cùng khung với hostDayTableHtml. Host xếp theo GMV/giờ; host dưới MIN_RANK_SESSIONS phiên ghi kèm số phiên ở tên cột.
function hostTableHtml(d: HostPageData, hs: HostAll[]): string {
  const METRIC = metricOf(d);
  const shopee = d.variant === "shopee";
  const team = teamAll(d.team);
  const sorted = [...hs].sort((a, b) => (b.m.gmvPerHour ?? 0) - (a.m.gmvPerHour ?? 0));
  const row = (label: string, teamCell: Cell, f: (h: HostAll) => Cell): Cell[] => [label, teamCell, ...sorted.map(f)];
  const rel = (h: HostAll): Cell => {
    const r = d.reliability.get(h.key);
    return r ? { t: `${reliabilityText({ ratio: r.ratio, lo: null, hi: null })} · ${r.sessions}`, c: r.verdict === "above" ? "up" : r.verdict === "below" ? "dn" : "" } : "—";
  };
  const vsPrev = (prev: number | null | undefined, cur: number | null | undefined): Cell => {
    const c = pctOfChange(prev, cur);
    return c == null ? "—" : ch(pctSigned(c), 10);
  };
  const peer = (h: HostAll): Cell => {
    const vp = d.vsPeer.get(h.key);
    return vp == null ? "—" : ch(pctSigned(vp), 15);
  };
  return tbl(
    [tr("Chỉ số", "Metric"), tr("Cả team", "Whole team"), ...sorted.map((h) => esc(`${d.shortName(h.name)}${h.m.sessions < MIN_RANK_SESSIONS ? ` · ${h.m.sessions}` : ""}`))],
    [
      row(METRIC.gmv, fmtVndShort(team.gmv), (h) => fmtVndShort(h.m.gmv)),
      row(`${METRIC.liveHours} · ${tr("phiên", "sessions")}`, `${fmtHours(team.hours)} · ${team.sessions}`, (h) => `${fmtHours(h.m.hours)} · ${h.m.sessions}`),
      row(METRIC.gmvPerHour, M1(team.gmvPerHour ?? 0), (h) => M1(h.m.gmvPerHour ?? 0)),
      ...(d.prev
        ? [
            row(`${METRIC.gmvPerHour} ${tr("so với", "vs")} ${d.prevMonthLabel}`, vsPrev(d.prev.teamGph, team.gmvPerHour), (h) => (h.m.sessions >= MIN_RANK_SESSIONS ? vsPrev(d.prev!.gphByHost.get(h.key), h.m.gmvPerHour) : "—"))
          ]
        : []),
      row(shopee ? METRIC.viewersPerHour : METRIC.viewsPerHour, fmtInt(team.viewsPerHour ?? 0), (h) => fmtInt(h.m.viewsPerHour ?? 0)),
      ...(shopee
        ? []
        : [
            row(METRIC.liveCtr, dec(team.liveCtr ?? 0, 1) + "%", (h) => dec(h.m.liveCtr ?? 0, 1) + "%"),
            row(METRIC.ctor, fmtPct(team.ctor), (h) => fmtPct(h.m.ctor))
          ]),
      row(METRIC.upt, dec(team.upt ?? 0, 2), (h) => dec(h.m.upt ?? 0, 2)),
      row(tr(`So trung bình ${d.relMonths} tháng · phiên`, `vs ${d.relMonths}-month average · sessions`), "—", rel),
      row(tr("So trung bình tháng này", "vs this month's average"), "—", peer)
    ]
  );
}

function hostDayTableHtml(d: HostPageData, b: CampDayBucket): string {
  const METRIC = metricOf(d);
  const part = (r: HostDayTypeRow) => dayTypeMetrics(r.byBucket[b]);
  const t = dayTypeMetrics(d.team[b]);
  const hs = d.rows.map((r) => ({ name: r.name, m: part(r) })).filter((h) => h.m.sessions > 0).sort((a, b2) => b2.m.gmv - a.m.gmv);
  // Audit 27/11 (CROCS T10): 44/53 mũi tên của bảng này đến từ host 1–4 phiên trong loại ngày (35/35 ở 3 tab Campaign) ⇒
  // mũi tên chỉ cho host từ MIN_RANK_SESSIONS phiên, cùng luật biểu đồ phân tán; host ít phiên vẫn hiện số kèm số phiên.
  const cell = (txt: string, h: { m: DayTypeMetrics }, key?: "gmvPerHour" | "viewsPerHour" | "liveCtr" | "ctor") => {
    const dv = key && h.m.sessions >= MIN_RANK_SESSIONS ? vsTeam(h.m, t, key) : null;
    if (dv == null || Math.abs(dv) < DAY_TYPE_DIFF_THRESHOLD) return txt;
    return { t: `${txt} ${dv > 0 ? "▲" : "▼"}`, c: dv > 0 ? "up" : "dn" };
  };
  const rowOf = (label: string, f: (m: DayTypeMetrics) => string, key?: "gmvPerHour" | "viewsPerHour" | "liveCtr" | "ctor") => [label, f(t), ...hs.map((h) => cell(f(h.m), h, key))];
  const shopee = d.variant === "shopee";
  return tbl(
    [tr("Chỉ số", "Metric"), tr("Cả team", "Whole team"), ...hs.map((h) => esc(`${d.shortName(h.name)}${h.m.sessions < MIN_RANK_SESSIONS ? ` · ${h.m.sessions}` : ""}`))],
    [
      rowOf(METRIC.gmv, (m) => fmtVndShort(m.gmv)),
      rowOf(`${METRIC.liveHours} · ${tr("phiên", "sessions")}`, (m) => `${fmtHours(m.hours)} · ${m.sessions}`),
      rowOf(METRIC.gmvPerHour, (m) => M1(m.gmvPerHour ?? 0), "gmvPerHour"),
      rowOf(shopee ? METRIC.viewersPerHour : METRIC.viewsPerHour, (m) => fmtInt(m.viewsPerHour ?? 0), "viewsPerHour"),
      ...(shopee
        ? [rowOf(METRIC.upt, (m) => dec(m.upt ?? 0, 2))]
        : [rowOf(METRIC.liveCtr, (m) => dec(m.liveCtr ?? 0, 1) + "%", "liveCtr"), rowOf(METRIC.ctor, (m) => fmtPct(m.ctor), "ctor")])
    ]
  );
}

function spreadHtml(s: SessionSpread): string {
  const max = Math.max(10, Math.ceil((s.best * 1.1) / 1e6 / 5) * 5);
  const sc = (v: number) => (v / 1e6 / max) * 100;
  const pts: [number, string][] = [[s.worst, `${tr("Thấp nhất", "Lowest")} ${M1(s.worst)}`], [s.p25, `P25 ${M1(s.p25)}`], [s.p75, `P75 ${M1(s.p75)}`], [s.best, `${tr("Cao nhất", "Highest")} ${M1(s.best)}`]];
  return (
    `<div class="ln" style="left:${sc(s.worst)}%;width:${sc(s.best) - sc(s.worst)}%"></div><div class="box" style="left:${sc(s.p25)}%;width:${sc(s.p75) - sc(s.p25)}%"></div><div class="med" style="left:${sc(s.median)}%"></div>` +
    pts.map((p, i) => `<span class="lb${i % 2 ? " b" : ""}" style="left:${sc(p[0])}%">${p[1]}</span>`).join("") +
    `<span class="lb b" style="left:${sc(s.median)}%;color:var(--cream)">${tr("Trung vị", "Median")} ${M1(s.median)}</span>`
  );
}

export const HostPageBody: React.FC<{ data: HostPageData; children?: React.ReactNode }> = ({ data: d, children }) => {
  const METRIC = metricOf(d);
  const [pair, setPair] = useState<PairKey>("a");
  const [dayTab, setDayTab] = useState<CampDayBucket | null>(null);
  const hs = hostsAll(d.rows);
  const team = teamAll(d.team);
  const shopee = d.variant === "shopee";
  const topHasHost = d.top.some((s) => !!s.host);
  const viewsLabel = shopee ? METRIC.viewersPerHour : METRIC.viewsPerHour;
  const dayTabs = HOST_DAY_TYPE_ORDER.filter((b) => d.team[b].sessions > 0);
  const activeDay = dayTab && dayTabs.includes(dayTab) ? dayTab : dayTabs[0] ?? null;
  // Shopee không có Product clicks ⇒ chỉ 2 cặp không cần CTOR / LIVE CTR.
  const PAIR_KEYS: PairKey[] = shopee ? ["b", "d"] : ["a", "b", "c", "d"];
  const curPair = PAIR_KEYS.includes(pair) ? pair : PAIR_KEYS[0];
  const P = hs.length >= 3 ? pairHtml(curPair, hs, team, d.shortName, viewsLabel, METRIC) : null;
  const pairNames = PAIR_KEYS.map((k) => ({ k, name: hs.length >= 3 ? pairHtml(k, hs, team, d.shortName, viewsLabel, METRIC).name : "" }));
  const slotMax = Math.max(5, Math.ceil((Math.max(...d.slots.flatMap((s) => [s.prev ?? 0, s.cur ?? 0])) / 1e6) * 1.25 / 5) * 5);
  const slotChart = columns(
    d.slots.map((s) => ({ l: `${s.label}\n${s.curN} ${tr("phiên", "sessions")}`, v: [s.prev != null ? s.prev / 1e6 : null, s.cur != null ? s.cur / 1e6 : null] })),
    [{ color: "var(--blue)" }, { color: "var(--gold)" }],
    { min: 0, max: slotMax, h: 260, fmt: (v: number) => dec(v, 1) + "M" }
  );
  return (
    <>
      {children}
      <div className="stk">
        {P && (
          <div className="pn">
            <div className="pnh">{P.title}</div>
            <div className="pns">{P.sub}</div>
            <div className="tabs">
              {pairNames.map((p) => (
                <button key={p.k} type="button" className={p.k === curPair ? "seg-on" : ""} onClick={() => setPair(p.k)}>{p.name}</button>
              ))}
            </div>
            <div dangerouslySetInnerHTML={{ __html: P.svg }} />
            <div className="legend"><span style={{ color: "var(--cream)" }}>{P.cap}</span></div>
          </div>
        )}
        {d.slots.some((s) => s.cur != null || s.prev != null) && (
          <div className="pn">
            <div className="pnh">{tr(`${METRIC.gmvPerHour} theo khung giờ bắt đầu phiên`, `${METRIC.gmvPerHour} by session start time`)}</div>
            <div className="pns">{tr(`${d.prevPeriod} so với ${d.curPeriod}. Bảng khung giờ tô khi đổi từ 10%.`, `${d.prevPeriod} vs ${d.curPeriod}. The time-slot table colours changes of 10% or more.`)}</div>
            <div dangerouslySetInnerHTML={{ __html: slotChart }} />
            <div className="legend">
              <span><i style={{ background: "var(--blue)" }} />{d.prevPeriod}</span>
              <span><i style={{ background: "var(--gold)" }} />{d.curPeriod}</span>
            </div>
          </div>
        )}
      </div>
      {hs.length > 0 && (
        <div className="pn">
          <div className="pnh">Host PFM · {tr("cả tháng", "full month")}</div>
          <div className="pns">{tr(`So với trung bình các host cùng loại ngày, cùng buổi; gộp ${d.relMonths} tháng, khoảng tin cậy 95%.`, `Vs the average of hosts on the same day type and time of day; pooled over ${d.relMonths} months, 95% confidence interval.`)}</div>
          <div className="tw"><table dangerouslySetInnerHTML={{ __html: hostTableHtml(d, hs) }} /></div>
        </div>
      )}
      {activeDay && (
        <div className="pn">
          <div className="pnh">Host PFM · {tr("theo loại ngày", "by day type")}</div>
          <div className="tabs">
            {dayTabs.map((b) => (
              <button key={b} type="button" className={b === activeDay ? "seg-on" : ""} onClick={() => setDayTab(b)}>{`${DAY_TYPE_SHORT[b]} · ${d.team[b].sessions} ${tr("phiên", "sessions")}`}</button>
            ))}
          </div>
          <div className="tw"><table dangerouslySetInnerHTML={{ __html: hostDayTableHtml(d, activeDay) }} /></div>
          <div className="legend"><span>{tr(`▲ ▼ = cao hơn / thấp hơn trung bình team từ ${DAY_TYPE_DIFF_THRESHOLD}% trở lên trong loại ngày đó (chỉ host từ ${MIN_RANK_SESSIONS} phiên; tên kèm số = số phiên khi chưa đủ). Chưa loại trừ biến động ngẫu nhiên.`, `▲ ▼ = ${DAY_TYPE_DIFF_THRESHOLD}% or more above / below the team average for that day type (only hosts with ${MIN_RANK_SESSIONS}+ sessions; a number after the name = sessions when fewer). Random variation is not ruled out.`)}</span></div>
        </div>
      )}
      <div className="stk">
        {d.spread && (
          <div className="pn">
            <div className="pnh">{tr(`Phân bố ${METRIC.gmvPerHour} của ${d.spread.count} phiên`, `${METRIC.gmvPerHour} distribution across ${d.spread.count} sessions`)}</div>
            <div className="pns">{tr("Bỏ phiên dưới 6 phút. Vạch dọc = trung vị.", "Sessions under 6 minutes excluded. Vertical line = median.")}</div>
            <div className="bx" dangerouslySetInnerHTML={{ __html: spreadHtml(d.spread) }} />
          </div>
        )}
        {d.slots.some((s) => s.cur != null || s.prev != null) && (
          <div className="pn">
            <div className="pnh">{tr(`${METRIC.gmvPerHour} theo khung giờ`, `${METRIC.gmvPerHour} by time slot`)}</div>
            <div className="tw">
              <table
                dangerouslySetInnerHTML={{
                  __html: tbl(
                    [tr("Khung giờ", "Time slot"), tr("Phiên", "Sessions"), d.prevMonthLabel, d.curMonthLabel, "±"],
                    d.slots.map((s) => [
                      esc(s.label),
                      `${s.prevN} → ${s.curN}`,
                      s.prev != null ? fmtVndShort(s.prev) : "—",
                      s.cur != null ? fmtVndShort(s.cur) : "—",
                      s.change == null ? "—" : { t: pctSigned(s.change), c: s.tone === "down" ? "dn" : s.tone === "up" ? "up" : "nt" }
                    ])
                  )
                }}
              />
            </div>
          </div>
        )}
      </div>
      <div className="pn">
        <div className="pnh">{tr(`Top ${d.top.length} phiên theo ${METRIC.gmvPerHour}`, `Top ${d.top.length} sessions by ${METRIC.gmvPerHour}`)}</div>
        <div className="pns">{tr("Phiên từ 1 giờ trở lên.", "Sessions of 1 hour or longer.")}</div>
        <div className="tw">
          <table
            dangerouslySetInnerHTML={{
              __html: tbl(
                ["#", tr("Bắt đầu", "Start"), ...(topHasHost ? ["Host"] : []), tr("Loại ngày", "Day type"), tr("Giờ", "Hours"), METRIC.gmvPerHour, METRIC.gmv, "Orders", shopee ? METRIC.viewers : "Views", shopee ? METRIC.atcRate : METRIC.productCtr, shopee ? `${METRIC.orders}/${METRIC.atc}` : METRIC.ctor],
                d.top.map((s, i) => [String(i + 1), fmtSessionStart(s.startTime), ...(topHasHost ? [s.host ? esc(d.shortName(s.host)) : "—"] : []), s.dayType ?? "—", dec(s.hours, 1), fmtVndShort(s.gmvPerHour), fmtVndShort(s.gmv), fmtInt(s.orders), fmtInt(s.views), s.ctr != null ? fmtPct(s.ctr) : "—", s.ctor != null ? { t: fmtPct(s.ctor), c: !shopee && s.ctor >= 1.6 ? "up" : "" } : "—"])
              )
            }}
          />
        </div>
      </div>
    </>
  );
};
