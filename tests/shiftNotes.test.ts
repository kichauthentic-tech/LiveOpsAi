import { expect, test } from "vitest";
import { defaultNoteDate, fmtNoteTime, groupNotes, noteChannels, notesFor, notesToText, parseNotes, type ShiftNote } from "../src/lib/shiftNotes";
import { briefToText, buildDailyTargetBrief } from "../src/lib/dailyTargetBrief";
import type { LiveSession } from "../src/types";

const note = (p: Partial<ShiftNote>): ShiftNote => ({
  id: "1", brandId: "b1", platform: "TikTok", kind: "note", body: "x", fromDate: "2027-01-03", toDate: "2027-01-03", source: "manual",
  dataAt: null, sortNo: 0, byName: "Trâm", createdAt: "2027-01-03T01:00:00Z", wrongByName: null, ...p
});

test("tin Zalo: nhãn đầu dòng, nhãn đứng riêng, và đoán theo chữ", () => {
  const { lines, shop } = parseNotes("✅ Hết hàng: M1016 Da đậm B80\n- hết size L mã M1108\nVoucher 30K từ 20:00\n\nCần đẩy\n• Combo 10 mã 6323\n⚠️ Lưu ý: cúi chào đầu live");
  expect(shop).toBeUndefined();
  expect(lines).toEqual([
    { kind: "out", body: "M1016 Da đậm B80" },
    { kind: "out", body: "hết size L mã M1108" },
    { kind: "deal", body: "Voucher 30K từ 20:00" },
    { kind: "push", body: "Combo 10 mã 6323" },
    { kind: "note", body: "cúi chào đầu live" }
  ]);
});

test("không nhận nhầm hết hạn, hết ngày thành hết hàng; dấu hai chấm trong giờ không phải nhãn", () => {
  expect(parseNotes("Mua 2 giảm 5%, tới hết ngày 12/01").lines[0].kind).toBe("deal");
  expect(parseNotes("Họp team 20:00").lines[0]).toEqual({ kind: "note", body: "Họp team 20:00" });
});

test("bản lấy từ sàn: dòng đầu cho kênh và giờ lấy số Việt Nam", () => {
  const r = parseNotes("SỐ TỪ SÀN | VERA | TikTok | 2027-01-03 00:18\nHết hàng: A\nCTKM: mua 2 giảm 5%");
  expect(r.shop).toEqual({ brandName: "VERA", platform: "TikTok", dataAt: "2027-01-03T00:18:00+07:00" });
  expect(fmtNoteTime(r.shop!.dataAt)).toBe("00:18 03/01");
  expect(r.lines.map((l) => l.kind)).toEqual(["out", "deal"]);
});

test("chỉ lấy dòng đúng kênh, đúng ngày; người báo trong ca đứng trước số từ sàn", () => {
  const all = [
    note({ id: "sàn", kind: "out", source: "shop", dataAt: "2027-01-02T17:18:00Z", toDate: "2027-01-04" }),
    note({ id: "ca", kind: "out", source: "team" }),
    note({ id: "shopee", platform: "Shopee" }),
    note({ id: "brand khác", brandId: "b2" }),
    note({ id: "cũ", fromDate: "2027-01-01", toDate: "2027-01-02" }),
    note({ id: "đẩy", kind: "push" })
  ];
  expect(notesFor(all, "b1", "TikTok", "2027-01-03").map((n) => n.id)).toEqual(["ca", "sàn", "đẩy"]);
  expect(notesFor(all, "b1", "TikTok", "2027-01-05")).toEqual([]);
  expect(groupNotes(notesFor(all, "b1", "TikTok", "2027-01-03")).map((g) => g.kind)).toEqual(["out", "push"]);
});

test("tin Zalo có lưu ý của đúng kênh, bỏ dòng đang bị báo chưa đúng", () => {
  expect(notesToText([note({ kind: "out", body: "A" }), note({ kind: "out", body: "B", wrongByName: "Thảo" })])).toEqual(["Hết hàng:", "- A"]);
  const s = { id: "s", brandId: "b1", brandName: "VERA", platform: "TikTok", date: "2027-01-03", startTime: "18:00", endTime: "22:00", status: "Upcoming", targetGmv: 1000000, actualGmv: 0, hostName: "Thảo", coHostName: "" } as LiveSession;
  const b = buildDailyTargetBrief([s], "2027-01-03");
  expect(briefToText(b, [note({ kind: "push", body: "6323" }), note({ platform: "Shopee", body: "không được lọt" })])).toContain("Cần đẩy:\n- 6323");
  expect(briefToText(b, [note({ platform: "Shopee", body: "không được lọt" })])).not.toContain("không được lọt");
  expect(briefToText(b)).not.toContain("Lưu ý");
});

test("bản tin chọn được mọi kênh, không phụ thuộc ca của người xem", () => {
  const s = (id: string, brandId: string, platform: string, date: string, status = "Upcoming") => ({ id, brandId, brandName: brandId.toUpperCase(), platform, date, status }) as LiveSession;
  const ss = [s("1", "vera", "TikTok", "2027-01-03"), s("2", "crocs", "TikTok", "2027-01-03"), s("3", "vera", "Shopee", "2027-01-08"), s("4", "crocs", "Website", "2027-01-03"), s("5", "fujiwa", "TikTok", "2027-01-03", "Cancelled"), s("6", "cu", "TikTok", "2026-11-01")];
  const list = noteChannels(ss, [note({ brandId: "fujiwa" })], "2027-01-03", new Set(["1"]));
  expect(list.map((c) => [c.key, c.mine, c.hasShift])).toEqual([
    ["vera|TikTok", true, true],
    ["crocs|TikTok", false, true],
    ["fujiwa|TikTok", false, false],
    ["vera|Shopee", false, false]
  ]);
  // Chưa được xếp ca nào vẫn xem được đủ kênh.
  expect(noteChannels(ss, [], "2027-01-03").length).toBe(3);
});

test("ngày mở sẵn: ca qua đêm giữ ngày của ca, ca còn xa thì mở hôm nay", () => {
  expect(defaultNoteDate("2027-01-02", "2027-01-03")).toBe("2027-01-02");
  expect(defaultNoteDate("2027-01-04", "2027-01-03")).toBe("2027-01-04");
  expect(defaultNoteDate("2027-01-06", "2027-01-03")).toBe("2027-01-03");
  expect(defaultNoteDate(undefined, "2027-01-31")).toBe("2027-01-31");
});
