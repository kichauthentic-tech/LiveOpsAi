// Đọc campaign shop đã đăng ký với sàn (và khung Flash Sale của Shopee) thành CSV cho Analytics. CHỈ XEM: không bấm Đăng ký, Phê duyệt,
// Quản lý, Tạo, Bật / Tắt. Dán cả file vào javascript_tool ở TỪNG trang dưới đây, trong cùng một tab, rồi `await campaignSan.read()`:
//   TikTok 1. seller-vn.tiktok.com/promotion/campaign-tools/management       (campaign đã đăng ký)
//   TikTok 2. seller-vn.tiktok.com/workbench/campaign?lang=vi-VN             (đơn của voucher sàn, mọi đợt)
//   Shopee 1. banhang.shopee.vn/portal/marketing/cmt/campaign?tab=2          (chương trình đã đăng ký)
//   Shopee 2. banhang.shopee.vn/portal/marketing/shop-flash-sale/list        (khung giờ)
// Số đọc được giữ trong tab (sessionStorage) tới khi `campaignSan.save("2026-12")` tải file campaign-san_<Sàn>_<tháng>.csv.
(() => {
  const COLS = ["Loại", "Tên", "Bắt đầu", "Kết thúc", "Trạng thái", "Sản phẩm", "Còn chạy", "Đơn", "Doanh số"];
  const KEY = "campaignSan";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 9000) => { for (let t = 0; t < ms; t += 250) { const v = f(); if (v) return v; await wait(250); } return null; };
  const shown = (e) => e.getClientRects().length > 0;
  const lines = (e) => (e?.innerText ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
  const two = (n) => String(n).padStart(2, "0");
  const int = (s) => { const m = String(s ?? "").match(/\d[\d.]*/); return m ? +m[0].replace(/\./g, "") : ""; };
  // "1,5M ₫", "100.000 ₫", "1,5B ₫"
  const money = (s) => { const m = String(s).match(/([\d.,]+)\s*([KMB])?/i); if (!m) return ""; const k = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase()]; return Math.round(k ? +m[1].replace(/\./g, "").replace(",", ".") * k : +m[1].replace(/[.,]/g, "")); };
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const en = (s) => [...s.matchAll(/([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/g)].map((m) => `${m[3]}-${two(MON.indexOf(m[1]) + 1)}-${two(m[2])} 00:00`);
  const store = () => JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
  const put = (part, rows) => { sessionStorage.setItem(KEY, JSON.stringify({ ...store(), [part]: rows })); return `${part}: ${rows.length} dòng`; };

  async function tiktokList() {
    const list = () => [...document.querySelectorAll("tr")].filter((r) => shown(r) && /\d\d:\d\d \d+\/\d+\/\d{4}/.test(r.innerText));
    if (!(await until(() => list().length))) throw new Error("Không thấy bảng campaign. Mở tab “Quản lý chiến dịch của bạn”.");
    const pages = [...document.querySelectorAll("[class*=pagination] li")].filter((e) => shown(e) && /^\d+$/.test(e.innerText.trim())).length;
    if (pages > 1) throw new Error(`Bảng có ${pages} trang: chọn số dòng mỗi trang lớn hơn rồi đọc lại.`);
    const rows = list().map((r) => {
      const c = [...r.children].map(lines);
      const at = [...c[2].join(" ").matchAll(/(\d\d:\d\d) (\d+)\/(\d+)\/(\d{4})/g)].map((m) => `${m[4]}-${two(m[3])}-${two(m[2])} ${m[1]}`);
      const reg = int(c[4].find((x) => /đã đăng ký/i.test(x))?.split(":")[1]), out = int(c[4].find((x) => /hết hạn/i.test(x))?.split(":")[1]) || 0;
      return ["Đăng ký", /live|video/i.test(c[0][1] ?? "") ? `${c[0][1]}: ${c[0][0]}` : c[0][0], at[0], at[1], c[1][0], reg, Math.max(0, (reg || 0) - out), "", ""];
    });
    const m = document.body.innerText.match(/Xác nhận đăng ký\s+(\d+)/);
    if (m && +m[1] > 0) { const d = new Date(), t = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} 00:00`; rows.push(["Chờ xác nhận", "Sàn mời, shop chưa xác nhận", t, t, "", +m[1], "", "", ""]); }
    return put("tiktokList", rows);
  }

  async function tiktokResults() {
    const box = () => { let p = [...document.querySelectorAll("*")].find((e) => !e.children.length && e.textContent.trim() === "Chiến dịch phụ"); while (p && lines(p).length < 2) p = p.parentElement; return p; };
    const select = () => [...document.querySelectorAll(".arco-select-view")].find((e) => shown(e) && e.getBoundingClientRect().top < 80 && e.getBoundingClientRect().left < 400);
    const options = () => [...document.querySelectorAll(".arco-select-option,[role=option]")].filter(shown);
    const open = async () => { if (!options().length) select().click(); return until(() => options().length, 4000); };
    // Dòng ngày của đợt nằm cạnh ô chọn: đổi rồi thì số bên phải mới là của đợt vừa chọn.
    const period = () => [...document.querySelectorAll("*")].filter((e) => shown(e) && e.getBoundingClientRect().top < 80 && e.textContent.length < 80).map((e) => e.textContent).filter((t) => en(t).length === 2).sort((x, y) => x.length - y.length)[0] ?? "";
    if (!(await until(() => select() && box()))) throw new Error("Không thấy bảng điều khiển chiến dịch.");
    await open();
    const names = options().map((o) => o.innerText.trim()), rows = [];
    for (const [i, name] of names.entries()) {
      await open();
      const was = period(), o = options()[i];
      o.click();
      if (names.length > 1) await until(() => period() !== was, 5000);
      await wait(2500);
      const at = en(period()), L = lines(box()).slice(1);
      const heads = L.map((x, k) => (/^\d+$/.test(x) && /₫/.test(L[k + 2] ?? "") ? k : -1)).filter((k) => k >= 0);
      if (!heads.length) rows.push(["Kết quả", name, ...at, "Sàn không có số", "", "", "", ""]);
      for (const k of heads) {
        const part = L.slice(k, heads.find((h) => h > k) ?? L.length), d = en(part.find((x) => en(x).length === 2) ?? "");
        rows.push(["Kết quả", part[1], ...(d.length ? d : at), "", "", "", int(part[part.indexOf("Đơn hàng") + 1]), money(part[2])]);
      }
    }
    return put("tiktokResults", rows);
  }

  // "00:10 7 Th11 2026 - 23:59 1 Th01 2027"
  async function shopeeList() {
    const re = /Thời gian chương trình: (\d\d:\d\d) (\d+) Th(\d+) (\d{4}) - (?:(\d\d:\d\d) (\d+) Th(\d+) (\d{4})|Vô thời hạn)/;
    const L = await until(() => { const x = lines(document.body); return x.some((l) => re.test(l)) && /tab=2/.test(location.search) ? x : null; });
    if (!L) throw new Error("Không thấy chương trình nào. Mở tab “Chương trình đã đăng ký”.");
    return put("shopeeList", L.flatMap((l, i) => {
      const m = l.match(re);
      if (!m) return [];
      // "Đã đăng ký: 1" là số lượt đăng ký, không phải số sản phẩm.
      return [["Đăng ký", L[i - 1], `${m[4]}-${two(m[3])}-${two(m[2])} ${m[1]}`, m[8] ? `${m[8]}-${two(m[7])}-${two(m[6])} ${m[5]}` : "2099-12-31 23:59", "", "", "", "", ""]];
    }));
  }

  async function shopeeFlash() {
    const re = /^(\d\d:\d\d) (\d\d)-(\d\d)-(\d{4}) - (\d\d:\d\d)/;
    const list = () => [...document.querySelectorAll("tr")].filter((r) => re.test(r.innerText.trim()));
    if (!(await until(() => list().length || /Không có dữ liệu|Chưa có/.test(document.body.innerText)))) throw new Error("Không thấy danh sách Flash Sale.");
    return put("shopeeFlash", list().map((r) => {
      const t = r.innerText.trim(), m = t.match(re), d = `${m[4]}-${m[3]}-${m[2]}`;
      return ["Flash sale", "Flash Sale của shop", `${d} ${m[1]}`, `${d} ${m[5]}`, (t.match(/Đã kết thúc|Đang diễn ra|Sắp diễn ra/) ?? [""])[0], int((t.match(/tham gia\s+(\d+)/) ?? [])[1]), "", "", ""];
    }));
  }

  const PAGES = [[/tiktok.*campaign-tools\/management/, tiktokList], [/tiktok.*workbench\/campaign/, tiktokResults], [/shopee.*cmt\/campaign/, shopeeList], [/shopee.*shop-flash-sale/, shopeeFlash]];
  const read = async () => { const p = PAGES.find(([re]) => re.test(location.host + location.pathname)); if (!p) throw new Error("Trang này không có campaign."); return p[1](); };

  /** File của một tháng: khung giờ và lời chờ xác nhận của đúng tháng; campaign thì kèm cả các đợt trước đó 100 ngày, để màn so đợt này với đợt trước. */
  function csv(month) {
    const [y, m] = month.split("-").map(Number), day = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
    const first = `${month}-01`, last = day(new Date(y, m, 0)), today = day(new Date()), until = last < today ? last : today, old = day(new Date(y, m - 1, -99));
    const rows = Object.values(store()).flat().filter((r) => r[2].slice(0, 10) <= last && r[3].slice(0, 10) >= (/^(Đăng ký|Kết quả)$/.test(r[0]) ? old : first));
    const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
    return "\uFEFF" + [["Kỳ", first, until], COLS, ...rows].map((r) => r.map(q).join(",")).join("\n");
  }
  function save(month) {
    const need = /tiktok/.test(location.host) ? ["tiktokList", "tiktokResults"] : ["shopeeList", "shopeeFlash"], miss = need.filter((k) => !store()[k]);
    if (miss.length) throw new Error(`Chưa đọc: ${miss.join(", ")}`);
    const name = `campaign-san_${/tiktok/.test(location.host) ? "TikTok" : "Shopee"}_${month}.csv`, body = csv(month);
    Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([body], { type: "text/csv" })), download: name }).click();
    return `${name}: ${body.split("\n").length - 2} dòng`;
  }
  window.campaignSan = { read, csv, save, data: store, clear: () => sessionStorage.removeItem(KEY) };
})();
