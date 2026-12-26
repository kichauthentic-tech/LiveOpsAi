// "Đã nghỉ" (0263): người đã nghỉ không vào danh sách chọn cho ca từ ngày nghỉ; ca trước đó vẫn chọn được.
// Chạy: npx vitest run tests/talentLeft.test.ts
import { readFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const R = await import("../src/lib/roster/rules");
const C = await import("../src/lib/roster/candidates");
const M = await import("../src/lib/roster/monthPlanner");
const S = await import("../src/lib/shiftSwap/swap");
const { hasLeft, pickableTalents } = await import("../src/lib/talentStatus");
import type { LiveSession, ShiftSlot, Talent } from "../src/types";
import type { RankContext } from "../src/lib/roster/candidates";

const tal = (id: string, leftOn?: string): Talent => ({ id, name: id, nickname: id, role: "Assistant", ratePerHour: 0, assistantRatePerHour: 0, ratePerSession: 0, leftOn }) as Talent;
const truc = tal("truc", "2026-12-26");
const tam = tal("tam");
const host = { ...tal("host"), role: "Host" } as Talent;
const talents = [truc, tam, host];
const slot = (id: string, date: string): ShiftSlot => ({ id, date, startTime: "18:00", endTime: "20:00", brandId: "vera", brandName: "VERA", platform: "Shopee", studioId: "r1", studioName: "VERA", notes: "", status: "open" });
const reg = (slotId: string, talentId: string) => ({ id: `${slotId}-${talentId}`, slotId, talentId, registeredAt: "" });
const build = (date: string, regs: ReturnType<typeof reg>[] = []) => R.buildRosterShifts([], [slot("o1", date)], [{ slotId: "o1", hostId: "host" }], regs, "2026-12-01", "2027-01-01");
const ctxOf = (shifts: ReturnType<typeof build>): RankContext => ({ shifts, rules: R.DEFAULT_ROSTER_RULES, weekStart: "2026-12-28", fam: new Map(), talents, history: [], mode: "balance", nameOf: (id) => id });

describe("Đã nghỉ", () => {
  test("tính theo ngày của ca, đúng từ ngày nghỉ", () => {
    expect(hasLeft(truc, "2026-12-25")).toBe(false);
    expect(hasLeft(truc, "2026-12-26")).toBe(true);
    expect(hasLeft(tam, "2026-12-31")).toBe(false);
    expect(hasLeft(undefined, "2026-12-31")).toBe(false);
  });

  test("ô chọn bỏ người đã nghỉ, trừ người đang đứng chính ca đó", () => {
    expect(pickableTalents(talents, "2026-12-31").map((t) => t.id)).toEqual(["tam", "host"]);
    expect(pickableTalents(talents, "2026-12-31", ["truc"]).map((t) => t.id)).toEqual(["truc", "tam", "host"]);
    expect(pickableTalents(talents, "2026-12-10")).toHaveLength(3);
  });

  test("gợi ý xếp ca: không có người đã nghỉ, kể cả khi họ đã đăng ký; ca trước ngày nghỉ thì có", () => {
    const after = build("2026-12-31", [reg("o1", "truc")]);
    expect(C.rankCandidates(after[0], "co_host", ctxOf(after), R.analyzeRoster(after, R.DEFAULT_ROSTER_RULES, "2026-12-28", (id) => id)).map((c) => c.talentId)).toEqual(["tam"]);
    expect(C.checkPlacement(after[0], "truc", "co_host", ctxOf(after), R.personEntries(after)).blocked).toBe("Đã nghỉ");
    const before = build("2026-12-10");
    expect(C.checkPlacement(before[0], "truc", "co_host", ctxOf(before), R.personEntries(before)).blocked).toBeUndefined();
  });

  test("Tự xếp nháp không lấy người đã nghỉ", () => {
    const plan = (date: string) =>
      M.planMonth({ shifts: build(date, [reg("o1", "truc")]), month: "2026-12", today: "2026-12-01", goal: "balance", bounds: M.DEFAULT_BOUNDS, guaranteeMin: true, rules: R.DEFAULT_ROSTER_RULES, talents, history: [], fam: new Map(), perf: new Map() })
        .assignments.filter((a) => a.role === "co_host").map((a) => a.talentId);
    expect(plan("2026-12-31")).toEqual([]);
    expect(plan("2026-12-10")).toEqual(["truc"]);
  });

  test("Nhường ca: không mời người đã nghỉ", () => {
    const s = { id: "s1", date: "2026-12-31", startTime: "18:00", endTime: "20:00", status: "Upcoming", brandId: "vera", platform: "Shopee", studioId: "r1", hostId: "host", coHostId: "tam" } as unknown as LiveSession;
    const ids = S.passReceivers([s], "tam", { sessionId: "s1", fromMin: 0, toMin: 120 }, talents, { nowMs: Date.parse("2026-12-26T00:00:00Z"), nameOf: (id: string) => id } as never).map((r) => r.talentId);
    expect(ids).not.toContain("truc");
  });

  test("0263: view giữ nguyên phần che của 0198, chỉ thêm left_on ở cuối", () => {
    const view = (f: string) => /create or replace view public\.talents_secure as([\s\S]*?)from public\.talents;/.exec(readFileSync(`supabase/migrations/${f}`, "utf8"))![1].replace(/\s+/g, " ").trim();
    expect(view("0263_talent_left_on.sql")).toBe(`${view("0198_talent_read_scope.sql")}, left_on`);
  });
});
