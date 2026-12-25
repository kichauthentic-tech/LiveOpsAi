import { beforeEach, expect, test, vi } from "vitest";

// Xoá ca mở mà người khác đã xoá trước đó (CROCS 26/12 21:00, báo 25/12): phải coi là xong, không báo lỗi giữ thẻ ca lại.
const db = vi.hoisted(() => ({ deleted: [] as { id: string }[], left: [] as { id: string }[] }));
vi.mock("../src/lib/supabaseClient", () => ({
  supabase: {
    from: () => ({
      delete: () => ({ eq: () => ({ select: async () => ({ data: db.deleted, error: null }) }) }),
      select: () => ({ eq: async () => ({ data: db.left, error: null }) })
    })
  }
}));

import { deleteShiftSlot } from "../src/lib/db/shiftSlots";

beforeEach(() => {
  db.deleted = [];
  db.left = [];
});

test("xoá được ⇒ xong", async () => {
  db.deleted = [{ id: "a" }];
  await expect(deleteShiftSlot("a")).resolves.toBeUndefined();
});

test("ca đã bị xoá trước đó ⇒ coi như xong", async () => {
  await expect(deleteShiftSlot("a")).resolves.toBeUndefined();
});

test("ca còn trên DB mà không xoá được (thiếu quyền) ⇒ vẫn báo lỗi", async () => {
  db.left = [{ id: "a" }];
  await expect(deleteShiftSlot("a")).rejects.toThrow("không có quyền");
});
