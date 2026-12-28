import { CHANNEL, DAY_TYPE } from "../metricGlossary";
import { CAMP_DAY_BUCKET_ORDER, type CampDayBucket } from "../campaignDays";
import { fmtVndShort } from "../format";
import {
  DRIVER_LABEL,
  FACTOR_ACTION,
  pctChange,
  pctTxt,
  RATE_FACTORS,
  signed,
  type CampCompareRow,
  type ChannelMix,
  type LiveStats,
  type RateFactor,
  type ShopTotals,
  type SkuMove,
  type SkuMoves
} from "./monthlyReportInsights";
import {
  controlLabel,
  controlLine,
  controlVerdict,
  isBorderline,
  reliabilityText,
  VERDICT_TEXT,
  type ControlRow,
  type DayGroup,
  type DayGroupStats,
  type HostReliability,
  type MixRateSplit
} from "./deepAnalysis";
import { enCount, monthShort, numLocale, t } from "../displayLang";

// Khung "Insight" đầu mỗi phần 3–7 của Report Tháng (2026-09-26, học từ deck report tháng của Crocs:
// mỗi slide có 1 câu kết luận + 3–4 số chứng minh + 1 việc cần làm). Hàm thuần — tự sinh từ đúng các số
// phần đó đang hiện, ops sửa/bổ sung bối cảnh (vd "scheme tặng Jibbitz kết thúc sớm") trước khi phát hành.
//
// Dạng văn bản 1 khung: dòng đầu = kết luận, dòng bắt đầu "→" = việc cần làm, còn lại = gạch đầu dòng.
// Bản ops sửa lưu đúng dạng này (brand_monthly_reports.section_notes, 0121) nên hiển thị chung 1 đường.
//
// Chống lặp (2026-09-29, đo CROCS T9: câu đối chứng xuất hiện 5 chỗ, câu quà tặng 4 chỗ): câu nào đã nằm ở Kết
// luận (autoSummary) thì không làm tiêu đề phần; việc cần làm (`action`) KHÔNG hiện trong khung tự sinh mà gom về
// "Việc agency làm tháng sau" qua sectionNextSteps — mỗi việc nói một lần.

export type InsightSection = "shop" | "why" | "people" | "products" | "context";

export interface SectionInsight {
  headline: string;
  points: string[];
  action: string | null;
}

export function insightToText(i: SectionInsight): string {
  return [i.headline, ...i.points, ...(i.action ? [`→ ${i.action}`] : [])].join("\n");
}

export function parseInsightText(text: string): SectionInsight | null {
  const lines = text.split("\n").map((l) => l.replace(/^[-•\s]+/, "").trim()).filter(Boolean);
  if (lines.length === 0) return null;
  const [headline, ...rest] = lines;
  const actions = rest.filter((l) => l.startsWith("→")).map((l) => l.replace(/^→\s*/, ""));
  return { headline, points: rest.filter((l) => !l.startsWith("→")), action: actions.length ? actions.join(" ") : null };
}

const money = (v: number) => fmtVndShort(v);
const pp = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toLocaleString(numLocale(), { maximumFractionDigits: 1 })} ${t("điểm", "pts")}`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? null : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// ---------- 3. Toàn shop & kênh ----------

const CHANNELS: { key: "liveLinked" | "affiliate" | "video" | "card"; label: string }[] = [
  { key: "liveLinked", label: CHANNEL.sellerLive },
  { key: "affiliate", label: CHANNEL.affiliateLive },
  { key: "video", label: CHANNEL.video },
  { key: "card", label: CHANNEL.productCard }
];

export interface ShopInsightInput {
  /** Cũ → mới, phần tử cuối là tháng report. */
  months: string[];
  mixes: (ChannelMix | null)[];
  /** GMV agency live từng tháng (tháng report tính tới ngày có số). */
  agencyGmv: number[];
  shopCur: ShopTotals | null;
  shopPrev: ShopTotals | null;
  windowLabel: string;
  /** Nhãn kỳ của từng tháng (vd "1–22/08" khi mọi tháng cắt cùng số ngày). Mặc định "tháng MM". */
  labels?: string[];
  /** Nhóm đối chứng (deepAnalysis.controlGroup) — có thì kết luận của phần là "thị trường hay vận hành". */
  control?: ControlRow[];
}

/** `mixes`/`agencyGmv` phải cùng kỳ với nhau và giữa các tháng (Report Tháng cắt mọi tháng 1..N khi tháng report
 *  chưa hết): đo CROCS T9, so tỷ trọng với T8 TRỌN tháng ra Affiliate LIVE −4,2 điểm, cùng kỳ 1–22 là −6,0 điểm. */
export function shopInsight(i: ShopInsightInput): SectionInsight | null {
  const n = i.mixes.length;
  const cur = i.mixes[n - 1];
  const prev = n > 1 ? i.mixes[n - 2] : null;
  if (!cur || !i.shopCur) return null;
  const prevLabel = n > 1 ? i.labels?.[n - 2] ?? t(`tháng ${i.months[n - 2].slice(5)}`, monthShort(i.months[n - 2])) : "";

  const agencyShare = (idx: number) => (i.mixes[idx] && i.mixes[idx]!.shopGmv > 0 && i.agencyGmv[idx] > 0 ? (i.agencyGmv[idx] / i.mixes[idx]!.shopGmv) * 100 : null);
  const aCur = agencyShare(n - 1);
  const aPrev = n > 1 ? agencyShare(n - 2) : null;
  const shopChg = i.shopPrev ? pctChange(i.shopPrev.gmv, i.shopCur.gmv) : null;
  const totalLine =
    `Total GMV ${money(i.shopCur.gmv)}${shopChg != null ? ` (${signed(shopChg)}, ${i.windowLabel})` : ""}` +
    (aCur != null ? `; ${t("livestream YFB chiếm", "YFB livestream share")} ${pctTxt(aCur)}${aPrev != null ? ` (${prevLabel}: ${pctTxt(aPrev)})` : ""}.` : ".");

  // controlLine đã là 1 câu của Kết luận ⇒ tiêu đề phần là nhóm ngày Kết luận CHƯA nói (CROCS T9: ngày camp —
  // thị trường −69%, agency −14%); không còn nhóm nào thì Total GMV. Bảng đối chứng ngay dưới vẫn có đủ 3 dòng.
  const control = i.control ?? [];
  const cLine = controlLine(control);
  const groupLines: string[] = [];
  for (const r of control) {
    const v = controlVerdict(r);
    if (!v || r.key === "all" || cLine?.includes(`(${controlLabel(r.key)})`)) continue;
    groupLines.push(t(`${controlLabel(r.key)}: livestream YFB ${signed(r.liveChg!, 0)}, các kênh còn lại ${signed(r.restChg!, 0)} ⇒ ${VERDICT_TEXT[v]}.`, `${controlLabel(r.key)}: YFB livestream ${signed(r.liveChg!, 0)}, other channels ${signed(r.restChg!, 0)} ⇒ ${VERDICT_TEXT[v]}.`));
  }
  const [headline, ...points] = [...groupLines, totalLine];
  let affiliateDelta: number | null = null;
  if (prev) {
    // Seller LIVE (Linked account) là MỌI live trên tài khoản shop — nói cạnh "agency live chiếm X%" ở câu trên
    // thành hai tỷ trọng live trong một khung (CROCS T9: 67,5% vs 69,6%). Biểu đồ cơ cấu kênh vẫn có đủ 4 kênh.
    const moves = CHANNELS.filter((c) => c.key !== "liveLinked").map((c) => {
      const a = prev[c.key], b = cur[c.key];
      if (a == null || b == null || prev.shopGmv <= 0 || cur.shopGmv <= 0) return null;
      const from = (a / prev.shopGmv) * 100, to = (b / cur.shopGmv) * 100;
      return { ...c, from, to, delta: to - from };
    }).filter((x): x is NonNullable<typeof x> => x !== null);
    affiliateDelta = moves.find((m) => m.key === "affiliate")?.delta ?? null;
    const up = moves.filter((m) => m.delta >= 1).sort((a, b) => b.delta - a.delta)[0];
    const down = moves.filter((m) => m.delta <= -1).sort((a, b) => a.delta - b.delta)[0];
    for (const m of [up, down]) if (m) points.push(`${m.label}: ${pctTxt(m.from)} → ${pctTxt(m.to)} ${t("tổng shop", "of shop total")} (${pp(m.delta)}).`);
    if (!up && !down && moves.length > 0) points.push(t(`Cơ cấu kênh gần như giữ nguyên so với ${prevLabel} (không kênh nào lệch quá 1 điểm).`, `Channel mix is almost unchanged vs ${prevLabel} (no channel moved more than 1 pt).`));
  }
  const refundDelta = prev?.refundRate != null && cur.refundRate != null ? cur.refundRate - prev.refundRate : null;
  if (cur.refundRate != null && (cur.refundRate >= 15 || (refundDelta != null && Math.abs(refundDelta) >= 2))) {
    points.push(`Refund rate ${pctTxt(cur.refundRate)}${prev?.refundRate != null ? ` (${prevLabel}: ${pctTxt(prev.refundRate)})` : ""}.`);
  }

  const opsRow = control.find((r) => r.key !== "all" && controlVerdict(r) === "ops");
  const action = opsRow
    ? t(`${controlLabel(opsRow.key)}: livestream kém hơn các kênh còn lại (nhóm đối chứng gần đúng) nên cần kiểm tra vận hành livestream — xem trang Phân tích nguyên nhân để biết yếu tố nào giảm và điều chỉnh lịch tháng sau.`, `${controlLabel(opsRow.key)}: livestream did worse than the other channels (approximate control group), so livestream operations need review — see the Root-cause page for which factor declined and adjust next month's schedule.`)
    : affiliateDelta != null && affiliateDelta <= -1
      ? t("Tỷ trọng Affiliate LIVE giảm — rà soát lịch creator và gói hỗ trợ affiliate cho tháng sau.", "Affiliate LIVE share fell — review the creator schedule and affiliate support package for next month.")
      : refundDelta != null && refundDelta >= 2
        ? t("Refund rate tăng — kiểm tra lý do hoàn của nhóm SKU chủ lực trước khi tăng thêm traffic.", "Refund rate rose — check return reasons for the hero SKUs before adding more traffic.")
        : null;
  return { headline, points, action };
}

// ---------- 4. Vì sao ----------

export interface WhyExtras {
  /** Ngày thường vs ngày camp, cùng cửa sổ (deepAnalysis.dayGroupStats). */
  groups?: DayGroupStats[];
  /** Tách ΔGMV/giờ thành cơ cấu lịch vs hiệu suất (deepAnalysis.mixRateSplit). */
  mixRate?: MixRateSplit | null;
}

/** GMV/giờ = Views/giờ × LIVE CTR × CTOR × AOV (đúng tích) ⇒ tách traffic (Views/giờ) với chuyển đổi (3 thừa số
 *  còn lại); rồi nói ngày thường hay ngày camp tụt, có phải do lịch camp không, và bước yếu nhất thành việc cần
 *  làm. Không dùng UPT làm bước phễu: UPT đổi theo quà tặng kèm (xem deepAnalysis.ts). */
export function whyInsight(prev: LiveStats, cur: LiveStats, x: WhyExtras = {}): SectionInsight | null {
  const gh = pctChange(prev.gmvPerHour, cur.gmvPerHour);
  const ch = Object.fromEntries(RATE_FACTORS.map((k) => [k, pctChange(prev[k], cur[k])])) as Record<RateFactor, number | null>;
  if (gh == null || ch.viewsPerHour == null) return null;

  const conv = (["liveCtr", "ctor", "aov"] as const).reduce((a, k) => a + (ch[k] != null ? Math.log(1 + ch[k]! / 100) : 0), 0);
  const lv = Math.log(1 + ch.viewsPerHour / 100);
  const verdict =
    Math.sign(lv) === Math.sign(conv)
      ? t(`cả traffic lẫn tỷ lệ chuyển đổi cùng ${gh < 0 ? "giảm" : "tăng"}`, `traffic and conversion both ${gh < 0 ? "fell" : "rose"}`)
      : Math.abs(lv) >= Math.abs(conv)
        ? t(`traffic là nguyên nhân chính khiến GMV/giờ ${gh < 0 ? "giảm" : "tăng"}, tỷ lệ chuyển đổi bù một phần`, `traffic is the main reason GMV/hour ${gh < 0 ? "fell" : "rose"}, partly offset by conversion`)
        : t(`tỷ lệ chuyển đổi là nguyên nhân chính khiến GMV/giờ ${gh < 0 ? "giảm" : "tăng"}, traffic bù một phần`, `conversion is the main reason GMV/hour ${gh < 0 ? "fell" : "rose"}, partly offset by traffic`);
  const parts = RATE_FACTORS.filter((k) => ch[k] != null).map((k) => `${DRIVER_LABEL[k]} ${signed(ch[k]!, 0)}`);
  const factorLine = `${t("GMV/giờ", "GMV/hour")} ${signed(gh, 0)}: ${parts.join(", ")} — ${verdict}.`;

  // Thừa số quy ra tiền đã là câu 2 của Kết luận ⇒ khi ngày thường và ngày camp lệch nhau rõ (≥ 10 điểm), tiêu đề
  // là nhóm ngày kéo kết quả (Kết luận chưa nói), dòng thừa số lùi xuống số chứng minh.
  const g = (k: DayGroup) => x.groups?.find((r) => r.key === k);
  const chgOf = (k: DayGroup) => {
    const r = g(k);
    return r ? pctChange(r.prev.gmvPerHour, r.cur.gmvPerHour) : null;
  };
  const dChg = chgOf("daily");
  const cChg = chgOf("camp");
  let headline = factorLine;
  const points: string[] = [];
  if (dChg != null && cChg != null && Math.abs(dChg - cChg) >= 10) {
    const lead = gh < 0 ? (dChg < cChg ? "Daily" : "campaign") : dChg > cChg ? "Daily" : "campaign";
    headline = t(`${gh < 0 ? "Mức giảm tập trung ở" : "Tăng chủ yếu nhờ"} ${lead}: GMV/giờ Daily ${signed(dChg, 0)}, campaign ${signed(cChg, 0)}.`, `${gh < 0 ? "The decline is concentrated in" : "The increase comes mainly from"} ${lead}: GMV/hour Daily ${signed(dChg, 0)}, campaign ${signed(cChg, 0)}.`);
    points.push(factorLine);
  } else {
    const groupTxt = (k: DayGroup, label: string) => {
      const r = g(k);
      const c = chgOf(k);
      return r && c != null ? `${label}: ${money(r.prev.gmvPerHour!)} → ${money(r.cur.gmvPerHour!)}/${t("giờ", "hour")} (${signed(c, 0)})` : null;
    };
    const groups = [groupTxt("daily", "Daily"), groupTxt("camp", "campaign")].filter(Boolean);
    if (groups.length) points.push(groups.join("; ") + ".");
  }
  const mr = x.mixRate;
  if (mr && Math.abs(mr.delta) > 0) {
    // Làm tròn nghìn đồng — "−101.092,04 đ/giờ" chỉ làm rối câu.
    const m = (v: number) => `${v >= 0 ? "+" : "−"}${money(Math.round(Math.abs(v) / 1000) * 1000)}/${t("giờ", "hour")}`;
    points.push(
      Math.abs(mr.mix) < Math.abs(mr.delta) * 0.25
        ? t(`Không phải do lịch campaign: thay đổi cơ cấu giờ live giữa các loại ngày chỉ giải thích ${m(mr.mix)}, hiệu suất trong từng loại ngày ${m(mr.rate)}.`, `Not due to the campaign schedule: the shift in live-hour mix across day types explains only ${m(mr.mix)}; performance within day types ${m(mr.rate)}.`)
        : t(`Một phần do lịch: cơ cấu giờ live giữa các loại ngày ${m(mr.mix)}, hiệu suất trong từng loại ngày ${m(mr.rate)}.`, `Partly due to the schedule: live-hour mix across day types ${m(mr.mix)}; performance within day types ${m(mr.rate)}.`)
    );
  }
  // Quà tặng: đã ở Kết luận + 2 dòng bảng Xu hướng 4 tháng — không nhắc lần thứ ba ở đây.

  const worst = RATE_FACTORS.filter((k) => ch[k] != null && ch[k]! <= -5).sort((a, b) => ch[a]! - ch[b]!)[0];
  return { headline, points, action: worst ? FACTOR_ACTION[worst] : null };
}

// ---------- 5. Người ----------

export interface HostInsightRow {
  name: string;
  gmv: number;
  hours: number;
  /** GMV + giờ của host theo khung ngày (camp / ngày thường). */
  byBucket: Partial<Record<CampDayBucket, { gmv: number; hours: number }>>;
}

export interface HostVsPeer {
  name: string;
  gmvPerHour: number | null;
  /** % GMV thực so với GMV host đó sẽ đạt nếu bán bằng mặt bằng nhóm ở ĐÚNG các khung ngày họ live. */
  vsPeer: number | null;
  /** Cùng phép so đó tính bằng tiền (GMV thực − GMV theo mặt bằng) — gộp cả % lẫn số giờ. */
  gap: number | null;
}

/** GMV/giờ thô thiên vị host được xếp nhiều ca ngày camp (D-Day CROCS bán ~gấp 2 ngày thường). So mỗi
 *  host với mặt bằng nhóm của chính các khung ngày họ live — loại được phần "may được xếp ca camp". */
export function hostVsPeer(hosts: HostInsightRow[]): HostVsPeer[] {
  const avg: Partial<Record<CampDayBucket, number>> = {};
  for (const b of CAMP_DAY_BUCKET_ORDER) {
    let g = 0, h = 0;
    for (const x of hosts) {
      g += x.byBucket[b]?.gmv ?? 0;
      h += x.byBucket[b]?.hours ?? 0;
    }
    if (h > 0) avg[b] = g / h;
  }
  return hosts.map((x) => {
    const expected = CAMP_DAY_BUCKET_ORDER.reduce((a, b) => a + (x.byBucket[b]?.hours ?? 0) * (avg[b] ?? 0), 0);
    return { name: x.name, gmvPerHour: x.hours > 0 ? x.gmv / x.hours : null, vsPeer: expected > 0 ? (x.gmv / expected - 1) * 100 : null, gap: expected > 0 ? x.gmv - expected : null };
  });
}

const borderlineTail = (r: HostReliability) => (isBorderline(r) ? t(" — sát ngưỡng, cần thêm dữ liệu tháng sau để kết luận", " — borderline; next month's data is needed to conclude") : "");

/** Kết luận về host chỉ dựa trên so mặt bằng GỘP 3–4 tháng có khoảng tin cậy (deepAnalysis.hostReliability):
 *  backtest CROCS T6–T9 cho thấy so mặt bằng từng tháng không dự báo được tháng sau (Spearman −0,04), nên
 *  một tháng lệch −24% qua 3 ca không đủ để nêu tên ai. GMV dẫn đầu vẫn nêu (là sự thật, không phải xếp hạng). */
export function peopleInsight(hosts: HostInsightRow[], relAll: HostReliability[] = []): SectionInsight | null {
  const live = hosts.filter((h) => h.hours > 0 && h.gmv > 0);
  if (live.length < 2) return null;
  // Khoảng tin cậy tính trên cả nhóm 4 tháng, nhưng chỉ nói về host CÓ live tháng này (audit 27/10: report T10 nêu một
  // host không có phiên nào trong tháng). Lọc theo tên vì hàng của tháng và nhóm tin cậy cùng dùng nhãn host.
  const liveNames = new Set(live.map((h) => h.name));
  const rel = relAll.filter((r) => liveNames.has(r.name));
  const total = live.reduce((a, h) => a + h.gmv, 0);
  const top = [...live].sort((a, b) => b.gmv - a.gmv)[0];
  const byName = new Map(rel.map((r) => [r.name, r]));
  const topRel = byName.get(top.name);
  const headline =
    t(`${top.name} dẫn đầu GMV (${money(top.gmv)}, ${pctTxt((top.gmv / total) * 100, 0)} tổng host)`, `${top.name} leads GMV (${money(top.gmv)}, ${pctTxt((top.gmv / total) * 100, 0)} of all hosts)`) +
    (topRel && topRel.verdict === "above"
      ? t(
          `; ${rel.filter((r) => r.verdict === "above").length > 1 ? "" : "là host duy nhất "}cao hơn trung bình có ý nghĩa thống kê (khoảng tin cậy 95%, ${topRel.sessions} phiên): ${reliabilityText(topRel)}${borderlineTail(topRel)}.`,
          `; ${rel.filter((r) => r.verdict === "above").length > 1 ? "" : "the only host "}significantly above average (95% confidence interval, ${topRel.sessions} sessions): ${reliabilityText(topRel)}${borderlineTail(topRel)}.`
        )
      : ".");

  const points: string[] = [];
  const above = rel.filter((r) => r.verdict === "above" && r.name !== top.name);
  const below = rel.filter((r) => r.verdict === "below");
  for (const r of above) points.push(t(`${r.name}: cao hơn trung bình ${reliabilityText(r)} qua ${r.sessions} phiên${borderlineTail(r)}.`, `${r.name}: above average ${reliabilityText(r)} over ${r.sessions} sessions${borderlineTail(r)}.`));
  for (const r of below) points.push(t(`${r.name}: thấp hơn trung bình ${reliabilityText(r)} qua ${r.sessions} phiên${borderlineTail(r)}.`, `${r.name}: below average ${reliabilityText(r)} over ${r.sessions} sessions${borderlineTail(r)}.`));
  const unclear = rel.filter((r) => r.verdict === "unclear").length;
  if (unclear > 0) points.push(t(`${unclear} host còn lại chưa khác biệt rõ so với trung bình (khoảng tin cậy còn cắt qua mức trung bình).`, `No clear difference from average for the other ${enCount(unclear, "host")} (the confidence interval still crosses the average).`));

  const medHours = median(live.map((h) => h.hours)) ?? 0;
  const underUsed = rel.find((r) => r.verdict === "above" && (live.find((h) => h.name === r.name)?.hours ?? Infinity) <= medHours);
  // Việc gửi brand chỉ nói phần tích cực (thêm phiên cho host tốt). Host thấp hơn trung bình là việc nội bộ: peopleOpsNote.
  const action = underUsed
    ? t(`Cân nhắc thêm phiên cho ${underUsed.name} — cao hơn trung bình ${reliabilityText(underUsed)} nhưng tháng này live ít giờ hơn trung vị nhóm.`, `Consider more sessions for ${underUsed.name} — above average ${reliabilityText(underUsed)} but with fewer live hours than the group median this month.`)
    : null;
  return { headline, points, action };
}

/** Ghi chú CHỈ OPS (không vào bản gửi brand): host có live tháng này mà thấp hơn trung bình các host — mức chắc chắn theo
 *  đúng khoảng tin cậy (sát ngưỡng thì nói là sát ngưỡng; trước 27/10 câu hành động ghi "ổn định" cho cả host sát ngưỡng). */
export function peopleOpsNote(hosts: HostInsightRow[], rel: HostReliability[] = []): string | null {
  const liveNames = new Set(hosts.filter((h) => h.hours > 0 && h.gmv > 0).map((h) => h.name));
  const below = rel.filter((r) => r.verdict === "below" && liveNames.has(r.name));
  if (below.length === 0) return null;
  const firm = below.filter((r) => !isBorderline(r));
  const weak = below.filter((r) => isBorderline(r));
  const parts: string[] = [];
  if (firm.length) parts.push(`Thấp hơn trung bình các host có ý nghĩa: ${firm.map((r) => `${r.name} ${reliabilityText(r)} qua ${r.sessions} phiên`).join("; ")} — xem lại khung giờ và nhóm SKU được xếp.`);
  if (weak.length) parts.push(`Sát ngưỡng, theo dõi thêm một tháng trước khi đổi lịch: ${weak.map((r) => `${r.name} ${reliabilityText(r)} qua ${r.sessions} phiên`).join("; ")}.`);
  return parts.join(" ");
}



// ---------- 6. Hàng ----------

/** "Classic - Bone - 10001-2Y2" → "Classic - Bone" (mã hàng ở cuối chỉ làm câu dài). */
export const shortSku = (name: string) => name.replace(/\s*-\s*[\w-]*\d[\w-]*$/, "").trim() || name;

/** Mã quy cách: tên sàn hay mở đầu bằng "Thùng 24 Chai…", "Hộp 12 Túi…" — nhãn chart chỉ giữ chữ cái đầu + số lượng. */
const PACK_CODE: Record<string, string> = { thùng: "T", hộp: "H", lốc: "L", combo: "C", set: "S", bộ: "B" };
/** Từ chung không giúp phân biệt SKU trên chart (đơn vị đựng, nhãn hiệu, lời quảng cáo ngắn). */
const LABEL_FILLER = new Set(["chai", "túi", "lon", "cái", "gói", "nước", "giàu", "bổ", "sung", "trải", "nghiệm", "fujiwa", "chính", "hãng", "hương", "the", "mát", "1"]);
const VOLUME_RE = /\b(\d+(?:[.,]\d+)?)\s?(ml|l|g|kg)\b/i;

/** Nhãn ngắn kiểu "T24 Ion Kiềm 450": quy cách + dòng SP + dung tích; phần quảng cáo sau dung tích bỏ hẳn. Trả null nếu tên không có dung tích (để rơi về cách cắt cũ). */
const packedSkuLabel = (base: string): string | null => {
  const vol = VOLUME_RE.exec(base);
  if (!vol) return null;
  let head = base.slice(0, vol.index).trim();
  let pack = "";
  const paren = /\((thùng|hộp|lốc|set|bộ)\s+(\d+)[^)]*\)/i.exec(base.slice(vol.index));
  if (paren) pack = `${PACK_CODE[paren[1].toLowerCase()]}${paren[2]}`;
  const lead = /^(thùng|hộp|lốc|combo|set|bộ)\s+(\d+)\s+/i.exec(head);
  if (lead) {
    pack = `${PACK_CODE[lead[1].toLowerCase()]}${lead[2]}`;
    head = head.slice(lead[0].length);
  }
  const words = head.split(/\s+/).filter((w) => w && !LABEL_FILLER.has(w.toLowerCase()));
  if (words.length === 0 && !pack) return null;
  const size = vol[2].toLowerCase() === "ml" ? vol[1] : `${vol[1]}${vol[2].toUpperCase()}`;
  return [pack, ...words, size].filter(Boolean).join(" ");
};

/** Nhãn ngắn cho điểm trên biểu đồ: tên dài (VERA, Misaki…) cắt còn ~max ký tự + mã sản phẩm (token có chữ+số như "M1016" hoặc ≥3 chữ số như "6323") để vẫn phân biệt được. Tên ngắn giữ nguyên. */
export const chartSkuLabel = (name: string, max = 30) => {
  const base = shortSku(name).replace(/ - /g, " ").replace(/\s+/g, " ").trim();
  const packed = packedSkuLabel(base);
  if (packed && packed.length <= max + 8) return packed;
  if (base.length <= max) return base;
  const code = base.split(" ").find((t) => /^(?=.*\d)(?=.*[A-Za-z])[\w-]{3,}$/.test(t) || /^\d{3,}$/.test(t));
  const room = code ? max - code.length - 3 : max - 1;
  const head = base.slice(0, Math.max(room, 8));
  const cut = (base[head.length] === " " ? head : head.replace(/\s+\S*$/, "")).trimEnd();
  return `${cut}…${code && !cut.includes(code) ? ` · ${code}` : ""}`;
};

/**
 * Nhãn chart cho cả nhóm SKU: nhãn ngắn trùng nhau (Franklin Shopee: 3 "Áo Thể Thao Franklin Chính…", 2 "Vợt… · C45" — audit
 * 29/11) thì mỗi nhãn = 3 từ đầu chung của nhóm + 2 từ đầu tiên chỉ tên đó có ("Áo Thể Thao · Đen/Xám", "Vợt Pickleball
 * Franklin · Hayden Patriquin"). Nhãn không trùng giữ chartSkuLabel. Chạy lại chartSkuLabel trên kết quả giữ nguyên.
 */
/** Từ không giúp phân biệt mẫu trong tên kiểu "<loại> <Hãng> <mẫu>" (Franklin). */
const MODEL_FILLER = new Set(["chính", "hãng", "pickleball", "thể", "thao", "nam", "nữ", "unisex", "cao", "cấp"]);
/** Loại sản phẩm hai chữ — một chữ đầu không đủ nghĩa ("Băng", "Ống"). */
const TYPE_TWO = /^(băng keo|ống tay)(?=\s)/i;
const MODEL_MAX = 14;

/**
 * Nhãn "loại + mẫu" cho bộ tên dạng "<loại SP> … <Hãng> <tên mẫu> Chính Hãng – <quảng cáo>" (Franklin Shopee, user 30/11 "bảng
 * rối"): "Vợt Pickleball Franklin C45 Hayden Patriquin Chính Hãng – Carbon…" ⇒ "Vợt Hayden"; "Áo Thể Thao Franklin … | Đen/Trắng"
 * ⇒ "Áo Đen/Trắng". Hãng = chữ Latin viết hoa có trong ≥60% tên (≥3 tên) và đứng sau chữ đầu; từ mẫu chung của cùng loại
 * (C45 ở mọi vợt) bỏ. Tên có dung tích (FUJIWA…) hay không có hãng giữ cách cũ (null).
 */
function brandModelLabels(names: string[]): (string | null)[] {
  const clean = names.map((n) => shortSku(n).replace(/^\([^)]*\)\s*/, ""));
  const counts = new Map<string, number>();
  clean.forEach((n) => new Set(n.split(/\s+/).filter((w) => /^[A-Z][A-Za-z0-9-]{2,}$/.test(w) && !MODEL_FILLER.has(w.toLowerCase()))).forEach((w) => counts.set(w, (counts.get(w) ?? 0) + 1)));
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (!top || top[1] < 3 || top[1] < names.length * 0.6) return names.map(() => null);
  const brand = top[0];
  const parts = clean.map((n, i) => {
    if (VOLUME_RE.test(n)) return null;
    // "(Quà tặng không bán) Franklin X-40 …" ⇒ loại = "Quà".
    if (/^\(quà/i.test(shortSku(names[i])) && n.startsWith(`${brand} `)) n = `Quà ${n}`;
    const segs = n.split(/\s+[–—]\s+/)[0].replace(/\([^)]*\)/g, " ").split(/\s*\|\s*/);
    const ws = segs[0].split(/\s+/).filter(Boolean);
    const p = ws.indexOf(brand);
    if (p < 1) return null;
    const two = TYPE_TWO.exec(segs[0]);
    const typeLen = two ? 2 : 1;
    const type = two ? `${ws[0]} ${ws[1].toLowerCase()}` : ws[0];
    const keep = (w: string) => !MODEL_FILLER.has(w.toLowerCase());
    const pre = ws.slice(typeLen, p).filter(keep);
    return { type, variant: segs.length > 1 ? segs[segs.length - 1] : null, pre: pre.length <= 2 ? pre : [], post: ws.slice(p + 1).filter(keep) };
  });
  // Từ mẫu chung của cùng loại (≥ nửa số tên loại đó, ≥2 tên) — "C45" ở mọi vợt — không phân biệt được nên bỏ.
  const shared = new Map<string, Map<string, number>>();
  parts.forEach((x) => {
    if (!x) return;
    const m = shared.get(x.type) ?? new Map<string, number>();
    new Set(x.post).forEach((w) => m.set(w, (m.get(w) ?? 0) + 1));
    shared.set(x.type, m);
  });
  const typeN = new Map<string, number>();
  parts.forEach((x) => x && typeN.set(x.type, (typeN.get(x.type) ?? 0) + 1));
  return parts.map((x) => {
    if (!x) return null;
    if (x.variant) return `${x.type} ${x.variant}`;
    const n = typeN.get(x.type)!;
    const own = x.post.filter((w) => !(n >= 2 && (shared.get(x.type)!.get(w) ?? 0) >= Math.max(2, Math.ceil(n / 2))));
    // "Túi Pro Series II" nằm trọn trong tên túi Anna Leigh ⇒ bỏ hết thì giữ nguyên tên mẫu.
    const words = [...x.pre, ...(own.length ? own : x.post)];
    if (!words.length) return null;
    let model = words[0];
    for (const w of words.slice(1)) {
      if (`${model} ${w}`.length > MODEL_MAX) break;
      model = `${model} ${w}`;
    }
    return `${x.type} ${model}`;
  });
}

export function distinctSkuLabels(names: string[], max = 30): string[] {
  const bm = brandModelLabels(names);
  const base = names.map((n, i) => bm[i] ?? chartSkuLabel(n, max));
  const words = (n: string) => shortSku(n).replace(/[|–—()]/g, " ").replace(/ - /g, " ").split(/\s+/).filter(Boolean);
  const groups = new Map<string, number[]>();
  base.forEach((b, i) => groups.set(b, [...(groups.get(b) ?? []), i]));
  const out = [...base];
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    const ws = idx.map((i) => words(names[i]));
    const common = new Set(ws[0].filter((w) => ws.every((x) => x.includes(w))));
    let prefix = 0;
    while (prefix < ws[0].length && ws.every((x) => x[prefix] === ws[0][prefix])) prefix++;
    const headOf = (n: number) => ws[0].slice(0, Math.min(n, prefix || n)).join(" ");
    idx.forEach((i, k) => {
      const ownW = ws[k].filter((w) => !common.has(w));
      if (!ownW.length) return;
      // Giữ trong `max` ký tự để chartSkuLabel chạy lại (ProductsPage) không cắt mất phần phân biệt.
      const tries = [[3, 2], [2, 2], [2, 1], [1, 1]].map(([h, o]) => `${headOf(h)} · ${ownW.slice(0, o).join(" ")}`);
      out[i] = tries.find((l) => l.length <= max) ?? tries[tries.length - 1];
    });
  }
  // Vẫn trùng (tên giống hệt nhau) ⇒ đánh số để mỗi điểm một nhãn.
  const seen = new Map<string, number>();
  return out.map((l) => {
    const c = (seen.get(l) ?? 0) + 1;
    seen.set(l, c);
    return c > 1 ? `${l} (${c})` : l;
  });
}

export function productsInsight(
  skus: SkuMoves | null,
  promo: { name: string; gmv: number; orders: number } | null,
  /** Câu quà tặng của tháng (vd "Quà tặng: 1.090 món ở 42 SKU…") — thêm cuối gạch đầu dòng. */
  giftNote: string | null = null
): SectionInsight | null {
  if (!skus || skus.rows.length === 0) return null;
  const chg = (r: SkuMove) => (r.gmvChange != null ? `GMV${skus.perDay ? t(" mỗi ngày", " per day") : ""} ${signed(r.gmvChange, 0)}` : null);
  const lead = skus.rows[0];
  const leadRank =
    lead.prevRank == null ? t("mới vào top, lên hạng 1", "new to the top, now #1") : lead.prevRank === 1 ? t("giữ hạng 1", "stays #1") : t(`từ hạng ${lead.prevRank} lên hạng 1`, `up from #${lead.prevRank} to #1`);
  const top10 = skus.rows.reduce((a, r) => a + r.gmv, 0);
  const headline = t(
    `${shortSku(lead.name)} ${leadRank} (${[money(lead.gmv), chg(lead)].filter(Boolean).join(", ")}) — chiếm ${pctTxt((lead.gmv / top10) * 100, 0)} GMV nhóm top ${skus.rows.length}.`,
    `${shortSku(lead.name)} ${leadRank} (${[money(lead.gmv), chg(lead)].filter(Boolean).join(", ")}) — ${pctTxt((lead.gmv / top10) * 100, 0)} of top-${skus.rows.length} GMV.`
  );

  const points: string[] = [];
  const outside = skus.prevLimit != null ? t(`ngoài top ${skus.prevLimit}`, `outside top ${skus.prevLimit}`) : t("chưa có hạng", "unranked");
  const risers = skus.rows
    .slice(1)
    .filter((r) => r.prevRank == null || r.prevRank - r.rank >= 2)
    .sort((a, b) => (b.prevRank ?? 99) - b.rank - ((a.prevRank ?? 99) - a.rank))
    .slice(0, 2);
  if (risers.length) points.push(`${t("Lên hạng", "Moved up")}: ${risers.map((r) => `${shortSku(r.name)} (${r.prevRank ?? outside} → ${r.rank}${chg(r) ? `, ${chg(r)}` : ""})`).join("; ")}.`);
  // SKU dẫn đầu đã nằm ở câu kết luận — không nhắc lại ở dòng "Đi xuống", nhưng vẫn được chọn làm việc cần
  // làm nếu nó giảm mạnh nhất (CROCS T9: hero SKU GMV mỗi ngày −32%).
  const fallersAll = skus.rows
    .filter((r) => (r.prevRank != null && r.rank - r.prevRank >= 2) || (r.gmvChange != null && r.gmvChange <= -20))
    .sort((a, b) => (a.gmvChange ?? 0) - (b.gmvChange ?? 0));
  const fallers = fallersAll.filter((r) => r !== lead).slice(0, 2);
  if (fallers.length) points.push(`${t("Giảm hạng", "Moved down")}: ${fallers.map((r) => `${shortSku(r.name)} (${r.prevRank != null && r.prevRank !== r.rank ? `${r.prevRank} → ${r.rank}` : `${t("hạng", "#")}${t(" ", "")}${r.rank}`}${chg(r) ? `, ${chg(r)}` : ""})`).join("; ")}.`);

  // Được bấm nhiều mà ít chốt: CTR ≥ trung vị top 10, CTOR ≤ 85% trung vị — nghẽn ở giá/voucher, không ở traffic.
  const withFunnel = skus.rows.filter((r) => r.ctr != null && r.ctor != null);
  const mCtr = median(withFunnel.map((r) => r.ctr!));
  const mCtor = median(withFunnel.map((r) => r.ctor!));
  const leaky =
    withFunnel.length >= 5 && mCtr != null && mCtor != null
      ? withFunnel.filter((r) => r.ctr! >= mCtr && r.ctor! <= mCtor * 0.85).sort((a, b) => a.ctor! - b.ctor!)[0]
      : undefined;
  if (leaky)
    points.push(t(`${shortSku(leaky.name)} có Product CTR cao (${pctTxt(leaky.ctr!, 2)}) nhưng CTOR thấp ( ${pctTxt(leaky.ctor!, 2)}, trung vị top ${skus.rows.length}: ${pctTxt(mCtor!, 2)}).`, `${shortSku(leaky.name)} has a high Product CTR (${pctTxt(leaky.ctr!, 2)}) but a low CTOR (${pctTxt(leaky.ctor!, 2)}; top-${skus.rows.length} median: ${pctTxt(mCtor!, 2)}).`));
  if (promo && promo.gmv > 0) points.push(`${t("Khuyến mãi mang GMV cao nhất", "Promotion with the highest GMV")}: ${promo.name} (${money(promo.gmv)}, ${promo.orders.toLocaleString(numLocale())} orders).`);
  if (giftNote) points.push(giftNote);

  const f = fallersAll[0];
  const action = f
    ? t(`Kiểm tra ${shortSku(f.name)}: tồn kho, giá và thời lượng giới thiệu trên live${chg(f) ? ` (${chg(f)})` : ""}.`, `Check ${shortSku(f.name)}: stock, pricing and airtime on live${chg(f) ? ` (${chg(f)})` : ""}.`)
    : leaky
      ? t(`Kiểm tra giá và voucher của ${shortSku(leaky.name)} — Product CTR cao nhưng CTOR thấp.`, `Check pricing and vouchers for ${shortSku(leaky.name)} — high Product CTR but low CTOR.`)
      : risers[0]
        ? t(`Tăng thời lượng giới thiệu ${shortSku(risers[0].name)} trên live khi đang tăng hạng.`, `Give ${shortSku(risers[0].name)} more airtime on live while it is rising.`)
        : null;
  return { headline, points, action };
}

// ---------- 7. Bối cảnh ----------

const CAMP_SHORT: Record<CampDayBucket, string> = { dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day", daily: DAY_TYPE.daily };

export interface SlotInsightRow {
  label: string;
  cur: { n: number; gmvPerHour: number | null };
  prev: { n: number; gmvPerHour: number | null };
}

/** Ads toàn cửa hàng của tháng (file TikTok Ads, 0137) — tháng trước đã cắt cùng số ngày. */
export interface AdsInsightInput {
  cost: number;
  roi: number | null;
  prevCost: number | null;
  prevRoi: number | null;
  zeroOrderDays: number;
}

function adsLine(ads: AdsInsightInput): string {
  const costChg = pctChange(ads.prevCost, ads.cost);
  const roiTxt = (v: number) => `${v.toLocaleString(numLocale(), { maximumFractionDigits: 1 })}x`;
  return (
    t(`Ads toàn cửa hàng: chi ${money(ads.cost)}`, `Shop-wide Ads: spent ${money(ads.cost)}`) +
    (costChg != null ? ` (${signed(costChg, 0)} ${t("so với cùng kỳ", "vs the same period")})` : "") +
    (ads.roi != null ? `, ROI ${roiTxt(ads.roi)}${ads.prevRoi != null ? ` (${t("tháng trước", "last month")} ${roiTxt(ads.prevRoi)})` : ""}` : "") +
    (ads.zeroOrderDays ? t(`; ${ads.zeroOrderDays} ngày có chi phí Ads nhưng không phát sinh đơn`, `; ${enCount(ads.zeroOrderDays, "day")} with Ads spend but no orders`) : "") +
    "."
  );
}

export function contextInsight(camps: CampCompareRow[], slots: SlotInsightRow[], ads?: AdsInsightInput | null): SectionInsight | null {
  const hasAds = !!ads && ads.cost > 0;
  const ran = camps.filter((r) => r.cur.sessions > 0);
  // Tháng chưa có ca nào có số (vd brand mới nạp file) mà đã có file Ads ⇒ Insight chỉ nói Ads.
  if (ran.length === 0) return hasAds ? { headline: adsLine(ads!), points: [], action: null } : null;
  // Trang này là Host & khung giờ: câu đầu nói khung giờ. GMV từng loại ngày đã ở trang 1 (bảng điểm) và trang 3 (bảng nhiệt) —
  // trước 27/10 câu đầu ở đây là "Daily −8,4% GMV", con số Daily thứ ba trên cùng một report (trang 1 −16%, trang 3 −29%).
  const usable = slots.filter((s) => s.cur.n >= 3 && s.cur.gmvPerHour != null);
  const sorted = [...usable].sort((a, b) => b.cur.gmvPerHour! - a.cur.gmvPerHour!);
  const bestSlot = sorted[0], worstSlot = sorted[sorted.length - 1];
  const slotLine =
    bestSlot && worstSlot && bestSlot !== worstSlot
      ? t(
          `Khung giờ bắt đầu phiên: ${bestSlot.label.toLowerCase()} hiệu quả nhất (${money(bestSlot.cur.gmvPerHour!)}/giờ), ${worstSlot.label.toLowerCase()} thấp nhất (${money(worstSlot.cur.gmvPerHour!)}/giờ, ${worstSlot.cur.n} phiên).`,
          `Session start time: ${bestSlot.label.toLowerCase()} is the most effective (${money(bestSlot.cur.gmvPerHour!)}/hour), ${worstSlot.label.toLowerCase()} the lowest (${money(worstSlot.cur.gmvPerHour!)}/hour, ${worstSlot.cur.n} sessions).`
        )
      : null;
  const points: string[] = [];
  if (hasAds) points.push(adsLine(ads!));
  const headline = slotLine ?? points.shift();
  if (!headline) return null;

  const worstCamp = ran
    .map((r) => ({ r, h: pctChange(r.prev.gmvPerHour, r.cur.gmvPerHour) }))
    .filter((x): x is { r: CampCompareRow; h: number } => x.h != null && x.h <= -10)
    .sort((a, b) => a.h - b.h)[0];
  const action = worstCamp
    ? t(
        `Kiểm tra cách vận hành ${worstCamp.r.key === "daily" ? DAY_TYPE.daily : CAMP_SHORT[worstCamp.r.key]}: GMV/giờ ${signed(worstCamp.h, 0)} so với cùng ${worstCamp.r.key === "daily" ? "kỳ" : "khung"} tháng trước.`,
        `Review how ${worstCamp.r.key === "daily" ? DAY_TYPE.daily : CAMP_SHORT[worstCamp.r.key]} is run: GMV/hour ${signed(worstCamp.h, 0)} vs the same ${worstCamp.r.key === "daily" ? "period" : "window"} last month.`
      )
    : bestSlot && worstSlot && bestSlot !== worstSlot && worstSlot.cur.gmvPerHour! <= bestSlot.cur.gmvPerHour! * 0.8
      ? t(`Cân nhắc dời bớt phiên ${worstSlot.label.toLowerCase()} sang ${bestSlot.label.toLowerCase()}.`, `Consider moving some ${worstSlot.label.toLowerCase()} sessions to ${bestSlot.label.toLowerCase()}.`)
      : null;
  return { headline, points, action };
}

// ---------- Gom việc cần làm về phần 7 ----------

/** Việc cần làm của khung Insight phần 2–6 → "Việc agency làm tháng sau" (sau autoNextSteps). Bỏ những việc
 *  autoNextSteps đã nói: Vì sao (cùng quy tắc thừa số tụt ≥ 5% mạnh nhất ⇒ cùng FACTOR_ACTION), "hụt vì vận hành"
 *  của phần 2 (= dòng controlOpsGroup), "Xem lại cách chạy Daily" khi ngày thường đã là chỗ hụt do vận hành. */
export function sectionNextSteps(
  ins: Partial<Record<InsightSection, SectionInsight | null>>,
  controlOpsGroup: "daily" | "camp" | null | undefined
): string[] {
  const out: string[] = [];
  const add = (s: string | null | undefined) => {
    if (s && !out.includes(s)) out.push(s);
  };
  add(ins.products?.action);
  add(ins.people?.action);
  const ctx = ins.context?.action;
  if (!(ctx && controlOpsGroup === "daily" && (ctx.startsWith(`Kiểm tra cách vận hành ${DAY_TYPE.daily}:`) || ctx.startsWith(`Review how ${DAY_TYPE.daily} is run:`)))) add(ctx);
  if (!controlOpsGroup) add(ins.shop?.action);
  return out;
}
