// Audit Report Tháng 29/11 (CROCS TikTok T11 + Franklin Shopee T10): 12 chỗ report tự nói sai / vẽ sai.
import { describe, expect, it } from "vitest";
import { planToDateLive, type PlanRunRateSlot } from "../src/lib/performance/planRunRate";
import { keyMetricsHeadline } from "../src/lib/report/pageHeadlines";
import { peopleBlocks, whyBlocks } from "../src/lib/report/pageInsights";
import { distinctSkuLabels, chartSkuLabel } from "../src/lib/report/sectionInsights";
import { shopeeCancelBlocks, CANCEL_MIN_ORDERS, type ShopeeCancelMonth } from "../src/lib/report/shopeePages";
import { waterfall } from "../src/components/brand-workspace/report/demoCharts";

const slot = (date: string, state: PlanRunRateSlot["state"], target: number, startTime = "18:00", endTime = "21:00"): PlanRunRateSlot =>
  ({ planSlot: { date, startTime, endTime } as PlanRunRateSlot["planSlot"], state, bucket: "daily", target, actual: 0, pctTarget: null });

describe("1 · target tới nay theo ngày đủ số", () => {
  it("ngày cuối nhập dở chỉ tính target của ca đã có số", () => {
    const rr = {
      through: "2026-11-26",
      slots: [
        slot("2026-11-25", "done", 100),
        slot("2026-11-25", "no_data", 50), // ngày đã đủ số (≤ mốc) ⇒ vẫn trong mẫu số
        slot("2026-11-26", "done", 95),
        slot("2026-11-26", "no_data", 86, "11:00", "14:00"),
        slot("2026-11-26", "no_data", 96, "21:00", "00:00"),
        slot("2026-11-27", "pending", 300)
      ]
    };
    const r = planToDateLive(rr, "2026-11-25");
    expect(r.target).toBe(245);
    expect(r.hours).toBe(9);
    // không có mốc đủ số ⇒ chỉ ca đã có số
    expect(planToDateLive(rr, null).target).toBe(195);
  });
  it("ca huỷ giữ target nhưng không có giờ", () => {
    const r = planToDateLive({ through: "2026-11-02", slots: [slot("2026-11-01", "cancelled", 40), slot("2026-11-01", "done", 60)] }, "2026-11-02");
    expect(r.target).toBe(100);
    expect(r.hours).toBe(3);
  });
});

describe("3 · tiêu đề Key Metrics nêu chỉ số tô theo chiều", () => {
  it("không chỉ số tỷ lệ nào đổi từ 10% nhưng quy mô đổi lớn ⇒ không nói 'không có gì đổi'", () => {
    const h = keyMetricsHeadline({
      prevLabel: "T10",
      rows: [
        { label: "CTOR", change: -2, tone: "noise" },
        { label: "Items sold", change: 57, tone: "shift" },
        { label: "UPT", change: 34, tone: "shift" },
        { label: "Avg. price", change: -26, tone: "shift" },
        { label: "Product impressions", change: 22, tone: "shift" }
      ]
    });
    expect(h).not.toContain("không chỉ số nào");
    expect(h).toContain("Items sold +57%, UPT +34%, Avg. price −26% và 1 chỉ số khác");
  });
});

describe("4 · Nguyên nhân đọc xuống loại ngày khi cả tháng chưa yếu tố nào ≥10%", () => {
  it("nêu yếu tố của từng loại ngày đổi GMV/giờ từ 10%", () => {
    const b = whyBlocks({
      gmvPerHourChange: 8,
      parts: [
        { key: "hours", label: "Giờ live", value: 326e6, change: 7 },
        { key: "liveCtr", label: "LIVE CTR", value: 313e6, change: 7 },
        { key: "ctor", label: "CTOR", value: -121e6, change: -2 }
      ],
      significantDays: [{ label: "Mid-Month", change: -19 }, { label: "Pay Day", change: 68 }],
      mix: null,
      dayFactors: [
        { label: "Pay Day", gphChange: 68, factors: [{ label: "Views/giờ", change: 64 }, { label: "LIVE CTR", change: 15 }, { label: "CTOR", change: -8 }] },
        { label: "Mid-Month", gphChange: -19, factors: [{ label: "LIVE CTR", change: -10 }, { label: "CTOR", change: -15 }, { label: "AOV", change: 10 }] },
        { label: "Daily", gphChange: -15, factors: [{ label: "Views/giờ", change: -8 }, { label: "CTOR", change: -6 }] },
        { label: "D-Day", gphChange: 5, factors: [{ label: "LIVE CTR", change: 22 }] }
      ]
    });
    expect(b.cause).not.toContain("chưa kết luận");
    expect(b.cause).toContain("Pay Day (GMV/giờ +68%) nhờ Views/giờ +64%, LIVE CTR +15%");
    expect(b.cause).toContain("Mid-Month (GMV/giờ −19%) do CTOR −15%, LIVE CTR −10%");
    expect(b.cause).toContain("Daily (GMV/giờ −15%): không yếu tố nào thay đổi từ 10% trở lên, lớn nhất Views/giờ −8%");
    expect(b.cause).not.toContain("D-Day"); // GMV/giờ đổi dưới 10%
    expect(b.advise).toContain("Ưu tiên kiểm tra Mid-Month");
  });
});

describe("5 · câu khung giờ in đúng chỉ số dùng để xếp", () => {
  it("số tuyệt đối ngược chiều ⇒ có câu giải thích", () => {
    const b = peopleBlocks({
      hosts: [{ name: "Hùng", verdict: "above", ci: "+17%", sessions: 74, borderline: false }],
      months: 4,
      slots: [
        { label: "tối (từ 17h)", gmvPerHour: 21.5e6, n: 44, index: 1.06 },
        { label: "chiều (12h–17h)", gmvPerHour: 22.1e6, n: 16, index: 0.93 }
      ]
    });
    expect(b.cause).toContain("cao nhất là tối (từ 17h) đạt 106% mức trung bình cùng loại ngày");
    expect(b.cause).toContain("GMV/giờ tuyệt đối của chiều (12h–17h) cao hơn");
  });
});

describe("8 · nhãn SKU trên chart không trùng nhau", () => {
  const names = [
    "Áo Thể Thao Franklin Chính Hãng Nam Nữ | Athletic Fit | Đen/Trắng",
    "Áo Thể Thao Franklin Chính Hãng Nam Nữ | Athletic Fit | Đen/Xám",
    "Áo Thể Thao Franklin Chính Hãng Nam Nữ | Athletic Fit | Trắng/Đen",
    "Vợt Pickleball Franklin C45 Will Howells Gold Edition Chính Hãng – Carbon T700 45° Cao Cấp",
    "Vợt Pickleball Franklin C45 Hayden Patriquin Chính Hãng – Carbon Fiber T700 Thi Đấu Chuyên Nghiệp",
    "Kính Pickleball Franklin Eyewear Kit Chính Hãng – Kính Bảo Hộ Thể Thao Chuyên Nghiệp"
  ];
  it("mỗi điểm một nhãn, giữ phần phân biệt, chạy lại chartSkuLabel không đổi", () => {
    const l = distinctSkuLabels(names);
    expect(new Set(l).size).toBe(names.length);
    // Tên tắt "loại + mẫu" (user 30/11 "bảng rối"): bỏ hãng, "Chính Hãng", đuôi quảng cáo và từ mẫu chung (C45).
    expect(l).toEqual(["Áo Đen/Trắng", "Áo Đen/Xám", "Áo Trắng/Đen", "Vợt Will Howells", "Vợt Hayden", "Kính Eyewear Kit"]);
    for (const x of l) expect(chartSkuLabel(x)).toBe(x);
  });
  it("túi mẫu nằm trọn trong tên túi khác vẫn giữ tên mẫu; tên không có hãng chung giữ cách cũ", () => {
    const l = distinctSkuLabels([
      ...names,
      "Túi Franklin Pro Series II – Túi Pickleball Chuyên Nghiệp Chính Hãng",
      "Túi Pickleball Franklin Anna Leigh Waters Pro Series Bag II Chính Hãng – Túi Thi Đấu Chuyên Nghiệp Cao Cấp",
      "Vợt Pickleball Trẻ Em Franklin Youth PP Paddle Chính Hãng"
    ]);
    expect(l.slice(6)).toEqual(["Túi Pro Series II", "Túi Anna Leigh", "Vợt Trẻ Em Youth"]);
    expect(distinctSkuLabels(["Classic - Bone - 10001-2Y2", "Crocband - Navy - 11016"])).toEqual(["Classic Bone", "Crocband Navy"]);
  });
});

describe("9 · huỷ đơn Shopee không xếp hạng trên mẫu nhỏ", () => {
  const b = (gmv: number, confirmed: number, orders: number) => ({ gmv, confirmed, sessions: 5, orders });
  const month = (orders: number): ShopeeCancelMonth => ({
    month: "2026-10",
    gmv: 64.5e6,
    confirmed: 52.7e6,
    cancelRate: 18.3,
    byBucket: { daily: b(13.8e6, 7.5e6, orders), dday: b(31.3e6, 31.3e6, orders), midmonth: b(9.2e6, 9.2e6, orders), payday: b(10.2e6, 4.7e6, orders) }
  });
  it(`dưới ${CANCEL_MIN_ORDERS} đơn mỗi loại ngày ⇒ không nêu "cao nhất"`, () => {
    expect(shopeeCancelBlocks([month(8)]).cause).toContain("Chưa so được tỷ lệ huỷ giữa các loại ngày");
  });
  it("đủ đơn ⇒ nêu loại ngày cao nhất kèm số đơn", () => {
    expect(shopeeCancelBlocks([month(40)]).cause).toContain("Pay Day (53,9%, 40 đơn)");
  });
});

describe("11 · biểu đồ thác cắt trục", () => {
  it("có dấu ngắt trục và % đổi ở cột tổng cuối", () => {
    const s = waterfall(
      [
        { l: "T10", v: 4.51e9, t: "total", txt: "4,51B" },
        { l: "Giờ live", v: 0.69e9, t: "delta", txt: "+690M" },
        { l: "T11", v: 5.2e9, t: "total", txt: "5,20B" }
      ],
      { min: 4e9, max: 5.4e9, pct: true }
    );
    expect(s).toContain("5,20B (+15%)");
    expect((s.match(/fill:var\(--panel\)/g) ?? []).length).toBe(2);
  });
});
