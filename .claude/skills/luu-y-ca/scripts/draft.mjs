/* global process, console */
// In ứng viên cho Lưu ý ca từ file tồn hiện tại (stock_now.js) và Product List 7 ngày của TikTok. Chỉ tính, không kết luận thay người soạn.
//   node draft.mjs <ton-hien-tai.csv> <product_list.xlsx>
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";

const [stockPath, productPath] = process.argv.slice(2);
if (!stockPath || !productPath) throw new Error("Cần file tồn và file Product List");
const sheet = (buf, opt) => { const wb = XLSX.read(buf, opt); return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" }); };
const num = (v) => (typeof v === "number" ? v : +String(v).replace(/[^\d]/g, "") || 0);
const norm = (s) => String(s).replace(/\s+/g, " ").trim();
const codeOf = (s) => (s.match(/(?:^|[^\d])[MVB]?(\d{4})(?!\d)/) || [])[1] ?? "";
const short = (s) => (s.length > 90 ? `${s.slice(0, 90)}…` : s);

const P = sheet(readFileSync(productPath), { type: "buffer" });
const h = P.findIndex((r) => r[0] === "Tên");
const col = (name) => { const i = P[h].indexOf(name); if (i < 0) throw new Error(`Product List không có cột "${name}"`); return i; };
const gmv = col("GMV"), live = col("GMV LIVE của người bán");
const products = P.slice(h + 1).filter((r) => r[0]).map((r) => ({ name: norm(r[0]), gmv: num(r[gmv]), live: num(r[live]) }));
const liveTotal = products.reduce((a, p) => a + p.live, 0);

const S = sheet(readFileSync(stockPath, "utf8").replace(/^\uFEFF/, ""), { type: "string", raw: true });
const at = Object.fromEntries(S[0].map((x, i) => [x, i]));
const skus = S.slice(1).map((r) => ({ name: norm(r[at["Sản phẩm"]]), variant: norm(r[at["Phân loại"]]), left: num(r[at["Có sẵn"]]), sold: num(r[at["Bán 30 ngày"]]) }));
const by = Map.groupBy(skus, (s) => s.name);
const liveOf = new Map(products.map((p) => [p.name, p.live]));

console.log(`${norm(P[0][0])} · ${skus.length} SKU, ${skus.filter((s) => !s.left).length} hết hàng`);
const noStock = products.filter((p) => p.live > 0 && !by.has(p.name));
if (noStock.length) console.log(`CẢNH BÁO: ${noStock.length} sản phẩm có bán trên live mà không thấy trong file tồn`);

console.log("\nCẦN ĐẨY (theo doanh số live, còn hàng)");
for (const p of [...products].sort((a, b) => b.live - a.live).filter((p) => p.live > 0).slice(0, 10)) {
  const v = by.get(p.name) ?? [];
  console.log(`${Math.round((p.live / liveTotal) * 100)}% live · tồn ${v.reduce((a, s) => a + s.left, 0)} · ${v.filter((s) => !s.left).length}/${v.length} phân loại hết · ${short(p.name)}`);
}

console.log("\nHẾT HÀNG (phân loại từng bán trong 30 ngày; sản phẩm bán nhiều trên live đứng trước)");
const outs = [...by].map(([name, v]) => ({ name, v, out: v.filter((s) => !s.left && s.sold > 0) })).filter((x) => x.out.length);
const weight = (x) => x.out.reduce((a, s) => a + s.sold, 0);
outs.sort((a, b) => (liveOf.get(b.name) ?? 0) - (liveOf.get(a.name) ?? 0) || weight(b) - weight(a));
const list = (v, f) => v.map(f).join(", ") || "không còn gì";
for (const x of outs.slice(0, 15)) {
  const code = codeOf(x.name);
  const other = code ? skus.filter((s) => s.name !== x.name && s.left && codeOf(s.name) === code && x.out.some((o) => o.variant === s.variant)) : [];
  console.log(`\n${short(x.name)}\n  hết: ${list(x.out.sort((a, b) => b.sold - a.sold), (s) => `${s.variant} (bán ${s.sold})`)}\n  còn: ${list(x.v.filter((s) => s.left).sort((a, b) => b.left - a.left).slice(0, 8), (s) => `${s.variant} ${s.left}`)}`);
  if (other.length) console.log(`  CÒN Ở LISTING KHÁC: ${list(other, (s) => `${s.variant} ${s.left} (${short(s.name)})`)}`);
}
console.log("\nQUÀ TẶNG");
for (const s of skus.filter((s) => /quà tặng|\[gift\]/i.test(s.name) && (s.sold > 0 || s.left))) console.log(`còn ${s.left} · bán ${s.sold} · ${short(s.name)} ${s.variant}`);
