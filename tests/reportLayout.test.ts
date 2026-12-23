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

const { ANALYSIS_PAGES, REPORT_LAYOUT_KEY, brandPages, savedReportLayout } = await import("../src/lib/report/reportLayout");
const { compareCells, compareTable, compareHeadline, changeCellTone, changeText, biggestMove } = await import("../src/lib/report/monthCompare");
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
  test("6 trang khi chỉ live, 8 khi thêm Ads + Affiliate, 10 khi vận hành shop", () => {
    expect(brandPages(SCOPE)).toHaveLength(6);
    expect(brandPages({ ...SCOPE, ads: true, affiliate: true })).toHaveLength(8);
    expect(brandPages({ ads: true, affiliate: true, shopOps: true })).toHaveLength(10);
    expect(brandPages(SCOPE)).not.toContain("channels");
  });
  test("chưa lưu hoặc giá trị lạ ⇒ mẫu đầy đủ; 'analysis' không bao giờ là mẫu gửi brand", () => {
    expect(savedReportLayout(null)).toBe("full");
    expect(savedReportLayout({})).toBe("full");
    expect(savedReportLayout({ [REPORT_LAYOUT_KEY]: { text: "analysis" } })).toBe("full");
    expect(savedReportLayout({ [REPORT_LAYOUT_KEY]: { text: "brand" } })).toBe("brand");
  });
  test("hợp đồng giữ được dịch vụ Vận hành shop và đưa vào phạm vi report", () => {
    const terms = normalizeTerms({ services: ["live_agency", "shop_ops"] });
    expect(terms.services).toContain("shop_ops");
    const period = { id: "p", brandId: "b", platform: "TikTok", kind: "standard", label: "HĐ", startDate: "2026-01-01", terms } as unknown as TermsPeriod;
    expect(reportScopeOf([], "b", "TikTok", [period], "2026-11-30").shopOps).toBe(true);
    expect(reportScopeOf([], "b", "TikTok").shopOps).toBe(false);
  });
});

describe("bảng so tháng", () => {
  const row = (values: (number | null)[]) => ({ key: "k", label: "Chỉ số", values, fmt: String, goodWhenUp: true });
  test("so tháng trước, so trung bình; dưới 2 tháng có số thì không có trung bình", () => {
    const c = compareCells(row([100, 200, 300, 400]));
    expect(c.avg).toBe(200);
    expect(c.vsAvg).toBeCloseTo(100);
    expect(c.vsPrev).toBeCloseTo(33.33, 1);
    expect(compareCells(row([null, null, 300, 400])).avg).toBeNull();
  });
  test("tháng này không có số thì bỏ dòng; dưới 10% thì không tô", () => {
    expect(compareTable([row([1, 2, 3, null])])).toEqual([]);
    expect(changeCellTone(5, true)).toBe("nt");
    expect(changeCellTone(20, false)).toBe("dn");
    expect(compareHeadline(undefined, "T11")).toBeNull();
    expect(changeText(compareCells(row([null, null, 1000, 997])), "prev")).toBe("0%");
    const cells = [row([null, null, 100, 104]), { ...row([null, null, 100, 60]), key: "drop" }, { ...row([null, null, 10, 40]), key: "share", points: true }].map(compareCells);
    expect(biggestMove(cells)?.row.key).toBe("drop");
    expect(biggestMove(cells.slice(0, 1))?.row.key).toBe("k");
    const share = compareCells({ ...row([null, 10, 20, 55]), points: true });
    expect(changeText(share, "prev")).toBe("+35,0 điểm");
    expect(changeText(compareCells(row([null, null, null, 5])), "prev")).toBeNull();
  });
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
    expect(h.bad[2].fix).toContain("60% giờ kế hoạch");
  });
  test("nhiều loại ngày hụt cùng một cách sửa ⇒ một dòng, không lặp lời", () => {
    const days = ["D-Day", "Mid-month", "Daily"].map((label, k) => ({ label, actual: 10e6, target: (k + 5) * 10e6, hoursPct: 100 }));
    const h = autoHighlights({ ...input(), days, channels: [], ads: null, affiliate: null });
    expect(h.bad.filter((b) => b.text.includes("dưới target"))).toHaveLength(1);
    expect(h.bad.find((b) => b.text.includes("dưới target"))!.text).toBe("3 loại ngày dưới target: Daily 14%, Mid-month 17%, D-Day 20%.");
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
    const h = { good: [{ text: "Tốt" }], bad: [{ text: "Xấu", fix: "Sửa", owner: "YFB" }] };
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
// Phễu sản phẩm (24/12): bản chụp cũ không có piece này ⇒ trang Phễu mua hàng ẩn.
const counts = (k: number) => ({ impressions: 1000 * k, clicks: 100 * k, carts: 6 * k, orders: 2 * k, gmv: 1e6 * k });
const FUNNEL = { all: counts(3), content: counts(2), card: counts(1), refunds: 1e5, leaks: [], hidden: [], refundTop: [], clicked: {}, periodStart: "2026-11-01", periodEnd: "2026-11-30", spansBeyondMonth: false };
const tiktokSnap = (withShop: boolean): MonthlyReportSnapshot =>
  ({
    version: 3, brandId: B, month: "2026-11", computedAt: "2026-12-01T00:00:00Z", sessions, planMonthTotals: { [`${B}|2026-11`]: 80e6 }, rates: [],
    pieces: withShop
      ? {
          ...Object.fromEntries(months.map((m, i) => [`shopDays|${m}`, piece({ hasAnyBatch: true, days: ["05", "11", "15", "25", "30"].map((d) => ({ date: `${m}-${d}`, gmv: (i + 1) * 4e6, refunds: 3e5, orders: 20, visitors: 900, liveLinked: 2e6, affiliate: 5e5, video: 3e5, card: 1e6 })) })])),
          "funnel|2026-11": piece(FUNNEL),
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
    for (const id of ["growth", "live", "channels", "customers", "highlights", "answers"]) expect(pagesIn(html)).not.toContain(id);
  });
  test("mẫu gọn, chỉ live: đúng 6 trang, brand không thấy host, nút sửa, nút Excel", () => {
    const html = tiktok({ layout: "brand" });
    noBadText(html);
    expect(new Set(pagesIn(html))).toEqual(new Set(brandPages(SCOPE)));
    expect(html).not.toContain("Host Bí Mật");
    expect(html).not.toContain("Dùng lại bản tự viết");
    expect(html).not.toContain("App tự viết");
    expect(html).not.toContain("Xuất Excel");
    expect(tiktok({ canManage: true, layout: "brand" })).toContain("App tự viết");
  });
  test("vận hành shop: thêm Kênh bán và Khách; tên chương trình được escape; ops được báo trang thiếu số", () => {
    const scope = { ...SCOPE, ads: true, shopOps: true };
    const html = tiktok({ layout: "brand", scope, canManage: true });
    noBadText(html);
    expect(pagesIn(html)).toEqual(expect.arrayContaining(["channels", "customers"]));
    expect(pagesIn(html)).not.toContain("ads");
    expect(html).toContain("Trang ẩn vì tháng này chưa có số liệu: Ads");
    expect(html).toContain("Sale &lt;b&gt;1&lt;/b&gt;");
    expect(tiktok({ layout: "brand", scope })).not.toContain("Trang ẩn");
  });
  test("chưa có file shop: ẩn trang Kênh bán và Khách, vẫn vẽ được", () => {
    const html = tiktok({ layout: "brand", shop: false, scope: { ...SCOPE, shopOps: true } });
    noBadText(html);
    expect(pagesIn(html)).not.toContain("channels");
    expect(pagesIn(html)).not.toContain("customers");
    expect(pagesIn(html)).toContain("growth");
    expect(pagesIn(html)).not.toContain("funnel");
  });
  test("tháng chưa phát hành không lọt vào bảng so tháng của brand", () => {
    const only = sessions.filter((s) => s.date.startsWith("2026-11")) as unknown as LiveSession[];
    const html = tiktok({ layout: "brand", live: only });
    noBadText(html);
    expect(html.split('id="mr-growth"')[1].split("</section>")[0]).not.toMatch(/T10|10\/2026|So tháng trước/);
    expect(html).not.toContain("chưa phát hành");
    expect(tiktok({ layout: "brand", live: only, canManage: true })).toContain("Bản gửi brand không có số so sánh của T8, T9, T10");
  });
  test("phân tích: vai nội bộ thấy đủ câu hỏi; brand truyền nhầm vẫn chỉ ra bản brand", () => {
    const html = tiktok({ canManage: true, layout: "analysis" });
    noBadText(html);
    expect(new Set(pagesIn(html))).toEqual(new Set(ANALYSIS_PAGES));
    expect(html).toContain("GMV đổi do đâu?");
    expect(new Set(pagesIn(tiktok({ layout: "analysis" })))).toEqual(new Set(brandPages(SCOPE)));
  });
  test("bản tiếng Anh của các trang mới không sót tiếng Việt", () => {
    setDisplayLang("en");
    const html = tiktok({ layout: "brand", scope: { ...SCOPE, shopOps: true } });
    for (const id of ["growth", "live", "channels", "customers", "funnel", "highlights"]) {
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
    for (const id of ["live", "customers", "highlights", "answers"]) expect(pagesIn(html)).not.toContain(id);
  });
  test("mẫu gọn, vận hành shop: Khách gồm người mua, khuyến mãi, huỷ; không trang nội bộ", () => {
    const html = shopee({ layout: "brand", scope: { ...SCOPE, affiliate: true, shopOps: true } });
    noBadText(html);
    const ids = pagesIn(html);
    expect(ids).toEqual(expect.arrayContaining(["summary", "channels", "customers", "highlights", "next"]));
    for (const id of ["people", "why", "products", "keymetrics", "nmv", "promo", "answers", "affiliate"]) expect(ids).not.toContain(id);
    expect(html).not.toContain("Xuất Excel");
  });
  test("chỉ live: không có trang cả shop; thiếu hết số thì vẫn vẽ được", () => {
    expect(pagesIn(shopee({ layout: "brand" }))).not.toContain("channels");
    const empty = shopee({ layout: "brand", shop: false, canManage: true });
    noBadText(empty);
    expect(empty).toContain("Trang ẩn vì tháng này chưa có số liệu");
  });
  test("phân tích: chỉ vai nội bộ", () => {
    const html = shopee({ layout: "analysis", canManage: true });
    noBadText(html);
    expect(new Set(pagesIn(html))).toEqual(new Set(ANALYSIS_PAGES.filter((p) => p !== "shop" && p !== "funnel")));
    expect(pagesIn(shopee({ layout: "analysis" }))).not.toContain("answers");
  });
});
