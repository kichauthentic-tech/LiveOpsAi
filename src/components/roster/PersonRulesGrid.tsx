import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lock } from "lucide-react";
import type { LiveSession, Talent } from "../../types";
import { contrastRatio, getBrandTheme } from "../../lib/brandTheme";
import { InfoDot } from "../common/InfoDot";
import { loadMonthRules, type MonthRules } from "../../hooks/useMonthRules";
import type { AutoCap } from "../../lib/roster/autoCaps";
import { parseCommitmentSheet } from "../../lib/roster/commitmentSheet";
import { copyRulesToMonth, emptyBrandRule, emptyMonthRule, hasContent, isMonthLocked, type MonthRule, type NightRule, type RuleRole } from "../../lib/roster/monthRules";
import { DAY_KINDS, DAY_KIND_LABEL, type DayKind } from "../../lib/roster/placementRules";
import { addDays } from "../../lib/dateUtils";
import {
  applyCellText,
  buildGridCols,
  buildGridRows,
  canDoPlatform,
  cellText,
  cellView,
  clearCellRule,
  dualTalents,
  otherRole,
  prevMonthRoleHours,
  visibleCols,
  type GridBrand,
  type RoleKindFn,
  type GridCol,
  type GridCtx,
  type GridRow,
  type Tone
} from "../../lib/roster/rulesGrid";

// LƯỚI "LUẬT ĐẶT GIỜ TỪNG NGƯỜI" kiểu Excel (Điều Phối → Thêm). Mỗi người một dòng, mỗi cột là một luật; mỗi brand một nhóm cột
// (Cả brand = nhận / trần giờ / loại ngày riêng, rồi trần giờ từng sàn). Người làm 2 vai (hồ sơ vai theo brand hoặc lịch 2 tháng
// trước) tự có 2 dòng Host + Trợ liền nhau: mỗi dòng một bộ trần brand × sàn của riêng vai đó. Kênh mà hồ sơ chỉ cho vai kia thì ô gạch.
// Dữ liệu theo THÁNG (bảng talent_month_rules, 0229); tháng đã qua tự khoá. Bộ xếp tự fill đọc đúng bảng này.

const monthLabel = (m: string) => `T${Number(m.slice(5))}/${m.slice(0, 4)}`;
const addMonths = (m: string, n: number) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

const TONE: Record<Tone, string> = {
  auto: "italic text-[var(--text-faint)]",
  manual: "text-[var(--text)]",
  x: "text-[var(--danger)]",
  na: "",
  ro: "text-[var(--text-muted)]",
  ok: "text-[var(--text-faint)]",
  bad: "text-[var(--danger)]"
};
const chip = (on: boolean) => `min-h-7 rounded-full border px-2.5 text-xs ${on ? "seg-on" : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"}`;
const segBtn = (on: boolean) => `min-h-7 rounded-lg border px-2.5 text-xs ${on ? "seg-on" : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"}`;
const NIGHT_OPTS: [NightRule, string][] = [
  ["any", "Không đặt"],
  ["only", "Chỉ ca đêm"],
  ["no", "Không ca đêm"]
];

interface UndoEntry {
  before: { key: string; rule: MonthRule | null }[];
}

export const PersonRulesGrid: React.FC<{
  month: string;
  onMonth: (m: string) => void;
  today: string;
  talents: readonly Talent[];
  brands: readonly GridBrand[];
  nameOf: (id: string) => string;
  rules: MonthRules;
  autoCaps: Readonly<Record<string, AutoCap>>;
  /** Lịch (để biết ai làm 2 vai + giờ tháng trước). */
  sessions?: readonly LiveSession[];
  /** Hồ sơ "Vai được xếp theo brand" (cài tay + tự suy) — cùng nguồn với bộ xếp. */
  roleKind?: RoleKindFn;
  readOnly?: boolean;
}> = ({ month, onMonth, today, talents, brands, nameOf, rules, autoCaps, sessions = [], roleKind, readOnly }) => {
  const locked = isMonthLocked(month, today);
  const canEdit = !locked && !readOnly;
  const [role, setRole] = useState<"all" | RuleRole>("all");
  const [brandF, setBrandF] = useState("all");
  const [platF, setPlatF] = useState("all");
  const [q, setQ] = useState("");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [colMenu, setColMenu] = useState(false);
  const [showPrev, setShowPrev] = useState(false);
  const [sheetRole, setSheetRole] = useState<RuleRole>("host");
  const [sel, setSel] = useState({ r: 0, c: 2 });
  const [anchor, setAnchor] = useState({ r: 0, c: 2 });
  const [editing, setEditing] = useState<{ r: number; c: number; init: string } | null>(null);
  const [pop, setPop] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const [undo, setUndo] = useState<UndoEntry[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  const brandName = useCallback((id: string) => brands.find((b) => b.id === id)?.name ?? "brand", [brands]);
  const cols = useMemo(() => buildGridCols(brands), [brands]);
  const autoInfo = useMemo(() => Object.fromEntries(Object.entries(autoCaps).map(([id, c]) => [id, { monthMax: c.monthMax, avg: c.avg }])), [autoCaps]);
  const dual = useMemo(() => dualTalents(talents.map((t) => t.id), brands, roleKind, sessions, month), [talents, brands, roleKind, sessions, month]);
  const allRows = useMemo(() => buildGridRows(talents, rules.rules, month, nameOf, autoInfo, dual), [talents, rules.rules, month, nameOf, autoInfo, dual]);
  const prev = useMemo(() => (showPrev ? prevMonthRoleHours(sessions, month) : undefined), [showPrev, sessions, month]);
  const ctx: GridCtx = useMemo(
    () => ({ brandName, brandIds: brands.map((b) => b.id), siblings: (id) => rules.forTalent(id), locked: !canEdit, roleKind, brandPlatforms: (id) => brands.find((b) => b.id === id)?.platforms ?? [], prev }),
    [brandName, brands, rules, canEdit, roleKind, prev]
  );
  const siblingRow = useCallback((row: GridRow) => allRows.find((r) => r.talentId === row.talentId && r.role !== row.role), [allRows]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return allRows.filter((r) => {
      if (needle && !r.name.toLowerCase().includes(needle)) return false;
      return role === "all" || r.role === role;
    });
  }, [allRows, q, role]);
  const vCols = useMemo(() => visibleCols(cols, { brand: brandF, platform: platF, role, hidden }), [cols, brandF, platF, role, hidden]);
  const groups = useMemo(() => {
    const out: { name: string; span: number }[] = [];
    for (const c of vCols) {
      const last = out[out.length - 1];
      if (last && last.name === c.group) last.span++;
      else out.push({ name: c.group, span: 1 });
    }
    return out;
  }, [vCols]);
  // Mỗi nhóm brand đúng màu thương hiệu để phân biệt cột; nhóm chung (giờ, luật, kiểm) để trung tính.
  const groupTint = useMemo(() => {
    const m = new Map<string, string>();
    // Màu chủ đạo trên logo brand (brandTheme). Brand wordmark đen (Jockey/Franklin) dùng màu accent để không ra xám đục.
    for (const b of brands) {
      const t = getBrandTheme(b.name);
      m.set(b.name, contrastRatio(t.primary, "#000000") < 3 ? t.accent : t.primary);
    }
    return m;
  }, [brands]);
  const tintOf = (group: string, pct: number, base: string) => {
    const c = groupTint.get(group);
    return c ? `color-mix(in srgb, ${c} ${pct}%, ${base})` : undefined;
  };
  const allGroups = useMemo(() => [...new Set(cols.map((c) => c.group))].filter((g) => g !== "Người"), [cols]);

  useEffect(() => {
    setSel((s) => ({ r: Math.min(s.r, Math.max(0, rows.length - 1)), c: Math.min(s.c, Math.max(0, vCols.length - 1)) }));
  }, [rows.length, vCols.length]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3500);
    return () => clearTimeout(t);
  }, [note]);

  // ---- ghi ---------------------------------------------------------------------------------------------------------------
  const commit = useCallback(
    (all: { row: GridRow; next: MonthRule }[], record = true) => {
      // Bấm lại đúng lựa chọn đang có (vd "✓ Nhận" ở ô đã nhận) không ghi gì: tránh đẻ dòng luật trống / ghi đè y nguyên.
      const changes = all.filter((c) => JSON.stringify(c.next) !== JSON.stringify(c.row.rule));
      if (!canEdit || changes.length === 0) return;
      if (record) setUndo((u) => [...u.slice(-40), { before: changes.map((c) => ({ key: c.row.key, rule: c.row.stored ? c.row.rule : null })) }]);
      void rules.save(changes.map((c) => c.next));
    },
    [canEdit, rules]
  );
  const doUndo = useCallback(() => {
    const last = undo[undo.length - 1];
    if (!last || !canEdit) return;
    setUndo((u) => u.slice(0, -1));
    const restore = last.before.filter((b) => b.rule).map((b) => b.rule!);
    const drop = last.before.filter((b) => !b.rule);
    if (restore.length) void rules.save(restore);
    for (const d of drop) {
      const [id, rl] = d.key.split("|");
      void rules.remove(id, rl as RuleRole);
    }
    setNote("Đã hoàn tác");
  }, [undo, canEdit, rules]);

  const setCell = (row: GridRow, col: GridCol, text: string) => {
    const next = applyCellText(row.rule, col, text);
    if (!next) {
      setNote("Giá trị không hợp lệ, ô giữ nguyên");
      return;
    }
    commit([{ row, next }]);
  };

  // ---- chọn / di chuyển -------------------------------------------------------------------------------------------------
  const range = { r0: Math.min(anchor.r, sel.r), r1: Math.max(anchor.r, sel.r), c0: Math.min(anchor.c, sel.c), c1: Math.max(anchor.c, sel.c) };
  const move = (dr: number, dc: number, ext = false) => {
    const r = Math.max(0, Math.min(rows.length - 1, sel.r + dr));
    const c = Math.max(0, Math.min(vCols.length - 1, sel.c + dc));
    setSel({ r, c });
    if (!ext) setAnchor({ r, c });
  };
  const openPop = (r: number, c: number) => {
    const el = boxRef.current?.querySelector(`[data-cell="${r}:${c}"]`) as HTMLElement | null;
    const b = el?.getBoundingClientRect();
    setPop({ r, c, x: Math.max(8, Math.min((b?.left ?? 100), window.innerWidth - 300)), y: Math.min((b?.bottom ?? 100) + 4, window.innerHeight - 260) });
  };
  const activate = (r: number, c: number, init?: string) => {
    const row = rows[r];
    const col = vCols[c];
    if (!row || !col) return;
    const v = cellView(row, col, ctx);
    if (!v.editable) return;
    if (v.popover) openPop(r, c);
    else setEditing({ r, c, init: init ?? cellText(row, col, ctx) });
  };

  const forRange = (fn: (row: GridRow, col: GridCol) => void) => {
    for (let r = range.r0; r <= range.r1; r++) for (let c = range.c0; c <= range.c1; c++) if (rows[r] && vCols[c]) fn(rows[r], vCols[c]);
  };
  const applyMany = (fn: (row: GridRow, col: GridCol, cur: MonthRule) => MonthRule | null) => {
    const acc = new Map<string, { row: GridRow; next: MonthRule }>();
    forRange((row, col) => {
      if (!cellView(row, col, ctx).editable) return;
      const base = acc.get(row.key)?.next ?? row.rule;
      const next = fn(row, col, base);
      if (next) acc.set(row.key, { row, next });
    });
    commit([...acc.values()]);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing || pop) return;
    const k = e.key;
    const mod = e.ctrlKey || e.metaKey;
    if (k === "ArrowDown") { e.preventDefault(); move(1, 0, e.shiftKey); }
    else if (k === "ArrowUp") { e.preventDefault(); move(-1, 0, e.shiftKey); }
    else if (k === "ArrowRight") { e.preventDefault(); move(0, 1, e.shiftKey); }
    else if (k === "ArrowLeft") { e.preventDefault(); move(0, -1, e.shiftKey); }
    else if (k === "Tab") { e.preventDefault(); move(0, e.shiftKey ? -1 : 1); }
    else if (k === "Enter" || k === "F2") { e.preventDefault(); activate(sel.r, sel.c); }
    else if (k === "Delete" || k === "Backspace") { e.preventDefault(); applyMany((_r, col, cur) => clearCellRule(cur, col)); }
    else if (mod && k.toLowerCase() === "z") { e.preventDefault(); doUndo(); }
    else if (mod && k.toLowerCase() === "d") {
      e.preventDefault();
      const first = rows[range.r0];
      if (!first) return;
      applyMany((row, col, cur) => (row.key === first.key ? null : applyCellText(cur, col, cellText(first, col, ctx))));
      setNote(`Đã điền xuống ${range.r1 - range.r0} dòng`);
    } else if (k.length === 1 && !mod && !e.altKey) {
      const row = rows[sel.r];
      const col = vCols[sel.c];
      if (row && col) {
        const v = cellView(row, col, ctx);
        if (v.editable && !v.popover) {
          e.preventDefault();
          setEditing({ r: sel.r, c: sel.c, init: k });
        }
      }
    }
  };
  const onCopy = (e: React.ClipboardEvent) => {
    const lines: string[] = [];
    for (let r = range.r0; r <= range.r1; r++) lines.push(vCols.slice(range.c0, range.c1 + 1).map((c) => (rows[r] ? cellText(rows[r], c, ctx) : "")).join("\t"));
    e.clipboardData.setData("text/plain", lines.join("\n"));
    e.preventDefault();
    setNote(`Đã copy ${lines.length} dòng`);
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (editing) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    if (!canEdit) return setNote(locked ? "Tháng đã khoá, chỉ để xem" : "Bạn chỉ có quyền xem");
    const lines = text.replace(/\r/g, "").split("\n").filter((l) => l !== "");
    const acc = new Map<string, { row: GridRow; next: MonthRule }>();
    let n = 0;
    lines.forEach((line, i) => {
      const row = rows[sel.r + i];
      if (!row) return;
      line.split("\t").forEach((cellTxt, j) => {
        const col = vCols[sel.c + j];
        if (!col || !cellView(row, col, ctx).editable) return;
        const next = applyCellText(acc.get(row.key)?.next ?? row.rule, col, cellTxt);
        if (next) {
          acc.set(row.key, { row, next });
          n++;
        }
      });
    });
    commit([...acc.values()]);
    setNote(`Đã dán ${n} ô`);
  };

  // ---- dán từ sheet TỶ LỆ LỊCH LÀM ---------------------------------------------------------------------------------------
  const applySheet = () => {
    const parsed = parseCommitmentSheet(pasteText, talents as Talent[], brands);
    const changes: { row: GridRow; next: MonthRule }[] = [];
    const miss: string[] = [];
    for (const p of parsed.rows) {
      if (p.status !== "matched" || !p.talentId || p.duplicate) {
        miss.push(p.nameRaw);
        continue;
      }
      // Bảng Host / bảng Trợ của sheet: điền đúng dòng vai đó. Người 1 vai ⇒ giờ ở sheet = trần tháng; người 2 vai ⇒ = trần giờ vai này.
      const own = allRows.filter((r) => r.talentId === p.talentId);
      const found = own.find((r) => r.role === sheetRole);
      const base = own[0];
      if (!base) continue;
      const row: GridRow = found ?? { ...base, key: `${p.talentId}|${sheetRole}`, role: sheetRole, primary: false, dual: true, stored: false, rule: { ...emptyMonthRule(month, p.talentId!, sheetRole), maxHours: base.rule.maxHours, firstHalfMax: base.rule.firstHalfMax } };
      const twoRoles = row.dual || !found;
      const next: MonthRule = { ...row.rule, brands: { ...row.rule.brands }, ...(twoRoles ? { roleHours: p.hours } : { maxHours: p.hours }), note: p.note || row.rule.note };
      if (p.rule) {
        const general = p.rule.clauses.filter((c) => !c.brandId).flatMap((c) => c.days);
        if (general.length) next.dayKinds = [...new Set(general)] as DayKind[];
        for (const c of p.rule.clauses.filter((x) => x.brandId)) next.brands[c.brandId!] = { ...(next.brands[c.brandId!] ?? emptyBrandRule()), days: c.days };
        if (p.rule.night) next.night = "only";
      }
      changes.push({ row, next });
    }
    commit(changes);
    setNote(`Đã điền ${changes.length} người${miss.length ? `; không khớp tên: ${miss.slice(0, 4).join(", ")}${miss.length > 4 ? "…" : ""}` : ""}`);
    if (changes.length) setPasteText("");
  };

  // ---- chép luật sang tháng mới ------------------------------------------------------------------------------------------
  const copyFrom = async (mode: "copy" | "reset") => {
    const prev = await loadMonthRules(addMonths(month, -1));
    if (prev.length === 0) return setNote(`${monthLabel(addMonths(month, -1))} chưa có luật nào để copy`);
    await rules.replaceAll(copyRulesToMonth(prev, month, mode));
    setNote(mode === "copy" ? `Đã copy luật từ ${monthLabel(addMonths(month, -1))}, sửa tiếp trong bảng` : "Đã mở tháng mới, mọi người theo giờ tối đa app tự tính");
  };

  const months = useMemo(() => {
    const base = addDays(today, 0).slice(0, 7);
    const list = [-2, -1, 0, 1, 2].map((n) => addMonths(base, n));
    return list.includes(month) ? list : [...list, month].sort();
  }, [today, month]);

  // ---- popover -----------------------------------------------------------------------------------------------------------
  const popRow = pop ? rows[pop.r] : undefined;
  const popCol = pop ? vCols[pop.c] : undefined;
  const popBody = () => {
    if (!popRow || !popCol) return null;
    const r = popRow.rule;
    const upd = (next: MonthRule) => commit([{ row: popRow, next }]);
    const toggleDay = (cur: readonly DayKind[], d: DayKind) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]);
    if (popCol.kind === "role") {
      const other = otherRole(popRow.role);
      const hasOther = !!siblingRow(popRow);
      return (
        <div className="space-y-2">
          <b>{nameOf(popRow.talentId)}</b>
          {!hasOther ? (
            <button type="button" className={chip(false)} onClick={() => (commit([{ row: { ...popRow, key: `${popRow.talentId}|${other}`, role: other, rule: emptyMonthRule(month, popRow.talentId, other), stored: false }, next: { ...emptyMonthRule(month, popRow.talentId, other), maxHours: r.maxHours, firstHalfMax: r.firstHalfMax } }]), setPop(null))}>
              Thêm vai {other === "assistant" ? "Trợ" : "Host"}
            </button>
          ) : !popRow.primary && popRow.stored ? (
            <button type="button" className={chip(false)} onClick={() => (void rules.remove(popRow.talentId, popRow.role), setPop(null))}>
              Bỏ luật vai này
            </button>
          ) : (
            <span className="block text-xs text-[var(--text-muted)]">{dual.has(popRow.talentId) ? "Làm cả 2 vai (theo hồ sơ vai hoặc lịch 2 tháng trước) nên có sẵn 2 dòng." : "Có 2 dòng: Host và Trợ."}</span>
          )}
        </div>
      );
    }
    if (popCol.kind === "days")
      return (
        <div className="space-y-2">
          <b>Loại ngày nhận (chung)</b>
          <span className="block text-xs text-[var(--text-muted)]">Không chọn = mọi ngày</span>
          <div className="flex flex-wrap gap-1.5">
            {DAY_KINDS.map((d) => (
              <button key={d} type="button" className={chip(r.dayKinds.includes(d))} onClick={() => upd({ ...r, dayKinds: toggleDay(r.dayKinds, d) })}>
                {DAY_KIND_LABEL[d]}
              </button>
            ))}
          </div>
        </div>
      );
    if (popCol.kind === "night")
      return (
        <div className="space-y-2">
          <b>Ca đêm (kết thúc sau 23:00)</b>
          <div className="flex flex-wrap gap-1.5">
            {NIGHT_OPTS.map(([v, l]) => (
              <button key={v} type="button" className={chip(r.night === v)} onClick={() => (upd({ ...r, night: v }), setPop(null))}>
                {l}
              </button>
            ))}
          </div>
        </div>
      );
    if (popCol.kind === "brand") {
      const id = popCol.brandId!;
      const b = r.brands[id] ?? emptyBrandRule();
      const set = (nb: typeof b) => {
        const brandsNext = { ...r.brands };
        if (nb.hours === null && nb.days === null && nb.night === null) delete brandsNext[id];
        else brandsNext[id] = nb;
        upd({ ...r, brands: brandsNext });
      };
      return (
        <div className="space-y-2">
          <b>{brandName(id)}{popRow.dual ? ` · ${popRow.role === "host" ? "Host" : "Trợ"}` : ""}</b>
          <div className="flex gap-1.5">
            <button type="button" className={chip(b.hours !== "x")} onClick={() => set({ ...b, hours: b.hours === "x" ? null : b.hours })}>
              ✓ Nhận
            </button>
            <button type="button" className={chip(b.hours === "x")} onClick={() => set({ ...b, hours: "x" })}>
              ✕ Không nhận
            </button>
          </div>
          {b.hours !== "x" && (
            <>
              <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                Giờ tối đa cả brand
                <input
                  type="number"
                  min={0}
                  defaultValue={typeof b.hours === "number" ? b.hours : ""}
                  aria-label={`Giờ tối đa ${brandName(id)}`}
                  className="w-20 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 tabular-nums text-[var(--text)]"
                  onBlur={(e) => {
                    const n = e.target.value === "" ? null : Math.round(Number(e.target.value));
                    if (n !== (typeof b.hours === "number" ? b.hours : null)) set({ ...b, hours: n });
                  }}
                />
                h
              </label>
              <span className="block text-xs text-[var(--text-muted)]">Loại ngày riêng (không chọn = theo chung)</span>
              <div className="flex flex-wrap gap-1.5">
                {DAY_KINDS.map((d) => (
                  <button key={d} type="button" className={chip(!!b.days?.includes(d))} onClick={() => { const next = toggleDay(b.days ?? [], d); set({ ...b, days: next.length ? next : null }); }}>
                    {DAY_KIND_LABEL[d]}
                  </button>
                ))}
              </div>
              <span className="block text-xs text-[var(--text-muted)]">Ca đêm riêng</span>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={chip(b.night === null)} onClick={() => set({ ...b, night: null })}>= Theo chung</button>
                {NIGHT_OPTS.map(([v, l]) => (
                  <button key={v} type="button" className={chip(b.night === v)} onClick={() => set({ ...b, night: v })}>
                    {l}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      );
    }
    return null;
  };

  const cell = (row: GridRow, col: GridCol, ri: number, ci: number) => {
    const v = cellView(row, col, ctx);
    const inRange = ri >= range.r0 && ri <= range.r1 && ci >= range.c0 && ci <= range.c1;
    const isSel = ri === sel.r && ci === sel.c;
    const text = v.text;
    const sticky = ci === 0 ? "sticky left-0 z-[2] bg-[var(--surface)]" : ci === 1 ? "sticky z-[2] bg-[var(--surface)] shadow-[2px_0_0_var(--border)]" : "";
    const hatch = v.tone === "na" ? "bg-[repeating-linear-gradient(135deg,transparent_0_5px,var(--surface-hover)_5px_10px)] cursor-not-allowed" : "";
    return (
      <td
        key={col.id}
        data-cell={`${ri}:${ci}`}
        style={{
          ...(ci === 1 ? { left: vCols[0]?.w } : {}),
          ...(!isSel && !inRange && !sticky && !hatch ? { backgroundColor: tintOf(col.group, 7, "var(--surface)") } : {})
        }}
        className={`relative max-w-[240px] cursor-cell truncate border-b border-r border-[var(--border)] px-2.5 ${col.kind === "max" || col.kind === "half" || col.kind === "roleHours" || col.kind === "avg" || col.kind === "auto" ? "text-right" : ""} ${TONE[v.tone]} ${sticky} ${hatch} ${isSel ? "outline outline-2 -outline-offset-2 outline-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]" : inRange ? "bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]" : ""} ${row.dual && !row.primary && ci === 0 ? "pl-5" : ""}`}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          setPop(null);
          setSel({ r: ri, c: ci });
          if (!e.shiftKey) setAnchor({ r: ri, c: ci });
          boxRef.current?.focus({ preventScroll: true });
        }}
        onClick={(e) => {
          if (!e.shiftKey && v.popover && v.editable) openPop(ri, ci);
        }}
        onDoubleClick={() => activate(ri, ci)}
      >
        {editing && editing.r === ri && editing.c === ci ? (
          <input
            autoFocus
            defaultValue={editing.init}
            aria-label={col.label}
            className="absolute inset-0 w-full border-2 border-[var(--accent)] bg-[var(--surface-elevated)] px-2.5 text-[var(--text)] outline-none"
            onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") setEditing(null);
              else if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                setCell(row, col, e.currentTarget.value);
                setEditing(null);
                if (e.key === "Enter") move(1, 0);
                else move(0, e.shiftKey ? -1 : 1);
                boxRef.current?.focus({ preventScroll: true });
              }
            }}
            onBlur={(e) => {
              if (editing) {
                setCell(row, col, e.currentTarget.value);
                setEditing(null);
              }
            }}
          />
        ) : (
          text
        )}
      </td>
    );
  };

  const dimmed = (row: GridRow) => platF !== "all" && !canDoPlatform(row.rule, brands, platF, brandF);
  const total = new Set(allRows.map((r) => r.talentId)).size;
  const storedCount = rules.rules.filter(hasContent).length;

  return (
    <div className="space-y-2 text-xs" data-testid="person-rules-grid">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5" role="group" aria-label="Tháng">
          {months.map((m) => (
            <button key={m} type="button" aria-pressed={m === month} className={segBtn(m === month)} onClick={() => onMonth(m)}>
              {monthLabel(m)}
              {isMonthLocked(m, today) && <Lock size={10} aria-label="đã khoá" className="ml-1 inline" />}
            </button>
          ))}
        </div>
        <div className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5" role="group" aria-label="Vai trò">
          {([["all", "Tất cả"], ["host", "Host"], ["assistant", "Trợ"]] as const).map(([v, l]) => (
            <button key={v} type="button" aria-pressed={role === v} className={segBtn(role === v)} onClick={() => setRole(v)}>
              {l}
            </button>
          ))}
        </div>
        <select value={brandF} onChange={(e) => setBrandF(e.target.value)} aria-label="Brand" className="min-h-7 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--text)]">
          <option value="all">Brand: tất cả</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <select value={platF} onChange={(e) => setPlatF(e.target.value)} aria-label="Sàn" className="min-h-7 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--text)]">
          <option value="all">Sàn: tất cả</option>
          {["TikTok", "Shopee", "Website"].map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên…" aria-label="Tìm tên" className="min-h-7 w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--text)]" />
        <span className="flex-1" />
        <button type="button" aria-pressed={showPrev} className={chip(showPrev)} onClick={() => setShowPrev((v) => !v)}>
          So tháng trước
        </button>
        <button type="button" className={chip(false)} disabled={undo.length === 0 || !canEdit} onClick={doUndo}>
          Hoàn tác{undo.length ? ` (${undo.length})` : ""}
        </button>
        {canEdit && (
          <button type="button" aria-pressed={pasteOpen} className={chip(pasteOpen)} onClick={() => setPasteOpen((v) => !v)}>
            Dán từ sheet
          </button>
        )}
        <div className="relative">
          <button type="button" className={chip(colMenu)} aria-expanded={colMenu} onClick={() => setColMenu((v) => !v)}>
            Nhóm cột ▾
          </button>
          {colMenu && (
            <div className="absolute right-0 top-8 z-20 min-w-[200px] rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] p-2 shadow-lg">
              {allGroups.map((g) => (
                <label key={g} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-[var(--surface-hover)]">
                  <input type="checkbox" checked={!hidden.has(g)} onChange={() => setHidden((s) => { const n = new Set(s); if (n.has(g)) n.delete(g); else n.add(g); return n; })} />
                  {g}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-[var(--text-muted)]">
        <span>{total} người · {dual.size} người 2 vai · {storedCount} dòng có luật riêng</span>
        <InfoDot label="Bảng luật">
          Mỗi người một dòng, mỗi cột là một luật. Mọi số là mức tối đa MỀM: Tự xếp ưu tiên người còn dưới mức đó, hết người mới vượt (ca không bị bỏ trống). Brand / sàn nhập x = không nhận (luật cứng). Chữ nghiêng xám là app tự tính, chấm là bạn đã đặt tay. Người làm 2 vai có dòng Host và dòng Trợ: giờ tối đa brand / sàn ở dòng nào chỉ tính giờ của vai đó; giờ tối đa tháng dùng chung. Ô gạch "chỉ Host / chỉ Trợ" theo hồ sơ vai ở Talent Pool. Tự xếp lịch của tháng này đọc đúng bảng này.
        </InfoDot>
        {locked && (
          <span className="inline-flex items-center gap-1 font-bold">
            <Lock size={11} aria-hidden /> Đã khoá: {monthLabel(month)} đã kết thúc nên tự khoá, chỉ để xem
          </span>
        )}
        {rules.backend === "local" && <span>· Chưa lưu chung (liên hệ admin để cập nhật hệ thống)</span>}
        {!locked && !readOnly && storedCount === 0 && rules.backend !== "loading" && (
          <span className="inline-flex items-center gap-2">
            <b>{monthLabel(month)} chưa có luật riêng</b>
            <button type="button" className={chip(true)} onClick={() => void copyFrom("copy")}>
              Copy luật từ {monthLabel(addMonths(month, -1))}
            </button>
          </span>
        )}
        {rules.error && <span role="alert" className="text-[var(--danger)]">{rules.error}</span>}
      </div>

      {pasteOpen && canEdit && (
        <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <b>Dán từ sheet TỶ LỆ LỊCH LÀM</b>
            <div className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5" role="group" aria-label="Bảng của sheet">
              {(["host", "assistant"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={sheetRole === v} className={segBtn(sheetRole === v)} onClick={() => setSheetRole(v)}>
                  Bảng {v === "host" ? "Host" : "Trợ"}
                </button>
              ))}
            </div>
          </div>
          <span className="block text-[var(--text-muted)]">Mỗi dòng: tên, ô mức cast. Điền vào dòng {sheetRole === "host" ? "Host" : "Trợ"}; người 2 vai thì giờ thành giờ tối đa theo vai. Dòng không khớp tên sẽ báo lại.</span>
          <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={4} aria-label="Dán từ sheet" placeholder="B.Thy	60h /tháng (6-7-CN, camp)" className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-base)] p-2 text-[var(--text)]" />
          <button type="button" className={chip(true)} disabled={!pasteText.trim()} onClick={applySheet}>
            Điền vào lưới
          </button>
        </div>
      )}

      <div
        ref={boxRef}
        tabIndex={0}
        role="grid"
        aria-label="Bảng luật đặt giờ"
        onKeyDown={onKeyDown}
        onCopy={onCopy}
        onPaste={onPaste}
        className="max-h-[68vh] overflow-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <table className="min-w-full border-separate border-spacing-0 tabular-nums">
          <thead>
            <tr>
              {groups.map((g, i) => (
                <th
                  key={`${g.name}-${i}`}
                  colSpan={g.span}
                  style={{ backgroundColor: tintOf(g.name, 30, "var(--surface-elevated)"), boxShadow: groupTint.get(g.name) ? `inset 0 3px 0 ${groupTint.get(g.name)}` : undefined }}
                  className="sticky top-0 z-[3] h-7 border-b border-r border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 text-left font-bold text-[var(--text)]"
                >
                  {g.name}
                </th>
              ))}
            </tr>
            <tr>
              {vCols.map((c, i) => (
                <th
                  key={c.id}
                  style={{ minWidth: c.w, ...(i === 1 ? { left: vCols[0]?.w } : {}), backgroundColor: tintOf(c.group, 16, "var(--surface-elevated)") }}
                  className={`sticky top-7 h-7 border-b border-r border-[var(--border)] bg-[var(--surface-elevated)] px-2.5 text-left font-semibold text-[var(--text-muted)] ${i === 0 ? "left-0 z-[4]" : i === 1 ? "z-[4]" : "z-[3]"} ${platF !== "all" && c.platform && c.platform !== platF ? "opacity-40" : ""}`}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={row.key} className={`h-8 ${dimmed(row) ? "opacity-35" : ""}`}>
                {vCols.map((col, ci) => cell(row, col, ri, ci))}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={Math.max(1, vCols.length)} className="px-3 py-6 text-center text-[var(--text-muted)]">
                  Không có ai khớp bộ lọc.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="flex flex-wrap gap-x-4 gap-y-1 text-2xs text-[var(--text-faint)]">
        <span>↑↓←→ di chuyển</span>
        <span>Enter / nhập để sửa</span>
        <span>Shift+bấm chọn vùng</span>
        <span>Ctrl+C / V copy, dán từ Excel, Google Sheet</span>
        <span>Ctrl+D điền xuống</span>
        <span>Del xoá về mức app tự tính</span>
        <span>Ctrl+Z hoàn tác</span>
      </p>
      {note && (
        <div role="status" className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] px-4 py-2 text-xs text-[var(--text)] shadow-lg">
          {note}
        </div>
      )}
      {pop && popRow && popCol && (
        <>
          <div className="fixed inset-0 z-50" onMouseDown={() => setPop(null)} aria-hidden />
          <div role="dialog" aria-modal="true" aria-label={popCol.label} style={{ left: pop.x, top: pop.y }} className="fixed z-50 min-w-[240px] max-w-[300px] space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] p-3 text-xs text-[var(--text)] shadow-xl" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); setPop(null); } }}>
            {popBody()}
            <button type="button" className="text-2xs text-[var(--text-faint)] underline" onClick={() => setPop(null)}>
              Đóng
            </button>
          </div>
        </>
      )}
    </div>
  );
};

// Để các chỗ khác (test, RosterBoard) dùng chung kiểu cột / dòng.
export type { GridBrand } from "../../lib/roster/rulesGrid";
