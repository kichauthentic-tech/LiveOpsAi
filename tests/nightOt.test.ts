// OT đêm (06/12): host sau 00:00 +30%, trợ sau 23:00 +50% trên rate giờ của vai. Chạy: npx vitest run tests/nightOt.test.ts
import { describe, expect, test } from "vitest";
import { nightMinutesOfShift, nightPremium } from "../src/lib/nightOt";
import { computeSessionPnl, computeTalentMonthlyIncome } from "../src/lib/pnl";
import { plannedCost } from "../src/lib/roster/candidates";
import type { LiveSession, Talent } from "../src/types";

const talent = (id: string, over: Partial<Talent> = {}): Talent => ({ id, name: id, ratePerHour: 100_000, assistantRatePerHour: 60_000, ...over }) as Talent;
const ca = (over: Partial<LiveSession>): LiveSession =>
  ({
    id: "s1",
    brandId: "b",
    date: "2026-12-05",
    startTime: "22:00",
    endTime: "02:00",
    status: "Completed",
    actualGmv: 10_000_000,
    totalViews: 100,
    isBackfill: false,
    hostId: "H",
    coHostId: "T",
    ...over
  }) as LiveSession;

const people = { H: talent("H"), T: talent("T") };

describe("phút đêm theo giờ đồng hồ", () => {
  test("ca 22:00–02:00: host 2 giờ (00–02), trợ 3 giờ (23–02)", () => {
    expect(nightMinutesOfShift("host", "22:00", 0, 240)).toBe(120);
    expect(nightMinutesOfShift("co_host", "22:00", 0, 240)).toBe(180);
  });
  test("ca kết thúc đúng 00:00: host 0, trợ 1 giờ", () => {
    expect(nightMinutesOfShift("host", "20:00", 0, 240)).toBe(0);
    expect(nightMinutesOfShift("co_host", "20:00", 0, 240)).toBe(60);
  });
  test("ca ban ngày: 0", () => {
    expect(nightMinutesOfShift("co_host", "12:00", 0, 240)).toBe(0);
  });
  test("ca bắt đầu sau nửa đêm (00:30–02:00 ghi ngày D) vẫn tính", () => {
    expect(nightMinutesOfShift("host", "00:30", 0, 90)).toBe(90);
    expect(nightMinutesOfShift("co_host", "00:30", 0, 90)).toBe(90);
  });
  test("chỉ áp từ 01/12/2026", () => {
    expect(nightPremium("host", "2026-11-30", 100_000, 120)).toBe(0);
    expect(nightPremium("host", "2026-12-01", 100_000, 120)).toBe(60_000);
  });
});

describe("lương thật (computeSessionPnl)", () => {
  test("host: 4h × 100k + 2h × 100k × 30%; trợ: 4h × 60k + 3h × 60k × 50%", () => {
    const p = computeSessionPnl(ca({}), {}, people, {}, [], [], []);
    expect(p.hostPayout).toBe(400_000 + 60_000);
    expect(p.coHostPayout).toBe(240_000 + 90_000);
    expect(p.payouts.find((x) => x.role === "co_host")?.nightMinutes).toBe(180);
  });
  test("OT khai báo kéo dài ca qua đêm cũng ăn OT đêm; off sớm thì bớt", () => {
    const ot = computeSessionPnl(ca({ report: { otMinutes: 30 } as LiveSession["report"] }), {}, people, {}, [], [], []);
    expect(ot.hostPayout).toBe(450_000 + 75_000);
    const early = computeSessionPnl(ca({ report: { earlyLeaveMinutes: 60 } as LiveSession["report"] }), {}, people, {}, [], [], []);
    expect(early.hostPayout).toBe(300_000 + 30_000);
  });
  test("ca trước 01/12 không đổi", () => {
    const p = computeSessionPnl(ca({ date: "2026-11-20" }), {}, people, {}, [], [], []);
    expect(p.hostPayout).toBe(400_000);
  });
  test("người ăn rate/phiên không cộng OT đêm", () => {
    const p = computeSessionPnl(ca({}), {}, { H: talent("H", { ratePerHour: 0, ratePerSession: 500_000 }), T: people.T }, {}, [], [], []);
    expect(p.hostPayout).toBe(500_000);
  });
  test("đổi người giữa ca: ai đứng phần sau nửa đêm thì người đó ăn OT", () => {
    const s = ca({
      staffSegments: [
        { talentId: "H", talentName: "H", role: "host", fromMin: 0, toMin: 120 },
        { talentId: "H2", talentName: "H2", role: "host", fromMin: 120, toMin: 240 }
      ]
    });
    const p = computeSessionPnl(s, {}, { ...people, H2: talent("H2") }, {}, [], [], []);
    expect(p.payouts.find((x) => x.talentId === "H")?.payout).toBe(200_000);
    expect(p.payouts.find((x) => x.talentId === "H2")?.payout).toBe(200_000 + 60_000);
  });
});

describe("thu nhập tách vai + công dự kiến", () => {
  test("một người vừa host vừa trợ: mỗi dòng mang vai + OT đêm riêng", () => {
    const sessions = [ca({ id: "a" }), ca({ id: "b", hostId: "X", coHostId: "H" })];
    const inc = computeTalentMonthlyIncome(sessions, "H", "2026-12", {}, { ...people, X: talent("X") }, []);
    const host = inc.rows.find((r) => r.role === "host")!;
    const asst = inc.rows.find((r) => r.role === "co_host")!;
    expect(host.payout).toBe(460_000);
    expect(asst.nightPremium).toBe(90_000); // làm trợ ăn rate trợ 60k: 3h × 60k × 50%
    expect(inc.total).toBe(460_000 + 240_000 + 90_000);
  });
  test("plannedCost có giờ bắt đầu ⇒ cộng OT đêm", () => {
    expect(plannedCost(people.T, [], "co_host", "2026-12-05", 4).amount).toBe(240_000);
    expect(plannedCost(people.T, [], "co_host", "2026-12-05", 4, "22:00").amount).toBe(330_000);
  });
});
