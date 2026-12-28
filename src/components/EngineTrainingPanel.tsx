import { platformText } from "../lib/metricGlossary";
import React, { useEffect, useMemo, useState } from "react";
import { Brand, BrandMonthPlanSlot, CalendarEventRow, LiveSession, PromoScheme, ShiftSlot } from "../types";
import { BrainCircuit, RotateCcw, Save, Sparkles } from "lucide-react";
import { DEFAULT_ENGINE_PARAMS, ENGINE_GROUP_LABEL, ENGINE_PARAM_META, EngineParamGroup, EngineParams } from "../lib/scheduling/engineParams";
import { buildHistory } from "../lib/scheduling/suggestEngine";
import { FRAME_BANDS } from "../lib/scheduling/frameEffects";
import { buildCalibration, evaluatePlan } from "../lib/scheduling/planEvaluation";
import { fetchBrandLockedPlanSlots, fetchCalendarEvents } from "../lib/db/monthPlans";
import { todayVn } from "../lib/performance/brandCommitment";
import { useDefaultBrand } from "../hooks/useDefaultBrand";
import { errorMessage } from "../lib/errorMessage";
import { AllocationTrainingCard } from "./AllocationTrainingCard";
import { ForecastTrainingCard } from "./ForecastTrainingCard";
import { Explain } from "./common/Explain";
import { LEGACY_PLATFORM, REPORT_PLATFORMS, platformOf, type ReportPlatform } from "../lib/reportPlatform";

import { fmtDateVn, fmtFixed, fmtVndShort } from "../lib/format";
import { InfoDot } from "./common/InfoDot";
// AI Training Center — mục "Engine Kế Hoạch Tháng". Engine là thuật toán thuần, không phải LLM: không
// có prompt để sửa, chỉ có tham số để vặn và kết quả học để nhìn. Hai nửa của panel đi cùng nhau: đổi
// tham số bên trái → nửa "engine đã học gì" tính lại ngay (chưa cần lưu), để admin thấy nút vặn ảnh
// hưởng thế nào trước khi bấm Lưu.

interface Props {
  brands: Brand[];
  sessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  promoSchemes: PromoScheme[];
  params: EngineParams;
  updatedAt: string | null;
  loading: boolean;
  error: string | null;
  onSave: (params: EngineParams) => Promise<void>;
}

const GROUPS: EngineParamGroup[] = ["history", "camp", "schedule", "target", "calibration", "host", "roster"];
const fmtM = (v: number) => fmtVndShort(Math.round(v));

export const EngineTrainingPanel: React.FC<Props> = ({ brands, sessions, shiftSlots, promoSchemes, params, updatedAt, loading, error, onSave }) => {
  const [draft, setDraft] = useState<EngineParams>(params);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [leftView, setLeftView] = useState<"forecast" | "alloc" | "learned" | "eval">("forecast");
  const [events, setEvents] = useState<CalendarEventRow[]>([]);
  const [lockedSlots, setLockedSlots] = useState<BrandMonthPlanSlot[]>([]);
  const today = todayVn();
  const [brandId, setBrandId] = useDefaultBrand(brands, sessions, today);

  // Tham số từ DB tới sau khi mount (hoặc lưu xong) → đồng bộ nháp nếu admin chưa sửa gì.
  useEffect(() => {
    if (!dirty) setDraft(params);
  }, [params, dirty]);
  useEffect(() => {
    fetchCalendarEvents().then(setEvents).catch(() => setEvents([]));
  }, []);
  useEffect(() => {
    if (!brandId) return;
    let alive = true;
    fetchBrandLockedPlanSlots(brandId).then((r) => alive && setLockedSlots(r)).catch(() => alive && setLockedSlots([]));
    return () => { alive = false; };
  }, [brandId]);

  const schemes = useMemo(() => promoSchemes.filter((sc) => sc.brandId === brandId).map((sc) => ({ start: sc.startDate, end: sc.endDate, label: sc.title })), [promoSchemes, brandId]);
  // Lịch sử engine là của MỘT kênh (buildHistory chặn ca lẫn hai sàn — 07/10): brand có cả TikTok và Shopee chọn sàn ở đầu thẻ.
  // Trước 10/10 thẻ truyền ca mọi sàn ⇒ chọn VERA/JOCKEY là cả trang AI Training Center sập ở bản dev (bản build chỉ ghi lỗi, số trộn hai sàn).
  const brandPlatforms = useMemo(() => REPORT_PLATFORMS.filter((p) => sessions.some((s) => s.brandId === brandId && platformOf(s) === p)), [sessions, brandId]);
  const [histPick, setHistPick] = useState<ReportPlatform | null>(null);
  const histPlatform: ReportPlatform = histPick && brandPlatforms.includes(histPick) ? histPick : brandPlatforms[0] ?? LEGACY_PLATFORM;
  const histSessions = useMemo(() => sessions.filter((s) => platformOf(s) === histPlatform), [sessions, histPlatform]);
  // Học lại với tham số ĐANG SỬA — đây là chỗ admin thấy nút vặn có tác dụng.
  const history = useMemo(() => (brandId ? buildHistory(histSessions, brandId, today, { events, schemes, params: draft }) : null), [histSessions, brandId, today, events, schemes, draft]);
  const evaluation = useMemo(() => {
    if (lockedSlots.length === 0) return null;
    const byMonth = new Map<string, BrandMonthPlanSlot[]>();
    for (const ps of lockedSlots) { const l = byMonth.get(ps.date.slice(0, 7)) ?? []; l.push(ps); byMonth.set(ps.date.slice(0, 7), l); }
    const evals = [...byMonth.entries()].map(([m, l]) => ({ month: m, ev: evaluatePlan(l, shiftSlots, sessions) }));
    const cal = buildCalibration(evals.map((e) => e.ev), draft);
    return { evals, cal };
  }, [lockedSlots, shiftSlots, sessions, draft]);

  const set = (key: keyof EngineParams, value: number | boolean) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setDirty(true);
  };
  const resetAll = () => { setDraft(DEFAULT_ENGINE_PARAMS); setDirty(true); };
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await onSave(draft);
      setDirty(false);
      setMsg("Đã lưu — gợi ý lần sau dùng tham số này.");
    } catch (e) {
      setMsg(`Không lưu được: ${errorMessage(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const changed = ENGINE_PARAM_META.filter((m) => draft[m.key] !== DEFAULT_ENGINE_PARAMS[m.key]).length;

  return (
    <div className="space-y-6">
      {/* Đầu mục không khung (bố cục 18/10 đợt 2) — trước là một thẻ tiêu đề nữa ngay dưới đầu trang, kèm 3 dòng giải thích. */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 border-t border-[var(--border)] pt-6">
        <div className="min-w-0">
          <h2 className="text-lg font-black text-[var(--text)] flex flex-wrap items-center gap-x-2">
            Engine Kế Hoạch Tháng
            <span className="text-xs font-semibold text-sky-400 inline-flex items-center gap-1"><Sparkles className="w-3.5 h-3.5" /> không phải LLM — thuật toán thuần</span>
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">Engine học từ ca đã đối soát rồi xếp ca theo tham số.</p>
          <Explain summary="Vì sao không có prompt để sửa" className="mt-0.5 max-w-2xl">
            <p>"Huấn luyện" = xem engine học được gì theo brand, chỉnh tham số, thấy kết quả đổi ngay, rồi lưu. Kết quả lặp lại được và giải thích được — cần thế khi chốt lịch cho host.</p>
          </Explain>
        </div>
        <div className="shrink-0 text-xs md:text-right">
          <b className="text-sky-300">{changed} tham số khác mặc định</b>
          <p className="text-2xs text-[var(--text-faint)]">{updatedAt ? `Lưu lần cuối ${new Date(updatedAt).toLocaleString("vi-VN")}` : "Đang dùng mặc định"}</p>
        </div>
      </div>

      {error && <div className="bg-rose-950/40 border border-rose-900 rounded-xl px-4 py-2.5 text-xs text-rose-200">{error}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        {/* Nửa trái: engine đã học gì */}
        <div className="xl:col-span-2 space-y-4">
          <div role="tablist" className="flex flex-wrap gap-1.5">
            {([["forecast", "Dự báo GMV"], ["alloc", "Chia target"], ["learned", "Engine đã học"], ["eval", "Kế hoạch và thực tế"]] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={leftView === k} onClick={() => setLeftView(k)} className={`min-h-6 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${leftView === k ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}>{label}</button>
            ))}
          </div>
          {leftView === "forecast" && brandId && <ForecastTrainingCard brandId={brandId} sessions={sessions} params={draft} today={today} schemes={schemes} />}
          {leftView === "alloc" && brandId && <AllocationTrainingCard brandId={brandId} sessions={sessions} params={draft} today={today} />}
          {leftView === "learned" && <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 data-section="Engine đã học" className="text-sm font-bold text-[var(--text)] flex items-center gap-1.5"><BrainCircuit className="w-4 h-4 text-[var(--accent-text)]" /> Engine đã học gì</h3>
              <div className="flex gap-1.5">
                <select value={brandId} onChange={(e) => setBrandId(e.target.value)} className="bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-2 py-1 text-xs font-bold text-[var(--text)]">
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                {brandPlatforms.length > 1 && (
                  <select value={histPlatform} onChange={(e) => setHistPick(e.target.value as ReportPlatform)} aria-label="Sàn" className="bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-2 py-1 text-xs font-bold text-[var(--text)]">
                    {brandPlatforms.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                )}
              </div>
            </div>
            {!history || history.sessions === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
            Brand chưa có ca đối soát nào — không có gì để học.
            <InfoDot label="Làm sao có ca đối soát">Thả file sàn vào Chốt số ca. Phiên chưa có ca thì mở dòng của kênh ở đó để nhập bổ sung.</InfoDot>
          </p>
            ) : (
              <div className="text-xs space-y-3">
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  <span className="text-[var(--text-muted)]" title={`Ca đã đối soát, có ${platformText("GMV", histPlatform)} > 0 và có giờ — ca ${platformText("GMV", histPlatform)} 0 không dùng để huấn luyện engine`}>Ca đối soát có {platformText("GMV", histPlatform)}</span><b className="text-[var(--text)] text-right">{history.sessions} · {history.months} tháng</b>
                  <span className="text-[var(--text-muted)]">Khoảng</span><b className="text-[var(--text)] text-right">{history.firstDate ? fmtDateVn(history.firstDate) : "—"} → {history.lastDate ? fmtDateVn(history.lastDate) : "—"}</b>
                  <span className="text-[var(--text-muted)]">{platformText("GMV/giờ", histPlatform)} trung bình brand</span><b className="text-[var(--text)] text-right">{fmtM(history.brandGmvPerHour)}</b>
                  <span className="text-[var(--text-muted)]">Đủ dữ liệu để tin cậy</span><b className={`text-right ${history.enough ? "text-emerald-400" : "text-amber-400"}`}>{history.enough ? "có" : `chưa (cần ≥ ${draft.minHistorySessions} ca, ${draft.minHistoryMonths} tháng)`}</b>
                </div>
                <div>
                  <p className="font-bold text-[var(--text-muted)] mb-1">Ngày Campaign</p>
                  {(["dday", "midmonth", "payday"] as const).map((b) => (
                    <div key={b} className="flex justify-between gap-2">
                      <span className="text-[var(--text)]">{{ dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day" }[b]}</span>
                      <span className="text-[var(--text)]">{platformText("GMV/giờ", histPlatform)} <b>×{fmtFixed(history.campMultipliers[b], 2)}</b> <span className="text-2xs text-[var(--text-faint)]">{history.campLearned[b] ? "học" : "mặc định"}</span>{history.campHoursLearned[b] ? <> · <b>{fmtFixed(history.campHoursPerDay[b], 1)}h</b>/ngày</> : ""}</span>
                    </div>
                  ))}
                  {history.ddayPosMultipliers.some((v) => Math.abs(v - 1) >= 0.005) && (
                    <div className="flex justify-between gap-2"><span className="text-[var(--text)]">D-2 / D-1 / ngày đôi</span><b className="text-[var(--text)]">{history.ddayPosMultipliers.map((v) => `×${fmtFixed(v, 2)}`).join(" / ")}</b></div>
                  )}
                  <div className="flex justify-between gap-2"><span className="text-[var(--text)]">Daily</span><span className="text-[var(--text)]">{history.campHoursLearned.daily ? <><b>{fmtFixed(history.campHoursPerDay.daily, 1)}h</b>/ngày</> : "—"}</span></div>
                  <div className="flex justify-between gap-2 mt-1"><span className="text-[var(--text)]">Ca thứ 2/3/4 trong ngày</span><b className="text-[var(--text)]">×{fmtFixed(history.diminishing[1], 2)} / ×{fmtFixed(history.diminishing[2], 2)} / ×{fmtFixed(history.diminishing[3], 2)}</b></div>
                </div>
                <div>
                  <p className="font-bold text-[var(--text-muted)] mb-1">Lễ / sự kiện / khuyến mãi</p>
                  {(["holiday", "mega_sale", "event"] as const).map((k) => (
                    <div key={k} className="flex justify-between gap-2"><span className="text-[var(--text)]">{{ holiday: "Ngày lễ", mega_sale: "Mega sale", event: "Sự kiện" }[k]}</span><b className="text-[var(--text)]">×{fmtFixed(history.eventMultipliers[k], 2)} <span className="text-2xs font-normal text-[var(--text-faint)]">{history.eventLearned[k] ? "học" : "chưa đủ ca"}</span></b></div>
                  ))}
                  <div className="flex justify-between gap-2"><span className="text-[var(--text)]">Ngày có khuyến mãi</span><b className="text-[var(--text)]">×{fmtFixed(history.schemeMultiplier, 2)} <span className="text-2xs font-normal text-[var(--text-faint)]">{history.schemeLearned ? "học" : "chưa đủ ca"}</span></b></div>
                </div>
                <div>
                  <p className="font-bold text-[var(--text-muted)] mb-1">Khung giờ của kênh (so cùng ngày)</p>
                  {(["daily", "camp"] as const).map((k) => {
                    const f = history.frameEffects?.[k];
                    if (!f) return null;
                    const status = !draft.frameByChannel ? "tắt" : !f.check ? "dùng · chưa đủ để kiểm" : `${f.on ? "dùng" : "không dùng"} · nghe theo ${f.check.gain >= 0 ? "+" : "−"}${fmtFixed(Math.abs(f.check.gain) * 100, 0)}%`;
                    const bands = FRAME_BANDS.map((b, i) => (f.n[i] >= 3 ? `${b.label} ×${fmtFixed(f.mult[i], 2)}` : "")).filter(Boolean);
                    return (
                      <div key={k} className="mb-1">
                        <div className="flex justify-between gap-2"><span className="text-[var(--text)]">{k === "daily" ? "Daily" : "Campaign"}</span><span className="text-2xs text-[var(--text-faint)]">{status}</span></div>
                        <div className="text-2xs text-[var(--text)]">{bands.join(" · ") || "—"}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>}

          {leftView === "eval" && <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-2">
            <h3 data-section="Kế hoạch và thực tế" className="text-sm font-bold text-[var(--text)]">Kế hoạch và thực tế (tự hiệu chỉnh)</h3>
            {!evaluation ? (
              <p className="text-xs text-[var(--text-muted)]">Brand chưa có kế hoạch tháng nào đã chốt → chưa có gì để so. Sau tháng đầu tiên chốt kế hoạch và đối soát, engine tự chỉnh {platformText("GMV/giờ", histPlatform)} từng ô theo sai số.</p>
            ) : (
              <div className="text-xs space-y-1.5">
                {evaluation.evals.map(({ month, ev }) => (
                  <div key={month} className="flex justify-between gap-2">
                    <span className="text-[var(--text)]">{month}</span>
                    {/* Mũi tên "dự báo → thực tế" phải so CÙNG tập ca có dự báo (`actualForecast`),
                        không phải tổng mọi ca đã xong — ca ops đặt tay không có dự báo nào để sai. */}
                    <span className="text-[var(--text-muted)]">{ev.doneCount}/{ev.rows.length} ca có số liệu{ev.forecastCount > 0 ? <> · dự báo {fmtM(ev.expectedDone)} → thực tế <b className="text-[var(--text)]">{fmtM(ev.actualForecast)}</b>{ev.forecastCount < ev.doneCount ? ` (${ev.forecastCount}/${ev.doneCount} ca có dự báo)` : ""}{ev.mape !== null ? ` · sai số ${Math.round(ev.mape * 100)}%` : ""}</> : ev.doneCount > 0 ? " · chưa ca nào có dự báo engine để so" : ""}</span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 pt-1 border-t border-[var(--border)]">
                  <span className="text-[var(--text)]">Hệ số hiệu chỉnh</span>
                  <b className="text-[var(--text)]">{evaluation.cal.observations > 0 ? `${evaluation.cal.factors.size} ô · lệch chung ${evaluation.cal.overallBias !== null ? `${evaluation.cal.overallBias >= 0 ? "+" : ""}${Math.round(evaluation.cal.overallBias * 100)}%` : "—"}` : "chưa có ca nào có thực tế"}</b>
                </div>
              </div>
            )}
          </div>}
        </div>

        {/* Nửa phải: tham số */}
        <div className="xl:col-span-3 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 data-section="Tham số" className="text-sm font-bold text-[var(--text)] flex-1">Tham số</h3>
            {/* Mô tả 38 tham số chiếm ~70 dòng — ẩn mặc định, rê chuột lên tên tham số vẫn đọc được từng dòng. */}
            <button onClick={() => setShowHelp((v) => !v)} aria-pressed={showHelp} className={`px-3 py-1.5 rounded-lg border text-xs font-bold ${showHelp ? "seg-on" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
              {showHelp ? "Ẩn giải thích" : "Hiện giải thích"}
            </button>
            <span className="text-2xs text-[var(--text-muted)]">{loading ? "Đang tải…" : msg ?? (dirty ? "Chưa lưu — nửa trái đang tính theo giá trị đang sửa." : "")}</span>
            <button onClick={resetAll} className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-bold text-[var(--text)] flex items-center gap-1.5"><RotateCcw className="w-3.5 h-3.5" /> Về mặc định tất cả</button>
            <button onClick={save} disabled={saving || !dirty} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold disabled:opacity-40 flex items-center gap-1.5"><Save className="w-3.5 h-3.5" /> {saving ? "Đang lưu…" : "Lưu tham số"}</button>
          </div>
          {GROUPS.map((g) => {
            const metas = ENGINE_PARAM_META.filter((m) => m.group === g);
            const diff = metas.filter((m) => draft[m.key] !== DEFAULT_ENGINE_PARAMS[m.key]).length;
            return (
            <details key={g} open={diff > 0} className="group">
              <summary className="cursor-pointer list-none flex items-baseline gap-2 text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)] mb-1.5">
                <span className="text-[var(--text-faint)] group-open:rotate-90 transition-transform">▸</span>
                {ENGINE_GROUP_LABEL[g]}
                <span className="text-2xs font-normal text-[var(--text-faint)]">{metas.length} tham số{diff > 0 ? <> · <b className="text-sky-400">{diff} khác mặc định</b></> : ""}</span>
              </summary>
              <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl overflow-hidden">
                {metas.map((m) => {
                  const v = draft[m.key];
                  const def = DEFAULT_ENGINE_PARAMS[m.key];
                  const isDef = v === def;
                  return (
                    <div key={m.key} className={`flex items-center gap-3 px-3 py-2 text-xs ${isDef ? "" : "bg-sky-950/20"}`}>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-[var(--text)]" title={m.help}>{m.label}</div>
                        {showHelp && m.help && <div className="text-2xs text-[var(--text-muted)] leading-snug">{m.help}</div>}
                      </div>
                      {m.kind === "boolean" ? (
                        <label className="flex items-center gap-1.5 text-[var(--text)]">
                          <input type="checkbox" checked={Boolean(v)} onChange={(e) => set(m.key, e.target.checked)} className="w-6 h-6 accent-[var(--accent)]" />
                          {v ? "bật" : "tắt"}
                        </label>
                      ) : (
                        <input type="number" value={Number(v)} min={m.min} max={m.max} step={m.step} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) set(m.key, n); }} className="w-24 bg-[var(--surface-base)] border border-[var(--border)] rounded-lg px-2 py-1 text-right font-mono text-[var(--text)]" />
                      )}
                      {/* 38 nút này cao 15px — dưới sàn 24px của WCAG 2.5.8 (audit UX lần 2 — M7).
                          `min-h-6` + padding ngang, dòng vốn đã cao 32px nên không dài thêm. */}
                      <button onClick={() => set(m.key, def)} disabled={isDef} title={`Mặc định: ${String(def)}`} className="w-16 min-h-6 inline-flex items-center justify-end px-1 rounded text-2xs text-[var(--text-faint)] hover:text-[var(--text)] hover:bg-[var(--surface-elevated)] disabled:opacity-30 disabled:hover:bg-transparent">↺ {String(def)}</button>
                    </div>
                  );
                })}
              </div>
            </details>
            );
          })}
        </div>
      </div>
    </div>
  );
};
