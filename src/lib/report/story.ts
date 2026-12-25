import { isBigChange } from "./changeThreshold";
import { fmtFixed, fmtVndShort } from "../format";
import { t } from "../displayLang";
import { logShareBreakdown, signed } from "./monthlyReportInsights";
import type { SkuRankSlice } from "../dataraw/monthlyProductSlice";
import type { CardSteps, CreatorSlice, VideoSlice } from "../dataraw/tiktokContent";
import type { IssueItem } from "./brandHighlights";

// Report Tháng kể theo câu chuyện (25/12, user chọn): kết quả → vì sao → do kênh nào → do sản phẩm nào → tháng sau làm gì.
// File này đổi số thành "tăng/giảm bao nhiêu TIỀN do đâu". Hàm thuần, chung hai sàn; không cộng số giữa hai sàn.

/** Một mắt xích của GMV: từ bao nhiêu thành bao nhiêu, và góp bao nhiêu tiền vào mức tăng/giảm. */
export interface WhyFactor { key: string; label: string; prev: string; cur: string; change: number; money: number }
export interface WhyChain { from: number; to: number; delta: number; factors: WhyFactor[] }

export interface FactorInput { key: string; label: string; prev: number | null | undefined; cur: number | null | undefined; fmt: (v: number) => string }

/** GMV = tích các yếu tố ⇒ chia mức đổi theo log, các phần cộng đúng bằng mức đổi. Thiếu một yếu tố thì không tách. */
export function whyChain(from: number | null | undefined, to: number | null | undefined, factors: FactorInput[]): WhyChain | null {
  const b = logShareBreakdown(from ?? 0, to ?? 0, factors.map((f) => [f.key, f.prev ?? 0, f.cur ?? 0]));
  if (!b) return null;
  return { from: b.from, to: b.to, delta: b.delta, factors: b.parts.map((p, i) => ({ key: p.key, label: factors[i].label, prev: factors[i].fmt(factors[i].prev!), cur: factors[i].fmt(factors[i].cur!), change: p.change, money: p.value })) };
}

/** Yếu tố kéo mạnh nhất cùng chiều với kết quả, và yếu tố bù lại mạnh nhất (từ 1/4 yếu tố chính mới nhắc). */
export function leadFactors(c: WhyChain): { lead: WhyFactor | null; offset: WhyFactor | null } {
  const same = c.factors.filter((f) => f.money > 0 === c.delta > 0).sort((a, b) => Math.abs(b.money) - Math.abs(a.money));
  const other = c.factors.filter((f) => f.money > 0 !== c.delta > 0).sort((a, b) => Math.abs(b.money) - Math.abs(a.money));
  const lead = same[0] ?? null;
  return { lead, offset: lead && other[0] && Math.abs(other[0].money) >= Math.abs(lead.money) / 4 ? other[0] : null };
}

export const signedVnd = (v: number) => `${v >= 0 ? "+" : "−"}${fmtVndShort(Math.abs(v))}`;

/** "Total GMV giảm 500M so với T10. Kéo xuống nhiều nhất: lượt khách −24%, mất 620M; giá trị đơn bù lại 90M." */
export function whySentence(name: string, c: WhyChain, prevLabel: string): string {
  const pct = (c.to / c.from - 1) * 100;
  const { lead, offset } = leadFactors(c);
  const up = c.delta > 0;
  const head = isBigChange(pct)
    ? t(`${name} ${up ? "tăng" : "giảm"} ${fmtVndShort(Math.abs(c.delta))} (${signed(pct, 0)}) so với ${prevLabel}`, `${name} ${up ? "up" : "down"} ${fmtVndShort(Math.abs(c.delta))} (${signed(pct, 0)}) vs ${prevLabel}`)
    : t(`${name} gần như ngang ${prevLabel} (${signed(pct, 0)})`, `${name} about level with ${prevLabel} (${signed(pct, 0)})`);
  if (!lead) return `${head}.`;
  const main = t(`${lead.label} ${signed(lead.change, 0)}, ${up ? "thêm" : "mất"} ${fmtVndShort(Math.abs(lead.money))}`, `${lead.label} ${signed(lead.change, 0)}, ${up ? "adding" : "costing"} ${fmtVndShort(Math.abs(lead.money))}`);
  const back = offset ? t(`; ${offset.label} ${signed(offset.change, 0)}, ${up ? "kéo lại" : "bù lại"} ${fmtVndShort(Math.abs(offset.money))}`, `; ${offset.label} ${signed(offset.change, 0)}, ${up ? "taking back" : "offsetting"} ${fmtVndShort(Math.abs(offset.money))}`) : "";
  return `${head}. ${t("Lý do lớn nhất", "Main reason")}: ${main}${back}.`;
}

/** Câu lớn đầu trang: kết quả và lý do lớn nhất. */
export function whyHeadline(name: string, c: WhyChain): string {
  const { lead } = leadFactors(c);
  const up = c.delta > 0;
  const head = t(`${name} ${up ? "tăng" : "giảm"} ${fmtVndShort(Math.abs(c.delta))}`, `${name} ${up ? "up" : "down"} ${fmtVndShort(Math.abs(c.delta))}`);
  return lead ? t(`${head}, lý do lớn nhất là ${lead.label} ${signed(lead.change, 0)}`, `${head}, mainly from ${lead.label} ${signed(lead.change, 0)}`) : head;
}

// ---------- kênh ----------
export interface ChannelDelta { key: string; label: string; prev: number; cur: number; delta: number; change: number | null }

/** Kênh thiếu số ở một trong hai tháng thì bỏ: không biết thì không tính là 0. Còn một kênh thì không có gì để so. */
export function channelDeltas(rows: { key: string; label: string; prev: number | null | undefined; cur: number | null | undefined }[]): ChannelDelta[] {
  const out = rows
    .flatMap((r) => (r.prev == null || r.cur == null || (r.prev <= 0 && r.cur <= 0) ? [] : [{ key: r.key, label: r.label, prev: r.prev, cur: r.cur, delta: r.cur - r.prev, change: r.prev > 0 ? (r.cur / r.prev - 1) * 100 : null }]))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return out.length >= 2 ? out : [];
}

export function channelSentence(rows: ChannelDelta[], prevLabel: string): string | null {
  if (!rows.length) return null;
  const total = rows.reduce((a, r) => a + r.delta, 0);
  const lead = rows.find((r) => r.delta > 0 === total > 0) ?? rows[0];
  const other = rows.find((r) => r !== lead && r.delta > 0 !== lead.delta > 0 && Math.abs(r.delta) >= Math.abs(lead.delta) / 4);
  const say = (r: ChannelDelta) => t(`${r.label} ${r.delta >= 0 ? "tăng" : "giảm"} ${fmtVndShort(Math.abs(r.delta))}${r.change != null ? ` (${signed(r.change, 0)})` : ""}`, `${r.label} ${r.delta >= 0 ? "up" : "down"} ${fmtVndShort(Math.abs(r.delta))}${r.change != null ? ` (${signed(r.change, 0)})` : ""}`);
  return t(`${say(lead)}, đổi nhiều nhất so với ${prevLabel}${other ? `; ${say(other)}` : ""}.`, `${say(lead)}, the largest move vs ${prevLabel}${other ? `; ${say(other)}` : ""}.`);
}

/** Chưa có tháng trước để so: kênh nào mang về nhiều nhất. */
export function mixSentence(mix: { name: string; gmv: number }[]): string | null {
  const total = mix.reduce((a, m) => a + m.gmv, 0);
  const top = [...mix].sort((a, b) => b.gmv - a.gmv)[0];
  return top && total > 0 ? t(`${top.name} mang về nhiều nhất: ${fmtVndShort(top.gmv)}, ${Math.round((top.gmv / total) * 100)}% doanh số.`, `${top.name} brings the most: ${fmtVndShort(top.gmv)}, ${Math.round((top.gmv / total) * 100)}% of sales.`) : null;
}

// ---------- sản phẩm ----------
export interface SkuDelta { name: string; prev: number; cur: number; delta: number; change: number | null }

const days = (s: SkuRankSlice) => (s.periodStart && s.periodEnd ? Math.round((Date.parse(s.periodEnd) - Date.parse(s.periodStart)) / 86400000) + 1 : null);

/**
 * Sản phẩm góp nhiều nhất vào tăng/giảm. Danh sách mỗi tháng chỉ giữ N mã đầu ⇒ mã vắng mặt chỉ tính là 0 khi danh sách đã đủ mọi mã
 * có bán, còn lại bỏ qua. File phủ nhiều tháng thì không so; hai file khác số ngày thì quy tháng trước về cùng số ngày.
 */
export function skuDeltas(cur: SkuRankSlice | null | undefined, prev: SkuRankSlice | null | undefined, limit = 5): { up: SkuDelta[]; down: SkuDelta[] } | null {
  if (!cur?.hasAnyBatch || !prev?.hasAnyBatch || cur.spansBeyondMonth || prev.spansBeyondMonth || !cur.items.length || !prev.items.length) return null;
  const [dc, dp] = [days(cur), days(prev)];
  const scale = dc && dp && dc !== dp ? dc / dp : 1;
  const full = (s: SkuRankSlice) => s.sellingSkus <= s.items.length;
  const now = new Map(cur.items.map((r) => [r.name, r.gmv])), before = new Map(prev.items.map((r) => [r.name, r.gmv * scale]));
  const out: SkuDelta[] = [];
  for (const name of new Set([...now.keys(), ...before.keys()])) {
    const c = now.get(name) ?? (full(cur) ? 0 : null), p = before.get(name) ?? (full(prev) ? 0 : null);
    if (c == null || p == null) continue;
    out.push({ name, prev: p, cur: c, delta: c - p, change: p > 0 ? (c / p - 1) * 100 : null });
  }
  const pick = (xs: SkuDelta[]) => xs.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, limit);
  const res = { up: pick(out.filter((x) => x.delta > 0)), down: pick(out.filter((x) => x.delta < 0)) };
  return res.up.length || res.down.length ? res : null;
}

// ---------- video, creator, Product card ----------
const int = (n: number) => fmtFixed(Math.round(n));

export function videoSentence(v: VideoSlice): string {
  const share = v.top3Share != null && v.selling > 3 ? t(`; 3 video đầu chiếm ${Math.round(v.top3Share)}% GMV`, `; the top 3 bring ${Math.round(v.top3Share)}% of GMV`) : "";
  return v.selling === 0
    ? t(`${int(v.videos)} video, chưa video nào ra đơn.`, `${int(v.videos)} videos, none brought an order.`)
    : t(`${int(v.videos)} video, ${int(v.selling)} video ra đơn${share}.`, `${int(v.videos)} videos, ${int(v.selling)} brought orders${share}.`);
}

export function creatorSentence(c: CreatorSlice): string {
  const share = c.top3Share != null && c.selling > 3 ? t(`; 3 creator đầu chiếm ${Math.round(c.top3Share)}% GMV`, `; the top 3 bring ${Math.round(c.top3Share)}% of GMV`) : "";
  return t(`${int(c.creators)} creator có gắn sản phẩm, ${int(c.selling)} creator ra đơn${share}.`, `${int(c.creators)} creators featured products, ${int(c.selling)} brought orders${share}.`);
}

/** Bước rơi nhiều nhất so với tháng trước; không có tháng trước thì chỉ đọc tỷ lệ cả đường. */
export function cardSentence(cur: CardSteps, prev: CardSteps | null, prevLabel: string): string {
  const per100 = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
  const base = t(
    `100 người xem Product card: ${fmtFixed(per100(cur.clickers, cur.viewers), 1)} người bấm, ${fmtFixed(per100(cur.buyers, cur.viewers), 2)} người mua`,
    `Of 100 Product card viewers: ${fmtFixed(per100(cur.clickers, cur.viewers), 1)} click, ${fmtFixed(per100(cur.buyers, cur.viewers), 2)} buy`
  );
  if (!prev || prev.viewers <= 0) return `${base}.`;
  const steps = [
    { label: t("xem rồi bấm", "view to click"), a: per100(prev.clickers, prev.viewers), b: per100(cur.clickers, cur.viewers) },
    { label: t("bấm rồi thêm giỏ", "click to cart"), a: per100(prev.cartUsers, prev.clickers), b: per100(cur.cartUsers, cur.clickers) },
    { label: t("thêm giỏ rồi mua", "cart to purchase"), a: per100(prev.buyers, prev.cartUsers), b: per100(cur.buyers, cur.cartUsers) }
  ].filter((s) => s.a > 0).map((s) => ({ ...s, change: (s.b / s.a - 1) * 100 })).sort((a, b) => a.change - b.change);
  const worst = steps[0];
  return worst && worst.change < 0 && isBigChange(worst.change)
    ? `${base}. ${t(`Bước yếu đi nhiều nhất so với ${prevLabel}: ${worst.label}, ${signed(worst.change, 0)}`, `Weakest step vs ${prevLabel}: ${worst.label}, ${signed(worst.change, 0)}`)}.`
    : `${base}.`;
}

/** Video nhiều người bấm mà không ra đơn ⇒ một việc cho tháng sau. Tiền = số đơn đáng ra có theo tỷ lệ chung × giá trị đơn. */
export function videoIssue(v: VideoSlice | null | undefined): (IssueItem & { impact: number }) | null {
  if (!v?.stuck.length || v.clicks <= 0 || v.orders <= 0) return null;
  const clicks = v.stuck.reduce((a, x) => a + x.clicks, 0);
  return {
    impact: ((clicks * v.orders) / v.clicks) * (v.gmv / v.orders),
    text: t(`${v.stuck.length} video có ${int(clicks)} lượt bấm vào sản phẩm nhưng không ra đơn.`, `${v.stuck.length} videos drew ${int(clicks)} product clicks but no order.`),
    fix: t("Kiểm sản phẩm gắn trong video có đúng món đang quay và còn hàng không.", "Check that the linked product matches the video and is in stock."),
    owner: "YFB + Brand",
    goal: t(`${fmtFixed((v.orders / v.clicks) * 100, 1)} đơn trên 100 lượt bấm, bằng mức chung của video`, `${fmtFixed((v.orders / v.clicks) * 100, 1)} orders per 100 clicks, the average across videos`)
  };
}
