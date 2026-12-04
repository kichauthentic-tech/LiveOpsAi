/**
 * Hiệu suất khung giờ RIÊNG TỪNG KÊNH cho bộ xếp ca (04/12/2026).
 *
 * Vì sao: trước đây khung giờ chấm bằng ô 2h co mạnh về mức nền (K = 20, 85%) nên mọi khung chênh nhau ±5–15% ⇒ kênh nào cũng ra
 * 18–21 + 21–00 (cặp ca tối xếp khít nhất), bỏ khung thật của kênh (CROCS 11–14/20–23, VERA TikTok 10–13/20–23, FUJIWA 19–22…).
 *
 * Cách đo: SO CÙNG NGÀY — mỗi ca so với trung bình log GMV/giờ của các ca khác trong chính ngày đó (bỏ được ảnh hưởng ngày mạnh/yếu),
 * gom theo khung giờ BẮT ĐẦU, tách ngày thường / ngày Campaign, ưu tiên dữ liệu gần (nửa đời `frameHalfLifeDays`), co về 1 bằng
 * `frameShrinkK` ca ảo.
 *
 * TỰ KIỂM THEO KÊNH (câu hỏi của bộ xếp ca: NGHE THEO hệ số thì tháng sau có bán hơn không): với mỗi loại ngày, học trên dữ liệu trước
 * tháng m, rồi ở mọi cặp ca khác khung trong cùng ngày của tháng m xem khung hệ số chọn bán mỗi giờ hơn/kém khung kia bao nhiêu (tối đa 3
 * tháng gần nhất). Chỉ dùng hệ số khi trung bình > 0. Backtest T8–T11/2026 (K 8, nửa đời 45 ngày):
 *   - ngày thường (co hai tầng, xem `fit`): +8,0% chung — CROCS +7%, VERA TikTok +11%, VERA Shopee +16%, Franklin TikTok −17% (⇒ tắt);
 *   - ngày Campaign: +16% chung — CROCS +21%, VERA Shopee +37% (khung tối/khuya), VERA TikTok +2%, Franklin TikTok −21% (⇒ tắt).
 * Sai số CHIA GMV giữa các ca thì gần như không đổi (ngày thường 17,2% "như nhau" vs 17,5%) — hệ số đúng hướng nhưng nhiễu từng ca lớn;
 * vì thế cổng xét lợi ích quyết định chứ không xét sai số. Nửa đời 15/25 ngày không tốt hơn 45.
 * Kênh chưa đủ cặp để kiểm (FUJIWA, Franklin Shopee) dùng hệ số đã co, ghi rõ "chưa kiểm".
 * Đã thử và BỎ: kéo hệ số về đường cong chung cùng sàn (các brand khác) — tệ hơn ở 4/5 kênh (ngành hàng khác nhau thật).
 */

export type FrameDayKind = "daily" | "camp";

/** Khung giờ bắt đầu (phút từ 0h; ca qua 0h tính tiếp > 1440). */
export const FRAME_BANDS: readonly { from: number; to: number; label: string }[] = [
  { from: 0, to: 600, label: "trước 10h" },
  { from: 600, to: 720, label: "10–12h" },
  { from: 720, to: 900, label: "12–15h" },
  { from: 900, to: 1080, label: "15–18h" },
  { from: 1080, to: 1140, label: "18–19h" },
  { from: 1140, to: 1200, label: "19–20h" },
  { from: 1200, to: 1260, label: "20–21h" },
  { from: 1260, to: 99999, label: "từ 21h" }
];

export function frameBandOf(startMin: number): number {
  const m = startMin % 1440;
  const i = FRAME_BANDS.findIndex((b) => m >= b.from && m < b.to);
  return i < 0 ? FRAME_BANDS.length - 1 : i;
}

export interface FrameRow {
  date: string; // YYYY-MM-DD
  startMin: number;
  hours: number;
  gmv: number; // > 0
  kind: FrameDayKind;
}

export interface FrameKindEffects {
  /** Hệ số GMV/giờ so cùng ngày theo khung bắt đầu (đã co; 1 = như trung bình ngày). */
  mult: number[];
  /** Số ca (không trọng số) theo khung — dùng cho "khung đã chứng minh". */
  n: number[];
  /** Có dùng hệ số khi xếp ca không (tự kiểm theo tháng, xem đầu file). */
  on: boolean;
  /**
   * Kết quả tự kiểm (null = chưa đủ tháng để kiểm): `gain` = trung bình GMV/giờ của khung hệ số chọn so với khung kia trong cùng ngày,
   * trên các tháng chưa học (0,05 = nghe theo hệ số bán hơn 5%/giờ); `pairs` = số cặp ca khác khung đã so; `flatErr`/`modelErr` =
   * sai số chia GMV giữa các ca trong ngày khi coi mọi khung như nhau / khi dùng hệ số (chỉ để tham khảo).
   */
  check: { months: number; days: number; pairs: number; gain: number; flatErr: number; modelErr: number } | null;
}

export interface FrameEffects {
  daily: FrameKindEffects;
  camp: FrameKindEffects;
}

const DAY_MS = 86400000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

function groupDays(rows: readonly FrameRow[]): FrameRow[][] {
  const by = new Map<string, FrameRow[]>();
  for (const r of rows) {
    const l = by.get(r.date) ?? [];
    l.push(r);
    by.set(r.date, l);
  }
  return [...by.values()].filter((l) => l.length >= 2);
}

/**
 * Khung chưa có dữ liệu mặc định ×0,95 (không phải ×1): khung đội ít live thường là khung đội đã thấy kém, nên phải tự chứng minh.
 * Backtest: ×1 → lợi ngày thường +9,7% / Campaign +15,0%; ×0,95 → +9,7% / +16,0%; ×0,9 → +9,4% / +13,4%.
 */
const PRIOR_LOG = Math.log(0.95);

/**
 * Hệ số so cùng ngày của một loại ngày (chỉ các ngày có ≥ 2 ca). Co HAI TẦNG trong cùng kênh: hệ số loại ngày co về hệ số chung hai loại
 * ngày của chính kênh, hệ số chung co về ×0,95. Ngày thường thiếu dữ liệu một khung thì mượn ngày Campaign của chính kênh (Franklin Shopee
 * khung từ 21h: ngày Campaign ×0,79, ngày thường 0 ca ⇒ trước đây ×1 và xếp 21–00 cả tháng). Backtest: co hai tầng lợi ngày thường
 * +5,9% → +9,7%, Campaign +14,8% → +15,0%.
 */
function fit(rows: readonly FrameRow[], kind: FrameDayKind, asOf: string, shrinkK: number, halfLifeDays: number): { mult: number[]; n: number[] } {
  const sum = FRAME_BANDS.map(() => 0);
  const w = FRAME_BANDS.map(() => 0);
  const n = FRAME_BANDS.map(() => 0);
  const psum = FRAME_BANDS.map(() => 0);
  const pw = FRAME_BANDS.map(() => 0);
  for (const day of groupDays(rows)) {
    const age = Math.max(0, daysBetween(day[0].date, asOf));
    const wt = halfLifeDays > 0 ? Math.pow(0.5, age / halfLifeDays) : 1;
    const logs = day.map((r) => Math.log(r.gmv / r.hours));
    const mean = logs.reduce((a, b) => a + b, 0) / logs.length;
    day.forEach((r, i) => {
      const b = frameBandOf(r.startMin);
      psum[b] += wt * (logs[i] - mean);
      pw[b] += wt;
      if (r.kind !== kind) return;
      sum[b] += wt * (logs[i] - mean);
      w[b] += wt;
      n[b] += 1;
    });
  }
  // Khung loại ngày này CHƯA từng live chỉ mượn được chiều xấu của loại ngày kia: VERA TikTok 15–18h chỉ live ngày D-Day lớn (bán tốt vì
  // ngày đó) — mượn cả chiều tốt thì ngày thường bị xếp 15–18 (test suggestNoWeekday). Backtest: lợi ngày thường +9,7% → +8,0%, Campaign
  // không đổi — chấp nhận để không đẩy ca vào khung chưa ai live ngày thường.
  const prior = psum.map((s, b) => {
    const p = (s + shrinkK * PRIOR_LOG) / (pw[b] + shrinkK);
    return w[b] > 0 ? p : Math.min(p, PRIOR_LOG);
  });
  return { mult: sum.map((s, b) => Math.exp((s + shrinkK * prior[b]) / (w[b] + shrinkK))), n };
}

/** Mô hình coi hai khung "như nhau" khi hệ số chênh dưới mức này (log) — cặp đó không tính vào lợi ích. */
const TIE_LOG = 0.02;

/** Lợi ích quyết định: mỗi cặp ca khác khung trong cùng ngày, chọn khung hệ số cao hơn ⇒ chênh log GMV/giờ thật theo hướng đã chọn. */
function decisionGain(rows: readonly FrameRow[], mult: readonly number[]): { sum: number; pairs: number } {
  let sum = 0;
  let pairs = 0;
  for (const day of groupDays(rows)) {
    for (let i = 0; i < day.length; i++) {
      for (let j = i + 1; j < day.length; j++) {
        const a = day[i];
        const b = day[j];
        const ba = frameBandOf(a.startMin);
        const bb = frameBandOf(b.startMin);
        if (ba === bb) continue;
        const pred = Math.log(mult[ba]) - Math.log(mult[bb]);
        if (Math.abs(pred) < TIE_LOG) continue;
        const real = Math.log(a.gmv / a.hours) - Math.log(b.gmv / b.hours);
        sum += pred > 0 ? real : -real;
        pairs += 1;
      }
    }
  }
  return { sum, pairs };
}

/** Sai số (WAPE) khi chia GMV thật của mỗi ngày cho các ca theo giờ × hệ số. */
function splitError(rows: readonly FrameRow[], mult: readonly number[]): { num: number; den: number; days: number } {
  let num = 0;
  let den = 0;
  let days = 0;
  for (const day of groupDays(rows)) {
    const tot = day.reduce((a, r) => a + r.gmv, 0);
    const wts = day.map((r) => r.hours * mult[frameBandOf(r.startMin)]);
    const wsum = wts.reduce((a, b) => a + b, 0);
    day.forEach((r, i) => { num += Math.abs((wts[i] / wsum) * tot - r.gmv); });
    den += tot;
    days += 1;
  }
  return { num, den, days };
}

const monthStart = (ym: string) => `${ym}-01`;
/** Cần ít nhất chừng này cặp ca khác khung trong các tháng kiểm mới kết luận; ít hơn = "chưa đủ để kiểm" (dùng hệ số đã co). */
const MIN_CHECK_PAIRS = 15;

function learnKind(all: readonly FrameRow[], kind: FrameDayKind, asOf: string, shrinkK: number, halfLifeDays: number): FrameKindEffects {
  const { mult, n } = fit(all, kind, asOf, shrinkK, halfLifeDays);
  const rows = all.filter((r) => r.kind === kind);
  // Tự kiểm: tối đa 3 tháng gần nhất có dữ liệu, mỗi tháng học trên dữ liệu TRƯỚC tháng đó.
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const testMonths = months.slice(1).slice(-3);
  let flat = 0;
  let model = 0;
  let den = 0;
  let days = 0;
  let used = 0;
  let gainSum = 0;
  let pairs = 0;
  const ones = FRAME_BANDS.map(() => 1);
  for (const ym of testMonths) {
    const start = monthStart(ym);
    const train = all.filter((r) => r.date < start);
    const test = rows.filter((r) => r.date.slice(0, 7) === ym);
    if (groupDays(train).length < 5) continue;
    const m = fit(train, kind, start, shrinkK, halfLifeDays).mult;
    const a = splitError(test, ones);
    if (a.days === 0) continue;
    const b = splitError(test, m);
    const g = decisionGain(test, m);
    gainSum += g.sum;
    pairs += g.pairs;
    flat += a.num;
    model += b.num;
    den += a.den;
    days += a.days;
    used += 1;
  }
  const check =
    used >= 1 && pairs >= MIN_CHECK_PAIRS && den > 0
      ? { months: used, days, pairs, gain: Math.exp(gainSum / pairs) - 1, flatErr: flat / den, modelErr: model / den }
      : null;
  return { mult, n, on: check ? check.gain > 0 : true, check };
}

export function learnFrameEffects(rows: readonly FrameRow[], asOf: string, shrinkK: number, halfLifeDays: number): FrameEffects {
  const valid = rows.filter((r) => r.gmv > 0 && r.hours > 0);
  return {
    daily: learnKind(valid, "daily", asOf, shrinkK, halfLifeDays),
    camp: learnKind(valid, "camp", asOf, shrinkK, halfLifeDays)
  };
}

/**
 * Hệ số "khung đã chứng minh": kênh đã live khung bắt đầu này ≥ 5 ca cùng loại ngày ⇒ 1; 3–4 ca, hoặc ≥ 5 ca nhưng chỉ ở loại ngày
 * kia ⇒ 0,93; 1–2 ca ⇒ 0,85; chưa từng ⇒ 0,7 (cùng tinh thần "ô chưa có lịch sử = 70%" của bộ xếp ca). Khung lạ chỉ được chọn khi khung
 * quen không đủ chỗ. Cần ngưỡng 5: hệ số khung ít ca bị co gần 1 nên trông "đỡ tệ" hơn khung đã đo kỹ là kém (FUJIWA 12–15h 3 ca ×0,93
 * thắng 10–12h 11 ca ×0,86 ⇒ 16 ca 13–16, khung đội gần như không live).
 */
export function frameProven(fe: FrameEffects, kind: FrameDayKind, band: number): number {
  const own = fe[kind].n[band];
  const other = fe[kind === "daily" ? "camp" : "daily"].n[band];
  if (own >= 5) return 1;
  if (own >= 3 || other >= 5) return 0.93;
  if (own + other >= 1) return 0.85;
  return 0.7;
}
