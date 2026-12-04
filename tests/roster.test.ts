// Điều Phối Lịch Live (13/10): luật lịch tuần, độ quen kênh, gợi ý người, chi phí, tự lấp chỗ trống, giảm chi phí trên nháp.
// Tình huống lấy từ lịch thật T10: T.Toàn 51,5 giờ tuần 12/10, trùng ca CROCS/JOCKEY 14/10, tan 23:30 rồi vào 9:00 sáng.
// Chạy: npx vitest run tests/roster.test.ts
import { describe, expect, test, vi } from "vitest";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const R = await import("../src/lib/roster/rules");
const C = await import("../src/lib/roster/candidates");
const T = await import("../src/lib/roster/talentBrandRoles");
import type { LiveSession, ShiftSlot, Talent, TalentRateHistoryEntry } from "../src/types";
import type { RosterShift } from "../src/lib/roster/rules";
import type { RankContext, RankMode } from "../src/lib/roster/candidates";

const WEEK = "2026-10-12";
const ca = (id: string, over: Partial<LiveSession> = {}): LiveSession =>
  ({
    id,
    brandId: "crocs",
    brandName: "CROCS",
    platform: "TikTok",
    studioId: "r-crocs",
    studioName: "CROCS",
    date: "2026-10-13",
    startTime: "10:00",
    endTime: "13:00",
    status: "Upcoming",
    hostId: "toan",
    hostName: "Thái Toàn",
    coHostId: "giang",
    coHostName: "Trà Giang",
    actualGmv: 0,
    totalViews: 0,
    dataSource: "manual",
    ...over
  }) as LiveSession;
const slot = (id: string, over: Partial<ShiftSlot> = {}): ShiftSlot => ({
  id,
  date: "2026-10-14",
  startTime: "19:00",
  endTime: "22:00",
  brandId: "crocs",
  brandName: "CROCS",
  platform: "TikTok",
  studioId: "r-crocs",
  studioName: "CROCS",
  notes: "",
  status: "open",
  ...over
});
const tal = (id: string, over: Partial<Talent> = {}): Talent =>
  ({ id, name: id, nickname: id, role: "Host", ratePerHour: 0, assistantRatePerHour: 0, ratePerSession: 0, ...over }) as Talent;
const name = (id: string) => id;
const rules = R.DEFAULT_ROSTER_RULES;

describe("analyzeRoster", () => {
  test("trùng người (chặn), nghỉ ngắn sau ca khuya, chạy phòng, quá 9 giờ/ngày", () => {
    const sessions = [
      ca("a", { date: "2026-10-12", startTime: "20:30", endTime: "23:30" }),
      ca("b", { date: "2026-10-13", startTime: "09:00", endTime: "12:00" }), // nghỉ 9,5h sau ca tan 23:30
      ca("c", { date: "2026-10-14", startTime: "09:00", endTime: "12:00" }),
      ca("d", { date: "2026-10-14", brandId: "jockey", brandName: "JOCKEY", studioId: "r-jockey", studioName: "JOCKEY", startTime: "11:00", endTime: "13:00", coHostId: "vuong" }), // trùng T.Toàn
      ca("e", { date: "2026-10-15", startTime: "08:00", endTime: "12:00" }),
      ca("f", { date: "2026-10-15", brandId: "jockey", brandName: "JOCKEY", studioId: "r-jockey", studioName: "JOCKEY", startTime: "12:15", endTime: "18:00", coHostId: "vuong" }) // 15' đổi phòng, 9,75h/ngày
    ];
    const shifts = R.buildRosterShifts(sessions, [], [], [], "2026-10-05", "2026-10-18");
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    const codes = (k: string) => (an.byShift.get(k) ?? []).map((i) => i.code);
    expect(codes("s:b")).toContain("rest");
    expect(codes("s:d")).toContain("clash");
    // Hai ca đã lên lịch trùng người (lịch nhập từ sheet, cờ 0160): DB không chặn công bố ⇒ chỉ cảnh báo.
    expect(R.worstSeverity(an.byShift.get("s:d"))).toBe("warn");
    expect(codes("s:f")).toContain("room");
    expect(an.issues.some((i) => i.code === "day" && i.talentId === "toan")).toBe(true);
    expect(an.weekHours.get("toan")).toBeCloseTo(3 + 3 + 3 + 2 + 4 + 5.75);
  });

  test("trùng người do ca NHÁP sắp chốt thì chặn công bố (đúng chỗ DB 0143 từ chối)", () => {
    const sessions = [ca("x", { date: "2026-10-14", startTime: "19:00", endTime: "22:00" })];
    const shifts = R.buildRosterShifts(sessions, [slot("o1", { date: "2026-10-14", startTime: "20:00", endTime: "23:00", brandId: "jockey", brandName: "JOCKEY", studioId: "r-jockey" })], [{ slotId: "o1", hostId: "toan" }], [], "2026-10-05", "2026-10-18");
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    const clash = an.issues.filter((i) => i.code === "clash");
    expect(clash.length).toBeGreaterThan(0);
    expect(clash.every((i) => i.severity === "block")).toBe(true);
  });

  test("quá 48 giờ/tuần chỉ cảnh báo (từ 0206); 40–48 cũng cảnh báo; tuần trước không cộng vào", () => {
    const many = Array.from({ length: 17 }, (_, i) =>
      ca(`m${i}`, { date: `2026-10-${String(12 + (i % 7)).padStart(2, "0")}`, startTime: `${String(6 + Math.floor(i / 7) * 3).padStart(2, "0")}:00`, endTime: `${String(9 + Math.floor(i / 7) * 3).padStart(2, "0")}:00`, coHostId: undefined })
    );
    const prevWeek = ca("old", { date: "2026-10-10", startTime: "10:00", endTime: "20:00", coHostId: undefined });
    const an = R.analyzeRoster(R.buildRosterShifts([...many, prevWeek], [], [], [], "2026-10-05", "2026-10-18"), rules, WEEK, name);
    expect(an.weekHours.get("toan")).toBe(51);
    expect(an.issues.filter((i) => i.code === "week_over")).toHaveLength(1);
    // 09/11 (0206): quá 48 giờ chỉ CẢNH BÁO — không chặn công bố.
    expect(an.issues.find((i) => i.code === "week_over")?.severity).toBe("warn");
    expect(an.issues.some((i) => i.severity === "block" && i.code === "week_over")).toBe(false);
    const an2 = R.analyzeRoster(R.buildRosterShifts(many.slice(0, 14), [], [], [], "2026-10-05", "2026-10-18"), rules, WEEK, name);
    expect(an2.issues.find((i) => i.code === "week_warn")?.severity).toBe("warn");
  });

  test("ca đã lên lịch giữ danh sách người đã đăng ký slot gốc (đổi người chỉ gợi ý trong nhóm đó)", () => {
    const shifts = R.buildRosterShifts([ca("s1", { date: "2026-10-14" })], [slot("o1", { sessionId: "s1" })], [], [{ id: "r1", slotId: "o1", talentId: "khanh", registeredAt: "" }], WEEK, "2026-10-18");
    expect(shifts.find((s) => s.key === "s:s1")?.registrants).toEqual(["khanh"]);
  });

  test("ca mở: nháp chỉ có trợ = chặn công bố; ca trống = 'hole'; host chưa quen kênh = cảnh báo", () => {
    const shifts = R.buildRosterShifts([], [slot("o1"), slot("o2", { startTime: "10:00", endTime: "13:00" })], [{ slotId: "o1", coHostId: "giang" }], [], WEEK, "2026-10-18");
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    expect(an.byShift.get("o:o1")?.map((i) => i.code)).toContain("draft_no_host");
    expect(R.worstSeverity(an.byShift.get("o:o2"))).toBe("hole");
    const withHost = R.buildRosterShifts([], [slot("o3")], [{ slotId: "o3", hostId: "moi" }], [], WEEK, "2026-10-18");
    const an3 = R.analyzeRoster(withHost, rules, WEEK, name, () => 0);
    expect(an3.byShift.get("o:o3")?.map((i) => i.code)).toContain("new_channel");
  });

  test("No Asst (0207): ca mở có host mà chưa trợ chưa gắn thẻ = 'co_pending' (hole, không chặn); gắn thẻ hoặc có trợ thì hết", () => {
    const build = (d: { hostId?: string; coHostId?: string; noAssistant?: boolean }) => R.buildRosterShifts([], [slot("o1")], [{ slotId: "o1", ...d }], [], WEEK, "2026-10-18");
    const codes = (d: { hostId?: string; coHostId?: string; noAssistant?: boolean }) => R.analyzeRoster(build(d), rules, WEEK, name, () => 5).issues.map((i) => i.code);
    expect(codes({ hostId: "henry" })).toContain("co_pending");
    expect(R.ISSUE_SEVERITY.co_pending).toBe("hole");
    expect(codes({ hostId: "henry" })).not.toContain("no_co");
    expect(codes({ hostId: "henry", noAssistant: true })).not.toContain("co_pending");
    expect(codes({ hostId: "henry", noAssistant: true })).not.toContain("no_co");
    expect(codes({ hostId: "henry", coHostId: "giang" })).not.toContain("co_pending");
    // Thẻ không đi cùng trợ: có trợ thì noAssistant bị bỏ.
    expect(build({ hostId: "henry", coHostId: "giang", noAssistant: true })[0].noAssistant).toBeFalsy();
    // Ca chưa có host vẫn là 'no_host' + 'no_co' như cũ.
    const empty = R.analyzeRoster(R.buildRosterShifts([], [slot("o2")], [], [], WEEK, "2026-10-18"), rules, WEEK, name).issues.map((i) => i.code);
    expect(empty).toEqual(expect.arrayContaining(["no_host", "no_co"]));
  });

  test("No Asst (0207): ca đã công bố đọc thẻ từ ca chờ đăng ký gốc; thiếu trợ mà không có thẻ vẫn cảnh báo no_co", () => {
    const sessions = [ca("s1", { coHostId: undefined, date: "2026-10-14" }), ca("s2", { coHostId: undefined, date: "2026-10-15", startTime: "10:00", endTime: "13:00" })];
    const slots = [slot("g1", { status: "finalized", sessionId: "s1", noAssistant: true })];
    const shifts = R.buildRosterShifts(sessions, slots, [], [], WEEK, "2026-10-18");
    expect(shifts.find((s) => s.key === "s:s1")?.noAssistant).toBe(true);
    expect(shifts.find((s) => s.key === "s:s1")?.finalSlotId).toBe("g1");
    expect(shifts.find((s) => s.key === "s:s2")?.finalSlotId).toBeUndefined();
    const an = R.analyzeRoster(shifts, rules, WEEK, name, () => 5);
    expect((an.byShift.get("s:s1") ?? []).map((i) => i.code)).not.toContain("no_co");
    expect((an.byShift.get("s:s2") ?? []).map((i) => i.code)).toContain("no_co");
  });

  test("ca đổi người giữa ca chỉ tính phút người đó đứng", () => {
    const seg = ca("g", {
      startTime: "10:00",
      endTime: "13:00",
      staffSegments: [
        { talentId: "toan", talentName: "T", role: "host", fromMin: 0, toMin: 60 },
        { talentId: "phu", talentName: "P", role: "host", fromMin: 60, toMin: 180 }
      ]
    } as Partial<LiveSession>);
    const an = R.analyzeRoster(R.buildRosterShifts([seg], [], [], [], WEEK, "2026-10-18"), rules, WEEK, name);
    expect(an.weekHours.get("toan")).toBe(1);
    expect(an.weekHours.get("phu")).toBe(2);
  });
});

describe("familiarity + candidates", () => {
  const history: TalentRateHistoryEntry[] = [];
  const past = [
    ...Array.from({ length: 5 }, (_, i) => ca(`p${i}`, { date: `2026-09-${String(10 + i).padStart(2, "0")}`, hostId: "henry", coHostId: "loan", status: "Completed" })),
    ...Array.from({ length: 4 }, (_, i) => ca(`q${i}`, { date: `2026-09-${String(20 + i).padStart(2, "0")}`, hostId: "khanh", coHostId: "loan", status: "Completed" })),
    ca("x", { date: "2026-06-01", hostId: "cu", status: "Completed" }) // ngoài 90 ngày
  ];
  const fam = C.buildFamiliarity(past, "2026-10-13");
  test("đếm ca 90 ngày theo vai, bỏ ca ngoài khung", () => {
    expect(C.famOf(fam, "henry", "crocs|TikTok")).toEqual({ host: 5, co: 0 });
    expect(C.famOf(fam, "loan", "crocs|TikTok")).toEqual({ host: 0, co: 9 });
    expect(C.famOf(fam, "cu", "crocs|TikTok")).toEqual({ host: 0, co: 0 });
  });

  const talents = [
    tal("henry", { ratePerHour: 300000 }),
    tal("khanh", { ratePerHour: 120000 }),
    tal("loan", { role: "Assistant", assistantRatePerHour: 40000 }),
    tal("busy", { ratePerHour: 100000 }),
    tal("tro", { role: "Assistant" })
  ];
  const ctxOf = (shifts: RosterShift[], mode: RankMode): RankContext => ({ shifts, rules, weekStart: WEEK, fam, talents, history, mode, nameOf: name });

  test("cân bằng: người đã báo rảnh + quen kênh lên đầu; người trùng ca bị chặn; trợ không có lịch sử host không vào vai host", () => {
    const shifts = R.buildRosterShifts([ca("busy1", { hostId: "busy", coHostId: undefined, date: "2026-10-14", startTime: "18:00", endTime: "21:00" })], [slot("o1")], [], [{ id: "r", slotId: "o1", talentId: "khanh", registeredAt: "" }], WEEK, "2026-10-18");
    const target = shifts.find((s) => s.key === "o:o1")!;
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    const list = C.rankCandidates(target, "host", ctxOf(shifts, "balance"), an);
    expect(list[0].talentId).toBe("khanh");
    expect(list.find((c) => c.talentId === "busy")?.blocked).toMatch(/Đang ở ca/);
    expect(list.some((c) => c.talentId === "tro")).toBe(false);
  });

  test("quá 48 giờ/tuần (0206): người vẫn chọn được, chỉ kèm cảnh báo — không bị chặn như ca trùng giờ", () => {
    const pad = (n: number) => String(n).padStart(2, "0");
    const full = Array.from({ length: 16 }, (_, i) =>
      ca(`f${i}`, { hostId: "khanh", coHostId: undefined, date: `2026-10-${pad(12 + (i % 7))}`, startTime: `${pad(6 + Math.floor(i / 7) * 3)}:00`, endTime: `${pad(9 + Math.floor(i / 7) * 3)}:00` })
    );
    const shifts = R.buildRosterShifts(full, [slot("o1")], [], [], WEEK, "2026-10-18");
    const target = shifts.find((s) => s.key === "o:o1")!;
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    const k = C.rankCandidates(target, "host", ctxOf(shifts, "balance"), an).find((c) => c.talentId === "khanh")!;
    expect(k.blocked).toBeUndefined();
    expect(k.issues.some((t) => /giờ\/tuần/.test(t))).toBe(true);
  });

  test("chi phí: rate tại ngày ca, trợ ưu tiên rate trợ, không rate = 'missing' (không phải 0)", () => {
    expect(C.plannedCost(talents[0], history, "host", "2026-10-14", 3)).toEqual({ amount: 900000, hourly: true, missing: false });
    expect(C.plannedCost(talents[2], history, "co_host", "2026-10-14", 3).amount).toBe(120000);
    expect(C.plannedCost(talents[4], history, "co_host", "2026-10-14", 3).missing).toBe(true);
    const hist: TalentRateHistoryEntry[] = [{ id: "h", talentId: "henry", ratePerHour: 200000, ratePerSession: 0, assistantRatePerHour: 0, commissionRate: 0, effectiveFrom: "2026-10-01" }];
    expect(C.plannedCost(talents[0], hist, "host", "2026-10-14", 2).amount).toBe(400000);
    expect(C.plannedCost(tal("flat", { ratePerSession: 500000 }), [], "host", "2026-10-14", 4)).toEqual({ amount: 500000, hourly: false, missing: false });
  });

  test("chế độ chi phí: người đủ điều kiện rẻ nhất lên đầu", () => {
    const shifts = R.buildRosterShifts([], [slot("o1")], [], [], WEEK, "2026-10-18");
    const target = shifts[0];
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    const list = C.rankCandidates(target, "host", ctxOf(shifts, "cost"), an);
    expect(list[0].talentId).toBe("khanh"); // 4 ca host CROCS, 120K < Henry 300K
    expect(list[0].qualified).toBe(true);
  });

  test("người hay đi (04/12): ai đứng đúng vai, đúng kênh, cùng giờ bắt đầu nhiều ca nhất lên đầu; hoà thì nhiều ca ở kênh hơn", () => {
    const shifts = R.buildRosterShifts([], [slot("o1")], [], [], WEEK, "2026-10-18");
    const target = shifts[0]; // 14/10 19:00 CROCS TikTok
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    // Chưa ai từng đi khung 19h ⇒ xếp theo số ca host ở kênh: Henry 5 > Khanh 4.
    const none = C.rankCandidates(target, "host", { ...ctxOf(shifts, "regular"), slotFam: C.buildSlotFamiliarity(past, WEEK) }, an);
    expect(none[0].talentId).toBe("henry");
    expect(none[0].slotN).toBe(0);
    // Khanh đứng host 2 ca 19:00 CROCS ⇒ lên đầu dù ít ca kênh hơn; ca trợ 19h của Loan không tính vào vai host.
    const withSlot = [
      ...past,
      ca("e1", { date: "2026-10-01", startTime: "19:00", endTime: "22:00", hostId: "khanh", coHostId: "loan", status: "Completed" }),
      ca("e2", { date: "2026-10-03", startTime: "19:00", endTime: "22:00", hostId: "khanh", coHostId: "loan", status: "Completed" }),
      ca("e3", { date: "2026-10-04", startTime: "19:00", endTime: "22:00", hostId: "khanh", status: "Cancelled" }) // huỷ không tính
    ];
    const slotFam = C.buildSlotFamiliarity(withSlot, WEEK);
    const list = C.rankCandidates(target, "host", { ...ctxOf(shifts, "regular"), slotFam }, an);
    expect(list[0].talentId).toBe("khanh");
    expect(list[0].slotN).toBe(2);
    expect(slotFam.get(C.slotFamKey("loan", "co_host", "crocs|TikTok", "19:00"))).toBe(2);
    expect(slotFam.get(C.slotFamKey("loan", "host", "crocs|TikTok", "19:00"))).toBeUndefined();
  });

  test("tối ưu GMV (09/11): host chỉ số Performance cao lên đầu; người chưa có chỉ số giữ ×1,00; vai trợ không dùng chỉ số", () => {
    const shifts = R.buildRosterShifts([], [slot("o1")], [], [], WEEK, "2026-10-18");
    const target = shifts[0];
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    const perf = new Map([["henry", { index: 1.4, n: 30 }], ["khanh", { index: 0.95, n: 20 }]]);
    const gmv = C.rankCandidates(target, "host", { ...ctxOf(shifts, "gmv"), perf }, an);
    expect(gmv[0].talentId).toBe("henry");
    expect(gmv[0].perf?.index).toBe(1.4);
    const cost = C.rankCandidates(target, "host", { ...ctxOf(shifts, "cost"), perf }, an);
    expect(cost[0].talentId).toBe("khanh");
    const co = C.rankCandidates(target, "co_host", { ...ctxOf(shifts, "gmv"), perf }, an);
    expect(co.every((c) => c.perf === undefined)).toBe(true);
  });

  test("cột GMV/giờ + cast %: tính theo kênh của ca; dưới 3 ca thì không có %; trợ không có số GMV", () => {
    const shifts = R.buildRosterShifts([], [slot("o1")], [], [], WEEK, "2026-10-18");
    const target = shifts[0];
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    const chGmv = new Map([
      [C.hostChannelKey("henry", "crocs|TikTok"), { gmvPerHour: 20_000_000, n: 5 }],
      [C.hostChannelKey("khanh", "crocs|TikTok"), { gmvPerHour: 6_000_000, n: 2 }]
    ]);
    const list = C.rankCandidates(target, "host", { ...ctxOf(shifts, "balance"), chGmv }, an);
    expect(list.find((c) => c.talentId === "henry")?.castPct).toBeCloseTo(0.015, 5); // 300K / 20M
    expect(list.find((c) => c.talentId === "khanh")?.castPct).toBeUndefined(); // mới 2 ca
    const co = C.rankCandidates(target, "co_host", { ...ctxOf(shifts, "balance"), chGmv }, an);
    expect(co.every((c) => c.chGmv === undefined && c.castPct === undefined)).toBe(true);
  });

  test("luật tháng (Luật giờ từng người): x chặn đúng vai + đúng tháng; vượt trần / ngoài loại ngày chỉ cảnh báo", async () => {
    const M = await import("../src/lib/roster/monthRules");
    const shifts = R.buildRosterShifts([ca("k1", { hostId: "khanh", coHostId: "loan", date: "2026-10-12", startTime: "10:00", endTime: "13:00" })], [slot("o1")], [], [], WEEK, "2026-10-18");
    const target = shifts.find((s) => s.key === "o:o1")!; // 14/10 (thứ Tư) 19:00–22:00 CROCS TikTok
    const an = R.analyzeRoster(shifts, rules, WEEK, name);
    // Henry: dòng Trợ đánh x ở CROCS ⇒ không làm trợ CROCS, vẫn làm host CROCS được.
    const henryCo = { ...M.emptyMonthRule("2026-10", "henry", "assistant"), brands: { crocs: { ...M.emptyBrandRule(), hours: "x" as const } } };
    // Khanh: dòng Host trần 4 giờ ở làn CROCS TikTok (đã có 3 giờ) + chỉ nhận cuối tuần.
    const khanhHost = { ...M.emptyMonthRule("2026-10", "khanh", "host"), dayKinds: ["weekend" as const], lanes: { "crocs|TikTok": 4 } };
    const monthRules = M.plannerInputsFromRules([henryCo, khanhHost]).monthRules;
    const ctx = { ...ctxOf(shifts, "balance"), monthRules };
    const co = C.rankCandidates(target, "co_host", ctx, an).find((c) => c.talentId === "henry")!;
    expect(co.blocked).toMatch(/Luật tháng trợ: không nhận brand này/);
    expect(C.rankCandidates(target, "host", ctx, an).find((c) => c.talentId === "henry")?.blocked).toBeUndefined();
    const k = C.rankCandidates(target, "host", ctx, an).find((c) => c.talentId === "khanh")!;
    expect(k.blocked).toBeUndefined();
    expect(k.issues.some((i) => /vượt trần giờ CROCS TikTok \(6\/4h\)/.test(i))).toBe(true);
    expect(k.capIssues).toBe(1); // trần giờ được đếm riêng: luật MỀM, Tự fill chỉ lùi về người vướng trần khi hết người sạch
    expect(k.issues.some((i) => /ngoài luật tháng: ngoài loại ngày/.test(i))).toBe(true);
    // Luật của tháng khác không áp cho ca tháng 10.
    const nov = M.plannerInputsFromRules([{ ...henryCo, month: "2026-11" }]).monthRules;
    expect(C.rankCandidates(target, "co_host", { ...ctx, monthRules: nov }, an).find((c) => c.talentId === "henry")?.blocked).toBeUndefined();
    // Tự lấp tuần cũng không đưa Henry vào trợ.
    const res = C.autofillWeek(ctx);
    expect(res.assignments.some((a) => a.role === "co_host" && a.talentId === "henry")).toBe(false);
  });

  test("trần giờ là luật MỀM với Tự fill tuần: ưu tiên người còn dưới trần, hết người thì vẫn nhận người vướng trần", async () => {
    const M = await import("../src/lib/roster/monthRules");
    const shifts = R.buildRosterShifts([ca("k1", { hostId: "khanh", coHostId: "loan", date: "2026-10-12", startTime: "10:00", endTime: "13:00" })], [slot("o1")], [], [], WEEK, "2026-10-18");
    const capRule = (id: string) => ({ ...M.emptyMonthRule("2026-10", id, "host"), lanes: { "crocs|TikTok": 1 } });
    const capKhanh = M.plannerInputsFromRules([capRule("khanh")]).monthRules;
    const one = C.autofillWeek({ ...ctxOf(shifts, "balance"), monthRules: capKhanh });
    expect(one.assignments.find((a) => a.slotId === "o1" && a.role === "host")?.talentId).not.toBe("khanh"); // còn người dưới trần
    const capAll = M.plannerInputsFromRules([capRule("khanh"), capRule("henry")]).monthRules;
    const all = C.autofillWeek({ ...ctxOf(shifts, "balance"), monthRules: capAll });
    expect(all.assignments.some((a) => a.slotId === "o1" && a.role === "host")).toBe(true); // hết người sạch ⇒ vẫn xếp, không trống chỉ vì trần
  });

  test("No Asst (0207): tự lấp bỏ qua vai trợ của ca đã gắn thẻ, ca không gắn vẫn được xếp trợ", () => {
    const slots = [slot("o1"), slot("o2", { startTime: "10:00", endTime: "13:00", studioId: "r-2" })];
    const shifts = R.buildRosterShifts([], slots, [{ slotId: "o1", hostId: "henry", noAssistant: true }, { slotId: "o2", hostId: "khanh" }], [], WEEK, "2026-10-18");
    const res = C.autofillWeek(ctxOf(shifts, "balance"));
    const coOf = (slotId: string) => res.shifts.find((s) => s.slotId === slotId)?.coHostId;
    expect(coOf("o1")).toBeUndefined();
    expect(coOf("o2")).toBeDefined();
    expect(res.assignments.some((a) => a.slotId === "o1" && a.role === "co_host")).toBe(false);
  });

  test("tự lấp: chỉ ca mở, không xếp một người vào hai ca trùng giờ", () => {
    const shifts = R.buildRosterShifts([], [slot("o1"), slot("o2", { brandId: "crocs", startTime: "19:30", endTime: "22:30", studioId: "r-2" })], [], [], WEEK, "2026-10-18");
    const res = C.autofillWeek(ctxOf(shifts, "balance"));
    const hosts = res.assignments.filter((a) => a.role === "host").map((a) => a.talentId);
    expect(hosts).toHaveLength(2);
    expect(new Set(hosts).size).toBe(2);
    const an = R.analyzeRoster(res.shifts, rules, WEEK, name);
    expect(an.issues.filter((i) => i.code === "clash")).toHaveLength(0);
  });

  test("giảm chi phí: chỉ đổi nháp, rẻ hơn ≥ 15%, dừng ở giới hạn", () => {
    const shifts = R.buildRosterShifts([], [slot("o1"), slot("o2", { date: "2026-10-15" }), slot("o3", { date: "2026-10-16" })], [
      { slotId: "o1", hostId: "henry", coHostId: "loan" },
      { slotId: "o2", hostId: "henry", coHostId: "loan" },
      { slotId: "o3", hostId: "henry", coHostId: "loan" }
    ], [], WEEK, "2026-10-18");
    const one = C.planCostCut(ctxOf(shifts, "balance"), 1);
    expect(one.moves).toHaveLength(1);
    expect(one.moves[0]).toMatchObject({ role: "host", from: "henry", to: "khanh", save: 540000 });
    const all = C.planCostCut(ctxOf(shifts, "balance"), 10);
    expect(all.moves).toHaveLength(3); // Khánh nhận thêm 9 giờ là chạm trần
    expect(all.save).toBe(3 * 540000);
  });
});

// ---- Điều khoản về host với brand (0191) ----
describe("điều khoản về host với brand", () => {
  const idx = R.buildBrandRuleIndex(
    [
      { brandId: "b1", talentId: "x", rule: "blocked" },
      { brandId: "b2", talentId: "y", rule: "exclusive" },
      { brandId: "b1", talentId: "z", rule: "preferred" }
    ],
    (id) => id.toUpperCase()
  );
  test("host brand không nhận / độc quyền brand khác bị báo; host hợp lệ thì không", () => {
    expect(R.brandRuleViolation(idx, "b1", "x")?.code).toBe("brand_blocked");
    expect(R.brandRuleViolation(idx, "b1", "y")?.code).toBe("brand_exclusive");
    expect(R.brandRuleViolation(idx, "b2", "y")).toBeUndefined();
    expect(R.brandRuleViolation(idx, "b1", "z")).toBeUndefined();
    expect(R.brandRuleViolation(undefined, "b1", "x")).toBeUndefined();
  });
});

// ---- Vai được xếp theo brand × sàn (0221/0222) ----
describe("vai được xếp theo brand × sàn", () => {
  const idx = R.buildBrandRuleIndex(
    [],
    (id) => id.toUpperCase(),
    [
      { brandId: "b1", talentId: "x", role: "host", platform: "TikTok" },
      { brandId: "b1", talentId: "x", role: "assistant", platform: "Shopee" },
      { brandId: "b2", talentId: "x", role: "assistant" }, // dòng cũ 0221 = cả hai sàn
      { brandId: "b2", talentId: "x", role: "host", platform: "Shopee" }, // cài riêng thắng cài chung
      { brandId: "b3", talentId: "x", role: "both" }
    ]
  );
  test("cùng brand, mỗi sàn một vai", () => {
    expect(R.brandRuleViolation(idx, "b1", "x", "co_host", "TikTok")?.code).toBe("brand_role");
    expect(R.brandRuleViolation(idx, "b1", "x", "host", "TikTok")).toBeUndefined();
    expect(R.brandRuleViolation(idx, "b1", "x", "host", "Shopee")?.code).toBe("brand_role");
    expect(R.brandRuleViolation(idx, "b1", "x", "co_host", "Shopee")).toBeUndefined();
  });
  test("dòng chung 'all' làm nền, dòng theo sàn thắng; chưa cài thì không hạn chế", () => {
    expect(R.brandRuleViolation(idx, "b2", "x", "host", "TikTok")?.code).toBe("brand_role");
    expect(R.brandRuleViolation(idx, "b2", "x", "host", "Shopee")).toBeUndefined();
    expect(R.brandRuleViolation(idx, "b2", "x", "co_host", "Shopee")?.code).toBe("brand_role");
    expect(R.brandRuleViolation(idx, "b3", "x", "host", "TikTok")).toBeUndefined();
    expect(R.brandRuleViolation(idx, "b4", "x", "co_host", "TikTok")).toBeUndefined();
    expect(R.brandRuleViolation(idx, "b1", "x")).toBeUndefined();
  });
});

// ---- Tự suy vai từ lịch sử ----
describe("tự suy vai từ lịch sử", () => {
  const mk = (n: number, hostId: string, asst?: string, brandId = "b1", platform = "TikTok") =>
    Array.from({ length: n }, (_, i) => ({ id: `${hostId}${asst}${i}`, brandId, platform, hostId, assistantId: asst, status: "Completed" })) as never[];
  test("≥10 ca chỉ một vai ⇒ suy; ít hơn hoặc làm cả hai vai ⇒ không suy", () => {
    const rows = T.inferRoleRows([...mk(12, "p", "q"), ...mk(5, "r"), ...mk(11, "s", "s2"), ...mk(11, "s2", "s")] as never);
    const get = (id: string) => rows.find((x) => x.talentId === id)?.role;
    expect(get("p")).toBe("host");
    expect(get("q")).toBe("assistant");
    expect(get("r")).toBeUndefined();
    expect(get("s")).toBeUndefined(); // vừa host vừa trợ
  });
  test("cài tay thắng suy; chỉ suy đúng sàn; cảnh báo ghi 'theo lịch sử'", () => {
    const inferred = [{ brandId: "b1", platform: "TikTok" as const, talentId: "p", role: "host" as const }];
    const none = R.buildBrandRuleIndex([], (id) => id, [], inferred);
    expect(R.brandRuleViolation(none, "b1", "p", "co_host", "TikTok")?.text).toContain("theo lịch sử");
    expect(R.brandRuleViolation(none, "b1", "p", "co_host", "Shopee")).toBeUndefined();
    const manual = R.buildBrandRuleIndex([], (id) => id, [{ brandId: "b1", talentId: "p", role: "both", platform: "TikTok" }], inferred);
    expect(R.brandRuleViolation(manual, "b1", "p", "co_host", "TikTok")).toBeUndefined();
  });
});

describe("cài vai tự động cho tất cả", () => {
  const mk = (n: number, hostId: string, asst: string | undefined, platform = "TikTok") =>
    Array.from({ length: n }, (_, i) => ({ id: `${hostId}${asst}${platform}${i}`, brandId: "b1", platform, hostId, assistantId: asst, status: "Completed" })) as never[];
  const valid = { talentIds: new Set(["p", "q", "r"]), brandIds: new Set(["b1"]) };
  test("≥3 ca mới ghi; kênh đã cài tay (riêng hoặc chung) bị bỏ qua", () => {
    const rows = T.bulkSuggestRows([...mk(4, "p", "q"), ...mk(2, "r", undefined), ...mk(3, "p", undefined, "Shopee")] as never, [{ id: "x", talentId: "q", brandId: "b1", platform: "all", role: "both" }], valid);
    const get = (t: string, pf: string) => rows.find((x) => x.talentId === t && x.platform === pf)?.role;
    expect(get("p", "TikTok")).toBe("host");
    expect(get("p", "Shopee")).toBe("host");
    expect(get("q", "TikTok")).toBeUndefined(); // đã cài chung
    expect(get("r", "TikTok")).toBeUndefined(); // chỉ 2 ca
  });
});
