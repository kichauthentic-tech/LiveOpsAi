// Chữ của "Đọc hiệu suất": bản ngắn để chép gửi team và bản đầy đủ gửi cho AI đọc. Không có tên người, lương hay rate.
import { fmtDateVn, fmtNum, fmtVndShort } from "../format";
import { actionsOf, NOTABLE, type DayReading, type Factor, type Reading, type Signal } from "./performanceReading";
import type { ProductPick, ProductReading } from "./productReading";

export const factorValue = (key: Factor["key"], v: number) => {
  if (key === "hours") return `${fmtNum(v)}h`;
  if (key === "viewsPerHour") return fmtNum(v, 0);
  if (key === "aov" || key === "gmvPerView") return fmtVndShort(v);
  return `${fmtNum(v * 100, 2)}%`;
};
export const signalValue = (s: Pick<Signal, "key">, v: number) => (s.key === "err" ? `${fmtNum(v, 2)}%` : s.key === "watch" ? `${fmtNum(v, 0)}s` : fmtNum(v));
export const signed = (change: number) => `${change >= 0 ? "+" : "−"}${fmtNum(Math.abs(change) * 100, 0)}%`;
const money = (v: number) => `${v >= 0 ? "+" : "−"}${fmtVndShort(Math.abs(v))}`;
export const spanOf = (r: Pick<Reading, "from" | "to">) => (r.from === r.to ? fmtDateVn(r.from) : `${fmtDateVn(r.from, false)}–${fmtDateVn(r.to)}`);

/** Một câu: đạt hay hụt so target, do target đặt ra sao và do chạy ra sao. */
export function verdictOf(r: Reading): string {
  const usualText = r.usual == null ? "chưa đủ lịch sử để có mức thường" : `mức thường ${fmtVndShort(r.usual)} (${signed(r.gmv / r.usual - 1)})`;
  if (!r.target) return `Kỳ này không có target, ${usualText}.`;
  const gap = r.gmvOfTarget - r.target;
  const head = `Đạt ${fmtNum((r.gmvOfTarget / r.target) * 100, 0)}% target ${fmtVndShort(r.target)}, ${gap >= 0 ? "dư" : "thiếu"} ${fmtVndShort(Math.abs(gap))}`;
  if (!r.usualOfTarget) return `${head}; ${usualText}.`;
  const level = r.target / r.usualOfTarget;
  const run = r.gmvOfTarget / r.usualOfTarget - 1;
  const levelText =
    level >= 2 ? `target gấp ${fmtNum(level)} lần mức thường` : Math.abs(level - 1) >= NOTABLE ? `target đặt ${level > 1 ? "cao" : "thấp"} hơn mức thường ${fmtNum(Math.abs(level - 1) * 100, 0)}%` : "target sát mức thường";
  const runText = Math.abs(run) >= NOTABLE ? `phiên chạy ${run > 0 ? "trên" : "dưới"} mức thường ${fmtNum(Math.abs(run) * 100, 0)}%` : "phiên chạy đúng mức thường";
  return `${head}: ${levelText}, ${runText}.`;
}

/** Câu thay cho danh sách việc khi không có việc nào: thiếu số KHÁC với "mọi chỉ số ổn". */
export const noActionLine = (r: Reading) =>
  r.factors.length
    ? "Không chỉ số nào xuống quá 10%, giữ cách đang làm."
    : r.orders
      ? "Chưa đủ số để tách theo chỉ số (thiếu lịch sử hoặc thiếu lượt xem)."
      : "Không ra đơn nào nên không tách được theo chỉ số. Kiểm tra ca đã nhập đủ số chưa, rồi giá, tồn kho và giỏ hàng.";

export const streakLine = (d: DayReading) => (d.streak > 1 && d.streakLabel ? `${d.streakLabel} đã xuống quá 10% trong ${d.streak} ngày live liền.` : null);

const actionLine = (a: ReturnType<typeof actionsOf>[number]) => `${a.action}${a.passAt == null ? "" : `. Đạt nếu ${a.label} từ ${factorValue(a.key, a.passAt)} trở lên (vừa rồi ${factorValue(a.key, a.now)})`}`;

export const followLine = (d: DayReading) =>
  d.follow ? `Chấm việc ngày ${fmtDateVn(d.follow.date, false)}: ${d.follow.label} từ ${signed(d.follow.before)} thành ${signed(d.follow.now)} so mức thường, ${d.follow.status}.` : null;

export function teamText(channel: string, r: Reading, day: DayReading | null): string {
  const actions = actionsOf(r);
  return [
    `${channel} · ${spanOf(r)}`,
    `GMV ${fmtVndShort(r.gmv)}. ${verdictOf(r)}`,
    day && followLine(day),
    actions.length ? "Việc phiên sau:" : noActionLine(r),
    ...actions.map((a, i) => `${i + 1}. ${actionLine(a)}`),
    r.enough ? null : `(Mới ${r.orders} đơn, coi là gợi ý.)`
  ].filter(Boolean).join("\n");
}

const productLines = (p: ProductReading) => {
  const names = (list: ProductPick[]) => list.map((x) => `${x.name} (${x.orders} đơn / ${x.impressions} lượt hiển thị)`).join("; ") || "không có";
  return [
    `SẢN PHẨM (file ${p.sessions} phiên của ${p.account}, ${p.orders} đơn):`,
    `Đẩy thêm: ${names(p.more)}`,
    `Giữ đẩy: ${names(p.keep)}`,
    `Giảm thời lượng: ${names(p.less)}`
  ];
};

export function aiContext(channel: string, r: Reading, day: DayReading | null, earlier: Reading[], products: ProductReading | null): string {
  return [
    `ĐỌC HIỆU SUẤT kênh ${channel}, ${spanOf(r)} (${r.phase}). "Mức thường" = ca cùng loại ngày, đúng giai đoạn, trong 3 tháng trước, quy về đúng số giờ kế hoạch.`,
    `GMV ${fmtVndShort(r.gmv)}; target ${fmtVndShort(r.target)}; mức thường ${r.usual == null ? "chưa có" : fmtVndShort(r.usual)}; ${r.orders} đơn; ${fmtNum(r.hours)} giờ; ${r.shifts.length} ca.${r.missing.count ? ` Thêm ${r.missing.count} ca huỷ hoặc chưa có số (target ${fmtVndShort(r.missing.target)}).` : ""}${r.enough ? "" : " Ít đơn, chỉ coi là gợi ý."}`,
    "Công thức: GMV = Giờ live × Views/giờ × LIVE CTR × CTOR × AOV (Shopee: Giờ × Người xem/giờ × Đơn/người xem × ABS). Năm chỉ số tách độc lập; tỷ lệ vào phòng (ERR) chỉ nằm trong Views/giờ.",
    "THEO CHỈ SỐ (tiền GMV chênh so mức thường):",
    ...r.factors.map((f) => `- ${f.label}: ${money(f.money)} (${signed(f.change)}: ${factorValue(f.key, f.now)} so ${factorValue(f.key, f.usual)})${Math.abs(f.change) >= NOTABLE ? `. Hướng kiểm: ${f.reason}; ${f.action}` : ""}`),
    "KHÁN GIẢ (so mức thường):",
    ...r.signals.map((s) => `- ${s.label}: ${signalValue(s, s.now)} so ${signalValue(s, s.usual)} (${signed(s.change)})`),
    "TỪNG CA:",
    ...r.shifts.map((s) => `- ${fmtDateVn(s.date, false)} ${s.time}: GMV ${fmtVndShort(s.gmv)}, target ${fmtVndShort(s.target)}, mức thường ${s.usual == null ? "?" : fmtVndShort(s.usual)}, ${s.orders} đơn${s.worst ? `, yếu nhất ${s.worst.label} ${signed(s.worst.change)}` : ""}`),
    day && streakLine(day),
    day && followLine(day),
    ...(earlier.length ? ["CÁC NGÀY LIVE TRƯỚC:", ...earlier.map((e) => `- ${spanOf(e)}: GMV ${fmtVndShort(e.gmv)}, mức thường ${e.usual == null ? "?" : fmtVndShort(e.usual)}; ${e.factors.filter((f) => Math.abs(f.change) >= NOTABLE).map((f) => `${f.label} ${signed(f.change)}`).join(", ") || "không chỉ số nào lệch quá 10%"}`)] : []),
    ...(products ? productLines(products) : [])
  ].filter(Boolean).join("\n");
}

export const AI_QUESTION =
  "Đọc bản ĐỌC HIỆU SUẤT này như người điều hành live. Trả đúng 4 mục, mỗi ý một dòng ngắn: **Được**; **Hỏng**; **Vì sao**; **Việc phiên sau** (tối đa 3 việc, ghi ai làm: host, trợ hay vận hành, và đạt nếu chỉ số nào từ bao nhiêu). Ở mục Vì sao: [chắc] chỉ dùng cho câu đọc thẳng từ số (chỉ số nào làm mất bao nhiêu tiền); mọi giải thích tại sao chỉ số đó lệch là [nghi]; thiếu số thì ghi [chưa đủ số]. Không nối hai chỉ số thành nhân quả nếu công thức không nối; không đoán host đã nói gì hay giá bán.";
