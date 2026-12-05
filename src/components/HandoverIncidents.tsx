import { EarlyLeaveReason, LiveSessionReport } from "../types";
import { EARLY_REASON_LABEL, MINUTE_PRESETS, parseCount } from "../lib/handover";
import { clockAfter, coHostLateFromArrival } from "../lib/staffSegments";

// Phần "Ca này có gì?" của Giao ca — dùng chung cho ca TikTok (sau khi up file) và ca Shopee (sau 3 số). Mặc định là
// "Đúng giờ, không sự cố" (Working File T8–T9: ô sự cố trống 76–100%, không phân biệt được "không có" với "quên ghi").

export type Incident = "ot" | "early" | "restart" | "tro";
// Không còn chip "Trễ" (user 01/12): trợ không nhập số phút trễ. Ca không có ca nối sau — file tự cho biết đã bù đủ hay thiếu
// (thiếu ⇒ gợi ý Kết thúc sớm); ca có ca nối sau — FileHandover hỏi "Ca sau lùi" / "Giao đúng giờ, mất X'" và ghi lateMinutes.
// "Trợ vào muộn" (0241, user 05/12): host lên đúng giờ, trợ tới sau — file không cho biết, nên người giao ca chọn GIỜ trợ tới
// (không gõ phút, giữ luật 01/12). Chỉ đổi giờ công của trợ; không gửi qua submit_file_handover mà qua set_co_host_late_start.
const INCIDENT_LABEL: Record<Incident, string> = { ot: "OT", early: "Kết thúc sớm", restart: "Restart", tro: "Trợ vào muộn" };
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
  /** Lý do off sớm (0180) — Điều Phối Lịch Live tách phần giờ mất vì bán kém khỏi sự cố/người/brand. */
  earlyReason: EarlyLeaveReason | null;
  note: string;
}

export function incidentsFromReport(r: LiveSessionReport | undefined, troLate = 0): IncidentState {
  const on: Incident[] = [];
  if (r?.otMinutes) on.push("ot");
  if (r?.earlyLeaveMinutes) on.push("early");
  if (r?.restartCount) on.push("restart");
  if (troLate > 0) on.push("tro");
  return { on, otMinutes: r?.otMinutes || 30, earlyMinutes: r?.earlyLeaveMinutes || 30, lateMinutes: r?.lateMinutes ?? 0, restarts: r?.restartCount || 1, troLate, earlyReason: r?.earlyLeaveReason ?? null, note: r?.statusNote ?? "" };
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

const fmtHours = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;

const smallInput = "w-16 min-h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-[var(--text)] font-mono";

export function HandoverIncidents({ value, onChange, label, tro }: { value: IncidentState; onChange: (v: IncidentState) => void; label?: string; tro?: TroLateInfo | null }) {
  const kinds = (Object.keys(INCIDENT_LABEL) as Incident[]).filter((k) => k !== "tro" || !!tro);
  const toggle = (k: Incident) => onChange({ ...value, on: value.on.includes(k) ? value.on.filter((x) => x !== k) : [...value.on, k] });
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
          Đúng giờ, không sự cố
        </button>
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={value.on.includes(k)}
            onClick={() => toggle(k)}
            className={`min-h-9 px-3 rounded-full text-xs font-bold border ${value.on.includes(k) ? "bg-amber-600 text-white border-amber-600" : "border-[var(--border)] text-[var(--text-muted)]"}`}
          >
            {INCIDENT_LABEL[k]}
          </button>
        ))}
      </div>
      {(["ot", "early"] as const).filter((k) => value.on.includes(k)).map((k) => {
        const field = k === "ot" ? "otMinutes" : "earlyMinutes";
        const val = value[field];
        return (
          <div key={k} className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-bold text-[var(--text-muted)] w-14">{INCIDENT_LABEL[k]}</span>
            {MINUTE_PRESETS.map((m) => (
              <button key={m} type="button" onClick={() => onChange({ ...value, [field]: m })} className={`min-h-8 px-2.5 rounded-lg border font-bold ${val === m ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)]"}`}>
                {m}p
              </button>
            ))}
            <input aria-label={`${INCIDENT_LABEL[k]} (phút)`} inputMode="numeric" value={String(val)} onChange={(e) => onChange({ ...value, [field]: parseCount(e.target.value) ?? 0 })} className={smallInput} />
            <span className="text-[var(--text-faint)]">phút</span>
          </div>
        );
      })}
      {value.on.includes("early") && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Lý do kết thúc sớm">
          <span className="font-bold text-[var(--text-muted)] w-14">Vì sao</span>
          {(Object.keys(EARLY_REASON_LABEL) as EarlyLeaveReason[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={value.earlyReason === k}
              onClick={() => onChange({ ...value, earlyReason: value.earlyReason === k ? null : k })}
              className={`min-h-8 px-2.5 rounded-lg border font-bold ${value.earlyReason === k ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)]"}`}
            >
              {EARLY_REASON_LABEL[k]}
            </button>
          ))}
        </div>
      )}
      {tro && value.on.includes("tro") && (
        <TroLateRow tro={tro} late={value.troLate} adjust={adjustMinutes(value)} onChange={(m) => onChange({ ...value, troLate: m })} />
      )}
      {value.on.includes("restart") && (
        <div className="flex items-center gap-1.5 text-xs">
          <span className="font-bold text-[var(--text-muted)] w-14">Restart</span>
          <input aria-label="Số lần restart" inputMode="numeric" value={String(value.restarts)} onChange={(e) => onChange({ ...value, restarts: parseCount(e.target.value) ?? 0 })} className={smallInput} />
          <span className="text-[var(--text-faint)]">lần</span>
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

function TroLateRow({ tro, late, adjust, onChange }: { tro: TroLateInfo; late: number; adjust: number; onChange: (minutes: number) => void }) {
  const arrival = late > 0 ? clockAfter(tro.realStart, late) : "";
  const startMin = Number(tro.realStart.slice(0, 2)) * 60 + Number(tro.realStart.slice(3, 5));
  const base = clockAfter(tro.realStart, (5 - (startMin % 5)) % 5);
  const presets = TRO_PRESETS.map((m) => {
    const clock = clockAfter(base, m);
    return { clock, minutes: coHostLateFromArrival(tro.durMin, clock, tro.realStart) };
  }).filter((p) => p.minutes > 0 && p.minutes < tro.durMin);
  return (
    <div className="space-y-1 text-xs" role="group" aria-label="Giờ trợ tới">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-bold text-[var(--text-muted)]">{tro.name || "Trợ"} vào lúc</span>
        {presets.map((p) => (
          <button key={p.clock} type="button" aria-pressed={late === p.minutes} onClick={() => onChange(p.minutes)} className={`min-h-8 px-2.5 rounded-lg border font-bold tabular-nums ${late === p.minutes ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)]"}`}>
            {p.clock}
          </button>
        ))}
        <input
          type="time"
          aria-label="Giờ trợ tới (giờ khác)"
          value={arrival}
          onChange={(e) => onChange(coHostLateFromArrival(tro.durMin, e.target.value, tro.realStart))}
          className="min-h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface-base)] text-[var(--text)] tabular-nums"
        />
      </div>
      <p className="text-[var(--text-faint)] tabular-nums">
        {late > 0 ? `Trợ tính công ${fmtHours(Math.max(0, tro.durMin - late + adjust))} (thiếu ${late}' từ ${tro.realStart}).` : `Ca bắt đầu ${tro.realStart}.`}
      </p>
    </div>
  );
}
