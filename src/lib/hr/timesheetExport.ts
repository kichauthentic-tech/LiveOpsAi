// File Excel bảng chấm công của HCNS — cùng bố cục với tab "Công MM/YYYY" mà Apps Script dựng trên Google Sheet
// (scripts/sheets/WorkingFileSync.gs, renderTimesheet_): người làm cả hai vai có 2 dòng Host / Trợ nên giờ đêm tách sẵn theo vai.
// Chỉ GIỜ, không có tiền. Tổng dòng / tổng cột là công thức để HCNS sửa tay thì số tự chạy theo.
import type { PaperSize, Workbook, Worksheet } from "exceljs";
import { NIGHT_OT } from "../nightOt";
import { CONFIRM_LABEL, confirmState, type TimesheetConfirm } from "./confirm";
import { accountMinutes, type HrLine, type HrMonth, type HrPerson } from "./timesheet";

// Màu chép từ THEME + renderTimesheet_ của Apps Script.
const COLOR = { text: "FF18181B", faint: "FF5E5E66", border: "FFDEDFE3", head: "FFF1F1EE", zebra: "FFF7F7F5", worked: "FFE3F2EA", total: "FFE8EEFC", input: "FFFFF7D6", danger: "FFC42630", success: "FF0F7B4F" };
/** A3 — 31 cột ngày xuống A4 thì chữ còn quá nhỏ. ExcelJS không khai A3 trong enum PaperSize. */
const A3 = 8 as unknown as PaperSize;
const FONT = "Arial";
const HOURS = "#,##0.0#";
const THU = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const thuOf = (date: string) => THU[new Date(`${date}T00:00:00Z`).getUTCDay()];
const roleText = (r: HrLine["role"]) => (r === "host" ? "Host" : "Trợ");
const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
const thin = { style: "thin" as const, color: { argb: COLOR.border } };
const box = { top: thin, bottom: thin, left: thin, right: thin };
/** Chia phút ra giờ không làm tròn: làm tròn từng ô rồi cộng sẽ lệch tổng. */
const hr = (min: number) => min / 60;

/** 1 → "A", 28 → "AB". */
const col = (n: number): string => (n > 26 ? col(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(65 + ((n - 1) % 26));

interface RoleRow {
  p: HrPerson;
  stt: number;
  role: HrLine["role"];
  lines: HrLine[];
  first: boolean;
  span: number;
}

function roleRows(people: HrPerson[]): RoleRow[] {
  const sorted = [...people].sort((a, b) => Number(a.hostMinutes === 0) - Number(b.hostMinutes === 0) || (a.fullName || a.name).localeCompare(b.fullName || b.name, "vi"));
  return sorted.flatMap((p, i) => {
    const roles = (["host", "co_host"] as const).map((role) => ({ role, lines: p.lines.filter((l) => l.role === role) })).filter((x) => x.lines.length > 0);
    return roles.map((x, k) => ({ p, stt: i + 1, ...x, first: k === 0, span: roles.length }));
  });
}

function timesheet(wb: Workbook, data: HrMonth, month: string, confirms: TimesheetConfirm[]) {
  const sentBy = new Map(confirms.map((c) => [c.talentId, c]));
  /** Ô Xác nhận + Ghi chú: kết quả talent gửi trên app; chưa gửi thì để trống cho HCNS điền. */
  const answer = (p: HrPerson): [string, string] => {
    const sent = sentBy.get(p.talentId);
    const state = confirmState(p, sent);
    if (!sent || state === "none") return ["", ""];
    if (state === "confirmed") return ["✓", ""];
    const notes = sent.disputes.map((d) => {
      const l = p.lines.find((x) => x.sessionId === d.sessionId);
      return `${l ? `${l.date.slice(8, 10)}/${l.date.slice(5, 7)} ${l.start}: ` : ""}${d.note}`;
    });
    return [CONFIRM_LABEL[state], notes.join("; ")];
  };
  const [y, m] = month.split("-").map(Number);
  const mm = String(m).padStart(2, "0");
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const FIX = ["STT", "Họ tên", "Tên gọi", "Vai", "Số ca"];
  const TAIL = ["Giờ công", "Giờ đêm", "Giờ quy đổi (cộng đêm)", "OT (giờ)", "Về sớm (giờ)", "Trễ (giờ)", "Xác nhận", "Ghi chú HCNS"];
  const F = FIX.length;
  const W = F + days + TAIL.length;
  const at = (label: string) => F + days + TAIL.indexOf(label) + 1;
  const dayFrom = col(F + 1);
  const dayTo = col(F + days);

  const ws = wb.addWorksheet(`Công ${mm}-${y}`, {
    views: [{ state: "frozen", xSplit: 3, ySplit: 6, showGridLines: false }],
    pageSetup: { paperSize: A3, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "5:6", margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
    properties: { tabColor: { argb: COLOR.success } }
  });
  [5, 25, 13, 7, 7, ...Array(days).fill(5.3), 10, 9, 12, 9, 9, 9, 10, 30].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const title = ws.getCell("A1");
  title.value = `BẢNG CHẤM CÔNG LIVESTREAM — THÁNG ${m}/${y}`;
  title.font = { name: FONT, size: 15, bold: true, color: { argb: COLOR.text } };
  const pct = (r: HrLine["role"]) => `${roleText(r).toLowerCase()} +${NIGHT_OT[r].pct}%`;
  ws.getCell("A2").value = `Kỳ công: 01/${mm}/${y} – ${days}/${mm}/${y} · Đơn vị: giờ · Giờ công = giờ ca theo lịch + OT − về sớm − trễ. Người làm cả host lẫn trợ có 2 dòng.`;
  ws.getCell("A3").value = `Giờ đêm = phần giờ làm host ${NIGHT_OT.host.label} / trợ ${NIGHT_OT.co_host.label}, đã nằm trong Giờ công. Giờ quy đổi = Giờ công + phần cộng giờ đêm (${pct("host")}, ${pct("co_host")}), dùng cho người hưởng lương theo giờ.`;
  for (const c of ["A2", "A3"]) ws.getCell(c).font = { name: FONT, size: 9, color: { argb: COLOR.faint } };

  const date = (d: number) => `${month}-${String(d).padStart(2, "0")}`;
  const dayList = Array.from({ length: days }, (_, i) => i + 1);
  ws.getRow(5).values = [...FIX, ...dayList, ...TAIL];
  ws.getRow(6).values = [...FIX.map(() => ""), ...dayList.map((d) => thuOf(date(d))), ...TAIL.map(() => "")];
  ws.getRow(5).height = 22;
  ws.getRow(6).height = 20;
  for (let c = 1; c <= W; c++) {
    for (const r of [5, 6]) {
      const cell = ws.getCell(r, c);
      const sunday = c > F && c <= F + days && thuOf(date(c - F)) === "CN";
      cell.font = { name: FONT, size: 9, bold: true, color: { argb: sunday ? COLOR.danger : COLOR.text } };
      cell.fill = fill(COLOR.head);
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = box;
    }
    if (c <= F || c > F + days) ws.mergeCells(5, c, 6, c);
  }

  const rows = roleRows(data.people);
  const TOP = 7;
  rows.forEach((x, i) => {
    const r = TOP + i;
    const sum = (pick: (l: HrLine) => number) => x.lines.reduce((a, l) => a + pick(l), 0);
    const dayMin = dayList.map((d) => x.lines.filter((l) => l.date === date(d)).reduce((a, l) => a + l.minutes, 0));
    const work = hr(sum((l) => l.minutes));
    const night = hr(sum((l) => l.night));
    const up = NIGHT_OT[x.role].pct / 100;
    const row = ws.getRow(r);
    row.height = 19;
    row.values = [
      x.first ? x.stt : "", x.first ? x.p.fullName || x.p.name : "", x.first ? x.p.name : "", roleText(x.role), new Set(x.lines.map((l) => l.sessionId)).size,
      ...dayMin.map((min) => (min ? hr(min) : null)),
      { formula: `SUM(${dayFrom}${r}:${dayTo}${r})`, result: work },
      night || null,
      { formula: `${col(at("Giờ công"))}${r}+${col(at("Giờ đêm"))}${r}*${up}`, result: work + night * up },
      hr(sum((l) => l.ot)) || null, hr(sum((l) => l.early)) || null, hr(sum((l) => l.late)) || null, ...(x.first ? answer(x.p) : ["", ""])
    ];
    for (let c = 1; c <= W; c++) {
      const cell = ws.getCell(r, c);
      const isDay = c > F && c <= F + days;
      const weekend = isDay && ["T7", "CN"].includes(thuOf(date(c - F)));
      const bg = isDay && dayMin[c - F - 1] ? COLOR.worked
        : weekend ? COLOR.head
        : c === at("Giờ công") || c === at("Giờ quy đổi (cộng đêm)") ? COLOR.total
        : c >= at("Xác nhận") ? COLOR.input
        : x.stt % 2 ? null : COLOR.zebra;
      if (bg) cell.fill = fill(bg);
      cell.border = box;
      cell.font = { name: FONT, size: isDay ? 9 : 10, bold: c === at("Giờ công") || c === at("Giờ quy đổi (cộng đêm)"), color: { argb: COLOR.text } };
      cell.alignment = { vertical: "middle", horizontal: c === 2 || c === 3 || c === W ? "left" : c > F + days ? "right" : "center" };
      if (c > F && c < at("Xác nhận")) cell.numFmt = isDay ? "0.0#" : HOURS;
    }
    ws.getCell(r, at("Xác nhận")).alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    ws.getCell(r, at("Ghi chú HCNS")).alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    if (x.first) ws.getCell(r, at("Xác nhận")).dataValidation = { type: "list", allowBlank: true, showErrorMessage: false, formulae: ['"✓"'] };
  });
  // Gộp SAU khi ghi hết: ghi vào ô đã gộp là ghi đè ô đầu ⇒ mất tên người hai vai.
  rows.forEach((x, i) => {
    if (x.first && x.span > 1) for (const c of [1, 2, 3, at("Xác nhận"), at("Ghi chú HCNS")]) ws.mergeCells(TOP + i, c, TOP + i + x.span - 1, c);
  });

  const tr = TOP + rows.length;
  const total = (c: number, result: number) => ({ formula: `SUM(${col(c)}${TOP}:${col(c)}${tr - 1})`, result });
  const all = (pick: (l: HrLine) => number) => hr(rows.reduce((a, x) => a + x.lines.reduce((b, l) => b + pick(l), 0), 0));
  const tail: Record<string, number> = {
    "Giờ công": all((l) => l.minutes), "Giờ đêm": all((l) => l.night), "Giờ quy đổi (cộng đêm)": all((l) => l.minutes + (l.night * NIGHT_OT[l.role].pct) / 100),
    "OT (giờ)": all((l) => l.ot), "Về sớm (giờ)": all((l) => l.early), "Trễ (giờ)": all((l) => l.late)
  };
  ws.getCell(tr, 2).value = "TỔNG CỘNG";
  dayList.forEach((d) => (ws.getCell(tr, F + d).value = total(F + d, all((l) => (l.date === date(d) ? l.minutes : 0)))));
  for (const [label, v] of Object.entries(tail)) ws.getCell(tr, at(label)).value = total(at(label), v);
  ws.getRow(tr).height = 22;
  for (let c = 1; c <= W; c++) {
    const cell = ws.getCell(tr, c);
    const isDay = c > F && c <= F + days;
    cell.font = { name: FONT, size: isDay ? 8 : 10, bold: true, color: { argb: COLOR.text } };
    cell.fill = fill(COLOR.total);
    cell.border = { top: { style: "medium", color: { argb: COLOR.text } }, bottom: { style: "medium", color: { argb: COLOR.text } } };
    cell.alignment = { vertical: "middle", horizontal: c === 2 ? "left" : isDay ? "center" : "right" };
    if (c > F) cell.numFmt = isDay ? "0.0;-0.0;;" : HOURS;
  }

  ws.getCell(tr + 2, 1).value = "Ô xanh: ngày có công. Ô vàng: HCNS điền. Từng ca nằm ở sheet “Chi tiết ca”.";
  ws.getCell(tr + 2, 1).font = { name: FONT, size: 9, color: { argb: COLOR.faint } };
  for (const [text, c] of [["NGƯỜI LẬP BIỂU", 2], ["HCNS", F + Math.floor(days / 2) - 1], ["GIÁM ĐỐC DUYỆT", at("Giờ quy đổi (cộng đêm)")]] as const) {
    ws.getCell(tr + 4, c).value = text;
    ws.getCell(tr + 4, c).font = { name: FONT, size: 10, bold: true, color: { argb: COLOR.text } };
    ws.getCell(tr + 5, c).value = "(Ký, ghi rõ họ tên)";
    ws.getCell(tr + 5, c).font = { name: FONT, size: 9, color: { argb: COLOR.faint } };
  }
}

interface Column<T> {
  head: string;
  width: number;
  get: (row: T) => string | number | null;
  /** Cột số: căn phải + định dạng; "sum" thì có tổng ở cuối. */
  fmt?: string;
  sum?: boolean;
}

/** Sheet dạng danh sách: tiêu đề, bộ lọc, sọc dòng, dòng tổng. */
function listSheet<T>(wb: Workbook, name: string, title: string, columns: Column<T>[], rows: T[], freeze = 1): Worksheet {
  const ws = wb.addWorksheet(name, {
    views: [{ state: "frozen", xSplit: freeze, ySplit: 3, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "3:3" }
  });
  columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));
  ws.getCell("A1").value = title;
  ws.getCell("A1").font = { name: FONT, size: 13, bold: true, color: { argb: COLOR.text } };
  const put = (r: number, values: unknown[], style: { bold?: boolean; bg?: string | null }) => {
    columns.forEach((c, i) => {
      const cell = ws.getCell(r, i + 1);
      cell.value = values[i] as string | number | null;
      cell.font = { name: FONT, size: 10, bold: style.bold, color: { argb: COLOR.text } };
      cell.alignment = { vertical: "middle", horizontal: c.fmt ? "right" : "left", wrapText: r === 3 };
      cell.border = box;
      if (style.bg) cell.fill = fill(style.bg);
      if (c.fmt && r > 3) cell.numFmt = c.fmt;
    });
  };
  put(3, columns.map((c) => c.head), { bold: true, bg: COLOR.head });
  ws.getRow(3).height = 32;
  rows.forEach((row, i) => put(4 + i, columns.map((c) => c.get(row)), { bg: i % 2 ? COLOR.zebra : null }));
  if (rows.length === 0) ws.getCell(4, 1).value = "Không có dòng nào.";
  else {
    const last = 3 + rows.length;
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: last, column: columns.length } };
    if (columns.some((c) => c.sum)) {
      // SUBTOTAL: lọc theo tên / account thì tổng chạy theo phần đang hiện.
      put(last + 1, columns.map((c, i) => (i === 0 ? "TỔNG" : c.sum ? { formula: `SUBTOTAL(109,${col(i + 1)}4:${col(i + 1)}${last})`, result: rows.reduce((a, row) => a + (Number(c.get(row)) || 0), 0) } : "")), { bold: true, bg: COLOR.total });
    }
  }
  return ws;
}

export function fillHrWorkbook(wb: Workbook, data: HrMonth, month: string, confirms: TimesheetConfirm[] = []): void {
  const label = `tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`;
  const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  timesheet(wb, data, month, confirms);

  listSheet(wb, "Theo account", `Giờ live theo account ${label}`, [
    { head: "Account", width: 24, get: (a) => `${a.brandName} ${a.platform}` },
    { head: "Số ca", width: 9, get: (a) => a.shifts, fmt: "0", sum: true },
    { head: "Giờ cam kết", width: 12, get: (a) => a.committedHours, fmt: HOURS },
    { head: "Giờ ca", width: 12, get: (a) => hr(a.caMinutes), fmt: HOURS, sum: true },
    { head: "Giờ host", width: 12, get: (a) => hr(a.hostMinutes), fmt: HOURS, sum: true },
    { head: "Giờ trợ live", width: 12, get: (a) => hr(a.coHostMinutes), fmt: HOURS, sum: true },
    { head: "Ca không có trợ", width: 12, get: (a) => a.noAssistant || null, fmt: "0", sum: true },
    { head: "Ca đã so với sàn", width: 12, get: (a) => a.compared || null, fmt: "0", sum: true },
    { head: "Sàn lệch giờ công (giờ)", width: 14, get: (a) => (a.compared ? hr(a.platformDiff) : null), fmt: "+0.0#;-0.0#;0" }
  ], data.accounts);

  listSheet(wb, "Người theo account", `Giờ công từng người theo account ${label}`, [
    { head: "Tên gọi", width: 14, get: (p: HrPerson) => p.name },
    { head: "Họ tên", width: 26, get: (p: HrPerson) => p.fullName },
    ...data.accounts.map((a) => ({ head: `${a.brandName} ${a.platform}`, width: 12, get: (p: HrPerson) => hr(accountMinutes(p, a.key)) || null, fmt: HOURS, sum: true })),
    { head: "Tổng giờ công", width: 12, get: (p: HrPerson) => hr(p.minutes), fmt: HOURS, sum: true }
  ], data.people);

  const lines = data.people.flatMap((p) => p.lines.map((l) => ({ p, l }))).sort((a, b) => a.l.date.localeCompare(b.l.date) || a.l.start.localeCompare(b.l.start) || a.l.accountKey.localeCompare(b.l.accountKey) || b.l.role.localeCompare(a.l.role));
  listSheet(wb, "Chi tiết ca", `Chi tiết từng ca ${label} · phút khai báo đã làm tròn`, [
    { head: "Ngày", width: 9, get: ({ l }) => dm(l.date) },
    { head: "Thứ", width: 6, get: ({ l }) => thuOf(l.date) },
    { head: "Account", width: 20, get: ({ l }) => `${l.brandName} ${l.platform}` },
    { head: "Ca (lịch)", width: 14, get: ({ l }) => `${l.start}–${l.end}` },
    { head: "Tên gọi", width: 14, get: ({ p }) => p.name },
    { head: "Họ tên", width: 26, get: ({ p }) => p.fullName },
    { head: "Vai", width: 8, get: ({ l }) => roleText(l.role) },
    { head: "Phút theo lịch", width: 10, get: ({ l }) => l.base, fmt: "0", sum: true },
    { head: "OT (phút)", width: 9, get: ({ l }) => l.ot || null, fmt: "0", sum: true },
    { head: "Về sớm (phút)", width: 10, get: ({ l }) => l.early || null, fmt: "0", sum: true },
    { head: "Trễ (phút)", width: 9, get: ({ l }) => l.late || null, fmt: "0", sum: true },
    { head: "Giờ công", width: 10, get: ({ l }) => hr(l.minutes), fmt: HOURS, sum: true },
    { head: "Giờ đêm", width: 10, get: ({ l }) => hr(l.night) || null, fmt: HOURS, sum: true }
  ], lines);

  listSheet(wb, "Cần kiểm", `Ca cần kiểm ${label}`, [
    { head: "Ngày", width: 9, get: (c) => dm(c.date) },
    { head: "Account", width: 20, get: (c) => `${c.brandName} ${c.platform}` },
    { head: "Ca (lịch)", width: 14, get: (c) => `${c.start}–${c.end}` },
    { head: "Host / Trợ", width: 44, get: (c) => c.people },
    { head: "Cần kiểm", width: 56, get: (c) => c.reason }
  ], data.checks);
}

export async function downloadHrWorkbook(data: HrMonth, month: string, confirms: TimesheetConfirm[] = []): Promise<void> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  fillHrWorkbook(wb, data, month, confirms);
  const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `HCNS_ChamCong_${month}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
