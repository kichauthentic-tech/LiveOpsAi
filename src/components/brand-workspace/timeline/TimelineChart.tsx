import React, { useEffect, useMemo, useRef, useState } from "react";
import { dm, vn } from "../../../lib/timeline/dates";
import type { NumLane, Part, TimelineSpec } from "../../../lib/timeline/spec";
import type { ChangePoint, LaneKey, Stage, TimelineBar, TimelineDay } from "../../../lib/timeline/types";

export const LANES: { key: LaneKey; label: string; color: string }[] = [
  { key: "camp", label: "Chiến dịch", color: "var(--tl-camp)" },
  { key: "platform", label: "Campaign sàn", color: "var(--tl-platform)" },
  { key: "price", label: "Giảm giá", color: "var(--tl-price)" },
  { key: "voucher", label: "Voucher shop", color: "var(--tl-voucher)" },
  { key: "combo", label: "Combo", color: "var(--tl-combo)" },
  { key: "gift", label: "Quà tặng", color: "var(--tl-gift)" },
  { key: "flash", label: "Flash sale", color: "var(--tl-flash)" },
  { key: "stock", label: "Hàng", color: "var(--danger)" },
  { key: "note", label: "Ghi chú", color: "var(--tl-note)" }
];
export const barColor = (b: TimelineBar): string =>
  b.lane === "stock" ? (b.tone === "ok" ? "var(--success)" : b.tone === "mid" ? "var(--warning)" : "var(--danger)") : LANES.find((l) => l.key === b.lane)!.color;

export interface LaneNote { /** Dòng nhỏ dưới tên làn. */ sub?: string; /** Chữ khi làn trống. */ empty: string }
export type Pick = { bar: TimelineBar } | { point: ChangePoint } | { stage: Stage };

interface Props {
  spec: TimelineSpec;
  days: TimelineDay[];
  stages: Stage[];
  bars: TimelineBar[];
  points: ChangePoint[];
  lanes: Partial<Record<LaneKey, LaneNote>>;
  nums: NumLane[];
  /** Khoảng đang chọn để tô nền. */
  range: { start: string; end: string; color: string } | null;
  onHover: (date: string | null) => void;
  onDay: (date: string) => void;
  onPick: (p: Pick) => void;
}

const niceMax = (v: number): number => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((k) => k * p >= v) ?? 10) * p;
};
const clip = (t: string, width: number, per = 6.6): string => {
  const n = Math.floor(width / per);
  return t.length <= n ? t : n > 5 ? `${t.slice(0, n - 1).trim()}…` : "";
};
const press = (fn: () => void) => ({ onClick: (e: React.MouseEvent) => { e.stopPropagation(); fn(); }, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } } });

/** Đuôi sau tên thanh. */
const tailOf = (b: TimelineBar): string => {
  if (b.idle) return " · hết sản phẩm";
  if (b.orders === 0) return " · 0 đơn";
  return b.lane === "platform" && b.orders ? ` · ${vn(b.orders)} đơn` : "";
};
/** Campaign sàn ghi số sản phẩm, Flash Sale ghi khung giờ. */
const tipOf = (b: TimelineBar): string => (b.detail && (b.lane === "platform" || b.lane === "flash") ? `. ${b.detail}` : "");

const TOP = 72, GH = 214, ROW = 25;

const TimelineChartInner: React.FC<Props> = ({ spec, days, stages, bars, points, lanes, nums, range, onHover, onDay, onPick }) => {
  const scr = useRef<HTMLDivElement>(null);
  const lab = useRef<HTMLDivElement>(null);
  const cur = useRef<SVGRectElement>(null);
  const [avail, setAvail] = useState(900);
  useEffect(() => {
    const el = scr.current;
    if (!el) return;
    const read = () => setAvail(el.clientWidth - (lab.current?.offsetWidth ?? 132));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = days.length, long = n > 40;
  const W = Math.max(avail, n * (long ? 11 : 21)), w = W / n;
  const idx = useMemo(() => new Map(days.map((d, i) => [d.date, i])), [days]);
  const first = days[0].date, last = days[n - 1].date;
  const x0 = (d: string) => idx.get(d < first ? first : d)! * w;
  const x1 = (d: string) => (idx.get(d > last ? last : d)! + 1) * w;
  const max = niceMax(Math.max(...days.map((d) => d.gmv ?? d.liveGmv ?? 0)) / 1e6);
  const labels: { y: number; t: string; sub?: string; parts?: Part[] }[] = [{ y: TOP + 26, t: days.every((d) => d.gmv == null) ? spec.words.live : spec.words.gmv, sub: "triệu mỗi ngày", parts: days.every((d) => d.gmv == null) ? undefined : [...spec.segments].reverse() }];

  const ticks = (y: number) => days.map((d, i) => {
    const day = +d.date.slice(8), step = long ? 7 : w < 26 ? 2 : 1;
    if ((day - 1) % step !== 0 || (step > 1 && day > 28)) return null;
    return <text key={d.date} x={long && i === 0 ? 2 : i * w + w / 2} y={y} textAnchor={long && i === 0 ? "start" : "middle"}>{long ? dm(d.date) : day}</text>;
  });

  let y = TOP + GH + 28;
  const laneEls: React.ReactNode[] = [];
  const line = (yy: number, k: string) => <line key={k} x1={0} x2={W} y1={yy} y2={yy} stroke="var(--border)" />;
  // ---- làn số
  const drawNum = (l: NumLane) => {
    const { key, color } = l;
    const scale = l.unit === "money" ? 1e6 : 1;
    const fmt = (v: number) => (l.unit === "count" ? (v >= 1000 ? `${vn(v / 1000, 1)}K` : vn(v)) : vn(v, v < 1 && l.unit === "pct" ? 2 : v < 10 ? 1 : 0));
    const vals = days.map((d) => { const v = d[key]; return v == null ? null : v / scale; }), none = vals.every((v) => v == null);
    // Tên các phần nằm ngay dưới tên làn ⇒ làn có phần cao hơn một chút.
    const H = none ? 46 : l.parts ? 47 + 15 * l.parts.length : 74, B = y + H - 8, top = Math.max(...vals.map((v) => v ?? 0), 0) || 1;
    laneEls.push(line(y, `l${key}`));
    labels.push({ y: y + 11, t: l.label, sub: none ? undefined : l.sub, parts: none ? undefined : l.parts });
    days.forEach((d, i) => {
      const v = vals[i];
      if (v == null) return;
      const h = Math.max(v > 0 ? 1 : 0, ((H - 26) * v) / top), st = l.parts && d.stacks?.[key];
      let yy = B;
      const rects: [string, number, string][] = st ? l.parts!.map((p) => [p.key, (h * (st[p.key] ?? 0)) / scale / (v || 1), p.color]) : [["", h, color]];
      rects.forEach(([k, hh, c]) => {
        if (hh <= 0) return;
        yy -= hh;
        laneEls.push(<rect key={`${key}${i}${k}`} x={i * w + 1.5} y={yy} width={Math.max(1, w - 3)} height={hh} rx={hh > 3 ? 1.5 : 0} fill={c} />);
      });
      if (w >= 28 && v > 0) laneEls.push(<text key={`${key}t${i}`} x={i * w + w / 2} y={B - h - 3} textAnchor="middle" style={{ fontSize: 11 }}>{fmt(v)}</text>);
    });
    // Quãng thiếu file ở đầu hoặc cuối kỳ: nói ra, không để trống như thể bằng 0.
    let a = 0;
    while (a < n && vals[a] == null) a++;
    let z = n;
    while (z > a && vals[z - 1] == null) z--;
    const gap = a === n ? [0, n] : n - z > 3 ? [z, n] : a > 3 ? [0, a] : null;
    if (gap) laneEls.push(<text key={`${key}g`} x={gap[0] * w + 8} y={none ? y + 21 : B - 14}>Chưa có số liệu</text>);
    y += H;
  };
  nums.filter((l) => l.top).forEach(drawNum);

  // ---- làn chương trình
  for (const L of LANES) {
    const note = lanes[L.key];
    if (!note) continue;
    const list = bars.filter((b) => b.lane === L.key && b.end >= first && b.start <= last);
    // Xếp hàng trước, rồi mới biết mỗi thanh còn bao nhiêu chỗ trống hai bên để viết tên.
    const rows: TimelineBar[][] = [];
    const rowOf = new Map<TimelineBar, number>();
    for (const b of list) {
      let r = rows.findIndex((x) => x[x.length - 1].end < b.start);
      if (r < 0) r = rows.push([]) - 1;
      rows[r].push(b);
      rowOf.set(b, r);
    }
    laneEls.push(line(y, `l${L.key}`));
    labels.push({ y: y + 7, t: spec.laneLabels?.[L.key] ?? L.label, sub: note.sub });
    const top = y;
    list.forEach((b) => {
      const r = rowOf.get(b)!, at = rows[r].indexOf(b);
      const x = x0(b.start), ww = x1(b.end) - x, yy = top + 6 + r * ROW, c = barColor(b);
      const zero = b.orders === 0 || !!b.idle, fade = b.endEstimated;
      const name = `${b.name}${b.count && b.count > 1 ? ` ×${b.count}` : ""}${tailOf(b)}`;
      // Thanh ngắn: tên tràn sang chỗ trống bên phải, hết chỗ thì sang bên trái (chỉ khi thanh trước chưa viết tới đó).
      const need = name.length * 6.6 + 14;
      const next = rows[r][at + 1], prev = rows[r][at - 1];
      const right = (next ? x0(next.start) : W) - x - 4;
      const left = x - (prev ? Math.max(x1(prev.end), x0(prev.start) + 9 + prev.name.length * 6.6) : 0) - 8;
      const toLeft = need > right && left > right && left >= Math.min(need, 120);
      const room = toLeft ? left : Math.max(ww, right);
      laneEls.push(
        <g key={b.id} className="tl-pg" tabIndex={0} role="button" aria-label={name} {...press(() => onPick({ bar: b }))}>
          <title>{`${name}, ${dm(b.start)} đến ${dm(b.end)}${tipOf(b)}`}</title>
          {fade && <linearGradient id={`tlg-${b.id}`}><stop offset=".55" stopColor={c} stopOpacity=".3" /><stop offset="1" stopColor={c} stopOpacity=".04" /></linearGradient>}
          <rect className="f" x={x + 1} y={yy} width={Math.max(2, ww - 2)} height={21} rx={4} fill={fade ? `url(#tlg-${b.id})` : c} fillOpacity={fade ? 1 : zero ? 0.06 : 0.26} stroke={zero ? c : undefined} strokeDasharray={zero ? "3 3" : undefined} />
          {b.start >= first && <rect x={x + 1} y={yy} width={3} height={21} rx={1.5} fill={c} />}
          <text className="b" x={toLeft ? x - 5 : x + 9} y={yy + 15} textAnchor={toLeft ? "end" : undefined}>{clip(name, room - 14)}</text>
        </g>
      );
    });
    if (!list.length) laneEls.push(<text key={`e${L.key}`} x={8} y={y + 21}>{note.empty}</text>);
    y += Math.max(1, rows.length, note.sub ? 1.5 : 1) * ROW + 11;
  }

  nums.filter((l) => !l.top).forEach(drawNum);
  {
    const H = 78, B = y + H - 8, top = Math.max(...days.map((d) => d.hours), 1);
    laneEls.push(line(y, "lh"));
    labels.push({ y: y + 11, t: "Giờ live", sub: "đỏ: 0 đơn" });
    days.forEach((d, i) => {
      if (!d.hours) return;
      const h = (d.hours / top) * (H - 26), h0 = (d.zeroHours / top) * (H - 26);
      laneEls.push(<rect key={`h${i}`} x={i * w + 1.5} y={B - h} width={Math.max(1, w - 3)} height={h - h0} rx={1.5} fill="var(--tl-rest)" />);
      if (h0 > 0) laneEls.push(<rect key={`z${i}`} x={i * w + 1.5} y={B - h0} width={Math.max(1, w - 3)} height={h0} rx={1.5} fill="var(--danger)" />);
      if (w >= 28) laneEls.push(<text key={`ht${i}`} x={i * w + w / 2} y={B - h - 3} textAnchor="middle" style={{ fontSize: 11 }}>{vn(d.hours)}</text>);
    });
    y += H;
  }
  const total = y + 26;

  const dayAt = (clientX: number, el: Element) => days[Math.floor((clientX - el.getBoundingClientRect().left) / w)]?.date ?? null;
  return (
    <div className="tl-chart">
      <div className="tl-scroll" ref={scr}>
        <div className="tl-in">
          <div className="tl-lab" ref={lab} style={{ height: total }}>
            {labels.map((l) => <div key={l.t} style={{ top: l.y }}>{l.t}{l.parts ? <small className="tl-pt">{l.parts.map((p) => <span key={p.key}><i style={{ background: p.color }} />{p.label}</span>)}</small> : l.sub && <small>{l.sub}</small>}</div>)}
          </div>
          <svg
            width={W} height={total} viewBox={`0 0 ${W} ${total}`} role="group" aria-label={`${spec.words.gmv} và mọi thay đổi theo ngày`}
            onPointerMove={(e) => {
              if (e.pointerType === "touch") return;
              const d = dayAt(e.clientX, e.currentTarget);
              if (d && cur.current) { cur.current.setAttribute("x", String(x0(d))); cur.current.setAttribute("opacity", ".09"); }
              onHover(d);
            }}
            onPointerLeave={() => { cur.current?.setAttribute("opacity", "0"); onHover(null); }}
            onClick={(e) => { const d = dayAt(e.clientX, e.currentTarget); if (d) onDay(d); }}
          >
            {range && range.start <= last && range.end >= first && <rect x={x0(range.start)} y={62} width={x1(range.end) - x0(range.start)} height={total - 84} fill={range.color} opacity={0.1} />}
            {stages.map((s) => {
              const x = x0(s.start), ww = x1(s.end) - x, c = s.tone === "high" ? "var(--accent)" : s.tone === "low" ? "var(--danger)" : "var(--tl-rest)";
              const avg = s.gmvPerDay == null ? "" : `${vn(s.gmvPerDay / 1e6, ww > 54 && s.gmvPerDay < 99.95e6 ? 1 : 0)}M`;
              return (
                <g key={s.start} className="tl-pg" tabIndex={0} role="button" aria-label={`Giai đoạn ${dm(s.start)} đến ${dm(s.end)}`} {...press(() => onPick({ stage: s }))}>
                  <rect className="f" x={x + 1} y={20} width={Math.max(2, ww - 2)} height={36} fill="transparent" />
                  <rect x={x + 1} y={56} width={Math.max(2, ww - 2)} height={3} rx={1.5} fill={c} />
                  {avg.length * 7 + 2 < ww && <text className="v" x={x + 2} y={49} style={{ fontSize: ww > 70 ? 14 : 12 }}>{avg}</text>}
                  <text x={x + 2} y={32}>{clip(s.label, ww - 5, 6.1)}</text>
                </g>
              );
            })}
            {[max / 2, max].map((v) => {
              const yy = TOP + GH - (GH * v) / max;
              return <g key={v}><line x1={0} x2={W} y1={yy} y2={yy} stroke="var(--border)" /><text x={W - 3} y={yy - 4} textAnchor="end">{vn(v, v % 1 ? 1 : 0)}</text></g>;
            })}
            {days.map((d, i) => {
              const parts: [number, string, number][] = d.gmv != null ? spec.segments.map((g) => [d[g.key] ?? 0, g.color, 1]) : d.liveGmv != null ? [[d.liveGmv, "var(--accent)", 0.45]] : [];
              let yy = TOP + GH;
              return parts.map(([v, c, op], j) => {
                const h = Math.max(v > 0 ? 1 : 0, (GH * v) / 1e6 / max);
                yy -= h;
                return <rect key={`${i}-${j}`} x={i * w + 1.5} y={yy} width={Math.max(1, w - 3)} height={Math.max(0, h - (h > 4 ? 1 : 0))} rx={1.5} fill={c} opacity={op} />;
              });
            })}
            {days.map((d, i) => d.bigOrders && (
              <text key={`big${d.date}`} className="v" x={i * w + w / 2} y={Math.max(TOP + 32, TOP + GH - (GH * d.gmv!) / 1e6 / max - 5)} textAnchor="middle" style={{ fontSize: 11 }}>{w >= 34 ? `${vn(d.orders!)} đơn` : vn(d.orders!)}</text>
            ))}
            {ticks(TOP + GH + 17)}
            {laneEls}
            {line(y, "lz")}
            {ticks(y + 17)}
            {points.map((p, i) => {
              const x = x0(p.date);
              return (
                <g key={p.date}>
                  <line x1={x} x2={x} y1={TOP} y2={total - 22} stroke="var(--text)" strokeDasharray="2 4" opacity={0.45} pointerEvents="none" />
                  <g className="tl-pg" tabIndex={0} role="button" aria-label={`Mốc ${i + 1}: ${p.text}`} {...press(() => onPick({ point: p }))}>
                    <title>{`${dm(p.date)}: ${p.text}`}</title>
                    <circle className="f" cx={Math.max(11, x)} cy={TOP + 8} r={9.5} fill="var(--text)" />
                    <text x={Math.max(11, x)} y={TOP + 12} textAnchor="middle" style={{ fill: "var(--surface)", fontWeight: 700, fontSize: 11, pointerEvents: "none" }}>{i + 1}</text>
                  </g>
                </g>
              );
            })}
            <rect ref={cur} y={TOP - 6} width={w} height={total - TOP - 16} fill="var(--text)" opacity={0} pointerEvents="none" />
          </svg>
        </div>
      </div>
    </div>
  );
};

// Rê chuột đổi ngày liên tục ở dải trên; biểu đồ (hàng nghìn phần tử) không được vẽ lại theo.
export const TimelineChart = React.memo(TimelineChartInner);
