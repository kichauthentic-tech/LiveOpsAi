import { ShiftSwapPanel } from "./shiftSwap/ShiftSwapPanel";
import { SwapTheirShiftEntry } from "./shiftSwap/SwapTheirShiftEntry";
import { platformText } from "../lib/metricGlossary";
import SearchSelect from "./ui/SearchSelect";
import React, { useContext, useEffect, useMemo, useState } from "react";
import { SESSION_STATUS_CLS, SESSION_STATUS_LABEL_VI } from "../lib/sessionStatusUi";
import { hasSessionData, isUnconfirmedPast } from "../lib/sessionStatus";
import { AlertTriangle, CheckCircle2, EyeOff, Hand, Link2, Pencil, X } from "lucide-react";
import { AuditLogEntry, Brand, LiveSession, ShiftSlot, Studio, Talent, UserRole } from "../types";
import { pickableTalents } from "../lib/talentStatus";
import { findPersonClashes, personClash, studioClash, studioClashLabel } from "../lib/scheduling/conflicts";
import { PlatformChip } from "./common/PlatformChip";
import { fmtVndFull, fmtVndShort } from "../lib/format";
import { profileOf, type PlatformProfile } from "../lib/platforms/profiles";
import { platformOf } from "../lib/reportPlatform";
import { sessionHours } from "../lib/performance/hostPerformance";
import {
  MissingStep,
  hasSnapshot,
  linkedSessions,
  missingSteps,
  sessionCounters,
  sessionIncidents,
  metricsHiddenFor,
  sessionRatios
} from "../lib/sessionLedger";
import { DataSourceBadge } from "./common/DataSourceBadge";
import { MoreMenu, type MoreMenuItem } from "./ui/MoreMenu";
import { BrandLogo } from "./ui/BrandLogo";
import { SessionPlanVsActual } from "./SessionPlanVsActual";
import { FileHandover } from "./FileHandover";
import { sessionWindow } from "../lib/liveSnapshot/roomSelection";
import { SessionRoomCase } from "./SessionRoomCase";
import { handoverOwnerLabel, hasHandover, isHandoverPerson } from "../lib/handover";
import { useToast } from "../hooks/useToast";
import { useConfirm } from "../hooks/useConfirm";
import { ReasonChips } from "./common/ReasonChips";
import { changeReasonChoices, effectiveChangeReason } from "../lib/scheduling/changeReasons";
import { SessionActionsContext } from "../lib/sessionActionsContext";
import { CLOSED_MONTH_NOTICE } from "../lib/closedMonth";
import { coHostLateMinutes, describeStaff, hostLateMinutes, effectiveSegments, hasStaffSegments } from "../lib/staffSegments";
import { HostChangeReports } from "./HostChangeReports";
import { StaffSegmentsEditor } from "./StaffSegmentsEditor";
import { METRIC, metricHint } from "../lib/metricGlossary";
import { dataSourceTier } from "../lib/dataSource";
import { InfoDot } from "./common/InfoDot";
import { TrustBadge } from "./common/TrustBadge";
import { planScheduledChange } from "../lib/scheduling/scheduledChange";

// Cửa sổ Ca Live — MỘT cửa sổ chi tiết cho một ca, dùng chung cho mọi nơi click vào ca (Sổ Ca,
// Lịch Vận Hành, Đăng Ký & Chốt Lịch, Sessions bên brand). Thay cho 3 "chi tiết ca" khác nhau
// trước đây (tái cấu trúc 2026-09-21, xem docs/WORKSPACE_HISTORY.md). Toàn màn hình trên điện thoại.
//
// Phân quyền theo vai (UI chỉ giấu — RPC/RLS vẫn tự guard):
//  - ops (ceo/admin/operations): thấy tất cả, sửa giờ/studio/người, up file, report (được hạ bậc
//    sửa tay), xoá ca.
//  - talent là host/trợ của ĐÚNG ca này: thấy thông tin + "Số liệu ca" 2 bước (up file → khai
//    phần máy không biết → nộp). Talent khác: chỉ đọc thông tin.
//  - brand: chỉ đọc, nhãn tin cậy 2 mức, ẩn sự cố nội bộ, không thấy target/studio/trợ.

export interface SessionWindowViewer {
  role: UserRole;
  myTalentId?: string;
}

export interface SessionWindowProps {
  session: LiveSession;
  brand?: Brand;
  viewer: SessionWindowViewer;
  today: string;
  allSessions: LiveSession[];
  // Chỉ cần khi ops được sửa ca (Lịch Vận Hành / Sổ Ca agency); thiếu thì ẩn nút Sửa.
  studios?: Studio[];
  talents?: Talent[];
  // Ca chờ đăng ký — để cảnh báo trùng phòng khi sửa ca (ca chờ còn mở cũng giữ phòng). Thiếu = chỉ xét ca đã chốt.
  shiftSlots?: ShiftSlot[];
  onClose: () => void;
  /** Giao ca xong: các ca đã đổi số (ca nối phía sau cũng tính lại) — App thay trong state. */
  onSessionsUpdated?: (sessions: LiveSession[]) => void;
  /** `base` = bản ca lúc bấm "Sửa ca" — chỉ trường khác base được ghi (0178). */
  onUpdateSession?: (session: LiveSession, base?: LiveSession) => Promise<boolean>;
  onDeleteSession?: (id: string) => Promise<void>;
  // 0097: huỷ ca (ops) — ca chưa có số liệu; slot đã chốt về 'cancelled', talent được báo.
  onCancelSession?: (id: string, reason: string, reopenSlot: boolean) => Promise<boolean>;
  // Đ10 (0114): ca ĐÃ có số thì không huỷ/xoá được (chủ ý — số là bằng chứng). Đường này giữ dòng
  // + số nhưng tách khỏi mọi tổng hợp, và đảo lại được.
  onSetSessionExcluded?: (id: string, excluded: boolean, reason: string) => Promise<boolean>;
  // Đ7 (0116): talent báo KHÔNG ĐI ĐƯỢC ca đã chốt. Chỉ gửi thông báo cho ops — cố ý không tự đổi
  // lịch, không tự nhả ca: việc thay người vẫn của ops (giữ nguyên quyết định U2 2026-09-21).
  onRequestDropout?: (sessionId: string, reason: string) => Promise<boolean>;
  // U2 (audit 2026-09-21): "Báo bận / thay người" gộp vào Sửa ca ở đây — đổi Host/Trợ thì ghi lý do,
  // lưu audit log như luồng cũ ở Đăng Ký & Chốt Lịch (trigger 0083 tự báo người mới/cũ).
  onLogAudit?: (entry: { action: string; details: string; category: AuditLogEntry["category"] }) => Promise<void>;
}

const OPS_ROLES: UserRole[] = ["ceo", "operations", "admin"];
const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

const STATUS_LABEL = SESSION_STATUS_LABEL_VI;
const STATUS_CLS = SESSION_STATUS_CLS;
const missingLabel = (step: MissingStep, file: string): string =>
  step === "snapshot" ? `Chưa tải lên file ${file}` : step === "report" ? "Chưa giao ca" : "Chưa đối soát";

function fmtDate(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${WEEKDAY[new Date(y, m - 1, day).getDay()]} ${String(day).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}
const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "—");
const fmtInt = (n: number | undefined) => (n ?? 0).toLocaleString("vi-VN");
const fmtPct = (n: number) => `${n.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
const fmtAt = (iso: string) => new Date(iso).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const inputCls = "w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg p-2 text-[var(--text)] text-xs";

export const SessionWindow: React.FC<SessionWindowProps> = ({
  session: s,
  brand,
  viewer,
  today,
  allSessions,
  studios,
  shiftSlots = [],
  talents,
  onClose,
  onSessionsUpdated,
  onUpdateSession,
  onDeleteSession,
  onCancelSession,
  onSetSessionExcluded,
  onRequestDropout,
  onLogAudit
}) => {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const sessionActions = useContext(SessionActionsContext);
  const [segOpen, setSegOpen] = useState(false);
  const isBrandView = viewer.role === "brand";
  // Tháng đã phát hành Report = đóng sổ (0133): DB chặn mọi ghi — báo + khoá nút ngay, không đợi lỗi lúc Lưu.
  const monthClosed = !isBrandView && !!sessionActions.isMonthClosed?.(s);
  const isOps = OPS_ROLES.includes(viewer.role);
  const isMine = !!viewer.myTalentId && (viewer.myTalentId === s.hostId || viewer.myTalentId === s.coHostId);
  // Up file / nộp report: ops, hoặc host/trợ của đúng ca (khớp guard can_edit_session_snapshot, 0082).
  // U6: ca nạp bù (tháng cũ) không có report — không hiện form.
  // Giao ca (0144): trợ live của ca, ca không trợ thì OPS (user chốt 06/10). Host xem được ai phải giao.
  // Talent mở ca của NGƯỜI KHÁC (lịch Toàn agency / Lịch ngày theo phòng, user 02/12): chỉ xem kết quả + phễu — không có khối giao
  // ca / report, không dải trạng thái giao ca, không "còn thiếu để chốt" (việc của trợ ca đó + OPS).
  const othersShift =
    viewer.role === "talent" && !isMine && !(viewer.myTalentId && effectiveSegments(s).some((g) => g.talentId === viewer.myTalentId));
  const showHandover = !isBrandView && !othersShift && !s.isBackfill && s.status !== "Cancelled" && !!onSessionsUpdated;
  const canHandover = showHandover && !monthClosed && (isOps || isHandoverPerson(s, viewer.myTalentId));
  // Trainer (0176) xếp/dời/huỷ ca như ops, nhưng không giao ca / up số / đối soát (các RPC đó vẫn ceo/admin/ops).
  const isScheduler = isOps || viewer.role === "trainer";
  const canEdit = !monthClosed && isScheduler && !!onUpdateSession && !!studios && !!talents;
  // 0133: DB không cho dời ngày/giờ ca đã có số (ranh giới snapshot/đối soát tính theo giờ ca).
  // 0138: ca đã chia người theo đoạn giờ cũng khoá giờ (offset phút của đoạn sẽ lệch) — bỏ chia đoạn trước khi dời.
  const scheduleLocked = hasSessionData(s) || hasStaffSegments(s);
  // Brand + tháng chưa phát hành Report Tháng (0107): view đã che số về null/0, cửa sổ này phải
  // nói rõ lý do thay vì hiện "—" như ca chưa có số.
  const hideMetrics = metricsHiddenFor(s, viewer.role);

  const [editingHandover, setEditingHandover] = useState(false);
  const [showAllMetrics, setShowAllMetrics] = useState(false);
  // Mốc "bây giờ" lấy một lần lúc mở cửa sổ (render phải thuần) — đủ cho "chưa tới giờ / đang live / đã hết ca".
  const [openedAt] = useState(() => Date.now());
  // Bố cục 23/10: ca chưa tới giờ bắt đầu thì Giao ca chỉ là một dòng (file số liệu chỉ có sau khi live) — mở form sớm khi cần.
  const [earlyHandover, setEarlyHandover] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [excludeOpen, setExcludeOpen] = useState(false);
  const [excludeReason, setExcludeReason] = useState("");
  const [excluding, setExcluding] = useState(false);
  const [dropoutOpen, setDropoutOpen] = useState(false);
  const [dropoutReason, setDropoutReason] = useState("");
  const [dropoutSending, setDropoutSending] = useState(false);
  const [dropoutSent, setDropoutSent] = useState(false);
  const [edit, setEdit] = useState({ date: s.date, startTime: s.startTime, endTime: s.endTime, studioId: s.studioId, hostId: s.hostId, coHostId: s.coHostId ?? "" });
  // Bản ca lúc bấm "Sửa ca". Form phải lấy lại từ ca HIỆN TẠI mỗi lần mở: trước đây form chỉ nạp lại khi đổi sang ca khác,
  // nên sau "Đổi người giữa ca" (ca đã đổi trợ) lưu form là ghi trợ cũ đè lên (14/10 CROCS 12–15).
  const [editBase, setEditBase] = useState<LiveSession>(s);
  const startEdit = () => {
    setEdit({ date: s.date, startTime: s.startTime, endTime: s.endTime, studioId: s.studioId, hostId: s.hostId, coHostId: s.coHostId ?? "" });
    setEditBase(s);
    setChangeReason("");
    setEditing(true);
  };
  const [changeReason, setChangeReason] = useState("");
  const peopleChanged = edit.hostId !== editBase.hostId || (edit.coHostId || "") !== (editBase.coHostId ?? "");
  // Một luật với Điều Phối Lịch Live (21/11): đổi người / dời giờ ca CHƯA diễn ra ⇒ RPC Điều Phối, lý do bắt buộc, cùng một sổ thay đổi.
  const changePlan = planScheduledChange(editBase, edit, today);
  const viaRoster = changePlan.viaRoster && !!sessionActions.reschedule;
  useEffect(() => {
    setEditingHandover(false);
    setEditing(false);
    setSegOpen(false);
    setEdit({ date: s.date, startTime: s.startTime, endTime: s.endTime, studioId: s.studioId, hostId: s.hostId, coHostId: s.coHostId ?? "" });
    // Chỉ reset khi MỞ MỘT CA KHÁC. Nghe theo exhaustive-deps (thêm s.date/s.startTime/...) thì mỗi
    // lần refetch nền trả về ca có giá trị đổi sẽ xoá sạch phần ops đang sửa giữa dòng.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset theo danh tính ca, không theo nội dung
  }, [s.id]);
  // Đóng bằng Esc; khoá cuộn nền khi mở (điện thoại).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const counters = sessionCounters(s);
  const ratios = sessionRatios(s);
  const incidents = sessionIncidents(s).filter((i) => !isBrandView || !i.internal);
  const missing = isBrandView ? [] : missingSteps(s, today);
  const planHours = sessionHours({ ...s, liveDurationMinutes: undefined });
  const liveHours = s.liveDurationMinutes ? s.liveDurationMinutes / 60 : 0;
  const prof = profileOf(s);
  const metricTotals = prof.metrics.ofSessions([s], () => (liveHours > 0 ? liveHours : planHours));
  const linked = useMemo(() => linkedSessions(allSessions).get(s.id) ?? [], [allSessions, s.id]);
  const linkedLabel = linked
    .map((id) => allSessions.find((x) => x.id === id))
    .filter((x): x is LiveSession => !!x)
    .map((x) => `${fmtDate(x.date)} ${x.startTime}–${x.endTime} (${x.hostName || "chưa gán"})`);

  // Trùng studio / host / trợ live — luật chung lib/scheduling/conflicts.ts (audit 2026-09-28 mục 8): người bận nếu
  // đang là Host HOẶC Trợ live ca khác chồng giờ; phòng bận cả khi ca chờ đăng ký còn mở giữ phòng. Xét cả ca qua
  // đêm của ngày trước (Q6).
  const conflicts = useMemo(() => {
    const out = { studio: "", host: "", coHost: "" };
    if (!editing) return out;
    const who = (x: LiveSession) => `${x.title || x.brandName} ${x.startTime}–${x.endTime}`;
    const st = studioClash(allSessions, shiftSlots, { ...edit, studioId: edit.studioId }, { excludeSessionId: s.id });
    if (st) out.studio = studioClashLabel(st);
    const h = personClash(allSessions, edit, edit.hostId, s.id);
    if (h) out.host = `${talents?.find((t) => t.id === edit.hostId)?.name ?? "Host"} đang ${h.hostId === edit.hostId ? "làm Host" : "làm Trợ live"} ca ${who(h)}`;
    const c = personClash(allSessions, edit, edit.coHostId || undefined, s.id);
    if (c) out.coHost = `${talents?.find((t) => t.id === edit.coHostId)?.name ?? "Trợ live"} đang ${c.hostId === edit.coHostId ? "làm Host" : "làm Trợ live"} ca ${who(c)}`;
    if (edit.hostId && edit.hostId === edit.coHostId) out.coHost = `${talents?.find((t) => t.id === edit.hostId)?.name ?? "Người này"} vừa là Host vừa là Trợ live của chính ca này`;
    return out;
  }, [editing, edit, allSessions, shiftSlots, talents, s.id]);

  // Một người chỉ đứng MỘT ca tại một thời điểm (user chốt 06/10) ⇒ trùng người là CHẶN, không chỉ cảnh báo. Cùng
  // phạm vi với chốt DB 0143: chỉ chặn khi lần sửa này đưa người đó vào (đổi người) hoặc dời giờ — ca đang trùng sẵn
  // vẫn đổi phòng được, để không kẹt khi đang gỡ từng chỗ trùng.
  // Trùng người ĐANG CÓ trên lịch (không phải lúc sửa) — nói ngay ở đầu cửa sổ để ops thấy khi mở ca.
  const standingClashes = useMemo(
    () => (isBrandView ? [] : findPersonClashes(allSessions).filter((c) => c.session.id === s.id || c.other?.id === s.id)),
    [isBrandView, allSessions, s.id]
  );
  const scheduleChanged = edit.date !== editBase.date || edit.startTime !== editBase.startTime || edit.endTime !== editBase.endTime;
  const personBlocked =
    (!!conflicts.host && (scheduleChanged || edit.hostId !== editBase.hostId)) ||
    (!!conflicts.coHost && (scheduleChanged || (edit.coHostId || "") !== (editBase.coHostId ?? "")));

  const saveEdit = async () => {
    if (!onUpdateSession) return;
    if (personBlocked) { showToast("Một người không làm hai ca cùng lúc — đổi người hoặc giờ ca trước khi lưu."); return; }
    if (edit.startTime === edit.endTime) { showToast("Giờ bắt đầu và giờ kết thúc không được trùng nhau."); return; }
    const studioObj = studios?.find((x) => x.id === edit.studioId);
    const hostObj = talents?.find((t) => t.id === edit.hostId);
    const coObj = talents?.find((t) => t.id === edit.coHostId);
    const updated: LiveSession = {
      ...s,
      date: edit.date,
      startTime: edit.startTime,
      endTime: edit.endTime,
      studioId: edit.studioId,
      studioName: studioObj?.name || s.studioName,
      hostId: edit.hostId,
      hostName: hostObj?.name || s.hostName,
      coHostId: edit.coHostId || undefined,
      coHostName: coObj?.name || ""
    };
    if (viaRoster) {
      setSaving(true);
      const done = await sessionActions.reschedule!(editBase, edit, effectiveChangeReason(changeReason));
      setSaving(false);
      if (done) { setEditing(false); setChangeReason(""); }
      return;
    }
    setSaving(true);
    const ok = await onUpdateSession(updated, editBase);
    if (ok && peopleChanged && onLogAudit) {
      const parts: string[] = [];
      if (edit.hostId !== editBase.hostId) parts.push(`Host: ${editBase.hostName || "—"} → ${hostObj?.name ?? "—"}`);
      if ((edit.coHostId || "") !== (editBase.coHostId ?? "")) parts.push(`Trợ live: ${editBase.coHostName || "—"} → ${coObj?.name ?? "—"}`);
      await onLogAudit({
        action: "Thay người trên ca",
        details: `Ca ${s.date} ${s.startTime}-${s.endTime} (${s.brandName}): ${parts.join("; ")}. Lý do: ${changeReason.trim() || "Không ghi lý do"}.`,
        category: "Security Alert"
      });
    }
    setSaving(false);
    if (ok) { setEditing(false); setChangeReason(""); }
  };

  const handleDelete = async () => {
    if (!onDeleteSession) return;
    if (!(await confirm(`Xoá ca ${fmtDate(s.date)} ${s.startTime}–${s.endTime} (${s.brandName})? Không hoàn tác được.`, { danger: true }))) return;
    setDeleting(true);
    try {
      await onDeleteSession(s.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  // Gõ tay "Thực tế" (0152): ops, ca đã tới ngày (DB chặn theo giờ), chưa huỷ, chưa có số từ file/giao ca/đối soát — DB guard lại đúng các điều này.
  const canEnterActuals =
    isOps && !monthClosed && !!onSessionsUpdated && s.status !== "Cancelled" && dataSourceTier(s) === "manual" && !hasHandover(s) && s.date <= today;
  const hasData = dataSourceTier(s) !== "manual" || (s.actualGmv ?? 0) > 0 || (s.totalOrders ?? 0) > 0;
  const canCancel = !monthClosed && isScheduler && !!onCancelSession && s.status !== "Cancelled" && !hasData;
  const doCancel = async (reopenSlot: boolean) => {
    if (!onCancelSession) return;
    setCancelling(true);
    const ok = await onCancelSession(s.id, cancelReason.trim(), reopenSlot);
    setCancelling(false);
    if (ok) { setCancelOpen(false); setCancelReason(""); }
  };
  // Loại khỏi báo cáo (Đ10/0114). Chỉ chào khi ca THẬT SỰ không huỷ/xoá được — còn huỷ được thì
  // huỷ đúng hơn (ca không diễn ra), tách sổ chỉ dành cho ca đã diễn ra mà số của nó là rác.
  const canExclude = !monthClosed && isOps && !!onSetSessionExcluded && (hasData || !!s.excludedFromReports);
  const doExclude = async (excluded: boolean) => {
    if (!onSetSessionExcluded) return;
    setExcluding(true);
    const ok = await onSetSessionExcluded(s.id, excluded, excludeReason.trim());
    setExcluding(false);
    if (ok) { setExcludeOpen(false); setExcludeReason(""); }
  };

  // Đ7: chỉ người ĐANG giữ ca, ca chưa diễn ra, ca chưa huỷ. (DB guard lại đúng ba điều này —
  // đây chỉ là để không chào một cái nút chắc chắn lỗi.)
  // Nhường/đổi ca (0212): có đoạn nào của tôi trong ca (kể cả khi không phải người chính) → nút của tôi; ca của người khác → lối vào B.
  const iHoldPart = !!viewer.myTalentId && effectiveSegments(s).some((g) => g.talentId === viewer.myTalentId);
  const swapOpen = !isOps && s.status !== "Cancelled" && s.date >= today && !monthClosed;
  // Người đứng một đoạn giữa ca (staffSegments) cũng cần báo bận được như host/trợ gốc.
  const canDropout = (isMine || iHoldPart) && !isOps && !!onRequestDropout && s.status !== "Cancelled" && s.date >= today;
  const doDropout = async () => {
    if (!onRequestDropout) return;
    setDropoutSending(true);
    const ok = await onRequestDropout(s.id, dropoutReason.trim());
    setDropoutSending(false);
    if (ok) { setDropoutOpen(false); setDropoutReason(""); setDropoutSent(true); }
  };

  const snapshotDone = hasSnapshot(s);
  const handoverDone = hasHandover(s);
  const notStarted = openedAt < sessionWindow(s).startMs;
  const handoverCollapsed = notStarted && !handoverDone && !earlyHandover;

  // Dải trạng thái: Live xong khi đã có file / đã qua giờ hết ca; đang live khi trong giờ ca.
  const nowMs = openedAt;
  const win = sessionWindow(s);
  const liveStep: StepState = snapshotDone || handoverDone || nowMs >= win.endMs ? "done" : nowMs >= win.startMs ? "now" : "todo";
  // Restart của ca nhiều room đã vẽ trên dòng thời gian ⇒ không lặp viên "Restart ×N".
  const shownIncidents = incidents.filter((i) => !(i.key === "restart" && (s.liveRoomIds?.length ?? 0) > 1));
  const funnelSteps = buildFunnel(prof, metricTotals);

  const moreItems: MoreMenuItem[] = [];
  if (canCancel) moreItems.push({ label: "Huỷ ca này", onClick: () => setCancelOpen(true) });
  if (canExclude && !s.excludedFromReports) moreItems.push({ label: "Loại ca khỏi báo cáo", onClick: () => setExcludeOpen(true) });
  if (canExclude && s.excludedFromReports) moreItems.push({ label: excluding ? "Đang đưa lại..." : "Đưa ca trở lại báo cáo", onClick: () => void doExclude(false), disabled: excluding });
  if (isOps && !monthClosed && onDeleteSession && !hasData) moreItems.push({ label: deleting ? "Đang xoá..." : "Xoá hẳn ca này", onClick: () => void handleDelete(), danger: true, disabled: deleting });

  // Lịch sử — mốc có trong dữ liệu ca (U6), nằm trong "Chi tiết".
  // `reconciled_at` là "lần cuối ghi số vào ca", KHÔNG phải "đã đối soát": RPC snapshot (0078/0079 `recompute_session_from_snapshot`)
  // cũng set cột này ⇒ chỉ ghi "Đối soát" khi nguồn số thật sự là đối soát.
  const historyEvents: { at: string; label: string }[] = [];
  if (!isBrandView) {
    if (s.report?.submittedAt) historyEvents.push({ at: s.report.submittedAt, label: `Giao ca / report${s.report.submittedByRole ? ` (${s.report.submittedByRole === "talent" ? "trợ live" : s.report.submittedByRole})` : ""}` });
    if (s.actualStartAt && (s.liveRoomIds?.length ?? 0) > 0) historyEvents.push({ at: s.actualStartAt, label: `File số liệu · live thật ${fmtTime(s.actualStartAt)}–${fmtTime(s.actualEndAt)}` });
    if (s.reconciledAt && dataSourceTier(s) === "reconciled") historyEvents.push({ at: s.reconciledAt, label: `Đối soát ${prof.label} ghi đè số liệu` });
    if (s.cancelledAt) historyEvents.push({ at: s.cancelledAt, label: `Huỷ ca${s.cancelReason ? ` — ${s.cancelReason}` : ""}` });
    historyEvents.sort((a, b) => a.at.localeCompare(b.at));
  }

  return (
    <>
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-40" onClick={onClose} />
      <aside className="fixed inset-y-0 right-0 z-50 w-full sm:w-[600px] bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl overflow-y-auto" role="dialog" aria-modal="true" aria-label="Cửa sổ ca live">
        {/* Đầu: brand · sàn / ngày · giờ / người. Bố cục 08/11 (cửa sổ ca gọn): bỏ viên trạng thái + viên nguồn số ở đầu — trạng thái là dải
            Live → Giao ca → Đối soát ngay dưới, nguồn số nằm trong "Chi tiết". Brand vẫn có viên trạng thái + nhãn tin cậy. */}
        <div className="sticky top-0 bg-[var(--surface)] border-b border-[var(--border)] p-4 flex items-start justify-between gap-3 z-10">
          <div className="min-w-0 flex items-start gap-2.5">
            <BrandLogo brand={brand ?? { name: s.brandName, logo: "" }} size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-black text-[var(--text)] flex items-center gap-2 min-w-0">
                <span className="truncate">{s.brandName}</span>
                <PlatformChip platform={s.platform} />
              </p>
              {/* Năm bỏ (cửa sổ luôn mở từ lịch/sổ đang xem tháng đó); studio trùng tên brand thì không lặp; tên host/trợ được xuống dòng
                  thay vì cắt "Tr…" trên điện thoại. */}
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                {fmtDate(s.date).slice(0, -5)} · {s.startTime}–{s.endTime}
                {!isBrandView && s.studioName && s.studioName.trim().toLowerCase() !== s.brandName.trim().toLowerCase() ? ` · ${s.studioName}` : ""}
              </p>
              <p className="text-2xs text-[var(--text-muted)]">
                Host {s.hostName || (isBrandView ? "—" : "chưa gán")}
                {!isBrandView && s.coHostName ? ` · Trợ ${s.coHostName}` : ""}
              </p>
              {!isBrandView && hasStaffSegments(s) && (
                <p className="text-2xs text-amber-300 truncate" title={describeStaff(s).join(" · ")}>
                  {(coHostLateMinutes(s) ?? 0) > 0 || (hostLateMinutes(s) ?? 0) > 0
                    ? [
                        (hostLateMinutes(s) ?? 0) > 0 ? `Host ${s.hostName || ""} vào muộn ${hostLateMinutes(s)}'` : "",
                        (coHostLateMinutes(s) ?? 0) > 0 ? `Trợ ${s.coHostName || ""} vào muộn ${coHostLateMinutes(s)}'` : ""
                      ].filter(Boolean).join(" · ")
                    : `Đổi người giữa ca — ${describeStaff(s).join(" · ")}`}
                </p>
              )}
              {(isBrandView || isMine || s.isBackfill) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  {isBrandView && <span className={`text-2xs font-bold px-2 py-0.5 rounded-full border ${STATUS_CLS[s.status]}`}>{STATUS_LABEL[s.status]}</span>}
                  {/* Nhãn tin cậy nói "số này chốt tới đâu" — vô nghĩa khi chưa được thấy số nào. */}
                  {isBrandView &&
                    (hideMetrics ? (
                      <span className="text-2xs font-bold px-2 py-0.5 rounded-full border bg-[var(--surface-elevated)] text-[var(--text-faint)] border-[var(--border)]">
                        chưa phát hành
                      </span>
                    ) : (
                      <TrustBadge session={s} />
                    ))}
                  {!isBrandView && s.isBackfill && (
                    <span className="text-2xs font-bold px-2 py-0.5 rounded-full border bg-[var(--surface-elevated)] text-[var(--text-faint)] border-[var(--border)]">nhập bổ sung từ file</span>
                  )}
                  {isMine && <span className="text-2xs font-bold px-2 py-0.5 rounded-full border bg-sky-950 text-sky-300 border-sky-800">ca của tôi</span>}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canEdit && !editing && (
              <button onClick={startEdit} title="Sửa ca · thay người" className="text-2xs font-bold text-[var(--accent-text)] px-2.5 py-1.5 rounded-lg border border-[var(--accent)]/40 flex items-center gap-1"><Pencil className="w-3 h-3" /> Sửa ca</button>
            )}
            <button onClick={onClose} className="text-[var(--text-faint)] hover:text-[var(--text)] p-1" aria-label="Đóng"><X className="w-5 h-5" /></button>
          </div>
        </div>

        <div className="p-4 space-y-5">
          {monthClosed && (
            <div className="rounded-xl border border-amber-800 bg-amber-950/40 p-3 text-xs text-amber-200">
              <span className="font-bold">Tháng đã đóng sổ.</span> {CLOSED_MONTH_NOTICE}
            </div>
          )}
          {s.status === "Cancelled" && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-3 text-xs text-[var(--text-muted)]">
              Ca đã huỷ{s.cancelledAt ? ` lúc ${new Date(s.cancelledAt).toLocaleString("vi-VN")}` : ""}{s.cancelReason ? ` — lý do: ${s.cancelReason}` : ""}.
            </div>
          )}
          {s.excludedFromReports && (
            <div className="rounded-xl border border-violet-800 bg-violet-950/40 p-3 text-xs text-violet-200 flex items-start gap-2">
              <EyeOff className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <b>Ca đã loại khỏi báo cáo.</b> Số của ca giữ nguyên ở đây làm lịch sử, nhưng không được tính vào bất kỳ tổng
                hợp nào (Report Tháng, Review Đội Live, cam kết giờ, P&amp;L) và brand không thấy ca này.
                {s.excludedReason ? ` Lý do: ${s.excludedReason}.` : ""}
                {s.excludedAt ? ` Loại lúc ${new Date(s.excludedAt).toLocaleString("vi-VN")}.` : ""}
              </span>
            </div>
          )}
          {/* Trạng thái ca = dải Live → Giao ca → Đối soát (ngay trên kết quả). Khung chữ "Còn thiếu để chốt" chỉ còn ở nơi không có dải
              (cửa sổ chỉ đọc), và cảnh báo ca qua giờ chưa có bằng chứng — việc OPS phải xử lý. */}
          {!showHandover && !othersShift && missing.length > 0 && s.status !== "Cancelled" && !s.excludedFromReports && (
            <div className="rounded-xl border border-amber-800 bg-amber-950/50 p-3 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Còn thiếu để chốt: {missing.map((m) => missingLabel(m, prof.reconciliationFile)).join(" · ")}</span>
            </div>
          )}
          {isOps && isUnconfirmedPast(s) && s.status !== "Cancelled" && !s.excludedFromReports && (
            <div className="rounded-xl border border-amber-800 bg-amber-950/50 p-3 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Ca đã qua giờ mà chưa có file — chưa tính giờ cam kết và lương.</span>
            </div>
          )}

          {standingClashes.length > 0 && (
            <div className="rounded-xl border border-rose-800 bg-rose-950/50 p-3 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <b>Trùng người</b> — một người chỉ làm một ca tại một thời điểm:
                {standingClashes.map((c, i) => {
                  const o = c.other ? (c.session.id === s.id ? c.other : c.session) : null;
                  return (
                    <span key={i} className="block">
                      {o ? `${c.talentName} còn ở ca ${o.brandName} ${platformOf(o)} ${fmtDate(o.date)} ${o.startTime}–${o.endTime}` : `${c.talentName} vừa là Host vừa là Trợ live của ca này`}
                    </span>
                  );
                })}
                {isOps && <span className="block mt-1 text-rose-300/90">Bấm "Sửa ca · thay người" để đổi người.</span>}
              </span>
            </div>
          )}

          {/* Sửa ca (ops) */}
          {editing && canEdit && (
            <section className="space-y-3 text-xs bg-[var(--surface-base)] p-3 rounded-xl border border-[var(--border)]">
              {(conflicts.studio || conflicts.host || conflicts.coHost) && (
                <div className="p-2.5 bg-rose-950/80 border border-rose-700/80 rounded-xl text-2xs space-y-1 text-rose-200 font-medium">
                  {conflicts.studio && <p>• Trùng Studio: "{conflicts.studio}"</p>}
                  {conflicts.host && <p>• Trùng Host: {conflicts.host}</p>}
                  {conflicts.coHost && <p>• Trùng Trợ live: {conflicts.coHost}</p>}
                  {personBlocked && <p className="font-bold">Không lưu được: một người chỉ làm một ca tại một thời điểm.</p>}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                <label className="block"><span className="font-bold text-[var(--text-muted)] block mb-1">Ngày</span><input type="date" disabled={scheduleLocked} value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} className={`${inputCls} font-mono disabled:opacity-60`} /></label>
                <label className="block"><span className="font-bold text-[var(--text-muted)] block mb-1">Bắt đầu</span><input type="time" disabled={scheduleLocked} value={edit.startTime} onChange={(e) => setEdit({ ...edit, startTime: e.target.value })} className={`${inputCls} font-mono disabled:opacity-60`} /></label>
                <label className="block"><span className="font-bold text-[var(--text-muted)] block mb-1">Kết thúc</span><input type="time" disabled={scheduleLocked} value={edit.endTime} onChange={(e) => setEdit({ ...edit, endTime: e.target.value })} className={`${inputCls} font-mono disabled:opacity-60`} /></label>
              </div>
              {scheduleLocked && (
                <p className="text-2xs text-[var(--text-muted)]">
                  {hasSessionData(s)
                    ? "Ca đã có số liệu nên không dời ngày/giờ được; vẫn đổi được phòng và người."
                    : "Ca đang chia người theo đoạn giờ nên không dời giờ được."}
                </p>
              )}
              <label className="block"><span className="font-bold text-[var(--text-muted)] block mb-1">Phòng Studio</span>
                <select value={edit.studioId} onChange={(e) => setEdit({ ...edit, studioId: e.target.value })} className={inputCls}>
                  {studios!.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="font-bold text-[var(--text-muted)] block mb-1">Host</span>
                  <SearchSelect value={edit.hostId} disabled={hasStaffSegments(s, "host")} onChange={(v) => setEdit({ ...edit, hostId: v })} className={`${inputCls} disabled:opacity-60`} emptyLabel="-- Chưa gán --" ariaLabel="Host"
                    options={pickableTalents(talents!, edit.date, [s.hostId]).map((t) => ({ value: t.id, label: t.name }))} />
                </label>
                <label className="block"><span className="font-bold text-[var(--text-muted)] block mb-1">Trợ live</span>
                  <SearchSelect value={edit.coHostId} disabled={hasStaffSegments(s, "co_host")} onChange={(v) => setEdit({ ...edit, coHostId: v })} className={`${inputCls} disabled:opacity-60`} emptyLabel="-- Không có --" ariaLabel="Trợ live"
                    options={pickableTalents(talents!, edit.date, [s.coHostId]).filter((t) => t.id !== edit.hostId).map((t) => ({ value: t.id, label: t.name }))} />
                </label>
              </div>
              {(hasStaffSegments(s, "host") || hasStaffSegments(s, "co_host")) && (
                <p className="text-2xs text-[var(--text-muted)]">Vai đang chia theo đoạn giờ nên không đổi ở đây — dùng “Đổi người giữa ca”.</p>
              )}
              {sessionActions.setStaffSegments && (
                <button type="button" onClick={() => setSegOpen((v) => !v)} className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] text-[var(--text)] font-bold text-2xs">
                  {segOpen ? "Ẩn “Đổi người giữa ca”" : hasStaffSegments(s) ? "Sửa đổi người giữa ca" : "Đổi người giữa ca (vào thay / ra sớm)"}
                </button>
              )}
              {viaRoster ? (
                <div className="space-y-1.5"><span className="font-bold text-amber-300 block">Lý do {changePlan.peopleChanged && changePlan.timeChanged ? "đổi người và dời giờ" : changePlan.peopleChanged ? "đổi người" : "dời giờ"} <span className="font-normal text-[var(--text-faint)]">— ghi vào nhật ký đổi lịch chung với Điều Phối Lịch Live; host/trợ được báo</span></span>
                  <ReasonChips choices={changeReasonChoices(changePlan.peopleChanged, changePlan.timeChanged)} value={changeReason} onChange={setChangeReason} />
                  <input type="text" aria-label="Lý do khác" value={changeReason} onChange={(e) => setChangeReason(e.target.value)} placeholder="Hoặc nhập lý do khác" className={inputCls} />
                </div>
              ) : peopleChanged && (
                <label className="block"><span className="font-bold text-amber-300 block mb-1">Lý do đổi người <span className="font-normal text-[var(--text-faint)]">({changePlan.directWhy || "báo bận, đổi ca…"}) — ghi vào nhật ký</span></span>
                  <input type="text" value={changeReason} onChange={(e) => setChangeReason(e.target.value)} placeholder="Vd: Host báo bận đột xuất" className={inputCls} />
                </label>
              )}
              <p className="text-2xs text-[var(--text-faint)]">{platformText("Target GMV", platformOf(s))} của ca lấy từ Kế Hoạch Tháng đã chốt — không sửa ở đây.</p>
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] text-[var(--text-muted)] font-bold text-2xs">Huỷ</button>
                <button onClick={saveEdit} disabled={saving || personBlocked} title={personBlocked ? "Trùng người — đổi người hoặc giờ ca" : undefined} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white font-bold text-2xs">{saving ? "Đang lưu..." : "Lưu thay đổi"}</button>
              </div>
            </section>
          )}

          {editing && canEdit && segOpen && sessionActions.setStaffSegments && (
            <StaffSegmentsEditor
              session={s}
              talents={talents!}
              allSessions={allSessions}
              onSave={(segs, reason) => sessionActions.setStaffSegments!(s, segs, reason)}
              onClose={() => setSegOpen(false)}
            />
          )}

          {/* Dải trạng thái Live → Giao ca → Đối soát (08/11) thay viên "Đã xong" + viên nguồn số + khung "Còn thiếu để chốt" + nhãn
              "đã giao" — bốn chỗ cùng nói một chuyện. Đối soát là việc OPS ⇒ xám, không báo vàng cho trợ. */}
          {showHandover && !s.excludedFromReports && (
            <SessionSteps live={liveStep} handoverDone={handoverDone} handoverAt={s.report?.handoverAt} reconciled={dataSourceTier(s) === "reconciled"} />
          )}

          {/* Kết quả: GMV to + % target, giờ live và GMV/giờ thực tế / kế hoạch; ops gõ tay khi chưa có file (0152). */}
          <SessionPlanVsActual
            session={s}
            planHours={planHours}
            liveHours={liveHours}
            hideMetrics={hideMetrics}
            isBrandView={isBrandView}
            canEnter={canEnterActuals}
            onSaved={(u) => onSessionsUpdated?.([u])}
          />

          {/* Đổi host giữa ca: report thứ nhất = số lúc host xuống (0147), trợ live up ngay; report thứ hai = Giao ca bên dưới. */}
          {showHandover && (
            <HostChangeReports session={s} canSubmit={canHandover} onSaved={(u) => onSessionsUpdated!([u])} />
          )}

          {/* Giao ca: trợ live của ca — ca không trợ thì OPS. Cả hai sàn một luồng: up file số liệu của sàn (TikTok Creator-Live-Performance,
              Shopee Live List — 0154) + chọn sự cố (0145). Ca chưa tới giờ: một dòng. Đã giao: không còn khung — nút "Sửa giao ca" ở hàng
              thao tác cuối cửa sổ, giờ giao nằm trên dải trạng thái. */}
          {showHandover && handoverCollapsed && (
            <p className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>Hết ca {s.endTime.slice(0, 5)} thì tải file {prof.reconciliationFile} và giao ca ở đây.</span>
              {canHandover && (
                <button onClick={() => setEarlyHandover(true)} className="text-2xs font-bold text-[var(--accent-text)] hover:underline">
                  Mở giao ca ngay
                </button>
              )}
            </p>
          )}
          {showHandover && !handoverCollapsed && (!handoverDone || editingHandover) && (
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface-base)]/60 p-3 space-y-3">
              <h4 className="text-xs font-bold text-[var(--text-muted)]">{editingHandover ? "Sửa giao ca" : "Giao ca"}</h4>
              {canHandover ? (
                <FileHandover
                  session={s}
                  isOps={isOps}
                  allSessions={allSessions}
                  onSaved={(updated) => {
                    onSessionsUpdated!(updated);
                    if (updated.some((u) => u.report?.handoverAt && u.id === s.id && u.report.handoverAt !== s.report?.handoverAt)) setEditingHandover(false);
                  }}
                  onCancel={editingHandover ? () => setEditingHandover(false) : undefined}
                />
              ) : (
                <p className="text-xs text-[var(--text-muted)]">{handoverOwnerLabel(s)}.</p>
              )}
            </section>
          )}

          {/* Dòng thời gian (0153, Shopee 0154): room/phiên của ca, khoảng nghỉ restart, ca nối. Khi form Giao ca đang mở thì nằm TRONG form. */}
          {showHandover && (isOps || isMine) && !(canHandover && (!handoverDone || editingHandover)) && (
            <SessionRoomCase key={s.id} session={s} canEdit={canHandover} isOps={isOps} allSessions={allSessions} onSessionsUpdated={(u) => onSessionsUpdated!(u)} />
          )}

          {/* Sự cố của ca: chỉ viên ngắn. Restart khi ca có nhiều room đã thấy trên dòng thời gian ⇒ không lặp. Giờ nhập ở "Chi tiết". */}
          {!editingHandover && (shownIncidents.length > 0 || !!s.report?.statusNote) && (
            <div className="space-y-1.5">
              {shownIncidents.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {shownIncidents.map((i) => (
                    <span key={i.key} className="text-2xs font-bold px-1.5 py-0.5 rounded border bg-rose-950/60 text-rose-300 border-rose-800">{i.label}</span>
                  ))}
                </div>
              )}
              {s.report?.statusNote && <p className="text-xs text-[var(--text)] whitespace-pre-wrap">{s.report.statusNote}</p>}
            </div>
          )}

          {!isBrandView && s.report?.adsCost != null && (
            <p className="text-xs text-[var(--text-muted)]">Ads cost: <b className="text-[var(--text)] tabular-nums">{fmtVndFull(s.report.adsCost)}</b></p>
          )}

          {/* Số liệu ca (08/11): phễu 4 số (TikTok LIVE impressions → Views → Product clicks → Orders, Shopee Viewers → ATC → Orders) kèm
              tỷ lệ từng bước; đủ bộ chỉ số + "Số khác" gập sau một nút. Ca chưa có số thì bỏ hẳn mục (23/10). */}
          {(counters || s.actualGmv || s.totalOrders || s.totalViews) ? <section className="space-y-2">
            <h4 className="text-xs font-bold text-[var(--text-muted)]">Phễu</h4>
            {counters ? (
              <>
                <SessionFunnel steps={funnelSteps} />
                {showAllMetrics && (
                  <>
                    {/* Key Metrics đủ 18 chỉ số + AOV, cùng hàm/thứ tự với mọi report (lib/report/keyMetrics.ts). */}
                    <div className={KV_GRID}>
                      {prof.metrics.defs.map((d) => <KV key={d.key} label={d.label} value={prof.metrics.fmt(d, prof.metrics.value(metricTotals, d.key))} />)}
                    </div>
                    <p className="text-xs font-bold text-[var(--text-muted)] mt-3">Số khác</p>
                    <div className={KV_GRID}>
                      {/* Shopee chỉ có Comments ở mức ca (file Live List); SKU orders/followers/shares/likes/PCU/Show GPM là số TikTok. */}
                      {prof.showsTikTokCounters && <KV label="SKU orders" value={fmtInt(counters.skuOrders)} />}
                      {prof.showsTikTokCounters && <KV label="New followers" value={fmtInt(counters.newFollowers)} />}
                      <KV label="Comments" value={fmtInt(counters.comments)} />
                      {prof.showsTikTokCounters && <KV label="Shares" value={fmtInt(counters.shares)} />}
                      {prof.showsTikTokCounters && <KV label="Likes" value={fmtInt(counters.likes)} />}
                      {prof.showsTikTokCounters && <KV label="PCU" value={fmtInt(s.peakViewers)} />}
                      {prof.showsTikTokCounters && ratios && (
                        <>
                          <KV label="SKU order rate" value={fmtPct(ratios.skuOrderRate)} />
                          <KV label="Show GPM" value={fmtVndShort(ratios.showGpm)} />
                        </>
                      )}
                    </div>
                    <p className="text-2xs text-[var(--text-faint)]">Tỷ lệ tính lại từ số đã tách theo ca<InfoDot label="Vì sao không lấy cột của file">Cột tỷ lệ trong file là số luỹ kế của cả phiên, không phải của riêng ca này.</InfoDot></p>
                  </>
                )}
                <button type="button" onClick={() => setShowAllMetrics((v) => !v)} className="text-xs font-bold text-[var(--accent-text)] hover:underline">
                  {showAllMetrics ? "Thu gọn" : `Xem đủ ${prof.metrics.defs.length} chỉ số`}
                </button>
              </>
            ) : s.actualGmv || s.totalOrders || s.totalViews ? (
              <>
                <div className={KV_GRID}>
                  <KV label="Orders" value={fmtInt(s.totalOrders)} />
                  <KV label={prof.viewsLabel} value={fmtInt(s.totalViews)} />
                  {prof.showsTikTokCounters && <KV label="PCU" value={fmtInt(s.peakViewers)} />}
                </div>
                <p className="text-2xs text-amber-300">Số tự khai — chưa có file nên chưa có phễu.</p>
              </>
            ) : null}
          </section> : null}

          {/* Hàng thao tác: việc chính là một nút; việc ít dùng (huỷ / loại khỏi báo cáo / xoá) vào ⋯. */}
          {((canHandover && handoverDone && !editingHandover) || moreItems.length > 0) && (
            <div className="flex gap-2">
              {canHandover && handoverDone && !editingHandover && (
                <button onClick={() => setEditingHandover(true)} className="flex-1 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text)] font-bold text-sm">
                  Sửa giao ca
                </button>
              )}
              <MoreMenu items={moreItems} className={canHandover && handoverDone && !editingHandover ? "" : "ml-auto"} />
            </div>
          )}

          {swapOpen && viewer.myTalentId && (iHoldPart ? (
            <ShiftSwapPanel session={s} allSessions={allSessions} myTalentId={viewer.myTalentId} />
          ) : viewer.role === "talent" ? (
            <SwapTheirShiftEntry session={s} allSessions={allSessions} myTalentId={viewer.myTalentId} />
          ) : null)}

          {canDropout && (
            <div className="pt-3 border-t border-[var(--border)]">
              {dropoutSent ? (
                <p className="text-2xs text-emerald-300 flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-px" />
                  Đã báo cho vận hành. <b>Lịch chưa đổi</b> — chờ OPS xác nhận người thay, và theo dõi thông báo ở chuông.
                </p>
              ) : !dropoutOpen ? (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setDropoutOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-9 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15 text-xs font-bold text-amber-300 transition-colors"
                  >
                    <Hand className="w-3.5 h-3.5" /> Báo bận khẩn cấp (nhờ OPS thay)
                  </button>
                  <p className="text-2xs text-[var(--text-faint)]">Nếu đã có người nhận thay, ưu tiên dùng "Nhường hoặc đổi ca này" ở trên.</p>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-800 bg-amber-950/40 p-3 space-y-2">
                  <p className="text-xs text-amber-200">
                    Gửi cho vận hành: bạn không đi được ca {fmtDate(s.date)} {s.startTime}–{s.endTime}. <b>Lịch KHÔNG tự đổi</b> —
                    OPS sẽ tìm người thay hoặc huỷ ca, và bạn nhận thông báo khi có kết quả. Báo càng sớm càng dễ thay.
                  </p>
                  <input value={dropoutReason} onChange={(e) => setDropoutReason(e.target.value)} placeholder="Lý do (vd: bị bệnh, trùng lịch học, việc gia đình)" className={inputCls} />
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button onClick={() => { setDropoutOpen(false); setDropoutReason(""); }} className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] text-[var(--text-muted)] font-bold text-2xs">Thôi</button>
                    <button onClick={doDropout} disabled={dropoutSending} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-bold text-2xs">
                      {dropoutSending ? "Đang gửi..." : "Gửi cho vận hành"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {((canCancel && cancelOpen) || (canExclude && !s.excludedFromReports && excludeOpen)) && (
            <div className="space-y-2">
              {canCancel && cancelOpen && (
                <div className="rounded-xl border border-amber-800 bg-amber-950/40 p-3 space-y-2">
                  <p className="text-xs text-amber-200">Huỷ ca {fmtDate(s.date)} {s.startTime}–{s.endTime}: ca về "Đã huỷ", host/trợ được báo nếu ca chưa diễn ra. Chọn tiếp ca chờ đăng ký đi đâu:</p>
                  <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Lý do (vd: brand đổi lịch, host bận không thay được)" className={inputCls} />
                  {/* Đ2 (0113): trước đây chỉ có một đường và nó luôn đóng luôn ca chờ đăng ký, mà
                      slot 'cancelled' thì KHÔNG có cách nào mở lại — ops mất cả lượt đăng ký cũ lẫn
                      liên kết với ca kế hoạch. Đặt lựa chọn ngay ở đây vì đây đúng là lúc ops biết
                      mình đang bỏ hẳn ca hay chỉ cần đổi người. */}
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button onClick={() => setCancelOpen(false)} className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] text-[var(--text-muted)] font-bold text-2xs">Không</button>
                    <button onClick={() => doCancel(false)} disabled={cancelling} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-bold text-2xs" title="Ca chờ đăng ký cũng đóng luôn — không live khung này nữa">
                      {cancelling ? "Đang huỷ..." : "Huỷ hẳn ca"}
                    </button>
                    <button onClick={() => doCancel(true)} disabled={cancelling} className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold text-2xs" title="Ca chờ đăng ký về 'mở' — giữ nguyên lượt đăng ký cũ và liên kết với Kế Hoạch Tháng">
                      {cancelling ? "Đang huỷ..." : "Huỷ ca, mở lại tìm người khác"}
                    </button>
                  </div>
                </div>
              )}
              {/* Đ10 (0114): ca đã có số KHÔNG huỷ/xoá được — chủ ý, số đã ghi là bằng chứng. Nhưng
                  trước 0114 hệ quả là ca nhập nhầm brand / ca test kẹt vĩnh viễn trong mọi tổng hợp,
                  gỡ được bằng đúng một cách: SQL tay. Đây là đường thứ ba: giữ dòng, bỏ khỏi sổ. */}
              {canExclude && !s.excludedFromReports && excludeOpen && (
                <div className="rounded-xl border border-violet-800 bg-violet-950/40 p-3 space-y-2">
                  <p className="text-xs text-violet-200">
                    Ca {fmtDate(s.date)} {s.startTime}–{s.endTime} sẽ <b>không được tính vào bất kỳ con số nào</b> nữa, và brand
                    không còn thấy ca. Ca và số liệu vẫn được giữ ở đây làm lịch sử, có thể đưa trở lại báo cáo bất cứ lúc nào.
                  </p>
                  <input value={excludeReason} onChange={(e) => setExcludeReason(e.target.value)} placeholder="Lý do (bắt buộc — vd: nhập nhầm brand, ca test, trùng room với ca 12/09)" className={inputCls} />
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button onClick={() => { setExcludeOpen(false); setExcludeReason(""); }} className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] text-[var(--text-muted)] font-bold text-2xs">Không</button>
                    <button onClick={() => doExclude(true)} disabled={excluding || excludeReason.trim() === ""} className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold text-2xs">
                      {excluding ? "Đang loại..." : "Loại khỏi báo cáo"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Chi tiết (08/11): room/phiên, nguồn số, giờ nhập, lịch sử — để tra, không phải đọc mỗi lần mở ca. Audit log đầy đủ ở Nhật ký hệ thống. */}
          {!isBrandView && (
            <details className="text-xs text-[var(--text-muted)] border-t border-[var(--border)] pt-3">
              <summary className="cursor-pointer font-bold select-none">Chi tiết</summary>
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <DataSourceBadge dataSource={s.dataSource} platform={s.platform} />
                  {/* RPC snapshot (0078) cũng ghi reconciled_at — chỉ gọi là "đối soát" khi nguồn số thật sự là tiktok_reconciled. */}
                  {s.reconciledAt && dataSourceTier(s) === "reconciled" && <span className="text-2xs text-[var(--text-faint)]">đối soát {new Date(s.reconciledAt).toLocaleDateString("vi-VN")}</span>}
                </div>
                {(s.liveRoomIds?.length ?? 0) > 0 && <p className="font-mono break-all">{prof.liveRefNoun[0].toUpperCase() + prof.liveRefNoun.slice(1)}: {s.liveRoomIds!.join(", ")}</p>}
                {linkedLabel.length > 0 && (
                  <p className="flex items-start gap-1"><Link2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /><span>Ca nối, chung room với: {linkedLabel.join("; ")}</span></p>
                )}
                {s.report && !s.report.handoverAt && (s.report.dashboardLink1 || s.report.dashboardLink2) && (
                  <div className="flex flex-wrap gap-2 text-2xs">
                    {s.report.dashboardLink1 && <a href={s.report.dashboardLink1} target="_blank" rel="noreferrer" className="text-[var(--accent-text)] underline">Dashboard 1</a>}
                    {s.report.dashboardLink2 && <a href={s.report.dashboardLink2} target="_blank" rel="noreferrer" className="text-[var(--accent-text)] underline">Dashboard 2</a>}
                  </div>
                )}
                {historyEvents.length > 0 && (
                  <ul className="space-y-1">
                    {historyEvents.map((e, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="font-mono text-[var(--text-faint)] shrink-0">{fmtAt(e.at)}</span>
                        <span>{e.label}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          )}
        </div>
      </aside>
    </>
  );
};



// Bố cục 19/10: chỉ số nằm trong MỘT khung (`KV_GRID`), mỗi chỉ số chỉ là nhãn + số — trước 27 hộp bo góc cách nhau
// (19 chỉ số + 8 "Số khác"), cửa sổ ca lốm đốm khung.
const KV_GRID = "grid grid-cols-3 gap-x-4 gap-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-base)] p-3";
const KV: React.FC<{ label: string; value: string; muted?: boolean; accent?: boolean }> = ({ label, value, muted, accent }) => (
  <div className="min-w-0">
    <p className="text-2xs text-[var(--text-faint)]" title={metricHint(label)}>{label}</p>
    <p className={`text-xs font-bold ${accent ? "text-[var(--success)]" : muted ? "text-[var(--text-faint)] font-normal italic" : "text-[var(--text)]"}`}>{value}</p>
  </div>
);

// ---------------- Cửa sổ ca gọn (08/11, user duyệt demo) ----------------

type StepState = "done" | "now" | "todo";

/** Dải trạng thái ca: Live → Giao ca → Đối soát. Đối soát là việc OPS ⇒ chưa xong thì xám, không báo vàng cho trợ. */
const SessionSteps: React.FC<{ live: StepState; handoverDone: boolean; handoverAt?: string; reconciled: boolean }> = ({ live, handoverDone, handoverAt, reconciled }) => {
  const hand: StepState = handoverDone ? "done" : live === "done" ? "now" : "todo";
  const rec: StepState = reconciled ? "done" : "todo";
  const at = handoverAt ? new Date(handoverAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "";
  const steps: { state: StepState; label: string; sub?: string }[] = [
    { state: live, label: live === "now" ? "Đang live" : "Live" },
    { state: hand, label: "Giao ca", sub: handoverDone ? at : hand === "now" ? "đến lượt" : undefined },
    { state: rec, label: "Đối soát", sub: reconciled ? undefined : "OPS" }
  ];
  return (
    <ol className="flex items-center text-2xs font-bold" aria-label="Trạng thái ca">
      {steps.map((st, i) => (
        <React.Fragment key={st.label}>
          {i > 0 && <li aria-hidden className={`flex-1 h-0.5 mx-1.5 min-w-3 ${steps[i - 1].state === "done" ? "bg-[var(--success)]" : "bg-[var(--border)]"}`} />}
          <li className={`flex items-center gap-1.5 whitespace-nowrap ${st.state === "todo" ? "text-[var(--text-faint)]" : "text-[var(--text)]"}`}>
            <span
              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center text-2xs font-black ${
                st.state === "done" ? "bg-[var(--success)] border-[var(--success)] text-white" : st.state === "now" ? "seg-on" : "border-[var(--border)]"
              }`}
            >
              {st.state === "done" ? "✓" : i + 1}
            </span>
            <span>{st.label}</span>
            {st.sub && <span className="font-normal text-[var(--text-muted)] tabular-nums">{st.sub}</span>}
          </li>
        </React.Fragment>
      ))}
    </ol>
  );
};

interface FunnelStep { label: string; value: number; rateLabel?: string; rate?: number }

// Phễu LIVE của ca theo sàn — cùng các bước với phễu kênh ở Dashboard (profiles.liveFunnel). Tỷ lệ = bước này ÷ bước trước:
// TikTok Views ÷ LIVE impressions = ERR, Product clicks ÷ Views = LIVE CTR, Orders ÷ Product clicks = CTOR.
const FUNNEL_KEYS: Record<string, { key: string; rate?: string }[]> = {
  TikTok: [{ key: "impressions" }, { key: "views", rate: METRIC.err }, { key: "productClicks", rate: METRIC.liveCtr }, { key: "orders", rate: METRIC.ctor }],
  Shopee: [{ key: "viewers" }, { key: "atc" }, { key: "orders" }]
};

function buildFunnel(prof: PlatformProfile, totals: Parameters<PlatformProfile["metrics"]["value"]>[0]): FunnelStep[] {
  const out: FunnelStep[] = [];
  for (const f of FUNNEL_KEYS[prof.id] ?? []) {
    const def = prof.metrics.defs.find((d) => d.key === f.key);
    const v = prof.metrics.value(totals, f.key);
    if (!def || v == null || !Number.isFinite(v)) continue;
    const prev = out[out.length - 1];
    out.push({ label: def.label, value: v, rateLabel: prev ? f.rate : undefined, rate: prev && prev.value > 0 ? (v / prev.value) * 100 : undefined });
  }
  return out.length >= 2 ? out : [];
}

const SessionFunnel: React.FC<{ steps: FunnelStep[] }> = ({ steps }) => {
  if (steps.length === 0) return null;
  // Bước đầu lớn gấp nghìn lần bước cuối ⇒ độ dài thanh theo thang log để bước cuối vẫn thấy.
  const top = Math.log10(steps[0].value + 1) || 1;
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 tabular-nums">
      {steps.map((st) => (
        <React.Fragment key={st.label}>
          <span className="text-sm font-black text-[var(--text)] text-right">{fmtInt(st.value)}</span>
          <span className="min-w-0">
            <span className="block text-2xs text-[var(--text-muted)] truncate" title={metricHint(st.label)}>{st.label}</span>
            <span className="block h-1.5 rounded-full bg-[var(--accent)]/60" style={{ width: `${Math.max(6, (Math.log10(st.value + 1) / top) * 100)}%` }} />
          </span>
          <span className="text-2xs text-[var(--text-muted)] text-right" title={st.rateLabel ? metricHint(st.rateLabel) : undefined}>
            {st.rate != null ? <>{st.rateLabel ? `${st.rateLabel} ` : ""}<b className="text-[var(--text)]">{fmtPct(st.rate)}</b></> : ""}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
};

