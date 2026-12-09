import type { Talent } from "../../../types";
import type { DayKind } from "../placementRules";
import { checkRule, describeMonthRule, emptyMonthRule, hasContent, isMonthLocked, type BrandRule, type MonthRule, type NightRule, type RuleRole } from "../monthRules";
import { emptyBrandRule } from "../monthRules";

// Trợ lý lịch — Đợt 3 (02/12/2026): ĐỀ XUẤT đổi "Luật đặt giờ từng người" của THÁNG ĐANG XEM. Cũng như Đợt 2: model chỉ đề xuất, người dùng
// tick + bấm Áp dụng thì lưới mới lưu; hàm này chạy hai lần (lúc đề xuất, và lúc Áp dụng trên luật hiện hành) nên không ghi dòng sai.
// Không có màn cài đặt riêng — mọi thứ đi qua đúng bản ghi luật của lưới (`MonthRule`, hook `useMonthRules.save`).

export const MAX_RULE_ROWS = 10;
const MAX_HOURS = 400;

export interface BrandEdit {
  brandId: string;
  /** số = trần giờ brand, "x" = không nhận brand, null = bỏ trần brand; thiếu = giữ nguyên. */
  hours?: number | "x" | null;
  /** Loại ngày riêng của brand (ghi đè luật chung): mảng rỗng = mọi ngày, null = theo luật chung; thiếu = giữ nguyên. */
  days?: DayKind[] | null;
  /** Ca đêm riêng của brand: null = theo luật chung; thiếu = giữ nguyên. */
  night?: NightRule | null;
}

/** Luật LÀN = một sàn của một brand (vd CROCS · TikTok). */
export interface LaneEdit {
  brandId: string;
  platform: string;
  /** số = trần giờ làn, "x" = không xếp sàn này của brand, null = bỏ luật làn. */
  hours: number | "x" | null;
}

export interface RuleEdit {
  talentId: string;
  role: RuleRole;
  /** Thiếu = giữ nguyên; null = bỏ trần. */
  maxHours?: number | null;
  firstHalfMax?: number | null;
  roleHours?: number | null;
  night?: NightRule;
  dayKinds?: DayKind[];
  brands?: BrandEdit[];
  lanes?: LaneEdit[];
  note?: string;
  reason?: string;
}

export interface RuleProposalRow {
  talentId: string;
  talentName: string;
  role: RuleRole;
  /** Đề xuất gốc — chạy lại `checkRuleProposal` lúc Áp dụng trên luật hiện hành. */
  edit: RuleEdit;
  /** Luật SAU khi đổi (đã gộp với luật hiện có) — đúng cái sẽ lưu. */
  rule: MonthRule;
  before: string;
  after: string;
  reason: string;
  warnings: string[];
}

export interface RuleReject {
  talentName: string;
  role: RuleRole;
  why: string;
}

export interface RuleCheck {
  ok: RuleProposalRow[];
  rejected: RuleReject[];
}

export interface RuleEnv {
  month: string;
  today: string;
  /** Luật đã nạp của tháng (rỗng khi chưa nạp xong). */
  current: readonly MonthRule[];
  loaded: boolean;
  talents: readonly Talent[];
  nameOf: (talentId: string) => string;
  brands: readonly { id: string; name: string; platforms: readonly string[] }[];
  autoMax: (talentId: string) => number;
  /** Giờ đang có trong lịch của người (mọi vai) — để báo khi trần mới thấp hơn. */
  scheduledHours: (talentId: string) => number;
}

const validHours = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= MAX_HOURS;

export function checkRuleProposal(env: RuleEnv, edits: readonly RuleEdit[]): RuleCheck {
  const ok: RuleProposalRow[] = [];
  const rejected: RuleReject[] = [];
  const brandName = (id: string) => env.brands.find((b) => b.id === id)?.name ?? "brand";
  const brandIds = env.brands.map((b) => b.id);
  const rules = new Map(env.current.map((r) => [`${r.talentId}|${r.role}`, r]));
  const seen = new Set<string>();

  for (const e of edits.slice(0, MAX_RULE_ROWS)) {
    const t = env.talents.find((x) => x.id === e.talentId);
    const name = t ? env.nameOf(t.id) : "?";
    const reject = (why: string) => rejected.push({ talentName: name, role: e.role, why });
    if (!env.loaded) {
      reject("Luật tháng chưa tải xong.");
      continue;
    }
    if (isMonthLocked(env.month, env.today)) {
      reject("Tháng đã qua, luật bị khoá.");
      continue;
    }
    if (!t) {
      reject("Không thấy người.");
      continue;
    }
    if (seen.has(`${t.id}|${e.role}`)) {
      reject("Trùng người và vai.");
      continue;
    }
    const nums: [string, number | null | undefined][] = [["tối đa tháng", e.maxHours], ["nửa đầu", e.firstHalfMax], ["tối đa theo vai", e.roleHours]];
    const badNum = nums.find(([, v]) => v !== undefined && v !== null && !validHours(v));
    if (badNum) {
      reject(`Số giờ ${badNum[0]} không hợp lệ.`);
      continue;
    }
    if (e.brands?.some((b) => !brandIds.includes(b.brandId) || (typeof b.hours === "number" && !validHours(b.hours)))) {
      reject("Brand hoặc giờ tối đa brand sai.");
      continue;
    }
    const badLane = e.lanes?.find((l) => !env.brands.find((b) => b.id === l.brandId)?.platforms.includes(l.platform) || (typeof l.hours === "number" && !validHours(l.hours)));
    if (badLane) {
      reject(`${brandName(badLane.brandId)} ${badLane.platform} không có hoặc giờ tối đa sai.`);
      continue;
    }

    const base = rules.get(`${t.id}|${e.role}`) ?? emptyMonthRule(env.month, t.id, e.role);
    const next: MonthRule = { ...structuredClone(base), month: env.month };
    if (e.maxHours !== undefined) next.maxHours = e.maxHours;
    if (e.firstHalfMax !== undefined) next.firstHalfMax = e.firstHalfMax;
    if (e.roleHours !== undefined) next.roleHours = e.roleHours;
    if (e.night !== undefined) next.night = e.night;
    if (e.dayKinds !== undefined) next.dayKinds = [...new Set(e.dayKinds)];
    if (e.note !== undefined) next.note = e.note.trim().slice(0, 200);
    for (const b of e.brands ?? []) {
      const cur: BrandRule = next.brands[b.brandId] ?? emptyBrandRule();
      const merged: BrandRule = { hours: b.hours !== undefined ? b.hours : cur.hours, days: b.days !== undefined ? b.days : cur.days, night: b.night !== undefined ? b.night : cur.night };
      if (merged.hours === null && merged.days === null && merged.night === null) delete next.brands[b.brandId];
      else next.brands[b.brandId] = merged;
    }

    for (const l of e.lanes ?? []) {
      const k = `${l.brandId}|${l.platform}`;
      if (l.hours === null) delete next.lanes[k];
      else next.lanes[k] = l.hours;
    }

    if (JSON.stringify(next) === JSON.stringify(base)) {
      reject("Không đổi gì so với luật hiện có.");
      continue;
    }

    // Trần tháng + nửa đầu dùng chung hai vai (hook `save` tự đồng bộ) — kiểm với bản đã đồng bộ.
    const sibling = rules.get(`${t.id}|${e.role === "host" ? "assistant" : "host"}`);
    const siblings = sibling ? [{ ...sibling, maxHours: next.maxHours, firstHalfMax: next.firstHalfMax }] : [];
    const check = checkRule(next, siblings, brandIds, brandName, env.autoMax(t.id));
    if (check.level === "bad") {
      reject(check.messages.join("; "));
      continue;
    }
    const warnings = [...check.messages];
    const scheduled = env.scheduledHours(t.id);
    if (next.maxHours !== null && next.maxHours < scheduled) warnings.push(`Lịch đã có ${Math.round(scheduled)}h, vượt mức tối đa mới ${next.maxHours}h`);

    seen.add(`${t.id}|${e.role}`);
    ok.push({
      talentId: t.id,
      talentName: name,
      role: e.role,
      edit: e,
      rule: next,
      before: hasContent(base) ? describeMonthRule(base, brandName, env.autoMax(t.id)) : "chưa đặt luật",
      after: describeMonthRule(next, brandName, env.autoMax(t.id)),
      reason: (e.reason ?? "").trim().slice(0, 160),
      warnings
    });
  }
  return { ok, rejected };
}
