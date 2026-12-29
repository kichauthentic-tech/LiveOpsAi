import React from "react";
import { useFlow } from "./flow";
import { monthLong, numLocale, t } from "../../../lib/displayLang";
import { CHANNEL, METRIC } from "../../../lib/metricGlossary";
import { affBefore, affChannels, affDays, affTotals, type ReportAffMonth } from "../../../lib/affiliate/reportAffiliate";
import type { ReportAffYfb } from "../../../lib/affiliate/reportYfb";
import type { CampOverrides } from "../../../lib/campaignDays";
import type { AffChannel } from "../../../lib/dataraw/affiliateOrders";
import { isCampDay } from "../../../lib/report/monthChanges";
import { dm } from "../../../lib/timeline/dates";
import { DemoHead, DemoKpis, DemoLegend, DemoPage, DemoPanel, DemoTable, Html, type DemoKpi } from "./DemoBlocks";
import { esc, fmtM, fmtP, hbars, svg, tbl, TX, type Cell } from "./demoCharts";

// Số bán của creator (TikTok) / KOL (Shopee) trong Report Tháng (27/12/2026). Số tính ở lib/affiliate/reportAffiliate.ts.
// Không có hoa hồng: brand đọc report này, hoa hồng chỉ xem ở màn Affiliate.

type Platform = "TikTok" | "Shopee";
/** Chỗ hai sàn khác nhau: tên doanh số, gọi người bán là gì, thiếu file nào. */
const COPY: Record<Platform, { sales: () => string; noun: string; file: string }> = {
  TikTok: { sales: () => METRIC.gmv, noun: "creator", file: "Đơn affiliate" },
  Shopee: { sales: () => t("Doanh số", "Sales"), noun: "KOL", file: "Đơn affiliate" }
};
const nf = (v: number, d = 0) => v.toLocaleString(numLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const pc = (a: number, b: number) => (b > 0 ? fmtP((a / b) * 100, 0, false) : "—");
const chName = (c: AffChannel): string => ({ video: CHANNEL.affiliateVideo, live: CHANNEL.affiliateLive, card: t("Trang trưng bày", "Creator showcase"), external: t("Quảng cáo ngoài TikTok", "Off-TikTok ads"), facebook: "Facebook", social: "Zalo, Instagram, TikTok, YouTube", web: t("Website, app hoàn tiền", "Websites, cashback apps"), other: t("Kênh khác", "Other") })[c];
const plural = (noun: string, n: number) => t(noun, n === 1 ? noun : `${noun}s`);

export function affHeadline(m: ReportAffMonth, platform: Platform): string {
  const { noun, sales } = COPY[platform], x = affTotals(m), top = m.top[0];
  if (!x.orders || !top) return t(`Chưa ${noun} nào có đơn`, `No ${noun} orders yet`);
  return t(`Affiliate toàn shop đạt ${fmtM(x.gmv)}, riêng ${top.who} chiếm ${pc(top.gmv, x.gmv)}`, `Affiliate for the whole shop reached ${fmtM(x.gmv)} in ${sales()}, ${top.who} alone made ${pc(top.gmv, x.gmv)}`);
}

function kpis(m: ReportAffMonth, prev: ReportAffMonth | null, platform: Platform): DemoKpi[] {
  const { noun, sales } = COPY[platform], x = affTotals(m), p = affBefore(m, prev), label = p?.partial ? t("Tháng trước cùng kỳ", "Same days last month") : t("Tháng trước", "Last month");
  const was = (f: (v: NonNullable<typeof p>["totals"]) => string | null) => { const v = p && f(p.totals); return v ? `${label} ${v}` : ""; };
  return [
    { lab: t(`${sales()} từ ${noun}`, `${sales()} from ${noun}s`), val: fmtM(x.gmv), note: was((v) => fmtM(v.gmv)) },
    { lab: t("Số đơn", "Orders"), val: nf(x.orders), note: was((v) => nf(v.orders)) },
    { lab: t(`Số ${noun} có đơn`, `${noun}s with orders`), val: nf(x.sellers), note: was((v) => nf(v.sellers)) },
    x.void != null
      ? { lab: t("Huỷ hoặc trả hàng", "Cancelled or returned"), val: pc(x.void, x.gmv), note: was((v) => pc(v.void ?? 0, v.gmv)) || `${fmtM(x.void)} ${sales()}` }
      : { lab: t("Lượt nhấp", "Clicks"), val: nf(x.clicks ?? 0), note: [was((v) => nf(v.clicks ?? 0)), x.newBuyers ? t(`${nf(x.newBuyers)} khách mới`, `${nf(x.newBuyers)} new buyers`) : ""].filter(Boolean).join(". ") }
  ];
}

function daySvg(m: ReportAffMonth, platform: Platform, camps: CampOverrides | null): string {
  const days = affDays(m), W = 980, B = 150, top = 18, w = W / days.length, max = Math.max(...days.map((d) => d.gmv), 1), best = days.reduce((a, d) => (d.gmv > a.gmv ? d : a));
  let out = `<line x1="0" x2="${W}" y1="${B}" y2="${B}" style="stroke:var(--line)"/>`;
  days.forEach((d, i) => {
    const h = d.gmv > 0 ? Math.max((d.gmv / max) * (B - top - 4), 1.5) : 0;
    out += `<rect x="${i * w + w * 0.14}" y="${B - h}" width="${w * 0.72}" height="${h}" rx="2" style="fill:${isCampDay(d.date, platform, camps) ? "var(--gold)" : "var(--od-afflive)"}"><title>${dm(d.date)}: ${fmtM(d.gmv)}, ${nf(d.orders)} ${t("đơn", "orders")}</title></rect>`;
    if (d === best && d.gmv > 0) out += TX(Math.min(Math.max(i * w + w / 2, 18), W - 18), B - h - 5, fmtM(d.gmv), { c: "var(--cream)", w: 700 });
    out += TX(i * w + w / 2, B + 15, String(+d.date.slice(8)), { s: 10 });
  });
  return svg(W, B + 20, out);
}

/** Phần creator do YFB book. Vắng `yfb` (bản chụp cũ) thì không nói gì, không suy ra là YFB chưa book ai. */
const YfbPart: React.FC<{ m: ReportAffMonth; platform: Platform; yfb?: ReportAffYfb; booked: boolean; canManage: boolean }> = ({ m, platform, yfb, booked, canManage }) => {
  if (!yfb) return null;
  const { noun, sales } = COPY[platform], mon = Number(m.from.slice(5, 7)), x = affTotals(m), p = yfb.parts;
  if (!booked) return (
    <>
      {x.orders > 0 && <p className="pns">{t(`Các ${noun} này đến từ shop; tháng ${mon} YFB chưa book ${noun} nào.`, `These ${noun}s came through the shop itself; YFB did not book any ${noun} in ${monthLong(mon)}.`)}</p>}
      {canManage && <p data-export-hide className="pns">Chỉ OPS thấy: nếu tháng này YFB có book, đánh dấu ở Affiliate, phần {noun === "KOL" ? noun : "Creator"} YFB, rồi bấm "Cập nhật số liệu".</p>}
    </>
  );
  if (!p) return null;
  if (!p.yfb.orders) return <p className="pns">{t(`${noun === "KOL" ? noun : "Creator"} do YFB book chưa có đơn trong kỳ này.`, `${noun === "KOL" ? noun : "Creator"}s booked by YFB have no orders in this period yet.`)}</p>;
  const all = { gmv: p.yfb.gmv + p.rest.gmv, void: p.yfb.void + p.rest.void, orders: p.yfb.orders + p.rest.orders, sellers: x.sellers };
  const row = (name: string, v: typeof all): Cell[] => [{ t: `<b>${name}</b>`, c: "w" }, fmtM(v.gmv), pc(v.gmv, all.gmv), nf(v.orders), ...(m.cells ? [pc(v.void, v.gmv)] : []), nf(v.sellers)];
  return (
    <DemoPanel title={t("YFB campaign so với toàn shop", "YFB campaign vs whole shop")}>
      <DemoTable html={tbl([t("Nhóm", "Group"), sales(), t("Tỷ trọng", "Share"), t("Đơn", "Orders"), ...(m.cells ? [t("Huỷ, trả", "Cancelled, returned")] : []), t(`Số ${noun} có đơn`, `${noun}s with orders`)],
        [row("YFB campaign", p.yfb), row(t("Ngoài YFB", "Outside YFB"), p.rest), row(t("Toàn shop", "Whole shop"), all)], [0])} />
    </DemoPanel>
  );
};

/** Các khối số bán, đặt được cả dưới phần phiên live của creator có sẵn (TikTok) lẫn thành trang riêng (Shopee). */
interface YfbProps { yfb?: ReportAffYfb; /** Tháng này YFB có book ai không; TikTok còn xét phiên creator trong app. Vắng thì theo `yfb`. */ booked?: boolean; canManage?: boolean }
export const AffiliateSales: React.FC<{ m: ReportAffMonth; prev: ReportAffMonth | null; platform: Platform; camps: CampOverrides | null } & YfbProps> = ({ m, prev, platform, camps, yfb, booked = !!yfb?.booked, canManage = false }) => {
  const { noun, sales } = COPY[platform], x = affTotals(m), channels = affChannels(m), days = affDays(m), word = sales();
  const Noun = noun === "KOL" ? noun : "Creator", has = (k: "clicks" | "views" | "newBuyers" | "main") => m.top.some((c) => c[k] != null);
  const opt = (v: number | undefined, f: (n: number) => string = (n) => nf(n)): Cell => (v == null ? { t: "—", c: "nt" } : f(v));
  const best = days.reduce((a, d) => (d.gmv > a.gmv ? d : a)), sold = days.filter((d) => d.orders > 0).length, three = m.top.slice(0, 3).reduce((a, c) => a + c.gmv, 0);
  const bad = [...channels].filter((c) => c.orders >= 5).sort((a, b) => b.void / b.gmv - a.void / a.gmv)[0];
  return (
    <>
      <YfbPart m={m} platform={platform} yfb={yfb} booked={booked} canManage={canManage} />
      <DemoKpis items={kpis(m, prev, platform)} />
      <p className="pns">{t(`Số liệu từ ${dm(m.from)} đến ${dm(m.to)}`, `${dm(m.from)} to ${dm(m.to)}`)}{m.cells ? t(", gồm cả đơn sau đó huỷ hoặc trả", ", including orders later cancelled or returned") : ""}{m.trafficTo && m.trafficTo !== m.to ? t(`. Lượt xem, lượt nhấp tính đến ${dm(m.trafficTo)}`, `. Views and clicks up to ${dm(m.trafficTo)}`) : ""}.</p>
      {x.orders > 0 && m.cells && (
        <DemoPanel title={t(`${word} từ ${noun} theo ngày`, `Daily ${word} from ${noun}s`)} sub={t(`${sold}/${days.length} ngày có đơn. Cao nhất ${dm(best.date)}, bằng ${pc(best.gmv, x.gmv)} cả kỳ.`, `Orders on ${sold} of ${days.length} days. Highest on ${dm(best.date)}, ${pc(best.gmv, x.gmv)} of the period.`)}>
          <div style={{ overflowX: "auto" }}><Html html={daySvg(m, platform, camps)} style={{ minWidth: 640 }} /></div>
          <DemoLegend><span><i style={{ background: "var(--gold)" }} />{t("Ngày campaign", "Campaign day")}</span><span><i style={{ background: "var(--od-afflive)" }} />{t("Ngày Daily", "Daily")}</span></DemoLegend>
        </DemoPanel>
      )}
      {channels.length > 0 && (
        <DemoPanel title={t(`Kênh khách mua`, "Purchase channels")} sub={bad && bad.void > 0 ? t(`${chName(bad.ch)} bị huỷ hoặc trả nhiều nhất, ${pc(bad.void, bad.gmv)}.`, `${chName(bad.ch)} has the most cancellations and returns, ${pc(bad.void, bad.gmv)}.`) : undefined}>
          <div className="hb"><Html style={{ display: "contents" }} html={hbars(channels.map((c) => ({ name: chName(c.ch), sub: t(`${nf(c.orders)} đơn, huỷ hoặc trả ${pc(c.void, c.gmv)}`, `${nf(c.orders)} orders, ${pc(c.void, c.gmv)} cancelled or returned`), value: c.gmv, text: `${fmtM(c.gmv)} <small>${pc(c.gmv, x.gmv)}</small>` })))} /></div>
        </DemoPanel>
      )}
      {m.top.length > 0 && (
        <DemoPanel title={t(`${Noun} bán nhiều nhất`, `Top ${noun}s`)} sub={m.sellers > 3 ? t(`3 ${noun} đầu chiếm ${pc(three, x.gmv)} ${word}.`, `The top 3 made ${pc(three, x.gmv)} of ${word}.`) : undefined}>
          <DemoTable html={tbl(
            [Noun, ...(has("main") ? [t("Kênh chính", "Main channel")] : []), word, t("Tỷ trọng", "Share"), t("Đơn", "Orders"), ...(m.cells ? [t("Huỷ, trả", "Cancelled, returned")] : []), ...(has("views") ? [t("Lượt xem video", "Video views")] : []), ...(has("clicks") ? [t("Lượt nhấp", "Clicks"), t("Đơn/100 lượt nhấp", "Orders/100 clicks")] : []), ...(has("newBuyers") ? [t("Khách mới", "New buyers")] : [])],
            m.top.map((c): Cell[] => [
              { t: `<b>${esc(c.who)}</b>`, c: "w" }, ...(has("main") ? [c.main ? chName(c.main) : "—"] : []), fmtM(c.gmv), pc(c.gmv, x.gmv), nf(c.orders), ...(m.cells ? [pc(c.void, c.gmv)] : []), ...(has("views") ? [opt(c.views)] : []),
              ...(has("clicks") ? [opt(c.clicks), c.clicks && c.clicks >= 50 ? nf((c.orders / c.clicks) * 100, 1) : { t: "—", c: "nt" }] : []), ...(has("newBuyers") ? [opt(c.newBuyers)] : [])
            ]), [0]
          )} />
        </DemoPanel>
      )}
      {m.products.length > 0 && (
        <DemoPanel title={t(`Sản phẩm ${noun} bán được`, `Products sold by ${noun}s`)}>
          <DemoTable html={tbl([t("Sản phẩm", "Product"), word, t("Số lượng bán", "Items"), t("Huỷ, trả", "Cancelled, returned")], m.products.map((p): Cell[] => [{ t: esc(p.name), c: "w" }, fmtM(p.gmv), nf(p.items), pc(p.void, p.gmv)]), [0])} />
        </DemoPanel>
      )}
      {m.cells && m.idle.count > 0 && (
        <DemoPanel title={t(`${nf(m.idle.count)} ${noun} có lượt nhấp nhưng chưa có đơn`, `${nf(m.idle.count)} ${plural(noun, m.idle.count)} with clicks but no orders`)}>
          <DemoTable html={tbl([Noun, t("Lượt nhấp", "Clicks"), t("Lượt xem video", "Video views")], m.idle.top.map((c): Cell[] => [{ t: esc(c.who), c: "w" }, nf(c.clicks), opt(c.views)]), [0])} />
        </DemoPanel>
      )}
    </>
  );
};

/** Trang Affiliate khi sàn không có phần phiên live của creator. */
export const AffiliateSalesPage: React.FC<{ no: string; title: string; platform: Platform; m: ReportAffMonth | null; prev: ReportAffMonth | null; camps: CampOverrides | null; canManage: boolean; /** Dòng Tiếp thị liên kết ở trang Kênh bán, để nói vì sao hai số khác nhau. */ channelSales?: number | null; yfb?: ReportAffYfb }> = ({ no, title, platform, m, prev, camps, canManage, channelSales, yfb }) => {
  const { lean } = useFlow();
  return (
  <DemoPage>
    <DemoHead no={no} title={title} headline={m ? affHeadline(m, platform) : t("Chưa có số liệu affiliate", "No affiliate data yet")} />
    {m && channelSales != null && affTotals(m).gmv > channelSales && <p className="pns">{t(`Gồm cả đơn khách mua từ link KOL chia sẻ. Trang ${lean ? "Kết quả" : "Kênh bán"} ghi ${fmtM(channelSales)} vì chỉ tính đơn từ video và livestream của KOL.`, `Includes orders from links shared by KOLs. The ${lean ? "results" : "sales channel"} page shows ${fmtM(channelSales)} because it counts only orders from KOL videos and livestreams.`)}</p>}
    {m ? <AffiliateSales m={m} prev={prev} platform={platform} camps={camps} yfb={yfb} canManage={canManage} /> : canManage && <MissingAffFile platform={platform} />}
  </DemoPage>
  );
};
export const MissingAffFile: React.FC<{ platform: Platform }> = ({ platform }) => (
  <DemoPanel title={t("Cần cập nhật", "Update needed")}><p className="pns">Tải file {COPY[platform].file} của tháng này lên Dữ Liệu Gốc, rồi bấm "Cập nhật số liệu" ở trên.</p></DemoPanel>
);

export const affSalesSheets = (m: ReportAffMonth | null): { name: string; rows: Record<string, string | number>[] }[] =>
  m ? [
    { name: "Affiliate nguoi ban", rows: m.top.map((c, i) => ({ "#": i + 1, "Tên": c.who, "Kênh chính": c.main ? chName(c.main) : "", "Doanh số": Math.round(c.gmv), "Đơn": c.orders, "Huỷ, trả": m.cells ? Math.round(c.void) : "", "Lượt xem": c.views ?? "", "Lượt nhấp": c.clicks ?? "", "Khách mới": c.newBuyers ?? "" })) },
    ...(m.products.length ? [{ name: "Affiliate san pham", rows: m.products.map((p, i) => ({ "#": i + 1, "Sản phẩm": p.name, "Doanh số": Math.round(p.gmv), "Số lượng bán": p.items, "Huỷ, trả": Math.round(p.void) })) }] : [])
  ] : [];
