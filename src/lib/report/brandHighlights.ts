import { isBigChange } from "./changeThreshold";
import { fmtFixed, fmtVndShort } from "../format";
import { byLang, t } from "../displayLang";
import { signed } from "./monthlyReportInsights";

// Trang "Nổi bật và vấn đề" của report gọn (23/12): tối đa 3 điểm tốt + 3 vấn đề, mỗi vấn đề có cách khắc phục và người làm.
// Tự sinh từ đúng các số report đang hiện, xếp theo số tiền chênh lệch; ops sửa được (section_notes, khoá highlightsKey()).
// Không khuyến nghị khuyến mãi ở đây: với brand YFB chỉ trình số khuyến mãi (user chốt 02/12).

export interface HighlightItem { text: string }
/** `goal` = số cần đạt tháng sau, để tháng sau đối chiếu lại. */
export interface IssueItem { text: string; fix: string; owner: string; goal?: string }
export interface Highlights { good: HighlightItem[]; bad: IssueItem[] }

export const MAX_HIGHLIGHTS = 3;
export const highlightsKey = () => t("pg_highlights", "pg_highlights_en");

export interface DayTarget { label: string; actual: number; target: number | null; hoursPct: number | null; /** Giờ đã live, để đổi target ra mức cần bán mỗi giờ. */ hours?: number }
/** Khung giờ bắt đầu phiên; `index` = so với mức trung bình của cùng loại ngày (1 = bằng). */
export interface SlotIndex { label: string; n: number; index: number | null }
export interface FactorMove { label: string; change: number | null; fix: string; /** Mức tháng trước, đã định dạng. */ prevText?: string }
/** Kênh ngoài livestream YFB (livestream đã nói ở target và GMV/giờ). `owned` = kênh YFB có làm theo hợp đồng. */
export interface ChannelMove { label: string; cur: number; prev: number; owned: boolean; /** Khách tự tìm thấy (Product card): việc là sửa trang sản phẩm, không phải lên lịch nội dung. */ card?: boolean }
export interface HighlightsInput {
  gphLabel: string;
  prevLabel: string;
  days: DayTarget[];
  /** Doanh thu livestream YFB cả tháng — chỉ nhắc khi TĂNG; giảm thì đã nằm ở target và GMV/giờ. */
  liveGmv: { label: string; cur: number | null; prev: number | null };
  gmvPerHour: { cur: number | null; prev: number | null; hours: number };
  /** Yếu tố của GMV/giờ, kèm việc YFB làm khi yếu tố đó giảm. */
  factors: FactorMove[];
  slots?: SlotIndex[];
  channels: ChannelMove[];
  ads: { roi: number; prevRoi: number; cost: number } | null;
  affiliate: { gmv: number; target: number } | null;
  /** Sản phẩm nhiều người bấm ít người mua nhất (lib/report/funnelInsight.ts). */
  product?: (IssueItem & { impact: number }) | null;
  /** Vấn đề lấy từ nguồn khác (video…), đã kèm số tiền để xếp hạng chung. */
  extra?: ((IssueItem & { impact: number }) | null)[];
}

/** Việc YFB làm khi một yếu tố của GMV/giờ giảm — chung hai sàn. Không nhắc giá, voucher (quyền của brand). */
export const FACTOR_FIX: Record<"traffic" | "click" | "close" | "basket", string> = byLang(() => ({
  traffic: t("Rà khung giờ, ảnh bìa, tiêu đề phiên và phần quảng cáo cho livestream.", "Review time slots, cover image, session title and livestream ads."),
  click: t("Ghim sản phẩm và nhắc mở giỏ hàng đều hơn trong phiên.", "Pin products and prompt the cart more regularly during sessions."),
  close: t("Rà cách chốt đơn và thứ tự sản phẩm chủ lực trong phiên.", "Review the closing script and hero product order during sessions."),
  basket: t("Giới thiệu sản phẩm đi cùng để tăng số món mỗi đơn.", "Introduce matching products to raise items per order.")
}));

const chg = (a: number | null, b: number | null) => (a != null && b != null && a > 0 ? (b / a - 1) * 100 : null);

/** Khung giờ bán kém hẳn khung tốt nhất trong cùng loại ngày ⇒ dời phiên. Ít phiên thì không kết luận. */
function slotFix(slots: SlotIndex[] | undefined): string | null {
  const xs = (slots ?? []).filter((s) => s.index != null && s.n >= 5).sort((a, b) => b.index! - a.index!);
  const [best, low] = [xs[0], xs[xs.length - 1]];
  if (!best || best === low || low.index! > best.index! * 0.8) return null;
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  return t(
    `Dời bớt phiên ${low.label} sang ${best.label}: so với cùng loại ngày, đạt ${pc(low.index!)} và ${pc(best.index!)} mức trung bình.`,
    `Move some sessions from ${low.label} to ${best.label}: ${pc(low.index!)} and ${pc(best.index!)} of the same-day-type average.`
  );
}

export function autoHighlights(i: HighlightsInput): Highlights {
  const good: { impact: number; text: string }[] = [];
  const bad: (IssueItem & { impact: number })[] = [];
  const yfb = "YFB";

  const worst = [...i.factors].filter((f) => f.change != null && f.change < 0 && isBigChange(f.change)).sort((a, b) => a.change! - b.change!)[0];
  const pctOf = (d: DayTarget) => (d.actual / d.target!) * 100;
  const dayLine = (d: DayTarget) => t(`${d.label} đạt ${Math.round(pctOf(d))}% target (${fmtVndShort(d.actual)} / ${fmtVndShort(d.target!)}).`, `${d.label} reached ${Math.round(pctOf(d))}% of target (${fmtVndShort(d.actual)} / ${fmtVndShort(d.target!)}).`);
  const withTarget = i.days.filter((d) => d.target != null && d.target > 0);
  for (const d of withTarget) if (pctOf(d) >= 100) good.push({ impact: d.actual - d.target!, text: dayLine(d) });
  const backTo = (label: string, value: string) => t(`${label} về lại ${value} như ${i.prevLabel}`, `${label} back to ${value} as in ${i.prevLabel}`);
  const worstGoal = worst?.prevText ? backTo(worst.label, worst.prevText) : undefined;
  const missed = withTarget.filter((d) => Math.round(pctOf(d)) < 90).sort((a, b) => b.target! - b.actual - (a.target! - a.actual));
  // Hụt target tách làm hai phần tiền: thiếu giờ live (sửa lịch) và mỗi giờ bán được ít (sửa phiên). Gộp cả vào "thiếu giờ" thì
  // lý do lớn nhất ở trang Vì sao không có việc nào đi kèm. Mỗi phần một dòng cho mọi loại ngày, không lặp lời.
  const lived = (d: DayTarget) => (d.hoursPct == null || d.hoursPct >= 90 ? 1 : d.hoursPct / 100);
  const short = missed.filter((d) => lived(d) < 1);
  if (short.length) {
    const hours = short.map((d) => `${d.label} ${Math.round(d.hoursPct!)}%`).join(", ");
    const reached = short.map((d) => `${d.label} ${Math.round(pctOf(d))}%`).join(", ");
    const names = short.map((d) => d.label).join(", ");
    bad.push({
      impact: short.reduce((a, d) => a + Math.min(d.target! - d.actual, d.target! * (1 - lived(d))), 0),
      text: short.length === 1 ? dayLine(short[0]) : t(`Dưới target: ${reached}.`, `Below target: ${reached}.`),
      fix: t(`Chốt đủ phiên và host trước 10 ngày. Giờ đã live so với kế hoạch: ${hours}.`, `Lock sessions and hosts 10 days ahead. Hours live vs plan: ${hours}.`),
      owner: yfb,
      goal: t(`100% giờ kế hoạch ${names}`, `100% of planned ${names} hours`)
    });
  }
  const paceOf = (d: DayTarget) => pctOf(d) / lived(d);
  const slow = missed.filter((d) => Math.round(paceOf(d)) < 90);
  /** Không chỉ số nào giảm mà vẫn hụt ⇒ nói thẳng mỗi giờ phải bán bao nhiêu. */
  const paceGoal = (d: DayTarget) => d.hours ? t(`${d.label}: ${i.gphLabel} từ ${fmtVndShort(d.actual / d.hours)} lên ${fmtVndShort((d.target! * lived(d)) / d.hours)}`, `${d.label}: ${i.gphLabel} from ${fmtVndShort(d.actual / d.hours)} to ${fmtVndShort((d.target! * lived(d)) / d.hours)}`) : undefined;
  const slowGap = slow.reduce((a, d) => a + d.target! * lived(d) - d.actual, 0);
  const gph = chg(i.gmvPerHour.prev, i.gmvPerHour.cur);
  const gphMove = gph != null && isBigChange(gph) ? Math.abs(i.gmvPerHour.cur! - i.gmvPerHour.prev!) * i.gmvPerHour.hours : 0;
  const gphLine = gphMove > 0 ? t(`${i.gphLabel} ${fmtVndShort(i.gmvPerHour.cur!)}, ${signed(gph!, 0)} so với ${i.prevLabel}`, `${i.gphLabel} ${fmtVndShort(i.gmvPerHour.cur!)}, ${signed(gph!, 0)} vs ${i.prevLabel}`) : "";
  // GMV/giờ giảm và loại ngày bán chậm hơn target là cùng một việc ⇒ một dòng, nói bằng số giảm.
  if (gphMove > 0 && gph! > 0) good.push({ impact: gphMove, text: `${gphLine}.` });
  if (gphMove > 0 && gph! < 0 && worst)
    bad.push({ impact: Math.max(gphMove, slowGap), text: `${gphLine}; ${worst.label} ${signed(worst.change!, 0)}.`, fix: worst.fix, owner: yfb, goal: worstGoal });
  else if (slow.length) {
    const byHour = slow.some((d) => lived(d) < 1);
    const list = slow.map((d) => `${d.label} ${Math.round(paceOf(d))}%`).join(", ");
    bad.push({
      impact: slowGap,
      text: byHour
        ? t(`Tính riêng số giờ đã live vẫn dưới target: ${list}.`, `Below target even for the hours that went live: ${list}.`)
        : slow.length === 1 ? dayLine(slow[0]) : t(`${slow.length} loại ngày dưới target: ${list}.`, `${slow.length} day types below target: ${list}.`),
      fix: worst ? `${worst.label} ${signed(worst.change!, 0)}. ${worst.fix}` : slotFix(i.slots) ?? t(`Đổi kịch bản, sản phẩm chính của ${slow[0].label}: hụt nhiều nhất.`, `Rework the script and hero products for ${slow[0].label}, the day type with the largest gap.`),
      owner: yfb,
      goal: worstGoal ?? paceGoal(slow[0])
    });
  }

  const live = chg(i.liveGmv.prev, i.liveGmv.cur);
  if (live != null && live > 0 && isBigChange(live))
    good.push({ impact: i.liveGmv.cur! - i.liveGmv.prev!, text: t(`${i.liveGmv.label} ${fmtVndShort(i.liveGmv.cur!)}, ${signed(live, 0)} so với ${i.prevLabel}.`, `${i.liveGmv.label} ${fmtVndShort(i.liveGmv.cur!)}, ${signed(live, 0)} vs ${i.prevLabel}.`) });

  for (const c of i.channels) {
    const x = chg(c.prev, c.cur);
    if (x == null || !isBigChange(x)) continue;
    const line = t(`${c.label} ${fmtVndShort(c.cur)}, ${signed(x, 0)} so với ${i.prevLabel}.`, `${c.label} ${fmtVndShort(c.cur)}, ${signed(x, 0)} vs ${i.prevLabel}.`);
    if (x > 0) good.push({ impact: c.cur - c.prev, text: line });
    else
      bad.push({
        impact: c.prev - c.cur,
        text: line,
        fix: c.owned
          ? c.card
            ? t("Rà ảnh bìa, tên và mô tả của các sản phẩm bán chính.", "Review cover images, names and descriptions of the main products.")
            : t(`Lên lịch nội dung và rà sản phẩm chính của ${c.label} cho tháng sau.`, `Schedule content and review the key products of ${c.label} for next month.`)
          : t(`Ngoài phạm vi YFB: brand rà lại kế hoạch ${c.label}.`, `Outside YFB scope: brand to review the ${c.label} plan.`),
        owner: c.owned ? yfb : "Brand",
        goal: backTo(c.label, fmtVndShort(c.prev))
      });
  }

  if (i.ads && i.ads.prevRoi > 0) {
    const x = chg(i.ads.prevRoi, i.ads.roi)!;
    if (isBigChange(x)) {
      const f = (v: number) => `${fmtFixed(v, 1)}x`;
      const line = t(`ROI Ads ${f(i.ads.roi)}, ${i.prevLabel} là ${f(i.ads.prevRoi)}.`, `Ads ROI ${f(i.ads.roi)} vs ${f(i.ads.prevRoi)} in ${i.prevLabel}.`);
      const impact = Math.abs(i.ads.roi - i.ads.prevRoi) * i.ads.cost;
      if (x > 0) good.push({ impact, text: line });
      else bad.push({ impact, text: line, fix: t("Dồn ngân sách vào loại ngày có ROI cao, giảm ở ngày ROI thấp.", "Shift budget to high-ROI day types and cut low-ROI days."), owner: yfb, goal: backTo("ROI Ads", f(i.ads.prevRoi)) });
    }
  }

  if (i.affiliate && i.affiliate.target > 0) {
    const pct = (i.affiliate.gmv / i.affiliate.target) * 100;
    const line = t(`Phiên creator đạt ${Math.round(pct)}% target (${fmtVndShort(i.affiliate.gmv)} / ${fmtVndShort(i.affiliate.target)}).`, `Creator sessions reached ${Math.round(pct)}% of target (${fmtVndShort(i.affiliate.gmv)} / ${fmtVndShort(i.affiliate.target)}).`);
    if (pct >= 100) good.push({ impact: i.affiliate.gmv - i.affiliate.target, text: line });
    else if (pct < 90) bad.push({ impact: i.affiliate.target - i.affiliate.gmv, text: line, fix: t("Ưu tiên creator đã đạt target, thay nhóm dưới target.", "Prioritise creators who hit target and replace those below."), owner: yfb, goal: t(`Phiên creator đạt 100% target`, `Creator sessions at 100% of target`) });
  }

  if (i.product) bad.push(i.product);
  for (const x of i.extra ?? []) if (x) bad.push(x);

  const top = <T extends { impact: number }>(xs: T[]) => xs.sort((a, b) => b.impact - a.impact).slice(0, MAX_HIGHLIGHTS);
  return { good: top(good).map(({ text }) => ({ text })), bad: top(bad).map(({ text, fix, owner, goal }) => ({ text, fix, owner, ...(goal ? { goal } : {}) })) };
}

const line = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function encodeHighlights(h: Highlights): string | null {
  const good = h.good.map((g) => ({ text: g.text.trim() })).filter((g) => g.text);
  const bad = h.bad.map((b) => ({ text: b.text.trim(), fix: b.fix.trim(), owner: b.owner.trim(), ...(b.goal?.trim() ? { goal: b.goal.trim() } : {}) })).filter((b) => b.text);
  return good.length || bad.length ? JSON.stringify({ good, bad }) : null;
}

/** Bản ops đã sửa; chữ hỏng hoặc trống ⇒ null (dùng bản tự sinh). */
export function decodeHighlights(text: string | null | undefined): Highlights | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as { good?: unknown; bad?: unknown } | null;
    if (!raw || typeof raw !== "object") return null;
    const list = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
    const good = list(raw.good).map((x) => ({ text: line(x.text) })).filter((x) => x.text).slice(0, MAX_HIGHLIGHTS);
    const bad = list(raw.bad).map((x) => ({ text: line(x.text), fix: line(x.fix), owner: line(x.owner), ...(line(x.goal) ? { goal: line(x.goal) } : {}) })).filter((x) => x.text).slice(0, MAX_HIGHLIGHTS);
    return good.length || bad.length ? { good, bad } : null;
  } catch {
    return null;
  }
}
