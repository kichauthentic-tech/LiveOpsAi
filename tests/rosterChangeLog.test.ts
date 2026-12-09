import { describe, expect, test } from "vitest";
import { changeBody, groupChangeLog } from "../src/lib/roster/changeLog";
import type { RosterChange } from "../src/lib/db/roster";

let n = 0;
const change = (over: Partial<RosterChange>): RosterChange => ({
  id: `c${++n}`,
  sessionId: "s1",
  kind: "reassign",
  reason: "Xếp lại lịch",
  before: { host_id: "A", co_host_id: "B" },
  after: { host_id: "C", co_host_id: "B" },
  changedAt: "2026-12-08T12:47:00",
  ...over
});

describe("nhật ký đổi lịch", () => {
  test("chỉ giữ vai thật sự đổi", () => {
    expect(changeBody(change({}))).toEqual({ type: "people", released: false, roles: [{ role: "host", from: { id: "A", name: undefined }, to: { id: "C", name: undefined } }] });
  });

  test("bỏ trống vai (release) không bị đọc thành dời giờ", () => {
    const b = changeBody(change({ kind: "release", after: { host_id: null, co_host_id: "B" } }));
    expect(b).toMatchObject({ type: "people", released: true, roles: [{ role: "host", to: undefined }] });
  });

  test("gom theo ngày sửa rồi theo ca; lưu y hệt liền nhau gộp ×n; lý do mặc định ẩn", () => {
    const seg = { kind: "segments" as const, before: {}, after: { people: { A: "Trợ cả ca" } } };
    const days = groupChangeLog([
      change({ ...seg, changedAt: "2026-12-08T12:49:00" }),
      change({ sessionId: "s2", reason: "Talent ốm", changedAt: "2026-12-08T12:48:00" }),
      change({ ...seg, changedAt: "2026-12-08T12:47:00" }),
      change({ changedAt: "2026-12-07T09:00:00" })
    ]);
    expect(days.map((d) => [d.day, d.count, d.shifts.length])).toEqual([["2026-12-08", 3, 2], ["2026-12-07", 1, 1]]);
    expect(days[0].shifts[0].items).toMatchObject([{ times: 2, reason: undefined }]);
    expect(days[0].shifts[1].items[0].reason).toBe("Talent ốm");
  });
});
