import React from "react";
import { numLocale, t as tr } from "../../../lib/displayLang";
import { CHANNEL } from "../../../lib/metricGlossary";
import { dm } from "../../../lib/timeline/dates";
import { byOrders, isOther, sumSources, trafficMoves, weakSource, type Source, type TrafficBook } from "../../../lib/traffic/trafficBook";
import { DemoPanel, DemoTable, Html, type DemoKpi } from "../report/DemoBlocks";
import { esc, fmtM, fmtP, hbars, tbl, type Cell } from "../report/demoCharts";

// Tab Nguồn khách của Analytics (27/12/2026): khách vào thẻ sản phẩm từ đâu, nguồn nào nhấp nhiều mà ít mua, nguồn nào tăng giảm.
// Số tính ở lib/traffic/trafficBook.ts, ở đây chỉ vẽ. Dùng chung cho Analytics và Report Tháng (có bản tiếng Anh). `word`: "GMV" hoặc "Doanh số" theo sàn.

const vn = (v: number, d = 0) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const EN_SOURCE: Record<string, string> = { "cửa hàng": "Shop page", "đề xuất": "Recommendations", "tìm kiếm": "Search", "khuyến mãi": "Promotions", "trang trưng bày": "Creator showcase", "giỏ hàng": "Cart", "đơn mua của tôi": "My purchases", "trang chủ shopee live": "Shopee Live home", "thẻ live": "Live tab", "khác": "Other" };
/** Tên nguồn theo ngôn ngữ đang hiện. Nguồn chưa có tên tiếng Anh thì giữ tên của sàn. */
const srcName = (n: string) => tr(n, EN_SOURCE[n.toLowerCase()] ?? n);
const orderWord = () => tr("đơn", "orders");
const ratio = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
const pc = (a: number, b: number) => fmtP(ratio(a, b), 0, false);
const per100 = (a: number, b: number) => (b > 0 ? vn(ratio(a, b), 1) : "—");
const money = (v: number) => (Math.abs(v) < 500 ? "0" : fmtM(v));
const FEW_ORDERS = 30;
const OTHER_BIG = 30;

export function trafficHeadline(b: TrafficBook, word: string): string {
  const k = byOrders(b) ? "orders" : "gmv", t = sumSources(b.card)[k], top = b.card.filter((s) => !isOther(s)).sort((x, y) => y[k] - x[k])[0];
  const clicks = vn(sumSources(b.card).clicks), what = k === "gmv" ? word : orderWord();
  return top && t > 0 ? tr(`${top.name} mang về ${pc(top[k], t)} ${what} của ${CHANNEL.productCard}`, `${srcName(top.name)} brought ${pc(top[k], t)} of ${CHANNEL.productCard} ${what}`) : tr(`${clicks} lượt nhấp, chưa ra đơn`, `${clicks} clicks, no orders yet`);
}
export const trafficSpan = (b: TrafficBook): string => tr(`Số từ ${dm(b.from)} đến ${dm(b.to)}, không gồm livestream và video`, `${dm(b.from)} to ${dm(b.to)}, livestream and video not included`);

export function trafficKpis(b: TrafficBook, prev: TrafficBook | null, word: string): DemoKpi[] {
  const s = sumSources(b.card), p = prev && sumSources(prev.card);
  const was = (v: string) => (p ? tr(`Tháng trước ${v}`, `Last month ${v}`) : "");
  const daily = (now: number, before: number | null, f: (v: number) => string) => tr(`${f(now / b.days)} mỗi ngày`, `${f(now / b.days)} a day`) + (before != null && prev ? tr(`, tháng trước ${f(before / prev.days)}`, `, last month ${f(before / prev.days)}`) : "");
  return [
    { lab: `${word} ${CHANNEL.productCard}`, val: fmtM(s.gmv), note: daily(s.gmv, p && p.gmv, fmtM) },
    { lab: tr("Lượt nhấp", "Clicks"), val: vn(s.clicks), note: daily(s.clicks, p && p.clicks, (v) => vn(v)) },
    { lab: tr("Nhấp trên 100 lượt xem", "Clicks per 100 views"), val: per100(s.clicks, s.views), note: was(per100(p?.clicks ?? 0, p?.views ?? 0)) },
    { lab: tr("Đơn trên 100 lượt nhấp", "Orders per 100 clicks"), val: per100(s.orders, s.clicks), note: was(per100(p?.orders ?? 0, p?.clicks ?? 0)) }
  ];
}

const Bars: React.FC<{ title: string; sub?: string; list: Source[]; by: "gmv" | "clicks" | "orders" }> = ({ title, sub, list, by }) => {
  const total = sumSources(list)[by], rows = list.filter((s) => s[by] > 0).sort((a, b) => +isOther(a) - +isOther(b) || b[by] - a[by]);
  return (
    <DemoPanel title={title} sub={sub}>
      <div className="hb"><Html style={{ display: "contents" }} html={hbars(rows.map((s) => ({ name: srcName(s.name), sub: by === "gmv" ? `${vn(s.orders)} ${orderWord()}` : by === "orders" ? money(s.gmv) : undefined, value: s[by], text: `${by === "gmv" ? money(s[by]) : `${vn(s[by])}${by === "orders" ? ` ${orderWord()}` : ""}`} <small>${pc(s[by], total)}</small>`, dim: isOther(s) })))} /></div>
    </DemoPanel>
  );
};

const RatePanel: React.FC<{ list: Source[] }> = ({ list }) => {
  const t = sumSources(list), weak = weakSource(list);
  const sub = weak
    ? tr(`${weak.name}: ${vn(weak.clicks)} lượt nhấp, ${vn(weak.orders)} đơn. Bằng mức chung thì được khoảng ${vn(weak.expected)} đơn.`, `${srcName(weak.name)}: ${vn(weak.clicks)} clicks, ${vn(weak.orders)} orders. At the average rate it would be about ${vn(weak.expected)} orders.`)
    : t.orders < FEW_ORDERS ? tr("Ít đơn, chưa so được các nguồn.", "Too few orders to compare sources.") : tr("Không nguồn nào mua kém hẳn mức chung.", "No source converts far below average.");
  return (
    <DemoPanel title={tr("Nguồn nào nhấp nhiều mà ít mua", "Sources with many clicks but few orders")} sub={sub}>
      <DemoTable html={tbl([tr("Nguồn", "Source"), tr("Lượt xem", "Views"), tr("Lượt nhấp", "Clicks"), tr("Nhấp / 100 xem", "Clicks / 100 views"), tr("Đơn", "Orders"), tr("Đơn / 100 nhấp", "Orders / 100 clicks")], [
        ...[...list].sort((a, b) => b.clicks - a.clicks).map((s) => [esc(srcName(s.name)), vn(s.views), vn(s.clicks), per100(s.clicks, s.views), vn(s.orders), { t: per100(s.orders, s.clicks), c: s.name === weak?.name ? "dn" : undefined, s: "font-weight:700" }]),
        { hl: true, c: [tr("Tất cả", "Total"), vn(t.views), vn(t.clicks), per100(t.clicks, t.views), vn(t.orders), per100(t.orders, t.clicks)] }
      ])} />
    </DemoPanel>
  );
};

const MovePanel: React.FC<{ b: TrafficBook; prev: TrafficBook; word: string }> = ({ b, prev, word }) => {
  const by = byOrders(b) || byOrders(prev) ? "orders" : "gmv", name = by === "gmv" ? word : tr("Đơn", "Orders"), show = by === "gmv" ? money : (v: number) => vn(v);
  const list = trafficMoves(b, prev, by), sum = (k: "clicks" | "clicksBefore" | "value" | "valueBefore") => list.reduce((a, m) => a + m[k], 0);
  const change = (now: number, before: number) => { const p = before > 0 ? ratio(now - before, before) : null; return p == null ? tr("tháng trước chưa có", "had none last month") : Math.abs(p) < 5 ? tr("gần như không đổi", "almost unchanged") : `${p > 0 ? tr("tăng", "up") : tr("giảm", "down")} ${fmtP(Math.abs(p), 0, false)}`; };
  const diff = (v: number): Cell => ({ t: `${v > 0 && show(v) !== "0" ? "+" : ""}${show(v)}`, c: v > 0 ? "up" : v < 0 ? "dn" : "nt" });
  const total = { clicks: sum("clicks"), clicksBefore: sum("clicksBefore"), value: sum("value"), valueBefore: sum("valueBefore") };
  const row = (label: string, m: typeof total): Cell[] => [label, vn(m.clicks), vn(m.clicksBefore), show(m.value), show(m.valueBefore), diff(m.value - m.valueBefore)];
  return (
    <DemoPanel title={tr("Nguồn nào tăng, giảm so với tháng trước", "Sources up or down vs last month")} sub={`${tr("Lượt nhấp", "Clicks")} ${change(total.clicks, total.clicksBefore)}, ${by === "gmv" ? word : orderWord()} ${change(total.value, total.valueBefore)}.${b.days !== prev.days ? tr(` Tháng trước tính trên ${b.days} ngày.`, ` Last month is scaled to ${b.days} days.`) : ""}`}>
      <DemoTable html={tbl([tr("Nguồn", "Source"), tr("Lượt nhấp", "Clicks"), tr("Tháng trước", "Last month"), name, tr("Tháng trước", "Last month"), tr("Chênh", "Change")], [...list.map((m) => row(esc(srcName(m.name)), m)), { hl: true, c: row(tr("Tất cả", "Total"), total) }])} />
    </DemoPanel>
  );
};

export const TrafficPanels: React.FC<{ b: TrafficBook; prev: TrafficBook | null; word: string }> = ({ b, prev, word }) => {
  const by = byOrders(b) ? "orders" : "gmv", t = sumSources(b.card), other = b.card.find(isOther), share = other ? ratio(other[by], t[by]) : 0;
  const most = b.card.filter((s) => !isOther(s)).sort((x, y) => y.clicks - x.clicks)[0];
  return (
    <>
      <div className="g2">
        <Bars title={tr("Khách mua đến từ đâu", "Where buyers come from")} sub={share >= OTHER_BIG ? tr(`${fmtP(share, 0, false)} ở nguồn Khác, sàn không nói rõ.`, `${fmtP(share, 0, false)} is "Other", which the platform does not explain.`) : undefined} list={b.card} by={by} />
        <Bars title={tr("Khách nhấp đến từ đâu", "Where clicks come from")} sub={most && tr(`Đông nhất: ${most.name}, ${pc(most.clicks, t.clicks)}.`, `Largest: ${srcName(most.name)}, ${pc(most.clicks, t.clicks)}.`)} list={b.card} by="clicks" />
      </div>
      <RatePanel list={b.card} />
      {prev && <MovePanel b={b} prev={prev} word={word} />}
      {b.live.some((s) => s.gmv > 0) && <Bars title={tr("Khách mua trong livestream đến từ đâu", "Where livestream buyers come from")} list={b.live} by={by} />}
    </>
  );
};

/** Sheet Excel của trang Nguồn khách trong report. */
export const trafficSheets = (b: TrafficBook | null): { name: string; rows: Record<string, string | number>[] }[] =>
  b ? [{ name: "Nguon khach", rows: [...b.card.map((s) => ({ "Kênh": CHANNEL.productCard as string, s })), ...b.live.map((s) => ({ "Kênh": "Livestream", s }))].map(({ s, ...k }) => ({ ...k, "Nguồn": s.name, "Lượt xem": s.views, "Lượt nhấp": s.clicks, "Đơn": s.orders, "Doanh số": Math.round(s.gmv) })) }] : [];
