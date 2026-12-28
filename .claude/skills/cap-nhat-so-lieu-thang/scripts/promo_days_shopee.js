// Đọc đơn TỪNG NGÀY của mỗi voucher, giảm giá, combo, quà mua kèm trên Shopee thành CSV cho nút "Đơn từng ngày" của Analytics. CHỈ XEM
// (nút Tải dữ liệu của trang chỉ cho số cả kỳ của từng chương trình). Bấm ô lịch lần lượt từng ngày rồi đọc bảng dưới trang, khoảng 4 giây mỗi ngày.
// Hai trang, CÙNG MỘT TAB, dán cả file ở mỗi trang vào javascript_tool:
//   1. banhang.shopee.vn/datacenter/marketing/discount   shopeePromoDays.read("promo", "2026-12")     (Loại khuyến mãi để "Tất cả")
//   2. banhang.shopee.vn/datacenter/marketing/voucher    shopeePromoDays.read("voucher", "2026-12")
//   shopeePromoDays.status()   // hỏi lại tới khi done; bad phải rỗng
//   shopeePromoDays.save()     // tải don-tung-ngay_Shopee_<tháng>.csv
(() => {
  const COLS = ["Phần", "Mã", "Tên", "Loại", "Bắt đầu", "Kết thúc", "Trạng thái", "Ngày", "Đơn", "Doanh số", "Tiền giảm"];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms) => { for (let t = 0; t < ms; t += 150) { const v = fn(); if (v) return v; await wait(150); } return null; };
  const seen = (e) => e && e.getBoundingClientRect().width > 0;
  const txt = (e) => (e?.innerText ?? "").replace(/\s+/g, " ").trim();
  const all = (q) => [...document.querySelectorAll(q)].filter(seen);
  const two = (n) => String(n).padStart(2, "0");
  // "1.141,33K" = 1.141.330; "67.500" = 67.500
  const money = (s) => { const m = String(s).match(/[\d.,]+/); return m ? Math.round(Number(m[0].replace(/\./g, "").replace(",", ".")) * (/K$/i.test(s) ? 1e3 : /M$/i.test(s) ? 1e6 : 1)) : 0; };
  const count = (s) => Number(String(s).replace(/\./g, "")) || 0;
  const store = () => JSON.parse(sessionStorage.getItem("shopeePromoDays") ?? "{}");
  const put = (part, v) => sessionStorage.setItem("shopeePromoDays", JSON.stringify({ ...store(), [part]: v }));
  const cal = () => all(".bi-date-input")[0];

  async function pick(date) {
    const [y, m, d] = date.split("-").map(Number), want = `${two(d)}-${two(m)}-${y}`;
    cal().click();
    const item = await until(() => all("li.eds-date-shortcut-item").find((e) => txt(e) === "Theo ngày"), 3000);
    if (!item) return false;
    for (const k of ["mouseover", "mouseenter", "mousemove"]) item.dispatchEvent(new MouseEvent(k, { bubbles: k !== "mouseenter", view: window }));
    // Tiêu đề lịch viết liền: "Tháng 122026".
    const head = () => { const h = all("[class*=picker] *").map(txt).map((t) => t.match(/^Tháng (\d{1,2})\s*(\d{4})$/)).find(Boolean); return h && +h[2] * 12 + +h[1]; };
    if (!(await until(head, 3000))) return false;
    for (let k = 0; k < 24 && head() !== y * 12 + m; k++) {
      const back = head() > y * 12 + m, arrows = all("[class*=picker-header] [class*=btn], [class*=picker-header] i, [class*=picker-header] svg").filter((e) => !e.querySelector("i, svg"));
      const mid = all("[class*=picker] *").find((e) => /^Tháng \d/.test(txt(e))).getBoundingClientRect(), at = (e) => e.getBoundingClientRect().left;
      const side = arrows.filter((e) => (back ? at(e) < mid.left : at(e) > mid.left)).sort((a, b) => at(a) - at(b));
      const go = back ? side.pop() : side[0], was = head();
      if (!go) return false;
      go.dispatchEvent(new MouseEvent("click", { bubbles: true, view: window }));
      await until(() => head() !== was, 1500);
    }
    const cell = await until(() => all("[class*=date-table] *, [class*=picker] td, [class*=picker] span, [class*=picker] div").find((e) => !e.childElementCount && txt(e) === String(d) && !/disabled|prev|next|out/i.test(e.className + e.parentElement.className)), 3000);
    if (!cell) return false;
    cell.click();
    return Boolean(await until(() => txt(cal()).includes(want), 2000));
  }
  /** Các dòng của bảng: phần cột cố định bên trái ghép với phần cuộn. */
  const table = () => { const [a = [], b = []] = all(".eds-table__body").map((t) => [...t.querySelectorAll("tbody tr")].map((r) => [...r.cells].map((c) => c.innerText.trim()))); return a.map((r, i) => [...r, ...(b[i] ?? [])]); };
  /** Số "Đơn hàng" ở ô Tổng quan: để biết bảng đã đổi sang ngày mới chưa. */
  const card = () => { const e = all("div").filter((x) => /^Đơn hàng [\d.]+ so với/.test(txt(x))).pop(); return e ? count(txt(e).match(/^Đơn hàng ([\d.]+)/)[1]) : null; };
  const parse = (part, r) => {
    const [name, code = ""] = r[0].split("\n").map((x) => x.trim()).filter(Boolean), voucher = part === "voucher";
    const [a = "", z = ""] = r[voucher ? 1 : 2].replace(/\s+/g, " ").split(" - "), cells = r.slice(voucher ? 2 : 3);
    const known = (x) => (/\d/.test(x) ? x : "");
    return voucher
      ? { code: code.replace(/^Mã giảm giá:\s*-?\s*/, ""), name, type: "Voucher", a: known(a), z: known(z), n: count(cells[1]), sales: money(cells[3]), cut: money(cells[4]) }
      : { code: "", name, type: r[1].trim(), a: known(a), z: known(z), n: count(cells[1]), sales: money(cells[0]), cut: 0 };
  };

  let job = { done: true };
  function read(part, month) {
    if (!location.pathname.endsWith(part === "voucher" ? "/marketing/voucher" : "/marketing/discount")) throw new Error("Mở đúng trang trước.");
    const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10), [y, m] = month.split("-").map(Number);
    const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${two(i + 1)}`).filter((d) => d < today);
    job = { part, done: false, day: "", bad: [], rows: 0 };
    (async () => {
      const out = [];
      for (const d of days) {
        job.day = d;
        let list = null;
        for (let k = 0; k < 3 && !list; k++) {
          if (!(await pick(d))) { await wait(600); continue; }
          await wait(1200);
          let was = "", same = 0;
          for (let i = 0; i < 40 && same < 4; i++) { const now = JSON.stringify(table()) + card(); same = now === was ? same + 1 : 0; was = now; await wait(250); }
          const got = table().map((r) => parse(part, r)), c = card(), sum = got.reduce((a, r) => a + r.n, 0);
          // Một đơn dùng được nhiều chương trình: ô Tổng quan không lớn hơn tổng bảng, không nhỏ hơn dòng lớn nhất. Sai = bảng của ngày khác, hoặc bảng có trang 2.
          if (c != null && c <= sum && got.every((r) => r.n <= c)) list = got;
        }
        if (!list) { job.bad.push(d); continue; }
        for (const r of list) if (r.n) out.push([part === "voucher" ? "Voucher" : "Khuyến mãi", r.code, r.name, r.type, r.a, r.z, "", d, r.n, r.sales, r.cut]);
        job.rows = out.length;
      }
      put(part, { from: days[0], to: days[days.length - 1], rows: out, ok: !job.bad.length });
    })().catch((e) => { job.error = String(e.message ?? e); }).finally(() => { job.done = true; });
    return "Đang đọc, gọi shopeePromoDays.status()";
  }
  const status = () => ({ ...job, saved: Object.fromEntries(Object.entries(store()).map(([k, v]) => [k, `${v.from} đến ${v.to}, ${v.rows.length} dòng, ${v.rows.reduce((a, r) => a + r[8], 0)} đơn${v.ok ? "" : ", THIẾU NGÀY"}`])) });
  function save() {
    const { promo, voucher } = store();
    if (!promo?.ok || !voucher?.ok) throw new Error(`Chưa đọc đủ: ${!promo?.ok ? "khuyến mãi" : "voucher"}`);
    if (promo.from !== voucher.from || promo.to !== voucher.to) throw new Error("Hai trang khác kỳ.");
    const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/\s+/g, " ").replace(/"/g, '""')}"` : String(v));
    const rows = [...promo.rows, ...voucher.rows], name = `don-tung-ngay_Shopee_${promo.from.slice(0, 7)}.csv`;
    const body = "\uFEFF" + [["Kỳ", promo.from, promo.to, "Shopee"], COLS, ...rows].map((r) => r.map(q).join(",")).join("\n");
    Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([body], { type: "text/csv" })), download: name }).click();
    return `${name}: ${rows.length} dòng`;
  }
  window.shopeePromoDays = { read, status, save, data: store, clear: () => sessionStorage.removeItem("shopeePromoDays") };
})();
