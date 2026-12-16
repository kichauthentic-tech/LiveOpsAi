import type { Talent } from "../../../types";
import type { DayKind } from "../placementRules";
import type { NightRule } from "../monthRules";
import { addDays, isoWeekStart } from "../../dateUtils";
import { rankCandidates, type RankContext } from "../candidates";
import { describeMonthRule, type MonthRule } from "../monthRules";
import type { PersonLoad } from "../monthPlanner";
import { personLoad } from "../byPerson";
import { checkRuleProposal, type BrandEdit, type LaneEdit, type RuleEdit, type RuleEnv, type RuleProposalRow } from "./ruleProposal";
import { checkProposal, type ProposalInput, type ProposalRow } from "./proposal";
import { analyzeRoster, shiftHours, type RosterAnalysis, type RosterIssue, type RosterRole, type RosterShift } from "../rules";

// Công cụ của trợ lý lịch Điều Phối (Đợt 1, 02/12/2026). Hàm thuần, chạy Ở TRÌNH DUYỆT trên đúng dữ liệu đang hiện trên màn:
// model chỉ chọn công cụ + giải thích, KHÔNG tự tính. Đặc tả công cụ (tên, tham số) ở `toolSpecs.ts` dùng chung với server.
// Không có công cụ nào ghi: `de_xuat_xep` (Đợt 2) chỉ KIỂM + gửi bảng đề xuất; người dùng bấm Áp dụng ở UI thì mới ghi nháp. Không đưa rate, lương, chi phí, SĐT, ngày sinh vào kết quả.

export interface RosterChatData {
  today: string;
  /** Tháng đang xem ("YYYY-MM"). */
  month: string;
  /** "cả tháng 12" / "ngày 1–15 tháng 12" — phạm vi tính của `workload` (đúng ô chọn phạm vi trên màn). */
  scopeLabel: string;
  /** Ca của tháng + 7 ngày trước + 1 ngày sau (bắt khoảng nghỉ / chuỗi ngày qua ranh giới tháng). */
  shifts: readonly RosterShift[];
  /** Ngữ cảnh xếp hạng ứng viên (cùng cái màn dùng); `shifts`/`weekStart` được thay theo từng ca. */
  ctx: RankContext;
  familiar: (talentId: string, channelKey: string) => number;
  talents: readonly Talent[];
  nameOf: (talentId: string) => string;
  brandName: (brandId: string) => string;
  /** Khối lượng từng người (`planMonth` reportOnly) — cùng số với bảng "Khối lượng nhân sự". */
  workload: readonly PersonLoad[];
  monthRules: readonly MonthRule[];
  /** Brand có lưới luật (id + tên) — để đổi luật theo tên brand. */
  brands: readonly { id: string; name: string; platforms: readonly string[] }[];
  /** Luật tháng đã nạp xong từ DB/trình duyệt chưa. */
  rulesLoaded: boolean;
  /** Trần tháng tự suy từ 3 tháng đã qua (0 = chưa đủ lịch sử). */
  autoMax: (talentId: string) => number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const DOW = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const dowOf = (date: string) => DOW[new Date(`${date}T00:00:00Z`).getUTCDay()];
/** Bỏ dấu + hoa thường: "Thảo" khớp "thao". */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
const PLATFORM_FOLD = (p: string) => fold(p);
const roleOfInput = (v: unknown): RosterRole => (v === "tro" ? "co_host" : "host");
const roleLabel = (r: RosterRole) => (r === "host" ? "host" : "trợ");

/** Quá ngưỡng này (ký tự JSON) thì cắt bớt dòng — giữ mỗi lượt công cụ nhỏ để câu hỏi rẻ. */
const MAX_RESULT_CHARS = 14_000;

type Json = Record<string, unknown>;

export interface RosterToolRuntime {
  run(name: string, input: unknown): Json;
  /** Khoá ca (`RosterShift.key`) mà model đã chỉ qua `hien_ca`, theo thứ tự. */
  shownKeys(): string[];
  /** Bảng đề xuất xếp nháp (lần gọi `de_xuat_xep` cuối) — UI hiện ô tick, chưa ghi gì. */
  proposal(): ProposalRow[];
  /** Bảng đề xuất đổi luật giờ (lần gọi `de_xuat_luat` cuối). */
  ruleProposal(): RuleProposalRow[];
}

/** Môi trường kiểm luật giờ (dùng cả lúc model đề xuất và lúc người dùng bấm Áp dụng). */
export function ruleEnvOf(data: RosterChatData): RuleEnv {
  return {
    month: data.month,
    today: data.today,
    current: data.monthRules,
    loaded: data.rulesLoaded,
    talents: data.talents,
    nameOf: data.nameOf,
    brands: data.brands,
    autoMax: data.autoMax,
    scheduledHours: (id) => {
      const l = personLoad(data.shifts, id, data.month);
      return l.host + l.co;
    }
  };
}

export function createRosterToolRuntime(data: RosterChatData): RosterToolRuntime {
  // Mã ca ngắn (tiết kiệm token so với khoá dài): o|s + 6+ ký tự đầu id — ổn định giữa các câu hỏi, mở rộng nếu trùng.
  const byCode = new Map<string, RosterShift>();
  const codeOfKey = new Map<string, string>();
  for (const s of data.shifts) {
    const id = (s.sessionId ?? s.slotId ?? s.key).replace(/-/g, "");
    let n = 6;
    let code = `${s.kind === "open" ? "o" : "s"}${id.slice(0, n)}`;
    while (byCode.has(code) && n < 40) {
      n += 1;
      code = `${s.kind === "open" ? "o" : "s"}${id.slice(0, n)}`;
    }
    byCode.set(code, s);
    codeOfKey.set(s.key, code);
  }

  const monthShifts = data.shifts.filter((s) => s.date.startsWith(data.month));
  const monthFirst = `${data.month}-01`;
  const monthLast = monthShifts.reduce((m, s) => (s.date > m ? s.date : m), monthFirst);

  // Lỗi / cảnh báo theo ca: chạy luật tuần cho từng tuần của tháng (mỗi ca thuộc đúng một tuần), có nhớ lại.
  const issuesByShift = new Map<string, RosterIssue[]>();
  const weekAn = new Map<string, RosterAnalysis>();
  const analysisOfWeek = (weekStart: string): RosterAnalysis => {
    let an = weekAn.get(weekStart);
    if (!an) {
      an = analyzeRoster(data.shifts as RosterShift[], data.ctx.rules, weekStart, data.nameOf, data.familiar, data.ctx.brandRules);
      weekAn.set(weekStart, an);
    }
    return an;
  };
  const issueIndex = () => {
    if (issuesByShift.size > 0) return issuesByShift;
    for (let w = isoWeekStart(monthFirst); w <= monthLast; w = addDays(w, 7)) {
      for (const i of analysisOfWeek(w).issues) {
        const list = issuesByShift.get(i.shiftKey) ?? [];
        list.push(i);
        issuesByShift.set(i.shiftKey, list);
      }
    }
    issuesByShift.set("", []); // đánh dấu đã dựng (kể cả khi không có lỗi nào)
    return issuesByShift;
  };
  const issuesOf = (s: RosterShift) => issueIndex().get(s.key) ?? [];
  const SEV: Record<RosterIssue["severity"], string> = { block: "CHẶN", hole: "THIẾU", warn: "cảnh báo" };

  const statusOf = (s: RosterShift) => (s.kind === "session" ? "da_cong_bo" : s.drafted ? "nhap" : "mo_chua_xep");
  const needsHost = (s: RosterShift) => !s.hostId;
  const needsCo = (s: RosterShift) => !s.coHostId && !s.noAssistant;

  const row = (s: RosterShift): Json => ({
    ma: codeOfKey.get(s.key),
    ngay: `${s.date} (${dowOf(s.date)})`,
    gio: `${s.startTime}-${s.endTime}`,
    so_gio: round1(shiftHours(s)),
    brand: s.brandName,
    san: s.platform,
    host: s.hostId ? data.nameOf(s.hostId) : null,
    tro: s.coHostId ? data.nameOf(s.coHostId) : s.noAssistant ? "(No Asst: ca không cần trợ)" : null,
    trang_thai: statusOf(s),
    ...(s.segmented ? { chia_doan_nguoi: true } : {}),
    ...(issuesOf(s).length ? { loi: issuesOf(s).map((i) => `${SEV[i.severity]}: ${i.text}`) } : {}),
    ...(s.registrants.length ? { dang_ky: s.registrants.map(data.nameOf) } : {})
  });

  // ---- tìm người theo tên ------------------------------------------------------------------------------------------
  type Found = { talent: Talent } | { many: string[] } | { none: true };
  const findPerson = (query: unknown): Found => {
    const q = fold(String(query ?? ""));
    if (!q) return { none: true };
    const labelOf = (t: Talent) => data.nameOf(t.id);
    const exact = data.talents.filter((t) => fold(labelOf(t)) === q || fold(t.name) === q);
    if (exact.length === 1) return { talent: exact[0] };
    const pool = exact.length > 1 ? exact : data.talents.filter((t) => fold(labelOf(t)).includes(q) || fold(t.name).includes(q));
    if (pool.length === 1) return { talent: pool[0] };
    if (pool.length === 0) return { none: true };
    return { many: pool.slice(0, 8).map((t) => `${labelOf(t)} (${t.name})`) };
  };

  const loadRow = (talentId: string, role: RosterRole) => data.workload.find((l) => l.talentId === talentId && l.role === role);

  // ---- công cụ -----------------------------------------------------------------------------------------------------
  const tongQuan = (): Json => {
    const issues = [...issueIndex().values()].flat();
    const bySev = (sev: RosterIssue["severity"]) => issues.filter((i) => i.severity === sev).length;
    const brands = new Map<string, { ca: number; thieu_host: number; thieu_tro: number; gio: number }>();
    for (const s of monthShifts) {
      const k = `${s.brandName} · ${s.platform}`;
      const b = brands.get(k) ?? { ca: 0, thieu_host: 0, thieu_tro: 0, gio: 0 };
      b.ca += 1;
      b.gio += shiftHours(s);
      if (needsHost(s)) b.thieu_host += 1;
      if (needsCo(s)) b.thieu_tro += 1;
      brands.set(k, b);
    }
    return {
      thang: data.month,
      hom_nay: data.today,
      du_lieu_tu_den: `${monthFirst} → ${monthLast}`,
      so_ca: monthShifts.length,
      da_cong_bo: monthShifts.filter((s) => statusOf(s) === "da_cong_bo").length,
      nhap: monthShifts.filter((s) => statusOf(s) === "nhap").length,
      mo_chua_xep: monthShifts.filter((s) => statusOf(s) === "mo_chua_xep").length,
      ca_thieu_host: monthShifts.filter(needsHost).length,
      ca_thieu_tro: monthShifts.filter(needsCo).length,
      loi_chan: bySev("block"),
      loi_thieu_nguoi: bySev("hole"),
      canh_bao: bySev("warn"),
      so_gio_ca_thang: round1(monthShifts.reduce((a, s) => a + shiftHours(s), 0)),
      theo_kenh: [...brands.entries()].map(([kenh, b]) => ({ kenh, ...b, gio: round1(b.gio) })),
      pham_vi_khoi_luong_nguoi: data.scopeLabel,
      luat_tuan: { toi_da_gio_tuan: data.ctx.rules.maxWeekHours, canh_bao_tu_gio_tuan: data.ctx.rules.warnWeekHours, nghi_toi_thieu_gio: data.ctx.rules.minRestHours, toi_da_gio_ngay: data.ctx.rules.maxDayHours }
    };
  };

  const timCa = (input: Json): Json => {
    const brand = typeof input.brand === "string" ? fold(input.brand) : "";
    const san = typeof input.san === "string" ? PLATFORM_FOLD(input.san) : "";
    const thieu = input.thieu as string | undefined;
    // Hỏi "thiếu người" mà không nêu ngày ⇒ chỉ tính từ hôm nay và bỏ ca huỷ — cùng cách đếm của nút "Ca thiếu người" trên màn hình.
    // (Ca đã qua ngày hoặc đã huỷ không còn ai đăng ký được; ai muốn xem vẫn truyền tu_ngay.)
    const explicitFrom = typeof input.tu_ngay === "string";
    const from = explicitFrom ? (input.tu_ngay as string) : thieu && data.today > monthFirst ? data.today : monthFirst;
    const to = typeof input.den_ngay === "string" ? input.den_ngay : monthLast;
    const status = input.trang_thai as string | undefined;
    const coLoi = input.co_loi as string | undefined;
    const who = typeof input.nguoi === "string" && input.nguoi.trim() ? findPerson(input.nguoi) : null;
    if (who && "many" in who) return { can_hoi_lai: "Tên khớp nhiều người", khop: who.many };
    if (who && "none" in who) return { khong_thay_nguoi: String(input.nguoi) };
    const pid = who && "talent" in who ? who.talent.id : "";
    const limit = Math.max(1, Math.min(40, Number(input.gioi_han) || 25));
    const rows = data.shifts
      .filter((s) => s.date >= from && s.date <= to)
      .filter((s) => !thieu || !s.cancelled)
      .filter((s) => !brand || fold(s.brandName).includes(brand))
      .filter((s) => !san || PLATFORM_FOLD(s.platform) === san)
      .filter((s) => thieu !== "host" || needsHost(s))
      .filter((s) => thieu !== "tro" || needsCo(s))
      .filter((s) => thieu !== "bat_ky" || needsHost(s) || needsCo(s))
      .filter((s) => !status || statusOf(s) === status)
      .filter((s) => !pid || s.hostId === pid || s.coHostId === pid)
      .filter((s) => {
        if (!coLoi) return true;
        const l = issuesOf(s);
        return coLoi === "chan" ? l.some((i) => i.severity === "block") : coLoi === "canh_bao" ? l.some((i) => i.severity === "warn") : l.length > 0;
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.brandName.localeCompare(b.brandName));
    return {
      tong_khop: rows.length,
      hien_thi: Math.min(rows.length, limit),
      ...(thieu && !explicitFrom && from > monthFirst ? { ghi_chu_pham_vi: `Chỉ tính ca từ hôm nay (${from}), bỏ ca huỷ — giống nút "Ca thiếu người" trên màn hình. Muốn xem cả ca đã qua, truyền tu_ngay.` } : {}),
      ca: rows.slice(0, limit).map(row)
    };
  };

  const baoCaoNguoi = (input: Json): Json => {
    const f = findPerson(input.nguoi);
    if ("many" in f) return { can_hoi_lai: "Tên khớp nhiều người, hỏi lại người dùng là ai", khop: f.many };
    if ("none" in f) return { khong_thay_nguoi: String(input.nguoi ?? "") };
    const t = f.talent;
    const loads = (["host", "co_host"] as const)
      .map((r) => loadRow(t.id, r))
      .filter((l): l is PersonLoad => !!l)
      .map((l) => ({
        vai: roleLabel(l.role),
        gio_da_live: round1(l.pastHours),
        gio_sap_toi: round1(Math.max(0, l.fixedHours - l.draftHours - l.pastHours)),
        gio_nhap: round1(l.draftHours),
        tong_gio: round1(l.hours),
        toi_thieu: round1(l.min),
        toi_da: round1(l.max),
        tinh_trang: { below: "dưới tối thiểu", ok: "trong khoảng", over: "vượt tối đa", idle: "chưa có ca" }[l.status],
        so_ca: l.shifts,
        da_dang_ky_ca: l.registered,
        da_dang_ky_gio: round1(l.registeredHours)
      }));
    const load = personLoad(data.shifts as RosterShift[], t.id, data.month);
    const mine = monthShifts.filter((s) => s.hostId === t.id || s.coHostId === t.id).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    const rules = data.monthRules
      .filter((r) => r.talentId === t.id)
      .map((r) => ({ vai: r.role === "host" ? "host" : "trợ", mo_ta: describeMonthRule(r, data.brandName, data.autoMax(t.id)), ...(r.note.trim() ? { ghi_chu: r.note.trim() } : {}) }));
    return {
      nguoi: data.nameOf(t.id),
      ho_ten: t.name,
      vai_ho_so: t.role === "Assistant" ? "trợ live" : "host",
      pham_vi_gio: data.scopeLabel,
      khoi_luong: loads.length ? loads : "chưa có ca hay đăng ký nào trong phạm vi này",
      gio_theo_tuan: Object.fromEntries([...load.byWeek.entries()].sort().map(([w, h]) => [w, round1(h)])),
      luat_gio_thang: rules.length ? rules : "chưa đặt luật riêng (dùng giờ tối đa app tự tính / mặc định)",
      tran_tu_suy: data.autoMax(t.id) || null,
      ca_dang_dung: mine.length,
      ca: mine.slice(0, 30).map(row),
      ca_co_canh_bao: mine.filter((s) => issuesOf(s).length > 0).length
    };
  };

  const congBangGio = (input: Json): Json => {
    const role = roleOfInput(input.vai);
    const rows = data.workload.filter((l) => l.role === role && (l.hours > 0 || l.registeredHours > 0));
    if (rows.length === 0) return { ket_qua: `Chưa có ${roleLabel(role)} nào có giờ hoặc đăng ký trong ${data.scopeLabel}.` };
    const withHours = rows.filter((l) => l.hours > 0);
    const hours = withHours.map((l) => l.hours).sort((a, b) => a - b);
    const total = hours.reduce((a, b) => a + b, 0);
    const mean = withHours.length ? total / withHours.length : 0;
    const median = hours.length ? (hours.length % 2 ? hours[(hours.length - 1) / 2] : (hours[hours.length / 2 - 1] + hours[hours.length / 2]) / 2) : 0;
    // Gini trên giờ của những người có giờ: 0 = đều tuyệt đối, càng gần 1 càng dồn vào ít người.
    let gini = 0;
    if (hours.length > 1 && total > 0) {
      let acc = 0;
      hours.forEach((h, i) => (acc += (2 * (i + 1) - hours.length - 1) * h));
      gini = acc / (hours.length * total);
    }
    const top3 = [...hours].sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
    const ratio = (l: PersonLoad) => (l.max > 0 ? l.hours / l.max : 0);
    const ratios = withHours.filter((l) => l.max > 0).map(ratio);
    const meanRatio = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0;
    const GAP = 0.25;
    const name = (l: PersonLoad) => data.nameOf(l.talentId);
    const sorted = [...rows].sort((a, b) => b.hours - a.hours);
    // Danh sách đầy đủ vài chục người vẫn nhỏ; cắt ở 24 từng làm mất đúng nhóm "ít giờ nhất" (xếp giảm dần ⇒ đuôi bị bỏ).
    const LIMIT = 45;
    const pick = (l: PersonLoad) => ({ nguoi: name(l), gio: round1(l.hours), toi_thieu: round1(l.min), da_dang_ky_gio: round1(l.registeredHours) });
    return {
      nhom: roleLabel(role),
      pham_vi: data.scopeLabel,
      nguong_dung: `lệch nhiều = giờ/mức tối đa của người đó cách mức trung bình cả nhóm từ ${GAP * 100} điểm % trở lên; đăng ký nhiều mà xếp ít = đăng ký ≥ 8 giờ nhưng được xếp dưới nửa số đó. Đây là thước của trợ lý, không phải luật app.`,
      so_nguoi_co_gio: withHours.length,
      tong_gio: round1(total),
      trung_binh_gio: round1(mean),
      trung_vi_gio: round1(median),
      cao_nhat: withHours.length ? { nguoi: name([...withHours].sort((a, b) => b.hours - a.hours)[0]), gio: round1(Math.max(...hours)) } : null,
      thap_nhat: withHours.length ? { nguoi: name([...withHours].sort((a, b) => a.hours - b.hours)[0]), gio: round1(Math.min(...hours)) } : null,
      ba_nguoi_nhieu_gio_nhat: sorted.slice(0, 3).map(pick),
      ba_nguoi_it_gio_nhat: sorted.slice(-3).reverse().map(pick),
      chenh_cao_thap_gio: hours.length ? round1(hours[hours.length - 1] - hours[0]) : 0,
      ba_nguoi_nhieu_nhat_chiem: total > 0 ? `${Math.round((top3 / total) * 100)}% tổng giờ` : null,
      he_so_gini: round1(gini * 100) / 100,
      gio_tren_tran_trung_binh: ratios.length ? `${Math.round(meanRatio * 100)}%` : null,
      vuot_tran: rows.filter((l) => l.status === "over").map((l) => ({ nguoi: name(l), gio: round1(l.hours), tran: round1(l.max) })),
      duoi_toi_thieu: rows.filter((l) => l.status === "below").map((l) => ({ nguoi: name(l), gio: round1(l.hours), toi_thieu: round1(l.min), da_dang_ky_gio: round1(l.registeredHours) })),
      lech_nhieu_so_voi_trung_binh: withHours
        .filter((l) => l.max > 0 && Math.abs(ratio(l) - meanRatio) >= GAP)
        .map((l) => ({ nguoi: name(l), gio: round1(l.hours), tran: round1(l.max), gio_tren_tran: `${Math.round(ratio(l) * 100)}%`, huong: ratio(l) > meanRatio ? "nhiều hơn trung bình nhóm" : "ít hơn trung bình nhóm" })),
      dang_ky_nhieu_xep_it: rows.filter((l) => l.registeredHours >= 8 && l.hours < l.registeredHours * 0.5).map((l) => ({ nguoi: name(l), da_dang_ky_gio: round1(l.registeredHours), duoc_xep_gio: round1(l.hours) })),
      tung_nguoi: sorted.slice(0, LIMIT).map((l) => ({ nguoi: name(l), gio: round1(l.hours), tran: round1(l.max), toi_thieu: round1(l.min), da_dang_ky_gio: round1(l.registeredHours), tinh_trang: l.status })),
      ...(sorted.length > LIMIT ? { con_lai: sorted.length - LIMIT } : {})
    };
  };

  const ungVien = (input: Json): Json => {
    const role = roleOfInput(input.vai);
    const codes = (Array.isArray(input.ma_ca) ? input.ma_ca : []).map(String).slice(0, 5);
    const topN = Math.max(1, Math.min(8, Number(input.so_nguoi) || 5));
    if (codes.length === 0) return { loi: "Thiếu mã ca" };
    const out: Json[] = [];
    for (const code of codes) {
      const s = byCode.get(code);
      if (!s) {
        out.push({ ma: code, loi: "Không có ca này (mã sai hoặc ngoài phạm vi dữ liệu)" });
        continue;
      }
      if (role === "co_host" && s.noAssistant) {
        out.push({ ...row(s), ghi_chu: "Ca gắn No Asst: không có chỗ trợ" });
        continue;
      }
      const weekStart = isoWeekStart(s.date);
      const ctx: RankContext = { ...data.ctx, shifts: data.shifts as RosterShift[], weekStart };
      const ranked = rankCandidates(s, role, ctx, analysisOfWeek(weekStart));
      const view = (talentId: string) => {
        const l = loadRow(talentId, role);
        return l ? { gio_thang: round1(l.hours), tran_gio: round1(l.max) } : { gio_thang: 0, tran_gio: null };
      };
      const ok = ranked.filter((c) => !c.blocked);
      const blocked = ranked.filter((c) => c.blocked && c.registered);
      out.push({
        ...row(s),
        vai_can: roleLabel(role),
        dang_dung: (role === "host" ? s.hostId : s.coHostId) ? data.nameOf((role === "host" ? s.hostId : s.coHostId)!) : null,
        de_xuat: ok.slice(0, topN).map((c) => ({
          nguoi: data.nameOf(c.talentId),
          da_dang_ky: c.registered,
          gio_tuan_hien_tai: round1(c.weekHours),
          quen_kenh_so_ca: c.famHost + c.famCo,
          ...view(c.talentId),
          ...(c.issues.length ? { canh_bao_neu_xep: c.issues } : {})
        })),
        so_nguoi_xep_duoc: ok.length,
        ...(blocked.length ? { bi_chan: blocked.slice(0, 6).map((c) => ({ nguoi: data.nameOf(c.talentId), da_dang_ky: true, ly_do: c.blocked })) } : {})
      });
    }
    return { ca: out };
  };

  const shown: string[] = [];
  const hienCa = (input: Json): Json => {
    const codes = (Array.isArray(input.ma_ca) ? input.ma_ca : []).map(String).slice(0, 8);
    const ok = codes.filter((c) => byCode.has(c));
    for (const c of ok) {
      const key = byCode.get(c)!.key;
      if (!shown.includes(key)) shown.push(key);
    }
    return { da_hien: ok.length, ...(ok.length < codes.length ? { ma_sai: codes.filter((c) => !byCode.has(c)) } : {}) };
  };

  let proposal: ProposalRow[] = [];
  const deXuatXep = (input: Json): Json => {
    const raw = (Array.isArray(input.dong) ? input.dong : []).slice(0, 12) as Json[];
    if (raw.length === 0) return { loi: "Thiếu dòng đề xuất" };
    const rows: ProposalInput[] = [];
    const unknown: Json[] = [];
    for (const r of raw) {
      const s = byCode.get(String(r.ma_ca));
      const who = findPerson(r.nguoi);
      if (!s) unknown.push({ ma_ca: r.ma_ca, nguoi: r.nguoi, ly_do_loai: "Mã ca sai hoặc ngoài phạm vi dữ liệu" });
      else if ("many" in who) unknown.push({ ma_ca: r.ma_ca, nguoi: r.nguoi, ly_do_loai: "Tên khớp nhiều người", khop: who.many });
      else if ("none" in who) unknown.push({ ma_ca: r.ma_ca, nguoi: r.nguoi, ly_do_loai: "Không thấy người này" });
      else rows.push({ key: s.key, role: roleOfInput(r.vai), talentId: who.talent.id, reason: typeof r.ly_do === "string" ? r.ly_do : "" });
    }
    const res = checkProposal({ shifts: data.shifts, ctx: data.ctx, talents: data.talents, nameOf: data.nameOf, today: data.today }, rows);
    proposal = res.ok;
    return {
      hop_le: res.ok.map((r) => ({ ma: codeOfKey.get(r.key), ca: r.label, vai: roleLabel(r.role), nguoi: r.talentName, ...(r.replaces ? { thay_nhap_cua: r.replaces } : {}), gio_tuan_sau_ca: r.weekHoursAfter, ...(r.warnings.length ? { canh_bao: r.warnings } : {}) })),
      bi_loai: [...unknown, ...res.rejected.map((r) => ({ ma: codeOfKey.get(r.key), ca: r.label, nguoi: r.talentName, vai: roleLabel(r.role), ly_do_loai: r.why }))],
      ghi_chu: res.ok.length ? "Đã gửi bảng cho người dùng tick và bấm Áp dụng — CHƯA ghi gì vào lịch. Nói rõ dòng nào bị loại và vì sao." : "Không dòng nào hợp lệ — không có bảng nào được gửi."
    };
  };

  let ruleProposal: RuleProposalRow[] = [];
  const NIGHTS = ["any", "only", "no"];
  const DAYS = ["weekend", "camp", "regular"];
  const deXuatLuat = (input: Json): Json => {
    const raw = (Array.isArray(input.dong) ? input.dong : []).slice(0, 10) as Json[];
    if (raw.length === 0) return { loi: "Thiếu dòng đề xuất" };
    const edits: RuleEdit[] = [];
    const unknown: Json[] = [];
    for (const r of raw) {
      const who = findPerson(r.nguoi);
      if ("many" in who) {
        unknown.push({ nguoi: r.nguoi, ly_do_loai: "Tên khớp nhiều người", khop: who.many });
        continue;
      }
      if ("none" in who) {
        unknown.push({ nguoi: r.nguoi, ly_do_loai: "Không thấy người này" });
        continue;
      }
      const brands: BrandEdit[] = [];
      const lanes: LaneEdit[] = [];
      let brandErr = "";
      const brandOf = (name: unknown) => {
        const q = fold(String(name ?? ""));
        const hit = data.brands.filter((x) => q && fold(x.name).includes(q));
        if (hit.length !== 1) brandErr = `Brand "${String(name)}" ${hit.length ? "khớp nhiều brand" : "không có"}`;
        return hit.length === 1 ? hit[0] : null;
      };
      const hoursOf = (v: unknown) => (v === "x" ? "x" : v === null ? null : Number(v));
      for (const b of (Array.isArray(r.brand) ? r.brand : []) as Json[]) {
        const hit = brandOf(b.ten);
        if (!hit) continue;
        brands.push({
          brandId: hit.id,
          ...(b.gio !== undefined ? { hours: hoursOf(b.gio) } : {}),
          ...(b.loai_ngay !== undefined ? { days: b.loai_ngay === null ? null : ((b.loai_ngay as unknown[]).filter((d) => DAYS.includes(String(d))) as DayKind[]) } : {}),
          ...(b.ca_dem !== undefined ? { night: b.ca_dem === null ? null : NIGHTS.includes(String(b.ca_dem)) ? (b.ca_dem as NightRule) : undefined } : {})
        });
      }
      for (const l of (Array.isArray(r.lan) ? r.lan : []) as Json[]) {
        const hit = brandOf(l.brand);
        if (hit) lanes.push({ brandId: hit.id, platform: String(l.san), hours: hoursOf(l.gio) });
      }
      if (brandErr) {
        unknown.push({ nguoi: r.nguoi, ly_do_loai: brandErr });
        continue;
      }
      const num = (v: unknown) => (v === undefined ? undefined : v === null ? null : Number(v));
      edits.push({
        talentId: who.talent.id,
        role: r.vai === "tro" ? "assistant" : "host",
        maxHours: num(r.tran_thang),
        firstHalfMax: num(r.nua_dau),
        roleHours: num(r.tran_vai),
        ...(NIGHTS.includes(String(r.ca_dem)) ? { night: r.ca_dem as RuleEdit["night"] } : {}),
        ...(Array.isArray(r.loai_ngay) ? { dayKinds: (r.loai_ngay as unknown[]).filter((d) => DAYS.includes(String(d))) as RuleEdit["dayKinds"] } : {}),
        ...(brands.length ? { brands } : {}),
        ...(lanes.length ? { lanes } : {}),
        ...(typeof r.ghi_chu === "string" ? { note: r.ghi_chu } : {}),
        reason: typeof r.ly_do === "string" ? r.ly_do : ""
      });
    }
    const res = checkRuleProposal(ruleEnvOf(data), edits);
    ruleProposal = res.ok;
    return {
      hop_le: res.ok.map((r) => ({ nguoi: r.talentName, vai: r.role === "host" ? "host" : "trợ", truoc: r.before, sau: r.after, ...(r.warnings.length ? { canh_bao: r.warnings } : {}) })),
      bi_loai: [...unknown, ...res.rejected.map((r) => ({ nguoi: r.talentName, vai: r.role === "host" ? "host" : "trợ", ly_do_loai: r.why }))],
      ghi_chu: res.ok.length ? "Đã gửi bảng cho người dùng tick và bấm Áp dụng — CHƯA lưu gì vào lưới luật. Nói rõ dòng nào bị loại và vì sao." : "Không dòng nào hợp lệ — không có bảng nào được gửi."
    };
  };

  const TOOLS: Record<string, (input: Json) => Json> = {
    tong_quan: () => tongQuan(),
    tim_ca: timCa,
    bao_cao_nguoi: baoCaoNguoi,
    cong_bang_gio: congBangGio,
    ung_vien: ungVien,
    de_xuat_xep: deXuatXep,
    de_xuat_luat: deXuatLuat,
    hien_ca: hienCa
  };

  return {
    run(name, input) {
      const fn = TOOLS[name];
      if (!fn) throw new Error(`Không có công cụ "${name}"`);
      const res = fn(input && typeof input === "object" ? (input as Json) : {});
      // Cắt bớt nếu quá dài (hiếm): bỏ phần đuôi các mảng lớn rồi báo.
      const text = JSON.stringify(res);
      if (text.length <= MAX_RESULT_CHARS) return res;
      const slim: Json = { ...res };
      for (const k of Object.keys(slim)) {
        const v = slim[k];
        if (Array.isArray(v) && v.length > 8) slim[k] = v.slice(0, Math.max(8, Math.floor((v.length * MAX_RESULT_CHARS) / text.length)));
      }
      return { ...slim, ghi_chu_cat_bot: "Kết quả dài nên đã cắt bớt; thu hẹp điều kiện nếu cần thấy đủ." };
    },
    shownKeys: () => [...shown],
    proposal: () => proposal,
    ruleProposal: () => ruleProposal
  };
}
