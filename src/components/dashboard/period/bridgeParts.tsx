import React from "react";
import type { TargetBridge } from "../../../lib/performance/targetBridge";
import { InfoDot } from "../../common/InfoDot";
import { Card, money } from "../shared";
import { BlockHead } from "./ui";

// Hiển thị "Đang thiếu vì đâu" + "Target so với sức bán" (lib/performance/targetBridge.ts) — dòng bảng ở trang Tất cả account và
// khối cầu ở trang Account. Mỗi phần một màu, một người chịu; số xanh = phần đó đang bù lại.

type Key = "hours" | "target" | "exec" | "combined" | "waiting";
const DOT: Record<Key, string> = { hours: "bg-sky-400", target: "bg-amber-400", exec: "bg-violet-400", combined: "bg-amber-400", waiting: "bg-[var(--text-faint)]" };
export const BRIDGE_OWNER: Record<Key, string> = {
  hours: "OP, trainer",
  target: "AM, brand",
  exec: "host, traffic",
  combined: "AM, brand, host",
  waiting: "OP (Sổ Ca)"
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

/** Khối cầu ở trang Account: target tới nay − thực đạt tách thành từng phần, thanh dài theo độ lớn, mỗi phần ghi người xử lý. */
export const BridgeCard: React.FC<{ b: TargetBridge; actual: number; targetToDate: number; asOf: string | null }> = ({ b, actual, targetToDate, asOf }) => {
  const items = bridgeItems(b);
  const max = Math.max(1, ...items.map((x) => Math.abs(x.value)));
  return (
    <Card>
      <BlockHead
        nav="Thiếu vì đâu"
        title="Đang thiếu vì đâu"
        sub={asOf ? `các ca tới ${asOf.slice(8, 10)}/${asOf.slice(5, 7)}` : undefined}
        info={<>Các phần cộng đúng bằng target tới nay − đã đạt (cùng mẫu số với Run-rate). Nền năng suất = GMV/giờ 28 ngày trước ngày 1 của tháng (ngày Campaign: 56 ngày), mỗi ca so theo loại ngày của nó. Số xanh = phần đó đang bù lại.</>}
      />
      <p className="text-sm text-[var(--text-muted)] tabular-nums">
        Target tới nay <b className="text-[var(--text)]">{money(targetToDate)}</b> − đã đạt <b className="text-[var(--text)]">{money(actual)}</b> ={" "}
        {b.gap > 0 ? <b className="text-rose-400">thiếu {money(b.gap)}</b> : <b className="text-emerald-400">vượt {money(-b.gap)}</b>}
      </p>
      <div className="mt-3 space-y-2.5">
        {items.map((x) => {
          const bad = x.value > 0;
          return (
            <div key={x.key} className="grid grid-cols-[minmax(0,130px)_minmax(0,1fr)_auto] items-center gap-x-3 text-sm">
              <span className="min-w-0">
                <span className={`block truncate ${bad ? "font-bold text-[var(--text)]" : "text-[var(--text-muted)]"}`}>{x.label}</span>
                <span className="block text-2xs text-[var(--text-faint)] truncate">{BRIDGE_OWNER[x.key]}</span>
              </span>
              <span className="h-3 rounded bg-[var(--surface-base)] overflow-hidden" title={TIP[x.key]}>
                <i className={`block h-full rounded ${bad ? DOT[x.key] : "bg-emerald-500"}`} style={{ width: `${(Math.abs(x.value) / max) * 100}%` }} />
              </span>
              <b className={`tabular-nums text-right ${bad ? "text-[var(--text)]" : "text-emerald-400"}`}>{bad ? "−" : "+"}{money(Math.abs(x.value))}</b>
            </div>
          );
        })}
        {items.length === 0 && <p className="text-sm text-[var(--text-muted)]">Không có phần nào lệch đáng kể.</p>}
      </div>
      <div className="mt-4 pt-3 border-t border-[var(--border-muted)] flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
        <span className="text-[var(--text-muted)]">Target so với sức bán</span>
        <DifficultyInline b={b} />
        <InfoDot>GMV/giờ target cần trên cả lịch tháng (Σ target ÷ Σ giờ lịch, gồm ca huỷ còn giữ target) so với GMV/giờ nền trên đúng lịch đó. Biết ngay từ ngày chốt Kế Hoạch Tháng.</InfoDot>
      </div>
    </Card>
  );
};

const DifficultyInline: React.FC<{ b: TargetBridge }> = ({ b }) => {
  const d = difficultyOf(b);
  if (d == null) return <span className="text-[var(--text-faint)]">kênh mới, chưa có mức so</span>;
  const color = d >= 0.3 ? "text-rose-400" : d >= 0.1 ? "text-amber-300" : "text-[var(--text)]";
  return <span className="tabular-nums"><b className={color}>{d >= 0 ? "cao hơn" : "thấp hơn"} {Math.round(Math.abs(d) * 100)}%</b> <span className="text-[var(--text-faint)]">· cần {money(b.needRate)}/giờ, đang {money(b.baseRate)}/giờ</span></span>;
};
