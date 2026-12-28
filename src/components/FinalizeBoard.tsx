import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, ClipboardCheck, Loader2, Pencil, RotateCcw, Upload } from "lucide-react";
import type { Brand, BrandMonthlyReport, LiveSession, Talent } from "../types";
import { applyReconciliation, fetchReconWrites, fetchReconciliationBatches, setReconGmvOverride, undoReconWrite, type ReconShare, type ReconWrite, type ReconciliationBatch } from "../lib/db/liveReconciliation";
import { HOLD_TEXT, isOlderFile, loadBatchView, readFinalizeFile, saveFinalizeFile, writeFinalizeFile, type BatchView, type FinalizeResult, type ReadFile } from "../lib/reconciliation/finalizeFile";
import { blocksWrite, channelKey, channelMonths, FINAL_AGE_DAYS, fileOnlyChannels, type AskLine, type ChannelMonth, type ShiftTotal } from "../lib/reconciliation/finalize";
import { sessionMinutes } from "../lib/staffSegments";
import { preloadSpreadsheetReader } from "../lib/dataraw/parseDataRawExcel";
import { isSessionMonthClosed } from "../lib/closedMonth";
import { errorMessage } from "../lib/errorMessage";
import { fmtDateVn, fmtNum, fmtVndFull, fmtVndShort } from "../lib/format";
import { platformText } from "../lib/metricGlossary";
import { platformsWithValue, sumByPlatform } from "../lib/platforms/perf";
import { platformOf, type ReportPlatform } from "../lib/reportPlatform";
import { useConfirm } from "../hooks/useConfirm";
import { BackfillFromRooms } from "./brand-workspace/BackfillFromRooms";
import { GmvEditor } from "./GmvEditor";
import { InfoDot } from "./common/InfoDot";
import { MonthPicker, monthPickerLabel } from "./common/MonthPicker";
import { PageHeader } from "./common/PageHeader";
import { PlatformChip } from "./common/PlatformChip";

// Chốt số ca (27/12): một bảng cho mọi kênh. Thả file, app nhận kênh theo mã phiên, lưu Dữ Liệu Gốc rồi tự ghi vào ca; người chỉ xem vài
// chỗ lệch (lib/reconciliation/finalize.ts). Thay màn Đối soát nằm trong Dữ Liệu Gốc của từng brand: đo 27/12, 28/33 lần đối soát được ghi
// trong 2 phút sau khi tải dù màn báo còn việc phải quyết. Cách chia số giữa các ca vẫn ở DB (private.recon_shares), không đổi.

/** Mở bảng ở đúng kênh, đúng tháng (đi từ Việc cần làm hoặc Dữ Liệu Gốc). */
export interface FinalizeFocus {
  brandId: string;
  platform: ReportPlatform;
  month?: string;
  /** Mở sẵn khối nhập bổ sung ca (việc "gán host cho ca nhập từ file"). */
  backfill?: boolean;
}

interface Props {
  focus?: FinalizeFocus | null;
  talents: Talent[];
  brands: Brand[];
  /** Mọi ca, chưa lọc theo kênh. */
  sessions: LiveSession[];
  monthlyReports: Map<string, BrandMonthlyReport>;
  today: string;
  onSessionsChanged: () => Promise<void>;
}

type FileJob = {
  id: number;
  name: string;
  state: "busy" | "ask" | "older" | "done" | "error";
  read?: ReadFile;
  brandId?: string;
  result?: FinalizeResult;
  error?: string;
};

const METHOD_TEXT: Record<ReconShare["method"], string> = {
  whole: "trọn phiên",
  snapshot: "theo file giao ca",
  time: "ước tính theo giờ",
  manual: "nhập tay"
};

const monthRange = (m: string): [string, string] => {
  const [y, mm] = m.split("-").map(Number);
  return [`${m}-01`, `${m}-${String(new Date(y, mm, 0).getDate()).padStart(2, "0")}`];
};
const overlapDays = (b: ReconciliationBatch, from: string, to: string) => {
  const a = b.periodStart! > from ? b.periodStart! : from;
  const z = b.periodEnd! < to ? b.periodEnd! : to;
  return (Date.parse(z) - Date.parse(a)) / 86_400_000;
};
/** Mỗi kênh một lần tải cho tháng: lần phủ nhiều ngày của tháng nhất, bằng nhau thì lần mới nhất (danh sách đã mới trước cũ sau). */
function newestPerChannel(batches: ReconciliationBatch[], from: string, to: string): Map<string, ReconciliationBatch> {
  const out = new Map<string, ReconciliationBatch>();
  for (const b of batches) {
    const k = channelKey(b.brandId!, b.platform);
    const cur = out.get(k);
    if (!cur || overlapDays(b, from, to) > overlapDays(cur, from, to)) out.set(k, b);
  }
  return out;
}
const signed = (after: number, before: number) => {
  const pct = before > 0 ? ((after - before) / before) * 100 : 0;
  return `${pct >= 0 ? "+" : "−"}${fmtNum(Math.abs(pct))}%`;
};
/** Lệch dưới 0,05% thì in ra cũng là "+0%". */
const sameGmv = (after: number, before: number) => Math.abs(after - before) < before * 0.0005 || after === before;
/** "21/12 15:10" giờ Việt Nam. */
const dayTime = (iso: string) => {
  const vn = new Date(Date.parse(iso) + 7 * 3_600_000).toISOString();
  return `${fmtDateVn(vn, false)} ${vn.slice(11, 16)}`;
};

export function FinalizeBoard({ focus, talents, brands, sessions, monthlyReports, today, onSessionsChanged }: Props) {
  const confirm = useConfirm();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(focus?.month && focus.month <= thisMonth ? focus.month : thisMonth);
  const [jobs, setJobs] = useState<FileJob[]>([]);
  const [dragging, setDragging] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(focus ? channelKey(focus.brandId, focus.platform) : null);
  const [views, setViews] = useState<Map<string, BatchView> | null>(null);
  const [writes, setWrites] = useState<ReconWrite[] | null>([]);
  const [working, setBusy] = useState(false);
  // Đang đọc lại sau khi ghi: giữ bảng cũ trên màn nhưng khoá nút, kẻo bấm theo số cũ.
  const [loading, setLoading] = useState(true);
  const busy = working || loading;
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const nextId = useRef(1);
  const [from, to] = monthRange(month);
  const [nowMs] = useState(() => Date.now());

  // Đường đọc và ghi dùng danh sách ca MỚI NHẤT mà không nạp lại bảng mỗi khi mảng ca đổi tham chiếu.
  const sessionsRef = useRef(sessions);
  useEffect(() => { sessionsRef.current = sessions; }, [sessions]);
  useEffect(() => { preloadSpreadsheetReader(); }, []);

  const channels = useMemo(() => {
    const own = channelMonths(sessions, month, nowMs, (s) => isSessionMonthClosed(monthlyReports, s));
    const files = [...(views?.values() ?? [])].map((v) => ({ brandId: v.batch.brandId!, platform: v.batch.platform }));
    return [...own, ...fileOnlyChannels(own, files, month, (id) => brands.find((b) => b.id === id)?.name ?? "")];
  }, [sessions, month, nowMs, monthlyReports, views, brands]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    (async () => {
      const [batches, log] = await Promise.all([fetchReconciliationBatches(from, to), fetchReconWrites(from, to)]);
      const picked = [...newestPerChannel(batches, from, to)];
      const loaded = await Promise.all(picked.map(async ([k, b]) => [k, await loadBatchView(b, sessionsRef.current, platformText("GMV", b.platform))] as const));
      if (!alive) return;
      setWrites(log);
      setViews(new Map(loaded));
    })().catch((e) => { if (alive) { setError(errorMessage(e)); setViews(new Map()); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [from, to, reload]);

  const due = channels.reduce((s, c) => s + c.counts.due, 0);
  // GMV hai sàn không cộng chung (luật cứng 07/10): mỗi sàn một số.
  const dueGmv = sumByPlatform(channels, (c) => c.dueGmv);
  const dueText = platformsWithValue(dueGmv).map((p) => `${p} ${fmtVndShort(dueGmv[p])}`).join(", ");
  const total = channels.reduce((s, c) => s + c.total, 0);
  const final = channels.reduce((s, c) => s + c.counts.final, 0);

  const patch = (id: number, p: Partial<FileJob>) => setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...p } : j)));

  const monthRef = useRef(month);
  const showMonth = useCallback((m: string) => {
    if (m === monthRef.current) return;
    monthRef.current = m;
    setViews(null);
    setMonth(m);
  }, []);

  const store = useCallback(async (job: number, read: ReadFile, brandId: string, acceptOlder = false) => {
    patch(job, { state: "busy", brandId, read });
    try {
      if (!acceptOlder && (await isOlderFile(brandId, read.platform, read.parsed))) {
        patch(job, { state: "older" });
        return false;
      }
      await saveFinalizeFile(brandId, read.platform, read.fileName, read.parsed);
      const result = await writeFinalizeFile(brandId, read.platform, read.fileName, read.parsed, sessionsRef.current, acceptOlder);
      patch(job, { state: "done", result });
      // Bị giữ lại thì mở đúng dòng của kênh, kể cả khi file là của tháng khác tháng đang xem.
      if (result.hold) {
        const fileMonth = read.parsed.periodStart?.slice(0, 7);
        if (fileMonth) showMonth(fileMonth);
        setOpenKey(channelKey(brandId, read.platform));
      }
      return true;
    } catch (e) {
      patch(job, { state: "error", error: errorMessage(e) });
      return false;
    }
  }, [showMonth]);

  async function refresh() {
    await onSessionsChanged();
    setReload((n) => n + 1);
  }

  // Lần lượt từng file: hai file của cùng một kênh ghi song song sẽ giành nhau.
  async function addFiles(files: File[]) {
    if (files.length === 0 || working) return;
    const batch = files.map((f) => ({ file: f, id: nextId.current++ }));
    setJobs((prev) => [...batch.map((b): FileJob => ({ id: b.id, name: b.file.name, state: "busy" })), ...prev]);
    setBusy(true);
    setNote(null);
    let wrote = false;
    for (const b of batch) {
      try {
        const read = await readFinalizeFile(b.file);
        if (!read.brandId) { patch(b.id, { state: "ask", read }); continue; }
        if (await store(b.id, read, read.brandId)) wrote = true;
      } catch (e) {
        patch(b.id, { state: "error", error: errorMessage(e, "Không đọc được file.") });
      }
    }
    try {
      if (wrote) await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function run(fn: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const msg = await fn();
      if (msg) { await refresh(); setNote(msg); }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const undo = (w: ReconWrite) => run(async () => {
    if (!(await confirm(`Trả ${w.sessionCount} ca về số trước lần ghi ${dayTime(w.writtenAt)}?\n\n• Tổng từ ${fmtVndFull(w.gmvAfter)} về ${fmtVndFull(w.gmvBefore)}.\n• File vẫn ở Dữ Liệu Gốc, muốn ghi lại thì bấm Ghi vào ca.`, { confirmLabel: "Khôi phục số trước đó" }))) return null;
    const n = await undoReconWrite(w.id);
    return n === w.sessionCount ? `Đã trả ${n} ca về số trước đó.` : `Đã trả ${n}/${w.sessionCount} ca. Ca còn lại đã có lần ghi mới hơn nên giữ nguyên.`;
  });

  const write = (v: BatchView) => run(async () => {
    if (writes === null && !(await confirm("Ghi số file sàn vào ca? Hệ thống chưa lưu được số cũ nên không trả về được."))) return null;
    return `Đã ghi ${await applyReconciliation(v.batch.id)} ca.`;
  });

  const typeGmv = (v: BatchView, sessionId: string, gmv: number | null) => run(async () => {
    const mine = v.shares.filter((s) => s.sessionId === sessionId);
    const cell = editableShare(v, sessionId);
    if (!cell) throw new Error("Ca này nhận trọn phiên nên không cần nhập số.");
    // Số gõ là GMV của CẢ CA; ô lưu trong DB là phần của một phiên ⇒ trừ phần ca đã nhận từ phiên khác.
    const other = mine.filter((s) => s !== cell).reduce((s, x) => s + x.gmv, 0);
    if (gmv != null && gmv < other) throw new Error(`Ca này đã nhận ${fmtVndFull(other)} từ phiên khác, số nhập phải lớn hơn.`);
    await setReconGmvOverride(cell.rowId, sessionId, gmv == null ? null : gmv - other);
    const n = await applyReconciliation(v.batch.id);
    return gmv == null ? `Đã bỏ số nhập tay và ghi lại ${n} ca.` : `Đã lưu số của ca và ghi lại ${n} ca.`;
  });

  const nameOf = (id?: string) => brands.find((b) => b.id === id)?.name ?? "";

  return (
    <div className="space-y-4">
      <PageHeader
        icon={ClipboardCheck}
        title="Chốt số ca"
        description={<>Thả file Creator-Live-Performance (TikTok) hoặc Live List (Shopee) của mọi kênh. App nhận kênh theo mã phiên live, lưu vào Dữ Liệu Gốc rồi ghi số vào ca. Mỗi tuần tải một lần là đủ: sau {FINAL_AGE_DAYS} ngày số của một phiên gần như không đổi.</>}
        actions={<MonthPicker value={month} onChange={(m) => { showMonth(m); setOpenKey(null); setNote(null); }} max={thisMonth} />}
      />

      <label
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles([...e.dataTransfer.files]); }}
        className={`block border-2 border-dashed rounded-2xl p-5 text-center cursor-pointer transition-colors focus-within:border-[var(--accent)] ${dragging ? "border-[var(--accent)] bg-[var(--surface-hover)]" : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]"}`}
      >
        <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--text)]"><Upload className="w-4 h-4" /> Thả file của mọi kênh vào đây, nhiều file một lần</span>
        <input
          type="file"
          multiple
          accept=".xlsx,.xls,.csv"
          className="sr-only"
          aria-label="Chọn file số liệu theo ca"
          disabled={working}
          onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void addFiles(f); }}
        />
      </label>

      {jobs.length > 0 && (
        <ul className="space-y-2" aria-live="polite">
          {jobs.map((j) => (
            <FileRow key={j.id} job={j} brandName={nameOf(j.brandId)} brands={brands} busy={busy} onPick={(brandId) => run(async () => ((await store(j.id, j.read!, brandId, j.state === "older")) ? `Đã nhận file của ${nameOf(brandId)}.` : null))} />
          ))}
        </ul>
      )}

      {error && <p className="text-xs text-rose-400 flex items-start gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> {error}</p>}
      {note && <p className="text-xs text-emerald-400 flex items-start gap-1.5" aria-live="polite"><CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-px" /> {note}</p>}

      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4">
        <p className="text-sm font-black text-[var(--text)]">
          {total === 0 ? `${monthPickerLabel(month)} chưa có ca nào đã live.`
            : due > 0 ? `${due} ca quá ${FINAL_AGE_DAYS} ngày chưa chốt${dueText ? `: ${dueText}` : ""}.`
            : final === total ? `${final}/${total} ca đã chốt.`
            : `${final}/${total} ca đã chốt, số còn lại chưa tới hạn.`}
          {total > 0 && <InfoDot label="Đã chốt là gì">Đã chốt: số lấy từ file sàn tải sau khi ca kết thúc từ {FINAL_AGE_DAYS} ngày, hoặc tháng đã phát hành report. Còn tăng: đã có số file sàn nhưng ca còn mới, đơn vẫn về thêm.</InfoDot>}
        </p>
        <ul className="mt-2">
          {channels.map((c) => {
            const v = views?.get(c.key);
            return (
              <ChannelRow
                key={c.key}
                c={c}
                view={v}
                loading={views === null}
                write={writes?.find((w) => w.brandId === c.brandId && w.platform === c.platform)}
                open={openKey === c.key}
                busy={busy}
                sessions={sessions}
                talents={talents}
                backfillOpen={!!focus?.backfill && c.key === channelKey(focus.brandId, focus.platform)}
                onSessionsChanged={refresh}
                onToggle={() => setOpenKey(openKey === c.key ? null : c.key)}
                onUndo={undo}
                onWrite={write}
                onType={typeGmv}
              />
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function liveOverPlan(t: ShiftTotal | undefined, s: LiveSession | undefined): string {
  if (!t || !s || t.liveMin <= 0) return "";
  const h = (min: number) => `${Math.floor(Math.round(min) / 60)}h${String(Math.round(min) % 60).padStart(2, "0")}`;
  return `${h(t.liveMin)} / ${h(sessionMinutes(s))}`;
}

/** Ô chia sửa được của ca: phiên vắt nhiều ca, lấy phần lớn nhất. */
function editableShare(v: BatchView, sessionId: string): ReconShare | undefined {
  const perRow = new Map<string, number>();
  for (const s of v.shares) perRow.set(s.rowId, (perRow.get(s.rowId) ?? 0) + 1);
  return v.shares.filter((s) => s.sessionId === sessionId && (perRow.get(s.rowId) ?? 0) > 1).sort((a, b) => Number(b.method === "manual") - Number(a.method === "manual") || b.gmv - a.gmv)[0];
}

function FileRow({ job, brandName, brands, busy, onPick }: { job: FileJob; brandName: string; brands: Brand[]; busy: boolean; onPick: (brandId: string) => void }) {
  const [pick, setPick] = useState("");
  const r = job.result;
  return (
    <li className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="font-bold text-[var(--text)] truncate max-w-full sm:max-w-sm">{job.name}</span>
      {brandName && <span className="text-[var(--text-muted)]">{brandName} {job.read?.platform}</span>}
      {job.state === "busy" && <span className="text-[var(--text-muted)] inline-flex items-center gap-1"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang đọc và ghi</span>}
      {job.state === "error" && <span className="text-rose-400">{job.error}</span>}
      {job.state === "done" && r && (r.hold
        ? <span className="text-amber-300">{HOLD_TEXT[r.hold]}</span>
        : <span className="text-emerald-400">Đã ghi {r.written} ca{r.gmvBefore != null && r.gmvAfter != null ? (sameGmv(r.gmvAfter, r.gmvBefore) ? ", số không đổi" : `, ${fmtVndShort(r.gmvBefore)} thành ${fmtVndShort(r.gmvAfter)} (${signed(r.gmvAfter, r.gmvBefore)})`) : ""}</span>)}
      {job.state === "older" && (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="text-amber-300">Chưa dùng: file này cũ hơn lần đã ghi, dùng sẽ làm giảm số liệu.</span>
          <button type="button" className="btn-task-ghost" disabled={busy} onClick={() => onPick(job.brandId!)}>Vẫn dùng file này</button>
        </span>
      )}
      {job.state === "ask" && (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="text-amber-300">File {job.read?.platform} này của kênh nào?</span>
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Kênh của file" className="bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-2 py-1 text-xs text-[var(--text)]">
            <option value="">Chọn brand</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button type="button" className="btn-task" disabled={!pick || busy} onClick={() => onPick(pick)}>Lưu và ghi</button>
        </span>
      )}
    </li>
  );
}

interface RowProps {
  c: ChannelMonth;
  view?: BatchView;
  loading: boolean;
  /** Lần ghi mới nhất chưa trả về của kênh: trả xong lần này thì lùi tiếp được lần trước. */
  write?: ReconWrite;
  open: boolean;
  busy: boolean;
  sessions: LiveSession[];
  talents: Talent[];
  backfillOpen: boolean;
  onSessionsChanged: () => Promise<void>;
  onToggle: () => void;
  onUndo: (w: ReconWrite) => void;
  onWrite: (v: BatchView) => void;
  onType: (v: BatchView, sessionId: string, gmv: number | null) => void;
}

function ChannelRow({ c, view, loading, write, open, busy, sessions, talents, backfillOpen, onSessionsChanged, onToggle, onUndo, onWrite, onType }: RowProps) {
  const own = useMemo(() => (open ? sessions.filter((s) => s.brandId === c.brandId && platformOf(s) === c.platform) : []), [open, sessions, c.brandId, c.platform]);
  const pending = !!view && !view.batch.appliedAt;
  // Đếm từng dòng phải xem, không đếm loại: mở ra thấy đúng bấy nhiêu dòng.
  const askCount = (view?.asks ?? []).reduce((n, a) => n + a.lines.length, 0);
  const label = c.closed ? "Đã phát hành report"
    : c.total === 0 ? "Có file, chưa có ca"
    : pending ? "Đã có file, bấm để ghi"
    : loading ? "Đang xem"
    // Chưa có file nào của tháng khác với đã có file nhưng tải lúc ca chưa đủ 7 ngày: việc phải làm khác nhau.
    : c.needsFile ? (view ? "Cần tải lại file" : `Chưa có file tháng ${Number(c.month.slice(5))}`)
    : askCount > 0 ? `${askCount} điểm cần kiểm tra`
    : "Ổn";
  const tone = c.closed || label === "Ổn" ? "text-emerald-400" : c.needsFile || pending || c.total === 0 ? "text-rose-400" : "text-amber-300";
  const parts = [
    c.counts.growing > 0 ? `${c.counts.growing} ca còn tăng` : "",
    c.counts.due > 0 ? `${c.counts.due} ca quá ${FINAL_AGE_DAYS} ngày` : "",
    c.counts.waiting > 0 ? `${c.counts.waiting} ca mới` : ""
  ].filter(Boolean);
  return (
    <li className="border-t border-[var(--border)]/60">
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full text-left grid grid-cols-2 md:grid-cols-[1.3fr_1fr_1.6fr_1.2fr_auto] gap-x-3 gap-y-1 items-center py-3 px-1 hover:bg-[var(--surface-hover)] rounded-lg">
        <span className="font-black text-sm text-[var(--text)] flex items-center gap-2 min-w-0"><span className="truncate">{c.brandName}</span> <PlatformChip platform={c.platform} /></span>
        <span className="text-right md:text-left">
          <span className="block font-black text-sm text-[var(--text)] tabular-nums">{fmtVndShort(c.gmv)}</span>
          {write && !pending && !sameGmv(write.gmvAfter, write.gmvBefore) && <span className="block text-2xs text-[var(--text-muted)]">{signed(write.gmvAfter, write.gmvBefore)} so với trước khi ghi</span>}
        </span>
        <span className="text-xs text-[var(--text)]">{c.counts.final}/{c.total} ca đã chốt{parts.length > 0 && <span className="block text-2xs text-[var(--text-muted)]">{parts.join(" · ")}</span>}</span>
        <span className={`text-xs font-bold text-right md:text-left ${tone}`}>{label}</span>
        <span className="hidden md:block text-[var(--text-faint)]">{open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</span>
      </button>
      {open && (
        <div className="bg-[var(--surface-base)] border border-[var(--border)] rounded-xl p-3 mb-3 space-y-3">
          {!view ? (
            <p className="text-xs text-[var(--text-muted)]">{loading ? "Đang tải." : "Tháng này chưa có file nào của kênh. Thả file vào khung phía trên."}</p>
          ) : (
            <ChannelDetail c={c} view={view} write={write} busy={busy} sessions={sessions} onUndo={onUndo} onWrite={onWrite} onType={onType} />
          )}
          {/* Phiên trong file mà app chưa có ca, hoặc ca nhập từ file chưa có host; khối tự ẩn khi không có. Khoá theo lần tải để file mới là đọc lại. */}
          {!loading && (
            <BackfillFromRooms
              key={`${c.month}|${view?.batch.id ?? ""}`}
              platform={c.platform}
              brandId={c.brandId}
              brandName={c.brandName}
              month={c.month}
              sessions={own}
              talents={talents}
              startOpen={backfillOpen}
              onSessionsChanged={onSessionsChanged}
            />
          )}
        </div>
      )}
    </li>
  );
}

function ChannelDetail({ c, view, write, busy, sessions, onUndo, onWrite, onType }: Omit<RowProps, "loading" | "open" | "onToggle" | "view" | "talents" | "backfillOpen" | "onSessionsChanged"> & { view: BatchView }) {
  const [editing, setEditing] = useState<string | null>(null);
  const byId = useMemo(() => new Map(sessions.filter((s) => s.brandId === c.brandId && platformOf(s) === c.platform).map((s) => [s.id, s])), [sessions, c.brandId, c.platform]);
  const { batch, rows, shares, asks, totals } = view;
  const totalOf = useMemo(() => new Map(totals.map((t) => [t.sessionId, t])), [totals]);
  const outside = rows.filter((r) => r.bucket === "unassigned");
  const blocked = blocksWrite(asks);
  const changed = asks.some((a) => a.kind === "split_changed");
  const shiftName = (id?: string) => {
    const s = id ? byId.get(id) : undefined;
    return s ? `${fmtDateVn(s.date, false)} ${s.startTime}–${s.endTime}` : "";
  };
  const perCa = useMemo(() => {
    const m = new Map<string, ReconShare[]>();
    for (const sh of shares) if (byId.has(sh.sessionId)) m.set(sh.sessionId, [...(m.get(sh.sessionId) ?? []), sh]);
    return [...m].sort((a, b) => { const x = byId.get(a[0])!, y = byId.get(b[0])!; return `${x.date}${x.startTime}`.localeCompare(`${y.date}${y.startTime}`); });
  }, [shares, byId]);

  const lineText = (l: AskLine) => {
    const row = l.rowId ? rows.find((r) => r.id === l.rowId) : undefined;
    const when = shiftName(l.sessionId) || (row?.startedAt ? dayTime(row.startedAt) : "");
    return <><b className="text-[var(--text)] whitespace-nowrap">{when}</b> {l.text}{row ? `, ${fmtVndShort(row.gmv)}` : ""}</>;
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--text-muted)]">
          File kỳ {fmtDateVn(batch.periodStart!, false)}–{fmtDateVn(batch.periodEnd!, false)}, {rows.length} phiên. {batch.appliedAt ? `Ghi lúc ${dayTime(batch.appliedAt)}.` : "Chưa ghi vào ca."}
        </p>
        {!c.closed && (
          <div className="flex flex-wrap gap-2">
            {(!batch.appliedAt || changed) && (
              <button type="button" className="btn-task" disabled={busy || blocked || perCa.length === 0} onClick={() => onWrite(view)}>{batch.appliedAt ? "Ghi lại" : "Ghi vào ca"}</button>
            )}
            {write && <button type="button" className="btn-task-ghost inline-flex items-center gap-1" disabled={busy} onClick={() => onUndo(write)}><RotateCcw className="w-3 h-3" /> Trả về số trước đó</button>}
          </div>
        )}
      </div>

      {asks.length === 0 && <p className="text-xs text-emerald-400">Không có chỗ nào lệch.</p>}
      {asks.map((a) => (
        <div key={a.kind} className={`border-l-2 pl-3 ${a.kind === "sum_mismatch" ? "border-l-rose-500" : "border-l-amber-500"}`}>
          <p className="text-xs font-black text-[var(--text)]">{a.title} · {a.lines.length}</p>
          <p className="text-2xs text-[var(--text-muted)]">{a.hint}</p>
          <ul className="mt-1 space-y-0.5 text-2xs text-[var(--text-muted)]">
            {a.lines.slice(0, 8).map((l, i) => <li key={i}>{lineText(l)}</li>)}
          </ul>
          {a.lines.length > 8 && <details className="text-2xs text-[var(--text-muted)]"><summary className="cursor-pointer underline">Xem {a.lines.length - 8} dòng nữa</summary><ul className="mt-1 space-y-0.5">{a.lines.slice(8).map((l, i) => <li key={i}>{lineText(l)}</li>)}</ul></details>}
        </div>
      ))}

      {outside.length > 0 && (
        <p className="text-2xs text-[var(--text-muted)]">{outside.length} phiên ngoài ca, {fmtVndShort(outside.reduce((s, r) => s + r.gmv, 0))}. Không tính cho ca nào.</p>
      )}

      {perCa.length > 0 && (
        <details open>
          <summary className="text-xs font-bold text-[var(--text)] cursor-pointer">Số từng ca · {perCa.length}</summary>
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-2xs min-w-[540px]">
              <thead>
                <tr className="text-left text-[var(--text-faint)]">
                  <th className="font-bold pb-1.5 pr-3">Ca</th>
                  <th className="font-bold pb-1.5 pr-3">Host</th>
                  <th className="font-bold pb-1.5 pr-3 text-right">Lúc giao ca</th>
                  <th className="font-bold pb-1.5 pr-3 text-right">Đang ghi</th>
                  <th className="font-bold pb-1.5 pr-3 text-right">Theo file</th>
                  <th className="font-bold pb-1.5 pr-3 text-right">Giờ live / ca</th>
                  <th className="font-bold pb-1.5">Cách chia</th>
                </tr>
              </thead>
              <tbody>
                {perCa.map(([id, list]) => {
                  const next = list.reduce((s, x) => s + x.gmv, 0);
                  const now = list[0].currentGmv;
                  const cell = c.closed ? undefined : editableShare(view, id);
                  const typed = list.some((x) => x.method === "manual");
                  const method = typed ? "manual" : list.some((x) => x.method === "time") ? "time" : list.some((x) => x.method === "snapshot") ? "snapshot" : "whole";
                  return (
                    <tr key={id} className="border-t border-[var(--border)]/60">
                      <td className="py-1.5 pr-3 font-bold text-[var(--text)] whitespace-nowrap">{shiftName(id)}</td>
                      <td className="py-1.5 pr-3 text-[var(--text-muted)] whitespace-nowrap">{byId.get(id)?.hostName}</td>
                      <td className="py-1.5 pr-3 text-right text-[var(--text-muted)] tabular-nums">{totalOf.get(id)?.handover ? fmtVndFull(totalOf.get(id)!.handover!) : ""}</td>
                      <td className="py-1.5 pr-3 text-right text-[var(--text-muted)] tabular-nums">{fmtVndFull(now)}</td>
                      <td className="py-1.5 pr-3 text-right font-bold text-[var(--text)] tabular-nums whitespace-nowrap">
                        {editing === id ? (
                          <GmvEditor initial={next} busy={busy} onSave={(v) => { setEditing(null); onType(view, id, v); }} onCancel={() => setEditing(null)} />
                        ) : cell ? (
                          <button type="button" disabled={busy} onClick={() => setEditing(id)} title={`Nhập ${platformText("GMV", c.platform)} đúng của ca này`} className="inline-flex items-center gap-1.5 min-h-6 hover:underline disabled:opacity-50">
                            {fmtVndFull(next)} <Pencil className="w-3 h-3 text-[var(--text-faint)]" />
                          </button>
                        ) : fmtVndFull(next)}
                      </td>
                      <td className="py-1.5 pr-3 text-right text-[var(--text-muted)] tabular-nums whitespace-nowrap">{liveOverPlan(totalOf.get(id), byId.get(id))}</td>
                      <td className={`py-1.5 whitespace-nowrap ${method === "time" ? "text-amber-300" : "text-[var(--text-muted)]"}`}>
                        {METHOD_TEXT[method]}
                        {typed && !c.closed && <button type="button" disabled={busy} onClick={() => onType(view, id, null)} className="ml-2 underline">bỏ số nhập</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}
