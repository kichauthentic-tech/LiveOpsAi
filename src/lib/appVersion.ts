import { useSyncExternalStore } from "react";

// Báo "đã có bản mới" (07/12). App là trang đơn: đổi menu không tải lại code, nên tab mở từ trước một lần deploy
// cứ chạy giao diện cũ (dữ liệu vẫn mới) — 07/12 user thấy "Finance & P&L" cũ trên production dù menu P&L đã lên
// từ 06/12. Không thêm bước build: mỗi bản build Vite đặt tên file entry có hash (/assets/index-<hash>.js) vào
// index.html ⇒ tải index.html mới và so tên file entry với file tab đang chạy là biết có deploy mới hay chưa.
// Không tự reload (có thể đang nhập dở form) — chỉ hiện thanh mời tải lại. Chunk cũ hỏng khi đổi tab thì
// installStaleChunkReload (lazyNamed.ts) vẫn tự reload như trước.

const CHECK_EVERY_MS = 5 * 60_000;
const MIN_GAP_MS = 60_000; // focus/visibility dồn dập không bắn nhiều request

/** Tên file JS entry trong một index.html đã build (`<script type="module" … src="/assets/index-x.js">`). */
export function extractEntryScript(html: string): string | null {
  for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
    if (!/\btype=["']module["']/i.test(tag)) continue;
    const src = tag.match(/\bsrc=["']([^"']+)["']/i)?.[1];
    if (src && /\/assets\//.test(src)) return src;
  }
  return null;
}

/** Có bản mới khi cả hai đều đọc được và khác nhau (đọc lỗi ⇒ coi như chưa có, không báo nhầm). */
export function isNewerBuild(running: string | null, latest: string | null): boolean {
  return !!running && !!latest && running !== latest;
}

let available = false;
const listeners = new Set<() => void>();

function setAvailable() {
  if (available) return;
  available = true;
  listeners.forEach((l) => l());
}

export function useNewVersionAvailable(): boolean {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => available,
    () => false
  );
}

function runningEntry(): string | null {
  for (const s of Array.from(document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'))) {
    const src = s.getAttribute("src");
    if (src && /\/assets\//.test(src)) return src;
  }
  return null;
}

export function installNewVersionCheck(): void {
  // Dev (Vite HMR) không có file entry hash — tắt.
  if (!import.meta.env.PROD) return;
  const running = runningEntry();
  if (!running) return;

  let lastCheck = Date.now();
  let inFlight = false;
  const check = async () => {
    if (available || inFlight || document.visibilityState !== "visible") return;
    if (Date.now() - lastCheck < MIN_GAP_MS) return;
    lastCheck = Date.now();
    inFlight = true;
    try {
      const res = await fetch(`/index.html?v=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      if (isNewerBuild(running, extractEntryScript(await res.text()))) setAvailable();
    } catch {
      /* mất mạng — lần sau thử lại */
    } finally {
      inFlight = false;
    }
  };

  window.setInterval(check, CHECK_EVERY_MS);
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
}
