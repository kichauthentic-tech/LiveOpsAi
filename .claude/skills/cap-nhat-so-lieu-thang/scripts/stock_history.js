// Đọc lịch sử tồn kho TikTok thành CSV cho Analytics. CHỈ XEM: không gõ vào ô tồn, không bấm "Về lại hàng".
// Chạy trong trang seller-vn.tiktok.com/product/stock (dán cả file vào javascript_tool), rồi:
//   stockHistory.start({ only: [50 tên sản phẩm bán chạy nhất] })      // only: chuỗi có trong tên; bỏ trống = mọi hàng
//   stockHistory.status()                                               // hỏi lại mỗi 20–30 giây tới khi state = "done"
//   stockHistory.save()                                                 // tải mỗi tháng một file ton-kho_TikTok_<tháng>.csv
// TikTok giữ lịch sử 1 tháng và không có nút xuất ⇒ mở ngăn "Lịch sử" của từng SKU (2–6 giây mỗi SKU, SKU không có biến động thì nhanh hơn).
(() => {
  const COLS = ["Ngày", "ID SKU", "Sản phẩm", "Phân loại", "Tồn cuối ngày", "Nhập kho", "Bán ra", "Điều chỉnh"];
  const EDIT = "Lịch sử chỉnh sửa", BUY = "Lịch sử mua hàng", TITLE = "Lịch sử hàng có sẵn";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 4000) => { for (let t = 0; t < ms; t += 200) { if (f()) return true; await wait(200); } return false; };
  const text = (e) => e.textContent.trim();
  const st = { state: "idle", page: 0, pages: 0, done: 0, skipped: [], failed: [], error: null, sku: window.stockHistory?.data ?? {} }; // dán lại script giữa chừng: giữ SKU đã đọc
  st.done = Object.keys(st.sku).length;

  const titleEl = () => [...document.querySelectorAll("span,div,h1,h2,h3")].find((e) => !e.children.length && text(e) === TITLE && e.getBoundingClientRect().width > 0);
  const drawer = () => { let p = titleEl(); while (p && !(p.innerText || "").includes(BUY)) p = p.parentElement; return p || null; };
  // Hai bảng có thể cùng nằm trong ngăn: tiêu đề "Cập nhật bởi" mở bảng chỉnh sửa, "Đơn hàng" mở bảng mua hàng. Đơn hủy có thêm một
  // dòng nhãn giữa mã đơn và giờ ⇒ chỉ dựa vào dòng ngày giờ và dòng số ngay sau. Không giữ mã đơn.
  const events = (buy) => {
    const out = []; out.empty = false; let inBuy = null, date = null;
    for (const l of (drawer()?.innerText ?? "").split(/[\n\t]+/).map((x) => x.trim()).filter(Boolean)) {
      if (l === "Cập nhật bởi") inBuy = false; else if (l === "Đơn hàng") inBuy = true;
      if (l === "Hiện không có gì ở đây" && inBuy === buy) out.empty = true;
      const m = l.match(/^(\d\d)\/(\d\d)\/(\d{4}) \d\d:\d\d:\d\d$/);
      if (m) { date = `${m[3]}-${m[2]}-${m[1]}`; continue; }
      if (date && /^[+-]?[\d.,]+$/.test(l) && inBuy === buy) out.push({ date, q: +l.replace(/[.,]/g, "") });
      date = null;
    }
    return out;
  };
  const close = async () => {
    for (let i = 0; i < 3 && drawer(); i++) {
      const t = titleEl().getBoundingClientRect();
      const xs = [...document.querySelectorAll("svg,button,[class*=close]")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.width < 60 && r.x > t.right && Math.abs(r.y + r.height / 2 - (t.y + t.height / 2)) < 24; });
      for (const e of xs.reverse()) { e.dispatchEvent(new MouseEvent("click", { bubbles: true })); if (await until(() => !drawer(), 800)) return; }
      for (const m of document.querySelectorAll("[class*=drawer-mask],[class*=drawer__mask]")) m.click();
      await until(() => !drawer(), 800);
    }
  };
  const readTab = async (name, buy) => {
    const tab = [...drawer().querySelectorAll("[role=tab]")].find((e) => text(e) === name);
    if (!tab) throw new Error(`Không thấy tab "${name}"`);
    tab.click();
    await until(() => { const e = events(buy); return e.length > 0 || e.empty; }, 4000);
    if (events(buy).empty) { await wait(700); if (events(buy).empty) return []; } // chờ thêm: bảng có thể trống trong lúc đang tải
    await wait(300);
    for (let i = 0; i < 60; i++) {
      const n = events(buy).length;
      let grew = false;
      for (const b of [...drawer().querySelectorAll("button")].filter((e) => text(e) === "Xem thêm")) { b.click(); if (await until(() => events(buy).length > n, 2400)) { grew = true; break; } }
      if (!grew) break;
    }
    return events(buy);
  };
  const buttons = () => [...document.querySelectorAll("button")].filter((b) => text(b) === "Lịch sử" && b.closest("tr"));
  const rowOf = (b) => {
    const t = b.closest("tr").innerText;
    const id = (t.match(/ID SKU:\s*(\d+)/) || [])[1];
    const L = t.replace(/\t/g, "").split(/\n+/).map((x) => x.trim()).filter(Boolean);
    const at = L.findIndex((x) => x.startsWith("ID SKU"));
    return { id, product: L[0], variant: at > 1 ? L[1] : "", stock: +String(L[at + 1] ?? "").replace(/[.,]/g, "") };
  };
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const nv = (s) => norm(s).replace(/\s*[|,]\s*| - /g, "|").toLowerCase(); // ngăn ghi phân loại bằng "|", bảng ghi " - " (29/12/2026)
  const isFor = (row) => { const L = (drawer()?.innerText ?? "").split(/\n+/).map(norm).filter(Boolean).slice(0, 5); return L.includes(norm(row.product)) && (!row.variant || L.map(nv).includes(nv(row.variant))); };
  const pageItems = () => [...document.querySelectorAll("[class*=pagination] li")].filter((e) => /^\d+$/.test(e.innerText.trim()));
  const goPage = async (n) => {
    const li = pageItems().find((e) => e.innerText.trim() === String(n));
    if (!li) return n === 1;
    const first = buttons()[0] && rowOf(buttons()[0]).id;
    if (/active/.test(li.className)) return true;
    li.click();
    return until(() => buttons()[0] && rowOf(buttons()[0]).id !== first, 9000);
  };

  async function start({ only = [], maxSku = 1000 } = {}) {
    if (st.state === "run") return "đang chạy";
    Object.assign(st, { state: "run", error: null, skipped: [], failed: [], capped: false });
    const match = (name) => !only.length || only.some((x) => name.toLowerCase().includes(x.toLowerCase()));
    try {
      await close();
      for (let p = 1; ; p++) {
        if (!(await goPage(p))) break;
        st.page = p; st.pages = Math.max(st.pages, ...pageItems().map((e) => +e.innerText));
        for (const id of buttons().map((b) => rowOf(b).id).filter(Boolean)) {
          if (st.state === "stop") return;
          if (st.sku[id]) continue;
          await close();
          const b = buttons().find((x) => rowOf(x).id === id);
          if (!b) { st.failed.push(id); continue; }
          const row = rowOf(b);
          if (match(row.product) && st.done >= maxSku) st.capped = true; // còn SKU cần đọc mà đã đủ maxSku: chạy lại với maxSku lớn hơn
          if (!match(row.product) || st.done >= maxSku || !Number.isFinite(row.stock)) { st.skipped.push(id); continue; }
          // Ngăn cũ có lúc không đóng được ⇒ chỉ đọc khi tên và phân loại trên ngăn đúng là của SKU này (26/12: từng đọc nhầm 15 SKU).
          let ok = false;
          for (let k = 0; k < 3 && !ok; k++) { if (k) await close(); b.click(); ok = await until(() => isFor(row), 3000); }
          if (!ok) { st.failed.push(id); continue; }
          await wait(400);
          let edits, buys;
          try { edits = await readTab(EDIT, false); buys = await readTab(BUY, true); } catch { st.failed.push(id); continue; } // ngăn tự đóng giữa chừng: bỏ SKU này, đọc tiếp
          if (!isFor(row)) { st.failed.push(id); continue; }
          st.sku[id] = { ...row, edits, buys };
          st.done++;
        }
        if (!pageItems().some((e) => +e.innerText > p)) break;
      }
      await close();
      st.state = "done";
    } catch (e) { st.state = "error"; st.error = String(e.message || e); }
  }

  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  /** Tồn cuối ngày tính ngược từ tồn hiện tại: chỉ SKU đã mở lịch sử mới có dòng (không đoán SKU chưa đọc). */
  function rows() {
    const today = new Date(), from = new Date(today); from.setDate(from.getDate() - 29);
    const days = []; for (const d = new Date(from); iso(d) <= iso(today); d.setDate(d.getDate() + 1)) days.push(iso(d));
    const out = [];
    for (const s of Object.values(st.sku)) {
      let stock = s.stock;
      for (let i = days.length - 1; i >= 0; i--) {
        const d = days[i], sum = (list, f) => list.filter((e) => e.date === d && f(e.q)).reduce((a, e) => a + e.q, 0);
        const add = sum(s.edits, (q) => q > 0), fix = sum(s.edits, (q) => q < 0), buy = sum(s.buys, () => true);
        const edge = i === 0 || i === days.length - 1 || days[i - 1].slice(0, 7) !== d.slice(0, 7) || days[i + 1].slice(0, 7) !== d.slice(0, 7);
        if (add || fix || buy || edge) out.push([d, s.id, s.product, s.variant, stock, add, -buy, fix]);
        stock -= add + fix + buy;
      }
    }
    return out.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
  }
  function csv() {
    const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const files = {};
    for (const r of rows()) (files[r[0].slice(0, 7)] ??= [COLS]).push(r);
    return Object.fromEntries(Object.entries(files).map(([m, list]) => [`ton-kho_TikTok_${m}.csv`, "\uFEFF" + list.map((r) => r.map(q).join(",")).join("\n")]));
  }
  async function save() {
    const files = csv();
    for (const [name, body] of Object.entries(files)) {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([body], { type: "text/csv" })), download: name });
      a.click(); await wait(800);
    }
    return Object.fromEntries(Object.entries(files).map(([n, b]) => [n, b.split("\n").length - 1]));
  }
  // Tồn đầu kỳ âm quá 3 cái = đọc thiếu hoặc nhầm. SKU nằm trong đây phải mở tay đối chiếu, không tải lên.
  const suspect = () => Object.entries(st.sku).filter(([, s]) => s.stock - [...s.edits, ...s.buys].reduce((a, e) => a + e.q, 0) < -3).map(([id]) => id);
  const status = () => ({ state: st.state, page: `${st.page}/${st.pages}`, done: st.done, skipped: st.skipped.length, failed: st.failed, suspect: suspect(), capped: !!st.capped, error: st.error });
  window.stockHistory = { start: (o) => { void start(o); return "đã chạy"; }, stop: () => { st.state = "stop"; }, status, rows, csv, save, data: st.sku };
})();
