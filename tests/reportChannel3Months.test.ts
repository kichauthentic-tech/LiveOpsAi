import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readShopDays } from "../src/lib/dataraw/shopAnalyticsDays";
import { shopTotals } from "../src/lib/report/monthlyReportInsights";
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
    expect(h).toContain("So với T10");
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

describe("Total GMV theo kênh · tách Video", () => {
  const split = (k: number, aff: number | null | undefined) => ({ ...mix(k), affVideo: aff });
  const table = (cur: number | null | undefined, prev: number | null | undefined) => renderToStaticMarkup(React.createElement(SummaryDemoPage, props({ throughDay: 25, cur: split(1, cur), prev: split(1, prev) })));
  const row = (h: string, name: string) => (h.split("<tr").find((x) => x.includes(name)) ?? "").replace(/<[^>]*>/g, " ");
  it("Seller video + Affiliate video = Tổng Video, có % so tháng trước", () => {
    const h = table(0.5e9, 0.25e9);
    expect(row(h, "Tổng Video (Seller + Affiliate)")).toContain("700M");
    expect(row(h, "Seller video")).toMatch(/450M.*200M.*-?−?56%/);
    expect(row(h, "Affiliate video")).toMatch(/250M.*500M.*\+100%/);
  });
  it("vòng tròn và ô màu chia theo từng kênh", () => {
    const arcs = (h: string) => (h.match(/<circle/g) ?? []).length - 1;
    expect([arcs(table(0.5e9, 0.25e9)), arcs(table(undefined, undefined))]).toEqual([5, 4]);
    expect(row(table(0.5e9, 0.25e9), "Tổng Video")).toContain("700M");
  });
  it("tháng trước chưa tách được thì để —, không ghi 0", () => {
    expect(row(table(0.5e9, null), "Affiliate video")).toMatch(/—.*500M.*—/);
  });
  it("tháng này chưa tách được thì giữ một dòng Video", () => {
    const h = table(undefined, 0.25e9);
    expect(h).not.toContain("Affiliate video");
    expect(row(h, "Video")).toContain("700M");
  });
  it("đọc file: đủ hai cột thì tách, thiếu một cột thì không", () => {
    const col = (label: string) => ({ key: label, label }) as never;
    const both = ["Ngày", "GMV", "GMV nhờ video của nhà sáng tạo", "GMV nhờ video của tài khoản kết nối"], raw = { "Ngày": "01/12/2026", GMV: "900", "GMV nhờ video của nhà sáng tạo": "300", "GMV nhờ video của tài khoản kết nối": "100" };
    expect(readShopDays(both.map(col), [raw], "2026-12-01", "2026-12-31")[0]).toMatchObject({ creatorVideoAttr: 300, linkedVideoAttr: 100, videoSplit: true });
    expect(readShopDays(both.slice(0, 3).map(col), [raw], "2026-12-01", "2026-12-31")[0].videoSplit).toBe(false);
  });
  it("cộng kỳ: một ngày không tách được thì cả kỳ không tách", () => {
    const d = (date: string, affVideo: number | null) => ({ date, gmv: 10, refunds: 0, orders: 0, visitors: 0, liveLinked: 0, affiliate: 0, video: 5, affVideo });
    const sum = (a: number | null, b: number | null) => shopTotals({ hasAnyBatch: true, days: [d("2026-12-01", a), d("2026-12-02", b)] }, "2026-12-01", "2026-12-31")!.affVideo;
    expect([sum(2, 3), sum(2, null)]).toEqual([5, null]);
  });
});

describe("Total GMV theo kênh · tháng đủ", () => {
  it("tháng đủ ghi 'cả tháng', không ghi 1–30", () => {
    const h = renderToStaticMarkup(React.createElement(SummaryDemoPage, { ...props({ throughDay: 30, cur: mix(1), prev: mix(0.9), prev2: { label: "T9", mix: mix(0.8) } }), partial: false }));
    expect(h).toContain("GMV cả tháng (T9, T10, T11)");
    expect(h).not.toContain("1–30 mỗi tháng");
  });
});
