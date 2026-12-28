import React, { useState } from "react";
import { money } from "../dashboard/shared";
import { DEFAULT_FEE_KEY, estimateTotal, isAccountFees, type CostEstimate, type CostItem, type MonthOverhead } from "../../lib/pnlOverhead";
import { saveCostEstimate } from "../../lib/db/companyCosts";

// Chỗ nhập DUY NHẤT của phí quản lý account (bảng 0250, đổi nghĩa 19/12 — lib/pnlOverhead). Một mức mặc định + mức riêng của account nào có
// số riêng (ô trống = ăn mặc định). Lưu = bản áp dụng từ tháng đang xem; mức riêng của account không chạy tháng này được giữ nguyên.

const fmt = (n: number) => (n ? n.toLocaleString("vi-VN") : "");
const parse = (v: string) => Number(v.replace(/\D/g, "")) || 0;
/** Làm tròn tới 100.000 (mức mặc định gợi ý khi chuyển từ bản cũ). */
const roundToTenth = (n: number) => Math.round(n / 100_000) * 100_000;

export const PnlCostPanel: React.FC<{
  month: string;
  current: CostEstimate | undefined;
  overhead: MonthOverhead | undefined;
  /** Account đang chạy trong tháng (khoá `brandId|sàn` + tên hiển thị). */
  accounts: { key: string; name: string }[];
  onSaved: () => void;
}> = ({ month, current, overhead, accounts, onSaved }) => {
  const legacy = !!current && !isAccountFees(current);
  const keyed = new Map((current?.items ?? []).filter((i) => i.key != null).map((i) => [i.key!, i]));
  const [def, setDef] = useState(() => keyed.get(DEFAULT_FEE_KEY)?.amount ?? (overhead ? roundToTenth(overhead.defaultFee) : 0));
  const [own, setOwn] = useState<Record<string, number>>(() => Object.fromEntries(accounts.map((a) => [a.key, keyed.get(a.key)?.amount ?? 0])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const total = accounts.reduce((t, a) => t + (own[a.key] || def), 0);
  const input = "rounded-lg border border-[var(--border)] bg-[var(--surface-base)] px-2 py-1.5 text-sm min-h-[36px] w-40 text-right tabular-nums";
  const save = async () => {
    setBusy(true);
    setError("");
    const listed = new Set(accounts.map((a) => a.key));
    const items: CostItem[] = [
      { key: DEFAULT_FEE_KEY, label: "Mặc định", amount: Math.round(def) },
      ...accounts.filter((a) => own[a.key] > 0).map((a) => ({ key: a.key, label: a.name, amount: Math.round(own[a.key]) })),
      // Mức riêng của account không chạy tháng này: giữ, để tháng nó chạy lại vẫn đúng.
      ...[...keyed.values()].filter((i) => i.key !== DEFAULT_FEE_KEY && !listed.has(i.key!))
    ];
    try {
      await saveCostEstimate({ effectiveMonth: month, items });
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
        Phí quản lý mỗi account một tháng, đã gồm chi phí công ty (lương vận hành, văn phòng…). Account để trống áp dụng mức mặc định. Nằm trong mức Hoà vốn ở
        P&L, Bảng Vận Hành và Điều Phối; trong tháng chia theo giờ lịch của chính account đó.
      </p>
      {legacy && (
        <p className="text-xs text-[var(--warning)]">
          Bản đang áp là danh sách khoản chi phí công ty ({money(estimateTotal(current))}/tháng), đang chia đều cho {accounts.length} account. Lưu để chuyển sang phí
          theo account.
        </p>
      )}
      <label className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
        Mặc định mỗi account
        <input aria-label="Phí quản lý mặc định mỗi account" inputMode="numeric" className={input} value={fmt(def)} onChange={(e) => setDef(parse(e.target.value))} />
      </label>
      <div className="divide-y divide-[var(--border-muted)]">
        {accounts.map((a) => {
          const o = overhead?.accounts.get(a.key);
          return (
            <label key={a.key} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
              <span className="min-w-0">
                {a.name}
                {o && (
                  <span className="text-2xs text-[var(--text-faint)]">
                    {" "}
                    · {Math.round(o.hours)} giờ · {money(o.perHour)}/giờ
                  </span>
                )}
              </span>
              <input
                aria-label={`Phí quản lý ${a.name}`}
                inputMode="numeric"
                placeholder={def ? `mặc định ${money(def)}` : "mặc định"}
                className={input}
                value={fmt(own[a.key] ?? 0)}
                onChange={(e) => setOwn((x) => ({ ...x, [a.key]: parse(e.target.value) }))}
              />
            </label>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm">
          Tổng {accounts.length} account <b className="tabular-nums">{money(total)}</b>/tháng
        </span>
        <button type="button" disabled={busy || !def} onClick={save} className="px-3 py-1.5 rounded-lg text-xs font-bold seg-on border disabled:opacity-50 min-h-[32px]">
          Lưu, áp dụng từ T{+month.slice(5)}
        </button>
      </div>
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
    </div>
  );
};
