import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SummaryDemoPage, type SummaryDemoProps } from "../src/components/brand-workspace/report/DemoSummaryPages";

// Bảng "Total GMV theo kênh" trang 1: GMV 3 tháng cùng ngày (T9 · T10 · T11) + tỷ trọng + % so tháng trước.
const mix = (k: number) => ({ shopGmv: 7e9 * k, liveLinked: 5e9 * k, affiliate: 0.3e9 * k, video: 0.7e9 * k, card: 1e9 * k });
const props = (channels: SummaryDemoProps["channels"]): SummaryDemoProps => ({
  no: "1", title: "t", headline: "h", month: "2026-11", partial: true, curEndDay: 25, prevMonthShort: "T10", prevEndDay: 25,
  liveActual: 4e9, liveTargetMonth: 5e9, liveTargetToDate: 4e9, liveProjected: null, shop: null, gmvPerHour: null, gmvPerHourChange: null,
  hoursChange: null, bridge: null, score: [], spans: {}, insight: null, planHours: [], actualHours: {}, channels
});

describe("Total GMV theo kênh · 3 tháng", () => {
  it("hiện cột GMV T9, T10, T11 khi có đủ 3 tháng", () => {
    const h = renderToStaticMarkup(React.createElement(SummaryDemoPage, props({ throughDay: 25, cur: mix(1), prev: mix(0.9), prev2: { label: "T9", mix: mix(0.8) } })));
    expect(h).toContain("GMV T9");
    expect(h).toContain("GMV T10");
    expect(h).toContain("GMV T11");
    expect(h).toContain("1–25 mỗi tháng (T9, T10, T11)");
    expect(h).toContain("So T10");
  });
  it("thiếu tháng trước nữa thì chỉ còn 2 cột", () => {
    const h = renderToStaticMarkup(React.createElement(SummaryDemoPage, props({ throughDay: 25, cur: mix(1), prev: mix(0.9), prev2: { label: "T9", mix: null } })));
    expect(h).not.toContain("GMV T9");
    expect(h).toContain("GMV T10");
  });
  it("chỉ có tháng này thì giữ một cột GMV như cũ", () => {
    const h = renderToStaticMarkup(React.createElement(SummaryDemoPage, props({ throughDay: 25, cur: mix(1), prev: null })));
    expect(h).not.toContain("GMV T11");
    expect(h).toContain("Tới 25/11");
  });
});

describe("Total GMV theo kênh · tháng đủ", () => {
  it("tháng đủ ghi 'cả tháng', không ghi 1–30", () => {
    const h = renderToStaticMarkup(React.createElement(SummaryDemoPage, { ...props({ throughDay: 30, cur: mix(1), prev: mix(0.9), prev2: { label: "T9", mix: mix(0.8) } }), partial: false }));
    expect(h).toContain("GMV cả tháng (T9, T10, T11)");
    expect(h).not.toContain("1–30 mỗi tháng");
  });
});
