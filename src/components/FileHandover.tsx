import React, { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { LiveSession } from "../types";
import { setCoHostLateStart, setHostLateStart, submitFileHandover } from "../lib/db/handovers";
import { errorMessage } from "../lib/errorMessage";
import { hasSnapshot } from "../lib/sessionLedger";
import { SessionLiveSnapshotUpload } from "./SessionLiveSnapshotUpload";
import { SessionRoomCase } from "./SessionRoomCase";
import { HandoverIncidents, hostLateValue, incidentsFromReport, incidentValues, troLateValue, type TroLateInfo } from "./HandoverIncidents";
import { coHostLateMinutes, hostLateMinutes, sessionMinutes } from "../lib/staffSegments";
import { fetchSnapshotParts } from "../lib/db/sessionRoomLinks";
import { adjacentShiftChain, suggestedRestartCount } from "../lib/liveSnapshot/roomCases";
import { profileOf } from "../lib/platforms/profiles";
import { durationDeviationInfo } from "../lib/sessionStatus";
import { fetchSessionTimeCheck } from "../lib/db/sessionTimeChecks";
import { fetchLateReasons, setLateReasons, type LateReasonRow } from "../lib/db/lateReasons";
import {
  inheritedDelayText, lateQuestionMinutes, LATE_REASON_LABEL, needsLateReason, timeSuggestion, toggleLateReason, TIME_TOLERANCE_MIN,
  type LateReason, type SessionTimeCheck
} from "../lib/shiftTime";
import { vnClock } from "../lib/liveSnapshot/timeline";

// Giao ca, MỘT luồng cho cả hai sàn (TikTok user chốt 06/10 tối; Shopee chuyển sang file 08/10, migration 0154): (1) up file số liệu
// tải từ sàn ngay khi hết ca — TikTok Creator-Live-Performance, Shopee Live List — file giữ đúng ranh giới ca nối (số cộng dồn của
// phòng/phiên, app trừ lần up trước, 0078); (2) dòng thời gian các lượt live + ca nối (08/11: một hình, chỉ hỏi khi room chạy qua giờ giao) (11/10: nằm ngay trong giao ca — restart thì mỗi lượt up file riêng,
// room chạy qua giờ giao thì đề xuất sẵn ca sau để trợ xác nhận); (3) chạm chọn sự cố/OT rồi bấm Giao ca (DB từ chối khi chưa có file).
// 08/12 (0249): room bật trễ > 5' (ca đầu chuỗi) phải chọn "do ai" ở bước 3; ca nối sau chỉ thấy một dòng thừa hưởng.

interface Props {
  session: LiveSession;
  /** Cho khối "Lượt live & ca nối": OPS được xác nhận nối từ ca trước; allSessions để vẽ chuỗi ca liền kề. */
  isOps?: boolean;
  allSessions?: LiveSession[];
  onSaved: (updated: LiveSession[]) => void;
  onCancel?: () => void;
}

export function FileHandover({ session: s, isOps = false, allSessions, onSaved, onCancel }: Props) {
  // Trợ vào muộn (0241): đã ghi từ lần giao trước thì mở lại đúng số phút. null = ca không có trợ / đã đổi người giữa ca kiểu khác.
  const troSaved = coHostLateMinutes(s);
  const hostSaved = hostLateMinutes(s);
  const [incidents, setIncidents] = useState(() => incidentsFromReport(s.report, troSaved ?? 0, hostSaved ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileDone = hasSnapshot(s);
  const prof = profileOf(s);

  // Ca bị ngắt room (0153): điền sẵn "Restart ×N" theo số lần ngắt đã ghi / số room − 1 — chỉ gợi ý, trợ vẫn sửa được. Không đụng
  // vào report đã có số restart hoặc khi trợ đã tự bật/tắt.
  const roomCount = s.liveRoomIds?.length ?? 0;
  useEffect(() => {
    if ((s.report?.restartCount ?? 0) > 0) return;
    let alive = true;
    fetchSnapshotParts(s.id)
      .then((parts) => {
        const n = suggestedRestartCount(parts.length, roomCount);
        if (!alive || n <= 0) return;
        setIncidents((cur) => (cur.on.includes("restart") ? cur : { ...cur, on: [...cur.on, "restart"], restarts: n }));
      })
      .catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chạy theo ca + số room, không theo state sự cố đang gõ
  }, [s.id, roomCount]);

  // Giờ ca theo luật 0213 (giờ room bật + đủ giờ lịch, ca sau nối tiếp) — DB tính, không phụ thuộc lúc tải file.
  const [check, setCheck] = useState<SessionTimeCheck | null>(null);
  // Đang đọc giờ ca + lý do thì chưa cho bấm Giao ca (kẻo lọt câu hỏi "do ai").
  const [timeLoading, setTimeLoading] = useState(false);
  // Lý do đã ghi của ca; null = DB chưa chạy 0249 / không đọc được ⇒ không hỏi.
  const [saved, setSaved] = useState<Map<string, LateReasonRow> | null>(null);
  const [picked, setPicked] = useState<LateReason[] | null>(null);
  useEffect(() => {
    let alive = true;
    setTimeLoading(true);
    Promise.all([fetchSessionTimeCheck(s.id).catch(() => null), fetchLateReasons([s.id]).catch(() => null)]).then(([c, r]) => {
      if (!alive) return;
      setCheck(c);
      setSaved(r);
      setTimeLoading(false);
    });
    return () => { alive = false; };
  }, [s.id, s.actualStartAt, s.actualEndAt, s.liveDurationMinutes, s.report?.handoverAt]);
  const sug = timeSuggestion(check);
  // Trễ (user 01/12): chỉ hỏi ở ca có ca nối sau — "Ca sau lùi X'" (chọn sẵn, không trừ giờ) hay "Giao đúng giờ, mất X'".
  const chain = allSessions ? adjacentShiftChain(s, allSessions, 5) : [s];
  const askLate = lateQuestionMinutes(check, chain[chain.length - 1].id !== s.id);
  // "Do ai" (08/12): room bật trễ quá 5' ở ca đầu chuỗi.
  const needReason = !!check && !!saved && needsLateReason(check);
  const savedRow = saved?.get(s.id);
  const reasons = picked ?? savedRow?.reasons ?? [];
  const reasonLocked = !!savedRow?.byOps && !isOps;
  const inherited = check ? inheritedDelayText(check, `${s.date}T${s.startTime.slice(0, 5)}:00+07:00`) : undefined;
  const [lateLost, setLateLost] = useState(() => (s.report?.lateMinutes ?? 0) > 0);

  // Gợi ý sẵn khi ca chưa giao và trợ chưa đụng ô nào (trợ đổi bất kỳ ô nào thì giữ đúng thứ trợ chọn):
  //   * có giờ ca 0213: chỉ CA CUỐI chuỗi / ca đơn — room tắt thật muộn hơn ⇒ OT, sớm hơn ⇒ Kết thúc sớm (ca giữa chuỗi luôn đủ giờ).
  //   * DB chưa chạy 0213: như cũ, file ngắn hơn lịch ≥ 10' ⇒ Kết thúc sớm (0180).
  const [touched, setTouched] = useState(false);
  const early = durationDeviationInfo(s);
  const earlyMin = early?.kind === "early" ? early.minutes : 0;
  let shown = incidents;
  if (!touched && !s.report?.handoverAt) {
    if (check) {
      if (sug.otMinutes && !shown.on.includes("ot")) shown = { ...shown, on: [...shown.on, "ot" as const], otMinutes: sug.otMinutes };
      else if (sug.earlyMinutes && !shown.on.includes("early")) shown = { ...shown, on: [...shown.on, "early" as const], earlyMinutes: sug.earlyMinutes };
    } else if (earlyMin > 0 && !shown.on.includes("early")) {
      shown = { ...shown, on: [...shown.on, "early" as const], earlyMinutes: earlyMin };
    }
  }
  // Ca không có câu hỏi trễ (không có ca nối sau) luôn gửi 0 — kể cả report cũ đã khai: file tự cho biết bù đủ hay thiếu.
  shown = { ...shown, lateMinutes: askLate != null && lateLost ? s.report?.lateMinutes || askLate : 0 };
  const changeIncidents = (v: typeof incidents) => {
    setTouched(true);
    setIncidents(v);
  };

  // Lúc ca thật sự bắt đầu (luật 0213: giờ room bật / ca trước giao); chưa có giờ ca thì giờ lịch.
  const tro: TroLateInfo | null =
    troSaved == null ? null : { name: s.coHostName || "Trợ", realStart: check ? vnClock(Date.parse(check.startAt)) : s.startTime.slice(0, 5), durMin: sessionMinutes(s) };

  const host: TroLateInfo | null =
    hostSaved == null ? null : { name: s.hostName || "Host", realStart: tro?.realStart ?? (check ? vnClock(Date.parse(check.startAt)) : s.startTime.slice(0, 5)), durMin: sessionMinutes(s) };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      // Giờ trợ trước, giao ca sau: giao ca đọc lại cả ca (kèm đoạn trợ). Lỗi ở bước trợ thì chưa giao, bấm lại là đủ.
      const hostLate = host ? hostLateValue(shown) : null;
      if (hostLate != null && hostLate !== hostSaved) await setHostLateStart(s.id, hostLate);
      const troLate = tro ? troLateValue(shown) : null;
      if (troLate != null && troLate !== troSaved) await setCoHostLateStart(s.id, troLate);
      // Lý do trễ ghi trước giao ca: lỗi thì chưa giao. Ca hết trễ (file mới) thì bỏ lý do cũ.
      if (check && saved && !reasonLocked) {
        if (needReason && picked) await setLateReasons(s.id, picked);
        else if (!needReason && savedRow) await setLateReasons(s.id, []);
      }
      onSaved([await submitFileHandover(s.id, incidentValues(shown))]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // Bắt buộc ở lần giao đầu; ca đã giao rồi mở lại thì không ép khai.
  const blocked = !fileDone
    ? "Tải lên file ở bước 1 trước để giao ca"
    : timeLoading
      ? "Đang tính giờ ca..."
      : needReason && !s.report?.handoverAt && !reasonLocked && reasons.length === 0
        ? "Chọn do ai trễ ở bước 3 để giao ca"
        : null;

  const stepState = (done: boolean, active: boolean): StepState => (done ? "done" : active ? "active" : "todo");
  return (
    <div className="space-y-4">
      <ol>
        <Step no={1} state={stepState(fileDone, !fileDone)} title={`Tải lên file ${prof.reconciliationFile}`}>
          <SessionLiveSnapshotUpload session={s} onApplied={(u) => onSaved([u])} />
        </Step>
        <Step no={2} state={stepState(false, fileDone)} title="Xem dòng thời gian">
          <SessionRoomCase key={s.id} session={s} canEdit isOps={isOps} allSessions={allSessions} onSessionsUpdated={onSaved} embedded restartFlagged={shown.on.includes("restart")} />
        </Step>
        <Step no={3} state={stepState(false, fileDone)} title="Ca có phát sinh gì không?" hint={needReason ? undefined : "bỏ qua nếu không"} last>
          {check && <ShiftTimeLine check={check} lateMinutes={askLate == null && !needReason ? sug.lateMinutes : undefined} />}
          {inherited && <p className="text-xs text-[var(--text-muted)]">{inherited}</p>}
          {/* Phần về trễ đóng một khung riêng, tách khỏi chip sự cố (user 08/12: ba nhóm nút giống nhau xếp liền bị rối). */}
          {check && needReason ? (
            <div className="space-y-3 rounded-xl border border-amber-500/50 bg-amber-500/[0.06] p-3">
              <LateReasonPicker minutes={check.fileLateMinutes!} value={reasons} locked={reasonLocked} required={!s.report?.handoverAt && !reasonLocked} onChange={setPicked} />
              {askLate != null && <LateQuestion minutes={askLate} lost={lateLost} onChange={setLateLost} boxed />}
            </div>
          ) : (
            askLate != null && <LateQuestion minutes={askLate} lost={lateLost} onChange={setLateLost} />
          )}
          <div className={needReason ? "pt-1" : undefined}>
            <HandoverIncidents value={shown} onChange={changeIncidents} tro={tro} host={host} label={needReason ? "Sự cố khác (nếu có)" : undefined} delayed={needReason || !!inherited || askLate != null || sug.lateMinutes != null} />
          </div>
        </Step>
      </ol>
      {error && <p className="text-xs text-rose-300 bg-rose-950/50 border border-rose-800 rounded-xl px-3 py-2">{error}</p>}
      <div className="flex gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="min-h-11 px-4 rounded-xl bg-[var(--surface-elevated)] text-[var(--text-muted)] font-bold text-sm">
            Huỷ
          </button>
        )}
        {/* Chưa có file: nút nói luôn lý do khoá (trước là nút xanh mờ + một dòng chú thích riêng bên dưới). */}
        <button
          type="button"
          onClick={submit}
          disabled={!!blocked || saving}
          className={`flex-1 min-h-11 rounded-xl font-black text-sm transition-colors ${
            !blocked ? "bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white" : "bg-[var(--surface-elevated)] text-[var(--text-faint)] font-bold cursor-not-allowed"
          }`}
        >
          {blocked ? blocked : saving ? "Đang giao ca..." : s.report?.handoverAt ? "Cập nhật giao ca" : "Giao ca"}
        </button>
      </div>
    </div>
  );
}

// Bố cục 23/10: ba bước thành dải bước dọc (số tròn + vạch nối) — trước là ba tiêu đề chữ "1 · / 2 · / 3 ·" cùng cỡ với nội dung,
// không thấy bước nào xong, bước nào đang tới lượt.
type StepState = "done" | "active" | "todo";
const STEP_DOT: Record<StepState, string> = {
  done: "bg-emerald-600 border-emerald-600 text-white",
  active: "seg-on",
  todo: "border-[var(--border)] text-[var(--text-faint)]"
};

function Step({ no, state, title, hint, last = false, children }: { no: number; state: StepState; title: string; hint?: string; last?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative flex gap-3">
      {!last && <span aria-hidden className="absolute left-[13px] top-8 bottom-1 w-px bg-[var(--border)]" />}
      <span className={`relative z-[1] w-7 h-7 shrink-0 rounded-full border flex items-center justify-center text-xs font-black ${STEP_DOT[state]}`}>
        {state === "done" ? <Check className="w-4 h-4" /> : no}
      </span>
      <div className={`min-w-0 flex-1 space-y-2 ${last ? "" : "pb-5"}`}>
        <p className="min-h-7 flex flex-wrap items-baseline gap-x-2 pt-1 text-sm font-bold text-[var(--text)]">
          <span>
            <span className="sr-only">{no} · </span>
            {title}
          </span>
          {state === "done" && <span className="text-xs font-semibold text-emerald-400">đã có</span>}
          {hint && <span className="text-2xs font-normal text-[var(--text-faint)]">{hint}</span>}
        </p>
        {children}
      </div>
    </li>
  );
}

/** Một dòng: giờ ca app tính từ file (không theo giờ tải file) + nhắc khi room bật trễ / còn live lúc xuất file. */
function ShiftTimeLine({ check: c, lateMinutes }: { check: SessionTimeCheck; lateMinutes?: number }) {
  const t = (iso: string) => vnClock(Date.parse(iso));
  const made = c.isLast && !c.endPending && c.endGapMinutes != null && c.endGapMinutes >= -TIME_TOLERANCE_MIN;
  return (
    <p className="text-xs text-[var(--text-faint)] tabular-nums">
      Giờ ca theo file: {t(c.startAt)}–{c.endPending ? "?" : t(c.endAt)} · {Math.round(c.liveMinutes)}&apos;
      {c.endPending && " · room còn live lúc xuất file, giờ kết thúc tính lại khi có file sau giờ tắt"}
      {lateMinutes != null && ` · room bật trễ ${lateMinutes}'${made ? ", đã live bù đủ giờ" : ""}`}
    </p>
  );
}

/** Room bật trễ thì do ai (0249): chạm chọn, không gõ gì — số phút lấy từ file. */
export function LateReasonPicker({ minutes, value, locked, required, onChange }: { minutes: number; value: LateReason[]; locked: boolean; required: boolean; onChange: (v: LateReason[]) => void }) {
  return (
    <div className="space-y-1.5" role="group" aria-label="Trễ do ai">
      <p className="text-xs font-bold text-[var(--text-muted)]">
        Room bật trễ {minutes}&apos;. Do ai?{locked && <span className="font-normal text-[var(--text-faint)]"> OPS đã chốt</span>}
        {required && value.length === 0 && <span className="ml-2 whitespace-nowrap rounded-md border border-amber-500/50 bg-amber-500/15 px-1.5 py-px text-2xs text-amber-300">Bắt buộc</span>}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(LATE_REASON_LABEL) as LateReason[]).map((r) => {
          const on = value.includes(r);
          return (
            <button
              key={r}
              type="button"
              aria-pressed={on}
              disabled={locked}
              onClick={() => onChange(toggleLateReason(value, r))}
              className={`min-h-9 px-3 rounded-full text-xs font-bold border disabled:opacity-60 ${on ? "bg-amber-500/15 border-amber-500/50 text-amber-300" : "border-[var(--border)] text-[var(--text-muted)]"}`}
            >
              {LATE_REASON_LABEL[r]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Ca có ca nối sau mà room bật trễ: một câu, hai nút. Chọn sẵn "Ca sau lùi" (0213: ca sau bắt đầu lúc ca này đủ giờ). */
function LateQuestion({ minutes, lost, onChange, boxed = false }: { minutes: number; lost: boolean; onChange: (lost: boolean) => void; boxed?: boolean }) {
  const btn = (on: boolean) => `min-h-9 px-3 rounded-full text-xs font-bold border ${on ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)]"}`;
  return (
    <div className="space-y-1.5" role="group" aria-label="Room bật trễ, ca sau thì sao">
      <p className="text-xs font-bold text-[var(--text-muted)]">{boxed ? "" : `Room bật trễ ${minutes}'. `}Ca sau thì sao?</p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={!lost} onClick={() => onChange(false)} className={btn(!lost)}>
          Ca sau lùi {minutes}&apos;
        </button>
        <button type="button" aria-pressed={lost} onClick={() => onChange(true)} className={btn(lost)}>
          Giao đúng giờ, mất {minutes}&apos;
        </button>
      </div>
    </div>
  );
}
