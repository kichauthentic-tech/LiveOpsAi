// LƯU DANH SÁCH CA TRÊN MÁY (IndexedDB) — 27/12. Mỗi lần mở app / F5, admin kéo lại trọn danh sách ca (đo 27/12: 4,7 MB
// JSON trong 7,5 MB một lần mở, 2.977 ca), trong khi một ngày chỉ ~170 ca đổi. Ở đây giữ bản THÔ của lượt nạp gần nhất
// kèm DẤU thay đổi (0214); lần mở sau sessions.ts hỏi dấu rồi chỉ tải phần đã đổi (`openSessions`).
//
// Bản trên máy KHÔNG BAO GIỜ được hiện khi chưa hỏi dấu: không hỏi được / lệch ⇒ tải trọn như trước.
// An toàn dữ liệu (cùng luật rawRowsStore.ts): một bản duy nhất, gắn với TÀI KHOẢN; đăng xuất hoặc người khác đăng nhập ⇒
// xoá. Không có IndexedDB hay lỗi bất kỳ ⇒ im lặng bỏ qua, app chạy như trước.
//
// Tắt: một máy = mở app với `?luu-ca=tat` (bật lại `?luu-ca=bat`); mọi máy = đổi SESSION_DISK_ENABLED rồi deploy.
export const SESSION_DISK_ENABLED = true;
const FLAG = "liveops.luu-ca";
const DB_NAME = "liveops-sessions";
const STORE = "list";
const KEY = "current";

export interface SessionDiskRecord<T> {
  owner: string;
  /** Vai trò, phạm vi, bộ cột: khác một chữ là không dùng. */
  key: string;
  /** Lúc tải TRỌN gần nhất (ms) — quá hạn thì tải trọn lại dù dấu khớp. */
  fullAt: number;
  data: T;
}

let owner: string | null = null;
let dbP: Promise<IDBDatabase | null> | null = null;

function readFlag(): boolean {
  if (!SESSION_DISK_ENABLED) return false;
  try {
    const q = new URLSearchParams(window.location.search).get("luu-ca");
    if (q === "tat") localStorage.setItem(FLAG, "tat");
    else if (q === "bat") localStorage.removeItem(FLAG);
    return localStorage.getItem(FLAG) !== "tat";
  } catch {
    return true;
  }
}
// Đọc một lần lúc mở app: App có thể đổi URL sau đó.
const enabled = readFlag();

function open(): Promise<IDBDatabase | null> {
  if (dbP) return dbP;
  return (dbP = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

async function run<R>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<R>): Promise<R | undefined> {
  try {
    const db = await open();
    if (!db) return undefined;
    return await new Promise<R>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    return undefined;
  }
}

export async function clearSessionDisk(): Promise<void> {
  await run("readwrite", (s) => s.delete(KEY));
}

/** Gọi khi tài khoản đổi (useAuth). Đăng xuất ⇒ xoá; người khác ⇒ xoá bản của người trước. */
export function setSessionDiskOwner(next: string | null): void {
  if (next === owner) return;
  owner = next;
  if (next === null || !enabled) return void clearSessionDisk();
  void run<SessionDiskRecord<unknown> | undefined>("readonly", (s) => s.get(KEY)).then((r) => {
    if (r && r.owner !== next && owner === next) return clearSessionDisk();
  });
}

export async function readSessionDisk<T>(who: string, key: string): Promise<SessionDiskRecord<T> | null> {
  if (!enabled) return null;
  const r = await run<SessionDiskRecord<T> | undefined>("readonly", (s) => s.get(KEY));
  return r && r.owner === who && r.key === key ? r : null;
}

export async function writeSessionDisk<T>(rec: SessionDiskRecord<T>): Promise<void> {
  if (!enabled || owner !== rec.owner) return;
  await run("readwrite", (s) => s.put(rec, KEY));
  if (owner !== rec.owner) await clearSessionDisk(); // đăng xuất / đổi người trong lúc đang ghi
}
