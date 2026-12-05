import { BrandContract, BrandMonthlyCommitment, LiveSession, ShiftSlot } from "../../types";
import { sessionDurationHours } from "../pnl";
import { OT_MAX_MIN, isUnconfirmedPast } from "../sessionStatus";
import { platformOf, brandPlatformKey } from "../reportPlatform";

// Giai đoạn 4 của tầng dữ liệu gốc mới: đối chiếu CAM KẾT (brand ký bao nhiêu giờ/tháng) với
// THỰC TẾ + ĐANG XẾP. Giai đoạn 3 trả lời "host nào làm tốt", tầng này trả lời câu đứng trước nó:
// "tháng này còn thiếu bao nhiêu giờ phải xếp cho brand nào".
//
// ====================================================================================
// GIỜ NÀO ĐƯỢC TÍNH VÀO CAM KẾT — quyết định quan trọng nhất của file này
// ====================================================================================
// Từ 24/10/2026 (user chốt khi duyệt Điều Phối Lịch Live): GIỜ LIVE THẬT (`liveHoursOf`). Trước đó là giờ ca theo lịch, nên ca
// tắt sớm vẫn tính là đã giao đủ — đo T10: 29/224 ca tắt sớm > 15 phút, mất 26 giờ, không màn nào thấy. Ca chưa có giờ live thật
// (chưa up file / Shopee gõ tay) tạm tính theo lịch và đếm riêng ở `deliveredEstimatedSessions`. OT (vào trễ thì cuối ca tự bù)
// được tính, trừ khi lệch quá `OT_MAX_MIN` (nhiều khả năng room chưa tách ca) — khi đó lấy giờ lịch.
//
// Doanh thu brand theo giờ (`computeSessionPnl`, Kế Toán) VẪN tính giờ theo lịch — đổi cách tính tiền là quyết định riêng.
// Giờ theo lịch của ca đã giao vẫn giữ ở `deliveredPlannedHours` để đối chiếu.
// ====================================================================================

export type CommitmentStatus = "no_commitment" | "met" | "on_track" | "at_risk" | "behind";

export interface CommitmentProgress {
  brandId: string;
  brandName: string;
  /** Sàn của cam kết (0141) — giờ đã giao / đã xếp chỉ đếm ca cùng sàn. */
  platform: "TikTok" | "Shopee";
  periodMonth: string; // "YYYY-MM-01"
  committedHours: number;
  committedGmv?: number;
  isOverride: boolean;

  // Giờ LIVE THẬT của ca ĐÃ diễn ra (Completed/Live Now) — `liveHoursOf`; ca chưa có giờ live thật tính theo lịch.
  deliveredHours: number;
  deliveredSessions: number;
  // Cùng các ca đó nhưng tính theo lịch — để thấy giờ mất vì tắt sớm (deliveredPlannedHours − deliveredHours).
  deliveredPlannedHours: number;
  // Ca đã giao chưa có giờ live thật (tạm tính theo lịch).
  deliveredEstimatedSessions: number;
  // Giờ ca theo lịch của ca CÒN CHƯA diễn ra trong tháng (Upcoming).
  scheduledHours: number;
  scheduledSessions: number;
  // Ca đã qua giờ mà KHÔNG có bằng chứng diễn ra (không số/report/giờ live) — audit workflow 2026-10-04 #5.
  // Không vào deliveredHours (ca không ai đi trước đây vẫn được tính là đã giao) và không vào plannedTotalHours;
  // ops xác nhận (up số/nhập report) hoặc huỷ ca.
  unconfirmedHours: number;
  unconfirmedSessions: number;
  // Tổng đã cam chắc có: đã chạy + đã lên lịch. Đây là số để so với cam kết.
  plannedTotalHours: number;
  // > 0 = còn thiếu bấy nhiêu giờ PHẢI XẾP THÊM. <= 0 = đã đủ/vượt.
  gapHours: number;

  // Đối chiếu độ tin: giờ live thật từ snapshot + số ca thật sự có snapshot.
  actualLiveHours: number;
  sessionsWithRealHours: number;

  deliveredGmv: number;
  gmvGap?: number;

  // Phần tháng đã trôi qua (0..1) và dự phóng theo nhịp hiện tại.
  elapsedFraction: number;
  pacedProjectionHours: number;
  // Đã sang tháng sau — không mở/chốt thêm ca cho tháng này được nữa. KHÁC `elapsedFraction >= 1`,
  // vốn đúng 1.0 ngay từ ngày CUỐI của tháng đang chạy (xem statusOf).
  monthClosed: boolean;

  status: CommitmentStatus;
}

// Ngày hôm nay theo giờ VN. Không dùng toISOString() (ra giờ UTC — lúc 0-7h sáng VN sẽ trả về
// ngày hôm trước, đầu tháng thì trả về nhầm cả THÁNG trước và làm lệch toàn bộ run-rate).
export function todayVn(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

export function monthKeyOf(dateStr: string): string {
  return `${dateStr.slice(0, 7)}-01`;
}

export function daysInMonth(periodMonth: string): number {
  const [y, m] = periodMonth.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// Ca bị huỷ không giao giờ nào cho brand và cũng không còn là kế hoạch — loại khỏi mọi phép đếm.
// Khác `isCountable` của hostPerformance.ts: ở đó ca không có số liệu bị loại vì không nói lên
// hiệu suất, còn ở đây ca lên sóng mà GMV = 0 VẪN giao đủ giờ cho brand nên vẫn phải đếm.
//
// Ca Completed chỉ là "đã giao" khi có bằng chứng diễn ra (`isUnconfirmedPast` = không có). Role brand ở tháng
// chưa phát hành không thấy số (view che) ⇒ dựa vào cờ `liveEvidence` của view (0178) — xem isUnconfirmedPast.
export function isDelivered(s: LiveSession): boolean {
  return s.status === "Live Now" || (s.status === "Completed" && !isUnconfirmedPast(s));
}

export function isScheduled(s: LiveSession): boolean {
  return s.status === "Upcoming";
}

export function plannedHoursOf(s: LiveSession): number {
  return sessionDurationHours(s.startTime, s.endTime);
}

/** Giờ live thật của một ca (giờ tính cam kết, 24/10). `null` = chưa có giờ live thật (ca nạp bù: giờ lịch sinh từ room nên là giờ thật). */
export function realLiveHoursOf(s: LiveSession): number | null {
  const planned = plannedHoursOf(s);
  if (s.isBackfill) return planned;
  const m = s.liveDurationMinutes ?? 0;
  if (!(m > 0)) return null;
  return m - planned * 60 > OT_MAX_MIN ? planned : m / 60;
}

/** Giờ tính cam kết: giờ live thật, chưa có thì giờ theo lịch. */
export function liveHoursOf(s: LiveSession): number {
  return realLiveHoursOf(s) ?? plannedHoursOf(s);
}

// 0 = tháng chưa tới, 1 = tháng đã xong, ở giữa = đang chạy tới ngày thứ N.
export function elapsedFractionOf(periodMonth: string, today: string = todayVn()): number {
  const currentMonth = monthKeyOf(today);
  if (periodMonth < currentMonth) return 1;
  if (periodMonth > currentMonth) return 0;
  return Number(today.slice(8, 10)) / daysInMonth(periodMonth);
}

function statusOf(committed: number, delivered: number, plannedTotal: number, monthClosed: boolean): CommitmentStatus {
  if (committed <= 0) return "no_commitment";
  if (delivered >= committed) return "met";
  // Tháng đã đóng: không xếp thêm được nữa, chỉ còn so cái đã giao. Điều kiện này trước đây là
  // `elapsedFraction >= 1`, mà phân số đó chạm đúng 1.0 ngay NGÀY CUỐI THÁNG — nên 31/10 lật từ
  // "on_track" sang "behind" với y nguyên dữ liệu của 30/10, trong khi ca xếp cho chính ngày 31 còn
  // chưa lên sóng. Tháng chỉ thật sự đóng khi đã sang tháng sau.
  if (monthClosed) return "behind";
  if (plannedTotal >= committed) return "on_track";
  if (plannedTotal >= committed * 0.9) return "at_risk";
  return "behind";
}

export function computeCommitmentProgress(
  commitment: BrandMonthlyCommitment,
  brandName: string,
  sessions: LiveSession[],
  today: string = todayVn()
): CommitmentProgress {
  const platform = platformOf(commitment);
  const inScope = sessions.filter(
    (s) => s.brandId === commitment.brandId && platformOf(s) === platform && monthKeyOf(s.date) === commitment.periodMonth
  );

  let deliveredHours = 0, deliveredSessions = 0, deliveredGmv = 0, deliveredPlannedHours = 0, deliveredEstimatedSessions = 0;
  let scheduledHours = 0, scheduledSessions = 0;
  let unconfirmedHours = 0, unconfirmedSessions = 0;
  let actualLiveHours = 0, sessionsWithRealHours = 0;

  for (const s of inScope) {
    if (isDelivered(s)) {
      const real = realLiveHoursOf(s);
      deliveredHours += real ?? plannedHoursOf(s);
      deliveredPlannedHours += plannedHoursOf(s);
      if (real == null) deliveredEstimatedSessions += 1;
      deliveredSessions += 1;
      deliveredGmv += s.actualGmv ?? 0;
      if (s.liveDurationMinutes && s.liveDurationMinutes > 0) {
        actualLiveHours += s.liveDurationMinutes / 60;
        sessionsWithRealHours += 1;
      }
    } else if (isScheduled(s)) {
      scheduledHours += plannedHoursOf(s);
      scheduledSessions += 1;
    } else if (isUnconfirmedPast(s)) {
      unconfirmedHours += plannedHoursOf(s);
      unconfirmedSessions += 1;
    }
  }

  const plannedTotalHours = deliveredHours + scheduledHours;
  const elapsedFraction = elapsedFractionOf(commitment.periodMonth, today);
  const monthClosed = commitment.periodMonth < monthKeyOf(today);

  return {
    brandId: commitment.brandId,
    brandName,
    platform,
    periodMonth: commitment.periodMonth,
    committedHours: commitment.committedHours,
    committedGmv: commitment.committedGmv,
    isOverride: commitment.isOverride,
    deliveredHours,
    deliveredSessions,
    deliveredPlannedHours,
    deliveredEstimatedSessions,
    scheduledHours,
    scheduledSessions,
    unconfirmedHours,
    unconfirmedSessions,
    plannedTotalHours,
    gapHours: commitment.committedHours - plannedTotalHours,
    actualLiveHours,
    sessionsWithRealHours,
    deliveredGmv,
    gmvGap: commitment.committedGmv === undefined ? undefined : commitment.committedGmv - deliveredGmv,
    elapsedFraction,
    // Chia cho 0 khi tháng chưa bắt đầu — không có nhịp nào để suy ra, trả 0 thay vì Infinity.
    pacedProjectionHours: elapsedFraction > 0 ? deliveredHours / elapsedFraction : 0,
    monthClosed,
    status: statusOf(commitment.committedHours, deliveredHours, plannedTotalHours, monthClosed)
  };
}

export function computeAllProgress(
  commitments: BrandMonthlyCommitment[],
  brandNameById: Record<string, string>,
  sessions: LiveSession[],
  periodMonth: string,
  today: string = todayVn()
): CommitmentProgress[] {
  return commitments
    .filter((c) => c.periodMonth === periodMonth)
    .map((c) => computeCommitmentProgress(c, brandNameById[c.brandId] ?? "Brand đã xoá", sessions, today))
    .sort((a, b) => b.gapHours - a.gapHours);
}

// ====================================================================================
// Bản dùng riêng cho màn ĐĂNG KÝ & CHỐT LỊCH
// ====================================================================================
// Khác màn run-rate ở một bậc quan trọng: ca đã MỞ nhưng chưa chốt thì chưa sinh ra LiveSession
// nên `scheduledHours` không thấy nó. Ở màn xếp lịch mà bỏ qua phần này thì con số "còn thiếu" bị
// thổi phồng, ops mở thừa ca. Vì vậy tách hẳn 2 số: "còn thiếu" (so với cam kết) và "thực sự cần
// MỞ THÊM" (đã trừ phần ca đang mở chờ chốt) — số thứ hai mới là việc phải làm trên màn này.

export interface SchedulingGap extends CommitmentProgress {
  openSlotHours: number;
  openSlotCount: number;
  // > 0 = cần mở thêm bấy nhiêu giờ ca nữa. <= 0 = đã mở đủ, chỉ còn việc chốt.
  hoursStillToOpen: number;
}

// Giờ của các ca đã mở trong tháng mà CHƯA chốt, chưa bị huỷ, và CÒN MỞ ĐƯỢC (ngày chưa qua).
//
// Vì sao phải lọc theo ngày: con số này bị TRỪ khỏi "cần mở thêm", nên mỗi giờ đếm nhầm ở đây là một
// giờ ops tưởng đã lo xong. Ca mở ở ngày đã qua thì talent không đăng ký được nữa, và chính màn Đăng
// Ký & Chốt Lịch cũng không cho chốt nó: cả danh sách ca, số đếm trên ô lịch lẫn nút thao tác đều
// dùng `openFutureSlots` = `status === "open" && date >= today` (ShiftScheduling.tsx). Hàm này là chỗ
// duy nhất còn đếm cả ca quá khứ ⇒ ops mở thiếu ca, brand nhận thiếu giờ hợp đồng. Lấy `>= today` cho
// khớp đúng ngưỡng của màn đó: ca mở trong ngày hôm nay vẫn chốt được.
export function openSlotHoursByBrand(
  slots: ShiftSlot[],
  periodMonth: string,
  today: string = todayVn()
): Map<string, { hours: number; count: number }> {
  const out = new Map<string, { hours: number; count: number }>();
  for (const s of slots) {
    if (s.status !== "open") continue;
    if (!s.brandId) continue;
    if (monthKeyOf(s.date) !== periodMonth) continue;
    if (s.date < today) continue;
    // Khoá brand × sàn (0141): TikTok = brandId như cũ, Shopee = "brandId|Shopee".
    const key = brandPlatformKey(s.brandId, s.platform);
    const cur = out.get(key) ?? { hours: 0, count: 0 };
    out.set(key, {
      hours: cur.hours + sessionDurationHours(s.startTime, s.endTime),
      count: cur.count + 1
    });
  }
  return out;
}

export function computeSchedulingGaps(
  commitments: BrandMonthlyCommitment[],
  brandNameById: Record<string, string>,
  sessions: LiveSession[],
  slots: ShiftSlot[],
  periodMonth: string,
  today: string = todayVn()
): SchedulingGap[] {
  const openBy = openSlotHoursByBrand(slots, periodMonth, today);
  return computeAllProgress(commitments, brandNameById, sessions, periodMonth, today)
    .map((p) => {
      const open = openBy.get(brandPlatformKey(p.brandId, p.platform)) ?? { hours: 0, count: 0 };
      return {
        ...p,
        openSlotHours: open.hours,
        openSlotCount: open.count,
        hoursStillToOpen: p.gapHours - open.hours
      };
    })
    .sort((a, b) => b.hoursStillToOpen - a.hoursStillToOpen);
}

// ====================================================================================
// Cam kết của MỘT tháng — chỗ nhập duy nhất là Kế Hoạch Tháng (gộp cấu hình 06/10)
// ====================================================================================
// Điều khoản hợp đồng (giờ/GMV mỗi tháng, từ tháng nào tới tháng nào) nhập ở CRM; lưu hợp đồng là app tự sinh
// dòng cam kết từng tháng. Số của riêng một tháng (brand mua thêm/bớt giờ) sửa ở Kế Hoạch Tháng — lúc lập lịch cho
// chính tháng đó. Trước 06/10 có module "Cam Kết Hợp Đồng" riêng VÀ ô "giờ cần xếp" ở Kế Hoạch Tháng không lưu.

/** Hợp đồng ĐANG HIỆU LỰC của brand × sàn phủ tháng `periodMonth` ("YYYY-MM-01"). Nháp / đã kết thúc không tính. */
export function contractCovering(
  contracts: BrandContract[],
  brandId: string,
  platform: "TikTok" | "Shopee",
  periodMonth: string
): BrandContract | undefined {
  return contracts
    .filter(
      (c) =>
        c.brandId === brandId &&
        platformOf(c) === platform &&
        c.status === "active" &&
        c.startMonth <= periodMonth &&
        (!c.endMonth || c.endMonth >= periodMonth)
    )
    .sort((a, b) => b.startMonth.localeCompare(a.startMonth))[0];
}

function addMonths(periodMonth: string, n: number): string {
  const [y, m] = periodMonth.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/**
 * Mốc sinh cam kết cho hợp đồng CHƯA có tháng kết thúc (DB bắt buộc có mốc): tới hết tháng sau nữa — đủ để Kế Hoạch
 * Tháng lập trước một tháng — và không trước tháng bắt đầu. Hợp đồng có tháng kết thúc ⇒ undefined (DB sinh tới đó).
 * Tháng xa hơn: Kế Hoạch Tháng ghi dòng của tháng đó khi lưu (lấy mặc định từ hợp đồng).
 */
export function generateThroughMonth(contract: Pick<BrandContract, "startMonth" | "endMonth">, today: string = todayVn()): string | undefined {
  if (contract.endMonth) return undefined;
  const through = addMonths(monthKeyOf(today), 2);
  return through < contract.startMonth ? contract.startMonth : through;
}

export interface MonthCommitment {
  hours: number;
  gmv?: number;
  /** month = sửa riêng tháng này ở Kế Hoạch Tháng · contract = theo hợp đồng (đã sinh hoặc chưa) · none = chưa có gì. */
  source: "month" | "contract" | "none";
  row?: BrandMonthlyCommitment;
  contract?: BrandContract;
}

/** Cam kết đang áp dụng cho brand × sàn × tháng: dòng tháng (nếu có) thắng điều khoản hợp đồng. */
export function monthCommitmentOf(
  commitments: BrandMonthlyCommitment[],
  contracts: BrandContract[],
  brandId: string,
  platform: "TikTok" | "Shopee",
  periodMonth: string
): MonthCommitment {
  const row = commitments.find((c) => c.brandId === brandId && platformOf(c) === platform && c.periodMonth === periodMonth);
  const contract = contractCovering(contracts, brandId, platform, periodMonth);
  // 05/12 (user: "cam kết giờ thay đổi mỗi tháng, GMV cũng vậy"): cam kết là số CỦA THÁNG, nhập ở Kế Hoạch Tháng / Mở tháng.
  // Hợp đồng (dựng từ bản điều khoản) không còn mang giờ / GMV ⇒ có dòng tháng thì dùng, không thì chưa có. Dòng cũ do app sinh
  // từ hợp đồng (is_override = false) vẫn là số thật của tháng đó.
  if (row) return { hours: row.committedHours, gmv: row.committedGmv, source: "month", row, contract };
  if (contract && contract.monthlyHours > 0) return { hours: contract.monthlyHours, gmv: contract.monthlyGmv, source: "contract", row, contract };
  return { hours: 0, source: "none", contract };
}
