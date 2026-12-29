import { channelPlatform, platformOf } from "../reportPlatform";
import type { LiveSession, ReserveSlot } from "../../types";
import { reserveHours, suggestReservePool } from "../scheduling/reservePlan";
import { addDays } from "../dateUtils";
import { sessionDurationHours } from "../pnl";
import { fmtVndShort } from "../format";
import { CampOverrides, resolveCampBucketType } from "../campaignDays";
import { isCountable } from "./hostPerformance";
import type { MonthOutlook } from "./ceoBrief";
import { coneHalf, landingOf, type Landing, type LandingKey } from "./forecastCone";
import { SLOT_BLOCK_LABEL, slotBlock, slotIndex, slotRuleReliable, walkForward, type SlotBlock } from "./slotInsights";
import { CHECKPOINT_LABEL, activeCheckpoint, checkpointAdvice, checkpointsOf, type Checkpoint, type CheckpointAdvice } from "./monthForecast";

// Phương án xử lý theo dự phóng (09/10/2026). Mọi đòn bẩy đều ra SỐ từ chính dữ liệu của kênh (GMV/giờ 28 ngày, lịch còn lại,
// lịch sử ngày camp), kèm căn cứ — không có lời khuyên chung chung. Không có số tiền lãi/lỗ của đòn bẩy vì commission và rate
// chưa nhập (user chốt nhập sau khi app vào vận hành): đòn bẩy tính bằng GMV và giờ, không tính bằng lãi.
//
// Một giờ live THÊM trả ít hơn giờ trung bình (CROCS T9: co giãn ngày thường 0,82) nên giờ cần thêm tính theo
// GMV/giờ × co giãn. Co giãn chỉ dùng khi đủ mẫu; không đủ thì dùng 1 và ghi "tối thiểu".

export interface Elasticity {
  /** GMV ngày tăng bao nhiêu % khi giờ ngày tăng 1% (hồi quy log-log trên ngày thường, kẹp 0,3–1). */
  value: number;
  days: number;
  /** false = không đủ ngày/độ phân tán giờ ⇒ value = 1. */
  reliable: boolean;
}

export const ELASTICITY_LOOKBACK_DAYS = 90;
const ELASTICITY_MIN_DAYS = 15;

/** Hồi quy ln(GMV ngày) theo ln(giờ ngày) trên các ngày THƯỜNG có số — ngày camp bị loại vì giờ và GMV cùng nhảy theo lịch camp. */
export function dayElasticity(sessions: LiveSession[], through: string | null, camp?: CampOverrides): Elasticity {
  const none: Elasticity = { value: 1, days: 0, reliable: false };
  if (!through) return none;
  const from = addDays(through, -(ELASTICITY_LOOKBACK_DAYS - 1));
  const byDay = new Map<string, { g: number; h: number }>();
  for (const s of sessions) {
    if (!isCountable(s) || s.date < from || s.date > through || resolveCampBucketType(s.date, platformOf(s), camp) !== "daily") continue;
    const e = byDay.get(s.date) ?? { g: 0, h: 0 };
    e.g += s.actualGmv ?? 0;
    e.h += sessionDurationHours(s.startTime, s.endTime);
    byDay.set(s.date, e);
  }
  const pts = [...byDay.values()].filter((e) => e.g > 0 && e.h > 0).map((e) => [Math.log(e.h), Math.log(e.g)] as const);
  if (pts.length < ELASTICITY_MIN_DAYS) return { ...none, days: pts.length };
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  const sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  if (sxx < 0.5) return { ...none, days: n }; // giờ các ngày gần như bằng nhau — không đo được co giãn
  const slope = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / sxx;
  return { value: Math.min(1, Math.max(0.3, slope)), days: n, reliable: true };
}

export type LeverTone = "fix" | "grow" | "info";

export interface Lever {
  id: "data_missing" | "open_slots" | "add_hours" | "camp_coverage" | "rate_needed" | "best_block" | "scale_hours" | "raise_target" | "keep_pace";
  tone: LeverTone;
  title: string;
  detail: string;
  /** GMV dự kiến thêm / giữ được nếu làm (null = không ước lượng được). */
  gmv: number | null;
  hours: number | null;
  /** Ca cụ thể nên mở (chọn lúc tới mốc theo lịch còn trống; chỉ có ở đòn bẩy "add_hours"). */
  slots?: ReserveSlot[];
  /** Căn cứ tính — hiện cạnh đòn bẩy để người đọc kiểm được. */
  basis: string;
}

export type PlanMode = "no_target" | "no_forecast" | "short" | "unlikely" | "likely" | "safe";

export interface HandlingPlan {
  mode: PlanMode;
  landing: LandingKey;
  /** Target − dự phóng (dương = thiếu). */
  gap: number | null;
  remainingHours: number;
  /** GMV/giờ cần trên các giờ ca còn lại để chạm target, và GMV/giờ đang chiếu. */
  needRate: number | null;
  blendedRate: number | null;
  /** GMV/giờ ngày thường × co giãn — giá trị của MỘT giờ thêm. Null khi chưa có GMV/giờ 28 ngày. */
  marginalRate: number | null;
  /** Dự phóng GMV của các ca còn lại (từ hôm nay). */
  futureForecast: number;
  elasticity: Elasticity;
  levers: Lever[];
  /** Ba mốc điều chỉnh giờ của tháng (sau đợt D-Day, sau Mid-Month, ngày 20 — engine target v3). */
  checkpoints: Checkpoint[];
  /** Phương án ở mốc gần nhất đã tới (null trước mốc đầu, khi chưa có target hoặc không còn ca). */
  checkpoint: CheckpointAdvice | null;
}

export interface PlanInput {
  outlook: MonthOutlook;
  today: string;
  /** Mọi ca của kênh (brand × sàn) — để tính co giãn, lịch sử ngày camp, khung giờ. */
  sessions: LiveSession[];
  camp?: CampOverrides;
  /** Giờ một ca điển hình để đổi "giờ cần thêm" ra "số ca" (mặc định kế hoạch). */
  slotHours?: number;
  /** Mốc điều chỉnh: bù tối đa +X giờ của phần còn lại (EngineParams.fcCheckpointCap). Thiếu = 0,3. */
  checkpointCap?: number;
  /** Khung live + số ca tối đa/ngày + ngày cấm của kế hoạch: có thì đòn bẩy mốc chỉ ra những ca CỤ THỂ nên mở, chọn lúc tới mốc theo lịch còn trống. */
  slotRules?: { windowStart: string; windowEnd: string; maxSlotsPerDay: number; blackoutDates: string[] };
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const h1 = (v: number) => round1(v).toLocaleString("vi-VN", { maximumFractionDigits: 1 });

export function handlingPlan(x: PlanInput): HandlingPlan {
  const o = x.outlook;
  const landing = landingOf(o);
  const slotHours = x.slotHours && x.slotHours > 0 ? x.slotHours : 3;
  const bucketOf = (d: string) => resolveCampBucketType(d, channelPlatform(x.sessions), x.camp);
  const future = o.pending.filter((p) => p.date >= x.today);
  const remainingHours = future.reduce((a, p) => a + p.hours, 0);
  const futureForecast = future.reduce((a, p) => a + p.forecast, 0);
  const blendedRate = remainingHours > 0 && o.rates ? futureForecast / remainingHours : null;
  const el = dayElasticity(x.sessions, o.through, x.camp);
  const marginalDaily = o.rates ? o.rates.daily * el.value : null;
  const marginalCamp = o.rates ? o.rates.camp * el.value : null;
  const elNote = el.reliable ? `hệ số co giãn ${el.value.toLocaleString("vi-VN", { maximumFractionDigits: 2 })} từ ${el.days} ngày Daily` : "chưa đủ ngày Daily để đo hệ số co giãn nên tính mức tối thiểu";
  const gap = o.target && o.projectionMethod !== "none" ? o.target.total - o.projected : null;
  const mode: PlanMode = landing.key === "no_target" ? "no_target" : landing.key === "no_forecast" ? "no_forecast" : landing.key;
  const levers: Lever[] = [];
  // P6 (engine target v3): mốc gần nhất đã tới ⇒ giờ cần đổi cho phần còn lại theo co giãn, kẹp trần. Trước mốc đầu vẫn tính để
  // biết sớm, chỉ là chưa tới lúc chốt điều chỉnh.
  const checkpoints = checkpointsOf(o.month, o.days, bucketOf);
  const cp = activeCheckpoint(checkpoints, x.today) ?? checkpoints[0] ?? null;
  const checkpoint = cp && o.target && o.projectionMethod !== "none"
    ? checkpointAdvice(cp, o.target.total, o.projected, futureForecast, remainingHours, el.value, x.checkpointCap ?? 0.3)
    : null;

  // 1. Số chưa về của ca đã chạy — sửa trước vì mọi con số khác đang dựa vào ước tính.
  const missingPast = o.pending.filter((p) => p.kind === "session" && p.date < x.today);
  if (missingPast.length > 0) {
    const g = missingPast.reduce((a, p) => a + p.forecast, 0);
    levers.push({
      id: "data_missing",
      tone: "fix",
      title: `Cập nhật số liệu ${missingPast.length} ca đã live`,
      detail: `Đang tạm tính ${g > 0 ? `khoảng ${fmtVndShort(g)} ` : ""}theo dự báo từng ca. Cập nhật file giao ca / đối soát để thay bằng số liệu thực tế — dự báo và Run-rate sẽ chính xác hơn.`,
      gmv: g > 0 ? g : null,
      hours: round1(missingPast.reduce((a, p) => a + p.hours, 0)),
      basis: "Ca đã qua ngày live mà chưa có số liệu."
    });
  }

  // 2. Ca mở chưa có người — dự phóng đang coi như sẽ có người nhận.
  const open = future.filter((p) => p.kind === "open_slot");
  if (open.length > 0) {
    const g = open.reduce((a, p) => a + p.forecast, 0);
    levers.push({
      id: "open_slots",
      tone: "fix",
      title: `Xếp người cho ${open.length} ca còn mở chưa có người`,
      detail: `${h1(open.reduce((a, p) => a + p.hours, 0))} giờ đang nằm trong dự báo. Không ai nhận thì dự báo mất khoảng ${fmtVndShort(g)} GMV.`,
      gmv: g,
      hours: round1(open.reduce((a, p) => a + p.hours, 0)),
      basis: "Ca mở trong lịch × dự báo từng ca (engine target: hình dạng tháng × mức đã cập nhật bằng số trong tháng; kênh chưa đủ lịch sử: GMV/giờ 28 ngày)."
    });
  }

  // 3. Ngày camp còn lại mà lịch mỏng hơn mọi khi.
  if (o.rates && marginalCamp != null) {
    const histDays = new Map<string, number>();
    const from = addDays(o.through ?? x.today, -119);
    for (const s of x.sessions) {
      if (!isCountable(s) || s.date < from || s.date > (o.through ?? x.today) || bucketOf(s.date) === "daily") continue;
      histDays.set(s.date, (histDays.get(s.date) ?? 0) + sessionDurationHours(s.startTime, s.endTime));
    }
    const hist = [...histDays.values()];
    const typical = hist.length >= 3 ? hist.reduce((a, b) => a + b, 0) / hist.length : null;
    if (typical && typical > 0) {
      const schedBy = new Map<string, number>();
      for (const p of future) if (bucketOf(p.date) !== "daily") schedBy.set(p.date, (schedBy.get(p.date) ?? 0) + p.hours);
      const campDaysLeft = o.days.filter((d) => d >= x.today && bucketOf(d) !== "daily");
      const thin = campDaysLeft.map((d) => ({ d, sched: schedBy.get(d) ?? 0 })).filter((r) => r.sched < typical * 0.7);
      if (thin.length > 0) {
        const miss = thin.reduce((a, r) => a + (typical - r.sched), 0);
        levers.push({
          id: "camp_coverage",
          tone: "grow",
          title: `Ngày Campaign còn lại đang xếp ít giờ hơn mức thông thường: ${thin.length} ngày`,
          detail: `Lịch mới có ${h1(thin.reduce((a, r) => a + r.sched, 0))}h so với mức thông thường ~${h1(typical * thin.length)}h (${h1(typical)}h/ngày Campaign). Đủ giờ thì thêm khoảng ${h1(miss)}h.`,
          gmv: miss * marginalCamp,
          hours: round1(miss),
          basis: `Giờ trung bình một ngày Campaign trong 120 ngày gần nhất (${hist.length} ngày) × GMV/giờ Campaign 28 ngày, ${elNote}.`
        });
      }
    }
  }

  // 4. Khung giờ nên dồn thêm (chỉ khi quy tắc qua backtest walk-forward).
  let bestBlock: { block: SlotBlock; idx: number } | null = null;
  let blockIdx: ReturnType<typeof slotIndex> | null = null;
  {
    const idx = slotIndex(x.sessions, bucketOf, 400);
    const wf = walkForward(x.sessions, bucketOf, (s) => slotBlock(s.startTime));
    if (slotRuleReliable(idx, wf)) {
      blockIdx = idx;
      const rows = Object.values(idx).filter((r): r is NonNullable<typeof r> => !!r && r.lo > 1 && r.sessions >= 5);
      rows.sort((a, b) => b.idx - a.idx);
      if (rows[0]) bestBlock = { block: rows[0].block, idx: rows[0].idx };
    }
  }

  const adding = landing.key === "short" || landing.key === "unlikely";
  if (gap != null && gap > 0 && checkpoint && checkpoint.pct > 0) {
    // 5. Thiếu: cần thêm bao nhiêu giờ — công thức mốc điều chỉnh (đổi_giờ = ((R̂ + thiếu) ÷ R̂)^(1 ÷ co_giãn) − 1, kẹp trần).
    const hrs = checkpoint.extraHours;
    const cpLabel = `${CHECKPOINT_LABEL[checkpoint.checkpoint.key]} (${Number(checkpoint.checkpoint.date.slice(8))}/${Number(checkpoint.checkpoint.date.slice(5, 7))})`;
    // Ca cụ thể nên mở: chọn LÚC TỚI MỐC trên lịch thật còn trống (không lập trước từ đầu tháng — lịch đổi thì danh sách cũ lỗi thời).
    // Mỗi ngày tối đa một ca thêm, ưu tiên khung giờ có GMV/giờ dự báo cao nhất (GMV/giờ theo loại ngày × chỉ số khung giờ nếu qua backtest).
    let picked: ReserveSlot[] = [];
    let pickedHours = 0;
    if (x.slotRules && o.rates) {
      const rates = o.rates;
      const tomorrow = addDays(x.today, 1);
      const from = tomorrow > checkpoint.checkpoint.date ? tomorrow : checkpoint.checkpoint.date;
      picked = suggestReservePool({
        month: o.month,
        fromDate: from,
        planned: x.sessions.filter((s) => s.status !== "Cancelled" && s.date.slice(0, 7) === o.month).map((s) => ({ date: s.date, startTime: s.startTime.slice(0, 5), endTime: s.endTime.slice(0, 5) })),
        windowStart: x.slotRules.windowStart,
        windowEnd: x.slotRules.windowEnd,
        slotHours,
        maxSlotsPerDay: x.slotRules.maxSlotsPerDay,
        blackoutDates: x.slotRules.blackoutDates,
        budgetHours: Math.ceil(hrs / slotHours) * slotHours,
        forecast: (slots) => slots.map((sl) => {
          const rate = bucketOf(sl.date) === "daily" ? rates.daily : rates.camp;
          const block = blockIdx?.[slotBlock(sl.startTime)];
          return reserveHours(sl) * rate * (block ? block.idx : 1);
        })
      });
      pickedHours = picked.reduce((a, r) => a + reserveHours(r), 0);
    }
    const slotText = x.slotRules && o.rates
      ? picked.length > 0
        ? ` Ca nên mở (chọn theo lịch còn trống từ ${Number(picked[0].date.slice(8))}/${Number(picked[0].date.slice(5, 7))}): ${picked.map((r) => `${Number(r.date.slice(8))}/${Number(r.date.slice(5, 7))} ${r.startTime}–${r.endTime}`).join(", ")}${pickedHours + 1e-9 < hrs ? ` — chỉ tìm được ${h1(pickedHours)}h còn trống phù hợp, thiếu ${h1(hrs - pickedHours)}h (mỗi ngày một ca thêm): cần kéo dài ca hoặc thêm ca thứ hai trong ngày` : ""}.`
        : " Không còn khung giờ trống phù hợp trong tháng để mở thêm ca — cần kéo dài ca hiện có hoặc đổi target."
      : "";
    levers.push({
      id: "add_hours",
      tone: "grow",
      title: `Mốc ${cpLabel}: thêm khoảng ${Math.ceil(hrs)} giờ live (+${Math.round(checkpoint.pct * 100)}% giờ còn lại, ≈ ${Math.ceil(hrs / slotHours)} ca ${slotHours}h)`,
      detail: `${checkpoint.capped ? `Để đạt target cần thêm +${Math.round(checkpoint.needPct * 100)}% giờ — vượt giới hạn +${Math.round((x.checkpointCap ?? 0.3) * 100)}%, nên thêm tối đa +${Math.round((x.checkpointCap ?? 0.3) * 100)}% và báo brand sớm khả năng hụt (thêm đủ thì dự báo ≈ ${fmtVndShort(checkpoint.projectedAfter)}). ` : `Thêm đủ thì dự báo ≈ ${fmtVndShort(checkpoint.projectedAfter)} (đạt target). `}${bestBlock ? `Ưu tiên khung ${SLOT_BLOCK_LABEL[bestBlock.block].toLowerCase()} — chỉ số ${bestBlock.idx.toLocaleString("vi-VN", { maximumFractionDigits: 2 })} so với ngày Daily (đã kiểm chứng trên các tháng trước).` : "Chưa đủ dữ liệu để chỉ ra khung giờ tốt hơn."}${slotText}`,
      slots: picked,
      gmv: checkpoint.projectedAfter - o.projected,
      hours: Math.ceil(hrs),
      basis: `Thiếu ${fmtVndShort(gap)} trên dự báo ${fmtVndShort(futureForecast)} của ${h1(remainingHours)}h còn lại; giờ cần = ((còn lại + thiếu) ÷ còn lại)^(1 ÷ hệ số co giãn) − 1; ${elNote}. Ba mốc điều chỉnh mỗi tháng: sau đợt D-Day, sau Mid-Month, ngày 20.`
    });
  }
  // 6. GMV/giờ cần trên giờ còn lại.
  const needFuture = o.target ? o.target.total - (o.actual + missingPast.reduce((a, p) => a + p.forecast, 0)) : null;
  const needRate = needFuture != null && remainingHours > 0 ? Math.max(0, needFuture) / remainingHours : null;
  if (adding && needRate != null && blendedRate && blendedRate > 0) {
    const up = needRate / blendedRate - 1;
    levers.push({
      id: "rate_needed",
      tone: "info",
      title: `Nếu giữ nguyên lịch: cần GMV/giờ cao hơn ${Math.round(up * 100)}%`,
      detail: up > 0.25 ? "Mức tăng này khó đạt chỉ bằng kịch bản/ưu đãi — nên kèm thêm giờ hoặc báo brand sớm rủi ro hụt target." : "Có thể đạt bằng ưu đãi và kịch bản chốt ở các ca còn lại.",
      gmv: null,
      hours: null,
      basis: `Cần ${fmtVndShort(needRate)}/giờ trên ${h1(remainingHours)}h còn lại, dự báo ${fmtVndShort(blendedRate)}/giờ.`
    });
  }

  if (!adding && gap != null && o.target && marginalDaily && marginalDaily > 0) {
    // 7. Đủ/vượt: mở rộng.
    const per = slotHours * marginalDaily;
    if (landing.key === "safe") {
      levers.push({
        id: "scale_hours",
        tone: "grow",
        title: `Mở rộng: mỗi ca ${slotHours}h thêm ≈ ${fmtVndShort(per)} GMV`,
        detail: `${bestBlock ? `Khung ${SLOT_BLOCK_LABEL[bestBlock.block].toLowerCase()} đang tốt nhất (chỉ số ${bestBlock.idx.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}). ` : ""}Chi phí và lợi nhuận của giờ thêm sẽ tính được khi đã nhập commission và rate.`,
        gmv: per,
        hours: slotHours,
        basis: `GMV/giờ ngày Daily 28 ngày × hệ số co giãn; ${elNote}.`
      });
      if (landing.ratio != null && landing.ratio >= 1.15) {
        levers.push({
          id: "raise_target",
          tone: "info",
          title: `Dự báo vượt target ${Math.round((landing.ratio - 1) * 100)}% — cân nhắc đề xuất brand nâng target`,
          detail: "Nâng target giữa tháng giúp run-rate phản ánh đúng mục tiêu và mở thêm ngân sách giờ live.",
          gmv: null,
          hours: null,
          basis: "Dự báo ÷ target; vùng tin cậy nằm trên target."
        });
      }
    } else {
      levers.push({
        id: "keep_pace",
        tone: "info",
        title: "Giữ tiến độ hiện tại, chưa cần thêm giờ — nhưng chưa chắc chắn",
        detail: "Dự báo đạt target nhưng vùng tin cậy vẫn xuống dưới target. Xếp đủ người cho các ca còn mở và cập nhật số liệu ca đã live trước khi cân nhắc mở rộng.",
        gmv: null,
        hours: null,
        basis: "Xác suất đạt target dưới 80%."
      });
    }
  }

  const order: Record<LeverTone, number> = { fix: 0, grow: 1, info: 2 };
  levers.sort((a, b) => order[a.tone] - order[b.tone] || (b.gmv ?? 0) - (a.gmv ?? 0));
  return { mode, landing: landing.key, gap, remainingHours, needRate, blendedRate, marginalRate: marginalDaily, futureForecast, elasticity: el, levers, checkpoints, checkpoint };
}

export interface WhatIf {
  addHours: number;
  /** Đổi GMV/giờ của các ca còn lại, đơn vị phần trăm (10 = +10%). */
  ratePct: number;
}

/**
 * Thử một kịch bản: thêm giờ live và/hoặc đổi GMV/giờ phần còn lại. Dải tin cậy tính lại theo phần còn lại MỚI.
 * Giờ thêm trả theo GMV/giờ × co giãn (không phải GMV/giờ trung bình).
 */
export function applyWhatIf(o: MonthOutlook, plan: HandlingPlan, w: WhatIf): { projected: number; landing: Landing } {
  const projected = o.projected + w.addHours * (plan.marginalRate ?? 0) + (plan.futureForecast * w.ratePct) / 100;
  const half = coneHalf(o.actual, projected, o.coneCoef);
  return { projected, landing: landingOf({ actual: o.actual, projected, projectionMethod: o.projectionMethod, target: o.target, coneCoef: o.coneCoef }, half) };
}
