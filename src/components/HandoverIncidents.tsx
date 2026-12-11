import type React from "react";
import { EarlyLeaveReason, LiveSessionReport } from "../types";
import { MINUTE_PRESETS, parseCount } from "../lib/handover";
import { clockAfter, lateFromArrival } from "../lib/staffSegments";

// Phần "Ca này có gì?" của Giao ca — dùng chung cho ca TikTok (sau khi up file) và ca Shopee (sau 3 số). Mặc định là
// "Đúng giờ, không sự cố" (Working File T8–T9: ô sự cố trống 76–100%, không phân biệt được "không có" với "quên ghi").

export type Incident = "ot" | "early" | "restart" | "tro" | "host";
// Không còn chip "Trễ" (user 01/12): trợ không nhập số phút trễ. Ca không có ca nối sau — file tự cho biết đã bù đủ hay thiếu
// (thiếu ⇒ gợi ý Kết thúc sớm); ca có ca nối sau — FileHandover hỏi "Ca sau lùi" / "Giao đúng giờ, mất X'" và ghi lateMinutes.
// "Trợ vào muộn" (0241, user 05/12): host lên đúng giờ, trợ tới sau — file không cho biết, nên người giao ca chọn GIỜ trợ tới
// (không gõ phút, giữ luật 01/12). Chỉ đổi giờ công của trợ; không gửi qua submit_file_handover mà qua set_co_host_late_start.
const INCIDENT_LABEL: Record<Incident, string> = { ot: "OT", early: "Kết thúc sớm", restart: "Restart", tro: "Trợ vào muộn", host: "Host vào muộn" };
/** Giờ tới gợi ý = lúc ca bắt đầu làm tròn lên mốc 5 phút + chừng này phút (room bật 09:59 ⇒ 10:10 · 10:15 · 10:20 · 10:30). */
const TRO_PRESETS = [10, 15, 20, 30];

/** Ca có trợ mà Giao ca được ghi trợ vào muộn: tên trợ, lúc ca thật sự bắt đầu (HH:MM) và độ dài ca (phút). */
export interface TroLateInfo {
  name: string;
  realStart: string;
  durMin: number;
}

export interface IncidentState {
  on: Incident[];
  otMinutes: number;
  earlyMinutes: number;
  /** Trễ không live bù (phút) — chỉ ca có ca nối sau, do câu hỏi "Ca sau thì sao?" đặt; không có chip. */
  lateMinutes: number;
  restarts: number;
  /** Trợ vào muộn bao nhiêu phút sau lúc ca bắt đầu (0241). Chỉ tính khi chip "tro" đang bật. */
  troLate: number;
  /** Host vào muộn (0256). Chỉ tính khi chip "host" đang bật. */
  hostLate: number;
  /** Lý do off sớm (0180). Không còn chỗ chọn từ 05/12 — chỉ giữ giá trị đã ghi trước đó để sửa lại ca không làm mất. */
  earlyReason: EarlyLeaveReason | null;
  note: string;
}

export function incidentsFromReport(r: LiveSessionReport | undefined, troLate = 0, hostLate = 0): IncidentState {
  const on: Incident[] = [];
  if (r?.otMinutes) on.push("ot");
  if (r?.earlyLeaveMinutes) on.push("early");
  if (r?.restartCount) on.push("restart");
  if (troLate > 0) on.push("tro");
  if (hostLate > 0) on.push("host");
  return { on, otMinutes: r?.otMinutes || 30, earlyMinutes: r?.earlyLeaveMinutes || 30, lateMinutes: r?.lateMinutes ?? 0, restarts: r?.restartCount || 1, troLate, hostLate, earlyReason: r?.earlyLeaveReason ?? null, note: r?.statusNote ?? "" };
}

/** Giá trị gửi RPC: sự cố không chọn thì 0/false dù ô phút còn số cũ. */
export function incidentValues(v: IncidentState) {
  return {
    otMinutes: v.on.includes("ot") ? v.otMinutes : 0,
    earlyLeaveMinutes: v.on.includes("early") ? v.earlyMinutes : 0,
    earlyLeaveReason: v.on.includes("early") ? v.earlyReason : null,
    restartCount: v.on.includes("restart") ? v.restarts : 0,
    hostLate: v.lateMinutes > 0,
    lateMinutes: Math.max(v.lateMinutes, 0),
    statusNote: v.note.trim()
  };
}

/** Phút trợ vào muộn sẽ ghi: chip tắt ⇒ 0 (bỏ đoạn cũ nếu có). */
export function troLateValue(v: IncidentState): number {
  return v.on.includes("tro") ? Math.max(0, v.troLate) : 0;
}

/** Phút host vào muộn sẽ ghi: chip tắt ⇒ 0 (bỏ đoạn cũ nếu có). */
export function hostLateValue(v: IncidentState): number {
  return v.on.includes("host") ? Math.max(0, v.hostLate) : 0;
}

const fmtHours = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;

const smallInput = "w-16 min-h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-[var(--text)] font-mono";

export function HandoverIncidents({ value, onChange, label, tro, host, delayed = false }: { value: IncidentState; onChange: (v: IncidentState) => void; label?: string; tro?: TroLateInfo | null; host?: TroLateInfo | null; delayed?: boolean }) {
  const kinds = (Object.keys(INCIDENT_LABEL) as Incident[]).filter((k) => (k !== "tro" || !!tro) && (k !== "host" || !!host));
  const toggle = (k: Incident) => onChange({ ...value, on: value.on.includes(k) ? value.on.filter((x) => x !== k) : [...value.on, k] });
  const minuteRow = (k: "ot" | "early") => {
    const field = k === "ot" ? "otMinutes" : "earlyMinutes";
    const val = value[field];
    return (
      <Row key={k} label={INCIDENT_LABEL[k]}>
        {MINUTE_PRESETS.map((m) => (
          <button key={m} type="button" onClick={() => onChange({ ...value, [field]: m })} className={`min-h-8 px-2.5 rounded-lg border font-bold ${val === m ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)]"}`}>
            {m}p
          </button>
        ))}
        <input aria-label={`${INCIDENT_LABEL[k]} (phút)`} inputMode="numeric" value={String(val)} onChange={(e) => onChange({ ...value, [field]: parseCount(e.target.value) ?? 0 })} className={smallInput} />
        <span className="text-[var(--text-faint)]">phút</span>
      </Row>
    );
  };
  return (
    <div className="space-y-2">
      {label && <p className="block text-xs font-bold text-[var(--text-muted)] mb-1">{label}</p>}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={value.on.length === 0}
          onClick={() => onChange({ ...value, on: [] })}
          className={`min-h-9 px-3 rounded-full text-xs font-bold border ${value.on.length === 0 ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)]"}`}
        >
          {/* Ca đang lùi (08/12): "Đúng giờ" sẽ mâu thuẫn với dòng báo trễ ngay trên. */}
          {delayed ? "Không có sự cố khác" : "Đúng giờ, không sự cố"}
        </button>
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={value.on.includes(k)}
            onClick={() => toggle(k)}
            className={`min-h-9 px-3 rounded-full text-xs font-bold border ${value.on.includes(k) ? "bg-amber-500/15 border-amber-500/50 text-amber-300" : "border-[var(--border)] text-[var(--text-muted)]"}`}
          >
            {INCIDENT_LABEL[k]}
          </button>
        ))}
      </div>
      {/* Bố cục 05/12 ("rối quá"): mọi dòng chi tiết thẳng MỘT cột nhãn, đúng thứ tự chip. Hàng chọn lý do kết thúc sớm bỏ 05/12. */}
      {value.on.length > 0 && (
        // Khung hẹp (điện thoại): nhãn nằm trên, nút nằm dưới; đủ rộng (≥ 24rem): nhãn cột trái.
        <div className="@container">
          <div className="grid grid-cols-1 gap-y-1 @sm:grid-cols-[6.5rem_minmax(0,1fr)] @sm:gap-x-3 @sm:gap-y-2 text-xs">
            {value.on.includes("ot") && minuteRow("ot")}
            {value.on.includes("early") && minuteRow("early")}
            {value.on.includes("restart") && (
              <Row label="Restart">
                <input aria-label="Số lần restart" inputMode="numeric" value={String(value.restarts)} onChange={(e) => onChange({ ...value, restarts: parseCount(e.target.value) ?? 0 })} className={smallInput} />
                <span className="text-[var(--text-faint)]">lần</span>
              </Row>
            )}
            {host && value.on.includes("host") && (
              <TroLateRow tro={host} late={value.hostLate} adjust={adjustMinutes(value)} rowLabel="Host vào lúc" group="Giờ host tới" onChange={(m) => onChange({ ...value, hostLate: m })} />
            )}
            {tro && value.on.includes("tro") && (
              <TroLateRow tro={tro} late={value.troLate} adjust={adjustMinutes(value)} rowLabel="Trợ vào lúc" group="Giờ trợ tới" onChange={(m) => onChange({ ...value, troLate: m })} />
            )}
          </div>
        </div>
      )}
      <input
        value={value.note}
        onChange={(e) => onChange({ ...value, note: e.target.value })}
        placeholder="Ghi chú (không bắt buộc)"
        className="w-full min-h-10 px-3 py-2 border border-[var(--border)] rounded-xl text-sm text-[var(--text)] bg-[var(--surface-base)] placeholder:text-[var(--text-faint)] placeholder:font-normal"
      />
    </div>
  );
}

/** OT − Kết thúc sớm − trễ không bù của cả ca: trợ đứng tới cuối ca nên ăn phần này (như pnl.ts). */
function adjustMinutes(v: IncidentState): number {
  const x = incidentValues(v);
  return x.otMinutes - x.earlyLeaveMinutes - x.lateMinutes;
}

function TroLateRow({ tro, late, adjust, rowLabel, group, onChange }: { tro: TroLateInfo; late: number; adjust: number; rowLabel: string; group: string; onChange: (minutes: number) => void }) {
  const arrival = late > 0 ? clockAfter(tro.realStart, late) : "";
  const startMin = Number(tro.realStart.slice(0, 2)) * 60 + Number(tro.realStart.slice(3, 5));
  const base = clockAfter(tro.realStart, (5 - (startMin % 5)) % 5);
  const presets = TRO_PRESETS.map((m) => {
    const clock = clockAfter(base, m);
    return { clock, minutes: lateFromArrival(tro.durMin, clock, tro.realStart) };
  }).filter((p) => p.minutes > 0 && p.minutes < tro.durMin);
  return (
    <>
      <Row label={rowLabel} group={group}>
        {presets.map((p) => (
          <button key={p.clock} type="button" aria-pressed={late === p.minutes} onClick={() => onChange(p.minutes)} className={`min-h-8 px-2.5 rounded-lg border font-bold tabular-nums ${late === p.minutes ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)]"}`}>
            {p.clock}
          </button>
        ))}
        <input
          type="time"
          aria-label={`${group} (giờ khác)`}
          value={arrival}
          onChange={(e) => onChange(lateFromArrival(tro.durMin, e.target.value, tro.realStart))}
          className="min-h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-[var(--text)] tabular-nums"
        />
      </Row>
      <p className="@sm:col-start-2 @sm:-mt-1 text-[var(--text-faint)] tabular-nums">
        {late > 0 ? `${tro.name || "Trợ"} tính công ${fmtHours(Math.max(0, tro.durMin - late + adjust))} (thiếu ${late}' từ ${tro.realStart}).` : `Ca bắt đầu ${tro.realStart}.`}
      </p>
    </>
  );
}

/** Một dòng chi tiết: nhãn cột trái (cùng độ rộng mọi dòng), nút/ô cột phải. */
function Row({ label, group, children }: { label: string; group?: string; children: React.ReactNode }) {
  return (
    <>
      <span className="self-start mt-1.5 first:mt-0 @sm:mt-0 @sm:min-h-8 flex items-center font-bold text-[var(--text-muted)]">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5" role={group ? "group" : undefined} aria-label={group}>
        {children}
      </div>
    </>
  );
}
