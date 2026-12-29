import { byLang, t } from "./displayLang";
import type { SchedulePlatform } from "./reportPlatform";
// Lịch camp cố định, áp dụng cho mọi brand. Luật chung bên dưới, TRỪ các tháng sàn công bố lịch khác (CALENDAR_EXCEPTIONS).
// Mọi hàm đọc lịch đều bắt buộc truyền `platform`: TikTok và Shopee có thể khác nhau trong cùng một ngày.
// D-Day: ngày double-day (1-1, 2-2, ..., 12-12), kéo dài 3 ngày là D-Day, D-Day-1, D-Day-2.
// Mid-Month: 13-14-15 hàng tháng. Pay Day: 23-24-25 hàng tháng.
export type CampaignDayType = "dday" | "midmonth" | "payday";

export interface CampaignDayInfo {
  type: CampaignDayType;
  label: string;
  shortLabel: string;
  /** Nhãn dài hiển thị trên dải banner bao trùm cả 3 ngày. */
  bannerLabel: string;
  /** Vị trí của ngày này trong dải camp: 0 = ngày mở màn, spanLength-1 = ngày chốt. */
  spanIndex: number;
  /** Tổng số ngày của dải camp (3 với luật chung; đợt ngoại lệ có thể dài hơn). */
  spanLength: number;
}

const CAMP_SPAN_DAYS = 3;

const toUTCms = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

export interface CampaignWindow {
  type: CampaignDayType;
  /** Ngày đầu / ngày cuối trong tháng. */
  from: number;
  to: number;
  /** Tên riêng của đợt (thay tên Mid-Month / Pay Day / D-Day). */
  name?: string;
  /** Đợt D-Day không kết thúc bằng ngày đôi (pre-sale): vị trí cố định thay cho thứ tự ngày — xem `ddayPosition`. */
  ddayPosition?: number;
}

/**
 * Tháng sàn công bố lịch riêng: danh sách đợt THAY CẢ THÁNG (ngày ngoài danh sách là ngày thường, kể cả ngày đôi).
 * Nguồn: lịch chiến dịch TikTok Shop Quý 1/2027 (Tết). Shopee không đổi. Bản SQL: private.plan_camp_bucket (migration 0277, 0278) —
 * sửa bảng này thì sửa cả ở đó.
 */
export const CALENDAR_EXCEPTIONS: Partial<Record<SchedulePlatform, Record<string, CampaignWindow[]>>> = {
  TikTok: {
    // Không có đợt 1.1 (29/12): 30–31/12 là ngày thường.
    "2026-12": [
      { type: "dday", from: 10, to: 12 },
      { type: "midmonth", from: 13, to: 15 },
      { type: "payday", from: 23, to: 25 }
    ],
    "2027-01": [{ type: "midmonth", from: 13, to: 25, name: "Sắm Tết" }],
    "2027-02": [
      { type: "payday", from: 24, to: 25 },
      { type: "dday", from: 26, to: 28, name: "3.3 Pre-sale", ddayPosition: 0 }
    ],
    "2027-03": [
      { type: "dday", from: 1, to: 3 },
      { type: "midmonth", from: 13, to: 15 },
      { type: "payday", from: 24, to: 25 }
    ]
  }
};

const exceptionWindows = (month: string, platform: SchedulePlatform): CampaignWindow[] | undefined => CALENDAR_EXCEPTIONS[platform]?.[month];

const TYPE_NAME: Record<Exclude<CampaignDayType, "dday">, string> = { midmonth: "Mid-Month", payday: "Pay Day" };

function exceptionInfo(w: CampaignWindow, m: number, d: number): CampaignDayInfo {
  const range = `${w.from}-${w.to}`;
  const base = { type: w.type, spanIndex: d - w.from, spanLength: w.to - w.from + 1 };
  if (w.name) return { ...base, label: `${w.name} (${range})`, shortLabel: w.name, bannerLabel: `${w.name.toUpperCase()} · ${range}` };
  if (w.type === "dday") return { ...base, label: `D-Day ${m}/${m}`, shortLabel: "D-Day", bannerLabel: `D-DAY ${m}.${m} · ${range}/${m}` };
  const name = TYPE_NAME[w.type];
  return { ...base, label: `${name} Sale (${range})`, shortLabel: name, bannerLabel: `${name.toUpperCase()} SALE · ${range}` };
}

// dateStr: "YYYY-MM-DD"
export function getCampaignDayInfo(dateStr: string, platform: SchedulePlatform): CampaignDayInfo | null {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return null;

  const windows = exceptionWindows(dateStr.slice(0, 7), platform);
  if (windows) {
    const w = windows.find((x) => d >= x.from && d <= x.to);
    return w ? exceptionInfo(w, m, d) : null;
  }

  if (d >= 13 && d <= 15) {
    return {
      type: "midmonth",
      label: "Mid-Month Sale (13-15)",
      shortLabel: "Mid-Month",
      bannerLabel: "MID-MONTH SALE · 13-15",
      spanIndex: d - 13,
      spanLength: CAMP_SPAN_DAYS
    };
  }
  if (d >= 23 && d <= 25) {
    return {
      type: "payday",
      label: "Pay Day Sale (23-25)",
      shortLabel: "Pay Day",
      bannerLabel: "PAY DAY SALE · 23-25",
      spanIndex: d - 23,
      spanLength: CAMP_SPAN_DAYS
    };
  }

  // D-Day window = [D-Day - 2, D-Day]. Tính bằng mốc thời gian thực để tự xử lý
  // trường hợp D-Day 1/1 có D-Day-1/D-Day-2 rơi vào 30-31/12 năm trước.
  const dateMs = toUTCms(y, m, d);
  for (let yearOffset = -1; yearOffset <= 1; yearOffset++) {
    for (let ddMonth = 1; ddMonth <= 12; ddMonth++) {
      const ddayMs = toUTCms(y + yearOffset, ddMonth, ddMonth);
      const diffDays = Math.round((ddayMs - dateMs) / 86400000);
      if (diffDays >= 0 && diffDays <= 2) {
        const startDay = ddMonth - 2;
        // Dải luôn nằm trong 1 tháng trừ D-Day 1/1 (bắt đầu 30/12 năm trước).
        const rangeLabel = startDay >= 1 ? `${startDay}-${ddMonth}/${ddMonth}` : `30/12-1/1`;
        return {
          type: "dday",
          label: `D-Day ${ddMonth}/${ddMonth}`,
          shortLabel: "D-Day",
          bannerLabel: `D-DAY ${ddMonth}.${ddMonth} · ${rangeLabel}`,
          spanIndex: CAMP_SPAN_DAYS - 1 - diffDays,
          spanLength: CAMP_SPAN_DAYS
        };
      }
    }
  }
  return null;
}

/**
 * Vị trí ngày trong đợt D-Day của lịch cố định (04/12/2026): 0 = D-2, 1 = D-1, 2 = ngày đôi; -1 nếu không phải ngày D-Day.
 * Loại ngày "dday" gộp cả 3 ngày — tháng nào cũng đủ 3 ngày thì không sao, nhưng tháng 1 chỉ có 1/1 (ngày đôi) và 31/1 (D-2 của
 * 2.2), tháng 12 có 30–31/12 (D-2, D-1 của 1.1) ⇒ 31/1 bị chấm như ngày đôi. Đo thật T6–T11/2026 (GMV/giờ ÷ ngày thường):
 * VERA Shopee D-2 ×0,97 · D-1 ×4,3 · ngày đôi ×5,9; VERA TikTok 1,22 / 1,51 / 2,04; CROCS 1,40 / 1,47 / 1,43.
 */
export function ddayPosition(dateStr: string, platform: SchedulePlatform): number {
  const info = getCampaignDayInfo(dateStr, platform);
  if (!info || info.type !== "dday") return -1;
  const day = Number(dateStr.slice(8, 10));
  const fixed = exceptionWindows(dateStr.slice(0, 7), platform)?.find((w) => day >= w.from && day <= w.to)?.ddayPosition;
  return fixed ?? info.spanIndex;
}

/** Vị trí 0..2 (mở màn / giữa / chốt) trong đợt — đợt dài hơn 3 ngày chia đều làm ba. */
export const campPosition = (info: CampaignDayInfo): number =>
  info.spanLength <= CAMP_SPAN_DAYS ? info.spanIndex : Math.floor((info.spanIndex * CAMP_SPAN_DAYS) / info.spanLength);
export const DDAY_POSITION_LABEL = ["D-2", "D-1", "ngày đôi"] as const;

export const CAMPAIGN_DAY_STYLES: Record<
  CampaignDayType,
  { badge: string; ring: string; cell: string; dot: string; text: string; banner: string; glow: string }
> = {
  dday: {
    badge: "bg-rose-600 text-white",
    ring: "ring-1 ring-inset ring-rose-500/70",
    // `cell` = nền phủ CẢ ô ngày thuộc dải camp (không phải badge nhỏ trong ô) — cùng với `ring`
    // làm 3 ngày của đợt camp đọc ra như một khối liền dưới dải banner. Dark mode cần opacity/màu
    // đậm hơn light mode nhiều vì nền cell tối (slate-900) đã gần trùng amber/rose-950 mờ.
    cell: "bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700/80",
    dot: "bg-rose-500",
    text: "text-rose-400",
    banner: "bg-gradient-to-r from-rose-600 via-red-500 to-orange-500",
    glow: "shadow-rose-500/40"
  },
  midmonth: {
    badge: "bg-amber-600 text-white",
    ring: "ring-1 ring-inset ring-amber-500/70",
    cell: "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700/80",
    dot: "bg-amber-500",
    text: "text-amber-400",
    banner: "bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600",
    glow: "shadow-amber-500/40"
  },
  payday: {
    badge: "bg-violet-600 text-white",
    ring: "ring-1 ring-inset ring-violet-500/70",
    cell: "bg-violet-50 dark:bg-violet-950/50 border-violet-300 dark:border-violet-700/80",
    dot: "bg-violet-500",
    text: "text-violet-400",
    banner: "bg-gradient-to-r from-violet-600 via-fuchsia-600 to-purple-600",
    glow: "shadow-violet-500/40"
  }
};

export type CampDayBucket = CampaignDayType | "daily";
export const CAMP_DAY_BUCKET_ORDER: CampDayBucket[] = ["dday", "midmonth", "payday", "daily"];
export const CAMP_DAY_BUCKET_LABEL: Record<CampDayBucket, string> = byLang(() => ({
  dday: "D-Day (double-day)",
  midmonth: "Mid-Month (13-15)",
  payday: "Pay Day (23-25)",
  daily: t("Daily (ngày thường)", "Daily (regular days)")
}));

/** Nhãn nhóm ngày của một kênh trong một tháng ("YYYY-MM"): đợt có tên riêng thì dùng tên đó ("Sắm Tết (13-25)"). */
export function campBucketLabel(bucket: CampDayBucket, month: string, platform: SchedulePlatform): string {
  const w = exceptionWindows(month.slice(0, 7), platform)?.find((x) => x.type === bucket && x.name);
  return w ? `${w.name} (${w.from}-${w.to})` : CAMP_DAY_BUCKET_LABEL[bucket];
}

/** Bảng tên loại ngày của một màn, thay tên nhóm có đợt đặt tên riêng trong tháng đó (TikTok 1/2027: Mid-Month → "Sắm Tết"). */
export function campNames<T extends Partial<Record<CampDayBucket, string>>>(base: T, month: string, platform: SchedulePlatform): T {
  const named = exceptionWindows(month.slice(0, 7), platform)?.filter((w) => w.name);
  return named?.length ? { ...base, ...Object.fromEntries(named.map((w) => [w.type, w.name])) } : base;
}

// Chuyển từ dataraw/creatorLivePerfMetrics.ts (2026-09-18) để lib/performance/targetAllocation.ts
// import được mà không kéo theo supabaseClient — module thuần phải chạy trong unit test không có
// import.meta.env.
// Khung camp Report Tháng có thể bị ghi đè theo brand+tháng (migration 0071, loại B) — override
// giữ nguyên type "dday"/"midmonth"/"payday" nhưng đổi khoảng ngày; không đụng đến
// getCampaignDayInfo (dùng chung cho Calendar/Ribbon toàn hệ thống).
//
// Ngữ nghĩa THAY THẾ (user chốt 2026-09-19): camp nào đã nhập tay thì camp đó CHỈ tính đúng khoảng
// nhập — lịch cố định của camp đó bị bỏ. Camp không nhập tay mới dùng lịch cố định. Trước đây là
// "cộng thêm": nhập Mid 10–12 thì 10–12 lẫn 13–15 đều thành Mid → Report gom 6 ngày vào 1 ô camp,
// vênh với target.
export interface CampRangeOverride {
  start: string; // "YYYY-MM-DD"
  end: string;
}
export type CampOverrides = Partial<Record<CampaignDayType, CampRangeOverride>>;

const hasRange = (r?: CampRangeOverride): r is CampRangeOverride => !!(r?.start && r?.end);

export function resolveCampBucketType(dateStr: string, platform: SchedulePlatform, overrides?: CampOverrides): CampDayBucket {
  if (overrides) {
    for (const type of ["dday", "midmonth", "payday"] as CampaignDayType[]) {
      const range = overrides[type];
      if (hasRange(range) && dateStr >= range.start && dateStr <= range.end) return type;
    }
  }
  const fixed = getCampaignDayInfo(dateStr, platform)?.type;
  // Ngày rơi vào lịch cố định của một camp đã bị ghi đè → không còn là camp đó nữa.
  if (fixed && overrides && hasRange(overrides[fixed])) return "daily";
  return fixed ?? "daily";
}


/**
 * Khung camp HIỆU LỰC của một brand-tháng — MỘT luật cho mọi màn (audit workflow 2026-10-04 #8): khung của Kế Hoạch
 * Tháng (sửa được cả khi đã chốt), thiếu khung nào thì lịch cố định. Gộp cấu hình 06/10: tháng KHÔNG có kế hoạch không
 * còn ô nhập khung camp ở Nhập Ads — muốn lệch lịch cố định thì lập Kế Hoạch Tháng cho tháng đó (một chỗ nhập).
 */
export function effectiveCamp(planCamp: CampOverrides | null | undefined): CampOverrides {
  return planCamp ? { ...planCamp } : {};
}
