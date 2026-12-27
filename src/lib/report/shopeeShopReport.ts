import { SHOPEE_SHOP_KINDS, shopeeShopData, type ShopeeShopChannels, type ShopeeShopKind } from "../dataraw/shopeeShop";
import type { ShopeeAdsGroup, ShopeeAdsSuite } from "../dataraw/shopeeAds";
import { adsKind } from "../timeline/shopee";

// Phần "cả shop" của bản chụp Report Tháng Shopee (bản 7, 31/10/2026) — dựng từ 5 file cả shop trong Dữ Liệu Gốc (0193).
// Hàm thuần, không đụng DB. Chỉ giữ số report cần (vài chục KB), không giữ dòng gốc. GMV = Sales(Placed Order).
// Bốn kênh chính (thẻ sản phẩm, Live, Video, liên kết) loại trừ nhau, cộng đúng Total; Ads là lát cắt chồng, không cộng.

type Rows = Record<string, unknown>[];
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

export interface ShopeeShopDay {
  /** Ngày trong tháng (1–31). */
  d: number;
  placed: number;
  confirmed: number;
  orders: number;
  visits: number;
  buyers: number;
  newBuyers: number;
  /** Doanh số đặt theo kênh trong ngày. `affLive` + `affVideo` = liên kết. */
  card: number;
  live: number;
  video: number;
  affLive: number;
  affVideo: number;
}

export interface ShopeeShopPromoRow { name: string; type: string; status: string; period: string; sales: number; orders: number; buyers: number; cost: number }

export interface ShopeeShopSnapshot {
  period: { start: string; end: string };
  /** Ngày cuối có số (file có thể thiếu những ngày cuối tháng). */
  throughDay: number;
  placed: number;
  confirmed: number;
  orders: number;
  cancelOrders: number;
  refundOrders: number;
  visits: number;
  clicks: number;
  buyers: number;
  newBuyers: number;
  oldBuyers: number;
  days: ShopeeShopDay[];
  channels: ShopeeShopChannels | null;
  confirmedChannels: ShopeeShopChannels | null;
  /** Nguồn con của doanh số đặt (Tìm kiếm, Đề xuất, Affiliate Video, các loại Ads…). */
  sources: { block: string; source: string; sales: number; share: number; orders: number; clicks: number; cost: number; roas: number }[];
  /** Khuyến mãi: theo loại, các chương trình lớn nhất; voucher: tổng và các mã lớn nhất. null = chưa tải file. */
  discount: { types: { type: string; sales: number; confirmedSales: number; orders: number; buyers: number }[]; programs: ShopeeShopPromoRow[] } | null;
  voucher: { sales: number; confirmedSales: number; orders: number; claims: number; cost: number; buyers: number; list: ShopeeShopPromoRow[] } | null;
  buyerMix: {
    groups: { name: "new" | "existing"; buyers: number; sales: number; share: number; conversion: number }[];
    categories: { name: string; sales: number; share: number }[];
    prices: { band: string; buyers: number; sales: number; conversion: number }[];
  } | null;
  /** Sản phẩm cả shop xếp theo doanh số đặt (tối đa 25). `gift` = hàng quà tặng không bán — report xếp riêng, không tính vào top. */
  products: { id: string; name: string; sales: number; share: number; impressions: number; clicks: number; orders: number; conversion: number; buyers: number; gift: boolean }[] | null;
  productCount: number;
  /** Doanh số hàng quà tặng không bán đã trừ khỏi file (ops trừ tay vì Shopee ghi cả vào doanh số). Có giá trị ⇒ các mục KHÔNG tách được theo SKU
   *  (khuyến mãi, voucher, nhóm người mua mới/cũ, nguồn lưu lượng con của Thẻ sản phẩm) bị giữ lại, không hiện số còn lẫn quà tặng. */
  gift?: {
    sales: number;
    /** Phần quà tặng đã trừ khỏi doanh số Ads (0 = đã kiểm theo ngày, Ads không lẫn). Thiếu = file không có doanh số Ads theo ngày nên chưa kiểm được. */
    ads?: number;
  } | null;
  warnings: string[];
  files: Record<ShopeeShopKind, boolean>;
}

const isGift = (name: string) => /quà tặng|không bán/i.test(name);

function promoRow(r: Record<string, unknown>): ShopeeShopPromoRow {
  return { name: str(r.name), type: str(r.type), status: str(r.status), period: str(r.period), sales: num(r.sales), orders: num(r.orders), buyers: num(r.buyers), cost: num(r.cost) };
}

/** Shopee ghi giá hàng "(Quà tặng không bán)" vào doanh số dù đơn nào cũng bị hủy ⇒ trừ khỏi tổng, theo ngày và Thẻ sản phẩm trước khi dựng report.
 *  Shop Stats chỉ cho tổng tiền quà tặng của cả kỳ, không cho ngày ⇒ gán vào các ngày có doanh số hủy lớn nhất (đối chiếu file đơn T12/2026: đúng ngày, lệch dưới 1%).
 *  Ads là lát cắt chồng lên doanh số shop ⇒ ngày nào một loại Ads ghi nhiều hơn doanh số shop còn lại sau khi trừ thì phần quà tặng của ngày đó nằm trong Ads: trừ theo.
 *  File đã trừ tay (`giftSales`), không có quà tặng, hoặc doanh số hủy không đủ để gán thì giữ nguyên. */
export function withoutGiftSales(rows: Rows): Rows {
  const total = rows.find((r) => r.t === "total");
  const gift = sum(rows.filter((r) => r.t === "gift"), (r) => num(r.sales));
  if (!total || !(gift > 0) || num(total.giftSales) > 0) return rows;
  const isCard = (r: Record<string, unknown>) => r.block === "card" && str(r.source).normalize("NFC").toLowerCase() === "thẻ sản phẩm";
  const cardOf = new Map(rows.filter((r) => r.t === "channelDay" && isCard(r)).map((r) => [r.date, num(r.sales)]));
  const room = rows.filter((r) => r.t === "day").map((r) => ({ date: r.date, v: Math.min(num(r.cancelSales), num(r.placed), cardOf.get(r.date) ?? 0) })).sort((a, b) => b.v - a.v);
  if (sum(room, (x) => x.v) < gift) return rows;
  const cut = new Map<unknown, number>();
  let left = gift;
  for (const x of room) { const v = Math.min(left, x.v); if (v <= 0) break; cut.set(x.date, v); left -= v; }
  const less = (v: unknown, by: number) => Math.max(0, num(v) - by);
  const placedOf = new Map(rows.filter((r) => r.t === "day").map((r) => [r.date, num(r.placed)]));
  const kindOf = (r: Record<string, unknown>) => adsKind(str(r.source).normalize("NFC").toLowerCase());
  const adsDays = rows.filter((r) => r.t === "channelDay" && r.block === "ads");
  const adsCut = new Map(
    adsDays
      .filter((r) => kindOf(r) !== "live" && cut.has(r.date) && num(r.sales) > (placedOf.get(r.date) ?? 0) - cut.get(r.date)!)
      .map((r) => [r, Math.min(num(r.sales), cut.get(r.date)!)] as const)
  );
  const giftAds = [...adsCut].map(([r, sales]) => ({ kind: kindOf(r), source: r.source, sales }));
  const adsTotal = sum(giftAds, (x) => x.sales);
  return rows.map((r) => {
    const day = cut.get(r.date) ?? 0;
    if (r.t === "total") return { ...r, placed: less(r.placed, gift), giftSales: gift, ...(adsDays.length ? { giftAds } : {}) };
    if (r.t === "day" && day) return { ...r, placed: less(r.placed, day), confirmed: less(r.confirmed, day) };
    if (r.t === "channelDay" && day && isCard(r)) return { ...r, sales: less(r.sales, day) };
    if (adsCut.has(r)) return { ...r, sales: less(r.sales, adsCut.get(r)!) };
    if (r.t === "channelTotal") return { ...r, card: less(r.card, gift), total: less(r.total, gift), ads: less(r.ads, adsTotal) };
    if (r.t === "source" && r.block === "ads") {
      const by = sum(giftAds.filter((x) => x.source === r.source), (x) => x.sales);
      const sales = less(r.sales, by);
      return by > 0 ? { ...r, sales, roas: num(r.cost) > 0 ? sales / num(r.cost) : 0 } : r;
    }
    if (r.t === "source" && isCard(r)) return { ...r, sales: less(r.sales, gift) };
    return r;
  });
}

/** Trừ khỏi file Ads đúng phần quà tặng mà `withoutGiftSales` tìm ra. Quà tặng không chạy quảng cáo nên luôn là đơn gián tiếp ⇒ trừ ở dòng có doanh số
 *  gián tiếp lớn nhất; doanh số trực tiếp giữ nguyên. */
export function withoutGiftAds(suite: ShopeeAdsSuite, statsRows: Rows): ShopeeAdsSuite {
  const gifts = (statsRows.find((r) => r.t === "total")?.giftAds ?? []) as { kind: string; sales: number }[];
  const trim = <T extends { gmv: number; gmvDirect: number }>(g: ShopeeAdsGroup<T> | null, kind: string): ShopeeAdsGroup<T> | null => {
    if (!g) return g;
    const rows = [...g.rows];
    let cut = 0;
    for (const gift of gifts.filter((x) => x.kind === kind).sort((a, b) => b.sales - a.sales)) {
      const i = rows.reduce((best, r, k) => (r.gmv - r.gmvDirect > rows[best].gmv - rows[best].gmvDirect ? k : best), 0);
      const by = rows[i] ? Math.min(gift.sales, Math.max(0, rows[i].gmv - rows[i].gmvDirect)) : 0;
      if (by <= 0) break;
      rows[i] = { ...rows[i], gmv: rows[i].gmv - by };
      cut += by;
    }
    return cut > 0 ? { ...g, rows, gmv: g.gmv - cut } : g;
  };
  const shop = trim(suite.shop, "shop"), product = trim(suite.product, "product");
  const giftSales = (suite.shop?.gmv ?? 0) - (shop?.gmv ?? 0) + (suite.product?.gmv ?? 0) - (product?.gmv ?? 0);
  return giftSales > 0 ? { ...suite, shop, product, giftSales } : suite;
}

/** Dựng phần cả shop từ dòng đã lưu của 5 loại file. Chưa có Shop Stats ⇒ null (report không có phần cả shop). */
export function buildShopeeShopSnapshot(input: Partial<Record<ShopeeShopKind, Rows>>, period: { start: string; end: string } | null, extraWarnings: string[] = []): ShopeeShopSnapshot | null {
  let warnings = extraWarnings;
  const statsRows = input.shopee_shop_stats;
  const data = statsRows ? shopeeShopData(statsRows) : null;
  if (!statsRows || !data || !period) return null;

  // Tên nguồn so không phân biệt hoa thường (tên kênh hiển thị lấy ở metricGlossary, ở đây chỉ là khoá đọc file).
  const blockDay = (block: string, source: string) => {
    const m = new Map<number, number>();
    for (const r of statsRows) if (r.t === "channelDay" && r.block === block && str(r.source).toLowerCase() === source) m.set(Number(String(r.date).slice(8, 10)), num(r.sales));
    return m;
  };
  const card = blockDay("card", "thẻ sản phẩm"), live = blockDay("live", "live"), video = blockDay("video", "video");
  const affLive = blockDay("affiliate", "affiliate live"), affVideo = blockDay("affiliate", "affiliate video");
  const days: ShopeeShopDay[] = data.days.map((x) => {
    const d = Number(x.date.slice(8, 10));
    return { d, placed: x.placed, confirmed: x.confirmed, orders: x.orders, visits: x.visits, buyers: x.buyers, newBuyers: x.newBuyers, card: card.get(d) ?? 0, live: live.get(d) ?? 0, video: video.get(d) ?? 0, affLive: affLive.get(d) ?? 0, affVideo: affVideo.get(d) ?? 0 };
  });

  const ch = data.channels;
  if (ch) {
    const four = ch.card + ch.live + ch.video + ch.affiliate;
    if (Math.abs(four - ch.total) > Math.max(1000, ch.total * 0.001)) warnings = [...warnings, "Bốn nguồn doanh số của Shop Stats không cộng đúng tổng doanh số — kiểm tra file."];
  }
  const disc = input.shopee_discount;
  const vou = input.shopee_voucher;
  const comp = input.shopee_composition;
  const prod = input.shopee_shop_products;
  const products = prod ? prod.filter((r) => r.basis === "placed").sort((a, b) => num(b.sales) - num(a.sales)).slice(0, 25).map((r) => ({ id: str(r.id), name: str(r.name), sales: num(r.sales), share: num(r.share), impressions: num(r.impressions), clicks: num(r.clicks), orders: num(r.orders), conversion: num(r.conversion), buyers: num(r.buyers), gift: isGift(str(r.name)) })) : null;
  const total = vou?.find((r) => r.t === "total");
  // Ops đã trừ hàng quà tặng khỏi số tổng (dòng Shop Stats ghi `giftSales`): chỉ những mục tách được theo SKU/ngày mới còn đúng.
  const totalRow = statsRows.find((r) => r.t === "total");
  const giftSales = num(totalRow?.giftSales);
  const giftAds = totalRow?.giftAds as { sales: number }[] | undefined;
  // File Thành phần doanh số không có SKU ⇒ chỉ biết đã loại quà tặng hay chưa khi cộng các dòng: khớp tổng đã trừ là sạch, còn lẫn quà thì ẩn.
  const cleanMix = (t: string) => {
    const rows = (input.shopee_composition ?? []).filter((r) => r.t === t && r.basis === "placed");
    const net = num(totalRow?.placed);
    return giftSales > 0 && Math.abs(sum(rows, (r) => num(r.sales)) - net) > net * 0.01 ? [] : rows;
  };
  const gift = giftSales > 0 ? { sales: giftSales, ...(giftAds ? { ads: sum(giftAds, (x) => x.sales) } : {}) } : null;
  const top = (rows: Rows, t: string, n: number) => rows.filter((r) => r.t === t).sort((a, b) => num(b.sales) - num(a.sales)).slice(0, n).map(promoRow);
  return {
    period,
    throughDay: Math.max(...days.map((x) => x.d)),
    placed: data.placed,
    confirmed: data.confirmed,
    orders: data.orders,
    cancelOrders: data.total?.cancelOrders ?? sum(data.days, (x) => x.cancelOrders),
    refundOrders: data.total?.refundOrders ?? sum(data.days, (x) => x.refundOrders),
    visits: data.total?.visits ?? sum(data.days, (x) => x.visits),
    clicks: data.total?.clicks ?? sum(data.days, (x) => x.clicks),
    buyers: data.total?.buyers ?? sum(data.days, (x) => x.buyers),
    newBuyers: data.total?.newBuyers ?? sum(data.days, (x) => x.newBuyers),
    oldBuyers: data.total?.oldBuyers ?? sum(data.days, (x) => x.oldBuyers),
    days,
    channels: data.channels,
    confirmedChannels: data.confirmedChannels,
    sources: gift ? data.sources.filter((x) => !(x.block === "card" && x.share < 100)) : data.sources,
    gift,
    discount: disc && !gift
      ? {
          types: disc.filter((r) => r.t === "type").map((r) => ({ type: str(r.type), sales: num(r.sales), confirmedSales: num(r.confirmedSales), orders: num(r.orders), buyers: num(r.buyers) })),
          programs: top(disc, "program", 8)
        }
      : null,
    voucher: vou && total && !gift ? { sales: num(total.sales), confirmedSales: num(total.confirmedSales), orders: num(total.orders), claims: num(total.claims), cost: num(total.cost), buyers: num(total.buyers), list: top(vou, "voucher", 8) } : null,
    buyerMix: comp
      ? {
          groups: gift ? [] : comp.filter((r) => r.t === "buyerGroup" && r.basis === "placed").map((r) => ({ name: r.name === "new" ? "new" as const : "existing" as const, buyers: num(r.buyers), sales: num(r.sales), share: num(r.share), conversion: num(r.conversion) })),
          categories: cleanMix("category").map((r) => ({ name: str(r.name), sales: num(r.sales), share: num(r.share) })),
          prices: cleanMix("price").map((r) => ({ band: str(r.band), buyers: num(r.buyers), sales: num(r.sales), conversion: num(r.conversion) }))
        }
      : null,
    products,
    productCount: prod ? prod.filter((r) => r.basis === "placed").length : 0,
    warnings,
    files: Object.fromEntries(SHOPEE_SHOP_KINDS.map((k) => [k, !!input[k]])) as Record<ShopeeShopKind, boolean>
  };
}

/** GMV và 4 kênh tính tới hết ngày `day` (bao gồm) — cùng khuôn ChannelSplit của trang Tổng quan TikTok.
 *  Dùng khuôn bảng kênh của trang Tổng quan TikTok: liveLinked = Livestream của người bán, affiliate = Affiliate Live, video = Video của người bán + Affiliate Video. */
export function shopeeShopSplitThrough(shop: ShopeeShopSnapshot, day: number): { shopGmv: number; liveLinked: number; affiliate: number; video: number; card: number } {
  const ds = shop.days.filter((x) => x.d <= day);
  return {
    shopGmv: sum(ds, (x) => x.placed),
    liveLinked: sum(ds, (x) => x.live),
    affiliate: sum(ds, (x) => x.affLive),
    video: sum(ds, (x) => x.video + x.affVideo),
    card: sum(ds, (x) => x.card)
  };
}

/** Doanh số đặt tới hết ngày `day` theo ĐÚNG bốn nguồn của Shopee (Thẻ sản phẩm, Livestream của người bán, Video của người bán, Tiếp thị liên kết). */
export function shopeeShopSourcesThrough(shop: ShopeeShopSnapshot, day: number) {
  const ds = shop.days.filter((x) => x.d <= day);
  const r = { total: sum(ds, (x) => x.placed), card: sum(ds, (x) => x.card), live: sum(ds, (x) => x.live), video: sum(ds, (x) => x.video), affLive: sum(ds, (x) => x.affLive), affVideo: sum(ds, (x) => x.affVideo) };
  return { ...r, affiliate: r.affLive + r.affVideo };
}

/** Livestream (của người bán + Affiliate Live) chiếm bao nhiêu % tổng doanh số. */
export function shopeeShopLiveShare(shop: ShopeeShopSnapshot): number | null {
  const s = shopeeShopSplitThrough(shop, 31);
  return s.shopGmv > 0 ? ((s.liveLinked + s.affiliate) / s.shopGmv) * 100 : null;
}

/** Các ngày có doanh số lớn bất thường (> 3 lần trung vị ngày): lời nhắc "doanh số nhảy theo vài đơn lớn". */
export function shopeeShopSpikeDays(shop: ShopeeShopSnapshot): { days: ShopeeShopDay[]; share: number } {
  const sorted = [...shop.days].map((x) => x.placed).sort((a, b) => a - b);
  const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const days = shop.days.filter((x) => med > 0 && x.placed > med * 3);
  return { days, share: shop.placed > 0 ? sum(days, (x) => x.placed) / shop.placed : 0 };
}

// ───────── So sánh 3 tháng gần nhất ─────────

/** Tóm tắt một tháng của phần cả shop (nhỏ, nối chuỗi qua các bản chụp: bản chụp tháng N giữ 2 tháng trước nó). */
export interface ShopeeShopMonth {
  month: string;
  throughDay: number;
  /** Doanh số đặt theo ngày và theo nguồn — để so cùng kỳ (cùng số ngày) giữa các tháng. */
  days: { d: number; placed: number; card: number; live: number; video: number; affLive: number; affVideo: number }[];
  placed: number;
  confirmed: number;
  orders: number;
  cancelOrders: number;
  visits: number;
  buyers: number;
  newBuyers: number;
  oldBuyers: number;
  discountSales: number | null;
  voucherSales: number | null;
  voucherCost: number | null;
  newBuyerSales: number | null;
}

export function shopeeShopMonthOf(shop: ShopeeShopSnapshot, month: string): ShopeeShopMonth {
  const all = shop.discount?.types.find((t) => t.type === "Tất cả");
  return {
    month,
    throughDay: shop.throughDay,
    days: shop.days.map((x) => ({ d: x.d, placed: x.placed, card: x.card, live: x.live, video: x.video, affLive: x.affLive, affVideo: x.affVideo })),
    placed: shop.placed,
    confirmed: shop.confirmed,
    orders: shop.orders,
    cancelOrders: shop.cancelOrders,
    visits: shop.visits,
    buyers: shop.buyers,
    newBuyers: shop.newBuyers,
    oldBuyers: shop.oldBuyers,
    discountSales: all ? all.sales : null,
    voucherSales: shop.voucher ? shop.voucher.sales : null,
    voucherCost: shop.voucher ? shop.voucher.cost : null,
    newBuyerSales: shop.buyerMix?.groups.find((g) => g.name === "new")?.sales ?? null
  };
}

/** % lượt truy cập so tháng trước. Số cả kỳ của Shopee là số DUY NHẤT, cộng theo ngày ra số lớn hơn nên không được đem hai loại so với nhau:
 *  hai kỳ cùng số ngày hoặc đều đủ tháng thì so tổng kỳ với tổng kỳ (khớp bảng "Khách hàng 3 tháng"), còn lại so tổng theo ngày với tổng theo ngày, cùng ngày 1–N. */
export function shopeeVisitsGrowth(shop: ShopeeShopSnapshot, prev: ShopeeShopSnapshot | null | undefined): number | null {
  if (!prev) return null;
  const full = (x: ShopeeShopSnapshot) => x.throughDay >= new Date(Date.UTC(Number(x.period.start.slice(0, 4)), Number(x.period.start.slice(5, 7)), 0)).getUTCDate();
  const byDay = (x: ShopeeShopSnapshot) => sum(x.days.filter((d) => d.d <= shop.throughDay), (d) => d.visits);
  const [a, b] = prev.throughDay === shop.throughDay || (full(shop) && full(prev)) ? [prev.visits, shop.visits] : [byDay(prev), byDay(shop)];
  return a > 0 ? (b / a - 1) * 100 : null;
}

/** Doanh số đặt của một tháng tới hết ngày `day` (cùng kỳ), theo bốn nguồn của Shopee. */
export function shopeeShopMonthThrough(m: ShopeeShopMonth, day: number) {
  const ds = m.days.filter((x) => x.d <= day);
  const t = { placed: sum(ds, (x) => x.placed), card: sum(ds, (x) => x.card), live: sum(ds, (x) => x.live), video: sum(ds, (x) => x.video), affLive: sum(ds, (x) => x.affLive), affVideo: sum(ds, (x) => x.affVideo) };
  return { ...t, affiliate: t.affLive + t.affVideo };
}

/** 3 tháng gần nhất (cũ → mới), tháng hiện tại ở cuối. Tháng trước chưa có file cả shop thì chuỗi ngắn hơn; < 2 tháng ⇒ rỗng (không vẽ). */
export function shopeeShopTrend(shop: ShopeeShopSnapshot | null | undefined, month: string, history: ShopeeShopMonth[] | null | undefined): ShopeeShopMonth[] {
  if (!shop) return [];
  const months = [...(history ?? []).filter((h) => h.month < month).sort((a, b) => (a.month < b.month ? -1 : 1)).slice(-2), shopeeShopMonthOf(shop, month)];
  return months.length >= 2 ? months : [];
}
