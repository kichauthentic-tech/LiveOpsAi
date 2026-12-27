import React, { useEffect, useState } from "react";
import { loadVideoMonths } from "../../lib/affiliate/load";
import { suggestVideoTarget, type VideoMonth, type VideoTarget } from "../../lib/affiliate/videoTarget";
import { errorMessage } from "../../lib/errorMessage";
import { featureOffText } from "../../lib/featureOff";
import { fmtDateVn, fmtMonth, fmtNum, fmtVndFull, fmtVndShort } from "../../lib/format";
import { monthEndIso } from "../../lib/refundStatus";
import type { ReportPlatform } from "../../lib/reportPlatform";

// Target video trong Kế hoạch Affiliate (27/12/2026): hai ô không bắt buộc, gợi ý lấy từ số các tháng đã nạp. Chỉ nội bộ xem.

const BAR = "#199e70"; // cùng màu kênh Video ở AffiliateBoard
const share = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const parse = (raw: string) => { const s = raw.replace(/\D/g, ""); return s ? Number(s) : undefined; };

/** Phần vẽ, tách khỏi phần tải để test được. `target` null = DB chưa có chỗ lưu. */
export const VideoTargetCard: React.FC<{ month: string; months: VideoMonth[]; target: VideoTarget | null; onChange: (t: VideoTarget) => void }> = ({ month, months, target, onChange }) => {
  const before = months.filter((m) => m.month < month), now = months.find((m) => m.month === month), hint = suggestVideoTarget(before, month), t = target ?? {};
  const rows = now || t.gmv ? [...before, now ?? null] : before, max = Math.max(1, t.gmv ?? 0, ...months.map((m) => m.gmv));
  const label = [hint.gmv && `${fmtVndShort(hint.gmv)} GMV`, hint.posts && `${hint.posts} video đăng mới`].filter(Boolean).join(", ");
  const used = (!hint.gmv || hint.gmv === t.gmv) && (!hint.posts || hint.posts === t.posts);
  const part = (m: VideoMonth) => (m.to < monthEndIso(m.month) ? ` tới ${fmtDateVn(m.to, false)}` : "");
  const input = (name: string, key: keyof VideoTarget, width: string) => (
    <label className="flex flex-col gap-1 text-xs text-[var(--text-faint)]">
      {name}
      <input className={`${width} min-h-8 rounded border border-[var(--border)] bg-transparent px-2 text-right text-sm text-[var(--text)]`} inputMode="numeric" placeholder="Chưa đặt"
        value={t[key] == null ? "" : fmtVndFull(t[key]!)} onChange={(e) => onChange({ ...t, [key]: parse(e.target.value) })} />
    </label>
  );
  return (
    <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-3">
      <h3 className="text-sm font-bold text-[var(--text)]">Target video {fmtMonth(month)}</h3>
      {target ? (
        <div className="flex flex-wrap items-end gap-3">
          {input("GMV từ video", "gmv", "w-36")}
          {input("Số video đăng mới", "posts", "w-28")}
          {label && !used && (
            <button onClick={() => onChange({ ...t, ...hint })} title="Mức mỗi ngày của các tháng dưới đây, nhân số ngày của tháng lập kế hoạch"
              className="min-h-8 px-3 rounded-lg border border-dashed border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)]">
              Dùng gợi ý: {label}
            </button>
          )}
        </div>
      ) : <p className="text-sm text-[var(--text-muted)]">{featureOffText("lưu target video")}</p>}
      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-xs">
            <thead>
              <tr className="text-[var(--text-faint)] text-right">
                <th className="text-left font-semibold py-1">Tháng</th><th className="text-left font-semibold w-2/5">GMV từ video</th><th className="font-semibold">Video có đơn</th><th className="font-semibold">Video đăng mới</th><th className="font-semibold">GMV từ video cũ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const mine = !m || m.month === month, goal = mine ? t.gmv : undefined;
                return (
                  <tr key={m?.month ?? month} className="border-t border-[var(--border)] text-right tabular-nums">
                    <td className="text-left py-2 pr-3 whitespace-nowrap">{fmtMonth(m?.month ?? month)}{m ? part(m) : ""}</td>
                    <td className="text-left pr-3">
                      <div className="flex items-center gap-2">
                        <div className="relative h-3 flex-1 min-w-24" aria-hidden="true">
                          <div className="absolute inset-y-0 left-0 rounded-r" style={{ width: `${((m?.gmv ?? 0) / max) * 100}%`, background: BAR }} />
                          {goal ? <div className="absolute inset-y-0 left-0 rounded-r border border-dashed border-[var(--text-faint)]" style={{ width: `${(goal / max) * 100}%` }} /> : null}
                        </div>
                        <span className="whitespace-nowrap">{m ? fmtVndShort(m.gmv) : ""}{goal ? `${m ? " / " : ""}target ${fmtVndShort(goal)}${m ? ` (${share(m.gmv, goal)})` : ""}` : ""}</span>
                      </div>
                    </td>
                    <td>{m ? fmtNum(m.sold, 0) : "—"}</td>
                    <td>{m?.posts ? fmtNum(m.posts.count, 0) : mine && t.posts ? "" : "—"}{mine && t.posts ? `${m?.posts ? " / " : ""}target ${fmtNum(t.posts, 0)}` : ""}</td>
                    <td>{m?.posts ? share(m.posts.oldGmv, m.gmv) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="text-xs text-[var(--text-faint)]">Chưa có file đơn affiliate của ba tháng trước nên chưa có gợi ý.</p>}
    </section>
  );
};

export const AffiliateVideoTarget: React.FC<{ platform: ReportPlatform; brandId: string; month: string; target: VideoTarget | null; onChange: (t: VideoTarget) => void }> = ({ platform, brandId, month, target, onChange }) => {
  const key = `${platform}|${brandId}|${month}`;
  const [loaded, setLoaded] = useState<{ key: string; months: VideoMonth[]; error: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    loadVideoMonths(platform, brandId, month)
      .then((months) => alive && setLoaded({ key, months, error: null }))
      .catch((e) => alive && setLoaded({ key, months: [], error: errorMessage(e, "Không đọc được số video đã nạp") }));
    return () => { alive = false; };
  }, [platform, brandId, month, key]);
  if (loaded?.key !== key) return <p className="text-sm text-[var(--text-muted)]">Đang tải số video…</p>;
  if (loaded.error) return <p className="text-sm text-red-600">{loaded.error}</p>;
  return <VideoTargetCard month={month} months={loaded.months} target={target} onChange={onChange} />;
};
