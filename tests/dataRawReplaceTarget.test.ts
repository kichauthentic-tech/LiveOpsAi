// Dữ Liệu Gốc: chọn bản bị thay khi nạp lại file cùng tháng (27/12). Đổi mục xong, danh sách của mục trước còn trên màn
// vài giây ⇒ bản bị thay phải đúng brand + loại + tháng, và danh sách chưa về thì chưa được chọn (chưa được lưu).
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { BrandDataRawImport } from "../src/types";

type DbImport = { id: string; brand_id: string; report_type: string; period_start: string | null };
let dbImports: DbImport[] = [];
const writes: string[] = [];

vi.mock("../src/lib/supabaseClient", () => ({
  supabase: {
    from: (table: string) => {
      let id = "";
      const row = () => dbImports.find((r) => r.id === id) ?? null;
      const q = {
        select: () => q,
        eq: (_c: string, v: string) => ((id = v), q),
        maybeSingle: () => Promise.resolve({ data: row(), error: null }),
        single: () => Promise.resolve({ data: { ...row(), columns: [], row_count: 1, imported_at: "2026-12-27T00:00:00Z" }, error: null }),
        delete: () => (writes.push(`delete ${table}`), q),
        update: () => (writes.push(`update ${table}`), q),
        insert: () => (writes.push(`insert ${table}`), q),
        then: (ok: (r: { data: null; error: null }) => unknown) => Promise.resolve({ data: null, error: null }).then(ok)
      };
      return q;
    }
  }
}));

const { createOrReplaceDataRawImport, resolveReplaceTarget } = await import("../src/lib/db/brandDataRaw");

const imp = (over: Partial<BrandDataRawImport>): BrandDataRawImport => ({
  id: "x", brandId: "b1", reportType: "product_list", periodStart: "2026-12-01", columns: [], rowCount: 1, importedAt: "2026-12-20T00:00:00Z", ...over
});
const scope = { brandId: "b1", reportType: "product_list" as const };

describe("resolveReplaceTarget", () => {
  test("đúng brand, loại, tháng thì chọn", () => {
    const list = [imp({ id: "t11", periodStart: "2026-11-01" }), imp({ id: "t12" })];
    expect(resolveReplaceTarget(list, scope, "2026-12-01")).toEqual({ ready: true, target: list[1] });
  });

  test("cùng tháng nhưng khác loại (danh sách của mục trước) thì không chọn", () => {
    expect(resolveReplaceTarget([imp({ reportType: "shop_promotion" })], scope, "2026-12-01")).toEqual({ ready: true, target: undefined });
  });

  test("cùng tháng, cùng loại nhưng khác brand thì không chọn", () => {
    expect(resolveReplaceTarget([imp({ brandId: "b2" })], scope, "2026-12-01").target).toBeUndefined();
  });

  test("danh sách chưa về thì chưa sẵn sàng; danh sách rỗng đã về thì sẵn sàng, là bản mới", () => {
    expect(resolveReplaceTarget(null, scope, "2026-12-01")).toEqual({ ready: false });
    expect(resolveReplaceTarget(undefined, scope, "2026-12-01")).toEqual({ ready: false });
    expect(resolveReplaceTarget([], scope, "2026-12-01")).toEqual({ ready: true, target: undefined });
  });
});

describe("createOrReplaceDataRawImport chặn ghi đè nhầm trước khi xoá dòng", () => {
  const parsed = { columns: [], rows: [{ a: 1 }], periodStart: "2026-12-01", periodEnd: "2026-12-26" };
  const save = () => createOrReplaceDataRawImport("b1", "product_list", "f.xlsx", parsed, "old");
  beforeEach(() => { writes.length = 0; });

  test.each([
    ["khác loại", { brand_id: "b1", report_type: "shop_promotion", period_start: "2026-12-01" }],
    ["khác brand", { brand_id: "b2", report_type: "product_list", period_start: "2026-12-01" }],
    ["khác tháng", { brand_id: "b1", report_type: "product_list", period_start: "2026-11-01" }]
  ])("%s: báo lỗi, không ghi gì", async (_n, row) => {
    dbImports = [{ id: "old", ...row }];
    await expect(save()).rejects.toThrow("Chưa lưu gì");
    expect(writes).toEqual([]);
  });

  test("bản cũ đã bị xoá: báo lỗi, không ghi gì", async () => {
    dbImports = [];
    await expect(save()).rejects.toThrow("Chưa lưu gì");
    expect(writes).toEqual([]);
  });

  test("đúng bản: xoá dòng cũ, sửa đợt, ghi dòng mới", async () => {
    dbImports = [{ id: "old", brand_id: "b1", report_type: "product_list", period_start: "2026-12-01" }];
    await save();
    expect(writes).toEqual(["delete brand_dataraw_rows", "update brand_dataraw_imports", "insert brand_dataraw_rows"]);
  });
});
