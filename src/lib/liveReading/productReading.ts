// "Ca sau đẩy gì" (15/12, bản chạy thử): đọc file sản phẩm của phiên LIVE tải từ màn hình phiên trên TikTok Shop Partner
// Center (<kênh>_<room id>_product.xlsx) và chia sản phẩm thành bốn nhóm việc cần làm. Hàm thuần, không ghi dữ liệu.
// Quy tắc user chốt 15/12: file này CHỈ để xếp hạng và so tỷ lệ giữa sản phẩm — không cộng ra GMV của ca
// (GMV của ca là "GMV đã ghi nhận" trong file giao ca).

export interface ProductRow {
  id: string;
  name: string;
  gmv: number;
  orders: number;
  impressions: number;
  clicks: number;
  /** null = file không có cột hoặc ô trống. */
  stock: number | null;
}

export interface SessionProducts {
  account: string;
  roomId: string;
  rows: ProductRow[];
}

/** Dưới mức này thì chưa đủ để kết luận theo từng sản phẩm. */
export const ENOUGH_ORDERS = 30;
/** Số đơn tối thiểu (hoặc số đơn đáng lẽ phải có) để một sản phẩm được xếp nhóm. */
const MIN_ORDERS = 5;
/** Tỷ lệ bấm thành đơn gấp từng này lần mức chung ⇒ "Đẩy thêm". */
const MORE_FACTOR = 1.5;
/** Ra đơn chỉ bằng từng này so với lượt hiển thị đã nhận ⇒ "Giảm thời lượng". */
const LESS_FACTOR = 0.5;
/** Tồn còn bán được dưới từng này phiên ⇒ "Canh tồn". */
const STOCK_SESSIONS = 7;
const LIST_SIZE = 5;
/** Giá trung bình một đơn dưới mức này là hàng tặng kèm: đơn đi theo sản phẩm khác, không phải khách bấm vào mua. */
const GIFT_MAX_AOV = 1000;
const isGift = (p: ProductRow) => p.orders > 0 && p.gmv / p.orders < GIFT_MAX_AOV;

/** `crocs.officialstore_7718231383503538951_product.xlsx` (trình duyệt có thể thêm " (1)"). */
export function parseProductFileName(fileName: string): { account: string; roomId: string } | null {
  const m = /^(.+)_(\d{15,})_product(?: ?\(\d+\))?\.xlsx$/i.exec(fileName.trim());
  return m ? { account: m[1], roomId: m[2] } : null;
}

const COLUMNS = {
  id: "ID sản phẩm",
  name: "Tên sản phẩm",
  gmv: "GMV đã ghi nhận",
  orders: "Đơn hàng SKU đã ghi nhận",
  impressions: "Lượt hiển thị sản phẩm",
  clicks: "Lượt nhấp sản phẩm"
} as const;
const STOCK_COLUMN = "Hàng có sẵn";

const num = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(/[₫,%\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** `table` = các dòng của sheet đầu tiên, dòng 0 là tiêu đề. */
export function parseProductTable(table: unknown[][]): ProductRow[] {
  const head = (table[0] ?? []).map((c) => String(c ?? "").trim());
  const missing = Object.values(COLUMNS).filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`File thiếu cột: ${missing.join(", ")}. Tải file ở mục Sản phẩm của màn hình phiên LIVE, giao diện tiếng Việt.`);
  const at = (row: unknown[], column: string) => row[head.indexOf(column)];
  const stockAt = head.indexOf(STOCK_COLUMN);
  return table.slice(1).flatMap((row) => {
    const id = String(at(row, COLUMNS.id) ?? "").trim();
    if (!id) return [];
    const stock = stockAt < 0 ? null : row[stockAt];
    return [{
      id,
      name: String(at(row, COLUMNS.name) ?? "").trim(),
      gmv: num(at(row, COLUMNS.gmv)),
      orders: num(at(row, COLUMNS.orders)),
      impressions: num(at(row, COLUMNS.impressions)),
      clicks: num(at(row, COLUMNS.clicks)),
      stock: stock === null || stock === undefined || stock === "" ? null : num(stock)
    }];
  });
}

export interface ProductPick extends ProductRow {
  /** Chỉ nhóm "Giảm thời lượng": chỗ yếu hơn mức chung. */
  weak?: "click" | "buy";
  /** Chỉ nhóm "Canh tồn": tồn còn đủ cho khoảng mấy phiên như các phiên đã chọn. */
  sessionsLeft?: number;
  /** Hàng tặng kèm — chỉ xuất hiện ở "Canh tồn". */
  gift?: boolean;
}

export interface ProductReading {
  account: string;
  sessions: number;
  products: number;
  /** Số hàng tặng kèm có đơn — không tính vào đơn, tỷ lệ và xếp hạng. */
  gifts: number;
  orders: number;
  impressions: number;
  clicks: number;
  /** Lượt bấm ÷ lượt hiển thị sản phẩm. */
  ctr: number;
  /** Đơn ÷ lượt bấm. */
  ctor: number;
  enough: boolean;
  keep: ProductPick[];
  more: ProductPick[];
  less: ProductPick[];
  stock: ProductPick[];
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
/** Room ID là số tăng dần theo thời gian, dài hơn khả năng của Number ⇒ so bằng độ dài rồi chuỗi. */
const byRoom = (a: SessionProducts, b: SessionProducts) => a.roomId.length - b.roomId.length || a.roomId.localeCompare(b.roomId);

export function readProducts(files: SessionProducts[]): ProductReading {
  if (!files.length) throw new Error("Chưa chọn file nào.");
  const accounts = [...new Set(files.map((f) => f.account))];
  if (accounts.length > 1) throw new Error(`Mỗi lần chỉ đọc một kênh. Đang chọn: ${accounts.join(", ")}.`);
  // Chọn trùng một phiên thì chỉ đếm một lần.
  const sessions = [...new Map(files.map((f) => [f.roomId, f])).values()].sort(byRoom);

  const merged = new Map<string, ProductRow>();
  for (const s of sessions) {
    for (const r of s.rows) {
      const m = merged.get(r.id);
      if (!m) merged.set(r.id, { ...r });
      else {
        m.gmv += r.gmv;
        m.orders += r.orders;
        m.impressions += r.impressions;
        m.clicks += r.clicks;
        m.name = r.name || m.name;
        m.stock = r.stock ?? m.stock; // phiên mới hơn ghi đè
      }
    }
  }
  const everything = [...merged.values()];
  const gifts = everything.filter(isGift);
  const all = everything.filter((p) => !isGift(p));
  const orders = all.reduce((n, p) => n + p.orders, 0);
  const impressions = all.reduce((n, p) => n + p.impressions, 0);
  const clicks = all.reduce((n, p) => n + p.clicks, 0);
  const ctr = ratio(clicks, impressions);
  const ctor = ratio(orders, clicks);
  const shown = [...all].sort((a, b) => b.impressions - a.impressions);

  const top10Shown = new Set(shown.slice(0, 10).map((p) => p.id));
  const more = all
    .filter((p) => !top10Shown.has(p.id) && p.orders >= MIN_ORDERS && p.orders >= MORE_FACTOR * p.clicks * ctor)
    .sort((a, b) => ratio(b.orders, b.clicks) - ratio(a.orders, a.clicks))
    .slice(0, LIST_SIZE);
  const taken = new Set(more.map((p) => p.id));

  const keep = all
    .filter((p) => !taken.has(p.id) && p.orders >= MIN_ORDERS)
    .sort((a, b) => b.gmv - a.gmv)
    .slice(0, LIST_SIZE);
  keep.forEach((p) => taken.add(p.id));

  const ordersPerImpression = ratio(orders, impressions);
  const less: ProductPick[] = shown
    .slice(0, 20)
    .filter((p) => {
      const expected = p.impressions * ordersPerImpression;
      return !taken.has(p.id) && expected >= MIN_ORDERS && p.orders <= LESS_FACTOR * expected;
    })
    .slice(0, LIST_SIZE)
    .map((p) => {
      // Lượt bấm chỉ bằng nửa mức chung trở xuống thì gọi là "ít người bấm", kể cả khi chưa ra đơn nào.
      const clickRatio = ratio(ratio(p.clicks, p.impressions), ctr);
      return { ...p, weak: clickRatio <= LESS_FACTOR || clickRatio <= ratio(ratio(p.orders, p.clicks), ctor) ? "click" : "buy" };
    });

  const worthWatching = new Set([...more, ...keep, ...[...all].sort((a, b) => b.gmv - a.gmv).slice(0, 10)].map((p) => p.id));
  // Hàng tặng hết thì chương trình đang quảng cáo trên live cũng hỏng theo ⇒ canh tồn cả quà ra nhiều.
  const stock: ProductPick[] = [...all.filter((p) => worthWatching.has(p.id)), ...gifts.filter((p) => p.orders >= MIN_ORDERS).map((p) => ({ ...p, gift: true }))]
    .filter((p) => p.orders > 0 && p.stock !== null)
    .map((p) => ({ ...p, sessionsLeft: Math.floor(p.stock! / (p.orders / sessions.length)) }))
    .filter((p) => p.sessionsLeft < STOCK_SESSIONS)
    .sort((a, b) => a.sessionsLeft - b.sessionsLeft)
    .slice(0, LIST_SIZE);

  return {
    account: accounts[0],
    sessions: sessions.length,
    products: all.length,
    gifts: gifts.length,
    orders,
    impressions,
    clicks,
    ctr,
    ctor,
    enough: orders >= ENOUGH_ORDERS,
    keep,
    more,
    less,
    stock
  };
}
