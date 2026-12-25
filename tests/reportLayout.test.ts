// Mẫu report gọn + màn Phân tích (23/12): số trang theo dịch vụ, mặc định không đổi gì, brand không bao giờ thấy phần nội bộ.
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as XLSX from "xlsx";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { LiveSession } from "../src/types";
import type { MonthlyReportSnapshot } from "../src/lib/report/monthlySnapshot";
import type { TermsPeriod } from "../src/lib/commercial/terms";
import type { ReportLayout } from "../src/lib/report/reportLayout";
import type { ShopeeShopKind, ShopeeSheets } from "../src/lib/dataraw/shopeeShop";

vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const { ANALYSIS_PAGES, REPORT_LAYOUT_KEY, BRAND_PAGES, savedReportLayout } = await import("../src/lib/report/reportLayout");
const { compareCells, compareTable } = await import("../src/lib/report/monthCompare");
const { autoHighlights, decodeHighlights, encodeHighlights, FACTOR_FIX, MAX_HIGHLIGHTS } = await import("../src/lib/report/brandHighlights");
const { setDisplayLang } = await import("../src/lib/displayLang");
const { reportScopeOf } = await import("../src/lib/report/reportScope");
const { normalizeTerms } = await import("../src/lib/commercial/terms");
const { MonthlyReportTabs } = await import("../src/components/brand-workspace/MonthlyReportTabs");
const { ShopeeMonthlyReportTabs } = await import("../src/components/brand-workspace/ShopeeMonthlyReportTabs");
const { buildShopeeSnapshot } = await import("../src/lib/report/shopeeSnapshot");
const S = await import("../src/lib/dataraw/shopeeShop");
const R = await import("../src/lib/report/shopeeShopReport");
const { ToastProvider } = await import("../src/hooks/useToast");

afterEach(() => setDisplayLang("vi"));

const SCOPE = { ads: false, affiliate: false, inhouseLive: false, shopOps: false };
const pagesIn = (html: string) => [...html.matchAll(/<section id="mr-([a-z]+)"/g)].map((m) => m[1]);
const noBadText = (html: string) => expect(html).not.toMatch(/NaN|undefined|Infinity|\[object/);

describe("mẫu report", () => {
  test("năm trang cố định, theo đúng thứ tự kể chuyện", () => {
    expect(BRAND_PAGES).toEqual(["result", "reasons", "sources", "items", "plan"]);
  });
  test("mọi report gửi brand là bản 5 trang; chỉ report đã phát hành trước T12/2026 giữ bản đủ trang", () => {
    expect(savedReportLayout(null, "2026-11", true)).toBe("full");
    expect(savedReportLayout(null, "2026-11", false)).toBe("brand");
    expect(savedReportLayout({}, "2026-12", true)).toBe("brand");
    expect(savedReportLayout({ [REPORT_LAYOUT_KEY]: { text: "brand" } }, "2026-11", true)).toBe("brand");
    // Report cũ thu hồi về nháp: app đã ghi "full" nên vẫn là bản brand từng đọc.
    expect(savedReportLayout({ [REPORT_LAYOUT_KEY]: { text: "full" } }, "2026-11", false)).toBe("full");
    // "analysis" không bao giờ là bản gửi brand.
    expect(savedReportLayout({ [REPORT_LAYOUT_KEY]: { text: "analysis" } }, "2026-11", true)).toBe("full");
  });
  test("hợp đồng giữ được dịch vụ Vận hành shop và đưa vào phạm vi report", () => {
    const terms = normalizeTerms({ services: ["live_agency", "shop_ops"] });
    expect(terms.services).toContain("shop_ops");
    const period = { id: "p", brandId: "b", platform: "TikTok", kind: "standard", label: "HĐ", startDate: "2026-01-01", terms } as unknown as TermsPeriod;
    expect(reportScopeOf([], "b", "TikTok", [period], "2026-11-30").shopOps).toBe(true);
    expect(reportScopeOf([], "b", "TikTok").shopOps).toBe(false);
  });
});

test("so tháng: so với tháng liền trước; tháng này không có số thì bỏ dòng", () => {
  const row = (values: (number | null)[]) => ({ key: "k", label: "Chỉ số", values, fmt: String });
  expect(compareCells(row([100, 200, 300, 400])).vsPrev).toBeCloseTo(33.33, 1);
  expect(compareCells(row([300, null, 400])).vsPrev).toBeNull();
  expect(compareTable([row([1, 2, 3, null])])).toEqual([]);
});

describe("Nổi bật và vấn đề", () => {
  // Hàm chứ không phải hằng: câu khắc phục đổi theo ngôn ngữ đang hiện.
  const input = () => ({
    gphLabel: "GMV/h", prevLabel: "T10",
    days: [
      { label: "D-Day", actual: 150e6, target: 100e6, hoursPct: 100 },
      { label: "Mid-month", actual: 40e6, target: 100e6, hoursPct: 60 },
      { label: "Pay Day", actual: 50e6, target: 100e6, hoursPct: 100 },
      { label: "Daily", actual: 95e6, target: 100e6, hoursPct: 100 }
    ],
    liveGmv: { label: "LIVE GMV", cur: 100e6, prev: 98e6 },
    gmvPerHour: { cur: 1e6, prev: 2e6, hours: 100 },
    factors: [{ label: "CTOR", change: -30, fix: FACTOR_FIX.close }, { label: "AOV", change: -5, fix: FACTOR_FIX.basket }],
    channels: [{ label: "Product card", cur: 10e6, prev: 90e6, owned: false }, { label: "Video", cur: 20e6, prev: 10e6, owned: true }],
    ads: { roi: 4, prevRoi: 8, cost: 1e6 },
    affiliate: { gmv: 1e6, target: 2e6 }
  });
  test("tối đa 3 mỗi bên, xếp theo tiền, 90–100% target không báo là vấn đề", () => {
    const h = autoHighlights(input());
    expect(h.good.length).toBeLessThanOrEqual(MAX_HIGHLIGHTS);
    expect(h.bad).toHaveLength(MAX_HIGHLIGHTS);
    expect(h.bad[0].text).toContain("GMV/h");
    expect(h.bad[1]).toMatchObject({ owner: "Brand" });
    expect(h.bad[2].fix).toContain("so với kế hoạch: Mid-month 60%");
  });
  test("nhiều loại ngày hụt cùng một cách sửa ⇒ một dòng, không lặp lời", () => {
    const days = ["D-Day", "Mid-month", "Daily"].map((label, k) => ({ label, actual: 10e6, target: (k + 5) * 10e6, hoursPct: 100 }));
    const h = autoHighlights({ ...input(), days, gmvPerHour: { cur: 2e6, prev: 2e6, hours: 100 }, channels: [], ads: null, affiliate: null });
    expect(h.bad.filter((b) => b.text.includes("dưới target"))).toHaveLength(1);
    expect(h.bad.find((b) => b.text.includes("dưới target"))!.text).toBe("3 loại ngày dưới target: Daily 14%, Mid-month 17%, D-Day 20%.");
  });
  test("thiếu giờ và bán chậm là hai việc: tiền tách theo số giờ đã live, việc của lý do lớn nhất không bị bỏ sót", () => {
    const days = [{ label: "Daily", actual: 230e6, target: 370e6, hoursPct: 80 }, { label: "Pay Day", actual: 11e6, target: 130e6, hoursPct: 70 }];
    const only = { ...input(), days, channels: [], ads: null, affiliate: null };
    const down = autoHighlights({ ...only, gmvPerHour: { cur: 2.8e6, prev: 3.4e6, hours: 130 } });
    expect(down.bad).toHaveLength(2);
    // Hụt vì thiếu giờ: 74M + 39M; hụt vì mỗi giờ bán ít: 66M + 80M.
    expect(down.bad[0].text).toContain("CTOR");
    expect(down.bad[1].fix).toBe("Chốt đủ phiên và host trước 10 ngày. Giờ đã live so với kế hoạch: Daily 80%, Pay Day 70%.");
    const flat = autoHighlights({ ...only, gmvPerHour: { cur: 2.8e6, prev: 2.8e6, hours: 130 } });
    expect(flat.bad[0].text).toBe("Tính riêng số giờ đã live vẫn dưới target: Daily 78%, Pay Day 12%.");
  });
  test("mọi chỉ số đều tăng mà vẫn hụt target: nói khung giờ cần dời và mức cần bán mỗi giờ", () => {
    const days = [{ label: "Daily", actual: 250e6, target: 500e6, hoursPct: 100, hours: 100 }];
    const slots = [{ label: "sáng", n: 12, index: 0.6 }, { label: "tối", n: 20, index: 1.2 }, { label: "chiều", n: 2, index: 0.1 }];
    const base = { ...input(), days, factors: [], channels: [], ads: null, affiliate: null, gmvPerHour: { cur: 2.5e6, prev: 2e6, hours: 100 } };
    expect(autoHighlights({ ...base, slots }).bad).toEqual([
      expect.objectContaining({ fix: "Dời bớt phiên sáng sang tối: so với cùng loại ngày, đạt 60% và 120% mức trung bình.", goal: "Daily: GMV/h từ 2,5M lên 5M" })
    ]);
    // Khung giờ không lệch hẳn ⇒ không khuyên dời.
    expect(autoHighlights({ ...base, slots: slots.map((s) => ({ ...s, index: 1 })) }).bad[0].fix).toContain("Daily: hụt nhiều nhất");
  });
  test("doanh thu live tăng từ 10% là một điểm tốt; giảm thì không nhắc lại (đã nằm ở target và GMV/giờ)", () => {
    const up = autoHighlights({ ...input(), liveGmv: { label: "LIVE GMV", cur: 200e6, prev: 100e6 } });
    expect(up.good[0].text).toBe("LIVE GMV 200M, +100% so với T10.");
    expect(JSON.stringify(autoHighlights({ ...input(), liveGmv: { label: "LIVE GMV", cur: 50e6, prev: 100e6 } }))).not.toContain("LIVE GMV");
  });
  test("ngày đạt 90–100% target không nằm trong danh sách", () => {
    const h = autoHighlights(input());
    expect(JSON.stringify(h)).not.toContain("Daily");
  });
  test("cách khắc phục không khuyến nghị khuyến mãi, cả tiếng Anh", () => {
    for (const lang of ["vi", "en"] as const) {
      setDisplayLang(lang);
      const text = JSON.stringify([autoHighlights(input()), { ...FACTOR_FIX }]);
      expect(text).not.toMatch(/voucher|combo|khuyến mãi|giảm giá|discount|promotion/i);
      if (lang === "en") expect(text).not.toMatch(/[ăâđêôơư]/i);
    }
  });
  test("bản sửa tay lưu rồi đọc lại đúng; trống hoặc hỏng ⇒ dùng bản tự sinh", () => {
    const h = { good: [{ text: "Tốt" }], bad: [{ text: "Xấu", fix: "Sửa", owner: "YFB", goal: "CTOR 2%" }] };
    expect(decodeHighlights(encodeHighlights(h))).toEqual(h);
    expect(encodeHighlights({ good: [{ text: " " }], bad: [] })).toBeNull();
    for (const bad of [null, "", "{", "null", "[]", '{"good":3}']) expect(decodeHighlights(bad)).toBeNull();
  });
});

// ---------- TikTok: bản chụp tự dựng, 4 tháng ----------
const B = "b1";
const months = ["2026-08", "2026-09", "2026-10", "2026-11"];
const ca = (m: string, d: string, gmv: number) => ({
  id: `${m}-${d}`, title: "x", brandId: B, brandName: "Brand", monthPublished: true, hostId: "h1", hostName: "Host Bí Mật", platform: "TikTok",
  date: `${m}-${d}`, startTime: "09:00", endTime: "12:00", status: "Completed", targetGmv: 5e6, actualGmv: gmv, totalOrders: 10, totalViews: 1000,
  liveDurationMinutes: 180, attributedSkuOrders: 10, attributedItemsSold: 12, impressions: 5000, productImpressions: 2000, productClicks: 300, dataSource: "tiktok_reconciled"
});
const sessions = months.flatMap((m, i) => ["05", "11", "15", "25"].map((d) => ca(m, d, (i + 1) * 2e6)));
const piece = (data: unknown) => ({ stamp: "s", data });
const counts = (k: number) => ({ impressions: 1000 * k, clicks: 100 * k, carts: 6 * k, orders: 2 * k, gmv: 1e6 * k });
const verdict = (name: string, conv: number, peerConv: number) => ({ sku: { name, clicks: 5000, orders: conv * 50, gmv: 1e6, price: 5e5, carts: 100, refunds: 0, impressions: 90000 }, conv, peerConv, gapOrders: 30, gapGmv: 15e6 });
const PERIOD = { periodStart: "2026-11-01", periodEnd: "2026-11-30", spansBeyondMonth: false };
const FUNNEL = { all: counts(3), content: counts(2), card: { ...counts(1), orders: 1 }, refunds: 1e5, leaks: [verdict("Leaky <i>shoe</i>", 0.5, 2)], hidden: [verdict("Hidden bag", 6, 2)], refundTop: [{ sku: { ...verdict("Refund cap", 1, 1).sku, refunds: 9e5 }, rate: 60 }], clicked: {}, ...PERIOD };
const rank = (m: string, a: number, b: number) => ({ hasAnyBatch: true, periodStart: `${m}-01`, periodEnd: m === "2026-10" ? "2026-10-30" : "2026-11-30", spansBeyondMonth: false, sellingSkus: 2, items: [["Shoe A", a], ["Shoe B", b]].map(([name, gmv], i) => ({ name, gmv, gmvLive: 0, rank: i + 1, itemsSold: 10, orders: 10, impressions: 9000, clicks: 400, shopShare: 50 })) });
const VIDEO = { videos: 20, selling: 5, views: 9e4, clicks: 1000, orders: 20, gmv: 8e6, toLive: 0, top3Share: 70, top: [{ title: "Video <u>one</u>", creator: "abc", postedAt: "2026-11-02", views: 5000, clicks: 300, orders: 9, gmv: 4e6 }], stuck: [{ title: "Stuck clip", creator: "xyz", postedAt: "2026-11-03", views: 9000, clicks: 400, orders: 0, gmv: 0 }], ...PERIOD };
const CREATORS = { creators: 12, selling: 4, gmv: 9e6, live: 2e6, video: 6e6, card: 1e6, orders: 10, refunds: 0, top3Share: 80, top: [{ name: "creator.a", gmv: 5e6, live: 1e6, video: 4e6, card: 0, orders: 5, refunds: 0 }], ...PERIOD };
const card = (m: string, buyers: number) => ({ days: [{ date: `${m}-01`, viewers: 1000, clickers: 100, cartUsers: 20, buyers, orders: buyers, gmv: 1e6 }], periodStart: `${m}-01`, periodEnd: `${m}-30`, spansBeyondMonth: false });
const tiktokSnap = (withShop: boolean): MonthlyReportSnapshot =>
  ({
    version: 3, brandId: B, month: "2026-11", computedAt: "2026-12-01T00:00:00Z", sessions, planMonthTotals: { [`${B}|2026-11`]: 80e6 }, rates: [],
    pieces: withShop
      ? {
          ...Object.fromEntries(months.map((m, i) => [`shopDays|${m}`, piece({ hasAnyBatch: true, days: ["05", "11", "15", "25", "30"].map((d) => ({ date: `${m}-${d}`, gmv: (i + 1) * 4e6, refunds: 3e5, orders: 20, visitors: 900, liveLinked: 2e6, affiliate: 5e5, video: 3e5, card: 1e6 })) })])),
          "funnel|2026-11": piece(FUNNEL),
          "skuRank|2026-10": piece(rank("2026-10", 30e6, 10e6)),
          "skuRank|2026-11": piece(rank("2026-11", 9e6, 22e6)),
          "video|2026-11": piece(VIDEO),
          "creators|2026-11": piece(CREATORS),
          "cardTraffic|2026-10": piece(card("2026-10", 10)),
          "cardTraffic|2026-11": piece(card("2026-11", 4)),
          "topPromo|2026-11": piece({ hasAnyBatch: true, excludedMultiMonth: 0, items: [{ name: "Sale <b>1</b>", status: "", period: "", gmv: 9e6, orders: 9, aov: 1e6, itemsSold: 9, discount: 1e6, type: "fix price", discountRate: 10 }] })
        }
      : {},
    coverage: { sessionsThrough: "2026-11-25", datarawThrough: { shop_analytics: "2026-11-30" } }
  }) as unknown as MonthlyReportSnapshot;
const tiktok = (o: { layout?: ReportLayout; canManage?: boolean; scope?: typeof SCOPE; shop?: boolean; live?: LiveSession[] }) =>
  renderToStaticMarkup(
    React.createElement(ToastProvider, null, React.createElement(MonthlyReportTabs, {
      brandId: B, brandName: "Brand", month: "2026-11", snapshot: tiktokSnap(o.shop ?? true), liveSessions: o.live ?? (sessions as unknown as LiveSession[]),
      canManage: o.canManage ?? false, scope: o.scope ?? SCOPE, layout: o.layout, showAll: true
    }))
  );

describe("report TikTok", () => {
  test("không truyền mẫu = mẫu đầy đủ như cũ, không có trang mới", () => {
    const html = tiktok({ canManage: true });
    expect(html).toBe(tiktok({ canManage: true, layout: "full" }));
    expect(pagesIn(html)).toEqual(expect.arrayContaining(["summary", "keymetrics", "shop", "why", "people", "next"]));
    for (const id of [...BRAND_PAGES, "answers"]) expect(pagesIn(html)).not.toContain(id);
  });
  test("mẫu câu chuyện: đúng 5 trang theo thứ tự, brand không thấy host, nút sửa, nút Excel", () => {
    const html = tiktok({ layout: "brand" });
    noBadText(html);
    expect(pagesIn(html)).toEqual(BRAND_PAGES);
    expect(html).not.toContain("Host Bí Mật");
    expect(html).not.toContain("Dùng lại bản tự viết");
    expect(html).not.toContain("App tự viết");
    expect(html).not.toContain("Xuất Excel");
    expect(tiktok({ canManage: true, layout: "brand" })).toContain("App tự viết");
  });
  test("số của ba file mới lên đúng trang, tên được escape", () => {
    const html = tiktok({ layout: "brand" });
    const page = (id: string) => html.split(`id="mr-${id}"`)[1].split("</section>")[0];
    expect(page("reasons")).toContain("Lượt khách vào shop");
    expect(page("sources")).toContain("Video &lt;u&gt;one&lt;/u&gt;");
    expect(page("sources")).toContain("Stuck clip");
    expect(page("sources")).toContain("creator.a");
    expect(page("sources")).toContain("thêm giỏ rồi mua, −60%");
    expect(page("items")).toContain("Leaky &lt;i&gt;shoe&lt;/i&gt;");
    expect(page("items")).toContain("Hidden bag");
    expect(page("items")).toContain("Shoe A");
    expect(html).not.toMatch(/<[iub]>(shoe|one|1)/);
  });
  test("brand không thấy tiền hụt, hoàn tiền từng mã; phân tích nội bộ thấy", () => {
    const brand = tiktok({ layout: "brand" });
    expect(brand).not.toMatch(/hụt khoảng|bị hoàn tiền|Refund cap/);
    const inside = tiktok({ layout: "analysis", canManage: true });
    expect(inside).toMatch(/hụt khoảng/);
    expect(inside).toContain("Refund cap");
  });
  test("khuyến mãi chỉ hiện khi YFB vận hành shop, tên được escape", () => {
    const html = tiktok({ layout: "brand", scope: { ...SCOPE, shopOps: true } });
    noBadText(html);
    expect(html).toContain("Sale &lt;b&gt;1&lt;/b&gt;");
    expect(tiktok({ layout: "brand" })).not.toContain("Sale &lt;b&gt;");
  });
  test("chưa có file nào của shop: ẩn trang Kênh và Sản phẩm, trang Vì sao còn phần livestream; ops được báo", () => {
    const html = tiktok({ layout: "brand", shop: false });
    noBadText(html);
    expect(pagesIn(html)).toEqual(["result", "reasons", "plan"]);
    expect(html).not.toContain("Trang ẩn");
    expect(tiktok({ layout: "brand", shop: false, canManage: true })).toContain("Trang ẩn vì tháng này chưa có số liệu: Do kênh nào, Do sản phẩm nào");
  });
  test("tháng chưa phát hành không lọt vào số so sánh của brand", () => {
    const only = sessions.filter((s) => s.date.startsWith("2026-11")) as unknown as LiveSession[];
    const html = tiktok({ layout: "brand", live: only });
    noBadText(html);
    expect(html).not.toMatch(/T10|10\/2026/);
    expect(html).not.toContain("chưa phát hành");
    expect(tiktok({ layout: "brand", live: only, canManage: true })).toContain("Bản gửi brand không có số so sánh của T8, T9, T10");
  });
  test("phân tích: vai nội bộ thấy đủ câu hỏi; brand truyền nhầm vẫn chỉ ra bản brand", () => {
    const html = tiktok({ canManage: true, layout: "analysis" });
    noBadText(html);
    expect(new Set(pagesIn(html))).toEqual(new Set(ANALYSIS_PAGES));
    expect(html).toContain("GMV đổi do đâu?");
    expect(new Set(pagesIn(tiktok({ layout: "analysis" })))).toEqual(new Set(BRAND_PAGES));
  });
  test("bản tiếng Anh của các trang mới không sót tiếng Việt", () => {
    setDisplayLang("en");
    const html = tiktok({ layout: "brand", scope: { ...SCOPE, shopOps: true } });
    for (const id of BRAND_PAGES) {
      const text = html.split(`id="mr-${id}"`)[1].split("</section>")[0].replace(/<[^>]+>/g, " ");
      expect(text.match(/\S*[ăâđêôơưạảấầẩậắằặẻẽẹếềểệỉịọỏốồổộớờởợụủứừửựỳỹỷ]\S*/gi) ?? [], id).toEqual([]);
    }
  });
});

// ---------- Shopee: 5 file cả shop mẫu ----------
const dir = new URL("./fixtures/shopee-shop/", import.meta.url);
const FILES: Partial<Record<ShopeeShopKind, string>> = {
  shopee_shop_stats: "franklin-t10-shop-stats.xlsx",
  shopee_voucher: "franklin-t10-voucher.xlsx",
  shopee_discount: "franklin-t10-discount.xlsx",
  shopee_composition: "franklin-t10-composition.xlsx",
  shopee_shop_products: "producttraffic_Product_Card.20261001_20261030.xlsx"
};
const sheetsOf = (f: string): ShopeeSheets => {
  const wb = XLSX.read(readFileSync(new URL(f, dir)), { type: "buffer" });
  return Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: null })]));
};
const shop = R.buildShopeeShopSnapshot(
  Object.fromEntries((Object.keys(FILES) as ShopeeShopKind[]).map((k) => [k, S.parseShopeeShopSheets(sheetsOf(FILES[k]!), k, FILES[k]).rows])),
  { start: "2026-10-01", end: "2026-10-30" }
)!;
const shopee = (o: { layout?: ReportLayout; canManage?: boolean; scope?: typeof SCOPE; shop?: boolean }) =>
  renderToStaticMarkup(
    React.createElement(ToastProvider, null, React.createElement(ShopeeMonthlyReportTabs, {
      brandId: B, brandName: "Brand", month: "2026-10",
      snapshot: buildShopeeSnapshot({
        brandId: B, month: "2026-10", sessions: [], streams: [], days: [], products: [], overview: null,
        files: { live: false, daily: false, products: false, overview: false }, prev: null, stamps: [], shop: o.shop === false ? null : shop, shopPrev: null
      }),
      report: null, canManage: o.canManage ?? false, onReportChange: () => {}, liveSessions: [], scope: o.scope ?? SCOPE, layout: o.layout, showAll: true
    }))
  );

describe("report Shopee", () => {
  test("không truyền mẫu = mẫu đầy đủ như cũ", () => {
    const html = shopee({ canManage: true });
    expect(html).toBe(shopee({ canManage: true, layout: "full" }));
    expect(pagesIn(html)).toEqual(expect.arrayContaining(["summary", "growth", "channels", "promo", "keymetrics", "why", "people", "next"]));
    for (const id of [...BRAND_PAGES, "answers"]) expect(pagesIn(html)).not.toContain(id);
  });
  test("mẫu câu chuyện: chỉ có năm trang, có kết quả và sản phẩm; không trang nội bộ, không Excel", () => {
    const html = shopee({ layout: "brand", scope: { ...SCOPE, affiliate: true, shopOps: true } });
    noBadText(html);
    expect(BRAND_PAGES).toEqual(expect.arrayContaining(pagesIn(html)));
    expect(pagesIn(html)).toEqual(expect.arrayContaining(["result", "sources", "plan"]));
    expect(html).not.toContain("Xuất Excel");
  });
  test("thiếu hết số thì vẫn vẽ được và báo ops trang nào ẩn", () => {
    const empty = shopee({ layout: "brand", shop: false, canManage: true });
    noBadText(empty);
    expect(empty).toContain("Trang ẩn vì tháng này chưa có số liệu");
  });
  test("phân tích: chỉ vai nội bộ", () => {
    const html = shopee({ layout: "analysis", canManage: true });
    noBadText(html);
    expect(ANALYSIS_PAGES.filter((p) => p !== "shop")).toEqual(expect.arrayContaining(pagesIn(html)));
    expect(pagesIn(html)).toContain("answers");
    expect(pagesIn(shopee({ layout: "analysis" }))).not.toContain("answers");
  });
});
