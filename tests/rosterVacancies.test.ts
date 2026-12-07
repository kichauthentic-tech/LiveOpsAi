import { describe, expect, test } from "vitest";
import { buildVacancies, filterVacancies, vacancyText } from "../src/lib/roster/vacancies";
import type { RosterShift } from "../src/lib/roster/rules";

const sh = (o: Partial<RosterShift> & { key: string }): RosterShift =>
  ({ kind: "open", brandId: "b1", brandName: "CROCS", platform: "TikTok", channelKey: "b1|TikTok", date: "2026-12-10", startTime: "19:00", endTime: "21:00", studioName: "", drafted: true, segmented: false, hasData: false, registrants: [], ...o }) as RosterShift;
const sess = (o: Partial<RosterShift> & { key: string }, status = "Upcoming") =>
  sh({ kind: "session", drafted: false, finalSlotId: "sl", session: { status } as never, hostId: "h", ...o });
const range = { today: "2026-12-01", from: "2026-12-01", to: "2026-12-31" };

describe("buildVacancies", () => {
  test("ca đã chốt thiếu trợ vào danh sách; đủ người hoặc No Asst thì không", () => {
    const got = buildVacancies([sess({ key: "a" }), sess({ key: "b", coHostId: "c" }), sess({ key: "c", noAssistant: true })], range);
    expect(got.map((v) => [v.key, v.needs])).toEqual([["a", ["co_host"]]]);
  });
  test("ca đã chốt thiếu host (host rút) thiếu cả hai vai thì có cả hai nhãn", () => {
    const got = buildVacancies([sess({ key: "a", hostId: undefined })], range);
    expect(got[0].needs).toEqual(["host", "co_host"]);
  });
  test("ca đã chốt không có ca chờ đăng ký, đã chia đoạn, huỷ hoặc đã live thì bỏ", () => {
    const got = buildVacancies(
      [sess({ key: "a", finalSlotId: undefined }), sess({ key: "b", segmented: true }), sess({ key: "c" }, "Completed"), sess({ key: "d", cancelled: true })],
      range
    );
    expect(got).toEqual([]);
  });
  test("ca mở: mặc định chỉ ca đã có nháp; bật includeUnplanned thì lấy cả ca chưa ai xếp", () => {
    const shifts = [sh({ key: "a", hostId: "h" }), sh({ key: "b", drafted: false })];
    expect(buildVacancies(shifts, range).map((v) => v.key)).toEqual(["a"]);
    const all = buildVacancies(shifts, { ...range, includeUnplanned: true });
    expect(all.map((v) => [v.key, v.unplanned])).toEqual([["a", false], ["b", true]]);
  });
  test("ngày qua và ngoài phạm vi bị loại; sắp theo ngày rồi giờ", () => {
    const got = buildVacancies(
      [sh({ key: "past", date: "2026-11-30", hostId: "h" }), sh({ key: "late", date: "2026-12-12", startTime: "10:00", hostId: "h" }), sh({ key: "soon", date: "2026-12-05", hostId: "h" }), sh({ key: "far", date: "2027-01-02", hostId: "h" })],
      range
    );
    expect(got.map((v) => v.key)).toEqual(["soon", "late"]);
  });
});

describe("filterVacancies + vacancyText", () => {
  const list = buildVacancies([sess({ key: "a" }), sess({ key: "b", hostId: undefined, brandId: "b2", brandName: "VERA", date: "2026-12-11" })], range);
  test("lọc theo vai và brand", () => {
    expect(filterVacancies(list, "host", "all").map((v) => v.key)).toEqual(["b"]);
    expect(filterVacancies(list, "co_host", "all").map((v) => v.key)).toEqual(["a", "b"]);
    expect(filterVacancies(list, "all", "b2").map((v) => v.key)).toEqual(["b"]);
  });
  test("tin Zalo nhóm theo ngày, có dòng nhắc đăng ký", () => {
    const t = vacancyText(list, "Ca cần người tuần 7–13/12");
    expect(t).toContain("T5 10/12");
    expect(t).toContain("• 19:00–21:00 CROCS TikTok: cần trợ");
    expect(t).toContain("VERA TikTok: cần host, cần trợ");
    expect(t.trimEnd().endsWith("Đăng ký ở app → Đăng ký ca.")).toBe(true);
    expect(vacancyText([], "Ca cần người")).toContain("không còn ca nào");
  });
});

describe("Ca thiếu người ở Điều Phối (06/12: gộp với module sidebar)", () => {
  test("includeNoSlot: ca đã chốt không slot vẫn hiện cho trainer nhưng registrable=false và không vào tin Zalo", () => {
    const got = buildVacancies(
      [
        sh({ key: "open", drafted: false, date: "2026-12-20" }),
        sh({ key: "draft", hostId: "h", date: "2026-12-05", startTime: "10:00" }),
        sess({ key: "sheet", finalSlotId: undefined, date: "2026-12-05", startTime: "08:00" }),
        sess({ key: "full", coHostId: "c" }),
        sess({ key: "noasst", noAssistant: true }),
        sess({ key: "seg", hostId: undefined, segmented: true }),
        sess({ key: "live", hostId: undefined }, "Live"),
        sh({ key: "yesterday", date: "2026-12-03" })
      ],
      { today: "2026-12-04", from: "2026-12-04", to: "2026-12-31", includeUnplanned: true, includeNoSlot: true }
    );
    expect(got.map((v) => [v.key, v.needs, v.registrable])).toEqual([
      ["sheet", ["co_host"], false],
      ["draft", ["co_host"], true],
      ["open", ["host", "co_host"], true]
    ]);
    const text = vacancyText(got, "Ca cần người");
    expect(text).toContain("(2 ca)");
    expect(text).not.toContain("08:00");
  });
});
