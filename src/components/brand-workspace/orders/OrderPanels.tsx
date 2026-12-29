import React, { useMemo, useState } from "react";
import { numLocale, t } from "../../../lib/displayLang";
import { CHANNEL } from "../../../lib/metricGlossary";
import { dm } from "../../../lib/timeline/dates";
import {
  allHours, campSplit, cancelByPart, cancelView, daysOf, FEW_ORDERS, hoursByChannel, liveByHour, liveEffect, ordersPerLiveHour, priceAll, priceByChannel, sizeSplit, spikeDays, weekGrid,
  type OrderBook, type OrderChannel, type Peak, type PriceView
} from "../../../lib/orders/orderView";
import type { CancelLag, CancelWhy } from "../../../lib/orders/orderFile";
import { DemoLegend, DemoPanel, DemoTable, Html, type DemoKpi } from "../report/DemoBlocks";
import { esc, fmtM, fmtP, hbars, heat, svg, tbl, TX, waterfall, type Cell, type TableRow } from "../report/demoCharts";
import "./orders.css";

// Phân tích đơn hàng (26/12/2026), dùng chung cho Report Tháng và Analytics. User: "khách hay đặt khung giờ nào, kênh nào, ngày nào; đơn
// hủy bao nhiêu, vì sao, hủy lúc nào; giá khách thực trả sau voucher". Số tính ở lib/orders/orderView.ts, ở đây chỉ vẽ.

const COLOR: Record<OrderChannel, string> = { live: "var(--od-live)", affLive: "var(--od-afflive)", card: "var(--od-card)", video: "var(--od-video)", affVideo: "var(--od-affvideo)", other: "var(--muted)", all: "var(--gold)" };
const chName = (c: OrderChannel): string => ({ live: CHANNEL.sellerLive, affLive: CHANNEL.affiliateLive, card: CHANNEL.productCard, video: CHANNEL.sellerVideo, affVideo: CHANNEL.affiliateVideo, other: t("Kênh khác", "Other"), all: t("Tất cả đơn", "All orders") })[c];
const whyName = (w: CancelWhy): string => ({
  mind: t("Không còn nhu cầu", "No longer needed"), cheaper: t("Tìm được giá tốt hơn", "Found a better price"), change: t("Đổi sản phẩm, màu, size", "Changing item, colour or size"), voucher: t("Muốn đổi mã giảm giá", "Changing the voucher"),
  address: t("Đổi địa chỉ", "Changing the address"), payway: t("Đổi cách thanh toán", "Changing payment method"), unpaid: t("Không thanh toán kịp", "Not paid in time"), shipfee: t("Phí vận chuyển cao", "Shipping fee too high"),
  delivery: t("Giao không thành công", "Delivery failed"), late: t("Giao hàng trễ", "Late shipment"), stock: t("Hết hàng", "Out of stock"), noreply: t("Shop không trả lời", "Seller did not reply"), other: t("Lý do khác", "Other reasons")
})[w];
const lagName = (l: CancelLag): string => ({ "1h": t("Trong 1 giờ", "Within 1 hour"), "1d": t("1 đến 24 giờ", "1 to 24 hours"), "3d": t("1 đến 3 ngày", "1 to 3 days"), more: t("Sau 3 ngày", "After 3 days"), "": "" })[l];
const DAYS = () => [t("Thứ hai", "Mon"), t("Thứ ba", "Tue"), t("Thứ tư", "Wed"), t("Thứ năm", "Thu"), t("Thứ sáu", "Fri"), t("Thứ bảy", "Sat"), t("Chủ nhật", "Sun")];

const nf = (v: number, d = 0) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const pc = (v: number, d = 0) => fmtP(v, d, false);
const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const hh = (h: number) => `${h}h`;
const peakText = (p: Peak) => t(`${hh(p.from)} đến ${hh(p.to)}`, `${hh(p.from)} to ${hh(p.to)}`);
const priceText = (v: number) => (v >= 1e6 ? `${nf(v / 1e6, 2)}M` : `${nf(v / 1e3)}K`);
const partName = (from: number) => ({ 0: t("0h đến 6h", "0h to 6h"), 6: t("6h đến 12h", "6h to 12h"), 12: t("12h đến 18h", "12h to 18h"), 18: t("18h đến 24h", "18h to 24h") })[from as 0 | 6 | 12 | 18];

// ---------- 1. giờ đặt ----------

const W = 980, X0 = 176, CW = 25.4, XR = X0 + CW * 24 + 14;
function hoursSvg(b: OrderBook): string {
  const chs = hoursByChannel(b), all = allHours(b), rows = chs.length > 1 ? [...chs, all] : chs;
  const RH = 62, live = b.live.length ? liveByHour(b) : null, rate = ordersPerLiveHour(b);
  let y = 6, out = "";
  const bars = (vals: (number | null)[], color: string, strong: (h: number) => boolean, tip: (v: number) => string, label?: (v: number) => string) => {
    const top = Math.max(...vals.map((v) => v ?? 0), 1e-9), base = y + RH - 12;
    out += `<line x1="${X0}" x2="${X0 + CW * 24}" y1="${base}" y2="${base}" style="stroke:var(--line)"/>`;
    vals.forEach((v, h) => {
      if (!v) return;
      const H = Math.max((v / top) * (RH - 28), 1.5);
      out += `<rect x="${X0 + h * CW + 2}" y="${base - H}" width="${CW - 4}" height="${H}" rx="2" style="fill:${color};opacity:${strong(h) ? 1 : 0.42}"><title>${hh(h)}: ${tip(v)}</title></rect>`;
      if (label ? true : v === top) out += TX(X0 + h * CW + CW / 2, base - H - 4, label ? label(v) : nf(v), { s: 10, c: "var(--cream)", w: 700 });
    });
  };
  const head = (name: string, sub: string) => { out += TX(0, y + 30, name, { a: "start", c: "var(--cream)", w: 700, s: 13 }) + TX(0, y + 46, sub, { a: "start" }); };
  for (const c of rows) {
    head(chName(c.ch), c.ch === "all" ? `${nf(c.n)} ${t("đơn", "orders")}` : `${nf(c.n)} ${t("đơn", "orders")}, ${pc((c.n / all.n) * 100)}`);
    bars(c.hours, COLOR[c.ch], (h) => !!c.peak && h >= c.peak.from && h < c.peak.to, (v) => `${nf(v)} ${t("đơn", "orders")}`);
    out += c.peak ? TX(XR, y + 30, peakText(c.peak), { a: "start", c: "var(--cream)", w: 700, s: 13 }) + TX(XR, y + 46, t(`${pc(c.peak.share)} số đơn`, `${pc(c.peak.share)} of orders`), { a: "start" }) : TX(XR, y + 38, t("Ít đơn, chưa rõ giờ", "Too few orders"), { a: "start" });
    y += RH;
  }
  if (live) {
    out += TX(0, y + 17, t("Shop đang live", "Shop is live"), { a: "start", c: "var(--cream)", w: 700, s: 13 });
    live.forEach((m, h) => { out += `<rect x="${X0 + h * CW + 1}" y="${y + 4}" width="${CW - 2}" height="18" rx="3" style="fill:var(--od-live);opacity:${m > 0 ? 0.12 + 0.88 * Math.min(1, m / 60) : 0.04}"><title>${hh(h)}: ${t("trung bình", "average")} ${nf(m)} ${t("phút mỗi ngày", "minutes a day")}</title></rect>`; });
    out += TX(XR, y + 17, t(`${nf(live.reduce((a, v) => a + v, 0) / 60, 1)} giờ mỗi ngày`, `${nf(live.reduce((a, v) => a + v, 0) / 60, 1)} hours a day`), { a: "start" });
    y += 32;
  }
  if (rate) {
    const best = rate.reduce<number>((a, v, h) => ((v ?? 0) > (rate[a] ?? 0) ? h : a), 0);
    head(t("Đơn mỗi giờ live", "Orders per live hour"), CHANNEL.sellerLive);
    bars(rate, "var(--od-live)", (h) => h === best, (v) => `${nf(v, 1)} ${t("đơn mỗi giờ live", "orders per live hour")}`, (v) => nf(v, 1));
    out += TX(XR, y + 30, t(`${hh(best)} cao nhất`, `${hh(best)} is highest`), { a: "start", c: "var(--cream)", w: 700, s: 13 }) + TX(XR, y + 46, t(`${nf(rate[best]!, 1)} đơn mỗi giờ`, `${nf(rate[best]!, 1)} orders an hour`), { a: "start" });
    y += RH;
  }
  for (let h = 0; h < 24; h++) out += TX(X0 + h * CW + CW / 2, y + 8, hh(h), { s: 10 });
  return svg(W, y + 14, out);
}
function hoursRead(b: OrderBook): string {
  const chs = hoursByChannel(b).filter((c) => c.peak);
  if (!chs.length) return t("Ít đơn, chưa thấy khung giờ rõ rệt.", "Too few orders to show a clear pattern.");
  const all = allHours(b), sure = (p: Peak) => p.share >= 30;
  const said = chs.filter((c) => c.ch !== "all").map((c) => (sure(c.peak!) ? t(`${chName(c.ch)} tập trung vào ${peakText(c.peak!)}`, `${chName(c.ch)} peaks ${peakText(c.peak!)}`) : t(`${chName(c.ch)} phân bổ cả ngày, nhiều nhất ${peakText(c.peak!)}`, `${chName(c.ch)} is spread out, highest ${peakText(c.peak!)}`)));
  return said.length ? `${said.join(". ")}.` : t(`Nhiều đơn nhất ${peakText(all.peak!)}, ${pc(all.peak!.share)} số đơn.`, `Most orders come ${peakText(all.peak!)}, ${pc(all.peak!.share)} of the total.`);
}

// ---------- 2. thứ × giờ ----------

const WeekPanel: React.FC<{ b: OrderBook; isCamp: (d: string) => boolean; spikes: string[] }> = ({ b, isCamp, spikes }) => {
  const tabs = useMemo(() => [null, ...hoursByChannel(b).filter((c) => c.ch !== "all" && c.n >= FEW_ORDERS).map((c) => c.ch)], [b]);
  const [tab, setTab] = useState(0);
  const ch = tabs[tab] ?? null;
  const g = useMemo(() => weekGrid(b, ch, isCamp), [b, ch, isCamp]);
  const max = Math.max(...g.grid.flat(), 0.01), dmax = Math.max(...g.perDay, 0.01), bestDay = g.perDay.indexOf(Math.max(...g.perDay));
  const cells = g.grid.flatMap((r, d) => r.map((v, h) => ({ d, h, v }))).sort((a, c) => c.v - a.v)[0];
  const color = ch ? COLOR[ch] : "var(--gold)";
  const rows = DAYS().map((name, d): TableRow => [
    { t: `<b>${name}</b> <small>${t(`${g.count[d]} ngày`, `${g.count[d]} days`)}</small>` },
    ...g.grid[d].map((v): Cell => ({ t: g.count[d] ? (v > 0 ? nf(v, 1) : "") : "—", s: v > 0 ? heat(v, max, color) : "" })),
    { t: `<b>${g.count[d] ? nf(g.perDay[d], 1) : "—"}</b>`, s: heat(g.perDay[d], dmax * 2, color) }
  ]);
  const few = g.n < FEW_ORDERS, short = Math.min(...g.count) < 3;
  const without = spikes.length ? t(`không tính ngày campaign và ${spikeText(spikes)}`, `excluding campaign days and ${spikeText(spikes)}`) : t("không tính ngày campaign", "campaign days excluded");
  return (
    <DemoPanel
      title={t("Đơn theo thứ và khung giờ", "Orders by weekday and hour")}
      sub={few ? t(`Số đơn trung bình mỗi ngày, ${without}. Ít đơn, chỉ để tham khảo.`, `Average orders a day, ${without}. Few orders, for reference only.`)
        : t(`Số đơn trung bình mỗi ngày, ${without}. ${DAYS()[bestDay]} nhiều đơn nhất, ${nf(g.perDay[bestDay], 1)} đơn mỗi ngày. Khung nhiều đơn nhất: ${DAYS()[cells.d]}, ${hh(cells.h * 2)} đến ${hh(cells.h * 2 + 2)}.${short ? " Một số thứ trong tuần chỉ có 1–2 ngày Daily nên chỉ để tham khảo." : ""}`, `Average orders a day, ${without}. ${DAYS()[bestDay]} is the busiest at ${nf(g.perDay[bestDay], 1)} orders a day. Busiest slot: ${DAYS()[cells.d]} ${hh(cells.h * 2)} to ${hh(cells.h * 2 + 2)}.${short ? " Some weekdays have two regular days or fewer, for reference only." : ""}`)}
    >
      {tabs.length > 2 && (
        <div className="tabs" role="tablist" aria-label={t("Kênh", "Channel")}>
          {tabs.map((c, i) => <button key={c ?? "0"} role="tab" aria-selected={i === tab} className={i === tab ? "seg-on" : ""} onClick={() => setTab(i)}>{c ? chName(c) : t("Mọi kênh", "All channels")}</button>)}
        </div>
      )}
      <DemoTable id="odWeek" html={tbl(["", ...Array.from({ length: 12 }, (_, i) => `${i * 2}h`), t("Cả ngày", "Whole day")], rows)} />
    </DemoPanel>
  );
};

// ---------- 3. ngày campaign, có live hay không ----------

const spikeText = (s: string[]) => t(`${s.length > 1 ? `${s.length} ngày` : "ngày"} đơn tăng đột biến (${s.map(dm).join(", ")})`, `the order spike${s.length > 1 ? "s" : ""} on ${s.map(dm).join(", ")}`);
const CampPanel: React.FC<{ b: OrderBook; isCamp: (d: string) => boolean; spikes: string[] }> = ({ b, isCamp, spikes }) => {
  const c = campSplit(b, isCamp, spikes);
  if (!c) return null;
  const thin = (r: { normal: number; camp: number }) => r.normal * c.normalDays + r.camp * c.campDays < FEW_ORDERS;
  const total = c.rows.reduce((a, r) => ({ normal: a.normal + r.normal, camp: a.camp + r.camp }), { normal: 0, camp: 0 });
  const line = (name: string, r: { normal: number; camp: number }): Cell[] => [name, nf(r.normal, 1), nf(r.camp, 1), thin(r) ? { t: t("ít đơn", "few orders"), c: "nt" } : r.normal > 0 ? { t: t(`${nf(r.camp / r.normal, 1)} lần`, `${nf(r.camp / r.normal, 1)}x`), c: r.camp / r.normal >= 1.1 ? "up" : r.camp / r.normal <= 0.9 ? "dn" : "nt" } : { t: "—", c: "nt" }];
  const moved = c.campPeak && c.normalPeak && Math.abs(c.campPeak.from - c.normalPeak.from) >= 2;
  return (
    <DemoPanel
      title={t("Ngày campaign so với ngày Daily", "Campaign days versus regular days")}
      sub={`${t(`Đơn mỗi ngày, ${c.campDays} ngày campaign và ${c.normalDays} ngày Daily${spikes.length ? `, không tính ${spikeText(spikes)}` : ""}.`, `Orders a day, ${c.campDays} campaign days and ${c.normalDays} regular days${spikes.length ? `, excluding ${spikeText(spikes)}` : ""}.`)}${c.campPeak && c.normalPeak ? ` ${moved ? t(`Ngày campaign khách đặt nhiều nhất ${peakText(c.campPeak)}, ngày Daily ${peakText(c.normalPeak)}.`, `Campaign days peak ${peakText(c.campPeak)}, regular days ${peakText(c.normalPeak)}.`) : t(`Cả hai loại ngày đều có nhiều đơn nhất quanh ${peakText(c.campPeak)}.`, `Both peak around ${peakText(c.campPeak)}.`)}` : ""}`}
    >
      <DemoTable html={tbl([t("Kênh", "Channel"), t("Ngày Daily", "Daily"), t("Ngày campaign", "Campaign"), t("Gấp", "Multiple")], [...c.rows.map((r) => line(chName(r.ch), r)), ...(c.rows.length > 1 ? [{ hl: true, c: line(t("Tất cả đơn", "All orders"), total) }] : [])])} />
    </DemoPanel>
  );
};
const LivePanel: React.FC<{ b: OrderBook; isCamp: (d: string) => boolean }> = ({ b, isCamp }) => {
  const e = liveEffect(b, isCamp);
  if (!e) return null;
  const x = e.off > 0 ? e.on / e.off : null;
  return (
    <DemoPanel
      title={t("Đơn khi shop live và khi không live", "Orders while live and while not live")}
      sub={t("Đơn mọi kênh mỗi giờ, so trong cùng khung giờ của ngày Daily.", "Orders from every channel per hour, compared within the same hours on regular days.")}
    >
      <div className="hb"><Html style={{ display: "contents" }} html={hbars([
        { name: t("Đang live", "Live"), sub: t(`${nf(e.onHours)} giờ`, `${nf(e.onHours)} hours`), value: e.on, text: nf(e.on, 2) },
        { name: t("Không live", "Not live"), sub: t(`${nf(e.offHours)} giờ`, `${nf(e.offHours)} hours`), value: e.off, text: nf(e.off, 2), dim: true }
      ])} /></div>
      <p className="pns" style={{ margin: "12px 0 0" }}>{x != null && (x >= 1.1 ? t(`Khi live, đơn toàn shop gấp ${nf(x, 1)} lần. `, `Orders are ${nf(x, 1)}x while live. `) : x <= 0.9 ? t("Livestream chưa làm tăng đơn trong cùng khung giờ. ", "Going live did not add orders in the same hours. ") : t("Số đơn khi live và khi không live gần như nhau. ", "Orders are about the same either way. "))}{t(`${pc(e.share)} số đơn cả kỳ được đặt lúc shop đang live.`, `${pc(e.share)} of all orders were placed while the shop was live.`)}{e.others && ` ${t(`Riêng các kênh ngoài ${CHANNEL.sellerLive}: ${nf(e.others.on, 2)} đơn mỗi giờ khi live, ${nf(e.others.off, 2)} khi không live.`, `Channels other than ${CHANNEL.sellerLive}: ${nf(e.others.on, 2)} orders an hour while live, ${nf(e.others.off, 2)} when not.`)}`}</p>
    </DemoPanel>
  );
};

// ---------- 4. khách thực trả ----------

const off = (part: number, p: PriceView): Cell => ({ t: `${priceText(part)} <small>${pc((part / p.list) * 100)}</small>` });
const PricePanels: React.FC<{ b: OrderBook; prev: OrderBook | null }> = ({ b, prev }) => {
  const p = priceAll(b);
  if (!p) return null;
  const pp = prev ? priceAll(prev) : null, by = priceByChannel(b), sizes = sizeSplit(b), sn = sizes.reduce((a, s) => a + s.n, 0);
  const shipBig = p.ship >= p.paid * 0.01;
  const steps = [
    { l: t("Giá niêm yết", "List price"), v: p.list, t: "total", txt: priceText(p.list) },
    { l: t("Shop giảm giá", "Shop discount"), v: -(p.shop + (shipBig ? 0 : -p.ship)), txt: `−${priceText(p.shop)}` },
    { l: t("Sàn giảm giá", "Platform discount"), v: -p.plat, txt: `−${priceText(p.plat)}` },
    ...(shipBig ? [{ l: t("Phí vận chuyển", "Shipping"), v: p.ship, txt: `+${priceText(p.ship)}` }] : []),
    { l: t("Khách thực trả", "Customer pays"), v: p.paid, t: "total", txt: priceText(p.paid) }
  ];
  const line = (name: string, x: PriceView): Cell[] => [name, nf(x.n), priceText(x.list), off(x.shop, x), off(x.plat, x), { t: `<b>${priceText(x.paid)}</b>` }];
  const label = (from: number, i: number) => { const to = sizes[i + 1]?.from; return from === 0 ? t("Dưới 200K", "Under 200K") : to ? `${priceText(from).replace(/[.,]00M/, "M")} ${t("đến", "to")} ${priceText(to).replace(/[.,]00M/, "M")}` : t(`Từ ${priceText(from).replace(/[.,]00M/, "M")}`, `${priceText(from).replace(/[.,]00M/, "M")} and up`); };
  const big = [...sizes].sort((a, c) => c.n - a.n)[0];
  return (
    <>
      <div className="g2">
        <DemoPanel title={t("Số tiền khách thực trả mỗi đơn", "What customers actually pay per order")} sub={t(`Trung bình ${nf(p.n)} đơn khách giữ lại. Khách trả ${pc((p.paid / p.list) * 100)} giá niêm yết${pp ? `, tháng trước trả ${priceText(pp.paid)} mỗi đơn` : ""}.`, `Average of ${nf(p.n)} kept orders. Customers pay ${pc((p.paid / p.list) * 100)} of the list price${pp ? `; last month ${priceText(pp.paid)} per order` : ""}.`)}>
          <Html html={waterfall(steps, { max: p.list * 1.05, min: 0, h: 250 })} />
        </DemoPanel>
        <DemoPanel title={t("Khoảng giá trị đơn phổ biến nhất", "Most common order values")} sub={t(`${pc((big.n / sn) * 100)} đơn trả ${low(label(big.from, sizes.indexOf(big)))}.`, `${pc((big.n / sn) * 100)} of orders: ${low(label(big.from, sizes.indexOf(big)))}.`)}>
          <div className="hb"><Html style={{ display: "contents" }} html={hbars(sizes.map((s, i) => ({ name: label(s.from, i), value: s.n, text: `${nf(s.n)} <small>${pc((s.n / sn) * 100)}</small>`, dim: s !== big })))} /></div>
        </DemoPanel>
      </div>
      {(by.length > 0 || pp) && (
        <DemoPanel title={by.length ? t("Khách thực trả theo kênh", "What customers pay by channel") : t("Khách thực trả so với tháng trước", "What customers pay versus last month")}>
          <DemoTable html={tbl([t("Kênh", "Channel"), t("Đơn giữ lại", "Kept orders"), t("Giá niêm yết", "List price"), t("Shop giảm giá", "Shop discount"), t("Sàn giảm giá", "Platform discount"), t("Khách thực trả", "Customer pays")], [
            ...by.map((x) => line(chName(x.ch), x.p)), { hl: true, c: line(t("Tất cả đơn", "All orders"), p) }, ...(pp ? [line(t("Tháng trước", "Last month"), pp)] : [])
          ])} />
        </DemoPanel>
      )}
    </>
  );
};

// ---------- 5. đơn hủy ----------

const CancelPanels: React.FC<{ b: OrderBook; hideItems?: boolean }> = ({ b, hideItems }) => {
  const c = cancelView(b);
  if (!c || !c.n) return null;
  const chs = hoursByChannel(b), parts = cancelByPart(b).filter((p) => p.n > 0), top = c.reasons[0];
  const rateRow = (name: string, n: number, x: number): Cell[] => [name, nf(n), nf(x), { t: pc(n ? (x / n) * 100 : 0), c: n >= FEW_ORDERS && (x / n) * 100 >= c.rate + 5 ? "dn" : n >= FEW_ORDERS && (x / n) * 100 <= c.rate - 5 ? "up" : "nt" }];
  const items = hideItems ? [] : b.items.filter((i) => i.x >= 2).sort((a, d) => d.x - a.x).slice(0, 6);
  const early = c.lags ? c.lags.find((l) => l.lag === "1h")!.n : 0;
  const hrs = b.cancelHours;
  const hourSvg = () => {
    const top2 = Math.max(...hrs!, 1), w = 26, H = 96;
    return svg(w * 24, H + 16, hrs!.map((v, h) => { const k = Math.max((v / top2) * (H - 20), v ? 1.5 : 0); return `<rect x="${h * w + 2}" y="${H - k}" width="${w - 4}" height="${k}" rx="2" style="fill:var(--red);opacity:.75"><title>${hh(h)}: ${nf(v)}</title></rect>${v ? TX(h * w + w / 2, H - k - 4, nf(v), { s: 10 }) : ""}${h % 2 ? "" : TX(h * w + w / 2, H + 12, hh(h), { s: 10 })}`; }).join(""));
  };
  return (
    <>
      <div className="g2">
        <DemoPanel title={t("Lý do huỷ đơn", "Cancellation reasons")} sub={t(`${nf(c.n)} đơn huỷ, ${pc(c.rate)} số đơn đặt, trị giá ${fmtM(c.value)}. Nhiều nhất: ${whyName(top.why).toLowerCase()}. ${nf(c.back)} đơn khách đặt lại đơn khác và giữ.`, `${nf(c.n)} cancelled, ${pc(c.rate)} of orders placed, worth ${fmtM(c.value)}. Top reason: ${whyName(top.why).toLowerCase()}. In ${nf(c.back)} cases the customer reordered and kept it.`)}>
          <div className="hb"><Html style={{ display: "contents" }} html={hbars(c.reasons.slice(0, 9).map((r) => ({ name: whyName(r.why), sub: r.back ? t(`${nf(r.back)} đặt lại`, `${nf(r.back)} reordered`) : undefined, value: r.n, text: `${nf(r.n)} <small>${pc((r.n / c.n) * 100)}</small>`, cls: "red" })))} /></div>
        </DemoPanel>
        {c.lags ? (
          <DemoPanel title={t("Thời điểm huỷ", "Time to cancellation")} sub={t(`${pc((early / c.n) * 100)} huỷ ngay trong giờ đầu. ${nf(c.shipped)} đơn huỷ sau khi hàng đã xuất kho.`, `${pc((early / c.n) * 100)} cancel within the first hour. ${nf(c.shipped)} were cancelled after shipping.`)}>
            <div className="hb"><Html style={{ display: "contents" }} html={hbars(c.lags.map((l) => ({ name: lagName(l.lag), sub: t("sau khi đặt", "after ordering"), value: l.n, text: `${nf(l.n)} <small>${pc((l.n / c.n) * 100)}</small>`, cls: "red" })))} /></div>
            <p className="pns" style={{ margin: "16px 0 4px" }}>{t("Giờ huỷ đơn trong ngày", "Hour of day orders are cancelled")}</p>
            <Html html={hourSvg()} />
          </DemoPanel>
        ) : (
          <DemoPanel title={t("Tỷ lệ huỷ theo giờ đặt đơn", "Which order times get cancelled more")} sub={t("Theo giờ khách đặt. Shopee không ghi giờ huỷ.", "By the hour the order was placed. Shopee does not record the cancellation hour.")}>
            <div className="hb"><Html style={{ display: "contents" }} html={hbars(parts.map((p) => ({ name: partName(p.from), sub: `${nf(p.n)} ${t("đơn đặt", "orders")}`, value: p.rate, text: pc(p.rate), cls: "red" })))} /></div>
          </DemoPanel>
        )}
      </div>
      <div className="g2">
        <DemoPanel title={t("Tỷ lệ huỷ theo nhóm đơn", "Cancellation rate by group")}>
          <DemoTable html={tbl([t("Nhóm", "Group"), t("Đơn đặt", "Placed"), t("Đơn huỷ", "Cancelled"), t("Tỷ lệ huỷ", "Rate")], [
            ...(chs.length > 1 ? [{ grp: t("Theo kênh", "By channel") }, ...chs.map((x) => rateRow(chName(x.ch), x.n, x.x))] : []),
            { grp: t("Theo cách thanh toán", "By payment") }, rateRow(t("Thanh toán khi nhận hàng", "Cash on delivery"), ...b.pay.cod), rateRow(t("Trả trước", "Prepaid"), ...b.pay.other),
            ...(c.lags ? [{ grp: t("Theo giờ đặt", "By order time") }, ...parts.map((p) => rateRow(partName(p.from), p.n, Math.round((p.rate * p.n) / 100)))] : [])
          ])} />
        </DemoPanel>
        {items.length > 0 && (
          <DemoPanel title={t("Sản phẩm bị huỷ nhiều nhất", "Most cancelled products")}>
            <DemoTable html={tbl([t("Sản phẩm", "Product"), t("Đơn đặt", "Placed"), t("Đơn huỷ", "Cancelled"), t("Tỷ lệ huỷ", "Rate")], items.map((i) => { const r = rateRow("", i.n, i.x); return [{ t: esc(i.name.length > 100 ? `${i.name.slice(0, 99).trimEnd()}…` : i.name), c: "w" }, ...r.slice(1)]; }), [0])} />
          </DemoPanel>
        )}
      </div>
    </>
  );
};

// ---------- 6. phí sàn: chỉ nội bộ ----------

const FeePanel: React.FC<{ b: OrderBook }> = ({ b }) => {
  if (!b.feeBase || !b.fees.length) return null;
  const total = b.fees.reduce((a, f) => a + f.amount, 0), base = b.feeBase;
  return (
    <DemoPanel title="Phí sàn giữ lại" sub={`${pc((total / base.sales) * 100, 1)} doanh thu, khoảng ${priceText(total / base.orders)} mỗi đơn. Tính trên ${nf(base.orders)} đơn, doanh thu ${fmtM(base.sales)} gồm cả phần sàn trả thay khách.`}>
      <div className="hb"><Html style={{ display: "contents" }} html={hbars([...b.fees].sort((a, c) => c.amount - a.amount).map((f) => ({ name: f.name, value: Math.max(0, f.amount), text: `${fmtM(f.amount)} <small>${pc((f.amount / base.sales) * 100, 1)}</small>` })))} /></div>
    </DemoPanel>
  );
};

// ---------- ghép ----------

export function orderKpis(b: OrderBook, prev: OrderBook | null): DemoKpi[] {
  const all = allHours(b), c = cancelView(b), p = priceAll(b), pa = prev ? allHours(prev) : null, pp = prev ? priceAll(prev) : null, n = daysOf(b).length;
  return [
    { lab: t("Đơn khách đặt", "Orders placed"), val: nf(all.n), note: `${nf(all.n / n, 1)} ${t("đơn mỗi ngày", "a day")}${pa && prev ? `, ${t("tháng trước", "last month")} ${nf(pa.n / daysOf(prev).length, 1)}` : ""}` },
    { lab: t("Đơn bị huỷ", "Cancelled orders"), val: c ? pc(c.rate) : "—", note: `${nf(all.x)} ${t("đơn", "orders")}${pa ? `, ${t("tháng trước", "last month")} ${pc((pa.x / pa.n) * 100)}` : ""}${b.returned ? `. ${t(`Thêm ${nf(b.returned)} đơn trả hàng`, `Plus ${nf(b.returned)} returned`)}` : ""}` },
    { lab: t("Khách thực trả mỗi đơn", "Customer pays per order"), val: p ? priceText(p.paid) : "—", note: pp ? `${t("tháng trước", "last month")} ${priceText(pp.paid)}` : t("sau mọi khoản giảm", "after all discounts") },
    { lab: t("Giờ đặt nhiều nhất", "Busiest hours"), val: all.peak ? peakText(all.peak) : "—", note: all.peak ? t(`${pc(all.peak.share)} số đơn`, `${pc(all.peak.share)} of orders`) : t("ít đơn, chưa rõ", "too few orders") }
  ];
}
/** `pay` = chỉ phần khách trả và hủy (trang Khách); `hours` = chỉ giờ đặt (trang Khung giờ). */
export function orderHeadline(b: OrderBook, only?: "pay" | "hours"): string {
  const all = allHours(b), c = cancelView(b), p = priceAll(b);
  const s = [
    only !== "pay" && all.peak && t(`Khách đặt nhiều nhất ${peakText(all.peak)}`, `Customers order most ${peakText(all.peak)}`),
    only !== "hours" && p && t(`thực trả ${priceText(p.paid)} mỗi đơn`, `pay ${priceText(p.paid)} per order`),
    only !== "hours" && c && t(`${pc(c.rate)} đơn bị huỷ`, `${pc(c.rate)} of orders are cancelled`)
  ].filter(Boolean).join(", ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export const orderSpan = (b: OrderBook): string => t(`Đơn đặt từ ${dm(b.from)} đến ${dm(b.to)}`, `Orders placed ${dm(b.from)} to ${dm(b.to)}`);

export type OrderPart = "hours" | "pay" | "creators";
export const OrderPanels: React.FC<{
  b: OrderBook; prev: OrderBook | null; isCamp: (d: string) => boolean; internal?: boolean;
  /** Chỉ vẽ các phần này (Report Tháng rải chúng ra nhiều trang). Bỏ trống = vẽ hết. */
  parts?: OrderPart[];
  /** Tỷ lệ hủy từng sản phẩm đã nằm ở bảng Top SKU. */
  hideItems?: boolean;
}> = ({ b, prev, isCamp, internal, parts, hideItems }) => {
  const has = (p: OrderPart) => !parts || parts.includes(p);
  const spikes = useMemo(() => spikeDays(b, isCamp), [b, isCamp]);
  const odd = useMemo(() => { const s = new Set(spikes); return (d: string) => isCamp(d) || s.has(d); }, [spikes, isCamp]);
  const creators = has("creators") ? b.creators.slice(0, 6) : [];
  const noChannel = hoursByChannel(b).every((c) => c.ch === "all");
  return (
    <>
      {has("hours") && (
        <DemoPanel title={t("Giờ khách đặt hàng", "Order times")} sub={`${hoursRead(b)}${noChannel ? ` ${t("Shopee không ghi kênh ở từng đơn.", "Shopee does not record the channel of each order.")}` : ` ${t("Số đơn đếm từ file đơn hàng nên khác Orders của phiên live ở Key Metrics.", "Orders are counted from the order file, so they differ from the live-session Orders in Key Metrics.")}`}`}>
          <Html html={hoursSvg(b)} />
          <DemoLegend><span>{t("Cột đậm: ba giờ liên tiếp có nhiều đơn nhất", "Solid bars: the three busiest hours in a row")}</span></DemoLegend>
        </DemoPanel>
      )}
      {has("hours") && <WeekPanel b={b} isCamp={odd} spikes={spikes} />}
      {!parts && <div className="g2"><CampPanel b={b} isCamp={isCamp} spikes={spikes} /><LivePanel b={b} isCamp={odd} /></div>}
      {parts && has("hours") && <LivePanel b={b} isCamp={odd} />}
      {has("pay") && <PricePanels b={b} prev={prev} />}
      {has("pay") && <CancelPanels b={b} hideItems={hideItems} />}
      {(creators.length > 0 || (internal && !parts)) && (
        <div className="g2">
          {creators.length > 0 && (
            <DemoPanel title={t("Creator có đơn", "Creators with orders")}>
              <DemoTable html={tbl(["Creator", t("Đơn đặt", "Orders"), t("Từ livestream", "From livestream")], creators.map((c) => [esc(c.name), nf(c.n), nf(c.live)]))} />
            </DemoPanel>
          )}
          {internal && <FeePanel b={b} />}
        </div>
      )}
    </>
  );
};

/** Sheet Excel của phần đơn hàng: giờ × kênh, khách trả theo kênh, lý do hủy. */
export function orderSheets(b: OrderBook | null): { name: string; rows: Record<string, string | number>[] }[] {
  if (!b) return [];
  const chs = hoursByChannel(b), c = cancelView(b), all = priceAll(b);
  const price = [...priceByChannel(b).map((x) => ({ name: chName(x.ch), p: x.p })), ...(all ? [{ name: "Tất cả đơn", p: all }] : [])];
  return [
    { name: "Don theo gio", rows: Array.from({ length: 24 }, (_, h) => ({ "Giờ": hh(h), ...Object.fromEntries(chs.map((x) => [chName(x.ch), x.hours[h]])) })) },
    ...(price.length ? [{ name: "Khach thuc tra", rows: price.map(({ name, p }) => ({ "Kênh": name, "Đơn giữ lại": p.n, "Giá niêm yết": Math.round(p.list), "Shop giảm giá": Math.round(p.shop), "Sàn giảm giá": Math.round(p.plat), "Phí vận chuyển": Math.round(p.ship), "Khách thực trả": Math.round(p.paid) })) }] : []),
    ...(c?.n ? [{ name: "Don huy", rows: c.reasons.map((r) => ({ "Lý do": whyName(r.why), "Số đơn": r.n, "Khách đặt lại": r.back })) }] : [])
  ];
}
