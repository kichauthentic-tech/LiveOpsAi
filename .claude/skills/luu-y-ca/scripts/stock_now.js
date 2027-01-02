// Đọc tồn HIỆN TẠI của mọi SKU trên seller-vn.tiktok.com/product/stock. CHỈ XEM: chỉ bấm số trang.
//   stockNow.start(); stockNow.status() tới khi state = "done"; stockNow.save("VERA")
(() => {
  const st = { state: "idle", page: 0, pages: 0, rows: {}, error: null };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const num = (x) => +String(x).replace(/[^\d-]/g, "") || 0;
  const trs = () => [...document.querySelectorAll("tr")].filter((t) => /ID SKU/.test(t.innerText));
  const idOf = (t) => (t.innerText.match(/ID SKU:\s*(\d+)/) || [])[1];
  const items = () => [...document.querySelectorAll("[class*=pagination] li")].filter((e) => /^\d+$/.test(e.innerText.trim()));
  // Cột theo bảng 01/2027; đổi thì dừng, không đọc lệch cột.
  const COLS = { 1: "SKU", 2: "Tổng hàng có sẵn", 3: "Có sẵn" };
  async function start() {
    Object.assign(st, { state: "run", rows: {}, error: null });
    try {
      const ths = [...document.querySelectorAll("th")].map((t) => t.innerText.replace(/\s+/g, " ").trim());
      for (const [i, name] of Object.entries(COLS)) if (ths[i] !== name) throw new Error(`Cột ${i} là "${ths[i]}", cần "${name}". Để sàn ở tiếng Việt hoặc sửa script.`);
      const sold = ths.findIndex((x) => x.startsWith("Doanh số (30"));
      if (sold < 0) throw new Error("Không thấy cột Doanh số (30 ngày qua)");
      st.pages = Math.max(1, ...items().map((e) => +e.innerText));
      for (let p = 1; p <= st.pages; p++) {
        const li = items().find((e) => e.innerText.trim() === String(p));
        if (li && !/active/.test(li.className)) {
          const first = idOf(trs()[0]);
          li.click();
          let ok = false;
          for (let i = 0; i < 60 && !ok; i++) { await wait(250); ok = !!trs()[0] && idOf(trs()[0]) !== first; }
          if (!ok) throw new Error(`Trang ${p} không đổi`);
          await wait(900);
        } else if (!li && p > 1) throw new Error(`Không thấy trang ${p}`);
        for (const t of trs()) {
          const c = [...t.children].map((x) => x.innerText);
          const L = c[1].split(/\n+/).map((x) => x.trim()).filter(Boolean);
          // Đầu bảng hai tầng ("Đã khoá" tách hai cột) nên ô bán 30 ngày lệch thêm 1 so với tiêu đề.
          st.rows[idOf(t)] = [L[0], L.findIndex((x) => x.startsWith("ID SKU")) > 1 ? L[1] : "", num(c[2]), num(c[3]), num(c[sold + 1])];
        }
        st.page = p;
      }
      st.state = "done";
    } catch (e) { st.state = "error"; st.error = String(e.message || e); }
  }
  const status = () => { const r = Object.values(st.rows); return { state: st.state, page: `${st.page}/${st.pages}`, sku: r.length, out: r.filter((x) => x[3] <= 0).length, error: st.error }; };
  function save(brand) {
    const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const d = new Date(), two = (n) => String(n).padStart(2, "0");
    const name = `ton-hien-tai_TikTok_${brand}_${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}.csv`;
    const body = "\uFEFF" + [["ID SKU", "Sản phẩm", "Phân loại", "Tổng", "Có sẵn", "Bán 30 ngày"], ...Object.entries(st.rows).map(([k, r]) => [k, ...r])].map((r) => r.map(q).join(",")).join("\n");
    Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([body], { type: "text/csv" })), download: name }).click();
    return name;
  }
  window.stockNow = { start: () => { void start(); return "đã chạy"; }, status, save };
})();
