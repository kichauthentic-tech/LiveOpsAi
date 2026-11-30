import type { AffiliateActualEntry } from "../../types";
import type { AdsDayRow } from "../ads/adsTracking";
import { entryStatus, parseDayLabel } from "./plan";

// Ads creator của phiên Affiliate lấy từ Ads theo ngày (0184, cột "Creator" phần thực tế của sheet Daily Ads Report) — user
// 01/12: "khỏi điền tay". Sheet chỉ có SỐ THEO NGÀY, không theo phiên ⇒ chỉ gán khi ngày đó có ĐÚNG MỘT phiên creator đã live
// (sau khi gộp restart). Ngày có ≥2 phiên thì không chia đoán — để ops điền tay. Phiên đã có Ads cost (ops gõ) giữ nguyên.

export function fillCreatorAdsFromDaily<T extends AffiliateActualEntry>(entries: T[], days: AdsDayRow[]): T[] {
  const creatorAdsByDate = new Map<string, number>();
  for (const d of days) {
    const v = d.actual?.creator;
    if (v != null && v > 0) creatorAdsByDate.set(d.date, v);
  }
  if (creatorAdsByDate.size === 0) return entries;
  const doneByDate = new Map<string, number>();
  for (const e of entries) {
    const d = parseDayLabel(e.liveDateLabel);
    if (d && entryStatus(e) === "done") doneByDate.set(d, (doneByDate.get(d) ?? 0) + 1);
  }
  return entries.map((e) => {
    if (e.adsCost != null || entryStatus(e) !== "done") return e;
    const d = parseDayLabel(e.liveDateLabel);
    const ads = d ? creatorAdsByDate.get(d) : undefined;
    return d && ads != null && doneByDate.get(d) === 1 ? { ...e, adsCost: ads } : e;
  });
}
