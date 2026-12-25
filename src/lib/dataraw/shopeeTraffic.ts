import { shopeeDate, shopeeDurationSec, shopeeNum as n } from "./shopeeFiles";
import type { ShopeeSheets, ShopeeShopKind } from "./shopeeShop";

// Bốn file Shopee nhận thêm từ 24/12 (0263): khách vào shop, phễu xem → giỏ → đặt, từng sản phẩm, Flash Sale của shop. Trước đó ops vẫn tải
// về máy nhưng app không nhận. Bốn file này chỉ có tên cột tiếng Anh ở mọi mẫu đã gặp ⇒ đọc TRƯỚC khi dịch sang tiếng Việt.

type Row = Record<string, unknown>;
export type ShopeeTrafficKind = Extract<ShopeeShopKind, "shopee_traffic" | "shopee_product_overview" | "shopee_product_detail" | "shopee_flash_sale">;

const cell = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const head = (rows: unknown[][] | undefined, i = 0) => (rows?.[i] ?? []).map(cell);

/** Nhận loại theo tên sheet + tên cột; null = không phải bốn file này. */
export function detectShopeeTrafficKind(sheets: ShopeeSheets): ShopeeTrafficKind | null {
  if (sheets["Top Performing Products"] && head(sheets["Top Performing Products"]).includes("Product Visitors (Visit)")) return "shopee_product_detail";
  if (sheets.All && head(sheets.All).includes("New Visitors") && head(sheets.All).includes("Bounce Rate")) return "shopee_traffic";
  if (sheets.overview && head(sheets.overview).includes("Product Visitors (Add to Cart)")) return "shopee_product_overview";
  if (sheets["Metrics Trends"] && head(sheets["Key Metrics"])[0] === "Date Period" && head(sheets["Key Metrics"]).some((h) => h.startsWith("Click-Through Rate"))) return "shopee_flash_sale";
  return null;
}

/** Tên cột → vị trí, bỏ đơn vị tiền ở cuối ("(VND)", "(₫)"). */
const index = (header: unknown[]) => {
  const out = new Map<string, number>();
  header.forEach((h, i) => {
    const k = cell(h).replace(/\s*\((?:VND|₫)\)\s*$/i, "");
    if (k && !out.has(k)) out.set(k, i);
  });
  return (r: unknown[], name: string) => {
    const i = out.get(name);
    return i === undefined ? undefined : r[i];
  };
};

const RANGE = /^(\d{2}-\d{2}-\d{4})\s*-\s*(\d{2}-\d{2}-\d{4})$/;
const isDay = (v: unknown) => /^\d{2}-\d{2}-\d{4}$/.test(cell(v));

type Parsed = { rows: Row[]; period: { start: string; end: string } | null };
const rangeOf = (v: unknown) => {
  const m = cell(v).match(RANGE);
  const [a, b] = m ? [shopeeDate(m[1]), shopeeDate(m[2])] : [null, null];
  return a && b ? { start: a, end: b } : null;
};
const daysPeriod = (rows: Row[]) => {
  const ds = rows.filter((r) => r.t === "day").map((r) => String(r.date)).sort();
  return ds.length ? { start: ds[0], end: ds[ds.length - 1] } : null;
};

function parseTraffic(sheets: ShopeeSheets): Parsed {
  const sh = sheets.All, at = index(sh[0]);
  const row = (r: unknown[]): Row => ({
    pageViews: n(at(r, "Page Views")), visitors: n(at(r, "Visitors")), newVisitors: n(at(r, "New Visitors")), oldVisitors: n(at(r, "Existing Visitors")),
    bounceRate: n(at(r, "Bounce Rate")), seconds: shopeeDurationSec(at(r, "Avg. Time Spent")), newFollowers: n(at(r, "New Followers"))
  });
  const total = sh.find((r) => RANGE.test(cell(r?.[0])));
  const rows: Row[] = total ? [{ t: "total", ...row(total) }] : [];
  for (const r of sh) if (isDay(r?.[0])) rows.push({ t: "day", date: shopeeDate(r[0]), ...row(r) });
  return { rows, period: rangeOf(total?.[0]) ?? daysPeriod(rows) };
}

function parseOverview(sheets: ShopeeSheets): Parsed {
  const sh = sheets.overview, at = index(sh[0]);
  const rows: Row[] = sh.filter((r) => isDay(r?.[0])).map((r) => ({
    t: "day", date: shopeeDate(r[0]),
    visitors: n(at(r, "Product Visitors (Visit)")), views: n(at(r, "Product Page Views")), bounce: n(at(r, "Product Bounce Visitors")), searchClicks: n(at(r, "Search Clicks")), likes: n(at(r, "Likes")),
    cartVisitors: n(at(r, "Product Visitors (Add to Cart)")), buyers: n(at(r, "Buyers (Placed Order)")), buyersConfirmed: n(at(r, "Buyers (Confirmed Order)")), sales: n(at(r, "Sales (Placed Order)"))
  }));
  return { rows, period: daysPeriod(rows) };
}

function parseDetail(sheets: ShopeeSheets): Parsed {
  const sh = sheets["Top Performing Products"], at = index(sh[0]);
  const rows: Row[] = [];
  for (const r of sh.slice(1)) {
    // Mỗi sản phẩm có một dòng tổng (Variation ID = "-") rồi các dòng phân loại; chỉ giữ dòng tổng.
    if (!cell(r?.[0]) || cell(at(r, "Variation ID")) !== "-") continue;
    rows.push({
      t: "product", id: cell(r[0]), name: cell(at(r, "Product")), status: cell(at(r, "Current Item Status")),
      sales: n(at(r, "Sales (Placed Order)")), confirmed: n(at(r, "Sales (Confirmed Order)")), impressions: n(at(r, "Product Impression")), clicks: n(at(r, "Product Clicks")),
      orders: n(at(r, "Placed Order")), units: n(at(r, "Units (Placed Order)")), buyers: n(at(r, "Buyers (Placed Order)")),
      visitors: n(at(r, "Product Visitors (Visit)")), bounce: n(at(r, "Product Bounce Visitors")), searchClicks: n(at(r, "Search Clicks")), cartVisitors: n(at(r, "Product Visitors (Add to Cart)")),
      repeatRate: n(at(r, "Repeat Order Rate (Placed Order)"))
    });
  }
  const price = sheets["Uncompetitive price"];
  if (price) {
    const pt = index(price[0]);
    for (const r of price.slice(1)) {
      if (!cell(r?.[0])) continue;
      rows.push({ t: "priceAlert", id: cell(r[0]), name: cell(pt(r, "Product")), price: n(pt(r, "Current Price")), variations: n(pt(r, "Uncompetitive Variations")), visitors: n(pt(r, "Product Visitors (Visit)")), buyers: n(pt(r, "Buyers (Placed Order)")), sales: n(pt(r, "Sales (Placed Order)")) });
    }
  }
  return { rows, period: null };
}

function parseFlash(sheets: ShopeeSheets): Parsed {
  const read = (sh: unknown[][], t: string): Row[] => {
    const at = index(sh[0]);
    return sh.slice(1).filter((r) => cell(r?.[0])).map((r) => ({
      t, ...(t === "day" ? { date: shopeeDate(r[0]) } : {}),
      sales: n(at(r, "Sales (Placed Order)")), confirmed: n(at(r, "Sales (Confirmed Order)")), orders: n(at(r, "Orders (Placed Order)")), buyers: n(at(r, "Buyers (Placed Order)")), impressions: n(at(r, "Product Impression")), clicks: n(at(r, "Product Clicks"))
    }));
  };
  const rows = [...read(sheets["Key Metrics"], "total").slice(0, 1), ...read(sheets["Metrics Trends"], "day").filter((r) => r.date)];
  return { rows, period: rangeOf(sheets["Key Metrics"][1]?.[0]) ?? daysPeriod(rows) };
}

/** Kỳ của file sản phẩm chỉ nằm ở tên file ⇒ trả null, nơi gọi tự lấy từ tên. */
export function parseShopeeTraffic(sheets: ShopeeSheets, kind: ShopeeTrafficKind): Parsed {
  switch (kind) {
    case "shopee_traffic": return parseTraffic(sheets);
    case "shopee_product_overview": return parseOverview(sheets);
    case "shopee_product_detail": return parseDetail(sheets);
    case "shopee_flash_sale": return parseFlash(sheets);
  }
}
