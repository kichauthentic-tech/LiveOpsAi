// Bản sao Working File trên Google Sheet (01/12/2026): server `src/server/sheetFeed.ts` + Apps Script `scripts/sheets/WorkingFileSync.gs`.
// Phần Apps Script chạy THẬT trong vm với một Google Sheet giả trong bộ nhớ (lưới ô có giá trị / công thức / màu chữ), để kiểm luật
// ghi: dòng có app_id ghi đè, dòng gõ tay không đụng, ô công thức giữ, ca huỷ/xoá giữ dòng + xám, ca chèn giữa đúng thứ tự.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, test } from "vitest";
import {
  buildSheetRows,
  normalizeRequest,
  planFeed,
  tokenOk,
  toSheetRow,
  vnToday,
  type FeedReport,
  type FeedSegment,
  type FeedSession,
  type FeedTalent,
  type SheetRow
} from "../src/server/sheetFeed";

const session = (over: Partial<FeedSession> = {}): FeedSession => ({
  id: "00000000-0000-0000-0000-000000000001",
  date: "2026-11-28",
  start_time: "20:00:00",
  end_time: "23:00:00",
  status: "Completed",
  platform: "TikTok",
  brand_name: "VERA",
  host_id: "h1",
  host_name: "Trần Ngọc Bảo Thy",
  co_host_id: "c1",
  co_host_name: "Nguyễn Thị Vy",
  actual_gmv: 10_812_513,
  total_orders: 38,
  total_views: 2728,
  avg_watch_time_seconds: 29,
  impressions: 30732,
  product_clicks: 1200,
  actual_start_at: "2026-11-28T13:02:00Z",
  actual_end_at: "2026-11-28T16:18:00Z",
  data_source: "tiktok_reconciled",
  cancel_reason: null,
  excluded_from_reports: false,
  live_room_ids: ["7713948844338465543"],
  tiktok_room_id: null,
  updated_at: "2026-11-29T00:00:00Z",
  ...over
});
const talents: FeedTalent[] = [
  { id: "h1", name: "Trần Ngọc Bảo Thy", nickname: "Thy" },
  { id: "c1", name: "Nguyễn Thị Vy", nickname: "T.Vy" },
  { id: "h2", name: "Lê Minh Nhật", nickname: "" }
];
const tmap = new Map(talents.map((t) => [t.id, t]));

describe("server: một ca → một dòng Working File", () => {
  test("tên ngắn, giờ live thực (giờ VN), tỷ lệ tính lại từ số đếm của riêng ca, link TikTok từ room id", () => {
    const r = toSheetRow(session(), undefined, [], tmap);
    expect(r).toMatchObject({ tabKey: "VERA|TikTok", host: "Thy", tro: "T.Vy", start: "20:02", end: "23:18", gmvLive: 10_812_513, source: "Đã đối soát", state: "active" });
    expect(r.err).toBeCloseTo(2728 / 30732);
    expect(r.ctrLive).toBeCloseTo(1200 / 2728);
    expect(r.ctor).toBeCloseTo(38 / 1200);
    expect(r.aov).toBeCloseTo(10_812_513 / 38);
    expect(r.link1).toBe("https://shop.tiktok.com/workbench/live/overview?room_id=7713948844338465543&region=VN");
    expect(r.gpm).toBeNull(); // GPM chỉ cho Shopee
  });

  test("không nickname ⇒ 2 từ cuối họ tên; không trợ ⇒ No Assistant; không số ⇒ ô trống chứ không ghi 0", () => {
    const r = toSheetRow(session({ host_id: "h2", host_name: "Lê Minh Nhật", co_host_id: null, co_host_name: "", total_views: 0, impressions: 0, product_clicks: 0 }), undefined, [], tmap);
    expect(r.host).toBe("Minh Nhật");
    expect(r.tro).toBe("No Assistant");
    expect([r.err, r.ctrLive, r.views]).toEqual([null, null, null]);
  });

  test("đổi người giữa ca ⇒ 'Thy (2h) → Minh Nhật (1h)' và cờ segmented", () => {
    const segs: FeedSegment[] = [
      { session_id: session().id, talent_id: "h2", role: "host", from_min: 120, to_min: 180 },
      { session_id: session().id, talent_id: "h1", role: "host", from_min: 0, to_min: 120 }
    ];
    const r = toSheetRow(session(), undefined, segs, tmap);
    expect(r.host).toBe("Thy (2h) → Minh Nhật (1h)");
    expect(r.tro).toBe("T.Vy");
    expect(r.segmented).toBe(true);
    // Vai chỉ có 1 người cả ca (vì vai kia đổi người) ⇒ chỉ tên.
    const one = toSheetRow(session(), undefined, [...segs, { session_id: session().id, talent_id: "c1", role: "co_host", from_min: 0, to_min: 180 }], tmap);
    expect(one.tro).toBe("T.Vy");
  });

  test("ca huỷ / bị loại / chưa live; khai giao ca (trễ, off sớm, restart, ATC Shopee)", () => {
    expect(toSheetRow(session({ status: "Cancelled", cancel_reason: "Brand dời lịch" }), undefined, [], tmap)).toMatchObject({ state: "cancelled", statusLive: "HUỶ: Brand dời lịch" });
    expect(toSheetRow(session({ excluded_from_reports: true }), undefined, [], tmap).state).toBe("excluded");
    const up = toSheetRow(session({ status: "Upcoming", actual_gmv: 0, actual_start_at: null, actual_end_at: null, data_source: "manual" }), undefined, [], tmap);
    expect(up).toMatchObject({ gmvLive: null, source: "Chưa live", start: "20:00", end: "23:00" });
    const rep: FeedReport = {
      session_id: session().id, restart_count: 2, cross_live: true, host_late: true, late_minutes: 30, early_leave_minutes: 45,
      status_note: "rớt mạng", gmv_total: null, dashboard_link_1: null, dashboard_link_2: null, atc_count: 59
    };
    const shp = toSheetRow(session({ platform: "Shopee", live_room_ids: ["SHP-2026-11-30-1956"], total_views: 2000, actual_gmv: 7_000_000 }), rep, [], tmap);
    expect(shp).toMatchObject({ tabKey: "VERA|Shopee", restart: true, crossLive: true, late: "Trễ 30p", statusLive: "Restart 2 lần · Kết thúc sớm 45p · rớt mạng", atc: 59, link1: "" });
    expect(shp.gpm).toBeCloseTo(3_500_000); // 7 triệu / (2.000 view / 1.000)
  });

  test("buildSheetRows sắp theo tab → ngày → giờ", () => {
    const rows = buildSheetRows(
      [session({ id: "b", date: "2026-11-29" }), session({ id: "a", date: "2026-11-28", actual_start_at: "2026-11-28T03:00:00Z" }), session({ id: "c", brand_name: "CROCS" })],
      [], [], talents
    );
    expect(rows.map((r) => r.id)).toEqual(["c", "a", "b"]);
  });
});

describe("server: kế hoạch đọc (egress)", () => {
  const stamp = "925@2026-12-01T01:00:00Z|388@2026-12-01T01:00:00Z|segA|ckA|pub|401";
  test("dấu không đổi ⇒ không đọc bảng nào, kể cả khi sheet gửi kèm id ca đổi người", () => {
    expect(planFeed({ mode: "delta", from: "2026-11-01", stamp, since: "2026-12-01T00:00:00Z", ids: ["x"] }, stamp).unchanged).toBe(true);
  });
  test("chưa có mốc ⇒ đọc cả cửa sổ; đoạn giờ đổi ⇒ đọc ca có đoạn; chỉ report đổi ⇒ không", () => {
    expect(planFeed({ mode: "delta", from: "2026-11-01" }, stamp).full).toBe(true);
    const p = planFeed({ mode: "delta", from: "2026-11-01", stamp, since: "x" }, stamp.replace("925@", "924@").replace("segA", "segB"));
    expect(p).toMatchObject({ unchanged: false, full: false, needSegmentSessions: true });
    expect(planFeed({ mode: "delta", from: "2026-11-01", stamp, since: "x" }, stamp.replace("388@2026-12-01T01", "388@2026-12-01T02"))).toMatchObject({ needSegmentSessions: false });
  });
  test("không đọc ca tương lai, cửa sổ ≤ 62 ngày, id rác bị bỏ", () => {
    const now = Date.parse("2026-12-01T05:00:00Z");
    expect(vnToday(Date.parse("2026-11-30T18:30:00Z"))).toBe("2026-12-01");
    expect(normalizeRequest({ from: "2026-11-01", to: "2026-12-31" }, now)).toMatchObject({ to: "2026-12-01" });
    expect(normalizeRequest({ from: "2026-08-01" }, now)).toMatch(/62/);
    expect(normalizeRequest({ from: "01/11/2026" }, now)).toMatch(/YYYY-MM-DD/);
    expect(normalizeRequest({ from: "2026-11-01", ids: ["'; drop", "00000000-0000-0000-0000-000000000001"], windowCount: 506 }, now)).toMatchObject({ ids: ["00000000-0000-0000-0000-000000000001"], windowCount: 506 });
  });
  test("mã đồng bộ: thiếu env / sai / ngắn ⇒ từ chối", () => {
    const tok = "abcdefghijklmnopqrstuvwxyz012345";
    expect(tokenOk(`Bearer ${tok}`, tok)).toBe(true);
    expect(tokenOk(`Bearer ${tok}x`, tok)).toBe(false);
    expect(tokenOk(`Bearer ${tok}`, undefined)).toBe(false);
    expect(tokenOk("Bearer short", "short")).toBe(false);
    // Giá trị env dán dính xuống dòng / khoảng trắng / ngoặc kép vẫn khớp.
    expect(tokenOk(`Bearer ${tok}`, ` "${tok}"\n`)).toBe(true);
  });
});

// ───────────────────────── Google Sheet giả cho Apps Script ─────────────────────────

interface Cell { v: unknown; f: string; color: string; bold: boolean; fmt: string }

/* eslint-disable @typescript-eslint/no-explicit-any -- giả lập API Apps Script bằng Proxy: kiểu động là chủ đích */
/** Đối tượng "nuốt" mọi lệnh định dạng (setBackground, merge, luật tô màu…) — test chỉ kiểm giá trị ô, không kiểm giao diện. */
function chain(): any {
  const f = function () { return chain(); };
  return new Proxy(f, { get: (_t, p) => (p === Symbol.toPrimitive ? () => "" : chain()) });
}
/** Bọc đối tượng thật: hàm có sẵn thì gọi, hàm chưa giả lập thì trả `fallback(self)` để gọi nối tiếp không vỡ. */
function permissive<T extends object>(obj: T, fallback: (self: any) => any): any {
  const self: any = new Proxy(obj, {
    get: (t: any, p) => (p in t ? (typeof t[p] === "function" ? t[p].bind(t) : t[p]) : () => fallback(self))
  });
  return self;
}
const blank = (): Cell => ({ v: "", f: "", color: "#000000", bold: false, fmt: "" });

class FakeSheet {
  /** Vùng của bảng tính giả — mặc định Việt Nam như sheet thật của team (công thức dùng ";"). */
  static locale = "vi_VN";
  grid: Cell[][] = [];
  hidden = new Set<number>();
  constructor(public name: string) {}
  getName() { return this.name; }
  private cell(r: number, c: number) {
    while (this.grid.length < r) this.grid.push([]);
    const row = this.grid[r - 1];
    while (row.length < c) row.push(blank());
    return row[c - 1];
  }
  getLastRow() {
    for (let r = this.grid.length; r >= 1; r--) if (this.grid[r - 1].some((x) => x.v !== "" || x.f)) return r;
    return 0;
  }
  getLastColumn() {
    let m = 0;
    for (const row of this.grid) row.forEach((x, i) => { if (x.v !== "" || x.f) m = Math.max(m, i + 1); });
    return m;
  }
  getRange(r: number, c: number, nr = 1, nc = 1) {
    const cells = () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => this.cell(r + i, c + j)));
    const range: any = {
      getValues: () => cells().map((row) => row.map((x) => (x.f ? "" : x.v))),
      getValue: () => this.cell(r, c).v,
      getFormulas: () => cells().map((row) => row.map((x) => x.f)),
      getFontColors: () => cells().map((row) => row.map((x) => x.color)),
      setValues: (vals: unknown[][]) => {
        cells().forEach((row, i) => row.forEach((x, j) => {
          const v = vals[i][j];
          // Công thức qua setValues ⇒ coi là LỖI như Google vùng VN (#ERROR!) để test bắt được.
          if (typeof v === "string" && v.startsWith("=")) { x.v = "#ERROR! " + v; x.f = ""; } else { x.v = v; x.f = ""; }
        }));
        return range;
      },
      setValue: (v: unknown) => range.setValues([[v]]),
      // Phép thử kiểu công thức của script: sheet giả mặc định vùng VN ⇒ "=SUM(1,2)" lỗi, "=SUM(1;2)" = 3.
      setFormula: (f: string) => {
        const x = this.cell(r, c);
        x.f = f;
        x.v = f === "=SUM(1,2)" ? (FakeSheet.locale === "en_US" ? 3 : "#ERROR!") : "";
        return proxy;
      },
      // Giống Google: setValues KHÔNG được dùng cho công thức (vùng VN đọc sai) — test bắt lỗi đó bằng cách ghi chuỗi thô.
      setFormulas: (fs: string[][]) => {
        cells().forEach((row, i) => row.forEach((x, j) => { x.f = fs[i][j]; x.v = ""; }));
        return proxy;
      },
      setNumberFormat: (fmt: string) => { cells().forEach((row) => row.forEach((x) => (x.fmt = fmt))); return range; },
      setFontColor: (col: string | null) => { cells().forEach((row) => row.forEach((x) => (x.color = col ?? "#000000"))); return range; },
      setFontWeight: (w: string) => { cells().forEach((row) => row.forEach((x) => (x.bold = w === "bold"))); return proxy; },
      clear: () => { cells().forEach((row) => row.forEach((x) => Object.assign(x, blank()))); return proxy; },
      getSheet: () => this
    };
    // Lệnh định dạng chưa giả lập ⇒ trả lại chính range để gọi nối tiếp (vd .breakApart().clear()).
    const proxy = permissive(range, (self) => self);
    for (const k of ["setValues", "setNumberFormat", "setFontColor"]) {
      const orig = range[k];
      range[k] = (...a: unknown[]) => { orig(...a); return proxy; };
    }
    return proxy;
  }
  getMaxRows() { return Math.max(this.grid.length, 1000); }
  getMaxColumns() { return 26; }
  clear() { this.grid = []; }
  insertRowAfter(r: number) { this.insertRowsAfter(r, 1); }
  insertRowsAfter(r: number, k: number) { this.cell(r, 1); this.grid.splice(r, 0, ...Array.from({ length: k }, () => [] as Cell[])); }
  insertRowBefore(r: number) { this.cell(r, 1); this.grid.splice(r - 1, 0, []); }
  deleteRows(r: number, k: number) { this.grid.splice(r - 1, k); }
  hideColumns(c: number) { this.hidden.add(c); }
  setFrozenRows() {}
  /** Bảng giá trị đọc được (công thức hiện dạng chuỗi) để so sánh trong test. */
  dump() { return this.grid.map((row) => row.map((x) => x.f || x.v)); }
}

function makeGas(responses: unknown[]) {
  const sheets: FakeSheet[] = [];
  const props = new Map<string, string>([["FEED_URL", "https://app.test/api/sheet-feed"], ["FEED_TOKEN", "t".repeat(32)]]);
  const requests: Record<string, unknown>[] = [];
  const ss = {
    getSheets: () => sheets.map((s) => permissive(s, () => chain())),
    getSheetByName: (n: string): FakeSheet | null => { const s = sheets.find((x) => x.name === n); return s ? (permissive(s, () => chain()) as FakeSheet) : null; },
    insertSheet: (n: string, idx?: number) => {
      const s = new FakeSheet(n);
      if (typeof idx === "number") sheets.splice(idx, 0, s); else sheets.push(s);
      return permissive(s, () => chain()) as FakeSheet;
    },
    setActiveSheet: () => {},
    moveActiveSheet: () => {},
    getSpreadsheetTimeZone: () => "Asia/Ho_Chi_Minh",
    getSpreadsheetLocale: () => FakeSheet.locale,
    toast: () => {}
  };
  const ctx = vm.createContext({
    SpreadsheetApp: permissive({ getActive: () => ss }, () => chain()),
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v), deleteProperty: (k: string) => props.delete(k) }) },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    UrlFetchApp: {
      fetch: (_url: string, opt: { payload: string }) => {
        requests.push(JSON.parse(opt.payload));
        const body = responses.shift();
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) };
      }
    },
    Utilities: { formatDate: (d: Date, tz: string, pat: string) => (pat === "yyyy-MM-dd" ? d.toLocaleDateString("sv-SE", { timeZone: tz }) : d.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" })) }
  });
  vm.runInContext(readFileSync(join(__dirname, "..", "scripts", "sheets", "WorkingFileSync.gs"), "utf8"), ctx);
  return { ctx, ss, sheets, props, requests, run: (code: string) => vm.runInContext(code, ctx) };
}

const row = (over: Partial<SheetRow>): SheetRow => ({
  ...toSheetRow(session(), undefined, [], tmap),
  ...over
});
const resp = (rows: SheetRow[], extra: Record<string, unknown> = {}) => ({ unchanged: false, stamp: `s${Math.random()}`, since: "2026-12-01T00:00:00Z", from: "2026-11-01", to: "2026-12-01", rows, windowCount: 3, ...extra });

describe("Apps Script: nhận cột theo tiêu đề của 6 tab Working File thật", () => {
  const headers = JSON.parse(readFileSync(join(__dirname, "fixtures", "working-file", "headers.json"), "utf8")) as Record<string, { headers: string[] }>;
  const gas = makeGas([]);
  const map = (tab: string, platform: string) =>
    Object.fromEntries(headers[tab].headers.map((h) => [gas.run(`normHeader_(${JSON.stringify(h)})`), gas.run(`fieldOfHeader_(${JSON.stringify(h)}, ${JSON.stringify(platform)})`)]));

  test("TikTok: mọi cột app có số đều nhận ra, cột app không có số (GMV CROSS, ADS COST) bỏ trống", () => {
    for (const tab of ["VERA TTS.", "FUJIWA TTS.", "CROCS.", "FRANKLIN"]) {
      const m = map(tab, "TikTok");
      // CROCS ghi "-" ở cột Thứ ⇒ không có weekday; dòng mới vẫn có ngày, chỉ thiếu chữ "Thứ n".
      const need = ["date", "start", "end", "host", "tro", "gmvLive", "views", "impressions", "err", "ctor", "aov", "avgView", "restart", "late", "statusLive", "link1", "link2", "duration", "perHour"];
      for (const f of tab === "CROCS." ? need : [...need, "weekday"]) {
        expect(Object.values(m), `${tab} thiếu ${f}`).toContain(f);
      }
      expect(m["gmv cross"] ?? null).toBeNull();
      expect(m["ads cost"]).toBeNull();
    }
  });
  test("Shopee: ATC, Total view, AVG VIEW, GPM, CTR nhận ra; CO / Xu bỏ trống", () => {
    const m = map("VERA SHOPEE.", "Shopee");
    expect(m).toMatchObject({ atc: "atc", "total view": "views", "avg view": "avgView", gpm: "gpm", ctr: "ctrLive", co: null, "xu đã tung": null });
  });
});

describe("Apps Script: luật ghi vào sheet", () => {
  const A = "00000000-0000-0000-0000-00000000000a";
  const B = "00000000-0000-0000-0000-00000000000b";
  const C = "00000000-0000-0000-0000-00000000000c";
  const D = "00000000-0000-0000-0000-00000000000d";

  test("lần cài đầu: tạo tab theo brand×sàn, mỗi ca 1 dòng, cột Thứ/Thời lượng/AVG-hour là công thức, có dòng THÁNG khi sang tháng", () => {
    const g = makeGas([resp([row({ id: A, date: "2026-11-30" }), row({ id: B, date: "2026-12-01", start: "10:00", end: "13:00" }), row({ id: C, tabKey: "VERA|Shopee", platform: "Shopee" })])]);
    g.run("runSync_('full')");
    const tts = g.ss.getSheetByName("VERA TTS.")!;
    const d = tts.dump();
    // Dòng 1: dải nhóm; dòng 2: tên cột (đã gọn — xem README).
    expect(d[0].slice(0, 8)).toEqual(["CA", "", "", "", "", "NGƯỜI", "", "KẾT QUẢ"]);
    expect(d[1]).toEqual(["Thứ", "Ngày", "Bắt đầu", "Kết thúc", "Giờ live", "Host", "Trợ", "GMV Live", "GMV/giờ", "Giá TB/đơn", "View", "Impression", "ERR",
      "CTR LIVE", "CTOR", "Xem TB", "Trễ", "Ghi chú ca", "Link 1", "Link 2", "Nguồn số", "Ghi chú tay", "app_id"]);
    // Vùng VN: đối số ngăn bằng ";" (ghi "," ⇒ #ERROR! — lỗi thật 02/12).
    expect(String(d[2][0])).toMatch(/^=IF\(B3="";"";CHOOSE\(WEEKDAY\(B3;2\);"T2"/);
    expect(d[2][5]).toBe("Thy");
    expect(String(d[2][8])).toBe('=IFERROR(IF(H3="";"";H3/E3);"")');
    expect(d[3][0]).toBe("THÁNG 12");
    expect(d[4][d[1].indexOf("app_id")]).toBe(B);
    expect(String(d[4][4])).toContain("D5<C5");
    expect(tts.hidden.has(d[1].indexOf("app_id") + 1)).toBe(true);
    expect(g.ss.getSheetByName("VERA SHOPEE.")).not.toBeNull();
    expect(g.props.get("STAMP")).toMatch(/^s/);
    expect(g.ss.getSheetByName("_Đồng bộ")).not.toBeNull();
  });

  test("lượt sau: đổi host + số ⇒ ghi đè đúng dòng; dòng gõ tay, Ghi chú tay, ô công thức không bị đụng; ca huỷ ⇒ xám; ca xoá ⇒ đánh dấu", () => {
    const g = makeGas([
      resp([row({ id: A, date: "2026-11-29" }), row({ id: B, date: "2026-11-30" }), row({ id: D, date: "2026-11-30", start: "10:00", end: "12:00" })]),
      resp([row({ id: A, date: "2026-11-29", host: "Mia", gmvLive: 999 }), row({ id: B, date: "2026-11-30", state: "cancelled", statusLive: "HUỶ: test" })], { windowIds: [A, B] })
    ]);
    g.run("runSync_('full')");
    const sh = g.ss.getSheetByName("VERA TTS.")!;
    const H = sh.dump()[1];
    const col = (name: string) => H.indexOf(name);
    // Team gõ tay: ghi chú ở dòng A + một dòng tay mới (app lỗi) trùng giờ ca B.
    sh.getRange(3, col("Ghi chú tay") + 1).setValue("host xin về sớm");
    const manualRow = sh.getLastRow() + 1;
    sh.getRange(manualRow, 1, 1, 8).setValues([["", 46356, 20 * 60 / 1440, 23 / 24, "", "Thy", "T.Vy", 123]]);
    g.run("runSync_('delta')");
    const d = sh.dump();
    const rA = d.findIndex((r) => r[col("app_id")] === A);
    const rB = d.findIndex((r) => r[col("app_id")] === B);
    const rD = d.findIndex((r) => r[col("app_id")] === D);
    expect(d[rA][col("Host")]).toBe("Mia");
    expect(d[rA][col("GMV Live")]).toBe(999);
    expect(d[rA][col("Ghi chú tay")]).toBe("host xin về sớm");
    expect(String(d[rA][col("Giờ live")])).toMatch(/^=IF/);
    expect(d[rB][col("Ghi chú ca")]).toBe("HUỶ: test");
    expect(sh.grid[rB][0].color).toBe("#9aa0a6");
    expect(d[rD][col("Nguồn số")]).toBe("ĐÃ XOÁ TRÊN APP");
    expect(sh.grid[rD][0].color).toBe("#9aa0a6");
    const manual = d.findIndex((r) => r[col("GMV Live")] === 123);
    expect(d[manual][col("app_id")] ?? "").toBe("");
    expect(d[manual][col("Host")]).toBe("Thy");
    expect(d[manual][col("Nguồn số")]).toBe("Gõ tay · đã có trên app");
    // Lượt delta gửi kèm mốc lần trước.
    expect(g.requests[1]).toMatchObject({ mode: "delta", stamp: expect.any(String), since: "2026-12-01T00:00:00Z" });
    // Gửi lại số ca cửa sổ lần trước — trừ khi cửa sổ đã dời ngày đầu (test chạy ở tháng khác ⇒ from ≠ "2026-11-01").
    expect(g.requests[1].windowCount).toBe(g.requests[1].from === "2026-11-01" ? 3 : undefined);
  });

  test("ca nạp bù / sửa ngày lùi ⇒ chèn đúng thứ tự ngày-giờ, không nối cuối", () => {
    const g = makeGas([resp([row({ id: A, date: "2026-11-27" }), row({ id: B, date: "2026-11-29" })]), resp([row({ id: C, date: "2026-11-28" })])]);
    g.run("runSync_('full')");
    g.run("runSync_('delta')");
    const sh = g.ss.getSheetByName("VERA TTS.")!;
    const H = sh.dump()[1];
    expect(sh.dump().slice(2).map((r) => r[H.indexOf("app_id")]).filter(Boolean)).toEqual([A, C, B]);
  });

  test("dấu không đổi ⇒ không thêm dòng nhật ký, chỉ cập nhật giờ hỏi; ca huỷ chưa từng lên sheet thì không thêm", () => {
    const g = makeGas([resp([row({ id: A }), row({ id: B, state: "cancelled" })]), { unchanged: true, stamp: "same", since: "2026-12-01T00:15:00Z" }]);
    g.run("runSync_('full')");
    const sh = g.ss.getSheetByName("VERA TTS.")!;
    expect(sh.getLastRow()).toBe(3);
    const log = g.ss.getSheetByName("_Đồng bộ")!;
    const before = log.getLastRow();
    g.run("runSync_('delta')");
    expect(log.getLastRow()).toBe(before);
    expect(g.props.get("SINCE")).toBe("2026-12-01T00:15:00Z");
  });

  test("tab là bản sao file Working File cũ (tiêu đề ở dòng 2, chưa có app_id) ⇒ tự thêm Nguồn số + app_id, nối dưới dữ liệu cũ", () => {
    const headers = JSON.parse(readFileSync(join(__dirname, "fixtures", "working-file", "headers.json"), "utf8"));
    const g = makeGas([resp([row({ id: A, date: "2026-12-01" })])]);
    const sh = g.ss.insertSheet("VERA TTS.") as unknown as FakeSheet;
    sh.getRange(1, 1).setValue(8);
    sh.getRange(2, 1, 1, headers["VERA TTS."].headers.length).setValues([headers["VERA TTS."].headers]);
    sh.getRange(3, 1, 1, 8).setValues([["=CHOOSE(WEEKDAY(B3,2))", 46355, 0.4, 0.5, "=x", "Uyên", "Linh", 11790647]]);
    g.run("runSync_('full')");
    const d = sh.dump();
    expect(d[1]).toContain("app_id");
    expect(d[1]).toContain("Nguồn số");
    expect(d[2][5]).toBe("Uyên"); // dòng cũ còn nguyên
    expect(d[3][0]).toBe("THÁNG 12");
    expect(d[4][5]).toBe("Thy");
  });
});

describe("Apps Script: tab Tổng quan (tính từ dữ liệu trên sheet)", () => {
  test("tách người theo đoạn giờ, kể cả kiểu team gõ tay cũ", () => {
    const g = makeGas([]);
    expect(g.run(`JSON.stringify(parsePeople_("Thy (2h) → Minh Nhật (1h30)"))`)).toBe(JSON.stringify([{ name: "Thy", min: 120 }, { name: "Minh Nhật", min: 90 }]));
    expect(g.run(`JSON.stringify(parsePeople_("Trang (2h) Nhật (1h)"))`)).toBe(JSON.stringify([{ name: "Trang", min: 120 }, { name: "Nhật", min: 60 }]));
    expect(g.run(`JSON.stringify(parsePeople_("No Assistant"))`)).toBe("[]");
    expect(g.run(`JSON.stringify(parsePeople_("Su"))`)).toBe(JSON.stringify([{ name: "Su", min: null }]));
  });

  test("mỗi sàn một bảng (không cộng GMV TikTok với Shopee), ca đổi người chia GMV theo giờ, dòng gõ tay được tính, ca huỷ không", () => {
    const ids = ["1", "2", "3", "4"].map((x) => `00000000-0000-0000-0000-00000000010${x}`);
    const g = makeGas([resp([
      row({ id: ids[0], date: "2026-11-20", start: "20:00", end: "23:00", host: "Thy", gmvLive: 9_000_000 }),
      row({ id: ids[1], date: "2026-11-21", start: "20:00", end: "23:00", host: "Thy (2h) → Minh Nhật (1h)", gmvLive: 3_000_000 }),
      row({ id: ids[2], tabKey: "VERA|Shopee", platform: "Shopee", date: "2026-11-21", host: "Thy", gmvLive: 6_000_000 }),
      row({ id: ids[3], date: "2026-11-22", host: "Mia", gmvLive: 5_000_000 })
    ])]);
    g.run("runSync_('full')");
    const tts = g.ss.getSheetByName("VERA TTS.")!;
    const H = tts.dump()[1];
    // Ca của Mia bị huỷ sau đó (dòng giữ, Ghi chú ca = HUỶ) + team gõ tay một ca lúc app lỗi.
    const rMia = tts.dump().findIndex((r) => r[H.indexOf("app_id")] === ids[3]) + 1;
    tts.getRange(rMia, H.indexOf("Ghi chú ca") + 1).setValue("HUỶ: brand dời");
    const manual = tts.getLastRow() + 1;
    tts.getRange(manual, 2, 1, 7).setValues([[46348, 10 / 24, 12 / 24, "", "Su", "No Assistant", 1_000_000]]); // 23/11/2026 10–12h
    const sumTab = g.ss.getSheetByName("Tổng quan")!;
    sumTab.getRange(2, 2).setValue("2026-11");
    g.run("buildSummary_()");
    const d = sumTab.dump();
    const line = (first: string, from = 0) => d.slice(from).find((r) => r[0] === first)!;
    const tiktokAt = d.findIndex((r) => r[0] === "THEO KÊNH · TIKTOK");
    const shopeeAt = d.findIndex((r) => r[0] === "THEO KÊNH · SHOPEE");
    expect(tiktokAt).toBeGreaterThan(0);
    expect(shopeeAt).toBeGreaterThan(tiktokAt);
    // VERA TTS.: 3 ca (2 ca app + 1 ca gõ tay), huỷ 1; GMV 9 + 3 + 1 triệu.
    expect(line("VERA TTS.").slice(2, 8)).toEqual([3, 8, 13_000_000, 13_000_000 / 8, "", 1]);
    // Mảng trong vùng VN: cột ngăn bằng "\\", dòng bằng ";".
    expect(String(line("VERA TTS.")[1])).toBe(`=SPARKLINE('_Ngày'!A1:A30;{"charttype"\\"column";"color"\\"#1f4fd1"})`);
    expect(line("VERA SHOPEE.")[4]).toBe(6_000_000);
    expect(d.some((r) => String(r[0]).startsWith("Cộng"))).toBe(false); // mỗi sàn chỉ 1 kênh ⇒ không có dòng cộng
    // Dòng cộng của sàn (chỉ khi ≥ 2 kênh) không có GMV / GMV/giờ — xem test riêng bên dưới.
    // HOST · VERA TTS.: Thy 3h + 2h, GMV 9M + 2/3 × 3M; Minh Nhật 1h, 1M; Su 2h; Mia (huỷ) không có.
    const hostAt = d.findIndex((r) => r[0] === "HOST · VERA TTS.");
    expect(line("Thy", hostAt).slice(2, 5)).toEqual([2, 5, 11_000_000]);
    expect(line("Minh Nhật", hostAt).slice(2, 5)).toEqual([1, 1, 1_000_000]);
    expect(line("Su", hostAt).slice(2, 5)).toEqual([1, 2, 1_000_000]);
    expect(d.slice(hostAt).some((r) => r[0] === "Mia")).toBe(false);
    // Thy ở Shopee nằm ở bảng kênh riêng, GMV không cộng vào TikTok.
    const hostShopee = d.findIndex((r) => r[0] === "HOST · VERA SHOPEE.");
    expect(line("Thy", hostShopee).slice(2, 5)).toEqual([1, 3.3, 6_000_000]); // giờ live thật 20:02–23:18
    // Giờ làm: cộng GIỜ qua mọi kênh (Thy host 5h + 3,3h), trợ riêng dòng.
    const work = d.findIndex((r) => String(r[0]).startsWith("GIỜ LÀM"));
    expect(line("Thy", work).slice(2, 5)).toEqual([3, 8.3, "Host"]);
    expect(line("T.Vy", work).slice(2, 5)).toEqual([3, 9.3, "Trợ"]);
  });
});

test("Tổng quan: sàn có ≥ 2 kênh ⇒ dòng Cộng chỉ có ca + giờ, không cộng GMV khác brand", () => {
  const g = makeGas([resp([
    row({ id: "00000000-0000-0000-0000-000000000201", date: "2026-11-20", start: "20:00", end: "23:00", gmvLive: 30_000_000 }),
    row({ id: "00000000-0000-0000-0000-000000000202", tabKey: "CROCS|TikTok", brand: "CROCS", date: "2026-11-20", start: "10:00", end: "12:00", gmvLive: 40_000_000 })
  ])]);
  g.run("runSync_('full')");
  const sumTab = g.ss.getSheetByName("Tổng quan")!;
  sumTab.getRange(2, 2).setValue("2026-11");
  g.run("buildSummary_()");
  const total = sumTab.dump().find((r) => r[0] === "Cộng TikTok")!;
  expect(total.slice(2, 6)).toEqual([2, 5, "", ""]);
});

test("sheet vùng en_US ⇒ công thức giữ dấu phẩy", () => {
  FakeSheet.locale = "en_US";
  try {
    const g = makeGas([resp([row({ id: "00000000-0000-0000-0000-000000000301", date: "2026-11-20" })])]);
    g.run("runSync_('full')");
    const d = g.ss.getSheetByName("VERA TTS.")!.dump();
    expect(String(d[2][0])).toMatch(/^=IF\(B3="","",CHOOSE\(WEEKDAY\(B3,2\),"T2"/);
  } finally {
    FakeSheet.locale = "vi_VN";
  }
});
