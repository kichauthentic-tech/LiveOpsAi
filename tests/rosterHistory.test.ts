import { describe, expect, test } from "vitest";
import { buildHistoryIndex, historyTimeline, pastPeople, pastSummary, type AssignmentLogRow } from "../src/lib/roster/history";

let n = 0;
const row = (min: number, from: string | undefined, to: string | undefined, over: Partial<AssignmentLogRow> = {}): AssignmentLogRow => ({
  id: ++n,
  slotId: "slot1",
  brandId: "b",
  platform: "TikTok",
  date: "2026-12-10",
  startTime: "18:00",
  role: "host",
  fromId: from,
  toId: to,
  stage: "draft",
  byName: "Trainer",
  at: new Date(Date.UTC(2026, 11, 1, 3, 0) + min * 60000).toISOString(),
  ...over
});
const ids = (rows: AssignmentLogRow[], cur: string | undefined, role: "host" | "co_host" = "host") => pastPeople(rows, role, cur).map((p) => p.talentId);

describe("lịch sử xếp người", () => {
  test("A rồi đổi sang C: A là người từng xếp, B ở vai trợ không đổi", () => {
    const rows = [row(0, undefined, "A"), row(0, undefined, "B", { role: "co_host" }), row(1440, "A", "C")];
    expect(ids(rows, "C")).toEqual(["A"]);
    expect(ids(rows, "B", "co_host")).toEqual([]);
    expect(pastSummary(rows, "C", "B", (id) => `Bạn ${id}`)).toEqual({ count: 1, title: "Host từng xếp: Bạn A" });
  });

  test("đổi rồi đổi lại trong 2 phút là bấm nhầm", () => {
    expect(ids([row(0, undefined, "A"), row(60, "A", "X"), row(61, "X", "A")], "A")).toEqual([]);
    expect(ids([row(0, undefined, "X"), row(1, "X", undefined)], undefined)).toEqual([]);
  });

  test("đổi lại sau 2 phút, hoặc đổi tiếp sang người thứ ba, thì vẫn tính", () => {
    expect(ids([row(0, undefined, "A"), row(60, "A", "X"), row(70, "X", "A")], "A")).toEqual(["X"]);
    expect(ids([row(0, undefined, "A"), row(60, "A", "X"), row(61, "X", "C")], "C")).toEqual(["X", "A"]);
  });

  test("công bố không làm người đang xếp thành 'đã từng'; đổi sau công bố thì có", () => {
    const rows = [row(0, undefined, "C"), row(100, undefined, "C", { stage: "finalize" }), row(200, "C", "D", { stage: "published" })];
    expect(ids(rows.slice(0, 2), "C")).toEqual([]);
    expect(ids(rows, "D")).toEqual(["C"]);
  });

  test("nạp cũ không có dòng xếp đầu tiên vẫn ra người cũ", () => {
    expect(ids([row(0, "X", "Y", { stage: "published" })], "Y")).toEqual(["X"]);
  });

  test("ghép theo id; ca huỷ mở lại bằng ca mới thì ghép theo brand + sàn + ngày + giờ", () => {
    const old = row(0, undefined, "A", { slotId: "slotOld", sessionId: "sesOld" });
    const other = row(1, undefined, "B", { slotId: "slotOther", startTime: "18:00" });
    const shift = { slotId: "slotNew", brandId: "b", platform: "TikTok" as const, date: "2026-12-10", startTime: "18:00" };
    // ca "slotOther" còn trên lịch ⇒ dòng của nó không được lẫn sang ca khác cùng khung giờ
    expect(buildHistoryIndex([old, other], new Set(["slotNew", "slotOther"]))(shift)).toEqual([old]);
    expect(buildHistoryIndex([old, other], new Set(["slotNew", "slotOther"]))({ ...shift, slotId: "slotOther" }).map((r) => r.toId)).toEqual(["A", "B"]);
  });

  test("dòng thời gian mới nhất trước, hai vai cùng lần chốt gộp một mốc", () => {
    const at = new Date(Date.UTC(2026, 11, 2)).toISOString();
    const t = historyTimeline([row(0, undefined, "A"), row(9, undefined, "A", { stage: "finalize", at }), row(9, undefined, "B", { stage: "finalize", role: "co_host", at })]);
    expect(t.map((e) => e.kind)).toEqual(["finalize", "change"]);
    expect(t[0]).toMatchObject({ hostId: "A", coHostId: "B" });
  });
});
