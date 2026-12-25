import React from "react";
import { fmtInt } from "./format";
import { fmtFixed, fmtVndShort } from "../../../lib/format";
import { t } from "../../../lib/displayLang";
import { isBigChange } from "../../../lib/report/changeThreshold";
import { signed } from "../../../lib/report/monthlyReportInsights";
import { cardSentence, creatorSentence, signedVnd, videoSentence, whySentence, type ChannelDelta, type SkuDelta, type WhyChain } from "../../../lib/report/story";
import { DROPPED_ACTION, LEAK_ACTION, LEAK_TAG, clip, droppedGap, leakStep, p2, splitLeaks, said, type FunnelWords, type PrevConvOf } from "../../../lib/report/funnelInsight";
import { pct, type SkuVerdict } from "../../../lib/dataraw/productFunnel";
import type { CardSteps, CreatorSlice, VideoItem, VideoSlice } from "../../../lib/dataraw/tiktokContent";
import { DemoHead, DemoKpis, DemoLegend, DemoPage, DemoPanel, Html, type DemoKpi } from "./DemoBlocks";
import { columns, diverge, fmtM, hbars, path, type PathStep } from "./demoCharts";

// Report Tháng kể theo câu chuyện (25/12), chung hai sàn: Kết quả → Vì sao → Do kênh nào → Do sản phẩm nào → Tháng sau làm gì
// (trang cuối là HighlightsPage). Mỗi khối một hình và một câu; khối thiếu số thì tự ẩn. Chỉ nhận số đã tính (lib/report/story.ts).

interface PageProps { no: string; title: string; headline: string }
const Say: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="say">{children}</p>;
const cut = (s: string, n = 70) => clip(s, n);

// ---------- 1 · Kết quả ----------
export interface ResultMonth { label: string; total: number | null; live: number | null }
export interface ResultDay { label: string; actual: number; target: number | null }

export const ResultPage: React.FC<PageProps & { kpis: DemoKpi[]; months: ResultMonth[]; totalName: string; liveName: string; days: ResultDay[]; monthNote?: string | null }> = ({ no, title, headline, kpis, months, totalName, liveName, days, monthNote }) => {
  const shown = months.filter((m) => m.total != null || m.live != null);
  const withTotal = shown.some((m) => m.total != null);
  const top = Math.max(0, ...shown.flatMap((m) => [m.total ?? 0, m.live ?? 0]));
  const withTarget = days.filter((d) => d.target != null && d.target > 0);
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={headline} />
      <DemoKpis items={kpis} />
      {shown.length >= 2 && top > 0 && (
        <DemoPanel title={t("Các tháng gần đây", "Recent months")} sub={monthNote ?? undefined}>
          <Html html={columns(shown.map((m) => ({ l: m.label, v: withTotal ? [m.total, m.live] : [m.live] })), withTotal ? [{ color: "var(--blue)" }, { color: "var(--gold)" }] : [{ color: "var(--gold)" }], { max: top * 1.05, min: 0, fmt: fmtM })} />
          {withTotal && <DemoLegend><span><i style={{ background: "var(--blue)" }} />{totalName}</span><span><i style={{ background: "var(--gold)" }} />{liveName}</span></DemoLegend>}
        </DemoPanel>
      )}
      {withTarget.length > 0 && (
        <DemoPanel title={t("Livestream so với target theo loại ngày", "Livestream against target by day type")} sub={t("Vạch là target.", "The line marks the target.")}>
          <Html className="hb wide" html={hbars(withTarget.map((d) => ({ name: d.label, value: d.actual, mark: d.target, cls: d.actual < d.target! * 0.9 ? "red" : undefined, text: `${Math.round((d.actual / d.target!) * 100)}%<small>${fmtVndShort(d.actual)} / ${fmtVndShort(d.target!)}</small>` })))} />
        </DemoPanel>
      )}
    </DemoPage>
  );
};

// ---------- 2 · Vì sao ----------
const ChainPanel: React.FC<{ title: string; name: string; chain: WhyChain; prevLabel: string }> = ({ title, name, chain, prevLabel }) => {
  // Yếu tố gần như đứng yên (dưới 2% thanh lớn nhất) gom vào một dòng chữ, khỏi vẽ thanh "+0".
  const top = Math.max(...chain.factors.map((f) => Math.abs(f.money)));
  const still = chain.factors.filter((f) => Math.abs(f.money) < top * 0.02);
  const moved = chain.factors.filter((f) => !still.includes(f));
  return (
    <DemoPanel title={title}>
      <Say>{whySentence(name, chain, prevLabel)}</Say>
      <Html className="dv" html={diverge(moved.map((f) => ({ name: f.label, sub: `${f.prev && f.cur ? `${f.prev} → ${f.cur}, ` : ""}${signed(f.change, 0)}`, value: f.money, text: signedVnd(f.money) })))} />
      <DemoLegend><span>{still.length ? t(`Gần như không đổi: ${still.map((f) => f.label).join(", ")}. `, `Almost unchanged: ${still.map((f) => f.label).join(", ")}. `) : ""}{moved.length > 1 && t(`Các thanh cộng lại bằng ${signedVnd(chain.delta)}.`, `The bars add up to ${signedVnd(chain.delta)}.`)}</span></DemoLegend>
    </DemoPanel>
  );
};

export interface BuyerMix { newNow: number; oldNow: number; newPrev: number | null; oldPrev: number | null }
export const ReasonPage: React.FC<PageProps & { prevLabel: string; shop: { name: string; chain: WhyChain } | null; live: { name: string; chain: WhyChain } | null; buyers?: BuyerMix | null; children?: React.ReactNode }> = ({ no, title, headline, prevLabel, shop, live, buyers, children }) => {
  const withPrev = (now: number, before: number | null) => `${fmtInt(now)}${before ? ` · ${signed((now / before - 1) * 100, 0)}` : ""}`;
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={headline} />
      {shop && <ChainPanel title={t("Cả shop", "Whole shop")} {...shop} prevLabel={prevLabel} />}
      {live && <ChainPanel title="Livestream" {...live} prevLabel={prevLabel} />}
      {buyers && buyers.newNow + buyers.oldNow > 0 && (
        <DemoPanel title={t("Người mua mới và người mua lại", "New and returning buyers")}>
          <Say>{t(`${Math.round((buyers.newNow / (buyers.newNow + buyers.oldNow)) * 100)}% người mua là khách mới.`, `${Math.round((buyers.newNow / (buyers.newNow + buyers.oldNow)) * 100)}% of buyers are new.`)}</Say>
          <Html className="hb wide" html={hbars([
            { name: t("Khách mới", "New buyers"), value: buyers.newNow, mark: buyers.newPrev, text: withPrev(buyers.newNow, buyers.newPrev) },
            { name: t("Khách mua lại", "Returning buyers"), value: buyers.oldNow, mark: buyers.oldPrev, text: withPrev(buyers.oldNow, buyers.oldPrev) }
          ])} />
          {buyers.newPrev != null && <DemoLegend><span>{t(`Vạch là ${prevLabel}.`, `The line marks ${prevLabel}.`)}</span></DemoLegend>}
        </DemoPanel>
      )}
      {children}
    </DemoPage>
  );
};

// ---------- 3 · Do kênh nào ----------
/** Các bước khách đi qua, đếm người; bước đầu quy về 100. */
export interface WalkStep { name: string; cur: number; prev: number | null }
function walkSteps(steps: WalkStep[], prevLabel: string): PathStep[] {
  const [first] = steps;
  return steps.map((s, i) => {
    const before = steps[i - 1];
    const rate = before && before.cur > 0 ? (s.cur / before.cur) * 100 : null;
    const old = before?.prev && s.prev != null ? (s.prev / before.prev) * 100 : null;
    const change = rate != null && old ? (rate / old - 1) * 100 : null;
    const per100 = first.cur > 0 ? (s.cur / first.cur) * 100 : 0;
    return {
      name: s.name,
      per100: i === 0 ? "100" : fmtFixed(per100, per100 < 10 ? 1 : 0),
      count: fmtInt(s.cur),
      rate: rate != null ? `${fmtFixed(rate, 1)}%` : undefined,
      note: old != null ? `${prevLabel} ${fmtFixed(old, 1)}%` : undefined,
      weak: change != null && change < 0 && isBigChange(change)
    };
  });
}
const cardWalk = (cur: CardSteps, prev: CardSteps | null): WalkStep[] => [
  { name: t("Người xem", "Viewers"), cur: cur.viewers, prev: prev?.viewers ?? null },
  { name: t("Bấm vào", "Click"), cur: cur.clickers, prev: prev?.clickers ?? null },
  { name: t("Thêm giỏ", "Add to cart"), cur: cur.cartUsers, prev: prev?.cartUsers ?? null },
  { name: t("Mua", "Buy"), cur: cur.buyers, prev: prev?.buyers ?? null }
];

const videoRow = (v: VideoItem, max: "gmv" | "clicks") => ({
  name: cut(v.title),
  sub: [v.creator ? `@${v.creator.replace(/^@/, "")}` : "", t(`${fmtInt(v.views)} lượt xem`, `${fmtInt(v.views)} views`), max === "gmv" ? t(`${fmtInt(v.clicks)} lượt bấm`, `${fmtInt(v.clicks)} clicks`) : ""].filter(Boolean).join(" · "),
  value: v[max],
  cls: max === "clicks" ? "red" : undefined,
  text: max === "gmv" ? `${fmtVndShort(v.gmv)}<small>${fmtInt(v.orders)} ${t("đơn", "orders")}</small>` : `${fmtInt(v.clicks)} ${t("lượt bấm", "clicks")}<small>${t("0 đơn", "0 orders")}</small>`
});

/** File không phủ trọn tháng ⇒ ghi rõ khoảng ngày. */
const periodSub = (s: { periodStart: string; periodEnd: string }, always = false) => {
  const end = new Date(Number(s.periodEnd.slice(0, 4)), Number(s.periodEnd.slice(5, 7)), 0).getDate();
  const [a, b] = [Number(s.periodStart.slice(8)), Number(s.periodEnd.slice(8))];
  return !always && a === 1 && b === end ? undefined : t(`Ngày ${a} đến ${b}/${Number(s.periodEnd.slice(5, 7))}.`, `Days ${a} to ${b} of the month.`);
};

export interface ConvRow { label: string; per100: number; clicks: number }
export interface AdsStory { cost: number; roi: number | null; prevRoi: number | null; days: { label: string; roi: number; cost: number }[] }
export interface SourceProps {
  prevLabel: string;
  deltas: ChannelDelta[];
  /** Chưa có số tháng trước để so ⇒ cho xem kênh nào mang về bao nhiêu trong tháng. */
  mix?: { name: string; gmv: number }[];
  conv?: ConvRow[];
  walk?: { title: string; steps: WalkStep[]; sentence: string } | null;
  video?: VideoSlice | null;
  /** GMV cả kênh Video của tháng: file Video chỉ gồm tài khoản được chọn lúc xuất ⇒ nói rõ phần nhìn thấy. */
  videoTotal?: number | null;
  creators?: CreatorSlice | null;
  ads?: AdsStory | null;
  /** Nguồn con của kênh (Tìm kiếm, Đề xuất…) — Shopee. */
  origins?: { name: string; gmv: number; share: number }[];
  originsTitle?: string;
  children?: React.ReactNode;
}
export const SourcePage: React.FC<PageProps & SourceProps> = ({ no, title, headline, prevLabel, deltas, mix = [], conv = [], walk, video, videoTotal, creators, ads, origins = [], originsTitle, children }) => {
  const [best, worst] = [[...conv].sort((a, b) => b.per100 - a.per100)[0], [...conv].sort((a, b) => a.per100 - b.per100)[0]];
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={headline} />
      {deltas.length > 0 && (
        <DemoPanel title={t(`Mỗi kênh tăng, giảm bao nhiêu so với ${prevLabel}`, `Change by channel vs ${prevLabel}`)}>
          <Html className="dv" html={diverge(deltas.map((d) => ({ name: d.label, sub: `${fmtVndShort(d.prev)} → ${fmtVndShort(d.cur)}${d.change != null ? `, ${signed(d.change, 0)}` : ""}`, value: d.delta, text: signedVnd(d.delta) })))} />
        </DemoPanel>
      )}
      {deltas.length === 0 && mix.length > 0 && (
        <DemoPanel title={t("Mỗi kênh mang về bao nhiêu", "Sales by channel")}>
          <Html className="hb wide" html={hbars(mix.map((m) => ({ name: m.name, value: m.gmv, text: `${fmtVndShort(m.gmv)}<small>${fmtFixed((m.gmv / mix.reduce((a, x) => a + x.gmv, 0)) * 100, 0)}%</small>` })))} />
        </DemoPanel>
      )}
      {conv.length >= 2 && best && worst && worst.per100 > 0 && (
        <DemoPanel title={t("100 lượt bấm vào sản phẩm ra mấy đơn", "Orders per 100 product clicks")}>
          {best.per100 >= worst.per100 * 1.3 && <Say>{t(`Khách bấm từ ${best.label} mua gấp ${fmtFixed(best.per100 / worst.per100, 1)} lần khách bấm từ ${worst.label}.`, `Clicks from ${best.label} convert ${fmtFixed(best.per100 / worst.per100, 1)} times better than from ${worst.label}.`)}</Say>}
          <Html className="hb wide" html={hbars(conv.map((c) => ({ name: c.label, value: c.per100, cls: c === worst && best.per100 >= worst.per100 * 1.3 ? "red" : undefined, text: `${fmtFixed(c.per100, 1)} ${t("đơn", "orders")}<small>${fmtInt(c.clicks)} ${t("lượt bấm", "clicks")}</small>` })))} />
        </DemoPanel>
      )}
      {walk && walk.steps[0]?.cur > 0 && (
        <DemoPanel title={walk.title}>
          <Say>{walk.sentence}</Say>
          <Html className="pipe" html={path(walkSteps(walk.steps, prevLabel))} />
        </DemoPanel>
      )}
      {origins.length > 0 && (
        <DemoPanel title={originsTitle ?? t("Doanh số đến từ đâu", "Where sales come from")}>
          <Html className="hb wide" html={hbars(origins.map((o) => ({ name: o.name, value: o.gmv, text: `${fmtVndShort(o.gmv)}<small>${fmtFixed(o.share, 1)}%</small>` })))} />
        </DemoPanel>
      )}
      {video && (
        <DemoPanel title="Video" sub={periodSub(video)}>
          <Say>{videoSentence(video)}{videoTotal && video.gmv < videoTotal * 0.8 ? t(` Các video này là ${fmtVndShort(video.gmv)} trong ${fmtVndShort(videoTotal)} GMV của kênh Video; phần còn lại từ video của tài khoản khác.`, ` They account for ${fmtVndShort(video.gmv)} of the ${fmtVndShort(videoTotal)} Video GMV; the rest came from other accounts.`) : ""}</Say>
          {video.top.length > 0 && <Html className="hb wide" html={hbars(video.top.map((v) => videoRow(v, "gmv")))} />}
          {video.stuck.length > 0 && (
            <>
              <div className="pnh" style={{ marginTop: 18 }}>{t("Nhiều người bấm nhưng không ra đơn", "Clicked often but no order")}</div>
              <Html className="hb wide" html={hbars(video.stuck.map((v) => videoRow(v, "clicks")))} />
            </>
          )}
        </DemoPanel>
      )}
      {creators && creators.top.length > 0 && (
        <DemoPanel title="Creator" sub={periodSub(creators)}>
          <Say>{creatorSentence(creators)}</Say>
          <Html className="hb wide" html={hbars(creators.top.map((c) => ({
            name: c.name,
            sub: ([["LIVE", c.live], ["Video", c.video], ["Product card", c.card]] as const).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${fmtVndShort(v)}`).join(" · "),
            value: c.gmv,
            text: `${fmtVndShort(c.gmv)}<small>${fmtInt(c.orders)} ${t("đơn", "orders")}</small>`
          })))} />
        </DemoPanel>
      )}
      {ads && ads.cost > 0 && (
        <DemoPanel title="Ads">
          <Say>{t(`Chi ${fmtVndShort(ads.cost)}${ads.roi != null ? `, ROI ${fmtFixed(ads.roi, 1)}` : ""}${ads.prevRoi != null ? ` (${prevLabel}: ${fmtFixed(ads.prevRoi, 1)})` : ""}.`, `${fmtVndShort(ads.cost)} spent${ads.roi != null ? `, ROI ${fmtFixed(ads.roi, 1)}` : ""}${ads.prevRoi != null ? ` (${prevLabel}: ${fmtFixed(ads.prevRoi, 1)})` : ""}.`)}</Say>
          {ads.days.length > 1 && <Html className="hb wide" html={hbars(ads.days.map((d) => ({ name: d.label, value: d.roi, text: `ROI ${fmtFixed(d.roi, 1)}<small>${t("chi", "spend")} ${fmtVndShort(d.cost)}</small>` })))} />}
        </DemoPanel>
      )}
      {children}
    </DemoPage>
  );
};
export const cardWalkOf = (cur: CardSteps | null, prev: CardSteps | null, prevLabel: string): SourceProps["walk"] =>
  cur ? { title: t("Khách rời Product card ở bước nào", "Where shoppers leave the Product card"), steps: cardWalk(cur, prev), sentence: cardSentence(cur, prev, prevLabel) } : null;

// ---------- 4 · Do sản phẩm nào ----------
const deltaRows = (xs: SkuDelta[]) => xs.map((d) => ({ name: said(d.name), sub: `${fmtVndShort(d.prev)} → ${fmtVndShort(d.cur)}`, value: d.delta, text: signedVnd(d.delta) }));

export interface ItemProps {
  prevLabel: string;
  moves: { up: SkuDelta[]; down: SkuDelta[] } | null;
  /** Số tăng giảm lấy từ file sản phẩm của livestream (Shopee), không phải cả shop. */
  liveOnly?: boolean;
  /** File Sản Phẩm phủ quá mốc chốt số ⇒ ghi khoảng ngày, vì các trang khác tính tới mốc. */
  movesPeriod?: { periodStart: string; periodEnd: string } | null;
  leaks: SkuVerdict[];
  hidden: SkuVerdict[];
  words: FunnelWords;
  cartRate: number | null;
  prevOf?: (name: string) => number | null;
  /** Người trong đội xem: thêm số tiền đang hụt, tiền hoàn. */
  internal?: boolean;
  refunds?: { name: string; rate: number; amount: number }[];
  priceAlerts?: { name: string; price: number; visitors: number }[];
  /** Chỉ trình số, không khuyến nghị (quyền của brand). */
  promos?: { name: string; gmv: number; orders: number }[];
}
export const ItemPage: React.FC<PageProps & ItemProps> = ({ no, title, headline, prevLabel, moves, liveOnly = false, movesPeriod, leaks, hidden, words, cartRate, prevOf, internal = false, refunds = [], priceAlerts = [], promos = [] }) => {
  const { dropped, weak } = splitLeaks(leaks, prevOf);
  const steps = [...new Set(weak.slice(0, 5).map((v) => leakStep(v, cartRate)))];
  const verdictRows = (xs: SkuVerdict[], bad: boolean) => xs.slice(0, 5).map((v) => {
    const old = prevOf?.(v.sku.name) ?? null;
    return {
      name: said(v.sku.name),
      sub: [`${fmtInt(v.sku.clicks)} ${words.clicks}`, old != null ? `${prevLabel} ${p2(old)}` : "", bad && steps.length > 1 ? LEAK_TAG[leakStep(v, cartRate)]() : "", internal && bad ? t(`hụt khoảng ${fmtVndShort(v.gapGmv)}`, `about ${fmtVndShort(v.gapGmv)} short`) : ""].filter(Boolean).join(" · "),
      value: v.conv,
      mark: v.peerConv,
      cls: bad ? "red" : undefined,
      text: `${p2(v.conv)}<small>${t("nhóm cùng giá", "same price range")} ${p2(v.peerConv)}</small>`
    };
  });
  const markNote = t("Vạch là mức của các sản phẩm cùng tầm giá.", "The line marks items in the same price range.");
  return (
    <DemoPage>
      <DemoHead no={no} title={title} headline={headline} />
      {moves && (
        <DemoPanel title={liveOnly ? t(`Sản phẩm livestream tăng, giảm nhiều nhất so với ${prevLabel}`, `Largest livestream product moves vs ${prevLabel}`) : t(`Sản phẩm tăng, giảm nhiều nhất so với ${prevLabel}`, `Largest product moves vs ${prevLabel}`)} sub={movesPeriod ? periodSub(movesPeriod, true) : undefined}>
          <Html className="dv" html={diverge([...deltaRows(moves.up), ...deltaRows(moves.down)].filter((r, _i, all) => Math.abs(r.value) >= Math.max(...all.map((x) => Math.abs(x.value))) * 0.03))} />
        </DemoPanel>
      )}
      {dropped.length > 0 && (
        <DemoPanel title={t(`Bán tốt ở ${prevLabel}, nay rất ít đơn`, `Sold well in ${prevLabel}, now very few orders`)} sub={`${t("Thanh là", "Bar =")} ${words.conv}. ${t(`Vạch là mức ${prevLabel} của chính sản phẩm.`, `The line marks the same item in ${prevLabel}.`)}`}>
          <Html className="hb wide" html={hbars(dropped.slice(0, 5).map((v) => ({
            name: said(v.sku.name),
            sub: [`${fmtInt(v.sku.clicks)} ${words.clicks}`, internal ? `hụt khoảng ${fmtVndShort(droppedGap(v, prevOf!(v.sku.name)!))}` : ""].filter(Boolean).join(" · "),
            value: v.conv,
            mark: prevOf!(v.sku.name)!,
            cls: "red",
            text: `${p2(v.conv)}<small>${prevLabel} ${p2(prevOf!(v.sku.name))}</small>`
          })))} />
          <div style={{ marginTop: 12 }}><Say>{DROPPED_ACTION()}</Say></div>
        </DemoPanel>
      )}
      {weak.length > 0 && (
        <DemoPanel title={t("Cần sửa: nhiều người bấm, ít người mua", "To fix: many clicks, few orders")} sub={`${t("Thanh là", "Bar =")} ${words.conv}. ${markNote}`}>
          <Html className="hb wide" html={hbars(verdictRows(weak, true))} />
          <div style={{ marginTop: 12 }}>{steps.map((s) => <Say key={s}>{LEAK_ACTION[s]()}</Say>)}</div>
        </DemoPanel>
      )}
      {hidden.length > 0 && (
        <DemoPanel title={t("Cần đẩy: ai thấy cũng dễ mua, nhưng ít người thấy", "To push: converts well but few people see it")} sub={`${t("Thanh là", "Bar =")} ${words.conv}. ${markNote}`}>
          <Html className="hb wide" html={hbars(verdictRows(hidden, false))} />
        </DemoPanel>
      )}
      {internal && refunds.length > 0 && (
        <DemoPanel title="Sản phẩm bị hoàn tiền nhiều" sub="Tỷ lệ hoàn cao hơn cả shop từ 20%.">
          <Html className="hb wide" html={hbars(refunds.slice(0, 5).map((r) => ({ name: said(r.name), value: r.amount, cls: "red", text: `${fmtVndShort(r.amount)}<small>${fmtFixed(r.rate, 1)}% GMV</small>` })))} />
        </DemoPanel>
      )}
      {internal && priceAlerts.length > 0 && (
        <DemoPanel title="Shopee xếp giá kém cạnh tranh" sub="Báo brand quyết định giá.">
          <Html className="hb wide" html={hbars(priceAlerts.slice(0, 5).map((r) => ({ name: said(r.name), value: r.visitors, text: `${fmtInt(r.visitors)} khách xem<small>giá ${fmtVndShort(r.price)}</small>` })))} />
        </DemoPanel>
      )}
      {promos.length > 0 && (
        <DemoPanel title={t("Chương trình khuyến mãi bán nhiều nhất", "Best-selling promotions")} sub={t("Một đơn có thể nằm ở nhiều chương trình.", "One order can sit in several promotions.")}>
          <Html className="hb wide" html={hbars(promos.slice(0, 5).map((p) => ({ name: cut(p.name), value: p.gmv, text: `${fmtVndShort(p.gmv)}<small>${fmtInt(p.orders)} ${t("đơn", "orders")}</small>` })))} />
        </DemoPanel>
      )}
    </DemoPage>
  );
};

/** Câu lớn trang sản phẩm: mã kéo mạnh nhất, rồi mã cần sửa trước. */
export function itemHeadline(moves: ItemProps["moves"], leaks: SkuVerdict[], prevLabel: string, fallback: string, liveOnly = false, prevOf?: PrevConvOf): string {
  const down = moves?.down[0], up = moves?.up[0];
  const lead = down && (!up || Math.abs(down.delta) >= up.delta) ? down : up;
  const move = lead ? t(`${said(lead.name)} ${lead.delta > 0 ? "tăng" : "giảm"} ${fmtVndShort(Math.abs(lead.delta))} so với ${prevLabel}, đổi nhiều nhất ${liveOnly ? "trên livestream" : "trong shop"}`, `${said(lead.name)} ${lead.delta > 0 ? "up" : "down"} ${fmtVndShort(Math.abs(lead.delta))} vs ${prevLabel}, the largest move ${liveOnly ? "on livestream" : "in the shop"}`) : null;
  const { dropped } = splitLeaks(leaks, prevOf);
  const fix = dropped.length
    ? t(`${dropped.length} sản phẩm bán tốt ở ${prevLabel} nay rất ít đơn`, `${dropped.length} products sold well in ${prevLabel} but now bring very few orders`)
    : leaks.length ? t(`${leaks.length} sản phẩm nhiều người bấm mà ít người mua`, `${leaks.length} products get many clicks but few orders`) : null;
  return move || fix ? `${[move, fix].filter(Boolean).join("; ")}.` : fallback;
}
export const cartRateOf = (all: { carts: number; clicks: number } | null | undefined) => (all ? pct(all.carts, all.clicks) : null);

// ---------- 5 · Tháng sau: mức cần đạt ----------
export interface PlanRow { name: string; achieved: number | null; plan?: { hours: number; target: number; slots: number } }
export const PlanNeedPanel: React.FC<{ rows: PlanRow[]; gphName: string; monthLabel: string }> = ({ rows, gphName, monthLabel }) => {
  const xs = rows.filter((r) => r.plan && r.plan.hours > 0 && r.plan.target > 0);
  if (!xs.length) return null;
  const [target, hours] = [xs.reduce((a, r) => a + r.plan!.target, 0), xs.reduce((a, r) => a + r.plan!.hours, 0)];
  return (
    <DemoPanel title={t(`Kế hoạch livestream ${monthLabel}`, `Livestream plan for ${monthLabel}`)}>
      <Say>{t(`Target ${fmtVndShort(target)} trong ${fmtFixed(hours, 0)} giờ live, tức ${fmtVndShort(target / hours)} mỗi giờ.`, `Target ${fmtVndShort(target)} in ${fmtFixed(hours, 0)} live hours, or ${fmtVndShort(target / hours)} per hour.`)}</Say>
      <Html className="hb wide" html={hbars(xs.map((r) => {
        const need = r.plan!.target / r.plan!.hours;
        return { name: r.name, sub: t(`${r.plan!.slots} phiên, ${fmtFixed(r.plan!.hours, 0)} giờ`, `${r.plan!.slots} sessions, ${fmtFixed(r.plan!.hours, 0)} hours`), value: r.achieved ?? 0, mark: need, cls: r.achieved != null && r.achieved < need * 0.9 ? "red" : undefined, text: `${t("cần", "need")} ${fmtVndShort(need)}<small>${r.achieved != null ? `${t("tháng này", "this month")} ${fmtVndShort(r.achieved)}` : t("tháng này chưa có", "none this month")}</small>` };
      }))} />
      <DemoLegend><span>{t(`Thanh là ${gphName} tháng này, vạch là mức cần đạt.`, `Bar = ${gphName} this month, line = level needed.`)}</span></DemoLegend>
    </DemoPanel>
  );
};
