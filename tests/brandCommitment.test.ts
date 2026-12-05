// Cam kết hợp đồng (src/lib/performance/brandCommitment.ts) — 247 dòng thuần, chưa test nào chạm tới
// (đo 2026-10-01). Module này nuôi 3 màn: Kế Hoạch Tháng + Toàn Cảnh Brand (agency), bản chỉ-đọc cho brand
// (BrandCommitmentView), và cột "Cam kết" của Toàn Cảnh Brand — cộng thêm khối "cần mở thêm bao nhiêu
// giờ" trên màn Đăng Ký & Chốt Lịch. Từ 24/10 cam kết đếm GIỜ LIVE THẬT (hoá đơn vẫn theo giờ lịch — xem đầu module),
// sai ở đây là sai số giờ giao cho khách.
import { expect, test } from "vitest";
import {
  contractCovering,
  generateThroughMonth,
  monthCommitmentOf,
  computeAllProgress,
  computeCommitmentProgress,
  computeSchedulingGaps,
  daysInMonth,
  elapsedFractionOf,
  isDelivered,
  isScheduled,
  liveHoursOf,
  monthKeyOf,
  openSlotHoursByBrand,
  plannedHoursOf,
  realLiveHoursOf
} from "../src/lib/performance/brandCommitment";
import { BrandContract, BrandMonthlyCommitment, LiveSession, ShiftSlot } from "../src/types";

const P = "2026-10-01";
const B1 = "brand-crocs";

const commit = (brandId: string, committedHours: number, extra: Partial<BrandMonthlyCommitment> = {}): BrandMonthlyCommitment => ({
  id: `c-${brandId}`,
  brandId,
  periodMonth: P,
  committedHours,
  isOverride: false,
  ...extra
});

function ses(
  id: string,
  date: string,
  startTime: string,
  endTime: string,
  status: LiveSession["status"],
  extra: Partial<LiveSession> = {}
): LiveSession {
  return {
    id,
    title: id,
    brandId: B1,
    brandName: "CROCS",
    shopTikTokHandle: "",
    monthPublished: true,
    studioId: "",
    studioName: "",
    hostId: "",
    hostName: "",
    assistantName: "",
    coHostName: "",
    platform: "TikTok",
    date,
    startTime,
    endTime,
    status,
    targetGmv: 0,
    actualGmv: 0,
    totalOrders: 0,
    avgWatchTimeSeconds: 0,
    peakViewers: 0,
    totalViews: 0,
    ctrAvg: 0,
    cvrAvg: 0,
    // Ca "Completed" trong các test dưới là ca ĐÃ CHẠY (có số lúc giao ca). Ca quá giờ không bằng chứng gì là
    // một loại khác — "chờ xác nhận" (audit workflow 2026-10-04 #5), có test riêng ở cuối file.
    ...(status === "Completed" ? { dataSource: "live_snapshot" as const } : {}),
    ...extra
  } as LiveSession;
}

function slot(id: string, date: string, startTime: string, endTime: string, extra: Partial<ShiftSlot> = {}): ShiftSlot {
  return {
    id,
    date,
    startTime,
    endTime,
    brandId: B1,
    brandName: "CROCS",
    platform: "TikTok",
    studioName: "",
    notes: "",
    status: "open",
    ...extra
  };
}

// ── mốc thời gian ─────────────────────────────────────────────────────────────────────────────────

test("monthKeyOf / daysInMonth, kể cả tháng 2 năm nhuận", () => {
  expect(monthKeyOf("2026-10-05")).toBe("2026-10-01");
  expect(daysInMonth("2026-10-01")).toBe(31);
  expect(daysInMonth("2026-11-01")).toBe(30);
  expect(daysInMonth("2026-02-01")).toBe(28);
  expect(daysInMonth("2028-02-01")).toBe(29);
});

test("elapsedFractionOf: tháng trước = 1, tháng sau = 0, tháng này = ngày/số ngày", () => {
  expect(elapsedFractionOf(P, "2026-11-02")).toBe(1);
  expect(elapsedFractionOf(P, "2026-09-30")).toBe(0);
  expect(elapsedFractionOf(P, "2026-10-01")).toBeCloseTo(1 / 31, 6);
  expect(elapsedFractionOf(P, "2026-10-31")).toBe(1);
});

// ── phân loại ca ──────────────────────────────────────────────────────────────────────────────────

test("ca huỷ không phải đã giao, cũng không phải đã xếp", () => {
  const cancelled = ses("x", "2026-10-05", "09:00", "11:00", "Cancelled");
  expect(isDelivered(cancelled)).toBe(false);
  expect(isScheduled(cancelled)).toBe(false);
});

test("'Live Now' tính là ĐÃ GIAO, 'Upcoming' tính là ĐÃ XẾP", () => {
  expect(isDelivered(ses("a", "2026-10-05", "09:00", "11:00", "Live Now"))).toBe(true);
  expect(isDelivered(ses("b", "2026-10-05", "09:00", "11:00", "Completed"))).toBe(true);
  expect(isScheduled(ses("c", "2026-10-05", "09:00", "11:00", "Upcoming"))).toBe(true);
});

test("giờ cam kết là giờ LIVE THẬT (user chốt 24/10), giờ lịch giữ để đối chiếu", () => {
  const s = ses("a", "2026-10-05", "09:00", "11:00", "Completed", { liveDurationMinutes: 45 });
  expect(plannedHoursOf(s)).toBe(2);
  const p = computeCommitmentProgress(commit(B1, 10), "CROCS", [s], "2026-10-20");
  expect(p.deliveredHours).toBe(0.75); // tắt sớm: chỉ 45 phút được tính
  expect(p.deliveredPlannedHours).toBe(2);
  expect(p.deliveredEstimatedSessions).toBe(0);
  expect(p.actualLiveHours).toBe(0.75);
  expect(p.sessionsWithRealHours).toBe(1);
  expect(p.gapHours).toBe(9.25);
});

test("giờ live: ca chưa có giờ thật tính theo lịch, OT hợp lý được tính, OT quá 3 giờ lấy giờ lịch, ca nạp bù = giờ lịch", () => {
  expect(realLiveHoursOf(ses("a", "2026-10-05", "09:00", "11:00", "Completed"))).toBeNull();
  expect(liveHoursOf(ses("a", "2026-10-05", "09:00", "11:00", "Completed"))).toBe(2);
  expect(liveHoursOf(ses("b", "2026-10-05", "09:00", "11:00", "Completed", { liveDurationMinutes: 135 }))).toBe(2.25);
  expect(liveHoursOf(ses("c", "2026-10-05", "09:00", "11:00", "Completed", { liveDurationMinutes: 320 }))).toBe(2);
  expect(liveHoursOf(ses("d", "2026-10-05", "09:00", "11:00", "Completed", { isBackfill: true, liveDurationMinutes: 90 }))).toBe(2);
  const p = computeCommitmentProgress(commit(B1, 10), "CROCS", [ses("a", "2026-10-05", "09:00", "11:00", "Completed", { actualGmv: 5 })], "2026-10-20");
  expect(p.deliveredHours).toBe(2);
  expect(p.deliveredEstimatedSessions).toBe(1);
});

// ── computeCommitmentProgress ─────────────────────────────────────────────────────────────────────

test("chỉ tính ca của ĐÚNG brand và ĐÚNG tháng", () => {
  const sessions = [
    ses("in", "2026-10-05", "09:00", "11:00", "Completed"),
    ses("khac-thang", "2026-09-05", "09:00", "11:00", "Completed"),
    ses("khac-brand", "2026-10-06", "09:00", "11:00", "Completed", { brandId: "brand-vera" })
  ];
  const p = computeCommitmentProgress(commit(B1, 10), "CROCS", sessions, "2026-10-20");
  expect(p.deliveredSessions).toBe(1);
  expect(p.deliveredHours).toBe(2);
});

test("gapHours = cam kết − (đã chạy + đã chốt chưa chạy), ca huỷ không được đếm", () => {
  const sessions = [
    ses("d1", "2026-10-05", "08:00", "18:00", "Completed"), // 10h
    ses("u1", "2026-10-25", "08:00", "14:00", "Upcoming"), // 6h
    ses("c1", "2026-10-26", "08:00", "18:00", "Cancelled") // 0
  ];
  const p = computeCommitmentProgress(commit(B1, 20), "CROCS", sessions, "2026-10-20");
  expect(p.deliveredHours).toBe(10);
  expect(p.scheduledHours).toBe(6);
  expect(p.plannedTotalHours).toBe(16);
  expect(p.gapHours).toBe(4);
});

test("gmvGap là undefined khi hợp đồng không cam kết GMV", () => {
  const s = [ses("d1", "2026-10-05", "08:00", "18:00", "Completed", { actualGmv: 500 })];
  expect(computeCommitmentProgress(commit(B1, 10), "CROCS", s, "2026-10-20").gmvGap).toBeUndefined();
  const withGmv = computeCommitmentProgress(commit(B1, 10, { committedGmv: 2000 }), "CROCS", s, "2026-10-20");
  expect(withGmv.deliveredGmv).toBe(500);
  expect(withGmv.gmvGap).toBe(1500);
});

test("pacedProjection trả 0 (không phải Infinity) khi tháng chưa bắt đầu", () => {
  const p = computeCommitmentProgress(commit(B1, 100), "CROCS", [], "2026-09-15");
  expect(p.elapsedFraction).toBe(0);
  expect(p.pacedProjectionHours).toBe(0);
  expect(Number.isFinite(p.pacedProjectionHours)).toBe(true);
});

// ── trạng thái ────────────────────────────────────────────────────────────────────────────────────

const statusOf = (committed: number, deliveredH: number, scheduledH: number, today: string) =>
  computeCommitmentProgress(
    commit(B1, committed),
    "CROCS",
    [
      ...(deliveredH > 0 ? [ses("d", "2026-10-02", "00:00", `${`${deliveredH}`.padStart(2, "0")}:00`, "Completed")] : []),
      ...(scheduledH > 0 ? [ses("u", "2026-10-28", "00:00", `${`${scheduledH}`.padStart(2, "0")}:00`, "Upcoming")] : [])
    ],
    today
  ).status;

test("trạng thái: chưa cam kết / đã đủ / đúng tiến độ / sát ngưỡng / hụt", () => {
  expect(statusOf(0, 0, 0, "2026-10-15")).toBe("no_commitment");
  expect(statusOf(10, 10, 0, "2026-10-15")).toBe("met");
  expect(statusOf(20, 5, 15, "2026-10-15")).toBe("on_track");
  expect(statusOf(20, 5, 13, "2026-10-15")).toBe("at_risk"); // 18/20 = 90%
  expect(statusOf(20, 5, 5, "2026-10-15")).toBe("behind");
});

test("tháng ĐÃ ĐÓNG mà chưa giao đủ thì là hụt, dù đã từng xếp đủ", () => {
  expect(statusOf(20, 5, 15, "2026-11-03")).toBe("behind");
});

test("NGÀY CUỐI THÁNG chưa phải tháng đã đóng — ca của chính hôm đó vẫn còn chạy", () => {
  // Cùng một dữ liệu: 30/10 ra "on_track", nên 31/10 cũng phải "on_track". Bản cũ lật sang "behind"
  // chỉ vì elapsedFraction chạm đúng 1.0 ngày cuối, trong khi `statusOf` hiểu elapsed>=1 là "tháng đã
  // đóng, không xếp thêm được nữa" — ngày 31 thì mệnh đề đó sai, và ca ngày 31 còn chưa lên sóng.
  expect(statusOf(20, 5, 15, "2026-10-30")).toBe("on_track");
  expect(statusOf(20, 5, 15, "2026-10-31")).toBe("on_track");
  expect(statusOf(20, 5, 13, "2026-10-31")).toBe("at_risk");
  // Sang tháng sau thì mới thật sự đóng.
  expect(statusOf(20, 5, 15, "2026-11-01")).toBe("behind");
});

// ── computeAllProgress ────────────────────────────────────────────────────────────────────────────

test("computeAllProgress lọc đúng tháng, xếp brand thiếu nhiều nhất lên đầu", () => {
  const commitments = [
    commit("b-it", 10),
    commit("b-nhieu", 100),
    commit("b-thang-khac", 999, { periodMonth: "2026-09-01" })
  ];
  const rows = computeAllProgress(commitments, { "b-it": "Ít", "b-nhieu": "Nhiều" }, [], P, "2026-10-20");
  expect(rows.map((r) => r.brandId)).toEqual(["b-nhieu", "b-it"]);
});

test("brand bị xoá vẫn hiện dòng, có nhãn thay vì tên rỗng", () => {
  const rows = computeAllProgress([commit("b-mat", 10)], {}, [], P, "2026-10-20");
  expect(rows[0].brandName).toBe("Brand đã xoá");
});

// ── Cam kết một tháng: hợp đồng (CRM) là mặc định, dòng tháng sửa ở Kế Hoạch Tháng thắng ─────────────────
const contract = (over: Partial<BrandContract> = {}): BrandContract => ({
  id: "hd1", brandId: B1, platform: "TikTok", startMonth: "2026-09-01", endMonth: "2026-12-01", monthlyHours: 100, monthlyGmv: 2_000_000_000, status: "active", ...over
});

test("contractCovering: chỉ hợp đồng đang hiệu lực, đúng sàn, phủ tháng", () => {
  expect(contractCovering([contract()], B1, "TikTok", P)?.id).toBe("hd1");
  expect(contractCovering([contract({ status: "draft" })], B1, "TikTok", P)).toBeUndefined();
  expect(contractCovering([contract({ status: "ended" })], B1, "TikTok", P)).toBeUndefined();
  expect(contractCovering([contract({ platform: "Shopee" })], B1, "TikTok", P)).toBeUndefined();
  expect(contractCovering([contract({ endMonth: "2026-09-01" })], B1, "TikTok", P)).toBeUndefined();
  expect(contractCovering([contract({ endMonth: undefined })], B1, "TikTok", P)?.id).toBe("hd1");
  // Hai hợp đồng chồng tháng: hợp đồng ký sau thắng.
  expect(contractCovering([contract(), contract({ id: "hd2", startMonth: "2026-10-01" })], B1, "TikTok", P)?.id).toBe("hd2");
});

test("monthCommitmentOf: cam kết là số của THÁNG (05/12) — dòng tháng nào cũng thắng; hợp đồng có giờ (dữ liệu cũ) chỉ dùng khi tháng chưa có dòng", () => {
  expect(monthCommitmentOf([commit(B1, 80)], [contract()], B1, "TikTok", P)).toMatchObject({ hours: 80, source: "month" });
  expect(monthCommitmentOf([{ ...commit(B1, 120), isOverride: true }], [contract()], B1, "TikTok", P)).toMatchObject({ hours: 120, source: "month" });
  expect(monthCommitmentOf([commit(B1, 80)], [], B1, "TikTok", P)).toMatchObject({ hours: 80, source: "month" });
  expect(monthCommitmentOf([], [contract()], B1, "TikTok", P)).toMatchObject({ hours: 100, source: "contract" });
  expect(monthCommitmentOf([], [{ ...contract(), monthlyHours: 0, monthlyGmv: undefined }], B1, "TikTok", P)).toMatchObject({ hours: 0, source: "none" });
  expect(monthCommitmentOf([], [], B1, "TikTok", P)).toMatchObject({ hours: 0, source: "none" });
});

test("generateThroughMonth: hợp đồng mở thì sinh tới hết tháng sau nữa, không trước tháng bắt đầu", () => {
  expect(generateThroughMonth({ startMonth: "2026-09-01", endMonth: "2026-12-01" }, "2026-10-06")).toBeUndefined();
  expect(generateThroughMonth({ startMonth: "2026-09-01" }, "2026-10-06")).toBe("2026-12-01");
  expect(generateThroughMonth({ startMonth: "2026-11-01" }, "2026-11-30")).toBe("2027-01-01");
  expect(generateThroughMonth({ startMonth: "2027-06-01" }, "2026-10-06")).toBe("2027-06-01");
});

// ── MỞ THÊM BAO NHIÊU GIỜ: ca chờ đăng ký ở ngày đã qua ───────────────────────────────────────────
// `ShiftScheduling.tsx` chỗ nào cũng dùng `openFutureSlots` (`status === "open" && date >= today`):
// danh sách ca (dòng 296), đếm ô lịch (630/633), nút thao tác trên ca (820). Riêng hàm tính "cần mở
// thêm" lại đếm MỌI ca mở kể cả ngày đã qua — ca mà chính màn đó không cho chốt và không cho thấy.
// Hệ quả: ops được bảo "cần mở thêm ít hơn thực tế" ⇒ mở thiếu ca ⇒ brand nhận thiếu giờ hợp đồng.

test("ca chờ đăng ký ở ngày ĐÃ QUA không được trừ vào 'cần mở thêm'", () => {
  const slots = [
    slot("qua", "2026-10-02", "08:00", "18:00"), // 10h, đã qua — không ai đăng ký được nữa
    slot("toi", "2026-10-25", "08:00", "14:00") // 6h, còn mở được
  ];
  const g = computeSchedulingGaps([commit(B1, 100)], { [B1]: "CROCS" }, [], slots, P, "2026-10-20")[0];
  expect(g.gapHours).toBe(100);
  expect(g.openSlotHours).toBe(6);
  expect(g.openSlotCount).toBe(1);
  expect(g.hoursStillToOpen).toBe(94);
});

test("ca mở ĐÚNG HÔM NAY vẫn được tính — hôm nay chưa qua", () => {
  const g = computeSchedulingGaps(
    [commit(B1, 100)],
    { [B1]: "CROCS" },
    [],
    [slot("homnay", "2026-10-20", "08:00", "18:00")],
    P,
    "2026-10-20"
  )[0];
  expect(g.openSlotHours).toBe(10);
  expect(g.hoursStillToOpen).toBe(90);
});

test("openSlotHoursByBrand: bỏ ca đã chốt, ca huỷ, ca không gắn brand, ca tháng khác", () => {
  const slots = [
    slot("ok", "2026-10-25", "08:00", "14:00"),
    slot("chot", "2026-10-25", "14:00", "20:00", { status: "finalized" }),
    slot("huy", "2026-10-26", "08:00", "14:00", { status: "cancelled" }),
    slot("khong-brand", "2026-10-26", "08:00", "14:00", { brandId: undefined }),
    slot("thang-khac", "2026-11-02", "08:00", "14:00")
  ];
  const m = openSlotHoursByBrand(slots, P, "2026-10-20");
  expect(m.get(B1)).toEqual({ hours: 6, count: 1 });
  expect(m.size).toBe(1);
});

test("computeSchedulingGaps xếp brand cần MỞ THÊM nhiều nhất lên đầu", () => {
  const commitments = [commit("b-a", 50), commit("b-b", 50)];
  const slots = [
    { ...slot("sa", "2026-10-25", "08:00", "18:00"), brandId: "b-a" },
    { ...slot("sb1", "2026-10-25", "08:00", "18:00"), brandId: "b-b" },
    { ...slot("sb2", "2026-10-26", "08:00", "18:00"), brandId: "b-b" }
  ];
  const rows = computeSchedulingGaps(commitments, { "b-a": "A", "b-b": "B" }, [], slots, P, "2026-10-20");
  expect(rows.map((r) => r.brandId)).toEqual(["b-a", "b-b"]);
  expect(rows[0].hoursStillToOpen).toBe(40);
  expect(rows[1].hoursStillToOpen).toBe(30);
});

test("monthClosed: chỉ true khi đã sang tháng sau, KHÔNG phải ngày cuối tháng", () => {
  const p = (today: string) => computeCommitmentProgress(commit(B1, 10), "CROCS", [], today).monthClosed;
  expect(p("2026-10-30")).toBe(false);
  expect(p("2026-10-31")).toBe(false);
  expect(p("2026-11-01")).toBe(true);
  expect(p("2026-09-20")).toBe(false); // tháng chưa tới cũng chưa đóng
});

// ── Audit workflow 2026-10-04 #5: ca quá giờ KHÔNG có bằng chứng diễn ra ───────────────────────────────

test("ca Completed không số/report/giờ live = chờ xác nhận: không vào đã giao, cũng không vào đã xếp", () => {
  const sessions = [
    ses("co-so", "2026-10-05", "09:00", "11:00", "Completed"),
    ses("bo-ca", "2026-10-06", "09:00", "12:00", "Completed", { dataSource: "manual" }),
    ses("co-report", "2026-10-07", "09:00", "11:00", "Completed", { dataSource: "manual", report: {} as LiveSession["report"] }),
    ses("nap-bu", "2026-10-08", "09:00", "11:00", "Completed", { dataSource: "manual", isBackfill: true })
  ];
  const p = computeCommitmentProgress(commit(B1, 20), "CROCS", sessions, "2026-10-20");
  expect(p.deliveredSessions).toBe(3);
  expect(p.deliveredHours).toBe(6);
  expect(p.unconfirmedSessions).toBe(1);
  expect(p.unconfirmedHours).toBe(3);
  // Không vào plannedTotal ⇒ còn thiếu tính cả 3h đó (ops xác nhận hoặc huỷ rồi mới biết có phải bù không).
  expect(p.gapHours).toBe(14);
});

test("role brand ở tháng chưa phát hành (view che số) — không phân biệt được nên vẫn tính là đã giao như cũ", () => {
  const hidden = ses("an", "2026-10-05", "09:00", "11:00", "Completed", { dataSource: "manual", monthPublished: false });
  expect(isDelivered(hidden)).toBe(true);
  const p = computeCommitmentProgress(commit(B1, 10), "CROCS", [hidden], "2026-10-20");
  expect(p.unconfirmedSessions).toBe(0);
  expect(p.deliveredHours).toBe(2);
});
