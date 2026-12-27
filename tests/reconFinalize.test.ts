// Luật bảng Chốt số ca (27/12): ca nào đã chốt, kênh nào cần tải file, file của kênh nào, và năm chỗ phải hỏi.
import { describe, expect, test, vi } from "vitest";
import { askItems, blocksWrite, channelMonths, dueByChannel, fileOnlyChannels, finalState, fixShareLabels, olderThanWritten, pickChannel } from "../src/lib/reconciliation/finalize";
import { mergeTikTokRooms } from "../src/lib/reconciliation/finalizeFile";
import type { ReconCheck } from "../src/lib/reconciliation/groupCheck";
import type { ReconciliationRow, ReconShare } from "../src/lib/db/liveReconciliation";
import type { ParsedDataRawImport } from "../src/lib/dataraw/parseDataRawExcel";
import type { LiveSession } from "../src/types";

// CI không có .env: finalizeFile kéo theo supabaseClient, mà file đó báo lỗi ngay khi thiếu khoá.
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const now = Date.parse("2026-12-27T12:00:00+07:00");
const ca = (id: string, date: string, over: Partial<LiveSession> = {}) =>
  ({ id, date, startTime: "10:00", endTime: "12:00", status: "Completed", platform: "TikTok", brandId: "a", brandName: "A", actualGmv: 100, dataSource: "live_snapshot", ...over }) as LiveSession;
const filed = (at: string): Partial<LiveSession> => ({ dataSource: "tiktok_reconciled", reconciledAt: at } as Partial<LiveSession>);

describe("ca đã chốt hay chưa", () => {
  test("file tải sau khi ca kết thúc đủ 7 ngày ⇒ đã chốt; ghi sớm hơn thì khi quá 7 ngày phải ghi lại", () => {
    expect(finalState(ca("x", "2026-12-10", filed("2026-12-20T00:00:00Z")), now)).toBe("final");
    expect(finalState(ca("x", "2026-12-10", filed("2026-12-12T00:00:00Z")), now)).toBe("due");
  });
  test("ca mới: có số file sàn ⇒ còn tăng, chưa có ⇒ chờ; quá 7 ngày chưa có ⇒ quá hạn", () => {
    expect(finalState(ca("x", "2026-12-25", filed("2026-12-26T00:00:00Z")), now)).toBe("growing");
    expect(finalState(ca("x", "2026-12-25"), now)).toBe("waiting");
    expect(finalState(ca("x", "2026-12-10"), now)).toBe("due");
  });
  test("ca huỷ, ca chưa xong, ca Website không cần chốt; tháng đã phát hành thì sổ đóng", () => {
    expect(finalState(ca("x", "2026-12-10", { status: "Cancelled" }), now)).toBeNull();
    expect(finalState(ca("x", "2026-12-28"), now)).toBeNull();
    expect(finalState(ca("x", "2026-12-10", { platform: "Website" }), now)).toBeNull();
    expect(finalState(ca("x", "2026-12-10"), now, true)).toBe("final");
  });
});

describe("kênh trong tháng", () => {
  const open = () => false;
  test("hai sàn của một brand là hai dòng, không cộng chung", () => {
    const m = channelMonths([ca("1", "2026-12-10"), ca("2", "2026-12-10", { platform: "Shopee", actualGmv: 7 })], "2026-12", now, open);
    expect(m.map((c) => [c.platform, c.gmv])).toEqual([["TikTok", 100], ["Shopee", 7]]);
  });
  test("tuần này đã ghi file rồi thì không nhắc nữa dù còn ca quá hạn", () => {
    const old = ca("1", "2026-12-05");
    expect(channelMonths([old, ca("2", "2026-12-24", filed("2026-12-25T00:00:00Z"))], "2026-12", now, open)[0].needsFile).toBe(false);
    expect(channelMonths([old], "2026-12", now, open)[0].needsFile).toBe(true);
  });
  test("nhắc theo tháng; tháng đã phát hành thì không", () => {
    const s = [ca("1", "2026-12-05"), ca("2", "2026-11-05")];
    expect(dueByChannel(s, ["2026-12", "2026-11"], now, new Set()).map((c) => c.month)).toEqual(["2026-12", "2026-11"]);
    expect(dueByChannel(s, ["2026-12", "2026-11"], now, new Set(["a|2026-11"])).map((c) => c.month)).toEqual(["2026-12"]);
  });
});

test("kênh có file mà tháng chưa có ca nào vẫn có một dòng để nhập ca; kênh đã có ca thì không lặp", () => {
  const own = channelMonths([ca("1", "2026-12-10")], "2026-12", now, () => false);
  const extra = fileOnlyChannels(own, [{ brandId: "a", platform: "TikTok" }, { brandId: "a", platform: "Shopee" }], "2026-12", () => "A");
  expect(extra.map((c) => [c.key, c.brandName, c.total, c.needsFile])).toEqual([["a|Shopee", "A", 0, false]]);
});

test("phiên chỉ của một ca thì ghi trọn phiên; phiên chia cho hai ca vẫn là ước tính; số không đổi", () => {
  const rows = [{ id: "r1", matchedSessionIds: ["a"] }, { id: "r2", matchedSessionIds: ["a", "b"] }] as ReconciliationRow[];
  const shares = [
    { rowId: "r1", sessionId: "a", method: "time", gmv: 100 },
    { rowId: "r2", sessionId: "a", method: "time", gmv: 30 },
    { rowId: "r2", sessionId: "b", method: "snapshot", gmv: 70 }
  ] as ReconShare[];
  const out = fixShareLabels(shares, rows);
  expect(out.map((s) => s.method)).toEqual(["whole", "time", "snapshot"]);
  expect(out.map((s) => s.gmv)).toEqual([100, 30, 70]);
});

describe("file của kênh nào", () => {
  const hit = (brandId: string, hits: number, sameShop = false) => ({ brandId, hits, sameShop });
  test("TikTok trùng một mã phiên là đủ; Shopee cần mã shop hoặc 3 phiên", () => {
    expect(pickChannel([hit("a", 1)], "TikTok")).toBe("a");
    expect(pickChannel([hit("a", 1)], "Shopee")).toBeNull();
    expect(pickChannel([hit("a", 3)], "Shopee")).toBe("a");
    expect(pickChannel([hit("a", 1), hit("b", 5, true)], "Shopee")).toBe("b");
  });
  test("không trùng hoặc hai kênh cùng trùng ⇒ hỏi", () => {
    expect(pickChannel([], "TikTok")).toBeNull();
    expect(pickChannel([hit("a", 5), hit("b", 4)], "TikTok")).toBeNull();
  });
});

test("file kết thúc sớm hơn lần đã ghi và trùng kỳ ⇒ giữ lại; file mới hơn, kỳ rời nhau, lần chưa ghi thì không", () => {
  const written = [{ periodStart: "2026-12-01", periodEnd: "2026-12-20", appliedAt: "2026-12-21T00:00:00Z" }];
  expect(olderThanWritten({ periodStart: "2026-12-01", periodEnd: "2026-12-10" }, written)).toBe(true);
  expect(olderThanWritten({ periodStart: "2026-12-01", periodEnd: "2026-12-25" }, written)).toBe(false);
  expect(olderThanWritten({ periodStart: "2026-11-01", periodEnd: "2026-11-30" }, written)).toBe(false);
  expect(olderThanWritten({ periodStart: "2026-12-01", periodEnd: "2026-12-10" }, [{ ...written[0], appliedAt: undefined }])).toBe(false);
});

test("chỉ lệch tổng mới chặn ghi; phiên sát ca dưới 1 triệu không hỏi", () => {
  const check = (kinds: string[]): ReconCheck => ({ issues: kinds.map((kind) => ({ kind, text: kind })), groups: [], orphanIssues: [] }) as unknown as ReconCheck;
  const near = (id: string, gmv: number) => ({ id, roomId: id, gmv, bucket: "unassigned", startedAt: "2026-12-10T12:10:00+07:00", endedAt: "2026-12-10T13:00:00+07:00" }) as ReconciliationRow;
  const items = askItems(check(["no_room", "outside_shift", "chip_stale"]), [near("small", 900_000), near("big", 2_000_000)], [ca("1", "2026-12-10")]);
  expect(items.map((i) => i.kind)).toEqual(["split_changed", "no_room", "off_hours", "near_shift"]);
  expect(items.at(-1)!.lines.map((l) => l.rowId)).toEqual(["big"]);
  expect(blocksWrite(items)).toBe(false);
  expect(blocksWrite(askItems(check(["sum_mismatch"]), [], []))).toBe(true);
});

test("ghép file TikTok lệch kỳ: phiên trùng lấy số mới, phiên chỉ có ở bản cũ vẫn còn, kỳ phủ cả hai", () => {
  const next = { periodStart: "2026-12-10", periodEnd: "2026-12-20", columns: [], rows: [{ "Room ID": "2", g: 9 }, { "Room ID": "3", g: 3 }] } as unknown as ParsedDataRawImport;
  const m = mergeTikTokRooms([{ "Room ID": "1", g: 1 }, { "Room ID": "2", g: 2 }], { periodStart: "2026-12-01", periodEnd: "2026-12-15" }, next);
  expect(m.rows).toEqual([{ "Room ID": "2", g: 9 }, { "Room ID": "3", g: 3 }, { "Room ID": "1", g: 1 }]);
  expect([m.periodStart, m.periodEnd]).toEqual(["2026-12-01", "2026-12-20"]);
});
