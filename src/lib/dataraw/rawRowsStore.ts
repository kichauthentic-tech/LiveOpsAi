// LƯU DÒNG THÔ XUỐNG MÁY (IndexedDB) — 02/12. Cache trong bộ nhớ của fetchRowsPaged mất khi tải lại trang (F5, mở
// tab mới), nên mỗi lần như vậy app kéo lại trọn dòng thô của các đợt (CROCS T11 riêng product_list 6,5 MB JSON).
// Đo 27/11–02/12: egress Supabase vọt đúng những ngày admin mở Report Tháng / Dữ Liệu Gốc nhiều (~180–205 MB/ngày),
// ngày chỉ có talent ~30 MB. Lớp này giữ dòng của từng đợt trên máy, kèm DẤU của đợt (imported_at); lần mở sau
// fetchRowsPaged hỏi dấu (~100 byte/đợt, vốn đã hỏi) — trùng dấu + đủ số dòng thì dùng bản trên máy, không tải lại.
//
// An toàn dữ liệu: bản lưu gắn với TÀI KHOẢN đang đăng nhập (setRawRowsOwner, gọi từ useAuth). Đăng xuất ⇒ xoá sạch;
// người khác đăng nhập cùng trình duyệt ⇒ xoá bản của người trước. Không có IndexedDB (trình duyệt riêng tư, test
// Node) hay lỗi bất kỳ ⇒ im lặng bỏ qua, app chạy như trước (đọc mạng).
type Rows = Record<string, unknown>[];
interface Meta {
  key: string;
  owner: string;
  importId: string;
  stamp: string;
  n: number;
  usedAt: number;
}

const DB_NAME = "liveops-raw-rows";
const DB_VERSION = 1;
const MAX_STORED_ROWS = 60_000; // ~120 MB JSON tối đa trên máy; vượt thì bỏ đợt lâu không dùng nhất
let owner: string | null = null;
let dbP: Promise<IDBDatabase | null> | null = null;

function idb(): IDBFactory | null {
  try {
    return typeof indexedDB !== "undefined" ? indexedDB : null;
  } catch {
    return null;
  }
}

function open(): Promise<IDBDatabase | null> {
  if (dbP) return dbP;
  const f = idb();
  if (!f) return (dbP = Promise.resolve(null));
  dbP = new Promise((resolve) => {
    try {
      const req = f.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
        if (!db.objectStoreNames.contains("rows")) db.createObjectStore("rows");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbP;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const keyOf = (o: string, importId: string) => `${o}|${importId}`;

/** Gọi khi tài khoản đổi (useAuth). null = đăng xuất ⇒ xoá sạch. Đổi sang người khác ⇒ xoá bản của người trước. */
export function setRawRowsOwner(next: string | null): void {
  if (next === owner) return;
  owner = next;
  void dropOtherOwners(next);
}

async function dropOtherOwners(keep: string | null): Promise<void> {
  try {
    const db = await open();
    if (!db) return;
    if (keep === null) {
      const tx = db.transaction(["meta", "rows"], "readwrite");
      tx.objectStore("meta").clear();
      tx.objectStore("rows").clear();
      await txDone(tx);
      return;
    }
    const metas = (await done(db.transaction("meta").objectStore("meta").getAll())) as Meta[];
    const gone = metas.filter((m) => m.owner !== keep).map((m) => m.key);
    if (gone.length > 0) await removeKeys(db, gone);
  } catch {
    /* bỏ qua */
  }
}

async function removeKeys(db: IDBDatabase, keys: string[]): Promise<void> {
  const tx = db.transaction(["meta", "rows"], "readwrite");
  for (const k of keys) {
    tx.objectStore("meta").delete(k);
    tx.objectStore("rows").delete(k);
  }
  await txDone(tx);
}

/** Bản trên máy của các đợt (chỉ của tài khoản hiện tại). Thiếu/lỗi ⇒ không có khoá đó. */
export async function readStoredRows(importIds: string[]): Promise<Map<string, { stamp: string; rows: Rows }>> {
  const out = new Map<string, { stamp: string; rows: Rows }>();
  const o = owner;
  if (!o || importIds.length === 0) return out;
  try {
    const db = await open();
    if (!db) return out;
    const tx = db.transaction(["meta", "rows"], "readonly");
    const metaStore = tx.objectStore("meta");
    const rowStore = tx.objectStore("rows");
    await Promise.all(
      importIds.map(async (id) => {
        const k = keyOf(o, id);
        const [m, rows] = await Promise.all([done(metaStore.get(k)) as Promise<Meta | undefined>, done(rowStore.get(k)) as Promise<Rows | undefined>]);
        if (m && Array.isArray(rows) && rows.length === m.n) out.set(id, { stamp: m.stamp, rows });
      })
    );
    if (owner !== o) return new Map(); // đổi tài khoản giữa chừng
    void touch(db, o, [...out.keys()]);
  } catch {
    return new Map();
  }
  return out;
}

async function touch(db: IDBDatabase, o: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const tx = db.transaction("meta", "readwrite");
    const st = tx.objectStore("meta");
    const now = Date.now();
    for (const id of ids) {
      const m = (await done(st.get(keyOf(o, id)))) as Meta | undefined;
      if (m) st.put({ ...m, usedAt: now });
    }
    await txDone(tx);
  } catch {
    /* bỏ qua */
  }
}

/** Ghi dòng của các đợt (chỉ đợt đã xác nhận dấu). Đợt rỗng không ghi. */
export async function writeStoredRows(entries: { importId: string; stamp: string; rows: Rows }[]): Promise<void> {
  const o = owner;
  const list = entries.filter((e) => e.rows.length > 0);
  if (!o || list.length === 0) return;
  try {
    const db = await open();
    if (!db) return;
    const tx = db.transaction(["meta", "rows"], "readwrite");
    const now = Date.now();
    for (const e of list) {
      const k = keyOf(o, e.importId);
      tx.objectStore("meta").put({ key: k, owner: o, importId: e.importId, stamp: e.stamp, n: e.rows.length, usedAt: now } satisfies Meta);
      tx.objectStore("rows").put(e.rows, k);
    }
    await txDone(tx);
    if (owner !== o) return void dropOtherOwners(owner);
    await prune(db);
  } catch {
    /* hết chỗ / lỗi ghi ⇒ bỏ qua, lần sau đọc mạng như cũ */
  }
}

async function prune(db: IDBDatabase): Promise<void> {
  const metas = ((await done(db.transaction("meta").objectStore("meta").getAll())) as Meta[]).sort((a, b) => b.usedAt - a.usedAt);
  let total = 0;
  const gone: string[] = [];
  for (const m of metas) {
    total += m.n;
    if (total > MAX_STORED_ROWS) gone.push(m.key);
  }
  if (gone.length > 0) await removeKeys(db, gone);
}

/** Bỏ bản trên máy của một đợt (ghi đè / xoá) hoặc tất cả. */
export async function deleteStoredRows(importId?: string): Promise<void> {
  try {
    const db = await open();
    if (!db) return;
    if (importId === undefined) {
      const tx = db.transaction(["meta", "rows"], "readwrite");
      tx.objectStore("meta").clear();
      tx.objectStore("rows").clear();
      await txDone(tx);
      return;
    }
    const metas = (await done(db.transaction("meta").objectStore("meta").getAll())) as Meta[];
    const keys = metas.filter((m) => m.importId === importId).map((m) => m.key);
    if (keys.length > 0) await removeKeys(db, keys);
  } catch {
    /* bỏ qua */
  }
}
