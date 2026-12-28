import { fmtVndShort } from "../format";
import { enCount, t } from "../displayLang";
import type { InsightBlocks } from "./pageInsights";

// Tiêu đề kết luận (action title) đặt trên hàng chỉ số của mỗi trang Report Tháng. Câu mẫu có chỗ trống, điền từ cùng số
// với khối Insight cuối trang (pageInsights.ts) — một câu, có số, và nói rõ khi tháng không có gì nổi bật.

const pct = (v: number) => `${Math.round(v)}%`;

export interface SummaryHeadlineInput {
  liveActual: number;
  /** Target LIVE GMV tới nay (tháng còn dở) hoặc cả tháng; null = chưa có Target. */
  liveTarget: number | null;
  days: { label: string; target: number | null; actual: number }[];
  /** Tên chỉ số trong câu — report Shopee dùng "GMV" (Sales(Placed Order)), không mượn tên TikTok. */
  gmvLabel?: string;
}

export function summaryHeadline(i: SummaryHeadlineInput): string {
  const g = i.gmvLabel ?? "LIVE GMV";
  if (i.liveTarget == null || i.liveTarget <= 0)
    return t(`${g} ${fmtVndShort(i.liveActual)}; tháng này chưa có Target${i.gmvLabel ? "" : " LIVE"} nên chưa đánh giá được kết quả.`, `${g} ${fmtVndShort(i.liveActual)}; no${i.gmvLabel ? "" : " LIVE"} Target this month, so results cannot be assessed yet.`);
  const p = (i.liveActual / i.liveTarget) * 100;
  const head = t(`${g} đạt ${pct(p)} Target (${fmtVndShort(i.liveActual)} so với ${fmtVndShort(i.liveTarget)})`, `${g} reached ${pct(p)} of Target (${fmtVndShort(i.liveActual)} vs ${fmtVndShort(i.liveTarget)})`);
  const withT = i.days.filter((d) => d.target != null && d.target > 0).map((d) => ({ label: d.label, p: (d.actual / d.target!) * 100, gap: d.actual - d.target! }));
  if (withT.length === 0) return `${head}.`;
  // Loại ngày thiếu nhiều tiền nhất (cùng tiêu chí Insight trang 1, audit 30/10) — không phải loại ngày % thấp nhất.
  const worst = [...withT].filter((d) => d.gap < 0).sort((a, b) => a.gap - b.gap)[0];
  return worst
    ? t(`${head}; ${worst.label} thiếu nhiều nhất (−${fmtVndShort(-worst.gap)}, đạt ${pct(worst.p)} Target).`, `${head}; ${worst.label} has the largest gap (−${fmtVndShort(-worst.gap)}, ${pct(worst.p)} of Target).`)
    : t(`${head}; mọi loại ngày đều đạt Target.`, `${head}; every day type met Target.`);
}

export interface KeyMetricsHeadlineInput {
  rows: { label: string; change: number | null; tone: "up" | "down" | "shift" | "noise"; /** Chỉ số kết quả (GMV, Orders…) — không làm "nguyên nhân đầu tiên". */ result?: boolean }[];
  prevLabel: string;
}

export function keyMetricsHeadline(i: KeyMetricsHeadlineInput): string {
  const rows = i.rows.filter((r) => r.change != null);
  if (rows.length === 0) return t("Chưa có tháng trước để so sánh chỉ số.", "No previous month to compare metrics with.");
  const down = rows.filter((r) => r.tone === "down");
  const up = rows.filter((r) => r.tone === "up");
  // Chỉ số tô theo chiều (quy mô, UPT gồm quà, Avg. price…) đổi từ 10% — bảng tô xanh/đỏ nên tiêu đề phải nêu, không được nói
  // "không có gì đổi" (audit 29/11: CROCS T11 tiêu đề "không chỉ số nào…" cạnh Items sold +57%, UPT +34%, Avg. price −26%).
  const shift = rows.filter((r) => r.tone === "shift").sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!));
  const sg = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v))}%`;
  const shiftTxt = shift.length
    ? shift.slice(0, 3).map((r) => `${r.label} ${sg(r.change!)}`).join(", ") + (shift.length > 3 ? t(` và ${shift.length - 3} chỉ số khác`, ` and ${shift.length - 3} more`) : "")
    : "";
  if (down.length === 0 && up.length === 0)
    return shift.length
      ? t(`Cả tháng so với ${i.prevLabel}: tỷ lệ chuyển đổi giữ trong ±10%; chỉ số quy mô thay đổi từ 10% trở lên: ${shiftTxt}.`, `Full month vs ${i.prevLabel}: conversion rates within ±10%; scale changed 10% or more: ${shiftTxt}.`)
      : t(`Cả tháng so với ${i.prevLabel}: không chỉ số nào thay đổi từ 10% trở lên.`, `Full month vs ${i.prevLabel}: no metric improved or declined by 10% or more.`);
  const first = down.find((r) => !r.result) ?? down[0];
  const parts: string[] = [];
  if (down.length) parts.push(t(`${down.length} chỉ số giảm từ 10% trở lên (đầu tiên trong phễu: ${first.label} ${Math.round(first.change!)}%)`, `${enCount(down.length, "metric")} declined 10% or more (first in the funnel: ${first.label} ${Math.round(first.change!)}%)`));
  if (up.length) parts.push(t(`${up.length} chỉ số cải thiện từ 10% trở lên`, `${enCount(up.length, "metric")} improved 10% or more`));
  if (shift.length) parts.push(t(`quy mô đổi: ${shiftTxt}`, `scale changes: ${shiftTxt}`));
  return t(`Cả tháng so với ${i.prevLabel}: ${parts.join("; ")}.`, `Full month vs ${i.prevLabel}: ${parts.join("; ")}.`);
}

/** Trang khác: câu đầu của khối Quan sát (đã là câu có số); trang chưa đủ số thì nói thẳng. */
export function observeHeadline(b: InsightBlocks, fallback: string): string {
  const first = b.observe.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ỵ0-9])/)[0]?.trim();
  if (!first || first === "—" || /^(Chưa đủ số liệu|Not enough data)/.test(first)) return fallback;
  return first;
}

/** Quan sát bỏ câu đã làm tiêu đề trang (audit trùng lặp 30/10: 8/10 trang in câu tiêu đề lần thứ hai ở đầu Insight).
 *  Chỉ bỏ khi câu đầu trùng đúng tiêu đề; còn lại giữ nguyên. Quan sát rỗng thì khối bị ẩn ở giao diện. */
export function dropHeadline(b: InsightBlocks, headline: string): InsightBlocks {
  const norm = (t: string) => t.trim().replace(/[.!?]+$/, "");
  const parts = b.observe.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ỵ0-9])/);
  if (!parts[0] || norm(parts[0]) !== norm(headline)) return b;
  return { ...b, observe: parts.slice(1).join(" ").trim() };
}
