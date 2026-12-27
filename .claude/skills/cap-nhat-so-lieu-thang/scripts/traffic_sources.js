// Đọc bảng "Nguồn lưu lượng truy cập" của Thẻ sản phẩm TikTok thành CSV cho tab Nguồn khách của Analytics. CHỈ XEM.
// Trang seller-vn.tiktok.com/compass/product-card-analytics. Nút Xuất của trang chỉ có tổng từng ngày, không có nguồn ⇒ đọc bảng.
// Chọn kỳ (ô lịch → Tháng → bấm tháng; tháng đang chạy thì chọn từ ngày 1 tới hôm qua), chờ bảng hiện, dán cả file này vào javascript_tool, rồi:
//   trafficSources.read()   // xem kỳ, tổng và đối chiếu; ok phải là true
//   trafficSources.save()   // tải nguon-khach_TikTok_<tháng>.csv
(() => {
  const COLS = ["Từ ngày", "Đến ngày", "Nguồn", "Lượt xem", "Người xem", "Lượt nhấp", "Người nhấp", "Đơn hàng SKU", "GMV"];
  const digits = (v) => +String(v ?? "").replace(/\D/g, "") || 0;
  const iso = (s) => { const m = String(s).match(/(\d+)\s+(\d+),\s*(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null; };
  // Bảng làm tròn "12,3K"; số đủ nằm trong bản ghi React của từng dòng.
  const record = (tr) => { let f = tr[Object.keys(tr).find((k) => k.startsWith("__reactFiber"))]; for (let i = 0; f && i < 8; i++, f = f.return) if (f.memoizedProps?.record) return f.memoizedProps.record; return null; };
  function read() {
    const table = [...document.querySelectorAll("table")].find((t) => /Xem xu hướng/.test(t.innerText));
    if (!table) return { ok: false, error: "Chưa thấy bảng nguồn" };
    const [from, end] = [...document.querySelectorAll(".arco-picker input")].map((i) => iso(i.value));
    const yesterday = new Date(Date.now() + 7 * 36e5 - 864e5).toISOString().slice(0, 10);
    const to = end > yesterday ? yesterday : end;
    // Nguồn con (đang mở) có main_traffic_source khác 0: đã nằm trong dòng nguồn chính.
    const seen = new Map();
    for (const tr of table.querySelectorAll("tbody tr")) {
      const r = record(tr);
      if (!r || r.main_traffic_source) continue;
      seen.set(r.traffic_source, [from, to, tr.children[0].innerText.trim(), digits(r.view_cnt), digits(r.view_users_cnt), digits(r.click_cnt), digits(r.click_users_cnt), digits(r.sku_order_cnt), digits(r["revenue.amount"]?.amount_delimited)]);
      seen.total = r.totalViewCount;
    }
    const rows = [...seen.values()], sum = (i) => rows.reduce((a, r) => a + r[i], 0);
    const shown = digits(([...document.querySelectorAll("main *")].find((e) => !e.children.length && /^[\d.]+₫$/.test(e.textContent.trim())) || {}).textContent);
    return { ok: rows.length > 0 && sum(3) === seen.total && sum(8) === shown, from, to, views: sum(3), pageViews: seen.total, gmv: sum(8), pageGmv: shown, clicks: sum(5), orders: sum(7), rows };
  }
  function save() {
    const d = read();
    if (!d.ok) return d;
    const csv = "\ufeff" + [COLS, ...d.rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `nguon-khach_TikTok_${d.from.slice(0, 7)}.csv`;
    a.click();
    return { saved: a.download, rows: d.rows.length };
  }
  window.trafficSources = { read, save };
})();
