import { describe, expect, test } from "vitest";
import { parseProductFileName, parseProductTable, readProducts, type ProductRow } from "../src/lib/liveReading/productReading";

// Số liệu bịa hoàn toàn (repo công khai).
const p = (id: string, orders: number, impressions: number, clicks: number, gmv = orders * 100_000, stock: number | null = 1000): ProductRow => ({
  id,
  name: `SP ${id}`,
  orders,
  impressions,
  clicks,
  gmv,
  stock
});
const session = (rows: ProductRow[], roomId = "7000000000000000001", account = "kenh.a") => ({ account, roomId, rows });

// 10 sản phẩm hiển thị nhiều, mức chung: 2 đơn / 100 lượt bấm.
const base = Array.from({ length: 10 }, (_, i) => p(`b${i}`, 10, 10_000, 500));

describe("đọc file sản phẩm của phiên", () => {
  test("tên file cho biết kênh và phiên", () => {
    expect(parseProductFileName("kenh.a_7000000000000000001_product.xlsx")).toEqual({ account: "kenh.a", roomId: "7000000000000000001" });
    expect(parseProductFileName("kenh_b_7000000000000000001_product (1).xlsx")?.account).toBe("kenh_b");
    expect(parseProductFileName("Creator-Live-Performance_20261214075348.xlsx")).toBeNull();
  });

  test("đọc bảng: ô trống thành 0, bỏ dòng không có mã, thiếu cột thì báo tên cột", () => {
    const head = ["ID sản phẩm", "Tên sản phẩm", "GMV đã ghi nhận", "Đơn hàng SKU đã ghi nhận", "Lượt hiển thị sản phẩm", "Lượt nhấp sản phẩm", "Hàng có sẵn"];
    const rows = parseProductTable([head, ["1", "A", "1500000", 3, 900, 40, 12], ["2", "B", "0", null, null, null, null], [null, "rác"]]);
    expect(rows).toEqual([
      { id: "1", name: "A", gmv: 1_500_000, orders: 3, impressions: 900, clicks: 40, stock: 12 },
      { id: "2", name: "B", gmv: 0, orders: 0, impressions: 0, clicks: 0, stock: null }
    ]);
    expect(() => parseProductTable([["ID sản phẩm"]])).toThrow(/Tên sản phẩm/);
  });

  test("chia nhóm: đẩy thêm, giữ đẩy, giảm thời lượng, mỗi sản phẩm một nhóm", () => {
    const r = readProducts([
      session([
        ...base,
        p("hay", 12, 2_000, 150), // bấm thành đơn cao, ít được hiển thị
        p("it-bam", 0, 20_000, 100),
        p("it-mua", 1, 20_000, 1_200),
        p("nho", 2, 100, 10) // quá ít đơn: không xếp nhóm
      ])
    ]);
    expect(r.more.map((x) => x.id)).toEqual(["hay"]);
    expect(r.keep).toHaveLength(5);
    expect(r.keep.map((x) => x.id)).not.toContain("hay");
    expect(Object.fromEntries(r.less.map((x) => [x.id, x.weak]))).toEqual({ "it-bam": "click", "it-mua": "buy" });
    expect([...r.keep, ...r.more, ...r.less].map((x) => x.id)).not.toContain("nho");
    expect(r.enough).toBe(true);
  });

  test("hàng tặng kèm không tính vào đơn và xếp hạng, nhưng vẫn canh tồn", () => {
    const r = readProducts([session([...base, p("qua", 80, 1_000, 20, 8_000, 30)])]);
    expect(r.gifts).toBe(1);
    expect(r.orders).toBe(100);
    expect([...r.keep, ...r.more, ...r.less].map((x) => x.id)).not.toContain("qua");
    expect(r.stock.map((x) => [x.id, x.gift, x.sessionsLeft])).toEqual([["qua", true, 0]]);
  });

  test("gộp nhiều phiên: cộng số, tồn lấy phiên mới nhất, chọn trùng chỉ đếm một lần", () => {
    const old = session([p("x", 6, 1_000, 100, 600_000, 500)], "7000000000000000001");
    const fresh = session([p("x", 4, 1_000, 100, 400_000, 20)], "7000000000000000002");
    const r = readProducts([fresh, old, fresh]);
    expect(r.sessions).toBe(2);
    expect(r.orders).toBe(10);
    // còn 20, trung bình 5 đơn một phiên ⇒ đủ 4 phiên
    expect(r.stock.map((x) => [x.stock, x.sessionsLeft])).toEqual([[20, 4]]);
    expect(r.enough).toBe(false);
  });

  test("không trộn hai kênh", () => {
    expect(() => readProducts([session(base), session(base, "7000000000000000002", "kenh.b")])).toThrow(/một kênh/);
  });
});
