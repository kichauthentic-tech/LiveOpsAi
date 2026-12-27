// Đọc trang "Phân tích khách hàng" của TikTok thành CSV cho tab Customer của Analytics. CHỈ XEM (trang không có nút Xuất).
// Trang seller-vn.tiktok.com/compass/user-analytics. Chọn kỳ (ô lịch → Tháng → bấm tháng), chờ số hiện, dán cả file này vào javascript_tool:
//   await customers.read()   // khoảng 40 giây: bấm lần lượt Khách mới, Khách mua tiếp và mở các danh sách top 50; ok phải là true
//   customers.save()         // tải khach-hang_TikTok_<tháng>.csv
(() => {
  const COLS = ["Từ ngày", "Đến ngày", "Phần", "Nhóm", "Mã", "Tên", "Số khách", "Doanh thu"];
  const GROUP = { 1: "Khách mới", 2: "Khách mua tiếp", 3: "Người theo dõi mới", 4: "Người theo dõi cũ" };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { for (let t = 0; t < ms; t += 300) { const v = fn(); if (v) return v; await wait(300); } return null; };
  const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const iso = (s) => { const m = String(s).match(/^(\D*)(\d*)\s+(\d+),\s*(\d{4})$/); if (!m) return null; const mo = m[2] ? +m[2] : MON.indexOf(m[1].trim().toLowerCase()) + 1; return mo ? `${m[4]}-${String(mo).padStart(2, "0")}-${m[3].padStart(2, "0")}` : null; };
  const vnDay = (days) => new Date(Date.now() + 7 * 36e5 + days * 864e5).toISOString().slice(0, 10);
  // Số đủ nằm trong props React của từng khối.
  const props = (el, test, up) => { let f = el[Object.keys(el).find((k) => k.startsWith("__reactFiber"))]; for (let i = 0; f && i < up; i++, f = f.return) if (f.memoizedProps && typeof f.memoizedProps === "object" && test(f.memoizedProps)) return f.memoizedProps; return null; };
  const scan = (test) => { const out = []; for (const el of document.querySelectorAll("main *")) { const p = props(el, test, 6); if (p && !out.includes(p)) out.push(p); } return out; };
  const stats = () => scan((p) => Array.isArray(p.stats)).flatMap((p) => p.stats);
  const series = () => scan((p) => Array.isArray(p.data) && p.data[0] && "nowValue" in p.data[0])[0]?.data;
  const shown = (el) => el.getBoundingClientRect().width > 0;
  const drawer = (title) => [...document.querySelectorAll("[class*=drawer]")].find((d) => new RegExp(`^Top\\s*50\\s*${title}`, "i").test(d.innerText.trim()) && d.querySelector("tr") && shown(d));
  const close = async () => { for (const c of document.querySelectorAll("[class*=drawer] [class*=close]")) c.dispatchEvent(new MouseEvent("click", { bubbles: true })); await until(() => !drawer(""), 4000); };
  async function top(head, title) {
    const link = await until(() => [...document.querySelectorAll("span.pulse-link")].find((x) => shown(x) && x.parentElement.innerText.trim().startsWith(head)), 5000);
    if (!link) return null;
    link.click();
    const tr = await until(() => drawer(title)?.querySelectorAll("tr")[1], 9000);
    await wait(500);
    // Bảng chia trang 10 dòng, danh sách đủ nằm ở khối phía trên ⇒ lấy bản dài nhất.
    let list = null, f = tr && drawer(title).querySelectorAll("tr")[1];
    if (f) f = f[Object.keys(f).find((k) => k.startsWith("__reactFiber"))];
    for (let i = 0; f && i < 90; i++, f = f.return) { const d = f.memoizedProps?.data; if (Array.isArray(d) && d[0]?.metricValue !== undefined && d.length > (list?.length ?? 0)) list = d; }
    await close();
    return list;
  }
  let last = null;
  async function read() {
    const [from, end] = [...document.querySelectorAll("main input")].map((i) => iso(i.value)).filter(Boolean);
    if (!from || !stats().length) return { ok: false, error: "Chưa thấy số hoặc ô chọn kỳ" };
    const to = end > vnDay(-1) ? vnDay(-1) : end;
    const total = Object.fromEntries(stats().map((s) => [s.key, { n: +s.value, gmv: +s.revenue.amount }]));
    const rows = Object.entries(total).map(([k, s]) => ["Tổng", GROUP[k], "", "", s.n, s.gmv]), miss = [], sum = {};
    for (const k of [1, 2]) {
      [...document.querySelectorAll("main *")].find((x) => !x.children.length && x.textContent.trim() === GROUP[k]).click();
      const day = await until(() => { const d = series(); return d && +d[0].metricType === k ? d : null; });
      if (!day) { miss.push(`${GROUP[k]}: từng ngày`); continue; }
      sum[k] = 0;
      for (const d of day) { const [dd, mm] = d.nowDate.split("/"); const date = `${from.slice(0, 4)}-${mm}-${dd}`; if (date > to) continue; sum[k] += +d.nowValue; rows.push(["Ngày", GROUP[k], date, "", +d.nowValue, ""]); }
      for (const [tab, list] of [["Sản phẩm", [["Sản phẩm", "sản phẩm"]]], ["Nội dung", [["Buổi LIVE", "LIVE"], ["Video", "video"]]]]) {
        [...document.querySelectorAll("[role=tab]")].find((x) => x.innerText.trim().startsWith(tab)).click();
        await wait(1500);
        for (const [head, title] of list) {
          const got = await top(head, title);
          if (!got) miss.push(`${GROUP[k]}: ${head}`);
          for (const r of got ?? []) rows.push([head === "Buổi LIVE" ? "LIVE" : head, GROUP[k], head === "Buổi LIVE" ? r.description : r.id, r.name, +r.metricValue, ""]);
        }
      }
    }
    // Khách mới chỉ mới một lần ⇒ cộng các ngày phải bằng tổng. Khách mua tiếp có thể mua nhiều ngày ⇒ tổng ngày lớn hơn hoặc bằng.
    last = { ok: sum[1] === total[1].n && sum[2] >= total[2].n, from, to, total, sum, miss, count: rows.length, rows };
    return { ...last, rows: undefined };
  }
  function save() {
    if (!last?.ok) return { error: "Chạy read() trước, ok phải là true" };
    const csv = "\ufeff" + [COLS, ...last.rows.map((r) => [last.from, last.to, ...r])].map((r) => r.map((c) => `"${String(c).replace(/\s+/g, " ").replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `khach-hang_TikTok_${last.from.slice(0, 7)}.csv`;
    a.click();
    return { saved: a.download, rows: last.rows.length };
  }
  window.customers = { read, save, rows: () => last?.rows };
})();
