// File đơn affiliate Shopee "SellerConversionReport" (27/12/2026). Số trong file này là số đặt ra để thử, không phải số của brand nào.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { AffiliateSalesPage } from "../src/components/brand-workspace/report/AffiliateSales";
import { setDisplayLang } from "../src/lib/displayLang";
import { bookFromKol, bookFromOrders, byChannel, clicksNoOrder, comparable, readAffLines, withKolTraffic } from "../src/lib/affiliate/affiliateBook";
import { affBefore, affTotals, reportAffMonth } from "../src/lib/affiliate/reportAffiliate";
import { isShopeeAffOrders, parseShopeeAffiliateOrders, shopeeAffChannel, shopeeAffStatus } from "../src/lib/dataraw/shopeeAffiliateOrders";
import { isShopeeKol } from "../src/lib/dataraw/shopeeKol";
import { parseShopeeShopAuto } from "../src/lib/dataraw/parseDataRawExcel";

// Trang Report kéo theo lớp DB; máy GitHub không có .env.
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const VI = ["Mã đơn hàng", "Trạng thái đơn hàng", "Trạng thái gian lận", "Thời gian đặt hàng", "Mã sản phẩm", "Tên sản phẩm", "Số lượng", "Tên đối tác", "Tài khoản Tiếp thị liên kết", "Giá trị đặt hàng(₫)", "Số tiền hoàn(₫)", "Hoa hồng Xtra trên sản phẩm(₫)", "Kênh", "Trạng thái khấu trừ"];
const EN = ["Order id", "Order Status", "Verified Status", "Order Time", "Item id", "Item Name", "Qty", "Affiliate Name", "Affiliate Username", "Purchase Value(₫)", "Refund Amount(₫)", "Item Brand Commission(₫)", "Channel", "Deduction Status"];
const R = (id: string, st: string, d: string, pid: string, qty: string, who: string, value: string, refund: string, fee: string, ch: string, deduct = "", valid = "Hợp lệ") => [id, st, valid, `2026-11-${d} 09:00:00`, pid, `Tên ${pid}`, qty, `KOL ${who}`, who, value, refund, fee, ch, deduct];
const ROWS = [
  // Đơn hủy một món: dòng hủy nằm trước, đơn vẫn là đơn còn giữ.
  R("MA-1", "Hủy bỏ", "02", "p1", "0", "an", "0", "300000", "0", "Facebook"),
  R("MA-1", "Hoàn thành", "02", "p2", "2", "an", "700000.5", "0", "35000", "Facebook", "Đã khấu trừ"),
  R("MA-2", "Hủy bỏ", "05", "p1", "0", "binh", "0", "1000000", "0", "Shopeevideo-Shopee"),
  R("MA-3", "Chờ xử lý", "20", "p1", "1", "binh", "500000", "0", "25000", "Zalo", "Trừ tiền chờ xử lý"),
  R("MA-4", "Hoàn thành", "21", "p1", "1", "chi", "400000", "0", "0", "Others", "", "Không hợp lệ")
];
const TODAY = "2026-12-27", FILE = "SellerConversionReport_202612271648.csv";
const parse = (head = VI, rows = ROWS, name = FILE) => parseShopeeAffiliateOrders([head, ...rows], TODAY, name);
const book = () => bookFromOrders(readAffLines(parse().rows), "2026-11-01", "2026-11-30");
const kol = (rows: [string, string, string, string][]) => bookFromKol(rows.map(([account, gmv, orders, clicks]) => ({ "Tên đối tác": `KOL ${account}`, "Tài khoản Tiếp thị liên kết": account, "Doanh thu(₫)": gmv, "Đơn hàng": orders, "Lượt nhấp vào": clicks, "Người mua mới": "1" })), "2026-11-01", "2026-11-30");

describe("file đơn affiliate Shopee", () => {
  test("không giữ mã đơn; nhận đúng loại, không lẫn file KOL", () => {
    expect(JSON.stringify(parse())).not.toContain("MA-");
    expect([isShopeeAffOrders([VI]), isShopeeAffOrders([EN]), isShopeeKol([VI]), isShopeeAffOrders([["Affiliate ID", "Tên đối tác"]])]).toEqual([true, true, false, false]);
  });
  test("tiêu đề và trạng thái tiếng Anh ra cùng kết quả", () => {
    const en: Record<string, string> = { "Hủy bỏ": "Cancelled", "Hoàn thành": "Completed", "Chờ xử lý": "Pending", "Hợp lệ": "Valid", "Không hợp lệ": "Invalid", "Đã khấu trừ": "Deducted", "Trừ tiền chờ xử lý": "Pending Deduction" };
    expect(parse(EN, ROWS.map((r) => r.map((c) => en[c] ?? c))).rows).toEqual(parse().rows);
  });
  test("GMV gồm cả đơn hủy, đơn không hợp lệ thì nêu riêng", () => {
    const b = book();
    expect(b.sum).toMatchObject({ gmv: 2_500_001, void: 1_300_000, kept: 1_200_001, orders: 3, voidOrders: 1, items: 3, paid: 35_000, due: 25_000 });
    expect(b.invalid).toEqual({ orders: 1, gmv: 400_000 });
    expect(b.creators.map((c) => [c.who, c.account, c.orders])).toEqual([["KOL binh", "binh", 2], ["KOL an", "an", 1]]);
    expect(byChannel(b.lines!).map((c) => [c.ch, c.s.gmv])).toEqual([["video", 1_000_000], ["facebook", 1_000_001], ["social", 500_000]]);
  });
  test("đơn còn giữ mà có tiền hoàn: phần hoàn tính vào hủy, không đếm thêm đơn", () => {
    const b = bookFromOrders(readAffLines(parse(VI, [R("MA-9", "Hoàn thành", "03", "p1", "1", "an", "600000", "200000", "30000", "Zalo", "Đã khấu trừ")]).rows), "2026-11-01", "2026-11-30");
    expect(b.sum).toMatchObject({ gmv: 800_000, void: 200_000, orders: 1, voidOrders: 0, paid: 30_000 });
  });
  test("kỳ: tháng đã khép lấy trọn tháng, tháng đang chạy tính theo lúc tải trong tên file", () => {
    expect([parse().periodStart, parse().periodEnd]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(parse(VI, ROWS, "SellerConversionReport_202611251648.csv").periodEnd).toBe("2026-11-24");
  });
  test("chặn file nhiều tháng, trống, thiếu cột", () => {
    expect(() => parse(VI, [...ROWS, ROWS[0].map((x, i) => (i === 3 ? "2026-12-01 01:00:00" : x))])).toThrow(/nhiều tháng/);
    expect(() => parse(VI, [])).toThrow(/không có đơn/);
    expect(() => parse(VI.filter((c) => c !== "Số tiền hoàn(₫)"))).toThrow(/thiếu cột Số tiền hoàn/);
  });
  test("tên kênh và trạng thái", () => {
    expect(["Shopeevideo-Shopee", "Shopeelive-Shopee", "Messenger", "TikTok", "Google Search", "ShopbackApp", "Others"].map(shopeeAffChannel)).toEqual(["video", "live", "facebook", "social", "web", "web", "other"]);
    expect(shopeeAffStatus("Cancelled", "Invalid", "")).toBe("void");
    expect(shopeeAffStatus("Hoàn thành", "Hợp lệ", "")).toBe("settled");
  });
  test("thả vào ô file cả shop thì app tự nhận loại", async () => {
    const csv = `\uFEFF${[VI, ...ROWS].map((r) => r.join(",")).join("\n")}`, r = await parseShopeeShopAuto(new File([csv], FILE), "2026-11");
    expect([r.kind, r.parsed.rows.length]).toEqual(["shopee_affiliate_orders", 5]);
  });
});

describe("ghép file KOL vào sổ đơn Shopee", () => {
  test("chỉ lấy lượt nhấp và khách mới; mạng CreatorX hai tên là một; KOL chỉ có ở file KOL thì nêu ra", () => {
    const x = R("MA-6", "Hoàn thành", "06", "p1", "1", "creatorxmedianetwork", "900000", "0", "1", "Others"), base = bookFromOrders(readAffLines(parse(VI, [...ROWS, x]).rows), "2026-11-01", "2026-11-30");
    const b = withKolTraffic(base, kol([["an", "1", "1", "40"], ["Affiliate Network", "900000", "1", "300"], ["la", "70000", "1", "9"], ["nhap", "0", "0", "80"]]));
    expect(b.sum).toEqual(base.sum);
    expect(b.creators.map((c) => [c.account, c.gmv, c.clicks, c.unmatched?.gmv])).toEqual([["binh", 1_500_000, undefined, undefined], ["an", 1_000_001, 40, undefined], ["creatorxmedianetwork", 900_000, 300, undefined], ["la", 0, 9, 70_000], ["nhap", 0, 80, undefined]]);
    expect(clicksNoOrder(b).map((c) => c.account)).toEqual(["nhap"]);
  });
  test("một tháng file đơn, một tháng file KOL: không so, vì một bên không gồm đơn hủy", () => {
    const o = book(), k = kol([["an", "1", "1", "40"]]);
    expect([comparable(k, o, true), comparable(o, k, true)]).toEqual([null, null]);
    expect(comparable(o, o, true)).toBe(o);
    expect(affBefore(reportAffMonth(o), reportAffMonth(k))).toBeNull();
    expect(affTotals(reportAffMonth(o))).toMatchObject({ gmv: 2_500_001, void: 1_300_000 });
  });
  test("trang Affiliate của Report Shopee: có tỷ lệ hủy, kênh, từng ngày; không lộ hoa hồng; bản tiếng Anh không lẫn tiếng Việt", () => {
    const m = reportAffMonth(book()), page = () => renderToStaticMarkup(React.createElement(AffiliateSalesPage, { no: "9", title: "Affiliate", platform: "Shopee", m: { ...m, products: [] }, prev: null, camps: null, canManage: false })).replace(/<[^>]+>/g, " ");
    const out = page(); expect(out).toMatch(/Hủy hoặc trả hàng\s+52%/); expect(out).toContain("Facebook"); expect(out).not.toMatch(/hoa hồng|35\.000/i);
    setDisplayLang("en"); try { expect(page()).not.toMatch(/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i); } finally { setDisplayLang("vi"); }
  });
});
