import { t } from "../displayLang";
import { fmtFixed, fmtVndShort } from "../format";
import { pct, type FunnelCounts, type FunnelSlice, type SkuVerdict } from "../dataraw/productFunnel";
import { shortSku } from "./sectionInsights";
import type { IssueItem } from "./brandHighlights";
import type { ShopeeFunnel } from "./shopeeFunnel";
import { METRIC } from "../metricGlossary";

// Câu kết luận của trang Phễu mua hàng (24/12). Chỉ so tháng khi cả hai file đều phủ đúng một tháng.

const fmtInt = (n: number) => fmtFixed(Math.round(n));
export const skuLabel = (name: string) => shortSku(name).replace(/ - /g, " ");
/** Tên trong câu văn: bỏ phần quảng cáo sau " – " ("… – Carbon Fiber T700 Thi Đấu Chuyên Nghiệp"). */
const VOLUME = /^(.*?\d+(?:[.,]\d+)?\s?(?:ml|l|g|kg))\b.*$/i;
/** … và phần sau dung tích ("Thùng 24 Chai Nước Ion Kiềm 450mL Cân Bằng…"), rồi cắt cho gọn. */
export const said = (name: string, max = 56) => {
  // "Áo … | Athletic Fit | Đen/Xám": phần cuối (màu) là chỗ duy nhất phân biệt các mã ⇒ giữ đầu và cuối.
  const parts = (name.split(" – ")[0].trim() || name).split(" | ");
  const s = skuLabel(parts.length > 2 ? `${parts[0]} | ${parts[parts.length - 1]}` : parts.join(" | ")).replace(VOLUME, "$1");
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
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
export const funnelIssue = (f: FunnelSlice | null) => issueOf(f?.leaks[0], f && pct(f.all.carts, f.all.clicks));
export const shopeeFunnelIssue = (f: ShopeeFunnel | null) => issueOf(f?.leaks[0], f?.cartRate ?? null, SHOPEE_WORDS());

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
const actionsOf = (f: { leaks: SkuVerdict[]; hidden: SkuVerdict[] }) => {
  const gap = f.leaks.reduce((a, v) => a + v.gapGmv, 0);
  const actions = [
    f.leaks.length ? `Sửa trước ${f.leaks.slice(0, 3).map((v) => said(v.sku.name)).join(", ")}${gap > 0 ? ` (cả ${f.leaks.length} sản phẩm đang hụt khoảng ${fmtVndShort(gap)} so với nhóm cùng giá)` : ""}.` : "",
    f.hidden.length ? `Đưa lên sớm và ghim lâu hơn: ${f.hidden.slice(0, 3).map((v) => said(v.sku.name)).join(", ")}.` : ""
  ].filter(Boolean);
  return actions.join(" ");
};
export const funnelAnswer = (f: FunnelSlice) => ({ answer: `${funnelHeadline(f)}.`, action: actionsOf(f) });
export const shopeeFunnelAnswer = (f: ShopeeFunnel) => ({
  answer: `${shopeeFunnelHeadline(f)}.`,
  action: [actionsOf(f), f.priceAlerts.length ? `Báo brand ${f.priceAlerts.length} sản phẩm Shopee xếp giá kém cạnh tranh, đầu tiên là ${said(f.priceAlerts[0].name)}.` : ""].filter(Boolean).join(" ")
});
