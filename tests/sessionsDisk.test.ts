// Danh sách ca lưu trên máy (27/12): mở lại app ⇒ hỏi dấu rồi chỉ tải phần đã đổi, kết quả phải GIỐNG HỆT tải trọn.
// sessionDisk (IndexedDB) thay bằng một biến; "mở lại app" = vi.resetModules + import lại sessions (bộ nhớ mất, bản trên máy còn).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import fs from "node:fs";

type Row = Record<string, unknown>;
let rpcFails = false;
let pub = "", snap = "0";
const db: { sessions: Row[]; reports: Row[]; segments: Row[]; checkpoints: Row[] } = { sessions: [], reports: [], segments: [], checkpoints: [] };
const log: string[] = [];
const TABLES: Record<string, () => Row[]> = {
  live_sessions_secure: () => db.sessions,
  live_session_reports: () => db.reports,
  session_staff_segments: () => db.segments,
  session_segment_checkpoints: () => db.checkpoints
};
const maxOf = (rows: Row[]) => rows.reduce((m, r) => ((r.updated_at as string) > m ? (r.updated_at as string) : m), "");
const stamp = () =>
  [`${db.sessions.length}@${maxOf(db.sessions)}`, `${db.reports.length}@${maxOf(db.reports)}`, JSON.stringify(db.segments), JSON.stringify(db.checkpoints), pub, snap].join("|");

// Bộ lọc tối thiểu của PostgREST mà sessions.ts dùng: gte/lt/gt/in/or(col.eq|gte.val,…), head count.
type Pred = (r: Row) => boolean;
const orPred = (expr: string): Pred => {
  const parts = expr.split(",").map((p) => {
    const [col, op, ...v] = p.split(".");
    const val = v.join(".");
    return (r: Row) => (op === "eq" ? r[col] === val : op === "gte" ? String(r[col]) >= val : false);
  });
  return (r) => parts.some((f) => f(r));
};
vi.mock("../src/lib/supabaseClient", () => ({
  supabase: {
    rpc: () => Promise.resolve(rpcFails ? { data: null, error: { code: "XX" } } : { data: stamp(), error: null }),
    from: (table: string) => {
      const preds: Pred[] = [];
      let head = false;
      let range: [number, number] | null = null;
      let delta = false;
      let byIds = false;
      const run = () => {
        let rows = TABLES[table]().filter((r) => preds.every((p) => p(r)));
        if (head) {
          log.push(`${table}:count`);
          return { data: null, count: rows.length, error: null };
        }
        // DB sắp ngày giảm dần, giờ giảm dần, id tăng dần (fetchAllSessionRows).
        if (table === "live_sessions_secure") rows = [...rows].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.start_time).localeCompare(String(a.start_time)) || String(a.id).localeCompare(String(b.id)));
        if (range) rows = rows.slice(range[0], range[1] + 1);
        if (!range || range[0] === 0) log.push(`${table}:${delta ? "delta" : byIds ? "ids" : "load"}`);
        return { data: rows, error: null };
      };
      const q = {
        select: (_c?: string, o?: { head?: boolean }) => ((head = !!o?.head), q),
        order: () => q,
        gte: (c: string, v: string) => (preds.push((r) => String(r[c]) >= v), q),
        eq: (c: string, v: string) => (preds.push((r) => r[c] === v), q),
        lt: (c: string, v: string) => (preds.push((r) => String(r[c]) < v), q),
        gt: (c: string, v: string) => ((delta = true), preds.push((r) => String(r[c]) > v), q),
        in: (c: string, vs: string[]) => ((byIds = true), preds.push((r) => vs.includes(r[c] as string)), q),
        or: (e: string) => (preds.push(orPred(e)), q),
        limit: () => q,
        range: (a: number, b: number) => ((range = [a, b]), q),
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad)
      };
      return q;
    }
  }
}));


let disk: { owner: string; key: string; fullAt: number; data: unknown } | null = null;
vi.mock("../src/lib/db/sessionDisk", () => ({
  readSessionDisk: async (who: string, key: string) => (disk && disk.owner === who && disk.key === key ? structuredClone(disk) : null),
  writeSessionDisk: async (r: typeof disk) => {
    disk = structuredClone(r);
  }
}));

const ME = "me", FROM = "2026-11-15";
const T = (min: number) => new Date(Date.UTC(2026, 10, 22, 8, min)).toISOString();
const ses = (id: string, date: string, extra: Row = {}): Row => ({ id, date, start_time: "09:00", end_time: "12:00", status: "Scheduled", updated_at: T(0), actual_gmv: 0, host_id: "x", co_host_id: null, ...extra });
type Role = "admin" | "brand" | "talent" | "operations";
type Scope = { talentId: string; from: string } | null;
/** Mở app ở trang mới. */
async function openApp(role: Role = "admin", scope: Scope = null, userId = "u1") {
  vi.resetModules();
  const S = await import("../src/lib/db/sessions");
  S.setSessionScope(scope);
  S.setSessionViewer({ userId, role });
  log.length = 0;
  const list = await S.openSessions();
  const asked = [...log];
  await vi.advanceTimersByTimeAsync(2_000); // ghi xuống máy
  return { S, list, full: asked.filter((l) => l === "live_sessions_secure:load").length, asked };
}
/** Danh sách tải trọn từ DB lúc này — chuẩn để so. */
async function truth(role: Role = "admin", scope: Scope = null) {
  const kept = disk;
  disk = null;
  const { list } = await openApp(role, scope, "chuẩn");
  disk = kept;
  return list;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: Date.UTC(2026, 10, 22, 9) });
  disk = null;
  rpcFails = false;
  pub = "";
  snap = "0";
  db.sessions = [ses("a", "2026-11-20"), ses("b", "2026-12-02"), ses("old", "2026-10-01"), ses("mine", "2026-09-10", { host_id: ME }), ses("seg", "2026-10-07")];
  db.reports = [{ session_id: "a", updated_at: T(0), restart_count: 0 }, { session_id: "mine", updated_at: T(0), restart_count: 1 }];
  db.segments = [{ session_id: "seg", talent_id: ME, talent_name: "Tôi", role: "host", from_min: 0, to_min: 60 }];
  db.checkpoints = [];
});
afterEach(() => void vi.useRealTimers());

describe("nhân viên agency", () => {
  test("lần đầu tải trọn và lưu; mở lại không đổi gì ⇒ không đọc bảng nào", async () => {
    const first = await openApp();
    expect(first.full).toBe(1);
    const again = await openApp();
    expect(again.asked).toEqual([]);
    expect(again.list).toEqual(first.list);
  });

  test("sửa, thêm ca, thêm report, đổi đoạn giờ giữa hai lần mở ⇒ chỉ tải phần đổi, giống hệt tải trọn", async () => {
    await openApp();
    db.sessions[1] = ses("b", "2026-12-03", { updated_at: T(30), actual_gmv: 500 });
    db.sessions.push(ses("c", "2027-01-05", { updated_at: T(31) }));
    db.reports.push({ session_id: "b", updated_at: T(32), restart_count: 2 });
    db.segments = [];
    const again = await openApp();
    expect(again.full).toBe(0);
    expect(again.list).toEqual(await truth());
  });

  test("ca bị xoá ⇒ tải trọn; xoá một + thêm một cũng vậy", async () => {
    await openApp();
    db.sessions = db.sessions.filter((s) => s.id !== "old");
    const a = await openApp();
    expect(a.full).toBe(1);
    db.sessions = [...db.sessions.filter((s) => s.id !== "a"), ses("moi", "2026-12-09", { updated_at: T(40) })];
    const b = await openApp();
    expect(b.full).toBe(1);
    expect(b.list).toEqual(await truth());
  });

  test("phần đổi của lần trước cũng được lưu ⇒ lần mở thứ ba không tải lại", async () => {
    await openApp();
    db.sessions[0] = ses("a", "2026-11-20", { updated_at: T(30), actual_gmv: 9 });
    await openApp();
    expect((await openApp()).asked).toEqual([]);
  });

  test("phát hành report / thêm file giao ca không làm nhân viên tải trọn; role brand thì có", async () => {
    const { S } = await openApp();
    pub = "x";
    snap = "4";
    log.length = 0;
    await S.refreshSessions();
    expect(log.filter((l) => l.endsWith(":load"))).toEqual([]);
    const brand = await openApp("brand");
    pub = "y";
    log.length = 0;
    await brand.S.refreshSessions();
    expect(log).toContain("live_sessions_secure:load");
  });

  test("không hỏi được dấu ⇒ không hiện bản trên máy, tải trọn", async () => {
    await openApp();
    rpcFails = true;
    expect((await openApp()).full).toBe(1);
  });

  test("bản trên máy quá 7 ngày ⇒ tải trọn", async () => {
    await openApp();
    vi.setSystemTime(Date.now() + 7 * 86_400_000 + 1);
    expect((await openApp()).full).toBe(1);
  });

  test("bảng report có thêm cột (migration) ⇒ tải trọn, không để dòng cũ thiếu cột", async () => {
    await openApp();
    db.reports = db.reports.map((r) => ({ ...r, cot_moi: 1 }));
    db.reports[0].updated_at = T(30);
    expect((await openApp()).full).toBe(1);
  });

  test("người khác, vai trò khác, role brand ⇒ không dùng / không lưu", async () => {
    await openApp();
    expect((await openApp("admin", null, "u2")).full).toBe(1);
    expect((await openApp("operations", null, "u2")).full).toBe(1);
    disk = null;
    await openApp("brand");
    expect(disk).toBeNull();
  });

  test("làm mới chồng lúc đang mở app ⇒ chờ, không tải trọn hai lần", async () => {
    vi.resetModules();
    const S = await import("../src/lib/db/sessions");
    S.setSessionViewer({ userId: "u1", role: "admin" });
    log.length = 0;
    await Promise.all([S.openSessions(), S.refreshSessions(), S.fetchSessions()]);
    expect(log.filter((l) => l === "live_sessions_secure:load")).toHaveLength(1);
  });

  test("đổi tài khoản lúc đang tải ⇒ dữ liệu người trước không thành kho của người sau", async () => {
    vi.resetModules();
    const S = await import("../src/lib/db/sessions");
    S.setSessionViewer({ userId: "u1", role: "admin" });
    const late = S.loadSessionsFull(); // request đã bay bằng phiên của u1
    S.__resetSessionStore();
    S.setSessionViewer({ userId: "u2", role: "admin" });
    await late;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(disk).toBeNull();
  });
});

describe("talent", () => {
  const sc = (from = FROM): Scope => ({ talentId: ME, from });

  test("hôm sau mở lại: cửa sổ trượt, ca người khác ra khỏi cửa sổ thì bỏ, giống hệt tải trọn", async () => {
    await openApp("talent", sc());
    db.sessions.push(ses("moi", "2026-12-20", { updated_at: T(20) }));
    const again = await openApp("talent", sc("2026-11-21"));
    expect(again.full).toBe(0);
    expect(again.list.map((s) => s.id)).not.toContain("a");
    expect(again.list).toEqual(await truth("talent", sc("2026-11-21")));
  });

  test("ca cũ của mình bị xoá ⇒ không còn trên máy", async () => {
    await openApp("talent", sc());
    db.sessions = db.sessions.filter((s) => s.id !== "mine");
    expect((await openApp("talent", sc())).list).toEqual(await truth("talent", sc()));
  });

  test("ca cũ chuyển sang người khác ⇒ không còn trên máy", async () => {
    await openApp("talent", sc());
    db.sessions[3] = ses("mine", "2026-09-10", { host_id: "y", updated_at: T(30) });
    const again = await openApp("talent", sc());
    expect(again.list.map((s) => s.id)).not.toContain("mine");
    expect(again.list).toEqual(await truth("talent", sc()));
  });

  test("vừa được xếp vào đoạn giờ của ca cũ / bị rút khỏi đoạn ⇒ đúng như tải trọn", async () => {
    await openApp("talent", sc());
    db.segments = [{ session_id: "old", talent_id: ME, talent_name: "Tôi", role: "host", from_min: 0, to_min: 60 }];
    const again = await openApp("talent", sc());
    expect(again.full).toBe(0);
    expect(again.list.map((s) => s.id)).toContain("old");
    expect(again.list).toEqual(await truth("talent", sc()));
  });

  test("talent khác trên cùng tài khoản ⇒ tải trọn theo phạm vi mới", async () => {
    await openApp("talent", sc());
    expect((await openApp("talent", { talentId: "khac", from: FROM })).full).toBeGreaterThan(0);
  });
});

test("App mở danh sách ca qua openSessions, và đăng xuất thì xoá bản trên máy", () => {
  const hook = fs.readFileSync("src/hooks/useWorkspaceData.ts", "utf8");
  expect(hook).toMatch(/full \? openSessions\(\)/);
  expect(hook).not.toMatch(/loadSessionsFull\(/);
  expect(fs.readFileSync("src/hooks/useAuth.tsx", "utf8")).toMatch(/setSessionDiskOwner\(authUserId\)/);
});
