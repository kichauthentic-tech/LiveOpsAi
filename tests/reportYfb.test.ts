import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { AffiliateSales, AffiliateSalesPage, affHeadline } from "../src/components/brand-workspace/report/AffiliateSales";
import { bookFromOrders, type AffLine } from "../src/lib/affiliate/affiliateBook";
import { reportAffMonth } from "../src/lib/affiliate/reportAffiliate";
import { marksSig, reportAffYfb, yfbChanged } from "../src/lib/affiliate/reportYfb";
import type { AffMark } from "../src/lib/affiliate/yfbMarks";
import { controlBasis, controlNote } from "../src/lib/report/pageInsights";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const line = (who: string, gmv: number, st: AffLine["st"] = "settled"): AffLine => ({ d: "2026-12-03", who, pid: "p", product: "Nước", ch: "video", st, n: 1, items: 1, gmv, est: 0, act: 0 }) as AffLine;
const book = bookFromOrders([line("anle", 6_000_000), line("binh", 3_000_000), line("binh", 1_000_000, "void")], "2026-12-01", "2026-12-25");
const m = reportAffMonth(book), mark = (key: string, yfb = true): AffMark => ({ kind: "creator", key, yfb });
const html = (props: object, platform: "TikTok" | "Shopee" = "TikTok") => renderToStaticMarkup(React.createElement(AffiliateSales, { m, prev: null, platform, camps: null, ...props } as never));

describe("phần YFB lưu vào bản chụp", () => {
  test("hai phần cộng đúng cả shop, không mang tên creator", () => {
    const y = reportAffYfb([mark("anle")], book, 0);
    expect(y.parts).toEqual({ yfb: { gmv: 6_000_000, void: 0, orders: 1, sellers: 1 }, rest: { gmv: 4_000_000, void: 1_000_000, orders: 2, sellers: 1 } });
    expect(y.booked).toBe(true);
    expect(JSON.stringify(y)).not.toContain("anle");
  });
  test("chưa đánh dấu ai, hoặc chỉ đánh dấu Không phải ⇒ chưa book; có phiên creator trong app ⇒ có book", () => {
    expect(reportAffYfb([mark("anle", false)], book, 0)).toEqual({ booked: false, parts: null, sig: "" });
    expect(reportAffYfb([], book, 3).booked).toBe(true);
  });
  test("báo có thay đổi: nháp cũ thì có, report đã phát hành từ trước thì chỉ khi có người được đánh dấu", () => {
    const none = reportAffYfb([], book, 0), sig = marksSig([mark("anle")]);
    expect([yfbChanged(undefined, "", false), yfbChanged(undefined, "", true), yfbChanged(undefined, sig, true)]).toEqual([true, false, true]);
    expect([yfbChanged(none, "", false), yfbChanged(none, sig, true)]).toEqual([false, true]);
    expect(marksSig([mark("b"), mark("a")])).toBe(marksSig([mark("a"), mark("b")]));
  });
});

describe("trang Affiliate", () => {
  test("tiêu đề nói là của cả shop, hai sàn", () => {
    expect(affHeadline(m, "TikTok")).toMatch(/^Affiliate toàn shop đạt .+, riêng anle chiếm 60%$/);
    expect(affHeadline(m, "Shopee")).toMatch(/^Affiliate toàn shop đạt/);
  });
  test("tháng không book ai: nói rõ do shop tự có; lời nhắc OPS không vào bản gửi brand", () => {
    const none = reportAffYfb([], book, 0);
    expect(html({ yfb: none })).toContain("Các creator này đến từ shop; tháng 12 YFB chưa book creator nào.");
    expect(html({ yfb: none })).not.toContain("Chỉ OPS thấy");
    expect(html({ yfb: none, canManage: true })).toMatch(/data-export-hide[^>]*>Chỉ OPS thấy/);
    expect(html({ yfb: none }, "Shopee")).toContain("Các KOL này đến từ shop; tháng 12 YFB chưa book KOL nào.");
    expect(renderToStaticMarkup(React.createElement(AffiliateSalesPage, { no: "9", title: "Affiliate", platform: "Shopee", m, prev: null, camps: null, canManage: false, yfb: none }))).toContain("YFB chưa book KOL nào");
  });
  test("bản chụp cũ, hoặc có phiên creator trong app: không ghi là chưa book", () => {
    expect(html({})).not.toContain("YFB");
    expect(html({ yfb: reportAffYfb([], book, 0), booked: true })).not.toContain("YFB");
  });
  test("có creator YFB: bảng so với toàn shop; có đánh dấu mà chưa ra đơn thì nói vậy", () => {
    const got = html({ yfb: reportAffYfb([mark("anle")], book, 0) });
    expect(got).toContain("YFB campaign so với toàn shop");
    expect(got).toContain("60%");
    expect(html({ yfb: reportAffYfb([mark("vang")], book, 0) })).toContain("Creator do YFB book chưa có đơn trong kỳ này.");
  });
});

test("trang Toàn shop chỉ kể việc YFB có làm trong tháng", () => {
  expect(controlNote({ ads: true, creators: false })).toContain("có chạy Ads cho Product, Creator.");
  for (const s of [controlNote({ ads: true, creators: false }), controlBasis({ ads: true, creators: false }), controlNote({ ads: false, creators: false }), controlBasis({ ads: false, creators: false })]) expect(s).not.toMatch(/đặt lịch creator|tác động Affiliate/);
  expect(controlNote()).toContain("có đặt lịch creator và chạy Ads cho Product, Creator.");
});
