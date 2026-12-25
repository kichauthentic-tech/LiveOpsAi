import { t } from "../displayLang";
import { fmtFixed, fmtVndShort } from "../format";
import { pct, type FunnelCounts, type FunnelSlice, type SkuVerdict } from "../dataraw/productFunnel";
import { shortSku } from "./sectionInsights";
import type { IssueItem } from "./brandHighlights";
import type { ShopeeFunnel } from "./shopeeFunnel";
import { METRIC } from "../metricGlossary";

// Câu kết luận của trang Phễu mua hàng (24/12). Chỉ so tháng khi cả hai file đều phủ đúng một tháng.

const fmtInt = (n: number) => fmtFixed(Math.round(n));
/** Cắt ở ranh giới chữ, không cắt giữa chữ. */
export const clip = (s: string, max: number) => {
  if (s.length <= max) return s;
  const head = s.slice(0, max - 1), at = head.lastIndexOf(" ");
  return `${(at > max * 0.6 ? head.slice(0, at) : head).replace(/[\s,|(/–-]+$/, "")}…`;
};
export const skuLabel = (name: string) => shortSku(name).replace(/ - /g, " ");
/** Tên trong câu văn: bỏ phần quảng cáo sau " – " ("… – Carbon Fiber T700 Thi Đấu Chuyên Nghiệp"). */
const VOLUME = /^(.*?\d+(?:[.,]\d+)?\s?(?:ml|l|g|kg))\b.*$/i;
/** … và phần sau dung tích ("Thùng 24 Chai Nước Ion Kiềm 450mL Cân Bằng…"), rồi cắt cho gọn. */
export const said = (name: string, max = 56) => {
  // "Áo … | Athletic Fit | Đen/Xám": phần cuối (màu) là chỗ duy nhất phân biệt các mã ⇒ giữ đầu và cuối.
  const parts = (name.split(" – ")[0].trim() || name).split(" | ");
  const s = skuLabel(parts.length > 2 ? `${parts[0]} | ${parts[parts.length - 1]}` : parts.join(" | ")).replace(VOLUME, "$1");
  // Tên dài thì cắt phần đầu, giữ nguyên màu: cắt đuôi là hai màu gần giống nhau đọc thành một.
  const at = s.lastIndexOf(" | "), tail = at > 0 ? s.slice(at) : "";
  return s.length > max && tail && tail.length <= max * 0.6 ? `${clip(s.slice(0, at), max - tail.length)}${tail}` : clip(s, max);
};
export const p2 = (v: number | null) => (v == null ? "—" : `${fmtFixed(v, 2)}%`);

/** Tháng trước chỉ dùng để so khi file của cả hai tháng nằm gọn trong tháng. */
export const comparablePrev = (cur: FunnelSlice | null, prev: FunnelSlice | null) => (cur && prev && !cur.spansBeyondMonth && !prev.spansBeyondMonth ? prev : null);

/** Tỷ lệ mua của một sản phẩm ở tháng trước; ít lượt bấm quá thì coi như không có. */
export function prevConv(prev: FunnelSlice | null, name: string): number | null {
  const x = prev?.clicked[name];
  return x && x[0] >= 100 ? pct(x[1], x[0]) : null;
}

const rate = (c: FunnelCounts) => pct(c.orders, c.clicks);

/** Câu lớn đầu trang: thẻ sản phẩm chiếm phần lớn lượt xem mà bán ít thì nói trước; không thì nói sản phẩm hụt nhiều nhất. */
export function funnelHeadline(f: FunnelSlice): string {
  const [card, content] = [rate(f.card), rate(f.content)];
  const share = pct(f.card.impressions, f.all.impressions) ?? 0;
  if (card != null && content != null && share >= 25 && card < content / 2)
    return t(
      `Product card chiếm ${Math.round(share)}% lượt hiển thị nhưng 100 lượt bấm chỉ ra ${fmtFixed(card, 1)} đơn; livestream và video ra ${fmtFixed(content, 1)} đơn`,
      `Product cards take ${Math.round(share)}% of impressions but 100 clicks bring only ${fmtFixed(card, 1)} orders, against ${fmtFixed(content, 1)} from livestream and video`
    );
  const top = f.leaks[0];
  if (top) return leakLine(top);
  return t(`100 lượt bấm vào sản phẩm ra ${fmtFixed(rate(f.all) ?? 0, 1)} đơn`, `100 product clicks bring ${fmtFixed(rate(f.all) ?? 0, 1)} orders`);
}

/** Tên bước theo sàn: TikTok đếm lượt bấm và CTOR; Shopee đếm khách xem và tỷ lệ khách mua. */
export interface FunnelWords { clicks: string; conv: string }
export const TIKTOK_WORDS = (): FunnelWords => ({ clicks: t("lượt bấm", "clicks"), conv: METRIC.ctor });
export const SHOPEE_WORDS = (): FunnelWords => ({ clicks: t("khách xem", "viewers"), conv: t("tỷ lệ chuyển đổi", "conversion rate") });

const leakLine = (v: SkuVerdict, w: FunnelWords = TIKTOK_WORDS()) =>
  t(
    `${said(v.sku.name)}: ${fmtInt(v.sku.clicks)} ${w.clicks}, ${w.conv} ${p2(v.conv)}; sản phẩm cùng tầm giá đạt ${p2(v.peerConv)}`,
    `${said(v.sku.name)}: ${fmtInt(v.sku.clicks)} ${w.clicks}, ${w.conv} ${p2(v.conv)}; items in the same price range reach ${p2(v.peerConv)}`
  );

/**
 * Khách rơi ở bước nào: thêm giỏ thấp ⇒ trang sản phẩm chưa thuyết phục; thêm giỏ ngang nhóm mà mua thấp ⇒ vướng ở bước đặt hàng.
 * Chỉ nói việc YFB làm hoặc điều brand cần kiểm, không khuyên giá/voucher (quyền của brand).
 */
export function leakStep(v: SkuVerdict, shopCartRate: number | null): "page" | "checkout" {
  const own = pct(v.sku.carts, v.sku.clicks);
  return own != null && shopCartRate != null && own >= shopCartRate ? "checkout" : "page";
}
export const LEAK_ACTION = {
  page: () => t("Xem rồi thoát: rà ảnh, bảng size, mô tả; phiên live nói kỹ hơn về sản phẩm.", "Shoppers leave the page: review images, size chart and description; explain the item more in sessions."),
  checkout: () => t("Có thêm giỏ nhưng không đặt: kiểm size/màu còn hàng, phí giao; nhắc giỏ hàng trong phiên.", "Added to cart but not ordered: check sizes in stock and shipping fee; remind carts in sessions.")
};

/** Dòng đưa vào trang Nổi bật và vấn đề. */
const issueOf = (v: SkuVerdict | undefined, cartRate: number | null, w?: FunnelWords): (IssueItem & { impact: number }) | null =>
  v ? { impact: v.gapGmv, text: `${leakLine(v, w)}.`, fix: LEAK_ACTION[leakStep(v, cartRate)](), owner: "YFB + Brand", goal: t(`${w ? w.conv : METRIC.ctor} lên ${p2(v.peerConv)}, bằng nhóm cùng giá`, `${w ? w.conv : METRIC.ctor} up to ${p2(v.peerConv)}, level with the same price range`) } : null;
export const LEAK_TAG = { page: () => t("xem rồi thoát", "leaves the page"), checkout: () => t("thêm giỏ, không đặt", "adds to cart, no order") };

export type PrevConvOf = (name: string) => number | null;
/**
 * Tháng trước chốt ngang nhóm cùng giá, tháng này còn chưa tới một phần ba ⇒ không phải do ảnh hay mô tả (vẫn trang đó mà),
 * nhiều khả năng hết hàng, hết size hoặc sản phẩm bị ẩn. App không có tồn kho nên việc là "kiểm", không khẳng định.
 */
export const isDropped = (v: SkuVerdict, old: number | null | undefined) => old != null && old >= v.peerConv * 0.7 && v.conv <= old / 3;
export function splitLeaks(leaks: SkuVerdict[], prevOf?: PrevConvOf): { dropped: SkuVerdict[]; weak: SkuVerdict[] } {
  const hit = (v: SkuVerdict) => isDropped(v, prevOf?.(v.sku.name));
  return { dropped: leaks.filter(hit), weak: leaks.filter((v) => !hit(v)) };
}
/** Hụt so với chính nó ở tháng trước: cùng số lượt bấm, nếu còn chốt như tháng trước. */
export const droppedGap = (v: SkuVerdict, old: number) => Math.max(0, (old / 100) * v.sku.clicks - v.sku.orders) * (v.sku.gmv / v.sku.orders);
export const DROPPED_ACTION = () => t("Kiểm tồn kho, size; hết hàng thì gỡ khỏi giỏ live.", "Check stock and sizes; take sold-out items off the live cart.");

const droppedOf = (leaks: SkuVerdict[], prevOf: PrevConvOf | undefined, prevLabel: string, w: FunnelWords): (IssueItem & { impact: number }) | null => {
  const gapOf = (v: SkuVerdict) => droppedGap(v, prevOf!(v.sku.name)!);
  const xs = splitLeaks(leaks, prevOf).dropped.sort((a, b) => gapOf(b) - gapOf(a));
  if (!xs.length) return null;
  const olds = xs.map((v) => prevOf!(v.sku.name)!);
  const first = `${said(xs[0].sku.name)} (${w.conv} ${p2(olds[0])} → ${p2(xs[0].conv)})`;
  const low = p2(Math.min(...olds));
  return {
    impact: xs.reduce((a, v, k) => a + droppedGap(v, olds[k]), 0),
    text: xs.length === 1
      ? t(`Bán tốt ở ${prevLabel}, nay rất ít đơn: ${first}.`, `Sold well in ${prevLabel}, now very few orders: ${first}.`)
      : t(`${xs.length} sản phẩm bán tốt ở ${prevLabel}, nay rất ít đơn, đầu tiên là ${first}.`, `${xs.length} products sold well in ${prevLabel} but now bring very few orders, first ${first}.`),
    fix: DROPPED_ACTION(),
    owner: "YFB + Brand",
    goal: xs.length === 1 ? t(`${w.conv} về lại ${low}`, `${w.conv} back to ${low}`) : t(`Cả ${xs.length} sản phẩm về lại ${w.conv} từ ${low}`, `All ${xs.length} back to ${w.conv} of ${low} or more`)
  };
};
export const funnelIssue = (f: FunnelSlice | null, prevOf?: PrevConvOf) => issueOf(f ? splitLeaks(f.leaks, prevOf).weak[0] : undefined, f && pct(f.all.carts, f.all.clicks));
export const shopeeFunnelIssue = (f: ShopeeFunnel | null, prevOf?: PrevConvOf) => issueOf(f ? splitLeaks(f.leaks, prevOf).weak[0] : undefined, f?.cartRate ?? null, SHOPEE_WORDS());
export const droppedIssue = (f: FunnelSlice | null, prevOf: PrevConvOf, prevLabel: string) => droppedOf(f?.leaks ?? [], prevOf, prevLabel, TIKTOK_WORDS());
export const shopeeDroppedIssue = (f: ShopeeFunnel | null, prevOf: PrevConvOf, prevLabel: string) => droppedOf(f?.leaks ?? [], prevOf, prevLabel, SHOPEE_WORDS());

/** Sản phẩm dễ mua mà ít người thấy ⇒ một việc: cho nhiều người thấy hơn. Số cần đạt: thêm một nửa lượt bấm, giữ tỷ lệ mua. */
const pushOf = (v: SkuVerdict | undefined, w: FunnelWords): (IssueItem & { impact: number }) | null =>
  v ? {
    impact: v.sku.gmv / 2,
    text: t(`${said(v.sku.name)}: ${w.conv} ${p2(v.conv)}, cao hơn nhóm cùng giá (${p2(v.peerConv)}) nhưng mới có ${fmtInt(v.sku.clicks)} ${w.clicks}.`, `${said(v.sku.name)}: ${w.conv} ${p2(v.conv)}, above the same price range (${p2(v.peerConv)}) but only ${fmtInt(v.sku.clicks)} ${w.clicks}.`),
    fix: t("Ghim lâu hơn trong phiên live và làm thêm video cho sản phẩm này.", "Pin it longer in sessions and make more videos for it."),
    owner: "YFB",
    goal: t(`${fmtInt(v.sku.clicks * 1.5)} ${w.clicks}, giữ ${w.conv} từ ${p2(v.peerConv)}`, `${fmtInt(v.sku.clicks * 1.5)} ${w.clicks}, ${w.conv} kept above ${p2(v.peerConv)}`)
  } : null;
export const pushIssue = (f: FunnelSlice | null) => pushOf(f?.hidden[0], TIKTOK_WORDS());
export const shopeePushIssue = (f: ShopeeFunnel | null) => pushOf(f?.hidden[0], SHOPEE_WORDS());

/** Câu lớn trang Phễu của report Shopee: khách rơi nhiều nhất ở đâu. */
export function shopeeFunnelHeadline(f: ShopeeFunnel): string {
  const s = f.steps;
  const cart = s && pct(s.cartVisitors, s.visitors), buy = s && pct(s.buyers, s.visitors);
  if (cart != null && buy != null)
    return t(
      `100 khách xem sản phẩm: ${fmtFixed(cart, 0)} khách thêm giỏ, ${fmtFixed(buy, 1)} khách đặt mua`,
      `Of 100 product viewers: ${fmtFixed(cart, 0)} add to cart, ${fmtFixed(buy, 1)} place an order`
    );
  const v = f.leaks[0];
  if (v) return leakLine(v, SHOPEE_WORDS());
  const tr = f.traffic;
  return tr ? t(`${fmtInt(tr.visitors)} khách vào shop, ${Math.round(pct(tr.newVisitors, tr.visitors) ?? 0)}% là khách mới`, `${fmtInt(tr.visitors)} shop visitors, ${Math.round(pct(tr.newVisitors, tr.visitors) ?? 0)}% new`) : t("Khách xem và mua sản phẩm", "How shoppers view and buy");
}

/** Kết luận + việc cho màn Phân tích. */
const actionsOf = (f: { leaks: SkuVerdict[]; hidden: SkuVerdict[] }, prevOf?: PrevConvOf) => {
  const gap = f.leaks.reduce((a, v) => a + v.gapGmv, 0);
  const { dropped, weak } = splitLeaks(f.leaks, prevOf);
  const names = (xs: SkuVerdict[]) => xs.slice(0, 3).map((v) => said(v.sku.name)).join(", ");
  const actions = [
    dropped.length ? `Nay rất ít đơn, kiểm tồn kho và size trước: ${names(dropped)}.` : "",
    weak.length ? `Sửa trang sản phẩm: ${names(weak)}.` : "",
    gap > 0 ? `Cả ${f.leaks.length} hụt khoảng ${fmtVndShort(gap)} so với nhóm cùng giá.` : "",
    f.hidden.length ? `Đưa lên sớm và ghim lâu hơn: ${names(f.hidden)}.` : ""
  ].filter(Boolean);
  return actions.join(" ");
};
export const funnelAnswer = (f: FunnelSlice, prevOf?: PrevConvOf) => ({ answer: `${funnelHeadline(f)}.`, action: actionsOf(f, prevOf) });
export const shopeeFunnelAnswer = (f: ShopeeFunnel, prevOf?: PrevConvOf) => ({
  answer: `${shopeeFunnelHeadline(f)}.`,
  action: [actionsOf(f, prevOf), f.priceAlerts.length ? `Báo brand ${f.priceAlerts.length} sản phẩm Shopee xếp giá kém cạnh tranh, đầu tiên là ${said(f.priceAlerts[0].name)}.` : ""].filter(Boolean).join(" ")
});
