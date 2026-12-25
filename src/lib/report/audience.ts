import { t } from "../displayLang";
import { fmtFixed } from "../format";
import type { IssueItem } from "./brandHighlights";

// Khách của shop Shopee đang ở bước nào, so với mức đối thủ (25/12). Nguồn: Phân Tích Bán Hàng → tab Người dùng.
// Màn đó KHÔNG có nút tải ⇒ ops nhập tay 10 số mỗi tháng, lưu ở section_notes của report (khoá AUDIENCE_KEY).

export const AUDIENCE_KEY = "shopee_audience";
export const AUDIENCE_STAGES = ["potential", "reach", "view", "buy", "repeat"] as const;
export type AudienceStage = (typeof AUDIENCE_STAGES)[number];
/** Mỗi bước: [số khách của shop, mức tham chiếu của đối thủ]. */
export type Audience = Record<AudienceStage, [number, number]>;

/** Nhãn đúng như màn Shopee, để ops dò số khi nhập. */
export const AUDIENCE_SHOPEE_LABEL: Record<AudienceStage, string> = { potential: "Tiềm năng", reach: "Tiếp cận", view: "Xem shop", buy: "Thao Tác", repeat: "Mua lại" };
export const audienceLabel = (s: AudienceStage): string =>
  ({ potential: t("Tiềm năng", "Potential"), reach: t("Tiếp cận", "Reached"), view: t("Xem shop", "Viewed the shop"), buy: t("Đã mua 1 đơn", "Bought once"), repeat: t("Mua lại", "Bought again") })[s];

/** "Thao Tác" = có đúng 1 đơn, "Mua lại" = trên 1 đơn, cả hai trong 1 năm gần nhất (chú thích trên màn Shopee, đọc 25/12). */
export const encodeAudience = (a: Audience): string => JSON.stringify(a);
export function decodeAudience(text: string | null | undefined): Audience | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    const ok = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0) && v[1] > 0;
    return raw && AUDIENCE_STAGES.every((s) => ok(raw[s])) ? (Object.fromEntries(AUDIENCE_STAGES.map((s) => [s, raw[s]])) as Audience) : null;
  } catch {
    return null;
  }
}
/** "3.837.099" / "3,837,099" → 3837099. Trống hoặc có chữ ⇒ null. */
export const parseCount = (v: string): number | null => (/^\d[\d.,\s]*$/.test(v.trim()) ? Number(v.replace(/\D/g, "")) : null);

/** Shop bằng bao nhiêu % mức đối thủ ở một bước. */
export const vsPeer = (a: Audience, s: AudienceStage) => (a[s][0] / a[s][1]) * 100;
const pctOf = (v: number) => `${fmtFixed(v, v < 10 ? 1 : 0)}%`;
export const peerText = pctOf;

/**
 * Bước hụt nhất: chỗ tỷ lệ so với đối thủ tụt mạnh nhất so với bước liền trước. Chỉ báo khi tụt từ một nửa trở lên VÀ bước đó
 * đang dưới 80% mức đối thủ (tụt từ 300% xuống 120% vẫn là đang hơn đối thủ).
 */
export function weakStep(a: Audience): { from: AudienceStage; to: AudienceStage } | null {
  let best: { from: AudienceStage; to: AudienceStage; drop: number } | null = null;
  for (let i = 1; i < AUDIENCE_STAGES.length; i++) {
    const [from, to] = [AUDIENCE_STAGES[i - 1], AUDIENCE_STAGES[i]];
    const [x, y] = [vsPeer(a, from), vsPeer(a, to)];
    if (x <= 0 || y >= 80) continue;
    const drop = y / x;
    if (drop <= 0.5 && (!best || drop < best.drop)) best = { from, to, drop };
  }
  return best && { from: best.from, to: best.to };
}

export function audienceSentence(a: Audience): string {
  const w = weakStep(a);
  if (!w) return t("Không bước nào hụt hẳn so với đối thủ.", "No step falls clearly behind competitors.");
  const [x, y] = [pctOf(vsPeer(a, w.from)), pctOf(vsPeer(a, w.to))];
  return t(
    `Nhóm "${audienceLabel(w.from)}" bằng ${x} mức đối thủ, nhưng nhóm "${audienceLabel(w.to)}" chỉ bằng ${y}.`,
    `"${audienceLabel(w.from)}" is at ${x} of the competitor level, but "${audienceLabel(w.to)}" only at ${y}.`
  );
}

/** Việc YFB làm ở từng bước — không nhắc giá, voucher (quyền của brand). */
const STEP_FIX: Record<Exclude<AudienceStage, "potential">, { fix: () => string; owner: string }> = {
  reach: { owner: "YFB", fix: () => t("Tăng số người biết tới shop: thêm video ngắn và giờ live ở khung đông khách.", "Reach more people: more short videos and sessions in busy hours.") },
  view: { owner: "YFB", fix: () => t("Làm lại ảnh bìa và tên sản phẩm để người đã thấy bấm vào shop.", "Rework cover images and product names so people who see them open the shop.") },
  buy: { owner: "YFB + Brand", fix: () => t("Phiên live trả lời kỹ các câu khách hỏi trước khi mua; rà ảnh, mô tả của sản phẩm bán chính.", "Answer pre-purchase questions in sessions; review images and descriptions of the main products.") },
  repeat: { owner: "YFB + Brand", fix: () => t("Nhắn khách đã mua khi có phiên live và sản phẩm mới.", "Message past buyers about sessions and new products.") }
};

/** Mức nâng đặt cho tháng sau. Nâng một bước thêm 10% thì số người mua cũng thêm khoảng 10% ⇒ tiền ảnh hưởng = 10% doanh số tháng. */
const LIFT = 0.1;
export function audienceIssue(a: Audience | null, monthSales: number): (IssueItem & { impact: number }) | null {
  const w = a && weakStep(a);
  if (!a || !w || w.to === "potential") return null;
  const n = a[w.to][0];
  const next = Math.max(n + 1, Math.round(n * (1 + LIFT)));
  const name = audienceLabel(w.to);
  return { impact: monthSales * LIFT, text: audienceSentence(a), fix: STEP_FIX[w.to].fix(), owner: STEP_FIX[w.to].owner, goal: t(`${name} từ ${fmtFixed(n)} lên ${fmtFixed(next)} người`, `${name} from ${fmtFixed(n)} to ${fmtFixed(next)} people`) };
}
