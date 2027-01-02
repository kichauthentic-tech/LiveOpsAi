// Lưu ý ca (0279): hết hàng, cần đẩy, CTKM và lưu ý của một brand × sàn trong ngày. Trợ live, host đọc ở Ca của tôi; OPS, trainer ghi ở
// Bảng Vận Hành. Dòng "từ sàn" do lần lấy số từ Seller Center tạo (skill cap-nhat-so-lieu-thang, mục Lưu ý ca), dán vào cùng ô ghi.
import type { LiveSession } from "../types";
import { isScheduleOnly, platformOf, type ReportPlatform } from "./reportPlatform";

export type ShiftNoteKind = "out" | "push" | "deal" | "note";
export type ShiftNoteSource = "manual" | "shop" | "team";

export interface ShiftNote {
  id: string;
  brandId: string;
  platform: ReportPlatform;
  kind: ShiftNoteKind;
  body: string;
  fromDate: string;
  toDate: string;
  source: ShiftNoteSource;
  /** Giờ lấy số từ sàn (chỉ dòng `shop`). */
  dataAt: string | null;
  sortNo: number;
  byName: string;
  createdAt: string;
  wrongByName: string | null;
}

/** Thứ tự hiện trên màn: thứ dễ nói sai với khách đứng trước. */
export const NOTE_KINDS: ShiftNoteKind[] = ["out", "push", "deal", "note"];
export const NOTE_KIND_LABEL: Record<ShiftNoteKind, string> = { out: "Hết hàng", push: "Cần đẩy", deal: "CTKM, deal", note: "Lưu ý" };
export const NOTE_KIND_DOT: Record<ShiftNoteKind, string> = { out: "bg-rose-400", push: "bg-emerald-400", deal: "bg-amber-400", note: "bg-sky-400" };
export const NOTE_MAX = 300;

/** Các dòng đang áp dụng cho một kênh trong một ngày, đúng thứ tự hiện. */
export function notesFor(notes: readonly ShiftNote[], brandId: string, platform: string, date: string): ShiftNote[] {
  const src = (n: ShiftNote) => (n.source === "team" ? 0 : n.source === "manual" ? 1 : 2);
  return notes
    .filter((n) => n.brandId === brandId && n.platform === platform && n.fromDate <= date && n.toDate >= date)
    .sort((a, b) => NOTE_KINDS.indexOf(a.kind) - NOTE_KINDS.indexOf(b.kind) || src(a) - src(b) || a.sortNo - b.sortNo || a.createdAt.localeCompare(b.createdAt));
}

export const groupNotes = (list: readonly ShiftNote[]) =>
  NOTE_KINDS.map((kind) => ({ kind, items: list.filter((n) => n.kind === kind) })).filter((g) => g.items.length > 0);

export interface NoteChannel {
  key: string;
  brandId: string;
  brandName: string;
  platform: ReportPlatform;
  /** Kênh có ca trong ngày đang xem. */
  hasShift: boolean;
  /** Người đang xem có ca ở kênh này trong ngày đang xem. */
  mine: boolean;
}

export const noteChannelKey = (brandId: string, platform: ReportPlatform) => `${brandId}|${platform}`;

export const shiftDay = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/**
 * Kênh chọn được trong bản tin: mọi kênh có ca trong vòng 14 ngày quanh ngày xem, và kênh đang có lưu ý. Không lấy riêng theo ca của người
 * xem: lịch đổi mà OPS chưa kịp sửa thì người live thay vẫn mở đúng kênh được (user 03/01). Kênh của mình đứng trước, rồi kênh có ca hôm đó.
 */
export function noteChannels(sessions: readonly LiveSession[], notes: readonly ShiftNote[], date: string, mineIds: ReadonlySet<string> = new Set()): NoteChannel[] {
  const from = shiftDay(date, -14), to = shiftDay(date, 14);
  const names = new Map(sessions.map((s) => [s.brandId, s.brandName]));
  const m = new Map<string, NoteChannel>();
  const at = (brandId: string, platform: ReportPlatform) => {
    const key = noteChannelKey(brandId, platform);
    if (!m.has(key)) m.set(key, { key, brandId, brandName: names.get(brandId) ?? "", platform, hasShift: false, mine: false });
    return m.get(key)!;
  };
  for (const s of sessions) {
    if (s.status === "Cancelled" || isScheduleOnly(s) || s.date < from || s.date > to) continue;
    const c = at(s.brandId, platformOf(s));
    if (s.date === date) {
      c.hasShift = true;
      if (mineIds.has(s.id)) c.mine = true;
    }
  }
  for (const n of notes) if (names.has(n.brandId)) at(n.brandId, n.platform);
  const rank = (c: NoteChannel) => (c.mine ? 0 : c.hasShift ? 1 : 2);
  return [...m.values()].sort((a, b) => rank(a) - rank(b) || a.brandName.localeCompare(b.brandName, "vi") || a.platform.localeCompare(b.platform));
}

/** Ngày mở sẵn: ngày của ca đang live hoặc ca tới nếu không xa quá ngày mai (ca qua đêm giữ ngày của ca), còn lại là hôm nay. */
export const defaultNoteDate = (shiftDate: string | undefined, today: string) => (shiftDate && shiftDate <= shiftDay(today, 1) ? shiftDate : today);

const PREFIX: [RegExp, ShiftNoteKind][] = [
  [/^(hết hàng|hết size|hết màu|hết mã|out of stock|oos)$/, "out"],
  [/^(cần đẩy|đẩy|push|cần push|mã đẩy|mã push)$/, "push"],
  [/^(ctkm|ctkm, deal|km|deal|khuyến mãi|voucher|quà|quà tặng|flash sale)$/, "deal"],
  [/^(lưu ý|note|ghi chú)$/, "note"]
];
const kindOfPrefix = (s: string) => PREFIX.find(([re]) => re.test(s.trim().toLowerCase()))?.[1];

// Không có nhãn đầu dòng thì đoán theo chữ trong câu; OPS đổi được loại trước khi lưu. "Hết ngày", "hết hạn" không phải hết hàng.
function guessKind(line: string): ShiftNoteKind {
  const s = line.toLowerCase();
  if (/hết (hàng|size|màu|mã|sạch|[sml]\b|x{1,2}l\b|\d{2}\b)|cháy hàng|out of stock/.test(s)) return "out";
  if (/(?<!\p{L})(push|đẩy)(?!\p{L})/u.test(s)) return "push";
  if (/voucher|deal|flash|freeship|ctkm|tặng|giảm|mua \d/.test(s)) return "deal";
  return "note";
}

export interface DraftLine {
  kind: ShiftNoteKind;
  body: string;
}
export interface ParsedNotes {
  lines: DraftLine[];
  /** Có khi đoạn dán là bản lấy từ sàn: thay toàn bộ dòng từ sàn cũ của đúng kênh này. */
  shop?: { brandName: string; platform: ReportPlatform; dataAt: string };
}

// Dòng đầu của bản lấy từ sàn: "SỐ TỪ SÀN | VERA | TikTok | 2027-01-03 00:18" (giờ Việt Nam).
const SHOP_HEAD = /^SỐ TỪ SÀN\s*\|\s*(.+?)\s*\|\s*(TikTok|Shopee)\s*\|\s*(\d{4}-\d\d-\d\d) (\d\d:\d\d)$/i;

/** Tách tin Zalo hoặc bản lấy từ sàn: mỗi dòng một ý, nhận nhãn đầu dòng ("Hết hàng: …") hoặc nhãn đứng riêng một dòng cho các dòng sau. */
export function parseNotes(text: string): ParsedNotes {
  const lines: DraftLine[] = [];
  let shop: ParsedNotes["shop"];
  let section: ShiftNoteKind | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^(?:\p{Extended_Pictographic}|\uFE0F|[\s•●▪*–—-])+/u, "").replace(/\s+/g, " ").trim();
    if (!line) continue;
    const head = line.match(SHOP_HEAD);
    if (head && lines.length === 0) {
      shop = { brandName: head[1], platform: /shopee/i.test(head[2]) ? "Shopee" : "TikTok", dataAt: `${head[3]}T${head[4]}:00+07:00` };
      continue;
    }
    const alone = kindOfPrefix(line.replace(/:$/, ""));
    if (alone) {
      section = alone;
      continue;
    }
    const at = line.indexOf(":");
    const tagged = at > 0 ? kindOfPrefix(line.slice(0, at)) : undefined;
    const body = (tagged ? line.slice(at + 1).trim() : line).slice(0, NOTE_MAX);
    if (body) lines.push({ kind: tagged ?? section ?? guessKind(line), body });
  }
  return { lines, shop };
}

/** Các dòng lưu ý của một kênh trong tin Zalo. Dòng đang bị báo chưa đúng không gửi đi. */
export function notesToText(list: readonly ShiftNote[]): string[] {
  return groupNotes(list.filter((n) => !n.wrongByName)).flatMap((g) => [`${NOTE_KIND_LABEL[g.kind]}:`, ...g.items.map((n) => `- ${n.body}`)]);
}

/** Giờ lấy số gần nhất trong danh sách (dòng `shop`). */
export const shopDataAt = (list: readonly ShiftNote[]): string | null => list.find((n) => n.source === "shop")?.dataAt ?? null;

/** "00:18 03/01" theo giờ Việt Nam. */
export function fmtNoteTime(iso: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3600_000).toISOString();
  return `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
}
