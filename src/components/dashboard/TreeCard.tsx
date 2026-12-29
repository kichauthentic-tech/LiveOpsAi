import React from "react";
import { LEVER_OWNER, type GmvTree } from "../../lib/performance/channelHealth";
import { profileOf } from "../../lib/platforms/profiles";
import type { ReportPlatform } from "../../lib/reportPlatform";
import { money } from "./shared";

// Cây GMV/giờ ngày thường của một kênh (channelHealth.gmvTree, ngày thường tháng này ↔ ngày thường cùng thứ tự tháng trước).
// Chỉ trình bày — số do thẻ kênh tính (ChannelCard.tree). Không có "Giờ live" trong cây: giờ không phải nhánh của GMV/giờ, và
// trước 21/10 khối "Vì sao" cũ ghi "Giờ live −12,3%" (ngày thường) ngay cạnh ô KPI "+14,5%" (mọi ngày).

const sign = (x: number | null) => (x == null ? "—" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toLocaleString("vi-VN", { maximumFractionDigits: Math.abs(x) < 0.1 ? 1 : 0 })}%`);

export const TreeCard: React.FC<{ tree: GmvTree | null; platform: ReportPlatform }> = ({ tree: t, platform }) => {
  const prof = profileOf(platform);
  const mx = t ? Math.max(0.05, ...t.parts.map((p) => Math.abs(p.change))) : 1;
  const chTone = !t || t.gmvPerHour.change == null || Math.abs(t.gmvPerHour.change) < 0.03
    ? "bg-[var(--surface-base)] text-[var(--text-muted)]"
    : t.gmvPerHour.change > 0
      ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
      : "bg-rose-500/12 text-rose-600 dark:text-rose-400";
  return (
    <div className="space-y-3.5">
      <p className="text-xs text-[var(--text-faint)] leading-snug">{prof.metrics.driverFormula.replace(/^GMV = [^×]+× /, "GMV/giờ = ")} · ngày Daily tháng này so ngày Daily cùng thứ tự tháng trước</p>
      {!t ? <p className="text-sm text-[var(--text-faint)]">Chưa đủ ca Daily có số liệu ở cả hai tháng (cần từ 3 ca mỗi bên) để phân rã.</p> : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--border-muted)] bg-[var(--surface-base)] px-4 py-3">
            <span className="text-2xl font-black tracking-tight text-[var(--text)] tabular-nums">{money(t.gmvPerHour.cur)}/giờ</span>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold tabular-nums ${chTone}`}>{sign(t.gmvPerHour.change)}</span>
            <span className="text-xs text-[var(--text-faint)] tabular-nums sm:ml-auto">tháng trước <b className="text-[var(--text-muted)]">{money(t.gmvPerHour.prev)}/giờ</b> · {t.curSessions} ca / {t.prevSessions} ca</span>
          </div>
          <div className="rounded-2xl border border-[var(--border-muted)] bg-[var(--surface-base)] p-4 space-y-2">
            {t.parts.map((p) => {
              const worst = t.worst?.label === p.label && p.change < -0.03;
              const w = `${(Math.abs(p.change) / mx) * 34}%`;
              return (
                <div key={p.label} className={`grid grid-cols-[115px_1fr] sm:grid-cols-[140px_1fr] items-center gap-3 text-xs rounded-lg px-2 py-1 ${worst ? "bg-rose-500/10" : ""}`}>
                  <span className={worst ? "font-extrabold text-[var(--text)]" : "font-medium text-[var(--text-muted)]"}>{p.label}</span>
                  <div className="relative h-5">
                    <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--border)]" />
                    <div className={`absolute inset-y-0.5 rounded-full ${p.change >= 0 ? "bg-emerald-500/80" : "bg-rose-500/80"}`} style={p.change >= 0 ? { left: "50%", width: w } : { right: "50%", width: w }} />
                    <span className={`absolute top-0.5 font-mono text-2xs font-bold ${p.change >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`} style={p.change >= 0 ? { left: `calc(50% + ${w} + 6px)` } : { right: `calc(50% + ${w} + 6px)` }}>{sign(p.change)}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className={`rounded-xl border px-3.5 py-2 text-xs leading-snug flex flex-wrap items-center gap-1.5 ${t.worst && t.worst.change < -0.03 ? "border-rose-500/30 bg-rose-500/10 text-[var(--text)]" : "border-[var(--border-muted)] bg-[var(--surface-base)] text-[var(--text-muted)]"}`}>
            <i className={`w-2 h-2 rounded-full shrink-0 ${t.worst && t.worst.change < -0.03 ? "bg-rose-500" : "bg-emerald-500"}`} aria-hidden="true" />
            {t.worst && t.worst.change < -0.03 ? <>Yếu tố giảm mạnh nhất: <b className="text-rose-600 dark:text-rose-400">{t.worst.label} {sign(t.worst.change)}</b> · người xử lý: <b>{LEVER_OWNER[t.worst.label] ?? "xem chi tiết từng ca"}</b>.</> : "Không yếu tố nào giảm quá 3%."}
          </div>
        </>
      )}
    </div>
  );
};
