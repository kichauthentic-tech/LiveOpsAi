// Shopee: chi phí và doanh số Ads TỪNG NGÀY. File xuất chỉ có tổng cả kỳ, biểu đồ trên màn thì có từng ngày.
// Dán vào javascript_tool ở trang Dịch vụ Hiển thị Shopee (/portal/marketing/pas/index), đã chọn đúng tháng trên ô ngày:
//   await shopeeAds.read("product")   // đứng ở tab Dịch vụ Hiển thị Sản Phẩm
//   await shopeeAds.read("shop")      // tab Shop+
//   await shopeeAds.read("live")      // tab Livestream
//   shopeeAds.paste(product, shop, live)   // ghép ba kết quả trên thành khối dán vào Nhập Ads (chạy ở đâu cũng được)
// read trả [["dd/mm", chi phí, doanh số], ...] kèm tổng trên thẻ để đối chiếu. Chỉ rê chuột và bấm chọn chỉ số, không đổi chiến dịch nào.
window.shopeeAds = (() => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const chart = () => document.querySelector("[_echarts_instance_]");
  const card = (name) => [...document.querySelectorAll("div")].filter((d) => {
    const b = d.getBoundingClientRect();
    return d.innerText && d.innerText.trim().toLowerCase().startsWith(name) && b.height > 60 && b.height < 130 && b.width > 200;
  }).pop();
  const vnd = (s) => Number((s.match(/₫\s*([\d.]+)/) || [])[1]?.replace(/\./g, "") ?? NaN);
  const hover = async () => {
    const el = chart(), cv = el.querySelector("canvas,svg"), r = cv.getBoundingClientRect(), out = {};
    for (let i = 0; i <= 93; i++) {
      cv.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: r.left + 16 + ((r.width - 32) * i) / 93, clientY: r.top + r.height / 2 }));
      await wait(35);
      const t = [...el.children].slice(1).map((c) => c.innerText).join(" ").replace(/\s+/g, " ").trim();
      const d = t.match(/^\d\d\/\d\d/);
      if (d) out[d[0]] = t;
    }
    return out;
  };
  return {
    async read(kind) {
      for (let i = 0; i < 40 && !chart(); i++) await wait(300);
      if (!chart()) return { kind, error: "không thấy biểu đồ" };
      chart().scrollIntoView({ block: "center" });
      await wait(800);
      const has = (m, re) => re.test(Object.values(m)[0] ?? "");
      let m = await hover();
      if (!has(m, /Chi ph/i)) { card("chi ph").click(); await wait(700); }
      if (!has(m, /Doanh S/i)) { card("doanh s").click(); await wait(700); }
      m = await hover();
      const val = (t, name) => vnd(t.slice(Math.max(0, t.toLowerCase().indexOf(name))));
      const days = Object.entries(m).map(([d, t]) => [d, val(t, "chi ph"), val(t, "doanh s")]);
      const sum = (i) => days.reduce((s, x) => s + x[i], 0);
      // chi / ban = [tổng trên thẻ, tổng các ngày đọc được]: lệch quá vài đồng là đọc thiếu. Thẻ doanh số đôi khi chưa kịp đổi số, đọc lại là khớp.
      return { kind, n: days.length, chi: [vnd(card("chi ph").innerText), sum(1)], ban: [vnd(card("doanh s").innerText), sum(2)], days };
    },
    // Cột Nhập Ads: Tháng, Ngày, target ×5 (trống), Total, Live, Product, Creator (trống). Shop+ nằm trong Total.
    paste(product, shop, live) {
      const of = (r) => new Map(r.days.map((d) => [d[0], d[1]]));
      const s = of(shop), l = of(live);
      return product.days.map(([d, p]) => [+d.slice(3), d, "", "", "", "", "", p + (s.get(d) ?? 0) + (l.get(d) ?? 0), l.get(d) ?? 0, p, ""].join("\t")).join("\n");
    }
  };
})();
