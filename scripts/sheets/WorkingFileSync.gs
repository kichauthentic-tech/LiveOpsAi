/**
 * Working File — BẢN SAO TỪ APP LiveOps AI (một chiều app → sheet). 01/12/2026.
 *
 * Dán file này vào Extensions ▸ Apps Script của Google Sheet, lưu, tải lại sheet ⇒ có menu "LiveOps".
 * Lần đầu: LiveOps ▸ Cài đặt… (dán địa chỉ app + mã đồng bộ). Sau đó cần số mới thì bấm LiveOps ▸ Đồng bộ ngay —
 * KHÔNG có hẹn giờ tự chạy (user chốt 02/12: chỉ chạy khi bấm).
 * Hướng dẫn đầy đủ: scripts/sheets/README.md trong repo.
 *
 * Luật ghi (đừng đổi nếu chưa đọc README):
 *   • Mỗi ca của app = 1 dòng, nhận ra bằng cột ẩn "app_id". Lần sau chỉ ghi đè đúng dòng đó.
 *   • Dòng KHÔNG có app_id = người gõ tay ⇒ không bao giờ sửa/xoá (chỉ ghi "đã có trên app" ở cột Nguồn số khi app có ca trùng).
 *   • Cột "Ghi chú tay" và mọi cột không nhận ra tên ⇒ không bao giờ đụng.
 *   • Ô đang là công thức ⇒ giữ nguyên công thức.
 *   • Ca huỷ / bị xoá / bị loại trên app ⇒ dòng giữ lại, chữ xám, ghi rõ ở Status live / Nguồn số.
 */

const CFG = {
  // brand|sàn (đúng tên brand trong app) → tên tab. Brand mới không có ở đây ⇒ tab "<BRAND> TTS." / "<BRAND> SHOPEE." tự tạo.
  TAB_NAMES: {
    'VERA|TikTok': 'VERA TTS.',
    'VERA|Shopee': 'VERA SHOPEE.',
    'FUJIWA|TikTok': 'FUJIWA TTS.',
    'CROCS|TikTok': 'CROCS.',
    'Franklin|TikTok': 'FRANKLIN',
    'Franklin|Shopee': 'FRANKLIN SPE.'
  },
  STATUS_TAB: '_Đồng bộ',
  SUMMARY_TAB: 'Tổng quan',
  DAYS_TAB: '_Ngày', // dữ liệu ẩn cho biểu đồ GMV theo ngày ở Tổng quan
  GREY: '#9aa0a6'
};

// Màu theo theme "Paper" của app (src/index.css) để sheet cùng tông với app.
const THEME = {
  font: 'Be Vietnam Pro',
  text: '#18181b', faint: '#5e5e66', border: '#dedfe3', zebra: '#f7f7f5', surface: '#f1f1ee',
  accent: '#1f4fd1', success: '#0f7b4f', warning: '#b45309', danger: '#c42630',
  // nền nhạt cho từng nhóm cột ở dòng tiêu đề trên cùng
  band: { 'CA': '#f1f1ee', 'NGƯỜI': '#e8eefc', 'KẾT QUẢ': '#e3f2ea', 'TRAFFIC': '#eef0f4', 'VẬN HÀNH': '#fbefe3', 'THEO DÕI': '#f1f1ee' }
};
const BAD_TABS = function (name) { return name === CFG.STATUS_TAB || name === CFG.SUMMARY_TAB || name === CFG.DAYS_TAB; };

// Cột khi script TỰ TẠO tab — đã gọn so với Working File cũ (bỏ cột T11 không ai điền / app không có số theo ca, xem README).
// Mỗi nhóm = một dải màu ở dòng 1; dòng 2 là tên cột (script nhận cột theo tên này).
const GROUPS = {
  TikTok: [
    ['CA', ['Thứ', 'Ngày', 'Bắt đầu', 'Kết thúc', 'Giờ live']],
    ['NGƯỜI', ['Host', 'Trợ']],
    ['KẾT QUẢ', ['GMV Live', 'GMV/giờ', 'Giá TB/đơn']],
    ['TRAFFIC', ['View', 'Impression', 'ERR', 'CTR LIVE', 'CTOR', 'Xem TB']],
    ['VẬN HÀNH', ['Trễ', 'Ghi chú ca', 'Link 1', 'Link 2']],
    ['THEO DÕI', ['Nguồn số', 'Ghi chú tay', 'app_id']]
  ],
  Shopee: [
    ['CA', ['Thứ', 'Ngày', 'Bắt đầu', 'Kết thúc', 'Giờ live']],
    ['NGƯỜI', ['Host', 'Trợ']],
    ['KẾT QUẢ', ['GMV Live', 'GMV/giờ', 'Giá TB/đơn', 'ATC']],
    ['TRAFFIC', ['View', 'Xem TB', 'GPM']],
    ['VẬN HÀNH', ['Trễ', 'Ghi chú ca', 'Link 1']],
    ['THEO DÕI', ['Nguồn số', 'Ghi chú tay', 'app_id']]
  ]
};
function headersOf_(platform) {
  return GROUPS[platform === 'Shopee' ? 'Shopee' : 'TikTok'].reduce(function (a, g) { return a.concat(g[1]); }, []);
}

// Độ rộng cột (px) theo trường.
const WIDTHS = {
  weekday: 44, date: 84, start: 64, end: 64, duration: 64, host: 150, tro: 130, gmvLive: 104, perHour: 96, aov: 90, atc: 64,
  views: 70, impressions: 90, err: 60, ctrLive: 72, ctor: 60, avgView: 64, gpm: 80, late: 70, statusLive: 220, link1: 90, link2: 90,
  source: 150, note: 200
};

// Định dạng số theo trường (ô app ghi).
const FORMATS = {
  date: 'dd/mm/yyyy', start: 'HH:mm', end: 'HH:mm', gmvLive: '#,##0', gmv: '#,##0', views: '#,##0', impressions: '#,##0',
  err: '0.0%', ctrLive: '0.0%', ctor: '0.0%', aov: '#,##0', avgView: '0"s"', atc: '#,##0', gpm: '#,##0', duration: '0.0', perHour: '#,##0'
};

// ───────────────────────────── nhận cột theo tên tiêu đề ─────────────────────────────

/** Dòng đầu của tiêu đề, chữ thường, bỏ dấu ngoặc kép + khoảng trắng thừa. */
function normHeader_(h) {
  return String(h == null ? '' : h).replace(/"/g, '').split('\n')[0].trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Tên cột → trường. Trả null cho cột không nhận ra (script không đụng).
 * Trường đặc biệt: weekday / duration / perHour = cột công thức (chỉ điền công thức cho dòng MỚI).
 */
function fieldOfHeader_(raw, platform) {
  const h = normHeader_(raw);
  if (!h) return null;
  if (h === 'app_id') return 'id';
  if (h === 'thứ') return 'weekday';
  if (h === 'ngày') return 'date';
  if (h.indexOf('thời gian bắt đầu') === 0 || h === 'bắt đầu') return 'start';
  if (h.indexOf('thời gian kết thúc') === 0 || h === 'kết thúc') return 'end';
  if (h.indexOf('thời lượng') === 0 || h === 'giờ live') return 'duration';
  if (h === 'host') return 'host';
  if (h === 'trợ') return 'tro';
  if (h.indexOf('host đến trễ') === 0 || h === 'trễ') return 'late';
  if (h === 'gmv live') return 'gmvLive';
  if (h === 'gmv') return 'gmv';
  if (h === 'view' || h === 'total view') return 'views';
  if (h === 'impression') return 'impressions';
  if (h === 'err') return 'err';
  if (h === 'ctr live') return 'ctrLive';
  if (h === 'ctr') return 'ctrLive'; // Shopee: cùng định nghĩa click sản phẩm / Views
  if (h === 'ctor') return 'ctor';
  if (h.indexOf('avg/hour') === 0 || h === 'gmv/giờ') return 'perHour';
  if (h.indexOf('avg.price') === 0 || h.indexOf('avg,price') === 0 || h === 'giá tb/đơn') return 'aov';
  if (h.indexOf('avg.view') === 0 || h === 'avg view' || h === 'xem tb') return 'avgView';
  if (h === 'atc') return 'atc';
  if (h === 'gpm') return 'gpm';
  if (h === 'restart') return 'restart';
  if (h === 'cross live') return 'crossLive';
  if (h === 'status live' || h === 'ghi chú ca') return 'statusLive';
  if (h === 'link dashboard 1' || h === 'link 1') return 'link1';
  if (h === 'link dashboard 2' || h === 'link dasboard 2' || h === 'link 2') return 'link2';
  if (h === 'nguồn số') return 'source';
  if (h === 'ghi chú tay') return 'note'; // chỉ để đặt độ rộng — app KHÔNG BAO GIỜ ghi vào cột này
  // Cố ý KHÔNG map: GMV CROSS, ADS COST, CO, Xu đã tung, GMV/1K view, GMV/1 show, LINK DASHBOARD 3, Ghi chú tay — app không có
  // số theo ca cho các cột này (Ads chỉ có theo ngày), để team tự gõ nếu cần.
  return null;
}

/** Tìm dòng tiêu đề (có "Ngày" và "Host") trong 5 dòng đầu ⇒ { row, cols: {field: colIndex1Based}, lastCol }. */
function readHeader_(sheet, platform) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const top = sheet.getRange(1, 1, Math.min(5, Math.max(sheet.getLastRow(), 1)), lastCol).getValues();
  for (let r = 0; r < top.length; r++) {
    const names = top[r].map(normHeader_);
    if (names.indexOf('ngày') >= 0 && names.indexOf('host') >= 0) {
      const cols = {};
      top[r].forEach(function (h, i) {
        const f = fieldOfHeader_(h, platform);
        if (f && !cols[f]) cols[f] = i + 1;
      });
      return { row: r + 1, cols: cols, lastCol: lastCol };
    }
  }
  return null;
}

/** Thêm cột "Nguồn số" + "app_id" (ẩn) nếu tab chưa có — dùng được cả với bản sao file Working File cũ. */
function ensureAppColumns_(sheet, hdr) {
  let changed = false;
  ['source', 'id'].forEach(function (f) {
    if (hdr.cols[f]) return;
    const c = hdr.lastCol + 1;
    sheet.getRange(hdr.row, c).setValue(f === 'id' ? 'app_id' : 'Nguồn số');
    hdr.cols[f] = c;
    hdr.lastCol = c;
    changed = true;
  });
  if (changed) sheet.hideColumns(hdr.cols.id);
  return hdr;
}

function tabNameOf_(row) {
  return CFG.TAB_NAMES[row.tabKey] || (row.brand.toUpperCase() + (row.platform === 'Shopee' ? ' SHOPEE.' : ' TTS.'));
}

function getOrCreateTab_(ss, row) {
  const name = tabNameOf_(row);
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    const platform = row.platform === 'Shopee' ? 'Shopee' : 'TikTok';
    const groups = GROUPS[platform];
    const headers = headersOf_(platform);
    const band = [];
    groups.forEach(function (g) { g[1].forEach(function (_h, i) { band.push(i === 0 ? g[0] : ''); }); });
    sheet.getRange(1, 1, 2, headers.length).setValues([band, headers]);
    styleTab_(sheet, platform, true);
  }
  return sheet;
}

// ───────────────────────────── giao diện tab ─────────────────────────────

/**
 * Làm đẹp một tab ca. full = tab do script tạo (dải nhóm dòng 1 + tiêu đề dòng 2): font, độ rộng, cố định cột, ẩn lưới.
 * Mọi tab (kể cả bản sao file cũ): luật tô màu theo điều kiện — chỉ đổi cách HIỆN, không đổi giá trị ô nào.
 */
function styleTab_(sheet, platform, full) {
  const hdr = readHeader_(sheet, platform);
  if (!hdr) return;
  const cols = hdr.cols;
  const last = hdr.lastCol;
  const first = hdr.row + 1;
  const maxRows = Math.max(sheet.getMaxRows(), first + 1);
  if (full) {
    sheet.getRange(1, 1, maxRows, last).setFontFamily(THEME.font).setFontSize(10).setFontColor(THEME.text).setVerticalAlignment('middle');
    // Dòng 1: dải nhóm (gộp ô theo nhóm), dòng 2: tên cột.
    let c = 1;
    GROUPS[platform === 'Shopee' ? 'Shopee' : 'TikTok'].forEach(function (g) {
      const w = g[1].length;
      const band = sheet.getRange(1, c, 1, w);
      band.merge().setBackground(THEME.band[g[0]]).setFontSize(8).setFontWeight('bold').setFontColor(THEME.faint).setHorizontalAlignment('left');
      sheet.getRange(2, c, 1, w).setBackground(THEME.band[g[0]]);
      c += w;
    });
    sheet.getRange(2, 1, 1, last).setFontWeight('bold').setWrap(true).setHorizontalAlignment('center')
      .setBorder(null, null, true, null, null, null, THEME.text, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
    sheet.setRowHeight(1, 20);
    sheet.setRowHeight(2, 36);
    sheet.setFrozenRows(2);
    // Cố định tới HẾT nhóm NGƯỜI (Host + Trợ): ô dải nhóm gộp F:G — cố định giữa ô gộp thì Google báo lỗi (02/12).
    sheet.setFrozenColumns(Math.max(cols.tro || 0, cols.host || 0) || 7);
    sheet.setHiddenGridlines(true);
    sheet.setTabColor(platform === 'Shopee' ? THEME.warning : THEME.text);
    Object.keys(cols).forEach(function (f) { if (WIDTHS[f]) sheet.setColumnWidth(cols[f], WIDTHS[f]); });
    ['weekday', 'date', 'start', 'end', 'duration', 'late'].forEach(function (f) {
      if (cols[f]) sheet.getRange(first, cols[f], maxRows - first + 1, 1).setHorizontalAlignment('center');
    });
    if (cols.statusLive) sheet.getRange(first, cols.statusLive, maxRows - first + 1, 1).setWrap(false);
    if (cols.id) sheet.hideColumns(cols.id);
    // Cột ít khi cần (Impression, Link 2) gom lại, bấm dấu + phía trên để mở.
    ['impressions', 'link2'].forEach(function (f) {
      if (!cols[f]) return;
      try {
        sheet.getRange(1, cols[f], 1, 1).shiftColumnGroupDepth(1);
        sheet.getColumnGroup(cols[f], 1).collapse();
      } catch (e) { /* nhóm cột không bắt buộc */ }
    });
  }
  applyRules_(sheet, cols, first, maxRows, last);
}

/** Luật tô màu theo điều kiện (thay toàn bộ luật cũ của tab). Thứ tự = ưu tiên: luật đầu khớp thì thắng. */
function applyRules_(sheet, cols, first, maxRows, last) {
  const n = maxRows - first + 1;
  const all = sheet.getRange(first, 1, n, last);
  const L = function (f) { return cols[f] ? colLetter_(cols[f]) : ''; };
  const B = L('date');
  const rules = [];
  const rule = function () { return SpreadsheetApp.newConditionalFormatRule(); };
  const statusCol = L('statusLive');
  const srcCol = L('source');
  // 1) Ca huỷ / bị loại / đã xoá trên app / dòng gõ tay đã có trên app ⇒ xám + gạch ngang cả dòng.
  const dead = [];
  if (statusCol) dead.push('LEFT($' + statusCol + first + ',3)="HUỶ"', 'ISNUMBER(SEARCH("LOẠI KHỎI",$' + statusCol + first + '))');
  if (srcCol) dead.push('$' + srcCol + first + '="ĐÃ XOÁ TRÊN APP"', '$' + srcCol + first + '="Gõ tay · đã có trên app"');
  if (dead.length) rules.push(rule().whenFormulaSatisfied('=OR(' + dead.join(',') + ')').setFontColor(CFG.GREY).setStrikethrough(true).setRanges([all]).build());
  // 2) Dòng "THÁNG n" ⇒ dải đậm.
  rules.push(rule().whenFormulaSatisfied('=LEFT($A' + first + ',6)="THÁNG "').setBackground(THEME.text).setFontColor('#ffffff').setBold(true).setRanges([all]).build());
  // 3) Trễ ⇒ chữ đỏ đậm.
  if (cols.late) rules.push(rule().whenFormulaSatisfied('=LEN($' + L('late') + first + ')>0').setFontColor(THEME.danger).setBold(true).setRanges([sheet.getRange(first, cols.late, n, 1)]).build());
  // 4) Nguồn số như "chip" màu.
  if (cols.source) {
    const src = sheet.getRange(first, cols.source, n, 1);
    [['Đã đối soát', THEME.success, '#e3f2ea'], ['Giao ca', THEME.warning, '#fbefe3'], ['Chưa có số', THEME.danger, '#fbe9ea'],
      ['Nhập tay trên app', THEME.accent, '#e8eefc'], ['Chưa live', THEME.faint, THEME.surface]].forEach(function (x) {
      rules.push(rule().whenTextEqualTo(x[0]).setFontColor(x[1]).setBackground(x[2]).setRanges([src]).build());
    });
  }
  // 5) GMV/giờ: thang màu (cao = xanh đậm) — nhìn là thấy ca nào bán tốt.
  if (cols.perHour) {
    rules.push(SpreadsheetApp.newConditionalFormatRule().setGradientMinpointWithValue('#ffffff', SpreadsheetApp.InterpolationType.PERCENTILE, '10')
      .setGradientMaxpointWithValue('#7cc4a0', SpreadsheetApp.InterpolationType.PERCENTILE, '95')
      .setRanges([sheet.getRange(first, cols.perHour, n, 1)]).build());
  }
  // 6) Kẻ sọc THEO NGÀY (ngày lẻ nền nhạt) — dễ dò các ca cùng ngày.
  if (B) rules.push(rule().whenFormulaSatisfied('=AND(ISNUMBER($' + B + first + '),ISODD(INT($' + B + first + ')))').setBackground(THEME.zebra).setRanges([all]).build());
  sheet.setConditionalFormatRules(rules);
}

/** Menu: làm đẹp lại mọi tab ca (tab do script tạo: đủ giao diện; tab bản sao file cũ: chỉ luật tô màu). */
function restyleAll() {
  const ss = SpreadsheetApp.getActive();
  ss.getSheets().forEach(function (sh) {
    if (BAD_TABS(sh.getName())) return;
    const platform = /SHOPEE|SPE\./i.test(sh.getName()) ? 'Shopee' : 'TikTok';
    const hdr = readHeader_(sh, platform);
    if (!hdr) return;
    styleTab_(sh, platform, hdr.row === 2 && normHeader_(sh.getRange(1, 1).getValue()) === 'ca');
  });
  buildSummary_();
  ss.toast('Đã làm đẹp lại các tab', 'LiveOps', 5);
}

// ───────────────────────────── giá trị ô ─────────────────────────────

const DAY_MS = 86400000;
const SERIAL_EPOCH = Date.UTC(1899, 11, 30);

/** "2026-11-30" → số ngày kiểu Google Sheets (không lệ thuộc múi giờ). */
function dateSerial_(iso) {
  const p = iso.split('-').map(Number);
  return (Date.UTC(p[0], p[1] - 1, p[2]) - SERIAL_EPOCH) / DAY_MS;
}
/** "20:02" → phần của ngày. */
function timeFraction_(hm) {
  const p = hm.split(':').map(Number);
  return (p[0] * 60 + p[1]) / 1440;
}

/** Ô ngày đọc từ sheet (Date | số serial | "30/11/2026") → "2026-11-30", không đọc được ⇒ "". */
function cellDateKey_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  if (typeof v === 'number' && v > 30000 && v < 80000) return new Date(SERIAL_EPOCH + Math.round(v) * DAY_MS).toISOString().slice(0, 10);
  const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}
/** Ô giờ đọc từ sheet → phút trong ngày, không đọc được ⇒ -1. */
function cellMinutes_(v, tz) {
  if (v instanceof Date) {
    const s = Utilities.formatDate(v, tz, 'HH:mm').split(':');
    return Number(s[0]) * 60 + Number(s[1]);
  }
  if (typeof v === 'number' && v >= 0 && v < 1) return Math.round(v * 1440);
  const m = String(v || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

/** Giá trị app ghi vào ô cho một trường. undefined = trường không do app ghi. */
function cellValue_(row, field) {
  switch (field) {
    case 'id': return row.id;
    case 'date': return dateSerial_(row.date);
    case 'start': return timeFraction_(row.start);
    case 'end': return timeFraction_(row.end);
    case 'restart': return row.restart;
    case 'crossLive': return row.crossLive;
    case 'weekday': case 'duration': case 'perHour': return undefined;
    default: {
      if (!(field in row)) return undefined;
      const v = row[field];
      return v === null || v === undefined ? '' : v;
    }
  }
}

function colLetter_(c) {
  let s = '';
  while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); }
  return s;
}

/** Công thức cho cột Thứ / Thời lượng / AVG/hour của dòng r (chỉ điền khi ô đang trống). */
/**
 * Kiểu viết công thức của sheet này: 'en' (=WEEKDAY(B3,2), mảng {a,b;c,d}) hay 'semi' — vùng dùng dấu phẩy thập phân
 * như Việt Nam (=WEEKDAY(B3;2), mảng {a\b;c\d}). Google KHÔNG tự đổi khi ghi bằng setFormula (02/12: cả sheet #ERROR!),
 * nên thử một công thức nhỏ một lần rồi nhớ theo vùng.
 */
let FX_STYLE_ = null;
function fxStyle_() {
  if (FX_STYLE_) return FX_STYLE_;
  const ss = SpreadsheetApp.getActive();
  const locale = String(ss.getSpreadsheetLocale ? ss.getSpreadsheetLocale() : '');
  const saved = props_().getProperty('FX_STYLE') || '';
  if (saved.indexOf(locale + '|') === 0) return (FX_STYLE_ = saved.split('|')[1]);
  const probe = statusTab_(ss).getRange(1, 26);
  probe.setFormula('=SUM(1,2)');
  SpreadsheetApp.flush();
  FX_STYLE_ = probe.getValue() === 3 ? 'en' : 'semi';
  probe.setValue('');
  props_().setProperty('FX_STYLE', locale + '|' + FX_STYLE_);
  return FX_STYLE_;
}

/** Đổi công thức viết kiểu en-US sang kiểu của sheet: ngoài {} dấu "," ⇒ ";"; trong {} dấu "," ⇒ "\". Bỏ qua chữ trong "…". */
function fx_(formula) {
  if (fxStyle_() === 'en') return formula;
  let out = '';
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < formula.length; i++) {
    const ch = formula[i];
    if (ch === '"') inStr = !inStr;
    if (inStr || ch === '"') { out += ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    out += ch === ',' ? (depth > 0 ? '\\' : ';') : ch;
  }
  return out;
}

function formulaFor_(field, r, cols) {
  return fx_(formulaEn_(field, r, cols));
}

function formulaEn_(field, r, cols) {
  const B = cols.date && colLetter_(cols.date) + r;
  const C = cols.start && colLetter_(cols.start) + r;
  const D = cols.end && colLetter_(cols.end) + r;
  const E = cols.duration && colLetter_(cols.duration) + r;
  const H = cols.gmvLive && colLetter_(cols.gmvLive) + r;
  if (field === 'weekday' && B) return '=IF(' + B + '="","",CHOOSE(WEEKDAY(' + B + ',2),"T2","T3","T4","T5","T6","T7","CN"))';
  if (field === 'duration' && C && D) return '=IF(OR(' + C + '="",' + D + '=""),"",IF(' + D + '<' + C + ',(' + D + '+1-' + C + ')*24,(' + D + '-' + C + ')*24))';
  if (field === 'perHour' && E && H) return '=IFERROR(IF(' + H + '="","",' + H + '/' + E + '),"")';
  return '';
}

// ───────────────────────────── ghi một tab ─────────────────────────────
// Mọi thao tác ghi đều theo KHỐI (một lần setValues cho nhiều ô): Apps Script ~50–100 ms mỗi lệnh, lần cài đầu ~500 dòng mới —
// ghi từng ô sẽ quá giới hạn 6 phút/lượt.

const FORMULA_FIELDS = { weekday: true, duration: true, perHour: true };

/** Khoá sắp xếp "2026-11-30 1202" (ngày + phút bắt đầu). */
function sortKey_(date, minutes) {
  return date + ' ' + ('0000' + Math.max(Math.round(minutes || 0), 0)).slice(-4);
}

/** Mảng GIÁ TRỊ cả dòng cho một ca mới (ô công thức để trống — công thức ghi riêng, xem writeNewRows_). */
function newRowValues_(row, cols, width) {
  const out = [];
  for (let i = 0; i < width; i++) out.push('');
  Object.keys(cols).forEach(function (f) {
    const c = cols[f];
    if (c > width || FORMULA_FIELDS[f]) return;
    const v = cellValue_(row, f);
    if (v !== undefined) out[c - 1] = v;
  });
  return out;
}

/**
 * Ghi các dòng MỚI đã chèn (từ dòng `start`). lines: [{row} | {sep: 'THÁNG n'}].
 * • Công thức ghi bằng setFormulas (cú pháp en-US, Google tự đổi theo vùng). Ghi công thức qua setValues ⇒ sheet vùng
 *   Việt Nam (dấu ; và dấu phẩy thập phân) đọc sai ⇒ #ERROR! (02/12).
 * • Dòng chèn ngay dưới tiêu đề KẾ THỪA định dạng tiêu đề (đậm, nền nhóm, xuống dòng, cao 36) ⇒ đặt lại định dạng dữ liệu.
 */
function writeNewRows_(sheet, start, lines, cols, width) {
  const n = lines.length;
  const block = sheet.getRange(start, 1, n, width);
  block.setValues(lines.map(function (l) {
    if (l.sep) { const sep = []; for (let i = 0; i < width; i++) sep.push(''); sep[0] = l.sep; return sep; }
    return newRowValues_(l.row, cols, width);
  }));
  Object.keys(FORMULA_FIELDS).forEach(function (f) {
    if (!cols[f] || cols[f] > width) return;
    sheet.getRange(start, cols[f], n, 1).setFormulas(lines.map(function (l, i) { return [l.sep ? '' : formulaFor_(f, start + i, cols)]; }));
  });
  block.setFontWeight('normal').setFontStyle('normal').setFontSize(10).setFontColor(null).setBackground(null).setWrap(false)
    .setHorizontalAlignment(null).setVerticalAlignment('middle').setBorder(false, false, false, false, false, false);
  ['weekday', 'date', 'start', 'end', 'duration', 'late'].forEach(function (f) {
    if (cols[f]) sheet.getRange(start, cols[f], n, 1).setHorizontalAlignment('center');
  });
  sheet.setRowHeights(start, n, 24);
  // Dòng "THÁNG n" nằm ở cột 1 = cột công thức Thứ ⇒ ghi lại chữ SAU setFormulas.
  lines.forEach(function (l, i) { if (l.sep) sheet.getRange(start + i, 1).setValue(l.sep).setFontWeight('bold'); });
}

/**
 * Ghi các dòng app của MỘT tab. rows: SheetRow[] (đã sắp theo ngày+giờ). window: {from,to,ids} khi app có xoá ca.
 * Trả {updated, added, removed}.
 */
function applyToSheet_(ss, sheet, rows, platform, window) {
  const tz = ss.getSpreadsheetTimeZone();
  const found = readHeader_(sheet, platform);
  if (!found) throw new Error('Tab "' + sheet.getName() + '" không có dòng tiêu đề (Ngày, Host)');
  const hdr = ensureAppColumns_(sheet, found);
  const cols = hdr.cols;
  const width = hdr.lastCol;
  const first = hdr.row + 1;
  const n = Math.max(sheet.getLastRow() - first + 1, 0);
  const ids = n ? sheet.getRange(first, cols.id, n, 1).getValues().map(function (r) { return String(r[0] || ''); }) : [];
  const dates = n ? sheet.getRange(first, cols.date, n, 1).getValues().map(function (r) { return cellDateKey_(r[0], tz); }) : [];
  const starts = n && cols.start ? sheet.getRange(first, cols.start, n, 1).getValues().map(function (r) { return cellMinutes_(r[0], tz); }) : [];
  const rowOf = {};
  ids.forEach(function (id, i) { if (id) rowOf[id] = first + i; });

  // 1) Dòng đã có ⇒ đọc MỘT khối [dòng nhỏ nhất..lớn nhất], sửa trong bộ nhớ, ghi lại từng CỘT có đổi (ô công thức giữ nguyên).
  let updated = 0;
  const existing = rows.filter(function (r) { return rowOf[r.id]; });
  if (existing.length) {
    const byRow = {};
    existing.forEach(function (r) { byRow[rowOf[r.id]] = r; });
    const nums = existing.map(function (r) { return rowOf[r.id]; });
    const lo = Math.min.apply(null, nums);
    const hi = Math.max.apply(null, nums);
    const block = sheet.getRange(lo, 1, hi - lo + 1, width);
    const vals = block.getValues();
    const fx = block.getFormulas();
    const fc = block.getFontColors();
    Object.keys(cols).forEach(function (f) {
      if (FORMULA_FIELDS[f]) return;
      const c = cols[f] - 1;
      let dirty = false;
      const colVals = vals.map(function (line, i) {
        if (fx[i][c]) return [fx[i][c]];
        const r = byRow[lo + i];
        if (!r) return [line[c]];
        const v = cellValue_(r, f);
        if (v === undefined || sameCell_(line[c], v, f, tz)) return [line[c]];
        dirty = true;
        return [v];
      });
      if (dirty) {
        const rng = sheet.getRange(lo, c + 1, hi - lo + 1, 1);
        if (fx.some(function (line) { return line[c]; })) {
          // Cột có ô công thức (người tự gõ) ⇒ chỉ ghi từng ô đổi, không ghi đè công thức bằng setValues (lỗi vùng VN).
          colVals.forEach(function (v, i) { if (!fx[i][c] && v[0] !== vals[i][c]) sheet.getRange(lo + i, c + 1).setValue(v[0]); });
        } else {
          rng.setValues(colVals);
        }
        if (FORMATS[f]) rng.setNumberFormat(FORMATS[f]);
      }
    });
    existing.forEach(function (r) {
      const i = rowOf[r.id] - lo;
      const isGrey = String(fc[i][0]).toLowerCase() === CFG.GREY;
      const wantGrey = r.state !== 'active';
      if (isGrey !== wantGrey) sheet.getRange(rowOf[r.id], 1, 1, width).setFontColor(wantGrey ? CFG.GREY : null);
    });
    updated = existing.length;
  }

  // 2) Dòng mới (ca huỷ / bị loại chưa từng lên sheet thì bỏ qua).
  let added = 0;
  const fresh = rows.filter(function (r) { return !rowOf[r.id] && r.state === 'active'; });
  if (fresh.length) {
    // Khoá của từng dòng hiện có; dòng không có ngày (vd "THÁNG 11") mang khoá của dòng trên nó.
    const keys = [];
    let prev = '';
    for (let i = 0; i < n; i++) {
      const k = dates[i] ? sortKey_(dates[i], starts[i]) : prev;
      keys.push(k);
      if (dates[i]) prev = k;
    }
    // Dòng dữ liệu cuối (bỏ qua các dòng trống có sẵn công thức ở cuối tab).
    let lastData = first - 1;
    for (let i = n - 1; i >= 0; i--) { if (dates[i] || ids[i]) { lastData = first + i; break; } }
    const lastKey = lastData >= first ? keys[lastData - first] : '';
    const keyOf = function (r) { return sortKey_(r.date, timeFraction_(r.start) * 1440); };
    const middle = fresh.filter(function (r) { return keyOf(r) < lastKey; });
    const tail = fresh.filter(function (r) { return keyOf(r) >= lastKey; });

    // 2a) Ca chèn vào giữa (nạp bù, sửa ngày) — hiếm ⇒ chèn từng dòng trước dòng đầu tiên có khoá lớn hơn.
    middle.forEach(function (r) {
      const key = keyOf(r);
      let idx = keys.findIndex(function (k) { return k > key; });
      if (idx < 0 || idx > lastData - first + 1) idx = lastData - first + 1;
      const at = first + idx;
      sheet.insertRowBefore(at);
      writeNewRows_(sheet, at, [{ row: r }], cols, width);
      keys.splice(idx, 0, key);
      lastData += 1;
      added++;
    });

    // 2b) Ca mới nhất (thường gặp) ⇒ MỘT khối nối sau dòng dữ liệu cuối; sang tháng mới thì có dòng "THÁNG n" như file cũ.
    if (tail.length) {
      let month = lastData >= first ? (cellDateKey_(sheet.getRange(lastData, cols.date).getValue(), tz) || '').slice(0, 7) : '';
      const lines = [];
      tail.forEach(function (r) {
        if (month && r.date.slice(0, 7) !== month) lines.push({ sep: 'THÁNG ' + Number(r.date.slice(5, 7)) });
        month = r.date.slice(0, 7);
        lines.push({ row: r });
      });
      sheet.insertRowsAfter(Math.max(lastData, hdr.row), lines.length);
      writeNewRows_(sheet, lastData + 1, lines, cols, width);
      added += tail.length;
    }

    // Định dạng số cho các cột app ghi — mỗi cột một lệnh trên cả vùng dữ liệu.
    const end = sheet.getLastRow();
    Object.keys(FORMATS).forEach(function (f) {
      if (cols[f]) sheet.getRange(first, cols[f], end - first + 1, 1).setNumberFormat(FORMATS[f]);
    });
  }

  // 3) Ca không còn trên app (xoá hẳn) ⇒ đánh dấu, KHÔNG xoá dòng.
  let removed = 0;
  if (window && window.ids) {
    const alive = {};
    window.ids.forEach(function (id) { alive[id] = true; });
    const m = sheet.getLastRow() - first + 1;
    if (m > 0) {
      const idv = sheet.getRange(first, cols.id, m, 1).getValues();
      const dv = sheet.getRange(first, cols.date, m, 1).getValues();
      const sv = cols.source ? sheet.getRange(first, cols.source, m, 1).getValues() : null;
      for (let i = 0; i < m; i++) {
        const id = String(idv[i][0] || '');
        const d = cellDateKey_(dv[i][0], tz);
        if (!id || alive[id] || !d || d < window.from || d > window.to) continue;
        if (sv && sv[i][0] === 'ĐÃ XOÁ TRÊN APP') continue;
        if (cols.source) sheet.getRange(first + i, cols.source).setValue('ĐÃ XOÁ TRÊN APP');
        sheet.getRange(first + i, 1, 1, width).setFontColor(CFG.GREY);
        removed++;
      }
    }
  }
  markManualRows_(sheet, hdr, tz);
  return { updated: updated, added: added, removed: removed };
}

function sameCell_(cur, v, f, tz) {
  if (f === 'date') return cellDateKey_(cur, tz) === cellDateKey_(v, tz);
  if (f === 'start' || f === 'end') return cellMinutes_(cur, tz) === Math.round(v * 1440);
  if (typeof v === 'number' && typeof cur === 'number') return Math.abs(cur - v) < 1e-9;
  return String(cur) === String(v);
}

/** Dòng gõ tay (không app_id) trùng ngày + giờ bắt đầu (±30') với một ca app cùng tab ⇒ ghi chú ở Nguồn số để ops dọn. */
function markManualRows_(sheet, hdr, tz) {
  const cols = hdr.cols;
  if (!cols.source || !cols.start) return;
  const first = hdr.row + 1;
  const n = sheet.getLastRow() - first + 1;
  if (n <= 0) return;
  const idv = sheet.getRange(first, cols.id, n, 1).getValues();
  const dv = sheet.getRange(first, cols.date, n, 1).getValues();
  const sv = sheet.getRange(first, cols.start, n, 1).getValues();
  const src = sheet.getRange(first, cols.source, n, 1).getValues();
  const app = {};
  for (let i = 0; i < n; i++) {
    if (!idv[i][0]) continue;
    const d = cellDateKey_(dv[i][0], tz);
    (app[d] = app[d] || []).push(cellMinutes_(sv[i][0], tz));
  }
  let dirty = false;
  for (let i = 0; i < n; i++) {
    if (idv[i][0]) continue;
    const d = cellDateKey_(dv[i][0], tz);
    const s = cellMinutes_(sv[i][0], tz);
    if (!d || s < 0 || src[i][0]) continue;
    const hit = (app[d] || []).some(function (m) { return Math.abs(m - s) <= 30; });
    if (hit) { src[i][0] = 'Gõ tay · đã có trên app'; dirty = true; }
  }
  if (dirty) sheet.getRange(first, cols.source, n, 1).setValues(src);
}

// ───────────────────────────── tab Tổng quan ─────────────────────────────
// Tính TỪ CHÍNH DỮ LIỆU TRÊN SHEET (không gọi app) ⇒ lúc app lỗi, dòng team gõ tay vẫn được cộng. Chọn tháng ở ô B2.
// Luật: KHÔNG cộng GMV TikTok với Shopee (mỗi sàn một bảng); ca đổi người giữa ca chia GMV theo giờ (≈ — số chuẩn xem app).

/** "Trang (2h) → Nhật (1h30)" / "Trang (2h) Nhật (1h)" / "Thy" ⇒ [{name, min}] (min = null: cả ca). "No Assistant" ⇒ []. */
function parsePeople_(cell) {
  const s = String(cell || '').trim();
  if (!s || /^no ass/i.test(s)) return [];
  if (s.indexOf('(') < 0) return [{ name: s, min: null }];
  const out = [];
  const re = /([^()→+]+?)\s*\(\s*(\d+)\s*h\s*(\d{1,2})?\s*p?\s*\)/g;
  let m;
  while ((m = re.exec(s))) out.push({ name: m[1].replace(/^[\s,;→+]+/, '').trim(), min: Number(m[2]) * 60 + Number(m[3] || 0) });
  return out.length ? out : [{ name: s, min: null }];
}

/** Đọc mọi tab ca ⇒ [{tab, platform, date, minutes, hosts, tros, gmv, late, state}] — state: live | nodata | cancelled | skip. */
function readAllShifts_(ss) {
  const tz = ss.getSpreadsheetTimeZone();
  const out = [];
  ss.getSheets().forEach(function (sh) {
    const name = sh.getName();
    if (BAD_TABS(name)) return;
    const platform = /SHOPEE|SPE\./i.test(name) ? 'Shopee' : 'TikTok';
    const hdr = readHeader_(sh, platform);
    if (!hdr || !hdr.cols.date || !hdr.cols.host) return;
    const first = hdr.row + 1;
    const n = sh.getLastRow() - first + 1;
    if (n <= 0) return;
    const v = sh.getRange(first, 1, n, hdr.lastCol).getValues();
    const c = hdr.cols;
    const at = function (row, f) { return c[f] ? row[c[f] - 1] : ''; };
    v.forEach(function (row) {
      const date = cellDateKey_(at(row, 'date'), tz);
      if (!date) return;
      const s = cellMinutes_(at(row, 'start'), tz);
      const e = cellMinutes_(at(row, 'end'), tz);
      const minutes = s >= 0 && e >= 0 ? (e > s ? e - s : e + 1440 - s) : 0;
      const status = String(at(row, 'statusLive') || '');
      const src = String(at(row, 'source') || '');
      const gmvRaw = at(row, 'gmvLive');
      const gmv = typeof gmvRaw === 'number' ? gmvRaw : Number(String(gmvRaw || '').replace(/[.,\s]/g, '')) || 0;
      let state = 'live';
      if (src === 'ĐÃ XOÁ TRÊN APP' || src === 'Gõ tay · đã có trên app' || src === 'Chưa live' || /LOẠI KHỎI/.test(status)) state = 'skip';
      else if (/^HUỶ/.test(status)) state = 'cancelled';
      else if (!gmv) state = 'nodata';
      out.push({ tab: name, platform: platform, date: date, minutes: minutes, hosts: parsePeople_(at(row, 'host')), tros: parsePeople_(at(row, 'tro')),
        gmv: gmv, late: String(at(row, 'late') || '').length > 0, state: state });
    });
  });
  return out;
}

/** Cộng dồn theo người (+ vai nếu có): phút + GMV chia theo giờ khi đổi người giữa ca. */
function addPeople_(map, people, shift, role) {
  const total = people.reduce(function (a, p) { return a + (p.min || 0); }, 0);
  people.forEach(function (p) {
    const min = p.min == null ? shift.minutes : p.min;
    const share = p.min == null || !total ? 1 : p.min / total;
    const k = p.name + '|' + (role || '');
    const o = map[k] || (map[k] = { name: p.name, role: role || '', tabs: {}, ca: 0, min: 0, gmv: 0, late: 0 });
    o.tabs[shift.tab] = true;
    o.ca += 1;
    o.min += min;
    o.gmv += shift.gmv * share;
    if (shift.late) o.late += 1;
  });
}

function refreshSummary() { buildSummary_(); }

function buildSummary_() {
  const ss = SpreadsheetApp.getActive();
  const shifts = readAllShifts_(ss);
  let sh = ss.getSheetByName(CFG.SUMMARY_TAB);
  const created = !sh;
  if (!sh) {
    sh = ss.insertSheet(CFG.SUMMARY_TAB, 0);
    sh.setTabColor(THEME.accent);
    sh.setHiddenGridlines(true);
  }
  // Tháng: giữ lựa chọn ở B2; chưa chọn ⇒ tháng hiện tại (giờ VN) nếu có dữ liệu, không thì tháng mới nhất.
  const months = Object.keys(shifts.reduce(function (a, x) { a[x.date.slice(0, 7)] = true; return a; }, {})).sort().reverse();
  const nowMonth = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);
  let month = created ? '' : String(sh.getRange(2, 2).getValue() || '');
  if (months.indexOf(month) < 0) month = months.indexOf(nowMonth) >= 0 ? nowMonth : (months[0] || nowMonth);

  const maxR = Math.max(sh.getMaxRows(), 200);
  sh.getRange(1, 1, maxR, 12).breakApart().clear();
  sh.setConditionalFormatRules([]);
  sh.getRange(1, 1, maxR, 12).setFontFamily(THEME.font).setFontSize(10).setFontColor(THEME.text).setVerticalAlignment('middle');
  [150, 170, 70, 80, 120, 110, 170, 80].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });

  sh.getRange(1, 1).setValue('TỔNG QUAN LIVE').setFontSize(16).setFontWeight('bold');
  sh.getRange(2, 1).setValue('Tháng').setFontColor(THEME.faint);
  const pick = sh.getRange(2, 2).setValue(month).setFontWeight('bold').setFontColor(THEME.accent).setBackground('#e8eefc').setHorizontalAlignment('center');
  if (months.length) pick.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(months, true).build());
  sh.getRange(2, 3, 1, 4).merge().setValue('Cập nhật ' + Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'HH:mm dd/MM') + ' · đổi tháng ở ô B2')
    .setFontColor(THEME.faint).setFontSize(9);

  const inMonth = shifts.filter(function (x) { return x.date.slice(0, 7) === month; });
  let r = 4;
  const fmtH = function (min) { return Math.round(min / 6) / 10; }; // phút ⇒ giờ, 1 số lẻ

  // ── 1. THEO KÊNH (mỗi sàn một khối, có dòng cộng của sàn) + biểu đồ GMV theo ngày
  const days = Number(month.slice(5, 7)) ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate() : 31;
  const daysTab = ss.getSheetByName(CFG.DAYS_TAB) || ss.insertSheet(CFG.DAYS_TAB);
  daysTab.clear();
  daysTab.hideSheet();
  let dayCol = 1;
  ['TikTok', 'Shopee'].forEach(function (platform) {
    const tabs = Object.keys(inMonth.filter(function (x) { return x.platform === platform; }).reduce(function (a, x) { a[x.tab] = true; return a; }, {})).sort();
    if (!tabs.length) return;
    r = sectionTitle_(sh, r, 'THEO KÊNH · ' + platform.toUpperCase());
    header_(sh, r++, ['Kênh', 'GMV theo ngày', 'Ca live', 'Giờ live', 'GMV', 'GMV/giờ', 'Chưa có số', 'Huỷ']);
    const top = r;
    const sumRow = { ca: 0, min: 0, gmv: 0, nodata: 0, cancelled: 0 };
    tabs.forEach(function (tab) {
      const xs = inMonth.filter(function (x) { return x.tab === tab; });
      const live = xs.filter(function (x) { return x.state === 'live' || x.state === 'nodata'; });
      const o = {
        ca: live.length, min: live.reduce(function (a, x) { return a + x.minutes; }, 0), gmv: live.reduce(function (a, x) { return a + x.gmv; }, 0),
        nodata: xs.filter(function (x) { return x.state === 'nodata'; }).length, cancelled: xs.filter(function (x) { return x.state === 'cancelled'; }).length
      };
      Object.keys(sumRow).forEach(function (k) { sumRow[k] += o[k]; });
      // GMV từng ngày ⇒ cột ẩn của tab _Ngày ⇒ SPARKLINE.
      const daily = [];
      for (let d = 1; d <= days; d++) {
        const key = month + '-' + ('0' + d).slice(-2);
        daily.push([live.filter(function (x) { return x.date === key; }).reduce(function (a, x) { return a + x.gmv; }, 0)]);
      }
      daysTab.getRange(1, dayCol, days, 1).setValues(daily);
      const ref = "'" + CFG.DAYS_TAB + "'!" + colLetter_(dayCol) + '1:' + colLetter_(dayCol) + days;
      dayCol++;
      sh.getRange(r, 1, 1, 8).setValues([[tab, '', o.ca, fmtH(o.min), o.gmv, o.min ? o.gmv / (o.min / 60) : '', o.nodata || '', o.cancelled || '']]);
      // Công thức luôn ghi bằng setFormula (cú pháp en-US) — setValues bị đọc theo vùng VN ⇒ #ERROR!.
      sh.getRange(r, 2).setFormula(fx_('=SPARKLINE(' + ref + ',{"charttype","column";"color","' + THEME.accent + '"})'));
      r++;
    });
    if (tabs.length > 1) {
      // Dòng cộng chỉ cộng CA + GIỜ: GMV/giờ trộn brand (CROCS ~20 tr/giờ với FUJIWA ~0,5 tr/giờ) là số vô nghĩa.
      sh.getRange(r, 1, 1, 8).setValues([['Cộng ' + platform, '', sumRow.ca, fmtH(sumRow.min), '', '', sumRow.nodata || '', sumRow.cancelled || '']])
        .setFontWeight('bold').setBorder(true, null, null, null, null, null, THEME.text, SpreadsheetApp.BorderStyle.SOLID);
      r++;
    }
    sh.getRange(top, 5, r - top, 2).setNumberFormat('#,##0');
    sh.getRange(top, 4, r - top, 1).setNumberFormat('0.0');
    sh.getRange(top, 7, r - top, 2).setFontColor(THEME.danger).setHorizontalAlignment('center');
    sh.setRowHeights(top, r - top, 30);
    r++;
  });

  // ── 2. HIỆU QUẢ HOST — mỗi KÊNH một bảng: GMV/giờ chỉ so được giữa các host cùng kênh (brand quyết định phần lớn GMV/giờ).
  const liveShifts = inMonth.filter(function (x) { return x.state === 'live' || x.state === 'nodata'; });
  const kenh = Object.keys(liveShifts.reduce(function (a, x) { a[x.tab] = true; return a; }, {})).sort();
  kenh.forEach(function (tab) {
    const map = {};
    liveShifts.filter(function (x) { return x.tab === tab; }).forEach(function (x) { addPeople_(map, x.hosts, x); });
    const list = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.min - a.min; });
    if (!list.length) return;
    r = sectionTitle_(sh, r, 'HOST · ' + tab);
    header_(sh, r++, ['Host', '', 'Ca', 'Giờ live', 'GMV ≈', 'GMV/giờ', 'So với host cao nhất kênh', 'Đi trễ']);
    const top = r;
    const best = list.reduce(function (a, o) { return Math.max(a, o.min ? o.gmv / (o.min / 60) : 0); }, 0) || 1;
    sh.getRange(r, 1, list.length, 8).setValues(list.map(function (o) {
      const ph = o.min ? o.gmv / (o.min / 60) : 0;
      return [o.name, '', o.ca, fmtH(o.min), o.gmv, ph || '', '', o.late || ''];
    }));
    sh.getRange(r, 7, list.length, 1).setFormulas(list.map(function (_o, i) {
      return [fx_('=SPARKLINE(F' + (r + i) + ',{"charttype","bar";"max",' + Math.round(best) + ';"color1","' + THEME.success + '"})')];
    }));
    r += list.length;
    sh.getRange(top, 5, r - top, 2).setNumberFormat('#,##0');
    sh.getRange(top, 4, r - top, 1).setNumberFormat('0.0');
    sh.getRange(top, 8, r - top, 1).setFontColor(THEME.danger).setFontWeight('bold').setHorizontalAlignment('center');
    zebra_(sh, top, r - top, 8);
    r++;
  });

  // ── 3. GIỜ LÀM theo người (host + trợ, mọi kênh) — giờ cộng được qua brand/sàn, GMV thì không.
  const people = {};
  liveShifts.forEach(function (x) {
    addPeople_(people, x.hosts, x, 'Host');
    addPeople_(people, x.tros, x, 'Trợ');
  });
  const pl = Object.keys(people).map(function (k) { return people[k]; }).sort(function (a, b) { return b.min - a.min; });
  if (pl.length) {
    r = sectionTitle_(sh, r, 'GIỜ LÀM THEO NGƯỜI (host + trợ, mọi kênh)');
    header_(sh, r++, ['Người', 'Kênh', 'Ca', 'Giờ live', 'Vai']);
    const top = r;
    sh.getRange(r, 1, pl.length, 5).setValues(pl.map(function (o) { return [o.name, Object.keys(o.tabs).join(', '), o.ca, fmtH(o.min), o.role]; }));
    r += pl.length;
    sh.getRange(top, 4, r - top, 1).setNumberFormat('0.0');
    sh.getRange(top, 2, r - top, 1).setFontColor(THEME.faint).setFontSize(9);
    sh.getRange(top, 5, r - top, 1).setFontColor(THEME.faint).setHorizontalAlignment('center');
    zebra_(sh, top, r - top, 5);
    r++;
  }
  sh.getRange(r, 1, 1, 8).merge().setValue('≈ Ca đổi người giữa ca: GMV chia theo giờ từng người. Số chính thức (lương, thưởng, report) xem trên app. ' +
    'Dòng huỷ / đã xoá / gõ tay trùng app không tính.').setFontColor(THEME.faint).setFontSize(9).setWrap(true);
  sh.setRowHeight(r, 32);
  sh.setFrozenRows(2);
  if (created) { ss.setActiveSheet(sh); ss.moveActiveSheet(1); }
}

function sectionTitle_(sh, r, text) {
  sh.getRange(r, 1, 1, 8).setBorder(null, null, true, null, null, null, THEME.accent, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  sh.getRange(r, 1).setValue(text).setFontWeight('bold').setFontColor(THEME.accent).setFontSize(11);
  sh.setRowHeight(r, 28);
  return r + 1;
}
function header_(sh, r, names) {
  sh.getRange(r, 1, 1, names.length).setValues([names]).setFontWeight('bold').setFontSize(9).setFontColor(THEME.faint).setBackground(THEME.surface);
  sh.getRange(r, 3, 1, names.length - 2).setHorizontalAlignment('right');
}
function zebra_(sh, top, n, w) {
  for (let i = 1; i < n; i += 2) sh.getRange(top + i, 1, 1, w).setBackground(THEME.zebra);
}

/** Đổi tháng ở ô B2 của Tổng quan ⇒ tính lại (simple trigger, không cần cài). */
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    const sh = e.range.getSheet();
    if (sh.getName() === CFG.SUMMARY_TAB && e.range.getRow() === 2 && e.range.getColumn() === 2) buildSummary_();
  } catch (err) { /* không chặn người đang gõ */ }
}

// ───────────────────────────── gọi app ─────────────────────────────

function props_() { return PropertiesService.getScriptProperties(); }

/** Ngày đầu tháng trước (giờ VN) — cửa sổ mặc định = tháng trước + tháng này, tới hết hôm nay. */
function defaultFrom_() {
  const vn = new Date(Date.now() + 7 * 3600000);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
}

function callFeed_(body) {
  const p = props_();
  const url = p.getProperty('FEED_URL');
  const token = p.getProperty('FEED_TOKEN');
  if (!url || !token) throw new Error('Chưa cài đặt: LiveOps ▸ Cài đặt…');
  const res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
  });
  const code = res.getResponseCode();
  let json = {};
  try { json = JSON.parse(res.getContentText()); } catch (e) { /* trang lỗi HTML */ }
  if (code !== 200) throw new Error('App trả lỗi ' + code + (json.error ? ': ' + json.error : ''));
  return json;
}

/** Id các dòng app đang ghi "đổi người giữa ca" (có "→" ở Host/Trợ) trong cửa sổ — gửi kèm để server viết lại khi đoạn giờ đổi. */
function segmentedIds_(ss) {
  const out = [];
  ss.getSheets().forEach(function (sh) {
    if (BAD_TABS(sh.getName())) return;
    const hdr = readHeader_(sh, 'TikTok');
    if (!hdr || !hdr.cols.id || !hdr.cols.host) return;
    const first = hdr.row + 1;
    const n = sh.getLastRow() - first + 1;
    if (n <= 0) return;
    const idv = sh.getRange(first, hdr.cols.id, n, 1).getValues();
    const hv = sh.getRange(first, hdr.cols.host, n, 1).getValues();
    const tv = hdr.cols.tro ? sh.getRange(first, hdr.cols.tro, n, 1).getValues() : [];
    for (let i = 0; i < n; i++) {
      if (idv[i][0] && (String(hv[i][0]).indexOf('→') >= 0 || String((tv[i] || [])[0] || '').indexOf('→') >= 0)) out.push(String(idv[i][0]));
    }
  });
  return out.slice(-2000);
}

/**
 * Một lượt đồng bộ. mode 'delta' = chỉ ca đổi từ lần trước; 'full' = cả cửa sổ [from, to].
 * Trả tóm tắt để hiện toast + ghi tab _Đồng bộ.
 */
function runSync_(mode, from, to) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) return { skipped: true };
  try {
    const ss = SpreadsheetApp.getActive();
    const p = props_();
    const stamp = p.getProperty('STAMP') || '';
    const since = p.getProperty('SINCE') || '';
    const body = { mode: mode, from: from || defaultFrom_(), to: to || undefined };
    if (mode === 'delta' && stamp && since) {
      body.stamp = stamp;
      body.since = since;
      body.ids = segmentedIds_(ss);
      // Số ca cửa sổ lần trước — chỉ hợp lệ khi cửa sổ vẫn bắt đầu cùng ngày (sang tháng thì cửa sổ dời ⇒ bỏ, server gửi id lại).
      if (p.getProperty('WIN_FROM') === body.from && p.getProperty('WIN_COUNT')) body.windowCount = Number(p.getProperty('WIN_COUNT'));
    }
    const res = callFeed_(body);
    let sum = { updated: 0, added: 0, removed: 0, rows: 0, unchanged: !!res.unchanged };
    if (!res.unchanged) {
      const groups = {};
      (res.rows || []).forEach(function (r) { (groups[tabNameOf_(r)] = groups[tabNameOf_(r)] || []).push(r); });
      const window = res.windowIds ? { from: res.from, to: res.to, ids: res.windowIds } : null;
      const names = Object.keys(groups);
      // Có danh sách id cửa sổ (app xoá ca) ⇒ duyệt cả các tab không có dòng đổi.
      if (window) ss.getSheets().forEach(function (sh) { if (!BAD_TABS(sh.getName()) && names.indexOf(sh.getName()) < 0) names.push(sh.getName()); });
      names.forEach(function (name) {
        const rows = groups[name] || [];
        const sheet = rows.length ? getOrCreateTab_(ss, rows[0]) : ss.getSheetByName(name);
        if (!sheet) return;
        const platform = rows.length ? rows[0].platform : (/SHOPEE|SPE\./i.test(name) ? 'Shopee' : 'TikTok');
        if (!rows.length && !readHeader_(sheet, platform)) return;
        const r = applyToSheet_(ss, sheet, rows, platform, window);
        sum.updated += r.updated; sum.added += r.added; sum.removed += r.removed;
      });
      sum.rows = (res.rows || []).length;
    }
    // Lưu mốc SAU KHI ghi xong: lượt lỗi giữa chừng sẽ làm lại từ mốc cũ.
    if (mode === 'delta' || !to) {
      p.setProperty('STAMP', res.stamp || '');
      p.setProperty('SINCE', res.since || '');
      if (typeof res.windowCount === 'number') { p.setProperty('WIN_COUNT', String(res.windowCount)); p.setProperty('WIN_FROM', res.from || ''); }
    }
    writeStatus_(ss, mode, sum, '');
    if (!sum.unchanged) buildSummary_();
    return sum;
  } catch (e) {
    writeStatus_(SpreadsheetApp.getActive(), mode, null, String(e && e.message || e));
    // App lỗi vẫn làm mới Tổng quan từ dữ liệu đang có trên sheet (gồm cả dòng team gõ tay).
    try { buildSummary_(); } catch (e2) { /* bỏ qua */ }
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function statusTab_(ss) {
  let sh = ss.getSheetByName(CFG.STATUS_TAB);
  if (!sh) {
    sh = ss.insertSheet(CFG.STATUS_TAB);
    sh.getRange(1, 1, 1, 7).setValues([['Lúc', 'Kiểu', 'Ca đọc từ app', 'Dòng cập nhật', 'Dòng thêm', 'Đánh dấu đã xoá', 'Lỗi']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function writeStatus_(ss, mode, sum, err) {
  const sh = statusTab_(ss);
  if (sum && sum.unchanged && !err) {
    // Lượt "không đổi" chỉ cập nhật ô giờ ở dòng 2 cột I, không thêm dòng nhật ký (96 lượt/ngày).
    sh.getRange(1, 9).setValue('Hỏi app lần cuối');
    sh.getRange(2, 9).setValue(new Date());
    return;
  }
  sh.insertRowAfter(1);
  sh.getRange(2, 1, 1, 7).setValues([[new Date(), mode === 'full' ? 'Cả tháng' : 'Bấm đồng bộ', sum ? sum.rows : '', sum ? sum.updated : '',
    sum ? sum.added : '', sum ? sum.removed : '', err]]);
  sh.getRange(1, 9).setValue('Hỏi app lần cuối');
  sh.getRange(2, 9).setValue(new Date());
  const extra = sh.getLastRow() - 301;
  if (extra > 0) sh.deleteRows(302, extra); // giữ 300 dòng nhật ký
}

// ───────────────────────────── menu + trigger ─────────────────────────────

function onOpen() {
  SpreadsheetApp.getUi().createMenu('LiveOps')
    .addItem('Đồng bộ ngay', 'syncNow')
    .addItem('Đồng bộ lại cả tháng…', 'resyncMonth')
    .addItem('Làm mới Tổng quan', 'refreshSummary')
    .addItem('Làm đẹp lại các tab', 'restyleAll')
    .addItem('Dựng lại các tab từ đầu…', 'rebuildAll')
    .addSeparator()
    .addItem('Cài đặt…', 'setup')
    .addToUi();
}

function syncNow() {
  const s = runSync_('delta');
  SpreadsheetApp.getActive().toast(s.skipped ? 'Đang có lượt đồng bộ khác chạy' : s.unchanged ? 'Không có gì mới trên app' :
    'Cập nhật ' + s.updated + ' · thêm ' + s.added + (s.removed ? ' · đánh dấu xoá ' + s.removed : ''), 'LiveOps', 6);
}

/** Bản cũ cài hẹn giờ 15 phút / thứ Hai gọi 2 hàm này. Giữ tên để hẹn giờ cũ không báo lỗi "không tìm thấy hàm":
 *  lần chạy kế tiếp tự gỡ hẹn giờ và không làm gì thêm (02/12: chuyển sang chỉ chạy khi bấm). */
function autoSync() { stopAuto(true); }

function weeklyFull() { stopAuto(true); }

function resyncMonth() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Đồng bộ lại cả tháng', 'Nhập tháng dạng 2026-11', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const m = r.getResponseText().trim().match(/^(\d{4})-(\d{1,2})$/);
  if (!m) { ui.alert('Sai dạng, ví dụ 2026-11'); return; }
  const y = Number(m[1]); const mo = Number(m[2]);
  const from = y + '-' + ('0' + mo).slice(-2) + '-01';
  const to = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const s = runSync_('full', from, to);
  SpreadsheetApp.getActive().toast('Tháng ' + mo + ': cập nhật ' + s.updated + ' · thêm ' + s.added, 'LiveOps', 6);
}

/** Menu: xoá các tab DO SCRIPT TẠO (ô A1 = "CA") + Tổng quan, rồi chép lại cả cửa sổ. Tab bản sao file cũ không bị xoá. */
function rebuildAll() {
  const ui = SpreadsheetApp.getUi();
  const ok = ui.alert('Dựng lại các tab từ đầu',
    'Xoá các tab ca do script tạo + Tổng quan rồi chép lại từ app (tháng trước + tháng này). Dòng gõ tay và "Ghi chú tay" trong các tab đó sẽ MẤT. Tiếp tục?',
    ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  const ss = SpreadsheetApp.getActive();
  if (ss.getSheets().length === 0) return;
  // Google không cho xoá tab cuối cùng ⇒ giữ tab _Đồng bộ (tạo nếu chưa có).
  writeStatus_(ss, 'full', { rows: '', updated: '', added: '', removed: '' }, 'Dựng lại từ đầu');
  ss.getSheets().forEach(function (sh) {
    const name = sh.getName();
    if (name === CFG.STATUS_TAB) return;
    const mine = name === CFG.SUMMARY_TAB || name === CFG.DAYS_TAB || normHeader_(sh.getRange(1, 1).getValue()) === 'ca';
    if (mine) ss.deleteSheet(sh);
  });
  ['STAMP', 'SINCE', 'WIN_COUNT', 'WIN_FROM', 'FX_STYLE'].forEach(function (k) { props_().deleteProperty(k); });
  FX_STYLE_ = null;
  const s = runSync_('full');
  ui.alert('Xong: ' + s.added + ' dòng.');
}

function setup() {
  const ui = SpreadsheetApp.getUi();
  const u = ui.prompt('Cài đặt (1/2)', 'Địa chỉ app, ví dụ https://ten-app.vercel.app', ui.ButtonSet.OK_CANCEL);
  if (u.getSelectedButton() !== ui.Button.OK) return;
  const t = ui.prompt('Cài đặt (2/2)', 'Mã đồng bộ (SHEET_FEED_TOKEN trên Vercel)', ui.ButtonSet.OK_CANCEL);
  if (t.getSelectedButton() !== ui.Button.OK) return;
  const base = u.getResponseText().trim().replace(/\/+$/, '');
  const p = props_();
  p.setProperty('FEED_URL', base + '/api/sheet-feed');
  p.setProperty('FEED_TOKEN', t.getResponseText().trim());
  ['STAMP', 'SINCE', 'WIN_COUNT', 'WIN_FROM'].forEach(function (k) { p.deleteProperty(k); });
  stopAuto(true); // gỡ hẹn giờ của bản cũ nếu còn
  const s = runSync_('full');
  ui.alert('Đã cài. Lần đầu: ' + s.added + ' dòng mới, ' + s.updated + ' dòng cập nhật. Cần số mới thì bấm LiveOps ▸ Đồng bộ ngay.');
}

function stopAuto(silent) {
  ScriptApp.getProjectTriggers().forEach(function (tr) {
    const f = tr.getHandlerFunction();
    if (f === 'autoSync' || f === 'weeklyFull') ScriptApp.deleteTrigger(tr);
  });
  if (silent !== true) SpreadsheetApp.getActive().toast('Đã gỡ hẹn giờ tự chạy', 'LiveOps', 6);
}
