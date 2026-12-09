import React from "react";
import type { TargetBridge } from "../../../lib/performance/targetBridge";
import { money } from "../shared";

// Hiển thị "Đang thiếu vì đâu" + "Target so với sức bán" (lib/performance/targetBridge.ts) — ô trong bảng trang Tất cả account
// (khối cầu + Phương án ở trang Account gỡ 08/12, user yêu cầu). Mỗi phần một màu, một người chịu; số xanh = phần đó đang bù lại.

type Key = "hours" | "target" | "exec" | "combined" | "waiting";
const DOT: Record<Key, string> = { hours: "bg-sky-400", target: "bg-amber-400", exec: "bg-violet-400", combined: "bg-amber-400", waiting: "bg-[var(--text-faint)]" };
export const BRIDGE_OWNER: Record<Key, string> = {
  hours: "OPS, trainer",
  target: "AM, brand",
  exec: "host, traffic",
  combined: "AM, brand, host",
  waiting: "OPS (Sổ Ca)"
};
const TIP: Record<Key, string> = {
  hours: "ca huỷ còn giữ target, ca live ngắn hơn lịch; âm = live thêm giờ (ca mở thêm, ca dài hơn lịch)",
  target: "target của các giờ đã live so với GMV/giờ 28 ngày trước ngày 1 của tháng (ngày Campaign: 56 ngày)",
  exec: "GMV/giờ thực tế so với GMV/giờ 28 ngày trước ngày 1, trên đúng các giờ đã live",
  combined: "kênh mới, chưa có 28 ngày số liệu để tách target và năng suất",
  waiting: "target các ca đã qua mà chưa có số liệu"
};
const MIN_SHOWN = 5e5;

export interface BridgeItem {
  key: Key;
  label: string;
  value: number;
}

export function bridgeItems(b: TargetBridge): BridgeItem[] {
  const out: BridgeItem[] = [{ key: "hours", label: b.hours >= 0 ? "Giờ live thiếu" : "Giờ live thêm", value: b.hours }];
  if (b.target != null) out.push({ key: "target", label: b.target >= 0 ? "Target cao" : "Target thấp", value: b.target });
  if (b.exec != null) out.push({ key: "exec", label: "Năng suất", value: b.exec });
  if (b.combined != null) out.push({ key: "combined", label: "Target + năng suất", value: b.combined });
  if (b.waiting > 0) out.push({ key: "waiting", label: "Chờ số", value: b.waiting });
  return out.filter((x) => Math.abs(x.value) >= MIN_SHOWN).sort((x, y) => y.value - x.value);
}

/** Một ô "Đang thiếu vì đâu" trên bảng account: tối đa 4 dòng có tên, dòng thiếu lớn nhất in đậm. */
export const BridgeLines: React.FC<{ b: TargetBridge | null }> = ({ b }) => {
  if (!b) return <span className="text-xs text-[var(--text-faint)]">chưa có target tới nay</span>;
  if (b.gap <= 0) return <b className="text-sm text-emerald-400 tabular-nums">Vượt {money(-b.gap)}</b>;
  const items = bridgeItems(b);
  return (
    <div className="grid grid-cols-[10px_minmax(0,1fr)_auto] gap-x-1.5 items-center text-xs leading-relaxed">
      {items.map((x, i) => {
        const bad = x.value > 0, lead = i === 0 && bad;
        return (
          <React.Fragment key={x.key}>
            <i className={`w-2 h-2 rounded-sm ${bad ? DOT[x.key] : "bg-emerald-500"}`} aria-hidden="true" />
            <span className={`truncate ${lead ? "font-black text-[var(--text)]" : "text-[var(--text-muted)]"}`} title={`${TIP[x.key]} · ${BRIDGE_OWNER[x.key]}`}>{x.label}</span>
            <b className={`tabular-nums text-right ${bad ? (lead ? "text-[var(--text)]" : "text-[var(--text-muted)] font-semibold") : "text-emerald-400 font-semibold"}`}>{bad ? "−" : "+"}{money(Math.abs(x.value))}</b>
          </React.Fragment>
        );
      })}
    </div>
  );
};

/** % target cần cao hơn sức bán gần đây (null = kênh chưa có nền). */
export const difficultyOf = (b: TargetBridge | null) => (b?.needRate && b.baseRate ? b.needRate / b.baseRate - 1 : null);

export const DifficultyCell: React.FC<{ b: TargetBridge | null }> = ({ b }) => {
  const d = difficultyOf(b);
  if (!b?.needRate) return <span className="text-xs text-[var(--text-faint)]">chưa có target</span>;
  if (d == null) return <><b className="text-sm text-[var(--text-muted)]">—</b><span className="block text-2xs text-[var(--text-faint)]">kênh mới, chưa có mức so</span></>;
  const color = d >= 0.3 ? "text-rose-400" : d >= 0.1 ? "text-amber-300" : "text-[var(--text)]";
  return (
    <>
      <b className={`text-[15px] font-black tabular-nums ${color}`}>{d >= 0 ? "cao hơn" : "thấp hơn"} {Math.round(Math.abs(d) * 100)}%</b>
      <span className="block text-2xs text-[var(--text-faint)] tabular-nums">cần {money(b.needRate)}/giờ · đang {money(b.baseRate)}/giờ</span>
    </>
  );
};
