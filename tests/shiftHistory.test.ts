// Màn "Lịch sử ca" của app talent (23/12): cùng số với Google Sheet, chỉ ca đã diễn ra, Ads cost chỉ mở ở ca của mình đã có số.
import { describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
import { historyMonths, historyRows, lateMap, myTimesheet, talentMap } from "../src/lib/shiftLog/history";
import type { LiveSession, LiveSessionReport, Talent } from "../src/types";

const report = (o: Partial<LiveSessionReport> = {}) => ({ sessionId: "a", restartCount: 0, crossLive: false, hostLate: false, otMinutes: 0, earlyLeaveMinutes: 0, lateMinutes: 0, statusNote: "", ...o }) as LiveSessionReport;
const ca = (o: Partial<LiveSession> = {}) =>
  ({
    id: "a", brandId: "v", brandName: "VERA", platform: "TikTok", date: "2026-12-10", startTime: "20:00", endTime: "23:00", status: "Completed",
    hostId: "me", hostName: "Nguyễn Khanh", coHostId: "tro", coHostName: "Lê Vy", actualGmv: 6_000_000, totalOrders: 20, totalViews: 1000,
    impressions: 20_000, productClicks: 400, avgWatchTimeSeconds: 30, dataSource: "tiktok_reconciled", ...o
  }) as LiveSession;
const talents = talentMap([{ id: "me", name: "Nguyễn Khanh", nickname: "Khanh" }, { id: "tro", name: "Lê Vy", nickname: "Vy" }] as Talent[]);
const base = { month: "2026-12", today: "2026-12-23", myTalentId: "me", talents };

describe("sổ ca", () => {
  test("tỷ lệ và GMV/giờ theo giờ live thật", () => {
    const [r] = historyRows({ ...base, channel: "v|TikTok", sessions: [ca({ actualStartAt: "2026-12-10T13:00:00Z", actualEndAt: "2026-12-10T15:00:00Z" })] });
    expect([r.host, r.tro, r.start, r.end, r.liveMinutes, r.gmvPerHour]).toEqual(["Khanh", "Vy", "20:00", "22:00", 120, 3_000_000]);
    expect([r.err, r.ctrLive, r.ctor, r.aov]).toEqual([0.05, 0.4, 0.05, 300_000]);
  });
  test("ca qua đêm, bỏ ca sắp tới và ca sau hôm nay, mới nhất trước", () => {
    const rows = historyRows({ ...base, channel: null, sessions: [ca({ id: "x", startTime: "22:00", endTime: "01:00" }), ca({ id: "y", date: "2026-12-12" }), ca({ id: "z", status: "Upcoming" }), ca({ id: "w", date: "2026-12-25" })] });
    expect(rows.map((r) => r.id)).toEqual(["y", "x"]);
    expect(rows[1].liveMinutes).toBe(180);
  });
  test("mặc định chỉ ca của tôi; chọn kênh thì đủ người, tách sàn", () => {
    const sessions = [ca(), ca({ id: "b", hostId: "khac", coHostId: undefined }), ca({ id: "c", platform: "Shopee" })];
    expect(historyRows({ ...base, channel: null, sessions }).map((r) => r.id).sort()).toEqual(["a", "c"]);
    expect(historyRows({ ...base, channel: "v|TikTok", sessions }).map((r) => r.id).sort()).toEqual(["a", "b"]);
  });
  test("Ads cost chỉ mở ở ca của mình, đã live, có số", () => {
    const can = (o: Partial<LiveSession>) => historyRows({ ...base, channel: "v|TikTok", sessions: [ca(o)] })[0].canEnterAds;
    expect(can({})).toBe(true);
    expect(can({ hostId: "khac" })).toBe(false);
    expect(can({ status: "Cancelled" })).toBe(false);
    expect(can({ dataSource: "manual", actualGmv: 0, totalOrders: 0, totalViews: 0 })).toBe(false);
  });
  test("trễ theo giờ room bật kèm lý do; ca nối sau ghi lùi do ca trước", () => {
    const s = ca();
    const check = { sessionId: "a", headSessionId: "a", isLast: true, startAt: "2026-12-10T13:12:00Z", endAt: "", liveMinutes: 0, targetMinutes: 0, endPending: false };
    const late = (c: object, reasons: string[]) => historyRows({ ...base, channel: null, sessions: [s], lates: lateMap([s], [{ ...check, ...c }], new Map([["a", { reasons }]])) })[0].late;
    expect(late({ fileLateMinutes: 12 }, ["host"])).toBe("Trễ 12p · Host");
    expect(late({ prevSessionId: "p" }, [])).toBe("Lùi 12p do ca trước");
  });
});

test("bảng công: tách Host / Trợ, OT − sớm, đổi người theo đoạn, bỏ ca huỷ", () => {
  const rows = myTimesheet(
    [
      ca({ report: report({ otMinutes: 30 }) }),
      ca({ id: "b", date: "2026-12-11", hostId: "khac", coHostId: "me", report: report({ earlyLeaveMinutes: 60 }) }),
      ca({ id: "c", date: "2026-12-12", staffSegments: [{ talentId: "me", talentName: "", role: "host", fromMin: 0, toMin: 60 }, { talentId: "khac", talentName: "", role: "host", fromMin: 60, toMin: 180 }] }),
      ca({ id: "d", status: "Cancelled" })
    ],
    base.month, base.today, "me", talents
  );
  expect(rows.map((r) => [r.role, r.shifts, r.minutes, r.ot, r.early])).toEqual([["host", 2, 270, 30, 0], ["co_host", 1, 120, 0, 60]]);
  expect([rows[0].days.length, rows[0].days[9], rows[0].days[11]]).toEqual([31, 210, 60]);
});

test("tháng chọn được: ít nhất 3 tháng, lùi tới ca đầu tiên, qua năm", () => {
  expect(historyMonths([], "2027-01-05")).toEqual(["2027-01", "2026-12", "2026-11"]);
  expect(historyMonths([ca({ date: "2026-09-30" })], "2026-12-23")).toEqual(["2026-12", "2026-11", "2026-10", "2026-09"]);
});
