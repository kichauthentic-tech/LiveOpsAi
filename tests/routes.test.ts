import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { brandSlug, findBrandBySlug, parseAnalyticsTab, parsePath, routeToPath, slugify, withAnalyticsTab } from "../src/lib/routes";
import { AGENCY_TAB_LABELS, BRAND_TAB_LABELS, TALENT_TAB_LABELS } from "../src/lib/tabLabels";

const brands = [
  { id: "b-crocs", name: "CROCS" },
  { id: "b-fr", name: "Franklin" }
];

test("agency: tab ↔ link hai chiều", () => {
  expect(routeToPath({ type: "agency" }, "sessions", brands)).toBe("/so-ca");
  expect(parsePath("/so-ca")).toEqual({ type: "agency", tab: "sessions" });
  expect(parsePath("/ke-hoach-thang/")).toEqual({ type: "agency", tab: "month_plan" });
});

test("link /phong-dieu-hanh cũ mở Bảng Vận Hành · Cả tháng (gộp 24/10): parse ra id cũ để App chọn chế độ, không còn sinh link riêng", () => {
  expect(parsePath("/phong-dieu-hanh")).toEqual({ type: "agency", tab: "control_room" });
  // 27/12: Toàn Cảnh Tháng đổi tên thành Analytics, link cũ vẫn mở.
  expect(parsePath("/brand/franklin/analytics")).toEqual({ type: "brand", brandSlug: "franklin", tab: "brand_month_timeline" });
  expect(parsePath("/brand/franklin/toan-canh-thang")).toEqual({ type: "brand", brandSlug: "franklin", tab: "brand_month_timeline" });
  expect(routeToPath({ type: "agency" }, "control_room", brands)).toBeNull();
  expect(routeToPath({ type: "agency" }, "calendar", brands)).toBe("/bang-van-hanh");
});

test("link /run-rate cũ mở Dashboard (module Run-rate gộp vào tab Tháng này, 22/10)", () => {
  expect(parsePath("/run-rate")).toEqual({ type: "agency", tab: "agency_overview" });
  expect(routeToPath({ type: "agency" }, "agency_overview", brands)).toBe("/dashboard");
});

test("brand: link theo tên brand, tab của brand workspace", () => {
  expect(routeToPath({ type: "brand", brandId: "b-crocs" }, "brand_monthly_report", brands)).toBe("/brand/crocs/report-thang");
  expect(parsePath("/brand/crocs/report-thang")).toEqual({ type: "brand", brandSlug: "crocs", tab: "brand_monthly_report" });
  expect(findBrandBySlug(brands, "crocs")?.id).toBe("b-crocs");
  // "so-ca" có ở cả hai workspace — phải ra đúng tab của từng bên.
  expect(parsePath("/brand/crocs/so-ca")?.tab).toBe("brand_sessions");
});

test("link lạ hoặc brand chưa nạp → null, không đoán", () => {
  expect(parsePath("/")).toBeNull();
  expect(parsePath("/khong-co")).toBeNull();
  expect(parsePath("/brand/crocs/khong-co")).toEqual({ type: "brand", brandSlug: "crocs", tab: null });
  expect(routeToPath({ type: "brand", brandId: "b-crocs" }, "brand_monthly_report", [])).toBeNull();
  expect(routeToPath({ type: "agency" }, "unknown_tab", brands)).toBeNull();
});

test("slug bỏ dấu tiếng Việt", () => {
  expect(slugify("Đồng Hồ Việt")).toBe("dong-ho-viet");
  expect(brandSlug({ id: "x", name: "  " })).toBe("x");
});

test("mọi tab trong menu đều có link", () => {
  // Cấu hình menu đã tách khỏi App.tsx sang src/lib/appNav.ts (2026-10-01).
  const app = readFileSync(join(__dirname, "..", "src", "lib", "appNav.ts"), "utf8");
  const ids = [...app.matchAll(/\{ id: "([a-z_]+)", label:/g)].map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(20);
  const missing = ids.filter(
    (id) => routeToPath({ type: "agency" }, id, brands) === null && routeToPath({ type: "brand", brandId: "b-crocs" }, id, brands) === null
  );
  expect(missing).toEqual([]);
});

test("tên tab trong src/lib/tabLabels.ts khớp nhãn menu", () => {
  const app = readFileSync(join(__dirname, "..", "src", "lib", "appNav.ts"), "utf8");
  const items = [...app.matchAll(/\{ id: "([a-z_]+)", label: "([^"]+)"/g)].map((m) => ({ id: m[1], label: m[2] }));
  const all = { ...AGENCY_TAB_LABELS, ...BRAND_TAB_LABELS };
  const wrong = items.filter(
    ({ id, label }) => all[id] !== label && TALENT_TAB_LABELS[id] !== label && BRAND_TAB_LABELS[id] !== label
  );
  expect(wrong).toEqual([]);
});

test("tab Analytics nhớ trên địa chỉ, giữ nguyên sàn, rời màn thì bỏ", () => {
  expect(parseAnalyticsTab("?san=tiktok")).toBe("overview");
  expect(parseAnalyticsTab("?san=shopee&phan=don-hang")).toBe("orders");
  expect(parseAnalyticsTab("?phan=khong-co")).toBe("overview");
  expect(withAnalyticsTab("?san=shopee", "orders")).toBe("?san=shopee&phan=don-hang");
  expect(withAnalyticsTab("?san=shopee&phan=don-hang", "overview")).toBe("?san=shopee");
  expect(withAnalyticsTab("?phan=don-hang", null)).toBe("");
});
