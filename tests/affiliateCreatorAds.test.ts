// Ads creator của phiên Affiliate lấy từ Ads theo ngày (user 01/12 "khỏi điền tay"). Số CROCS T11 từ sheet Daily Ads Report.
// Chạy: npx vitest run tests/affiliateCreatorAds.test.ts
import { expect, test } from "vitest";
import type { AdsDayRow } from "../src/lib/ads/adsTracking";
import type { AffiliateActualEntry } from "../src/types";
import { fillCreatorAdsFromDaily } from "../src/lib/affiliate/creatorAds";

const entry = (e: Partial<AffiliateActualEntry>): AffiliateActualEntry => ({ brandId: "b", periodMonth: "2026-11-01", creatorName: "?", status: "done", directGmv: 1, ...e });
const day = (date: string, creator: number | null): AdsDayRow => ({
  date, ttsTarget: null, note: null,
  target: { total: null, live: null, product: null, creator: null },
  actual: { total: null, live: null, product: null, creator }
} as unknown as AdsDayRow);

test("Ads creator theo ngày gán vào phiên duy nhất của ngày; phiên đã có Ads, ngày ≥2 phiên, phiên chưa live giữ nguyên", () => {
  const out = fillCreatorAdsFromDaily(
    [
      entry({ creatorName: "Khói", liveDateLabel: "9/11/2026" }),
      entry({ creatorName: "Mạnh Ka", liveDateLabel: "25/11/2026", adsCost: 1_500_000 }), // ops đã gõ ⇒ giữ
      entry({ creatorName: "A", liveDateLabel: "12/11/2026" }),
      entry({ creatorName: "B", liveDateLabel: "12/11/2026" }), // 2 phiên cùng ngày ⇒ không chia đoán
      entry({ creatorName: "Khói", liveDateLabel: "24/11/2026", status: "planned" }),
      entry({ creatorName: "Khói", liveDateLabel: "20/11/2026" }) // ngày không có số Ads creator
    ],
    [day("2026-11-09", 9_700_000), day("2026-11-12", 3_000_000), day("2026-11-24", 8_030_877), day("2026-11-25", 1_600_000), day("2026-11-20", null)]
  );
  expect(out.map((e) => e.adsCost)).toEqual([9_700_000, 1_500_000, undefined, undefined, undefined, undefined]);
});
