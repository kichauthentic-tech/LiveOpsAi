import React, { useState } from "react";
import { LEVER_OWNER, watchRate, type FunnelRate, type FunnelView, type LiveFunnelLite } from "../../lib/performance/channelHealth";

// Phễu LIVE của một kênh (TikTok: LIVE impressions → Views → Product clicks → Orders; Shopee: Viewers → ATC → Orders), số cộng từ ca
// live các trợ lý đã nhập. Hai cửa sổ: Luỹ kế tháng (mặc định, so cùng khoảng ngày tháng trước) và 7 ngày (cảnh báo sớm). Mức báo tính
// theo số ca của chính cửa sổ: vượt ngưỡng 95% = "giảm rõ" (đỏ, giảm) / "tốt rõ" (xanh, tăng) — chỉ "giảm rõ" vào Hành động đề xuất;
// vượt ngưỡng 80% = "chú ý" (vàng, chỉ để ý). Chỉ trình bày — số do thẻ kênh tính (ChannelCard.funnels).

const nf = (v: number) => Math.round(v).toLocaleString("vi-VN");
const rt = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("vi-VN", { maximumFractionDigits: 2, minimumFractionDigits: v < 10 ? 2 : 1 })}%`);
const sign = (x: number | null) => (x == null ? "—" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toLocaleString("vi-VN", { maximumFractionDigits: Math.abs(x) < 0.1 ? 1 : 0 })}%`);
const band = (b: number | null) => (b == null ? "—" : `±${(b * 100).toLocaleString("vi-VN", { maximumFractionDigits: 0 })}%`);
const pill = (on: boolean) => `px-3 py-1.5 rounded-lg border text-xs font-bold min-h-[32px] ${on ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent-text)]" : "border-[var(--border)] text-[var(--text-muted)]"}`;

const level = (r: FunnelRate): { text: string; cls: string } | null =>
  r.sig ? (r.change! < 0 ? { text: "giảm rõ", cls: "text-rose-400" } : { text: "tốt rõ", cls: "text-emerald-400" })
    : r.watch && r.change! < 0 ? { text: "chú ý", cls: "text-amber-300" } : null;

export const LiveFunnel: React.FC<{ views: FunnelView[]; showAction?: boolean }> = ({ views, showAction = true }) => {
  const [pick, setPick] = useState<FunnelView["key"]>("mtd");
  const view = views.find((v) => v.key === pick) ?? views[0];
  if (!view) return null;
  const f = view.funnel;
  return (
    <div className="space-y-3">
      <div className="flex gap-2 flex-wrap items-center">
        {views.length > 1 && views.map((v) => <button key={v.key} type="button" className={pill(v.key === view.key)} onClick={() => setPick(v.key)}>{v.tab}</button>)}
        <span className="text-2xs text-[var(--text-faint)]">{view.sub}{f ? ` · ${f.curSessions === f.prevSessions ? `${f.curSessions} ca` : `${f.curSessions} ca so ${f.prevSessions} ca`}` : ""}</span>
      </div>
      {view.note && <p className="text-2xs text-amber-300 leading-snug">{view.note}</p>}
      {f ? <FunnelBody funnel={f} showAction={showAction} /> : <p className="text-xs text-[var(--text-muted)]">Chưa đủ dữ liệu để kết luận: {view.empty}</p>}
    </div>
  );
};

const FunnelBody: React.FC<{ funnel: LiveFunnelLite; showAction: boolean }> = ({ funnel, showAction }) => {
  const { steps, rates, worst } = funnel;
  const watch = watchRate(funnel);
  const widths = [100, 78, 56, 38];
  return (
    <div className="space-y-3.5">
      <div className="flex flex-col md:flex-row items-stretch gap-2 md:gap-0">
        {steps.map((s, i) => {
          const r = i > 0 ? rates[i - 1] : null;
          const lv = r ? level(r) : null;
          const c = s.prev > 0 ? s.cur / s.prev - 1 : null;
          const cTone = c == null || Math.abs(c) < 0.02 ? "text-[var(--text-faint)] bg-[var(--surface)]" : c > 0 ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/12" : "text-rose-600 dark:text-rose-400 bg-rose-500/12";
          const rTone = !lv ? "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]" : lv.cls.includes("rose") ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400" : lv.cls.includes("emerald") ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300";
          return (
            <React.Fragment key={s.label}>
              {r && (
                <div
                  title={`Ngưỡng chú ý ${band(r.watchBand)} · giảm rõ ${band(r.band)} (tính theo số ca của kỳ này và kỳ so)`}
                  className="md:flex-[0_0_126px] flex md:flex-col items-center justify-center text-center gap-1.5 py-1 md:py-0 px-1.5"
                >
                  <div className={`rounded-xl border px-2.5 py-1.5 text-center w-full md:w-auto ${rTone}`}>
                    <span className="block text-2xs font-semibold opacity-80">{r.label}</span>
                    <b className="block text-sm font-black tabular-nums leading-tight">{rt(r.cur)}</b>
                    <span className="block text-2xs font-bold tabular-nums">{sign(r.change)}{lv ? ` · ${lv.text}` : ""}</span>
                  </div>
                </div>
              )}
              <div className="flex-1 min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface-base)] p-3.5 flex flex-col justify-between gap-2 text-center">
                <div className="space-y-1">
                  <div className="h-1.5 mx-auto rounded-full bg-[var(--accent)]/60" style={{ width: `${widths[i] ?? 32}%` }} aria-hidden="true" />
                  <p className="text-xs font-bold text-[var(--text-muted)] pt-1">{s.label}</p>
                </div>
                <p className="text-2xl font-black tracking-tight tabular-nums text-[var(--text)] leading-none">{nf(s.cur)}</p>
                <div>
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-2xs font-bold tabular-nums ${cTone}`}>{sign(c)}</span>
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {showAction && (
        <div
          className={`rounded-xl border px-3.5 py-2 text-xs leading-snug flex flex-wrap items-center gap-1.5 ${
            worst
              ? "border-rose-500/30 bg-rose-500/10 text-[var(--text)]"
              : watch
                ? "border-amber-500/30 bg-amber-500/10 text-[var(--text)]"
                : "border-[var(--border-muted)] bg-[var(--surface-base)] text-[var(--text-muted)]"
          }`}
        >
          <i className={`w-2 h-2 rounded-full shrink-0 ${worst ? "bg-rose-500" : watch ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden="true" />
          {worst
            ? <>Giảm rõ ở <b className="text-rose-600 dark:text-rose-400">{worst.label}</b> · người xử lý: <b>{LEVER_OWNER[worst.label] ?? "xem chi tiết từng ca"}</b>.</>
            : watch
              ? <>Cần chú ý <b className="text-amber-600 dark:text-amber-300">{watch.label}</b> — chưa tới mức giảm rõ.</>
              : "Các tỷ lệ chuyển đổi trong phễu đang ổn định."}
        </div>
      )}
    </div>
  );
};
