import React, { useState } from "react";
import { money } from "../dashboard/shared";
import { estimateTotal, type CostEstimate, type CostItem, type MonthOverhead } from "../../lib/pnlOverhead";
import { saveCostEstimate } from "../../lib/db/companyCosts";

// Chỗ nhập DUY NHẤT của chi phí công ty ước tính (0250). Lưu = bản áp dụng từ tháng đang xem.

export const PnlCostPanel: React.FC<{ month: string; current: CostEstimate | undefined; overhead: MonthOverhead | undefined; onSaved: () => void }> = ({ month, current, overhead, onSaved }) => {
  const [items, setItems] = useState<CostItem[]>(() => (current?.items.length ? current.items : [{ label: "", amount: 0 }]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (i: number, patch: Partial<CostItem>) => setItems((list) => list.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const clean = items.map((i) => ({ label: i.label.trim(), amount: Math.round(i.amount) || 0 })).filter((i) => i.label && i.amount > 0);
  const total = estimateTotal({ effectiveMonth: month, items: clean });
  const input = "rounded-lg border border-[var(--border)] bg-[var(--surface-base)] px-2 py-1.5 text-sm min-h-[36px]";
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await saveCostEstimate({ effectiveMonth: month, items: clean });
      onSaved();
    } catch (e) {
      setError(`Chưa lưu được: ${(e as { message?: string }).message ?? "lỗi không rõ"}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2" data-testid="pnl-costs">
      <p className="text-xs text-[var(--text-muted)]">
        Chi phí công ty một tháng (ước tính), ngoài công host + trợ, nằm trong mức Hoà vốn ở P&L, Bảng Vận Hành và Điều Phối. Chia theo giờ live của tháng
        {overhead ? `: ${money(overhead.total)} ÷ ${Math.round(overhead.hours)} giờ = ${money(overhead.perHour)}/giờ.` : "."}
      </p>
      {items.map((it, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          <input aria-label={`Khoản ${i + 1}`} placeholder="Tên khoản" className={`${input} flex-1 min-w-[12rem]`} value={it.label} onChange={(e) => set(i, { label: e.target.value })} />
          <input
            aria-label={`Số tiền khoản ${i + 1}`}
            inputMode="numeric"
            className={`${input} w-40 text-right tabular-nums`}
            value={it.amount ? it.amount.toLocaleString("vi-VN") : ""}
            onChange={(e) => set(i, { amount: Number(e.target.value.replace(/\D/g, "")) })}
          />
          <button type="button" className="text-xs font-bold px-2 text-[var(--text-muted)] hover:text-[var(--danger)]" onClick={() => setItems((l) => l.filter((_, k) => k !== i))}>
            Bỏ
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text)]" onClick={() => setItems((l) => [...l, { label: "", amount: 0 }])}>
          + Thêm khoản
        </button>
        <span className="text-sm">
          Tổng <b className="tabular-nums">{money(total)}</b>/tháng
        </span>
        <button type="button" disabled={busy || !total} onClick={save} className="px-3 py-1.5 rounded-lg text-xs font-bold seg-on border disabled:opacity-50 min-h-[32px]">
          Lưu, áp dụng từ T{+month.slice(5)}
        </button>
      </div>
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
    </div>
  );
};
