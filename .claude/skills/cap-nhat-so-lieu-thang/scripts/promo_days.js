// Đọc đơn TỪNG NGÀY của mỗi khuyến mãi trên TikTok thành CSV cho nút "Đơn từng ngày" của Analytics. CHỈ XEM (sàn không có nút xuất loại này).
// Hai trang, cùng một tab, dán lại cả file ở mỗi trang vào javascript_tool. Ở mỗi trang: chọn kỳ bằng ô lịch → Tháng → bấm tháng, chờ số hiện.
//   1. seller-vn.tiktok.com/compass/promotion-analytics?shop_region=VN                                  promoDays.read(), rồi gọi promoDays.status() tới khi done
//   2. seller-vn.tiktok.com/compass/promotion-analytics/program?shop_region=VN&tab=flash_sale_program   await promoDays.readFlash()
//   promoDays.save()   // tải don-tung-ngay_TikTok_<tháng>.csv
// Bảng danh sách chỉ có số LUỸ KẾ. Khuyến mãi chạy gọn một ngày thì số đó là của ngày ấy; chạy nhiều ngày mà có đơn thì mở ngầm trang
// chi tiết để đọc biểu đồ (sàn giữ 90 ngày).
(() => {
  const COLS = ["Phần", "Mã", "Tên", "Loại", "Bắt đầu", "Kết thúc", "Trạng thái", "Ngày", "Đơn", "Doanh số", "Tiền giảm"];
  const KEY = "promoDays", LANES = 3, KEEP = 90;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms) => { for (let t = 0; t < ms; t += 300) { const v = fn(); if (v) return v; await wait(300); } return null; };
  const two = (n) => String(n).padStart(2, "0");
  const fiber = (el) => el[Object.keys(el).find((k) => k.startsWith("__reactFiber"))];
  const up = (el, n, pick) => { while (el && !fiber(el)) el = el.parentElement; let f = el && fiber(el); for (let i = 0; f && i < n; i++, f = f.return) { const v = f.memoizedProps && typeof f.memoizedProps === "object" && pick(f.memoizedProps); if (v) return v; } return null; };
  const iso = (s) => { const m = String(s).match(/^Th(\d+)\s+(\d+),\s*(\d{4})$/); return m ? `${m[3]}-${two(m[1])}-${two(m[2])}` : null; };
  const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const store = () => JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
  const put = (part, v) => sessionStorage.setItem(KEY, JSON.stringify({ ...store(), [part]: v }));
  function span() {
    const [from, end] = [...document.querySelectorAll("main input")].map((i) => iso(i.value)).filter(Boolean);
    if (!from || !/-01$/.test(from) || end.slice(0, 7) !== from.slice(0, 7)) throw new Error(`Ô chọn kỳ phải là một tháng, từ ngày 1 (đang là ${from} đến ${end}).`);
    return { from, to: end < today() ? end : plus(today(), -1) };
  }

  // ---- 1. bảng khuyến mãi
  const table = () => { for (const tr of document.querySelectorAll("main tr")) { const d = up(tr, 20, (p) => Array.isArray(p.data) && p.data[0]?.promotionID && p.data); if (d) return d; } return null; };
  const pager = () => [...document.querySelectorAll("main [class*=pagination]")].find((e) => /Total rows|Tổng/.test(e.innerText));
  async function pages() {
    const total = +(pager()?.innerText.match(/(?:Total rows|Tổng[^:\d]*):?\s*([\d.]+)/)?.[1].replace(/\./g, "") ?? NaN);
    if (!table() || !Number.isFinite(total)) throw new Error("Không thấy bảng khuyến mãi. Mở trang Công cụ khuyến mãi, tab “Tất cả công cụ”.");
    const one = [...pager().querySelectorAll("li")].find((e) => e.innerText.trim() === "1");
    if (one && !/active/.test(one.className)) { const was = table()[0].promotionID; one.click(); await until(() => table()?.[0].promotionID !== was, 9000); await wait(400); }
    const got = new Map();
    for (;;) {
      const rows = table(), cells = [...document.querySelectorAll("main tr")].filter((r) => /ID:\s*\d+/.test(r.innerText));
      for (const r of rows) {
        const c = [...(cells.find((x) => x.innerText.includes(r.promotionID))?.children ?? [])].map((x) => x.innerText.trim());
        got.set(r.promotionID, { id: r.promotionID, name: r.promotionName, type: c[1] === "--" ? "" : c[1] ?? "", status: c[2] ?? "", at: r.promotionPeriod.split(" - "), orders: +r.main_orders_cnt || 0, sales: +(r.revenue?.amount ?? 0), cut: +(r.discount_amt?.amount ?? 0) });
      }
      const next = pager().querySelector("[class*=item-next]");
      if (!next || /disabled/.test(next.className)) break;
      const was = rows[0].promotionID;
      next.click();
      if (!(await until(() => { const t = table(); return t && t[0].promotionID !== was; }, 12000))) throw new Error("Bảng không sang trang.");
      await wait(500);
    }
    if (got.size !== total) throw new Error(`Đọc được ${got.size} trên ${total} khuyến mãi, chạy lại.`);
    return [...got.values()];
  }
  /** Ngày cuối thật sự có chạy: kết thúc trong giờ đầu của ngày thì tính là hết hôm trước (như promoBounds của app). */
  const lastOf = (p) => { const [d, h] = p.at[1].split(" "); return h < "01:00" && d > p.at[0].slice(0, 10) ? plus(d, -1) : d; };
  async function detail(frame, id) {
    // Về trang trắng trước: không thì có thể đọc nhầm biểu đồ của khuyến mãi vừa mở.
    frame.src = "about:blank";
    await wait(300);
    frame.src = `/compass/promotion-analytics/detail?id=${id}&shop_region=VN`;
    return until(() => {
      const d = frame.contentDocument;
      if (!d || !frame.contentWindow.location.search.includes(id)) return null;
      for (const c of d.querySelectorAll("main canvas")) { const v = c.getBoundingClientRect().height > 150 && up(c, 60, (p) => Array.isArray(p.data) && p.data[0]?.timestamp && p.data); if (v) return v; }
      return null;
    }, 30000);
  }
  let job = { done: true };
  function read() {
    const { from, to } = span();
    job = { done: false, from, to, list: 0, open: 0, opened: 0, miss: [], off: [] };
    (async () => {
      const list = (await pages()).filter((p) => p.at[0].slice(0, 10) <= to && lastOf(p) >= from), rows = [];
      job.list = list.length;
      const row = (p, d, n, v, c) => rows.push(["Khuyến mãi", p.id, p.name, p.type, p.at[0], p.at[1], p.status, d, n, v, c]);
      const many = [];
      for (const p of list) {
        if (!p.orders) row(p, "", 0, 0, 0);
        else if (p.at[0].slice(0, 10) === lastOf(p)) row(p, p.at[0].slice(0, 10), p.orders, p.sales, p.cut);
        else many.push(p);
      }
      job.open = many.length;
      const queue = [...many], old = plus(today(), -KEEP);
      await Promise.all(Array.from({ length: LANES }, async () => {
        const f = document.createElement("iframe");
        f.style.cssText = "position:fixed;left:0;top:0;width:1400px;height:900px;z-index:99999;opacity:.01;pointer-events:none";
        document.body.appendChild(f);
        for (let p = queue.shift(); p; p = queue.shift()) {
          const day = await detail(f, p.id);
          job.opened++;
          if (!day) { job.miss.push(p.name); continue; }
          // `timestamp` là 7 giờ sáng giờ Việt Nam của đúng ngày đó; `tooltipTitle` lệch một ngày, không dùng.
          const all = day.map((x) => [new Date(x.timestamp).toISOString().slice(0, 10), +x.main_orders_cnt || 0, +x.revenue || 0, +x.discount_amt || 0]);
          const sum = all.reduce((a, x) => a + x[1], 0);
          if (sum !== p.orders && p.at[0].slice(0, 10) > old) job.off.push(`${p.name}: từng ngày ${sum}, bảng ${p.orders}`);
          const mine = all.filter((x) => x[0] >= from && x[0] <= to && x[1] > 0);
          if (mine.length) for (const x of mine) row(p, ...x); else row(p, "", 0, 0, 0);
        }
        f.remove();
      }));
      put("promo", { from, to, rows, ok: !job.miss.length && !job.off.length });
      job.rows = rows.length;
    })().catch((e) => { job.error = String(e.message ?? e); }).finally(() => { job.done = true; });
    return "Đang đọc, gọi promoDays.status()";
  }
  const status = () => ({ ...job, saved: Object.fromEntries(Object.entries(store()).map(([k, v]) => [k, `${v.from} đến ${v.to}, ${v.rows.length} dòng`])) });

  // ---- 2. Flash Sale của TikTok
  async function readFlash() {
    const { from, to } = span(), NAMES = ["Đơn hàng phụ của Flash Sale", "GMV Flash Sale"];
    const series = (name) => { for (const c of document.querySelectorAll("main canvas")) { const v = up(c, 60, (p) => { const d = (p.spec ?? p.children?.props?.spec)?.data; return Array.isArray(d) && d.find((x) => x.values?.[0]?.tag === name)?.values; }); if (v) return v; } return null; };
    const label = (name) => [...document.querySelectorAll("main *")].find((e) => e.childElementCount < 2 && e.textContent.trim() === name);
    const total = (name) => { let e = label(name); while (e && !/\d/.test(e.innerText.replace(name, ""))) e = e.parentElement; return +(e?.innerText.replace(name, "").match(/\d[\d.]*/)?.[0].replace(/\./g, "") ?? NaN); };
    if (!(await until(() => label(NAMES[0]), 12000))) throw new Error("Không thấy số Flash Sale. Mở tab “Chương trình Flash Sale”.");
    const out = [];
    for (const n of NAMES) {
      const want = total(n);
      // Ô số bấm để bật / tắt đường trên biểu đồ.
      if (!series(n)) label(n).click();
      const v = await until(() => series(n), 9000);
      if (!v) throw new Error(`Không bật được đường “${n}”.`);
      const nums = v.map((x) => +x[`${n}-amount`] || 0), sum = nums.reduce((a, x) => a + x, 0);
      if (nums.length !== Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1 || Math.abs(sum - want) > 1) throw new Error(`${n}: ${nums.length} ngày, cộng ${sum}, trang ghi ${want}.`);
      out.push(nums);
    }
    const rows = out[0].map((n, i) => ["Flash Sale TikTok", "", "Flash Sale của TikTok", "", from, to, "", plus(from, i), n, out[1][i], ""]);
    put("flash", { from, to, rows, ok: true });
    return { from, to, orders: out[0].reduce((a, x) => a + x, 0), sales: out[1].reduce((a, x) => a + x, 0) };
  }

  function save() {
    const { promo, flash } = store();
    if (!promo || !flash) throw new Error(`Chưa đọc: ${!promo ? "bảng khuyến mãi" : "Flash Sale của TikTok"}`);
    if (promo.from !== flash.from || promo.to !== flash.to) throw new Error(`Hai trang khác kỳ: ${promo.from}–${promo.to} và ${flash.from}–${flash.to}.`);
    if (!promo.ok) throw new Error("Bảng khuyến mãi đọc chưa đủ, xem miss và off trong status().");
    const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/\s+/g, " ").replace(/"/g, '""')}"` : String(v ?? ""));
    const all = [...promo.rows, ...flash.rows], body = "\uFEFF" + [["Kỳ", promo.from, promo.to], COLS, ...all].map((r) => r.map(q).join(",")).join("\n");
    const name = `don-tung-ngay_TikTok_${promo.from.slice(0, 7)}.csv`;
    Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([body], { type: "text/csv" })), download: name }).click();
    return `${name}: ${all.length} dòng`;
  }
  window.promoDays = { read, status, readFlash, save, data: store, clear: () => sessionStorage.removeItem(KEY) };
})();
