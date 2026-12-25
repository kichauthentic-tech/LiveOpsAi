import { describe, expect, test } from "vitest";
import { kolPeriod } from "../src/lib/dataraw/shopeeKol";
import { parseShopeeShopAuto } from "../src/lib/dataraw/parseDataRawExcel";
import { buildShopeeKol, kolIssue, kolMoves, kolSentence } from "../src/lib/report/shopeeKol";

const HEAD = "\uFEFFAffiliate ID,Tên đối tác,Tài khoản Tiếp thị liên kết,Doanh thu(₫),Sản phẩm đã bán,Đơn hàng,Lượt nhấp vào,Hoa hồng ước tính(₫),ROI,Tổng số người mua,Người mua mới";
const line = (id: string, sales: number | string, orders: number) => `${id},"KOL ${id}, VN",acc${id},${sales},${orders},${orders},5,12345,40.0,${orders},1`;
const csv = (name: string, lines: string[]) => new File([[HEAD, ...lines].join("\n")], name);
const NAME = "AMSAffiliatePerformance_202612251000.csv";
const FULL = { start: "2026-11-01", end: "2026-11-30" }, OCT = { start: "2026-10-01", end: "2026-10-31" };
const kol = (xs: [string, number, number][], p = FULL) => buildShopeeKol(xs.map(([id, sales, orders]) => ({ t: "kol", id, name: id, sales, orders, buyers: orders, newBuyers: 1 })), p);

describe("file KOL Shopee", () => {
  test("đọc đúng số, bỏ hẳn hoa hồng và ROI, tháng lấy theo tháng đang chọn", async () => {
    const { kind, parsed } = await parseShopeeShopAuto(csv(NAME, [line("1", "1894999.99998", 2), line("2", 500000, 1)]), "2026-11");
    expect(kind).toBe("shopee_kol");
    expect([parsed.periodStart, parsed.periodEnd]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(parsed.rows[0]).toMatchObject({ id: "1", name: "KOL 1, VN", sales: 1895000, orders: 2 });
    expect(JSON.stringify(parsed.rows)).not.toContain("12345");
  });
  test("file .csv khác thì báo lỗi", async () => {
    await expect(parseShopeeShopAuto(new File(["a,b\n1,2"], "x.csv"), "2026-11")).rejects.toThrow("AMSAffiliatePerformance");
  });
  test("tháng chọn không khớp lúc xuất thì chặn; đang giữa tháng thì chỉ tới hôm trước", () => {
    expect(() => kolPeriod(NAME, "2027-01")).toThrow("chưa có số");
    expect(() => kolPeriod(NAME, "2026-09")).toThrow("không còn cho xem");
    expect(kolPeriod(NAME, "2026-10").end).toBe("2026-10-31");
    expect(kolPeriod(NAME, "2026-12").end).toBe("2026-12-24");
    expect(kolPeriod("AMSAffiliatePerformance_202701051000.csv", "2026-12").end).toBe("2026-12-31");
  });
});

describe("KOL tháng này so với tháng trước", () => {
  const prev = kol(Array.from({ length: 20 }, (_, i) => [`k${i}`, 1000 - i, 2] as [string, number, number]), OCT);
  test("tách được: người ngừng, người mới, người bán cả hai tháng; cộng lại đúng phần chênh", () => {
    const cur = kol([["k0", 800, 1], ["moi", 300, 1]]);
    const m = kolMoves(cur, prev)!;
    expect([m.lost.count, m.fresh.count, m.kept.count]).toEqual([19, 1, 1]);
    expect(-m.lost.sales + m.fresh.sales + m.kept.cur - m.kept.prev).toBe(cur!.sales - prev!.sales);
    expect(kolSentence(cur!, m, "T10")).toContain("19 KOL bán được ở T10");
    expect(kolIssue(m, "T10", true)).toMatchObject({ owner: "YFB", goal: "3 trong 6 KOL ra đơn trở lại" });
    expect(kolIssue(m, "T10", false)!.owner).toBe("Brand");
  });
  test("vài KOL về 0 theo lẽ thường, hoặc KOL mới đã bù đủ, thì không báo", () => {
    expect(kolIssue(kolMoves(kol(prev!.list.slice(0, 17).map((x) => [x.id, x.sales, 2])), prev), "T10", true)).toBeNull();
    expect(kolIssue(kolMoves(kol([["moi", 99999, 9]]), prev), "T10", true)).toBeNull();
  });
  test("một trong hai tháng không trọn thì không so", () => {
    expect(kolMoves(kol([["k0", 800, 1]], { start: "2026-11-01", end: "2026-11-20" }), prev)).toBeNull();
    expect(kolMoves(kol([["k0", 800, 1]]), null)).toBeNull();
  });
});
