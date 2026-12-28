import { platformText } from "../lib/metricGlossary";
import React, { useMemo, useState } from "react";
import { LiveSession } from "../types";
import { Target } from "lucide-react";
import { ALLOC_BAND_LABEL, ALLOC_METHODS, ALLOC_METHOD_LABEL, AllocMethod, AllocParams, decideProfileFromFolds, fitAccountProfile, fitAllocationModel, prepareBacktest, profileRate, scoreBacktest } from "../lib/performance/allocationModel";
import { nextMonthOf } from "../lib/performance/ceoBrief";
import { REPORT_PLATFORMS, platformOf, type ReportPlatform } from "../lib/reportPlatform";
import { fmtFixed } from "../lib/format";
import { Explain } from "./common/Explain";

// AI Training Center — thẻ "Chia target ca (engine v2)". Cùng tinh thần với EngineTrainingPanel: engine là thuật toán thuần, "huấn
// luyện" = xem nó học được gì từ ca đã đối soát + vặn tham số + nhìn sai số backtest đổi ngay (chưa cần lưu). Phần tính nằm ở
// lib/performance/allocationModel.ts; thẻ này chỉ hiển thị.

interface Props {
  brandId: string;
  /** Ca đã lọc cờ loại khỏi báo cáo. Thẻ tự lọc theo brand + sàn. */
  sessions: LiveSession[];
  /** Tham số ĐANG SỬA (chưa lưu). */
  params: AllocParams;
  today: string;
}

const pct = (v: number | null | undefined) => (v == null ? "—" : `${fmtFixed(v * 100, 1)}%`);
const mult = (v: number) => `×${fmtFixed(v, 2)}`;

export const AllocationTrainingCard: React.FC<Props> = ({ brandId, sessions, params, today }) => {
  const brandSessions = useMemo(() => sessions.filter((s) => s.brandId === brandId), [sessions, brandId]);
  const platforms = useMemo(() => REPORT_PLATFORMS.filter((p) => brandSessions.some((s) => platformOf(s) === p)), [brandSessions]);
  // Lựa chọn sàn gắn với brand đã chọn nó — đổi brand thì tự về sàn đầu, không cần effect.
  const [picked, setPicked] = useState<{ brandId: string; platform: ReportPlatform } | null>(null);
  const platform: ReportPlatform | null = picked && picked.brandId === brandId && platforms.includes(picked.platform) ? picked.platform : platforms[0] ?? null;
  const channel = useMemo(() => (platform ? brandSessions.filter((s) => platformOf(s) === platform) : []), [brandSessions, platform]);

  // Bước nặng (mô hình cũ có bootstrap) chỉ phụ thuộc kênh; vặn tham số chỉ chạy lại bước nhẹ.
  const prepared = useMemo(() => prepareBacktest(channel, params.allocMinMonths), [channel, params.allocMinMonths]);
  const result = useMemo(() => scoreBacktest(prepared, params, today), [prepared, params, today]);
  const model = useMemo(() => fitAllocationModel(channel, nextMonthOf(today.slice(0, 7)), params), [channel, params, today]);
  // Hệ số T7–CN kênh này học được — tính cả khi đang tắt, để thấy cuối tuần thật sự bán hơn/kém bao nhiêu.
  const weekendPeek = useMemo(
    () => (params.allocUseWeekend ? model : fitAllocationModel(channel, nextMonthOf(today.slice(0, 7)), { ...params, allocUseWeekend: true })),
    [channel, params, today, model]
  );

  // Hồ sơ account: quyết định của kênh này (cùng luật với engine — decideProfileFromFolds) + GMV/giờ từng ngày trong đợt so với ngày thường.
  const gate = useMemo(() => decideProfileFromFolds(result.folds, params), [result.folds, params]);
  const profile = useMemo(() => fitAccountProfile(channel, nextMonthOf(today.slice(0, 7)), params), [channel, params, today]);

  const best = ALLOC_METHODS.filter((k) => result.pooled[k]).sort((a, b) => result.pooled[a]!.slot - result.pooled[b]!.slot)[0];

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 data-section="Chia target" className="text-sm font-bold text-[var(--text)] flex items-center gap-1.5"><Target className="w-4 h-4 text-[var(--accent-text)]" /> Chia target ca</h3>
        {platforms.length > 1 && (
          <div className="flex gap-1">
            {platforms.map((p) => (
              <button key={p} onClick={() => setPicked({ brandId, platform: p })} className={`px-2.5 min-h-6 rounded-lg text-xs font-bold border ${p === platform ? "seg-on" : "border-[var(--border)] text-[var(--text)]"}`}>{p}</button>
            ))}
          </div>
        )}
      </div>
      <Explain summary="Engine chia target thế nào">
        <p>Target ca = Target tháng × (giờ ca × hệ số loại ngày × hệ số khung giờ bắt đầu × hệ số vị trí ngày trong đợt) ÷ tổng. Ba nhóm hệ số học đồng thời từ ca đã đối soát của riêng kênh này, rồi trộn với cách đơn giản. Mỗi nút ở cột Tham số (nhóm Target) chỉnh ngay ở đây.</p>
      </Explain>

      {!platform || channel.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">Brand chưa có ca đối soát nào — chưa có gì để học.</p>
      ) : (
        <>
          <div className="text-xs space-y-2">
            <p className="font-bold text-[var(--text-muted)]">Đã học gì {model ? <span className="font-normal text-[var(--text-faint)]">· {model.sessions} ca · {model.months.length} tháng ({platform})</span> : null}</p>
            {!model ? (
              <p className="text-[var(--text-muted)]">Chưa đủ lịch sử để học hệ số (cần ≥ {params.allocMinMonths} tháng, ≥ 15 ca có số liệu) — Kế Hoạch Tháng đang dùng cách đơn giản hoặc dự báo engine.</p>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-x-2 gap-y-0.5">
                  {(["dday", "midmonth", "payday", "daily"] as const).map((b) => (
                    <React.Fragment key={b}>
                      <span className="text-[var(--text-muted)]">{{ dday: "D-Day", midmonth: "Mid-Month", payday: "Pay Day", daily: "Daily" }[b]}</span>
                      <b className="text-[var(--text)] text-right">{mult(model.bucket[b])}</b>
                    </React.Fragment>
                  ))}
                </div>
                {model.useBand && (
                  <div>
                    <p className="text-[var(--text-muted)] mb-0.5">Khung giờ bắt đầu (trung bình = ×1,00)</p>
                    {ALLOC_BAND_LABEL.map((label, k) => (
                      <div key={label} className="flex justify-between gap-2">
                        <span className="text-[var(--text)]">{label} <span className="text-2xs text-[var(--text-faint)]">({model.bandSessions[k]} ca)</span></span>
                        <b className={model.band[k] >= 1.03 ? "text-emerald-400" : model.band[k] <= 0.9 ? "text-amber-400" : "text-[var(--text)]"}>{mult(model.band[k])}</b>
                      </div>
                    ))}
                  </div>
                )}
                {weekendPeek && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-muted)]">
                      T7–CN so với T2–T6 (ngày Daily, cùng khung giờ){" "}
                      <span className="text-2xs text-[var(--text-faint)]">({weekendPeek.weekendSessions.weekend} / {weekendPeek.weekendSessions.weekday} ca{params.allocUseWeekend ? "" : " · đang tắt, chưa nhân vào target"})</span>
                    </span>
                    <b className={params.allocUseWeekend ? "text-[var(--text)]" : "text-[var(--text-faint)]"}>{mult(weekendPeek.weekend)}</b>
                  </div>
                )}
                {model.useCampPos && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Ngày 1 / 2 / 3 của Mid-Month, Pay Day</span>
                    <b className="text-[var(--text)]">{model.pos.map(mult).join(" / ")}</b>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="text-xs space-y-1" data-section="Hồ sơ account">
            <p className="font-bold text-[var(--text-muted)]">Hồ sơ account <span className={gate.use ? "text-emerald-400" : "text-[var(--text-faint)]"}>· {gate.use ? "ĐANG DÙNG để chia target" : "chưa dùng"}</span></p>
            <p className="text-[var(--text-muted)]">{gate.reason}</p>
            {profile && (() => {
              const daily = profileRate(profile, "daily", 0) || 1;
              const cell = (label: string, bucket: "dday" | "midmonth" | "payday", pos: number) => (
                <React.Fragment key={label}>
                  <span className="text-[var(--text-muted)]">{label}</span>
                  <b className="text-[var(--text)] text-right">{mult(profileRate(profile, bucket, pos) / daily)}</b>
                </React.Fragment>
              );
              return (
                <div className="grid grid-cols-6 gap-x-2 gap-y-0.5">
                  {cell("D-Day −2", "dday", 0)}{cell("D-Day −1", "dday", 1)}{cell("Ngày đôi", "dday", 2)}
                  {cell("Mid 13", "midmonth", 0)}{cell("Mid 14", "midmonth", 1)}{cell("Mid 15", "midmonth", 2)}
                  {cell("Pay 23", "payday", 0)}{cell("Pay 24", "payday", 1)}{cell("Pay 25", "payday", 2)}
                </div>
              );
            })()}
          </div>

          <div className="text-xs">
            <p className="font-bold text-[var(--text-muted)] mb-1">Backtest: dùng tháng trước dự báo tháng sau</p>
            {result.folds.length === 0 ? (
              <p className="text-[var(--text-muted)]">Chưa đủ dữ liệu để backtest (cần một tháng có ≥ 15 ca và ≥ {params.allocMinMonths} tháng lịch sử trước nó).</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-2xs">
                    <thead>
                      <tr className="text-[var(--text-faint)] text-right">
                        <th className="text-left font-normal py-1">Sai số theo ca</th>
                        {result.folds.map((f) => <th key={f.month} className="font-normal px-1.5" title={`${f.sessions} ca, ${f.historyMonths} tháng lịch sử${f.partial ? " — tháng chưa trọn" : ""}`}>{f.month.slice(5)}/{f.month.slice(2, 4)}{f.partial ? "*" : ""}</th>)}
                        <th className="font-bold px-1.5 text-[var(--text-muted)]">Gộp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ALLOC_METHODS.map((k: AllocMethod) => (
                        <tr key={k} className={`border-t border-[var(--border)] text-right ${k === "v2" ? "font-bold" : ""}`}>
                          <td className="text-left py-1 text-[var(--text)]">{ALLOC_METHOD_LABEL[k]}</td>
                          {result.folds.map((f) => <td key={f.month} className="px-1.5 text-[var(--text)]">{pct(f.slot[k])}</td>)}
                          <td className={`px-1.5 ${k === best ? "text-emerald-400" : "text-[var(--text)]"}`}>{pct(result.pooled[k]?.slot)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Explain summary="Cách đọc bảng" className="mt-1">
                  <p>Mỗi tháng chỉ xem các tháng TRƯỚC nó, chia đúng tổng {platformText("GMV", platform)} đã đối soát xuống ca; sai số = Σ|target ca − {platformText("GMV", platform)} ca| ÷ Σ {platformText("GMV", platform)} (thấp hơn là tốt). Chỉ đo việc CHIA, không đo tổng target. Gộp theo ngày: {ALLOC_METHODS.filter((k) => result.pooled[k]).map((k) => `${{ hours: "theo giờ", old: "cũ", glm: "chỉ học hệ số", v2: "trộn 2 cách", profile: "hồ sơ" }[k]} ${pct(result.pooled[k]!.day)}`).join(" · ")}. {result.folds.some((f) => f.partial) ? "* = tháng chưa trọn, chỉ để tham khảo. " : ""}Sai số quanh 22% là nhiễu từng ca; chênh dưới ~1 điểm % chưa đủ kết luận.</p>
                </Explain>
              </>
            )}
          </div>

          <Explain summary="Muốn nâng cấp logic chia target thì làm gì">
            <ol className="list-decimal pl-4 space-y-0.5">
              <li>Sửa <code>src/lib/performance/allocationModel.ts</code> (mô hình + trộn + backtest cùng một file; thêm hệ số mới = thêm cột trong <code>fitAllocationModel</code> và một dòng trong <code>glmWeights</code>).</li>
              <li>Thêm tham số tương ứng vào <code>EngineParams</code> (<code>engineParams.ts</code>, nhóm Target) — nó tự hiện ở cột Tham số.</li>
              <li>Mở lại bảng này cho CẢ HAI sàn và các brand: chỉ nâng khi sai số gộp thấp hơn ở ≥ 2 tháng và không kém đi ở brand khác.</li>
              <li>Chạy <code>npx vitest run tests/allocationModel.test.ts</code>, rồi ghi số đo vào <code>docs/WORKSPACE_HISTORY.md</code>.</li>
              <li>Đã thử và KHÔNG giúp (không cần thử lại): thứ trong tuần, tuần trong tháng, tương tác loại ngày × khung, ô trực tiếp n ≥ 5, vị trí ngày trong D-Day cho MỌI kênh, trọng số tháng gần, cắt ngoại lệ, học chung nhiều brand. Chưa đủ dữ liệu thử: Ads theo ca, nội dung ca.</li>
            </ol>
          </Explain>
        </>
      )}
    </div>
  );
};
