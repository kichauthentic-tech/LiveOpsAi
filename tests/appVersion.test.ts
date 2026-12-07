import { describe, expect, it } from "vitest";
import { extractEntryScript, isNewerBuild } from "../src/lib/appVersion";

describe("appVersion", () => {
  const built = (hash: string) =>
    `<!doctype html><html><head><link rel="modulepreload" crossorigin href="/assets/vendor-aa.js">` +
    `<script type="module" crossorigin src="/assets/index-${hash}.js"></script></head><body><div id="root"></div></body></html>`;

  it("đọc file entry trong index.html đã build", () => {
    expect(extractEntryScript(built("Do8fGc4p"))).toBe("/assets/index-Do8fGc4p.js");
  });

  it("bỏ qua index.html dev (không có file /assets/)", () => {
    expect(extractEntryScript('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  });

  it("chỉ báo bản mới khi đọc được cả hai và khác nhau", () => {
    const a = extractEntryScript(built("aaa"));
    const b = extractEntryScript(built("bbb"));
    expect(isNewerBuild(a, b)).toBe(true);
    expect(isNewerBuild(a, a)).toBe(false);
    expect(isNewerBuild(a, extractEntryScript("<html>lỗi</html>"))).toBe(false);
    expect(isNewerBuild(null, b)).toBe(false);
  });
});
