import { describe, expect, it } from "vitest";
import { inheritedDelayText, lateQuestionMinutes, needsLateReason, timeIssues, timeSuggestion, toggleLateReason, type SessionTimeCheck } from "../src/lib/shiftTime";
import type { LiveSession } from "../src/types";

// Luật giờ ca 0213 (user 10/11) — phần app đọc: gợi ý ở "Ca có gì khác?" và cảnh báo ở Cần xử lý. Số lấy từ ca thật T11.

const check = (o: Partial<SessionTimeCheck>): SessionTimeCheck => ({
  sessionId: "s1",
  headSessionId: "s1",
  isLast: true,
  startAt: "2026-11-05T11:07:00Z",
  endAt: "2026-11-05T14:07:00Z",
  liveMinutes: 180,
  targetMinutes: 180,
  endPending: false,
  ...o
});

const ca = (o: Partial<LiveSession> = {}): LiveSession =>
  ({ id: "s1", date: "2026-11-05", startTime: "18:00", endTime: "21:00", status: "Completed", brandId: "b", platform: "TikTok", ...o }) as LiveSession;

describe("timeSuggestion", () => {
  it("ca cuối room tắt muộn hơn giờ phải live ⇒ gợi ý OT (FUJIWA 08/11 +12')", () => {
    expect(timeSuggestion(check({ endGapMinutes: 12 }))).toEqual({ otMinutes: 12 });
  });
  it("ca cuối thiếu giờ ⇒ gợi ý kết thúc sớm", () => {
    expect(timeSuggestion(check({ endGapMinutes: -20 }))).toEqual({ earlyMinutes: 20 });
  });
  it("lệch ≤ 5' coi như khớp", () => {
    expect(timeSuggestion(check({ endGapMinutes: 4 }))).toEqual({});
    expect(timeSuggestion(check({ endGapMinutes: -5 }))).toEqual({});
  });
  it("ca giữa chuỗi không gợi ý OT/sớm (luôn đủ giờ theo khai báo)", () => {
    expect(timeSuggestion(check({ isLast: false, endGapMinutes: undefined }))).toEqual({});
  });
  it("room còn live lúc xuất file ⇒ không gợi ý gì", () => {
    expect(timeSuggestion(check({ endPending: true, endGapMinutes: undefined }))).toEqual({});
  });
  it("room bật trễ > 5' ⇒ chỉ đưa số phút trễ (CROCS 05/11 trễ 7')", () => {
    expect(timeSuggestion(check({ fileLateMinutes: 7, endGapMinutes: 1 }))).toEqual({ lateMinutes: 7 });
    expect(timeSuggestion(check({ fileLateMinutes: 3 }))).toEqual({});
  });
});

describe("timeIssues", () => {
  const handed = { report: { handoverAt: "2026-11-05T15:00:00Z", statusNote: "" } } as Partial<LiveSession>;
  it("room bật trễ ≥ 30' ⇒ cần kiểm lý do (VERA TikTok 02/11 trễ 60')", () => {
    const out = timeIssues([check({ fileLateMinutes: 60, endGapMinutes: 0 })], [ca(handed)]);
    expect(out.map((x) => [x.kind, x.minutes])).toEqual([["late", 60]]);
  });
  it("ca cuối đã giao ca mà lệch > 5' ⇒ cần kiểm (FUJIWA 02/11 +8')", () => {
    expect(timeIssues([check({ endGapMinutes: 8 })], [ca(handed)]).map((x) => x.kind)).toEqual(["gap"]);
  });
  it("chưa giao ca ⇒ chưa báo lệch (Giao ca còn gợi ý sẵn)", () => {
    expect(timeIssues([check({ endGapMinutes: 8 })], [ca()])).toEqual([]);
  });
  it("đã ghi lý do vào ghi chú giao ca ⇒ tắt", () => {
    const noted = { report: { handoverAt: "x", statusNote: "sự cố mạng" } } as Partial<LiveSession>;
    expect(timeIssues([check({ fileLateMinutes: 60, endGapMinutes: 8 })], [ca(noted)])).toEqual([]);
  });
  it("ca huỷ / loại khỏi báo cáo / room còn live ⇒ không báo", () => {
    expect(timeIssues([check({ fileLateMinutes: 45 })], [ca({ status: "Cancelled" })])).toEqual([]);
    expect(timeIssues([check({ fileLateMinutes: 45 })], [ca({ excludedFromReports: true })])).toEqual([]);
    expect(timeIssues([check({ endPending: true, endGapMinutes: 30 })], [ca(handed)])).toEqual([]);
  });
});

describe("lateQuestionMinutes — luật trễ 01/12", () => {
  it("ca không có ca nối sau, room đã tắt ⇒ không hỏi (FUJIWA 01/12: trễ 37', live bù đủ)", () => {
    expect(lateQuestionMinutes(check({ fileLateMinutes: 37, endGapMinutes: 0 }), false)).toBeUndefined();
    expect(lateQuestionMinutes(check({ fileLateMinutes: 37, endGapMinutes: 0 }), true)).toBeUndefined();
  });
  it("ca có ca nối sau (DB thấy chuỗi) ⇒ hỏi đúng số phút trễ", () => {
    expect(lateQuestionMinutes(check({ isLast: false, fileLateMinutes: 15 }), true)).toBe(15);
  });
  it("room còn live lúc xuất file: chỉ hỏi khi lịch có ca liền sau", () => {
    expect(lateQuestionMinutes(check({ endPending: true, fileLateMinutes: 15 }), true)).toBe(15);
    expect(lateQuestionMinutes(check({ endPending: true, fileLateMinutes: 15 }), false)).toBeUndefined();
  });
  it("trễ ≤ 5' hoặc chưa có giờ ca ⇒ không hỏi", () => {
    expect(lateQuestionMinutes(check({ isLast: false, fileLateMinutes: 5 }), true)).toBeUndefined();
    expect(lateQuestionMinutes(null, true)).toBeUndefined();
  });
});

describe("trễ do ai (08/12, 0249)", () => {
  it("chỉ hỏi khi room bật trễ quá 5' ở ca đầu chuỗi; restart không hỏi", () => {
    expect(needsLateReason(check({ fileLateMinutes: 6 }))).toBe(true);
    expect(needsLateReason(check({ fileLateMinutes: 5 }))).toBe(false);
    expect(needsLateReason(check({ endAt: "2026-11-05T14:30:00Z" }))).toBe(false);
    expect(needsLateReason(check({ prevSessionId: "s0", fileLateMinutes: undefined }))).toBe(false);
  });
  it("Host + Trợ chọn cùng được; Không do host/trợ loại trừ hai cái kia", () => {
    expect(toggleLateReason(["host"], "tro")).toEqual(["host", "tro"]);
    expect(toggleLateReason(["host", "tro"], "other")).toEqual(["other"]);
    expect(toggleLateReason(["other"], "host")).toEqual(["host"]);
    expect(toggleLateReason(["host"], "host")).toEqual([]);
  });
  it("ca nối sau chỉ có một dòng thừa hưởng", () => {
    const next = check({ prevSessionId: "s1", startAt: "2026-11-14T06:14:00Z" });
    expect(inheritedDelayText(next, "2026-11-14T06:00:00Z")).toBe("Lùi 14' do ca trước");
    expect(inheritedDelayText(next, "2026-11-14T06:10:00Z")).toBeUndefined();
    expect(inheritedDelayText(check({}), "2026-11-05T11:00:00Z")).toBeUndefined();
  });
  it("Cần xử lý: từ 09/12 ca đã giao, trễ > 5' mà chưa chọn thì nhắc (kể cả có ghi chú); chọn rồi thì tắt", () => {
    const s = ca({ date: "2026-12-10", report: { handoverAt: "x", statusNote: "mạng" } as never });
    const c = check({ fileLateMinutes: 9 });
    expect(timeIssues([c], [s], undefined, new Set()).map((x) => x.kind)).toEqual(["late"]);
    expect(timeIssues([c], [s], undefined, new Set(["s1"]))).toEqual([]);
    expect(timeIssues([c], [ca({ date: "2026-12-10" })], undefined, new Set())).toEqual([]);
    expect(timeIssues([c], [s])).toEqual([]);
  });
});

describe("timeIssues — ca chờ file sau giờ tắt", () => {
  it("ca cuối qua ngày mà room vẫn còn live lúc xuất file ⇒ báo; trong ngày thì chưa", () => {
    const c = check({ endPending: true });
    expect(timeIssues([c], [ca()], "2026-11-06").map((x) => x.kind)).toEqual(["pending"]);
    expect(timeIssues([c], [ca()], "2026-11-05")).toEqual([]);
    expect(timeIssues([check({ endPending: true, isLast: false })], [ca()], "2026-11-06")).toEqual([]);
  });
});

describe("Ca có gì khác? — không còn chip Trễ (01/12)", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HandoverIncidents, incidentsFromReport, incidentValues } = await import("../src/components/HandoverIncidents");
  it("không có chip/ô Trễ; số phút trễ đi theo lateMinutes do câu hỏi ca nối đặt", () => {
    const v = incidentsFromReport(undefined);
    const html = renderToStaticMarkup(React.createElement(HandoverIncidents, { value: v, onChange: () => {} }));
    expect(html).not.toContain(">Trễ<");
    expect(html).not.toContain("Trễ (phút)");
    expect(incidentValues(v)).toMatchObject({ lateMinutes: 0, hostLate: false });
    expect(incidentValues({ ...v, lateMinutes: 15 })).toMatchObject({ lateMinutes: 15, hostLate: true });
  });
  it("report cũ đã khai trễ giữ số phút (không mặc định 15)", () => {
    expect(incidentsFromReport({ hostLate: true, lateMinutes: 34 } as never).lateMinutes).toBe(34);
    expect(incidentsFromReport({ hostLate: true, lateMinutes: 0 } as never).lateMinutes).toBe(0);
  });
});

describe("Huy hiệu Trễ trên thẻ ca (01/12)", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { SessionEventCard, buildLateBadge } = await import("../src/components/ui/SessionEventCard");
  const { getBrandTheme } = await import("../src/lib/brandTheme");
  const done = ca({ report: { lateMinutes: 0 } as never });
  it("trễ đã bù ⇒ xám 'Trễ 37p'; ca không trễ / ca nối sau (không có trong Map) ⇒ không có", () => {
    expect(buildLateBadge(done, 37, "agency")).toMatchObject({ value: "37p", lost: false });
    expect(buildLateBadge(done, undefined, "agency")).toBeUndefined();
  });
  it("giao đúng giờ, mất giờ ⇒ cam 'Trễ −15p' (kể cả không có số file)", () => {
    const lost = ca({ report: { lateMinutes: 15 } as never });
    expect(buildLateBadge(lost, 15, "agency")).toMatchObject({ value: "−15p", lost: true });
    expect(buildLateBadge(lost, undefined, "agency")).toMatchObject({ lost: true });
  });
  it("brand / ca huỷ ⇒ không hiện", () => {
    expect(buildLateBadge(done, 37, "brand")).toBeUndefined();
    expect(buildLateBadge(ca({ status: "Cancelled" }), 37, "agency")).toBeUndefined();
  });
  it("mất giờ thì thay huy hiệu Off (không hai huy hiệu cùng nói thiếu giờ); OT vẫn giữ", () => {
    const base = { theme: getBrandTheme("FUJIWA"), brandName: "FUJIWA", startTime: "10:00", endTime: "13:00" };
    const off = { kind: "early" as const, prefix: "Off ", value: "−15p", title: "" };
    const lostHtml = renderToStaticMarkup(React.createElement(SessionEventCard, { ...base, lateBadge: { value: "−15p", lost: true, title: "" }, durationBadge: off }));
    expect(lostHtml).toContain('data-kind="late-lost"');
    expect(lostHtml).not.toContain('data-kind="early"');
    const otHtml = renderToStaticMarkup(React.createElement(SessionEventCard, { ...base, lateBadge: { value: "10p", lost: false, title: "" }, durationBadge: { ...off, kind: "ot" as const } }));
    expect(otHtml).toContain('data-kind="late"');
    expect(otHtml).toContain('data-kind="ot"');
  });
});

describe("trễ tính cho ai ở Review Đội Live (0249)", async () => {
  const { peopleMonth, teamMonths } = await import("../src/lib/performance/teamReview");
  const shift = (id: string, date: string) => ca({ id, date, status: "Completed", hostId: "h", coHostId: "t" } as Partial<LiveSession>);
  const late = new Map([["a", 12], ["b", 9]]);
  const count = (s: LiveSession[], month: string, reasons: Map<string, ("host" | "tro" | "other")[]> | null) => {
    const p = peopleMonth(s, month, late, reasons);
    return [p.get("h")!.late, p.get("t")!.late];
  };
  it("có lý do ⇒ chỉ đúng vai được chọn; Không do host/trợ thì không tính cho ai", () => {
    expect(count([shift("a", "2026-12-10")], "2026-12", new Map([["a", ["tro"]]]))).toEqual([0, 1]);
    expect(count([shift("a", "2026-12-10")], "2026-12", new Map([["a", ["other"]]]))).toEqual([0, 0]);
  });
  it("ca chia nhiều host: chỉ người đứng đầu ca bị tính", () => {
    const s = {
      ...shift("a", "2026-12-10"),
      staffSegments: [
        { talentId: "h", talentName: "H", role: "host", fromMin: 0, toMin: 90 },
        { talentId: "h2", talentName: "H2", role: "host", fromMin: 90, toMin: 180 }
      ]
    } as LiveSession;
    const p = peopleMonth([s], "2026-12", late, new Map([["a", ["host"]]]));
    expect([p.get("h")!.late, p.get("h2")!.late]).toEqual([1, 0]);
  });
  it("chưa có lý do: ca trước 09/12 tính cả hai như cũ, từ 09/12 không tính ai và đếm là chưa khai", () => {
    expect(count([shift("a", "2026-11-10")], "2026-11", new Map())).toEqual([1, 1]);
    expect(count([shift("b", "2026-12-10")], "2026-12", new Map())).toEqual([0, 0]);
    expect(teamMonths([shift("b", "2026-12-10")], ["2026-12"], late, new Map())[0]).toMatchObject({ late: 1, lateNoReason: 1 });
  });
  it("khai \"Trợ vào muộn\" quá 5' tính cho trợ dù room đúng giờ; đoạn trợ chia có chủ ý (không có dòng sổ) thì không", () => {
    const split = (fromMin: number) =>
      ({ ...shift("m", "2026-12-10"), staffSegments: [{ talentId: "t", talentName: "T", role: "co_host", fromMin, toMin: 180 }] }) as LiveSession;
    const tro = (s: LiveSession, marks: Set<string>) => peopleMonth([s], "2026-12", late, new Map(), marks).get("t")!.late;
    expect(tro(split(50), new Set(["m"]))).toBe(1);
    expect(tro(split(5), new Set(["m"]))).toBe(0);
    expect(tro(split(90), new Set())).toBe(0);
    expect(peopleMonth([split(50)], "2026-12", late, new Map(), new Set(["m"])).get("h")!.late).toBe(0);
  });
  it("DB chưa chạy 0249 ⇒ như cũ", () => {
    expect(count([shift("b", "2026-12-10")], "2026-12", null)).toEqual([1, 1]);
  });
});
