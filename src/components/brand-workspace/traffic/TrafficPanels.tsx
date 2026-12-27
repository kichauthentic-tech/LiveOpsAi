import React from "react";
import { CHANNEL } from "../../../lib/metricGlossary";
import { dm, vn } from "../../../lib/timeline/dates";
import { byOrders, isOther, sumSources, trafficMoves, weakSource, type Source, type TrafficBook } from "../../../lib/traffic/trafficBook";
import { DemoPanel, DemoTable, Html, type DemoKpi } from "../report/DemoBlocks";
import { esc, fmtM, fmtP, hbars, tbl, type Cell } from "../report/demoCharts";

// Tab Nguồn khách của Analytics (27/12/2026): khách vào thẻ sản phẩm từ đâu, nguồn nào nhấp nhiều mà ít mua, nguồn nào tăng giảm.
// Số tính ở lib/traffic/trafficBook.ts, ở đây chỉ vẽ. Màn nội bộ, không có bản tiếng Anh. `word`: "GMV" hoặc "Doanh số" theo sàn.

const ratio = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
const pc = (a: number, b: number) => fmtP(ratio(a, b), 0, false);
const per100 = (a: number, b: number) => (b > 0 ? vn(ratio(a, b), 1) : "—");
const money = (v: number) => (Math.abs(v) < 500 ? "0" : fmtM(v));
const FEW_ORDERS = 30;
const OTHER_BIG = 30;

export function trafficHeadline(b: TrafficBook, word: string): string {
  const k = byOrders(b) ? "orders" : "gmv", t = sumSources(b.card)[k], top = b.card.filter((s) => !isOther(s)).sort((x, y) => y[k] - x[k])[0];
  return top && t > 0 ? `${top.name} mang về ${pc(top[k], t)} ${k === "gmv" ? word : "đơn"} của ${CHANNEL.productCard}` : `${vn(sumSources(b.card).clicks)} lượt nhấp, chưa ra đơn`;
}
export const trafficSpan = (b: TrafficBook): string => `Số từ ${dm(b.from)} đến ${dm(b.to)}, không gồm livestream và video`;

export function trafficKpis(b: TrafficBook, prev: TrafficBook | null, word: string): DemoKpi[] {
  const s = sumSources(b.card), p = prev && sumSources(prev.card);
  const was = (v: string) => (p ? `Tháng trước ${v}` : "");
  return [
    { lab: `${word} ${CHANNEL.productCard}`, val: fmtM(s.gmv), note: `${fmtM(s.gmv / b.days)} mỗi ngày${p && prev ? `, tháng trước ${fmtM(p.gmv / prev.days)}` : ""}` },
    { lab: "Lượt nhấp", val: vn(s.clicks), note: `${vn(s.clicks / b.days)} mỗi ngày${p && prev ? `, tháng trước ${vn(p.clicks / prev.days)}` : ""}` },
    { lab: "Nhấp trên 100 lượt xem", val: per100(s.clicks, s.views), note: was(per100(p?.clicks ?? 0, p?.views ?? 0)) },
    { lab: "Đơn trên 100 lượt nhấp", val: per100(s.orders, s.clicks), note: was(per100(p?.orders ?? 0, p?.clicks ?? 0)) }
  ];
}

const Bars: React.FC<{ title: string; sub?: string; list: Source[]; by: "gmv" | "clicks" | "orders" }> = ({ title, sub, list, by }) => {
  const total = sumSources(list)[by], rows = list.filter((s) => s[by] > 0).sort((a, b) => +isOther(a) - +isOther(b) || b[by] - a[by]);
  return (
    <DemoPanel title={title} sub={sub}>
      <div className="hb"><Html style={{ display: "contents" }} html={hbars(rows.map((s) => ({ name: s.name, sub: by === "gmv" ? `${vn(s.orders)} đơn` : by === "orders" ? money(s.gmv) : undefined, value: s[by], text: `${by === "gmv" ? money(s[by]) : `${vn(s[by])}${by === "orders" ? " đơn" : ""}`} <small>${pc(s[by], total)}</small>`, dim: isOther(s) })))} /></div>
    </DemoPanel>
  );
};

const RatePanel: React.FC<{ list: Source[] }> = ({ list }) => {
  const t = sumSources(list), weak = weakSource(list);
  const sub = weak
    ? `${weak.name}: ${vn(weak.clicks)} lượt nhấp, ${vn(weak.orders)} đơn. Bằng mức chung thì được khoảng ${vn(weak.expected)} đơn.`
    : t.orders < FEW_ORDERS ? "Ít đơn, chưa so được các nguồn." : "Không nguồn nào mua kém hẳn mức chung.";
  return (
    <DemoPanel title="Nguồn nào nhấp nhiều mà ít mua" sub={sub}>
      <DemoTable html={tbl(["Nguồn", "Lượt xem", "Lượt nhấp", "Nhấp / 100 xem", "Đơn", "Đơn / 100 nhấp"], [
        ...[...list].sort((a, b) => b.clicks - a.clicks).map((s) => [esc(s.name), vn(s.views), vn(s.clicks), per100(s.clicks, s.views), vn(s.orders), { t: per100(s.orders, s.clicks), c: s.name === weak?.name ? "dn" : undefined, s: "font-weight:700" }]),
        { hl: true, c: ["Tất cả", vn(t.views), vn(t.clicks), per100(t.clicks, t.views), vn(t.orders), per100(t.orders, t.clicks)] }
      ])} />
    </DemoPanel>
  );
};

const MovePanel: React.FC<{ b: TrafficBook; prev: TrafficBook; word: string }> = ({ b, prev, word }) => {
  const by = byOrders(b) || byOrders(prev) ? "orders" : "gmv", name = by === "gmv" ? word : "Đơn", show = by === "gmv" ? money : (v: number) => vn(v);
  const list = trafficMoves(b, prev, by), sum = (k: "clicks" | "clicksBefore" | "value" | "valueBefore") => list.reduce((a, m) => a + m[k], 0);
  const change = (now: number, before: number) => { const p = before > 0 ? ratio(now - before, before) : null; return p == null ? "tháng trước chưa có" : Math.abs(p) < 5 ? "gần như không đổi" : `${p > 0 ? "tăng" : "giảm"} ${fmtP(Math.abs(p), 0, false)}`; };
  const diff = (v: number): Cell => ({ t: `${v > 0 && show(v) !== "0" ? "+" : ""}${show(v)}`, c: v > 0 ? "up" : v < 0 ? "dn" : "nt" });
  const total = { clicks: sum("clicks"), clicksBefore: sum("clicksBefore"), value: sum("value"), valueBefore: sum("valueBefore") };
  const row = (label: string, m: typeof total): Cell[] => [label, vn(m.clicks), vn(m.clicksBefore), show(m.value), show(m.valueBefore), diff(m.value - m.valueBefore)];
  return (
    <DemoPanel title="Nguồn nào tăng, giảm so với tháng trước" sub={`Lượt nhấp ${change(total.clicks, total.clicksBefore)}, ${by === "gmv" ? word : "đơn"} ${change(total.value, total.valueBefore)}.${b.days !== prev.days ? ` Tháng trước tính trên ${b.days} ngày.` : ""}`}>
      <DemoTable html={tbl(["Nguồn", "Lượt nhấp", "Tháng trước", name, "Tháng trước", "Chênh"], [...list.map((m) => row(esc(m.name), m)), { hl: true, c: row("Tất cả", total) }])} />
    </DemoPanel>
  );
};

export const TrafficPanels: React.FC<{ b: TrafficBook; prev: TrafficBook | null; word: string }> = ({ b, prev, word }) => {
  const by = byOrders(b) ? "orders" : "gmv", t = sumSources(b.card), other = b.card.find(isOther), share = other ? ratio(other[by], t[by]) : 0;
  const most = b.card.filter((s) => !isOther(s)).sort((x, y) => y.clicks - x.clicks)[0];
  return (
    <>
      <div className="g2">
        <Bars title="Khách mua đến từ đâu" sub={share >= OTHER_BIG ? `${fmtP(share, 0, false)} ở nguồn Khác, sàn không nói rõ.` : undefined} list={b.card} by={by} />
        <Bars title="Khách nhấp đến từ đâu" sub={most && `Đông nhất: ${most.name}, ${pc(most.clicks, t.clicks)}.`} list={b.card} by="clicks" />
      </div>
      <RatePanel list={b.card} />
      {prev && <MovePanel b={b} prev={prev} word={word} />}
      {b.live.some((s) => s.gmv > 0) && <Bars title="Khách mua trong livestream đến từ đâu" list={b.live} by={by} />}
    </>
  );
};
