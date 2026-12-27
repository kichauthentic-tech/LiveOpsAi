// Target video trong Kế hoạch Affiliate (0270): gợi ý từ số đã nạp, thực đạt so target. Số trong test là số bịa.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { VideoTargetCard } from "../src/components/brand-workspace/AffiliateVideoTarget";
import { bookFromOrders, type AffLine } from "../src/lib/affiliate/affiliateBook";
import { suggestVideoTarget, videoMonthOf, type VideoMonth, type VideoTarget } from "../src/lib/affiliate/videoTarget";

// Máy kiểm của GitHub không có .env: phần tải số không chạy trong test này.
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));

const line = (o: Partial<AffLine>): AffLine => ({ d: "2026-11-03", who: "an", ch: "video", cid: "v1", pid: "p", product: "A", st: "settled", n: 1, items: 1, gmv: 1_000_000, est: 0, act: 0, ...o });
const stat = (id: string, at: string) => ({ id, who: "an", title: id, at, minutes: 0, gmv: 0, orders: 0, seen: 10, shown: 10, clicks: 1 });
const m = (month: string, to: string, gmv: number, count: number | null): VideoMonth => ({ month, to, gmv, sold: 1, posts: count == null ? null : { count, to, oldGmv: 0 } });

describe("videoMonthOf", () => {
  test("chỉ tính video, tách video đăng từ trước", () => {
    const book = bookFromOrders([line({}), line({ cid: "v2", gmv: 3_000_000 }), line({ ch: "live", cid: "l1" }), line({ ch: "card", cid: "" })], "2026-11-01", "2026-11-30");
    expect(videoMonthOf(book, { list: [stat("v1", "2026-11-02 09:00"), stat("v2", "2026-10-20 09:00"), stat("v3", "2026-11-05 09:00")], to: "2026-11-30" }))
      .toEqual({ month: "2026-11", to: "2026-11-30", gmv: 4_000_000, sold: 2, posts: { count: 2, to: "2026-11-30", oldGmv: 3_000_000 } });
    expect(videoMonthOf(book, null)?.posts).toBeNull();
  });
});

describe("suggestVideoTarget", () => {
  test("mức mỗi ngày × số ngày tháng lập; tháng dở chỉ tính số ngày đã có", () => {
    // 30 ngày 30tr + 10 ngày 20tr = 1,25tr mỗi ngày × 31.
    expect(suggestVideoTarget([m("2026-11", "2026-11-30", 30e6, 30), m("2026-12", "2026-12-10", 20e6, 10)], "2027-01")).toEqual({ gmv: 39e6, posts: 31 });
  });
  test("không có file Video thì không gợi ý số video; không có số thì không gợi ý gì", () => {
    expect(suggestVideoTarget([m("2026-11", "2026-11-30", 30e6, null)], "2027-01")).toEqual({ gmv: 31e6 });
    expect(suggestVideoTarget([], "2027-01")).toEqual({});
    expect(suggestVideoTarget([m("2026-11", "2026-11-30", 0, 0)], "2027-01")).toEqual({});
  });
});

describe("VideoTargetCard", () => {
  const html = (months: VideoMonth[], target: VideoTarget | null, month = "2027-01") => renderToStaticMarkup(React.createElement(VideoTargetCard, { month, months, target, onChange: () => {} }));
  const before = [m("2026-11", "2026-11-30", 30e6, 30), m("2026-12", "2026-12-10", 20e6, 10)];
  test("chưa đặt: có nút gợi ý; đặt đúng gợi ý thì hết nút", () => {
    expect(html(before, {})).toContain("Dùng gợi ý: 39M GMV, 31 video đăng mới");
    expect(html(before, {})).toContain("tới 10/12");
    expect(html(before, { gmv: 39e6, posts: 31 })).not.toContain("Dùng gợi ý");
  });
  test("tháng đang chạy: thực đạt so target; tháng lập không lọt vào gợi ý", () => {
    const h = html(before, { gmv: 40e6, posts: 20 }, "2026-12");
    expect(h).toContain("20M / target 40M (50%)");
    expect(h).toContain("10 / target 20");
    expect(h).toContain("31M GMV, 31 video");
  });
  test("chưa có chỗ lưu: không có ô nhập, vẫn xem được số cũ; không in NaN", () => {
    expect(html(before, null)).not.toContain("<input");
    expect(html(before, null)).toContain("30M");
    for (const h of [html([], {}), html([], null), html([], { gmv: 0 }), html(before, { posts: 5 })]) expect(h).not.toMatch(/NaN|undefined|Infinity|\[object/);
  });
});
