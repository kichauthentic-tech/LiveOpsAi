// Tầng "trên máy" của cache dòng thô (02/12): tải lại trang mà đợt chưa đổi ⇒ chỉ hỏi dấu, không kéo dòng qua mạng.
// rawRowsStore (IndexedDB) được thay bằng Map; "tải lại trang" = vi.resetModules + import lại fetchRowsPaged
// (bộ nhớ mất, bản trên máy còn).
import { beforeEach, describe, expect, test, vi } from "vitest";

const rowCalls: string[][] = [];
let stampCalls = 0;
let dbRows: Record<string, { import_id: string; raw: Record<string, unknown> }[]> = {};
let stamps: Record<string, { imported_at: string; row_count: number }> = {};
const disk = new Map<string, { stamp: string; rows: Record<string, unknown>[] }>();
const deleted: (string | undefined)[] = [];

vi.mock("../src/lib/supabaseClient", () => ({
  supabase: {
    from: (table: string) => {
      let ids: string[] = [];
      if (table === "brand_dataraw_imports") {
        const q = {
          select: () => q,
          in: (_c: string, v: string[]) => {
            stampCalls++;
            return Promise.resolve({ data: v.filter((id) => stamps[id]).map((id) => ({ id, ...stamps[id] })), error: null });
          }
        };
        return q;
      }
      const q = {
        select: () => q,
        in: (_c: string, v: string[]) => ((ids = v), q),
        order: () => q,
        range: (from: number, to: number) => {
          if (from === 0) rowCalls.push([...ids]);
          const all = ids.flatMap((id) => dbRows[id] ?? []);
          return Promise.resolve({ data: all.slice(from, to + 1), error: null });
        }
      };
      return q;
    }
  }
}));

vi.mock("../src/lib/dataraw/rawRowsStore", () => ({
  readStoredRows: async (ids: string[]) => new Map(ids.filter((id) => disk.has(id)).map((id) => [id, structuredClone(disk.get(id)!)])),
  writeStoredRows: async (entries: { importId: string; stamp: string; rows: Record<string, unknown>[] }[]) => {
    for (const e of entries) disk.set(e.importId, { stamp: e.stamp, rows: structuredClone(e.rows) });
  },
  deleteStoredRows: async (id?: string) => {
    deleted.push(id);
  },
  setRawRowsOwner: () => {}
}));

/** Mở "trang mới": bộ nhớ trống, bản trên máy giữ nguyên. */
async function freshPage() {
  vi.resetModules();
  return import("../src/lib/dataraw/fetchRowsPaged");
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  rowCalls.length = 0;
  stampCalls = 0;
  disk.clear();
  deleted.length = 0;
  stamps = { a: { imported_at: "t1", row_count: 2 }, b: { imported_at: "t1", row_count: 1 } };
  dbRows = {
    a: [{ import_id: "a", raw: { n: 1 } }, { import_id: "a", raw: { n: 2 } }],
    b: [{ import_id: "b", raw: { n: 3 } }]
  };
});

describe("cache dòng thô — bản trên máy", () => {
  test("lần đầu tải mạng rồi ghi xuống máy kèm dấu", async () => {
    const { fetchRowsPaged } = await freshPage();
    const r = await fetchRowsPaged(["a"]);
    await flush();
    expect(rowCalls).toEqual([["a"]]);
    expect(r.get("a")).toEqual([{ n: 1 }, { n: 2 }]);
    expect(disk.get("a")).toEqual({ stamp: "t1", rows: [{ n: 1 }, { n: 2 }] });
  });

  test("tải lại trang, đợt chưa đổi ⇒ chỉ hỏi dấu, KHÔNG kéo dòng", async () => {
    await (await freshPage()).fetchRowsPaged(["a", "b"]);
    await flush();
    rowCalls.length = 0;
    stampCalls = 0;
    const { fetchRowsPaged } = await freshPage();
    const r = await fetchRowsPaged(["a", "b"]);
    expect(rowCalls).toEqual([]);
    expect(stampCalls).toBe(1);
    expect(r.get("a")).toEqual([{ n: 1 }, { n: 2 }]);
    expect(r.get("b")).toEqual([{ n: 3 }]);
    // lần hai trong cùng trang: bộ nhớ, không hỏi gì
    await fetchRowsPaged(["a"]);
    expect(stampCalls).toBe(1);
  });

  test("máy khác đã ghi đè (imported_at đổi) ⇒ tải lại dòng mới và ghi đè bản trên máy", async () => {
    await (await freshPage()).fetchRowsPaged(["a"]);
    await flush();
    dbRows.a = [{ import_id: "a", raw: { n: 9 } }];
    stamps.a = { imported_at: "t2", row_count: 1 };
    rowCalls.length = 0;
    const r = await (await freshPage()).fetchRowsPaged(["a"]);
    await flush();
    expect(rowCalls).toEqual([["a"]]);
    expect(r.get("a")).toEqual([{ n: 9 }]);
    expect(disk.get("a")).toEqual({ stamp: "t2", rows: [{ n: 9 }] });
  });

  test("bản trên máy thiếu dòng so với row_count ⇒ không dùng", async () => {
    disk.set("a", { stamp: "t1", rows: [{ n: 1 }] });
    const r = await (await freshPage()).fetchRowsPaged(["a"]);
    expect(rowCalls).toEqual([["a"]]);
    expect(r.get("a")?.length).toBe(2);
  });

  test("đợt đã bị xoá trên DB (không còn dấu) ⇒ không trả bản trên máy", async () => {
    disk.set("gone", { stamp: "t1", rows: [{ n: 5 }] });
    const r = await (await freshPage()).fetchRowsPaged(["gone"]);
    expect(r.has("gone")).toBe(false);
    expect(rowCalls).toEqual([["gone"]]);
  });

  test("hỏi dấu lỗi ⇒ không tin bản trên máy, tải mạng", async () => {
    await (await freshPage()).fetchRowsPaged(["a"]);
    await flush();
    rowCalls.length = 0;
    const saved = stamps;
    stamps = {};
    const r = await (await freshPage()).fetchRowsPaged(["a"]);
    stamps = saved;
    expect(rowCalls).toEqual([["a"]]);
    expect(r.get("a")?.length).toBe(2);
  });

  test("bản trên máy chỉ có một phần đợt ⇒ chỉ kéo đợt còn thiếu", async () => {
    await (await freshPage()).fetchRowsPaged(["a"]);
    await flush();
    rowCalls.length = 0;
    const r = await (await freshPage()).fetchRowsPaged(["a", "b"]);
    expect(rowCalls).toEqual([["b"]]);
    expect(r.get("a")?.length).toBe(2);
    expect(r.get("b")?.length).toBe(1);
  });

  test("ghi đè / xoá đợt ⇒ bỏ cả bản trên máy", async () => {
    const { invalidateRawRowsCache } = await freshPage();
    invalidateRawRowsCache("a");
    invalidateRawRowsCache();
    expect(deleted).toEqual(["a", undefined]);
  });

  test("caller sửa mảng trả về không làm hỏng bản trên máy", async () => {
    await (await freshPage()).fetchRowsPaged(["a"]);
    await flush();
    const r = await (await freshPage()).fetchRowsPaged(["a"]);
    r.get("a")!.length = 0;
    expect(disk.get("a")?.rows.length).toBe(2);
  });
});
