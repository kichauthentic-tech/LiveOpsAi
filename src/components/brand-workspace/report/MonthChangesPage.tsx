import React, { useMemo } from "react";
import { numLocale, t } from "../../../lib/displayLang";
import { METRIC, SHOPEE_SHOP } from "../../../lib/metricGlossary";
import { dm, span } from "../../../lib/timeline/dates";
import { slotText } from "../../../lib/timeline/platform";
import type { LaneKey } from "../../../lib/timeline/types";
import { addDays, eachDay } from "../../../lib/dateUtils";
import { isCampDay, moneyLeft, moveOf, platformRows, programImpacts, programName, stageRows, stockImpact, type FlashRun, type PlatformRow, type ProgramImpact, type Rate, type ReportChanges, type StageRow, type StockImpact } from "../../../lib/report/monthChanges";
import { DemoHead, DemoKpis, DemoLegend, DemoPage, DemoPanel, DemoTable, Html, type DemoKpi } from "./DemoBlocks";
import { esc, fmtM, fmtP, hbars, svg, tbl, TX, waterfall, type Cell, type TableRow } from "./demoCharts";
import { useFlow } from "./flow";
import { FEW_ORDERS } from "../../../lib/report/dayPeaks";

// Trang "Thay đổi trong tháng" (27/12/2026), chung cho report TikTok và Shopee. User: "voucher bắt đầu ngày nào, kết thúc ngày nào, sản phẩm
// ngày nào hết hàng, ngày nào về hàng, ảnh hưởng thế nào tới số". Chỉ nêu số, không khuyến nghị giá hay voucher (phần của brand).

type Platform = "TikTok" | "Shopee";
/** Chỗ hai sàn khác nhau: tên doanh số, "khách" đếm bằng gì, file nào thiếu, có số tồn kho không. */
const COPY: Record<Platform, { sales: () => string; salesDay?: () => string; salesHour?: () => string; visits: () => string; per100: () => string; chartSub?: () => string; aov: boolean; stockFile: boolean; dayFile: string; promoFile: string }> = {
  TikTok: { sales: () => METRIC.gmv, visits: () => t("Khách/ngày", "Visitors/day"), per100: () => t("Đơn/100 khách", "Orders/100 visitors"), aov: true, stockFile: true, dayFile: "Shop Analytics", promoFile: "khuyến mãi" },
  // Shopee không chia ra giá trị một đơn: số đơn trong file gồm cả đơn hủy, doanh số ở đây thì đã trừ.
  // Doanh số ngày đã trừ đơn hủy, doanh số live theo giờ thì chưa: hai cột cạnh nhau phải nói rõ, không thì nhân lên không khớp.
  Shopee: { sales: () => t("Doanh số", "Sales"), salesDay: () => t("Doanh số/ngày (trừ hủy)", "Sales/day (less cancelled)"), salesHour: () => t("Doanh số đặt/giờ live", "Placed sales/live hour"), visits: () => t("Lượt nhấp/ngày", "Clicks/day"), per100: () => t("Đơn/100 lượt nhấp", "Orders/100 clicks"), chartSub: () => t(`${SHOPEE_SHOP.totalSales} đã trừ đơn hủy.`, `${SHOPEE_SHOP.totalSales} less cancelled orders.`), aov: false, stockFile: false, dayFile: "Shop Stats", promoFile: "khuyến mãi, voucher" }
};
type Live = Map<string, { hours: number; liveGmv: number }>;

const nf = (v: number, d = 0) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const day1 = (v: number) => nf(v, v < 99.95 ? 1 : 0);
const LANE = (k: LaneKey): string => ({ price: t("Giảm giá", "Price cut"), voucher: "Voucher", combo: "Combo", gift: t("Quà tặng", "Free gift"), platform: t("Campaign sàn", "Platform campaign"), flash: "Flash sale", camp: "", stock: "", note: "" })[k];
const change = (a: Rate, b: Rate) => (a.perDay > 0 ? (b.perDay / a.perDay - 1) * 100 : null);
const abs = (v: number) => `${Math.round(Math.abs(v))}%`;
/** Tăng từ 200% đọc bằng số lần dễ hơn "tăng 2151%". */
const times = (c: number) => { const x = 1 + c / 100; return nf(x, x < 10 ? 1 : 0); };
const campLabel = (name: string) => (name === "Giữa tháng" ? "Mid-Month" : name === "Payday" ? "Pay Day" : name);
const stageName = (s: StageRow) => (s.camp ? `${campLabel(s.camp)} (${span(s.start, s.end)})` : span(s.start, s.end));

/** "flat" mà lệch từ 10% trở lên = dao động ngày quá lớn so với số ngày có, không phải là không đổi. */
const unsure = (c: number) => Math.abs(c) >= 10;
/** Chương trình ít đơn dùng thì đơn cả shop đổi không nói được gì về nó. */
const programSure = (p: ProgramImpact) => p.orders >= FEW_ORDERS && ((p.on != null && p.on !== "flat") || (p.off != null && p.off !== "flat"));
const stockSure = (e: StockImpact) => e.kind === "idle" || (e.kind === "out" && !!e.toEnd) || (!e.fromStart && !!e.before && !!e.during && !e.thin);

function programRead(p: ProgramImpact): string {
  if (p.endEstimated) return t("Đã tắt sớm, không rõ ngày tắt nên không so được", "Stopped early on an unknown date, cannot be compared");
  if (p.campOnly) return t("Chỉ chạy trong ngày campaign, không tách riêng được", "Ran on campaign days only, cannot be separated");
  const out: string[] = [];
  if (p.on) {
    const c = change(p.before!, p.during!) ?? 0;
    if (p.on === "flat") out.push(unsure(c) ? t("Bật lên, chưa đủ ngày để kết luận", "Started, too few days to conclude") : t("Bật lên, đơn mỗi ngày gần như không đổi", "Daily orders barely changed after it started"));
    else if (p.on === "up") out.push(c >= 200 ? t(`Bật lên, đơn mỗi ngày gấp ${times(c)} lần`, `Daily orders were ${times(c)}x after it started`) : t(`Bật lên, đơn mỗi ngày tăng ${abs(c)}`, `Daily orders rose ${abs(c)} after it started`));
    else out.push(p.share != null && p.share >= 30
      ? t(`${abs(p.share)} đơn có dùng, nhưng đơn mỗi ngày vẫn giảm ${abs(c)}`, `Used in ${abs(p.share)} of orders, yet daily orders fell ${abs(c)}`)
      : t(`Đơn mỗi ngày giảm ${abs(c)} so với trước khi bật`, `Daily orders fell ${abs(c)} versus before it started`));
  }
  if (p.off) {
    const c = change(p.during!, p.after!) ?? 0;
    out.push(p.off === "flat" ? (unsure(c) ? t("Hết chạy, chưa đủ ngày để kết luận", "Ended, too few days to conclude") : t("Hết chạy, đơn mỗi ngày gần như không đổi", "Daily orders barely changed after it ended")) : p.off === "down" ? t(`Hết chạy, đơn mỗi ngày giảm ${abs(c)}`, `Daily orders fell ${abs(c)} after it ended`) : c >= 200 ? t(`Hết chạy, đơn mỗi ngày gấp ${times(c)} lần`, `Daily orders were ${times(c)}x after it ended`) : t(`Hết chạy, đơn mỗi ngày tăng ${abs(c)}`, `Daily orders rose ${abs(c)} after it ended`));
  }
  if (p.on === "flat" && p.off === "flat" && unsure(change(p.before!, p.during!) ?? 0) && unsure(change(p.during!, p.after!) ?? 0)) return t("Chưa đủ ngày để kết luận", "Too few days to conclude");
  if (out.length) return out.join(". ");
  return !p.before && !p.after && p.during ? t("Chạy suốt kỳ, không có ngày nào để so", "Ran the whole period, nothing to compare with") : t("Ít ngày thường, chưa so được", "Too few regular days to compare");
}

function stockRead(e: StockImpact): string {
  if (e.kind === "idle") return t("Không bán được cái nào", "No units sold");
  if (e.kind === "out" && e.fromStart) return e.toEnd ? t(`Hết hàng ít nhất từ ${dm(e.start)}`, `Out of stock since at least ${dm(e.start)}`) : t("Hết từ trước, không có số để so", "Already out before the period");
  if (!e.before || !e.during) return e.kind === "in" ? t("Mới về, chưa đủ ngày để so", "Just restocked, too early to compare") : t("Ít ngày thường, chưa so được", "Too few regular days to compare");
  if (e.thin) return t("Bán ít, chưa kết luận được", "Too few units to conclude");
  const own = change(e.before, e.during) ?? 0, shop = e.shopBefore && e.shopDuring ? change(e.shopBefore, e.shopDuring) : null;
  const m = moveOf(e.before, e.during);
  if (e.kind === "in") return m === "up" ? t(`Về hàng, bán tăng ${abs(own)}`, `Sales rose ${abs(own)} after restock`) : m === "flat" && unsure(own) ? t("Chưa đủ ngày để kết luận", "Too few days to conclude") : t("Về hàng nhưng bán không tăng", "Restocked but sales did not rise");
  if (own >= 0) return t("Bán không giảm khi hết loại này", "Sales did not fall");
  if (shop == null) return t(`Bán giảm ${abs(own)}`, `Sales fell ${abs(own)}`);
  return own < shop - 10 ? t(`Giảm ${abs(own)}, nhiều hơn cả shop (${fmtP(shop)})`, `Fell ${abs(own)}, more than the shop (${fmtP(shop)})`) : t(`Giảm ${abs(own)}, tương đương cả shop (${fmtP(shop)})`, `Fell ${abs(own)}, in line with the shop (${fmtP(shop)})`);
}

const itemName = (e: { item: string; variant?: string }) => (e.variant ? `${e.item}, ${e.variant}` : e.item);
const cutText = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

// ---------- campaign sàn, Flash Sale ----------

/** Tên app đặt cho đợt voucher sàn ("Voucher sàn 12.12") có bản tiếng Anh; tên campaign của sàn thì giữ nguyên. */
const platName = (n: string) => t(n, n.replace(/^Voucher sàn từ /, "Platform voucher from ").replace(/^Voucher sàn /, "Platform voucher "));
const ordersIn = (r: PlatformRow) => t(`${nf(r.orders!)} đơn trong ${r.days} ngày`, `${nf(r.orders!)} orders in ${r.days} days`);
const PLATFORM_COLOR = "#0f9fb5", FLASH_COLOR = "#d95926";

function platformRead(now: PlatformRow[], before: PlatformRow[]): string {
  const cur = now.find((r) => r.orders != null);
  if (!cur) return now.length ? t("Sàn không cho biết số đơn của các campaign này.", "The platform does not report orders for these campaigns.") : t("Tháng này không có campaign nào.", "No campaigns this month.");
  const best = [...before].sort((x, y) => y.perDay! - x.perDay!)[0];
  return `${platName(cur.name)}: ${ordersIn(cur)}${cur.share == null ? "" : t(`, bằng ${pcText(cur.share)} doanh số cả shop những ngày đó`, `, ${pcText(cur.share)} of shop sales on those days`)}.${best ? ` ${platName(best.name)}: ${ordersIn(best)}.` : ""}`;
}
const pcText = (v: number) => fmtP(v, v < 10 ? 1 : 0, false);

const PlatformPanel: React.FC<{ c: ReportChanges; gmv: string }> = ({ c, gmv }) => {
  const { now, before } = platformRows(c);
  if (!c.platform) return null;
  const rated = [...before.slice(0, 5).reverse(), ...now.filter((r) => r.orders != null)], num = (v: number | null, f: (x: number) => string): Cell => (v == null ? { t: "—", c: "nt" } : f(v));
  const row = (r: PlatformRow): Cell[] => [
    { t: `<b>${esc(platName(r.name))}</b>`, c: "w" }, span(r.start, r.end), r.products ? `${nf(r.products)}${r.expired ? `<br><span class="nt">${t("đều đã hết hạn", "all expired")}</span>` : ""}` : { t: "—", c: "nt" },
    num(r.orders, (v) => nf(v)), num(r.perDay, day1), num(r.gmv, fmtM), num(r.share, pcText)
  ];
  const rows: TableRow[] = [...now.map(row), ...(before.length ? [{ grp: t("Các đợt trước", "Earlier waves") }, ...before.map(row)] : [])];
  return (
    <DemoPanel title={t("Campaign đã đăng ký với sàn", "Campaigns joined on the platform")} sub={platformRead(now, before)}>
      {rated.length > 1 && <div className="hb" style={{ marginBottom: 14 }}><Html style={{ display: "contents" }} html={hbars(rated.map((r) => ({ name: platName(r.name), sub: ordersIn(r), value: r.perDay!, text: `${day1(r.perDay!)} <small>${t("đơn mỗi ngày", "orders a day")}</small>`, dim: !now.includes(r) })))} /></div>}
      {rows.length > 0 && <DemoTable html={tbl([t("Campaign", "Campaign"), t("Chạy", "Ran"), t("Sản phẩm đăng ký", "Products joined"), t("Đơn", "Orders"), t("Đơn/ngày", "Orders/day"), gmv, t(`% ${gmv} cả shop`, `% of shop ${gmv}`)], rows, [0])} />}
    </DemoPanel>
  );
};

const FlashPanel: React.FC<{ list: FlashRun[]; gmv: string }> = ({ list, gmv }) => {
  const sum = (k: "orders" | "gmv" | "views" | "clicks") => (list.some((f) => f[k] != null) ? list.reduce((a, f) => a + (f[k] ?? 0), 0) : null);
  const n = list.reduce((a, f) => a + f.count, 0), orders = sum("orders"), views = sum("views"), clicks = sum("clicks"), seen = views != null;
  const cell = (v: number | null | undefined, f: (x: number) => string = nf): Cell => (v == null ? { t: "—", c: "nt" } : f(v));
  const parts = [orders == null ? "" : t(`${nf(orders)} đơn`, `${nf(orders)} orders`), views == null ? "" : t(`${nf(views)} lượt xem`, `${nf(views)} views`), clicks == null ? "" : t(`${nf(clicks)} lượt nhấp`, `${nf(clicks)} clicks`)].filter(Boolean);
  return (
    <DemoPanel title={t("Flash Sale của shop", "Shop Flash Sale")} sub={`${t(`${n} khung giờ`, `${n} time slots`)}${parts.length ? `: ${parts.join(", ")}` : ""}.`}>
      <DemoTable html={tbl([t("Ngày", "Dates"), t("Khung giờ", "Time slots"), ...(seen ? [t("Lượt xem", "Views"), t("Lượt nhấp", "Clicks")] : []), t("Đơn", "Orders"), gmv], list.map((f): Cell[] => [
        { t: `<b>${span(f.start, f.end)}</b>` }, { t: f.slots.length ? slotText(f.slots, 99) : "—", c: "w" }, ...(seen ? [cell(f.views), cell(f.clicks)] : []), cell(f.orders), cell(f.gmv, (v) => (v < 500 ? "0" : fmtM(v)))
      ]), [1])} />
    </DemoPanel>
  );
};

const CHART_PROGRAMS = 8, CHART_STOCK = 6, CHART_PLATFORM = 4;

function chartHtml(c: ReportChanges, programs: ProgramImpact[], stages: StageRow[], stock: StockImpact[]): string {
  const Wd = 980, left = 218, right = 8, top = 24, barH = 130, rowH = 22;
  const first = c.days[0].date, last = c.days[c.days.length - 1].date;
  const all: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) all.push(d);
  const dw = (Wd - left - right) / all.length;
  const X = (d: string) => left + (d < first ? 0 : d > last ? all.length - 1 : all.indexOf(d)) * dw;
  const max = Math.max(...c.days.map((d) => d.gmv), 1), base = top + barH;
  const at = new Map(c.days.map((d) => [d.date, d]));
  let out = "";
  const peak = [...c.days].sort((a, b) => b.gmv - a.gmv)[0].date;
  for (const s of stages.filter((x) => x.camp)) {
    const x0 = X(s.start), x1 = X(s.end) + dw;
    out += `<rect x="${x0}" y="${top - 6}" width="${x1 - x0}" height="100%" style="fill:var(--gold);opacity:.07"/>` + TX((x0 + x1) / 2, 11, campLabel(s.camp), { c: "var(--gold)", w: 700 });
  }
  out += TX(left - 10, base - 4, t("mỗi ngày", "per day"), { a: "end" });
  all.forEach((d, i) => {
    const v = at.get(d)?.gmv ?? 0, h = Math.max((v / max) * (barH - 18), v > 0 ? 1.5 : 0);
    out += `<rect x="${X(d) + dw * 0.14}" y="${base - h}" width="${dw * 0.72}" height="${h}" rx="2" style="fill:${isCampDay(d, c.camps) ? "var(--gold)" : "var(--muted)"}"><title>${dm(d)}: ${fmtM(v)}</title></rect>`;
    if (d === peak) out += TX(X(d) + dw / 2, base - h - 5, fmtM(v), { c: "var(--cream)", w: 700 });
    if (all.length <= 16 || i % 2 === 0) out += TX(X(d) + dw / 2, base + 14, String(+d.slice(8)), { s: 10 });
  });
  const rows = [
    // Hàng đăng ký đã hết hạn cả thì campaign không còn chạy cho shop: chỉ ghi ở bảng, không vẽ.
    ...platformRows(c).now.filter((p) => !p.expired).slice(0, CHART_PLATFORM).map((p) => ({ name: platName(p.name), start: p.start, end: p.end, color: PLATFORM_COLOR, text: p.orders == null ? "" : `${nf(p.orders)} ${t("đơn", "orders")}` })),
    ...(c.flash ?? []).map((f) => ({ name: `Flash Sale${f.count > 1 ? ` ×${f.count}` : ""}`, start: f.start, end: f.end, color: FLASH_COLOR, text: f.orders == null ? "" : `${nf(f.orders)} ${t("đơn", "orders")}` })),
    ...[...programs].slice(0, CHART_PROGRAMS).sort((a, b) => a.start.localeCompare(b.start)).map((p) => ({ name: programName(p.name), start: p.start, end: p.end, color: p.lane === "gift" ? "var(--gold-dim)" : "var(--blue)", text: `${nf(p.orders)} ${t("đơn", "orders")}${p.endEstimated ? t(", đã tắt sớm", ", stopped early") : ""}` })),
    ...stock.filter((e) => e.kind !== "idle" && !(e.fromStart && e.toEnd)).slice(0, CHART_STOCK).map((e) => ({ name: itemName(e), start: e.start, end: e.end, color: e.kind === "out" ? "var(--red)" : "var(--green)", text: e.kind === "out" ? t("hết hàng", "out of stock") : t(`về ${nf(e.qty)}`, `+${nf(e.qty)}`) }))
  ];
  rows.forEach((r, i) => {
    const y = base + 28 + i * rowH, x0 = X(r.start) + 1, x1 = X(r.end) + dw - 1, w = Math.max(x1 - x0, 3), inside = w > 86;
    out += TX(left - 10, y + 12, esc(cutText(r.name, 34)), { a: "end", c: "var(--cream)" });
    out += `<rect x="${x0}" y="${y + 1}" width="${w}" height="${rowH - 7}" rx="3" style="fill:${r.color}"><title>${esc(r.name)}: ${span(r.start, r.end)}</title></rect>`;
    const roomRight = x1 + 80 < Wd;
    out += inside ? TX(x0 + 7, y + 12.5, r.text, { a: "start", c: "var(--bg)", w: 700 }) : roomRight ? TX(x1 + 5, y + 12.5, r.text, { a: "start" }) : TX(x0 - 5, y + 12.5, r.text, { a: "end" });
  });
  return svg(Wd, base + 32 + rows.length * rowH, out);
}

const rateCell = (r: Rate | null): Cell => (r ? day1(r.perDay) : { t: "—", c: "nt" });
const toneOf = (m: "up" | "down" | "flat" | null) => (m === "up" ? "up" : m === "down" ? "dn" : "");
const runText = (p: ProgramImpact, first: string, last: string): string =>
  p.endEstimated ? `${t("từ", "from")} ${dm(p.start)}, ${t("đã tắt sớm", "stopped early")}` : p.start < first && p.end > last ? t("suốt kỳ", "whole period") : p.end > last ? `${t("từ", "from")} ${dm(p.start)}` : p.start < first ? `${t("tới", "until")} ${dm(p.end)}` : span(p.start, p.end);

const zeroNames = (names: string[]) => {
  const by = new Map<string, number>();
  for (const n of names) by.set(n, (by.get(n) ?? 0) + 1);
  const list = [...by].map(([n, k]) => (k > 1 ? `${n} (${k} ${t("lần", "times")})` : n));
  return list.slice(0, 8).join(", ") + (list.length > 8 ? t(` và ${list.length - 8} chương trình khác`, ` and ${list.length - 8} more`) : "");
};

/** Một bảng cho mọi thay đổi trong tháng, chỉ dòng có kết luận; phần còn lại gói trong một câu. */
const AllChangesPanel: React.FC<{ c: ReportChanges; prog: ReturnType<typeof programImpacts>; stock: StockImpact[]; runs: (p: ProgramImpact) => string; canManage: boolean; copy: (typeof COPY)[Platform] }> = ({ c, prog, stock, runs, canManage, copy }) => {
  const none: Cell = { t: "—", c: "nt" };
  const sure = prog.rows.filter(programSure), items = stock.filter(stockSure);
  const plat = platformRows(c).now.filter((r) => r.orders != null), flash = (c.flash ?? []).filter((f) => f.orders != null);
  const rows: TableRow[] = [
    ...(sure.length ? [{ grp: t("Voucher, giảm giá: đơn cả shop mỗi ngày", "Vouchers and price cuts: whole-shop orders a day") }, ...sure.map((p): Cell[] => [
      { t: `<b>${esc(programName(p.name))}</b><br><span class="nt">${LANE(p.lane)}, ${nf(p.orders)}${p.lifetime ? "*" : ""} ${t("đơn có dùng", "orders used it")}</span>`, c: "w" }, runs(p),
      rateCell(p.before), p.during ? { t: day1(p.during.perDay), c: toneOf(p.on) } : none, p.after ? { t: day1(p.after.perDay), c: toneOf(p.off) } : none, { t: programRead(p), c: "w" }
    ])] : []),
    ...(plat.length || flash.length ? [{ grp: t("Campaign sàn và Flash Sale: đơn của riêng đợt đó mỗi ngày", "Platform campaigns and Flash Sale: the wave's own orders a day") },
      ...plat.map((r): Cell[] => [{ t: `<b>${esc(platName(r.name))}</b>`, c: "w" }, span(r.start, r.end), none, day1(r.perDay!), none, { t: `${ordersIn(r)}${r.share == null ? "" : t(`, bằng ${pcText(r.share)} doanh số cả shop`, `, ${pcText(r.share)} of shop sales`)}`, c: "w" }]),
      ...flash.map((f): Cell[] => [{ t: `<b>Flash Sale</b><br><span class="nt">${t(`${f.count} khung giờ`, `${f.count} time slots`)}</span>`, c: "w" }, span(f.start, f.end), none, day1(f.orders! / eachDay(f.start, f.end).length), none, { t: f.orders === 0 ? t("Không có đơn", "No orders") : t(`${nf(f.orders!)} đơn`, `${nf(f.orders!)} orders`) + (f.clicks != null ? t(`, ${nf(f.clicks)} lượt nhấp`, `, ${nf(f.clicks)} clicks`) : ""), c: "w" }])] : []),
    ...(items.length ? [{ grp: t("Hàng hết, hàng về: số cái bán mỗi ngày", "Out of stock and restocked: units sold a day") }, ...items.map((e): Cell[] => [
      { t: `<b>${esc(itemName(e))}</b>`, c: "w" },
      e.fromStart ? t(`trước ${dm(e.start)}`, `before ${dm(e.start)}`) : `${t("từ", "from")} ${dm(e.start)}`,
      e.kind === "idle" || e.fromStart ? none : rateCell(e.before), e.kind === "idle" || e.fromStart ? none : rateCell(e.during), none,
      { t: `${e.kind === "in" ? t(`${nf(e.qty)} cái về kho. `, `${nf(e.qty)} units in. `) : e.kind === "idle" ? t(`Còn ${nf(e.qty)} cái. `, `${nf(e.qty)} units left. `) : ""}${stockRead(e)}`, c: "w" }
    ])] : [])
  ];
  const open = prog.rows.filter((p) => !programSure(p)), openStock = stock.length - items.length;
  const noFile = !c.hasPromo && !prog.rows.length && !prog.zero.length;
  return (
    <DemoPanel title={t("Những gì đã đổi trong tháng", "What changed in the month")} sub={sure.length ? t("Voucher, giảm giá so 7 ngày thường liền trước và liền sau. Nhiều chương trình chạy cùng lúc nên đây không phải đơn riêng nhờ một chương trình.", "Vouchers and price cuts compare 7 regular days before and after. Programmes overlap, so these are not orders caused by one programme.") : undefined}>
      {rows.length > 0 && <DemoTable html={tbl([t("Thay đổi", "Change"), t("Khi nào", "When"), t("Trước", "Before"), t("Trong", "During"), t("Sau", "After"), t("Đọc ra", "Reading")], rows, [0, 5])} />}
      {rows.length === 0 && !noFile && <p className="pns">{t("Chưa có thay đổi nào đủ số để kết luận.", "No change has enough data to conclude.")}</p>}
      {sure.some((p) => p.lifetime) && <p className="pns" style={{ marginTop: 10 }}>{t("* Đơn tính từ lúc bật chương trình, gồm cả tháng trước.", "* Orders since the programme started, including earlier months.")}</p>}
      {open.length > 0 && <p className="pns" style={{ marginTop: 10, marginBottom: 0 }}><b>{t(`${open.length} chương trình có đơn nhưng chưa kết luận được:`, `${open.length} programmes had orders but no conclusion yet:`)}</b> {zeroNames(open.map((p) => programName(p.name)))}.</p>}
      {prog.zero.length > 0 && <p className="pns" style={{ marginTop: 10, marginBottom: 0 }}><b>{t(`${prog.zero.length} chương trình không ra đơn nào:`, `${prog.zero.length} programmes had no orders:`)}</b> {zeroNames(prog.zero.map((p) => programName(p.name)))}.</p>}
      {openStock > 0 && <p className="pns" style={{ marginTop: 10, marginBottom: 0 }}>{t(`${openStock} mặt hàng khác có hết hoặc về hàng nhưng bán quá ít để so.`, `${openStock} other items ran out or came back but sold too little to compare.`)}</p>}
      {noFile && <p className="pns">{canManage ? `Chưa có file ${copy.promoFile} của tháng này trong Dữ Liệu Gốc.` : t("Chưa có số liệu khuyến mãi.", "No promotion data yet.")}</p>}
      {copy.stockFile && canManage && !c.stockCover && <p className="pns" data-export-hide>Chưa có số tồn kho của tháng này. TikTok chỉ giữ 30 ngày gần nhất.</p>}
    </DemoPanel>
  );
};

interface Props { no: string; title: string; platform: Platform; changes: ReportChanges | null; live: Live; canManage: boolean; /** Flow 7 trang: khối campaign so ngày thường, đứng trước bảng thay đổi. */ children?: React.ReactNode }

export const MonthChangesPage: React.FC<Props> = ({ no, title, platform, changes: c, live, canManage, children }) => {
  const { lean } = useFlow();
  const v = useMemo(() => (c && c.days.length >= 2 ? { stages: stageRows(c, live), prog: programImpacts(c), stock: c.stock.map((e) => stockImpact(e, c)), money: moneyLeft(c) } : null), [c, live]);
  const copy = COPY[platform];
  if (!c || !v) {
    return (
      <DemoPage>
        <DemoHead no={no} title={title} headline={t("Chưa có số liệu theo ngày", "No daily data yet")} />
        {canManage && <DemoPanel title={t("Cần cập nhật", "Update needed")}><p className="pns">Bấm "Cập nhật số liệu" ở trên. Nếu vẫn trống thì tháng này chưa có file {copy.dayFile} trong Dữ Liệu Gốc.</p></DemoPanel>}
      </DemoPage>
    );
  }
  const { stages, prog, stock, money } = v;
  const gmv = copy.sales();
  const first = c.days[0].date, last = c.days[c.days.length - 1].date;
  const hi = stages.reduce((a, s) => (s.gmv > a.gmv ? s : a)), lo = stages.reduce((a, s) => (s.gmv < a.gmv ? s : a));
  const total = prog.rows.length + prog.hidden + prog.zero.length;
  const outNow = stock.filter((e) => e.kind === "out" && e.toEnd);
  const perDay = t("mỗi ngày", "a day");
  const headline = `${t("Mạnh nhất", "Strongest")} ${stageName(hi)}, ${fmtM(hi.gmv)} ${perDay}. ${t("Yếu nhất", "Weakest")} ${stageName(lo)}, ${fmtM(lo.gmv)}`;
  const kpis: DemoKpi[] = [
    { lab: t("Giai đoạn mạnh nhất", "Strongest stage"), val: fmtM(hi.gmv), note: `${stageName(hi)}, ${gmv} ${perDay}` },
    { lab: t("Giai đoạn yếu nhất", "Weakest stage"), val: fmtM(lo.gmv), note: `${stageName(lo)}, ${gmv} ${perDay}` },
    { lab: t("Chương trình không ra đơn", "Programmes with no orders"), val: total ? `${prog.zero.length}/${total}` : "—", note: total ? t("chương trình có chạy trong kỳ", "programmes that ran in the period") : t("chưa có file khuyến mãi", "no promotion file yet") },
    money
      ? { lab: t("Doanh số còn lại", "Sales kept"), val: fmtM(money.left), note: t(`trong ${fmtM(money.placed)} Shopee ghi`, `of ${fmtM(money.placed)} recorded by Shopee`) }
      : { lab: t("Hàng đang hết", "Out of stock now"), val: c.stockCover ? nf(outNow.length) : "—", note: c.stockCover ? t(`tính tới ${dm(c.stockCover.end)}`, `as of ${dm(c.stockCover.end)}`) : t("chưa có số tồn kho", "no stock data yet") }
  ];

  const offCamp = stages.filter((x) => x.tone === "high" && !x.camp);
  const hasLive = stages.some((s) => s.hours > 0);
  const stageCols: { h: string; cell: (s: StageRow) => Cell }[] = [
    { h: t("Giai đoạn", "Stage"), cell: (s) => ({ t: `<b>${stageName(s)}</b>` }) },
    { h: copy.salesDay?.() ?? `${gmv}/${t("ngày", "day")}`, cell: (s) => ({ t: fmtM(s.gmv), c: s.tone === "high" ? "up" : s.tone === "low" ? "dn" : "" }) },
    { h: t("Đơn/ngày", "Orders/day"), cell: (s) => day1(s.orders) },
    { h: copy.visits(), cell: (s) => (s.visits == null ? "—" : nf(s.visits)) },
    { h: copy.per100(), cell: (s) => (s.conv == null ? "—" : nf(s.conv, 1)) },
    ...(copy.aov ? [{ h: METRIC.aov, cell: (s: StageRow): Cell => (s.aov == null ? "—" : s.aov < 1e6 ? fmtM(s.aov) : `${nf(s.aov / 1e6, 2)}M`) }] : []),
    ...(hasLive ? [{ h: t("Giờ live/ngày", "Live hours/day"), cell: (s: StageRow): Cell => nf(s.hours, 1) }, { h: copy.salesHour?.() ?? t(`${gmv}/giờ live`, `${gmv}/live hour`), cell: (s: StageRow): Cell => (s.gmvPerHour == null ? "—" : s.gmvPerHour === 0 ? "0" : fmtM(s.gmvPerHour)) }] : []),
    { h: t("Có gì đổi", "What changed"), cell: (s) => ({ t: esc([...(s.started.length ? [`${t("Bật", "Started")}: ${s.started.slice(0, 2).map(programName).join("; ")}${s.started.length > 2 ? ` +${s.started.length - 2}` : ""}`] : []), ...(s.out.length ? [`${t("Hết hàng", "Out of stock")}: ${s.out.slice(0, 2).join("; ")}${s.out.length > 2 ? ` +${s.out.length - 2}` : ""}`] : [])].join(". ") || "—"), c: "w" }) }
  ];
  const stageHtml = tbl(stageCols.map((x) => x.h), stages.map((s) => stageCols.map((x) => x.cell(s))), [stageCols.length - 1]);
  const progHtml = prog.rows.length ? tbl(
    [t("Chương trình", "Programme"), t("Chạy", "Ran"), t("Đơn", "Orders"), t("% đơn shop", "% of orders"), t("Trước", "Before"), t("Trong", "During"), t("Sau", "After"), t("Đọc ra", "Reading")],
    prog.rows.map((p): Cell[] => [
      { t: `<b>${esc(programName(p.name))}</b><br><span class="nt">${LANE(p.lane)}${p.count ? ` ×${p.count}` : ""}</span>`, c: "w" }, runText(p, first, last), nf(p.orders) + (p.lifetime ? "*" : ""), p.share == null ? { t: "—", c: "nt" } : `${nf(p.share)}%`,
      rateCell(p.before), p.during ? { t: day1(p.during.perDay), c: toneOf(p.on) } : { t: "—", c: "nt" }, p.after ? { t: day1(p.after.perDay), c: toneOf(p.off) } : { t: "—", c: "nt" }, { t: programRead(p), c: "w" }
    ]), [0, 7]
  ) : "";
  const stockCells = (e: StockImpact): Cell[] => [
    { t: esc(itemName(e)), c: "w" },
    e.fromStart ? t(`trước ${dm(e.start)}`, `before ${dm(e.start)}`) : dm(e.start),
    e.kind === "out" ? (e.toEnd ? t("chưa về", "not back yet") : t(`về lại ${dm(addDays(e.end, 1))}`, `back ${dm(addDays(e.end, 1))}`)) : e.kind === "in" ? t(`về ${nf(e.qty)} cái`, `${nf(e.qty)} units in`) : t(`còn ${nf(e.qty)} cái`, `${nf(e.qty)} units left`),
    e.kind === "idle" || e.fromStart ? { t: "—", c: "nt" } : rateCell(e.before),
    e.kind === "idle" || e.fromStart ? { t: "—", c: "nt" } : rateCell(e.during),
    { t: stockRead(e), c: "w" }
  ];
  const group = (kind: StockImpact["kind"], label: string): TableRow[] => { const xs = stock.filter((e) => e.kind === kind); return xs.length ? [{ grp: label }, ...xs.map(stockCells)] : []; };
  const stockRows = [...group("out", t("Hết hàng", "Out of stock")), ...group("in", t("Hàng về", "Restocked")), ...group("idle", t("Còn hàng nhưng 10 ngày trở lên không ra đơn", "In stock but no orders for 10+ days"))];
  const stockHtml = stockRows.length ? tbl([t("Hàng", "Item"), t("Từ ngày", "From"), t("Kho", "Stock"), t("Bán/ngày trước", "Sold/day before"), t("Bán/ngày sau", "Sold/day after"), t("Đọc ra", "Reading")], stockRows, [0, 5]) : "";
  const steps = money && [
    { l: t("Shopee ghi", "Recorded"), v: money.placed, t: "total", txt: fmtM(money.placed) },
    ...(money.gift > 0 ? [{ l: t("Quà tặng\nđã hủy", "Cancelled\ngifts"), v: -money.gift, txt: fmtM(-money.gift) }] : []),
    { l: money.gift > 0 ? t("Đơn hủy\nkhác", "Other\ncancelled") : t("Đơn hủy", "Cancelled"), v: -money.cancel, txt: fmtM(-money.cancel) },
    { l: t("Trả hàng,\nhoàn tiền", "Returns,\nrefunds"), v: -money.refund, txt: fmtM(-money.refund) },
    { l: t("Còn lại", "Kept"), v: money.left, t: "total", txt: fmtM(money.left) }
  ];

  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={headline} />
      <DemoKpis items={kpis} />
      <DemoPanel title={t(`${gmv} từng ngày và những gì đang chạy`, `Daily ${gmv} and what was running`)} sub={copy.chartSub?.()}>
        <div style={{ overflowX: "auto" }}><Html html={chartHtml(c, prog.rows, stages, stock)} style={{ minWidth: 760 }} /></div>
        <DemoLegend>
          <span><i style={{ background: "var(--gold)" }} />{t("Ngày campaign", "Campaign day")}</span>
          <span><i style={{ background: "var(--blue)" }} />{t("Giảm giá, voucher, combo", "Price cut, voucher, combo")}</span>
          <span><i style={{ background: "var(--gold-dim)" }} />{t("Quà tặng", "Free gift")}</span>
          {platformRows(c).now.some((p) => !p.expired) && <span><i style={{ background: PLATFORM_COLOR }} />{t("Campaign sàn", "Platform campaign")}</span>}
          {c.flash && <span><i style={{ background: FLASH_COLOR }} />Flash Sale</span>}
          {stock.length > 0 && <span><i style={{ background: "var(--red)" }} />{t("Hết hàng", "Out of stock")}</span>}
          {stock.some((e) => e.kind === "in") && <span><i style={{ background: "var(--green)" }} />{t("Hàng về", "Restocked")}</span>}
        </DemoLegend>
      </DemoPanel>
      <DemoPanel title={t("Từng giai đoạn trong tháng", "The month by stage")}>
        <DemoTable html={stageHtml} />
        {canManage && offCamp.length > 0 && <p className="pns" data-export-hide style={{ marginTop: 10, marginBottom: 0 }}><b>Ngoài khung campaign:</b> {offCamp.map(stageName).join(", ")} cao hẳn nhưng đang tính là ngày thường. Nếu là đợt sale, đặt khung ở Kế Hoạch Tháng.</p>}
      </DemoPanel>
      {children}
      {lean ? <AllChangesPanel c={c} prog={prog} stock={stock} runs={(p) => runText(p, first, last)} canManage={canManage} copy={copy} /> : <>
      <DemoPanel title={t("Voucher, giảm giá: đơn mỗi ngày trước, trong và sau khi chạy", "Vouchers and price cuts: daily orders before, during and after")} sub={t("Chỉ so ngày thường với ngày thường: 7 ngày liền trước và 7 ngày liền sau. Nhiều chương trình chạy cùng lúc nên đây là đơn của cả shop, không phải đơn riêng nhờ một chương trình.", "Regular days only: 7 days before and 7 days after. Several programmes overlap, so these are whole-shop orders, not orders caused by one programme.")}>
        {progHtml ? <DemoTable html={progHtml} /> : <p className="pns">{canManage ? `Chưa có file ${copy.promoFile} của tháng này trong Dữ Liệu Gốc.` : t("Chưa có số liệu khuyến mãi.", "No promotion data yet.")}</p>}
        {prog.rows.some((p) => p.lifetime) && <p className="pns" style={{ marginTop: 10 }}>{t("* Đơn tính từ lúc bật chương trình, gồm cả tháng trước.", "* Orders since the programme started, including earlier months.")}</p>}
        {prog.zero.length > 0 && <p className="pns" style={{ marginTop: 10, marginBottom: 0 }}><b>{t(`${prog.zero.length} chương trình không ra đơn nào:`, `${prog.zero.length} programmes had no orders:`)}</b> {zeroNames(prog.zero.map((p) => programName(p.name)))}.</p>}
      </DemoPanel>
      <PlatformPanel c={c} gmv={gmv} />
      {c.flash && <FlashPanel list={c.flash} gmv={gmv} />}
      {(stockHtml || (copy.stockFile && canManage && !c.stockCover)) && (
        <DemoPanel title={t("Hàng hết ngày nào, về ngày nào", "When items ran out and came back")} sub={stock.some((e) => e.variant) ? t("Khi chỉ một size hoặc phân loại hết, số bán mỗi ngày vẫn tính cho cả sản phẩm.", "When only one size or variant runs out, daily sales still cover the whole product.") : undefined}>
          {stockHtml ? <DemoTable html={stockHtml} /> : <p className="pns" data-export-hide>Chưa có số tồn kho của tháng này. TikTok chỉ giữ 30 ngày gần nhất.</p>}
        </DemoPanel>
      )}
      </>}
      {steps && (
        <DemoPanel title={t("Doanh số Shopee ghi và phần còn lại", "Sales recorded by Shopee and what is kept")} sub={c.gifts.length > 0 ? t(`Shopee vẫn ghi giá cho hàng "${c.gifts[0].name}".`, `Shopee still records a price for "${c.gifts[0].name}".`) : undefined}>
          <Html html={waterfall(steps, { max: money!.placed * 1.02, min: 0 })} style={{ maxWidth: 760 }} />
        </DemoPanel>
      )}
    </DemoPage>
  );
};

/** Hai sheet Excel của trang này (nút Xuất Excel của report). */
export function changeSheets(c: ReportChanges | null): { name: string; rows: Record<string, string | number>[] }[] {
  if (!c || c.days.length < 2) return [];
  const r = (x: Rate | null) => (x ? Math.round(x.perDay * 10) / 10 : "");
  const prog = programImpacts(c, 200);
  return [
    { name: "Voucher giam gia", rows: [...prog.rows, ...prog.zero.map((z) => ({ ...z, share: null, before: null, during: null, after: null }) as unknown as ProgramImpact)].map((p) => ({ "Chương trình": p.name, "Loại": LANE(p.lane), "Bắt đầu": p.start, "Kết thúc": p.end, "Đơn": p.orders, "% đơn shop": p.share == null ? "" : Math.round(p.share), "Đơn/ngày trước": r(p.before), "Đơn/ngày trong": r(p.during), "Đơn/ngày sau": r(p.after) })) },
    ...(c.platform?.length ? [{ name: "Campaign san", rows: (({ now, before }) => [...now, ...before])(platformRows(c)).map((p) => ({ "Campaign": p.name, "Bắt đầu": p.start, "Kết thúc": p.end, "Sản phẩm đăng ký": p.products ?? "", "Đơn": p.orders ?? "", "Doanh số": p.gmv ?? "", "% cả shop": p.share == null ? "" : Math.round(p.share * 10) / 10 })) }] : []),
    ...(c.flash ? [{ name: "Flash Sale", rows: c.flash.map((f) => ({ "Từ": f.start, "Tới": f.end, "Khung giờ": slotText(f.slots, 99), "Lượt xem": f.views ?? "", "Lượt nhấp": f.clicks ?? "", "Đơn": f.orders ?? "", "Doanh số": f.gmv ?? "" })) }] : []),
    ...(c.stock.length ? [{ name: "Hang het hang ve", rows: c.stock.map((e) => stockImpact(e, c)).map((e) => ({ "Hàng": itemName(e), "Chuyện gì": e.kind === "out" ? "Hết hàng" : e.kind === "in" ? "Hàng về" : "Không ra đơn", "Từ": e.start, "Tới": e.end, "Số lượng": e.qty, "Bán/ngày trước": r(e.before), "Bán/ngày sau": r(e.during), "Đọc ra": stockRead(e) })) }] : [])
  ];
}
