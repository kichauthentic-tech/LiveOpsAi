// CRM “Hợp đồng” (gọn lại 05/12): không còn 4 tab; khối hợp đồng (bản theo ngày, mang giờ + GMV cam kết) ở trên, kênh/phòng/
// điều khoản host gập bên dưới; bảng hợp đồng cả agency chỉ ra lỗi số. Render phía server (không có trình duyệt).
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
vi.mock("../src/lib/supabaseClient", () => ({ supabase: {} }));
import { BrandConfigPanel } from "../src/components/BrandConfigPanel";
import { ContractsTable } from "../src/components/crm/ContractsTable";
import { ConfirmProvider } from "../src/hooks/useConfirm";
import { emptyTerms, newFee, newRateRule, type CommercialTerms, type FeeComponent, type TermsPeriod } from "../src/lib/commercial/terms";
import type { Brand, BrandChannel } from "../src/types";

const brand = { id: "b", name: "VERA", billingModel: "hourly", contractStatus: "Active" } as Brand;
const noop = async () => true;
const props = (over: Record<string, unknown>) =>
  ({
    brand, platform: "TikTok", canEdit: true,
    rates: [], contracts: [], commitments: [], studios: [], brandStudios: [],
    onSaveRate: noop, onSaveReturnRate: noop, onSaveCommissionRate: noop, onSaveServiceScope: noop, onSetBrandStudio: noop, onContractsChanged: async () => {},
    termPeriods: [], termsAvailable: true, onTermsChanged: () => {}, ...over
  }) as unknown as React.ComponentProps<typeof BrandConfigPanel>;
const html = (over: Record<string, unknown>) =>
  renderToStaticMarkup(React.createElement(ConfirmProvider, null, React.createElement(BrandConfigPanel, props(over))));
const perHour = (rate: number, extra: Partial<Extract<FeeComponent, { kind: "per_hour" }>> = {}) => ({ ...(newFee("per_hour") as Extract<FeeComponent, { kind: "per_hour" }>), rate, ...extra });
const period = (terms: CommercialTerms, over: Partial<TermsPeriod> = {}): TermsPeriod => ({ id: "p", brandId: "b", platform: "TikTok", kind: "standard", label: "", startDate: "2020-01-01", terms, ...over });

describe("CRM Hợp đồng (một brand × sàn)", () => {
  test("chưa có bảng điều khoản: nói rõ chưa lưu được, không còn công tắc cách thu phí cũ", () => {
    const h = html({ termsAvailable: false });
    expect(h).toContain("Chưa bật lưu hợp đồng");
    expect(h).not.toContain("migration");
    expect(h).not.toContain("Cách thu phí:");
  });
  test("chưa khai: một nút khai hợp đồng; một thẻ — không tab, không khối gập kênh/host, phòng live nằm ngay trong thẻ", () => {
    const h = html({});
    expect(h).toContain("Chưa có hợp đồng");
    expect(h).toContain("Khai hợp đồng");
    for (const t of ["Điều khoản", "Tính phí tháng", "Kênh, host, phòng"]) expect(h).not.toContain(`>${t}</button>`);
    for (const t of ["Kênh, phòng live", "Điều khoản về host", "Tên gian hàng"]) expect(h).not.toContain(t);
    expect(h).toContain("Phòng live");
  });
  test("đã khai: nhãn giá, cam kết các tháng tới, lịch sử gập (có đọc bằng lời) và nút sửa", () => {
    const h = html({ termPeriods: [period({ ...emptyTerms(), fees: [perHour(350_000)] })] });
    expect(h).toContain("350K/giờ");
    expect(h).toContain("Cam kết:");
    expect(h).toContain("Phí theo giờ live: 350K/giờ.");
    expect(h).toContain("Sửa</button>");
  });
});

describe("Bảng hợp đồng các account", () => {
  const ch = (brandId: string): BrandChannel => ({ id: `c-${brandId}`, brandId, platform: "TikTok", shopName: "", shopRef: "", status: "active" }) as BrandChannel;
  const brands = [
    { id: "f", name: "Franklin", contractStatus: "Active" },
    { id: "j", name: "FUJIWA", contractStatus: "Active" },
    { id: "x", name: "JOCKEY", contractStatus: "Completed" },
    { id: "n", name: "NEW", contractStatus: "Active" }
  ] as Brand[];
  const today = new Date().toISOString().slice(0, 10);
  const table = (periods: TermsPeriod[]) =>
    renderToStaticMarkup(React.createElement(ContractsTable, { brands, channels: brands.map((b) => ch(b.id)), periods, today, onPick: () => {} }));
  test("mỗi account một dòng (brand đã dừng không hiện); luật giá trống là lỗi; account chưa khai báo rõ", () => {
    const accident = { ...newRateRule(), weekdays: "all" as const, value: 1.2 };
    const h = table([
      period({ ...emptyTerms(), fees: [perHour(750_000, { rules: [accident] })] }, { id: "1", brandId: "f" }),
      period({ ...emptyTerms(), fees: [perHour(675_000)] }, { id: "2", brandId: "j" })
    ]);
    expect(h).toContain("Franklin");
    expect(h).not.toContain("JOCKEY");
    expect(h).toContain("750K/giờ");
    expect(h).toContain("+ luật giá");
    expect(h).toMatch(/text-rose-300[^>]*>lỗi</);
    expect(h).toContain("chưa có hợp đồng");
    expect(h).not.toContain("Giờ / tháng"); // cam kết là số từng tháng ở Kế Hoạch Tháng (05/12), không ở bảng hợp đồng
  });
});
