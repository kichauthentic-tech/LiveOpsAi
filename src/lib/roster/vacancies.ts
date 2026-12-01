import type { RosterShift } from "./rules";

// "Ca cần người" (01/12): danh sách ca còn thiếu Host / Trợ live để cap gửi nhóm Zalo kêu gọi đăng ký. Cùng định nghĩa "thiếu" với
// nhãn "Cần host / Cần trợ live" talent thấy ở Đăng Ký Ca (migration 0207/0211/0237): ca mở đã có nháp (hoặc mọi ca mở nếu
// `includeUnplanned`) + ca đã chốt còn Upcoming có ca chờ đăng ký đi kèm. Ca không có ca chờ đăng ký thì talent không đăng ký được
// nên không đưa vào để ảnh gửi nhóm không kêu gọi thứ không đăng ký nổi.

export type NeedKind = "host" | "co_host";
export type NeedFilter = "host" | "co_host" | "all";

export interface Vacancy {
  key: string;
  date: string;
  startTime: string;
  endTime: string;
  brandId: string;
  brandName: string;
  platform: string;
  needs: NeedKind[];
  /** Số talent đã báo rảnh ca này (ops thấy ngay ca nào đã có người chờ chọn). */
  registrants: number;
  /** Ca mở chưa ai nháp (trainer chưa xử lý) — chỉ có khi `includeUnplanned`. */
  unplanned: boolean;
}

export function buildVacancies(
  shifts: readonly RosterShift[],
  o: { today: string; from: string; to: string; includeUnplanned?: boolean }
): Vacancy[] {
  const from = o.from > o.today ? o.from : o.today;
  const out: Vacancy[] = [];
  for (const s of shifts) {
    if (s.cancelled || s.date < from || s.date > o.to) continue;
    if (s.kind === "session") {
      if (s.session?.status !== "Upcoming" || !s.finalSlotId || s.segmented) continue;
    } else if (!s.drafted && !o.includeUnplanned) continue;
    const needs: NeedKind[] = [];
    if (!s.hostId) needs.push("host");
    if (!s.coHostId && !s.noAssistant) needs.push("co_host");
    if (needs.length === 0) continue;
    out.push({
      key: s.key,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      brandId: s.brandId,
      brandName: s.brandName,
      platform: s.platform,
      needs,
      registrants: s.registrants.length,
      unplanned: s.kind === "open" && !s.drafted
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.key.localeCompare(b.key));
}

export const filterVacancies = (list: readonly Vacancy[], need: NeedFilter, brandId: string | "all"): Vacancy[] =>
  list.filter((v) => (need === "all" || v.needs.includes(need)) && (brandId === "all" || v.brandId === brandId));

const DOW = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export const vacancyDayLabel = (date: string): string => {
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));
  return `${DOW[d.getUTCDay()]} ${+date.slice(8, 10)}/${+date.slice(5, 7)}`;
};

export const needLabel = (n: NeedKind): string => (n === "host" ? "cần host" : "cần trợ");

/** Tin dán vào nhóm Zalo: nhóm theo ngày, mỗi ca một dòng. */
export function vacancyText(list: readonly Vacancy[], title: string, link?: string): string {
  if (list.length === 0) return `${title}: hiện không còn ca nào thiếu người.`;
  let out = `${title} (${list.length} ca):\n`;
  let last = "";
  for (const v of list) {
    if (v.date !== last) {
      out += `\n${vacancyDayLabel(v.date)}\n`;
      last = v.date;
    }
    out += `• ${v.startTime.slice(0, 5)}–${v.endTime.slice(0, 5)} ${v.brandName} ${v.platform}: ${v.needs.map(needLabel).join(", ")}\n`;
  }
  return `${out}\nĐăng ký ở app → Đăng ký ca.${link ? ` ${link}` : ""}`;
}
