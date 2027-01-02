import ExcelJS from "exceljs";
import { expect, test } from "vitest";
import { confirmLines } from "../src/lib/hr/confirm";
import { buildHrMonth } from "../src/lib/hr/timesheet";
import { fillHrWorkbook } from "../src/lib/hr/timesheetExport";
import type { LiveSession, Talent } from "../src/types";

const ca = (id: string, hostId: string, coHostId: string, startTime: string, endTime: string) =>
  ({ id, date: "2026-12-05", startTime, endTime, status: "Completed", platform: "TikTok", brandId: "b", brandName: "B", hostId, hostName: hostId, coHostId, coHostName: coHostId, actualGmv: 1,
    report: { otMinutes: 0, earlyLeaveMinutes: 0, lateMinutes: 0 } }) as unknown as LiveSession;

test("file HCNS: người hai vai có hai dòng, giờ đêm tách theo vai và quy đổi đúng mức từng vai", async () => {
  const talents = [{ id: "a", name: "An" }, { id: "b", name: "Bình" }] as Talent[];
  const data = buildHrMonth({ month: "2026-12", sessions: [ca("s1", "a", "b", "21:00", "00:30"), ca("s2", "b", "a", "10:00", "13:00")], talents, commitments: [] });
  const wb = new ExcelJS.Workbook();
  fillHrWorkbook(wb, data, "2026-12");
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  expect(back.worksheets.map((w) => w.name)).toEqual(["Công 12-2026", "Theo account", "Người theo account", "Chi tiết ca", "Cần kiểm"]);
  const ws = back.worksheets[0];
  const at = (r: number, c: number) => ws.getCell(r, c).result ?? ws.getCell(r, c).value;
  // 5 cột đầu + 31 ngày ⇒ 37 = Giờ công, 38 = Giờ đêm, 39 = Giờ quy đổi.
  const rows = [7, 8, 9, 10].map((r) => [ws.getCell(r, 2).value, at(r, 4), at(r, 37), at(r, 38), at(r, 39)]);
  expect(rows).toEqual([["An", "Host", 3.5, 0.5, 3.65], ["An", "Trợ", 3, null, 3], ["Bình", "Host", 3, null, 3], ["Bình", "Trợ", 3.5, 1.5, 4.25]]);
  expect(at(11, 37)).toBe(13);
});

test("file HCNS điền sẵn kết quả talent xác nhận, người chưa gửi để trống", async () => {
  const talents = [{ id: "a", name: "An" }, { id: "b", name: "Bình" }, { id: "c", name: "Chi" }] as Talent[];
  const data = buildHrMonth({ month: "2026-12", sessions: [ca("s1", "a", "b", "09:00", "12:00"), ca("s2", "c", "b", "13:00", "15:00")], talents, commitments: [] });
  const of = (id: string) => data.people.find((p) => p.talentId === id)!;
  const sent = { month: "2026-12", submittedAt: "2027-01-03T00:00:00Z" };
  const wb = new ExcelJS.Workbook();
  fillHrWorkbook(wb, data, "2026-12", [
    { ...sent, talentId: "a", status: "confirmed", lines: confirmLines(of("a")), disputes: [] },
    { ...sent, talentId: "b", status: "disputed", lines: confirmLines(of("b")), disputes: [{ sessionId: "s2", note: "thiếu 10 phút" }] }
  ]);
  const cells = new Map<string, string[]>();
  wb.worksheets[0].eachRow((r) => {
    const v = (r.values as unknown[]).map((x) => String(x ?? ""));
    const name = ["An", "Bình", "Chi"].find((n) => v[2] === n);
    if (name) cells.set(name, v);
  });
  expect(cells.get("An")).toContain("✓");
  expect(cells.get("Bình")).toEqual(expect.arrayContaining(["Báo sai", "05/12 13:00: thiếu 10 phút"]));
  expect(cells.get("Chi")!.some((x) => x === "✓" || x === "Báo sai")).toBe(false);
});
