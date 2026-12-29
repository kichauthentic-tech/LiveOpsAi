import React from "react";
import type { LiveSession } from "../../../types";
import { channelGph, indexBy, SLOT_BLOCKS, slotLabel, slotOf, WEAK_SESSIONS } from "../../../lib/performance/periodCompare";
import { Card, money } from "../shared";
import { BlockHead, Chg, IdxCell, TD, Table } from "./ui";

// Bảng "Khung giờ của kênh" ở trang Account của Dashboard (khung Tháng / Đợt). Nhận ca ĐÃ CHẠY của kỳ này (`cur`) và kỳ so sánh
// (`prev`, null = không so) cùng nhãn kỳ — tự tính bằng lib/performance/periodCompare.ts, không tự đặt luật.

export interface Scope {
  cur: LiveSession[];
  prev: LiveSession[] | null;
  label: string;
  prevLabel: string;
}

const hrs = (h: number, d = 0) => `${h.toLocaleString("vi-VN", { maximumFractionDigits: d })}`;

// ---------------------------------------------------------------------------
// Khung giờ của MỘT kênh (Brand): GMV/giờ theo giờ bắt đầu ca
// ---------------------------------------------------------------------------

export const SlotTable: React.FC<{ s: Scope; within?: string }> = ({ s, within = "kỳ" }) => {
  const base = channelGph(s.cur), baseB = s.prev ? channelGph(s.prev) : new Map<string, number>();
  const sc = indexBy(s.cur, (x) => (slotOf(x) >= 0 ? slotOf(x) : null), base);
  const sb = s.prev ? indexBy(s.prev, (x) => (slotOf(x) >= 0 ? slotOf(x) : null), baseB) : new Map();
  const rows = SLOT_BLOCKS.map((bl, i) => ({ bl, x: sc.get(i), y: sb.get(i) })).filter((r) => r.x);
  const ok = rows.filter((r) => r.x!.n >= WEAK_SESSIONS);
  const best = [...ok].sort((p, q) => q.x!.index - p.x!.index)[0], worst = [...ok].sort((p, q) => p.x!.index - q.x!.index)[0];
  return (
    <Card>
      <BlockHead
        nav="Khung giờ"
        title="Khung giờ của kênh"
        sub={`${s.label} so với ${s.prevLabel} · theo giờ bắt đầu ca`}
        info={<>Chỉ số 100 = GMV/giờ trung bình của kênh trong {within}. Dưới 5 ca hiển thị mờ.</>}
      />
      <Table head={["Khung giờ", "Sessions", "Giờ live", "GMV/giờ", "Chỉ số", "so với kỳ trước"]} empty={rows.length ? undefined : `Không có ca có số liệu trong ${s.label}.`}>
        {rows.map((r) => {
          const weak = r.x!.n < WEAK_SESSIONS || !r.y || r.y.n < WEAK_SESSIONS;
          return (
            <tr key={r.bl[0]} className={r.x!.n < WEAK_SESSIONS ? "opacity-70" : ""}>
              <td className={TD}>{slotLabel(r.bl)}</td>
              <td className={TD}>{r.x!.n}</td>
              <td className={TD}>{hrs(r.x!.hours)}</td>
              <td className={TD}>{money(r.x!.gph)}</td>
              <td className={TD}><IdxCell index={r.x!.index} weak={r.x!.n < WEAK_SESSIONS} /></td>
              <td className={TD}>{r.y ? <><Chg cur={r.x!.gph} prev={r.y.gph} weak={weak} /> <span className="text-[var(--text-faint)]">({money(r.y.gph)})</span></> : <span className="text-[var(--text-faint)]">kỳ trước không có ca</span>}</td>
            </tr>
          );
        })}
      </Table>
      {rows.length > 0 && (
        best && worst && best !== worst ? (
          <div className="grid sm:grid-cols-2 gap-2.5 mt-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Hiệu quả nhất</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{slotLabel(best.bl)} · chỉ số {best.x!.index} ({best.x!.n} ca)</span>
            </div>
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Thấp nhất</span>
              <span className="font-bold text-rose-600 dark:text-rose-400 tabular-nums">{slotLabel(worst.bl)} · chỉ số {worst.x!.index} ({hrs(worst.x!.hours)} giờ)</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--text-faint)] mt-3 leading-snug">Chưa đủ khung nào có từ 5 ca để so khung giờ hiệu suất cao / thấp.</p>
        )
      )}
    </Card>
  );
};
