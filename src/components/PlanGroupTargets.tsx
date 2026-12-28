import { type ReportPlatform } from "../lib/reportPlatform";
import React from "react";
import { PlanGroupTargets as GroupTargets } from "../types";
import { CampDayBucket, campNames } from "../lib/campaignDays";
import { GROUP_BUCKETS, GROUP_LABEL, GroupBreakdownRow, sumGroupTargets } from "../lib/scheduling/monthPlanGrid";
import { fmtFixed, fmtVndShort } from "../lib/format";

// Kế Hoạch Tháng — ô nhập target theo nhóm ngày (0161). Ops chốt trước target D-Day / Mid-Month / Pay Day / ngày thường; mỗi
// nhóm chia xuống ca theo trọng số engine (allocateDraftTargets). Nhóm bỏ trống chia chung phần còn lại của Target tháng.
// Bên cạnh mỗi nhóm hiện target/giờ và so với GMV/giờ lịch sử của chính nhóm đó — chỗ để thấy một target nhóm đang "tham vọng"
// hơn lịch sử bao nhiêu TRƯỚC khi chốt (D-Day lịch sử CROCS cao hơn ngày thường 1,1–1,45 lần).

interface Props {
  month: string;
  platform: ReportPlatform;
  rows: GroupBreakdownRow[];
  targets: GroupTargets;
  targetTotal: number;
  /** GMV/giờ lịch sử từng nhóm (mô hình cũ, 92 ngày gần nhất); null = brand chưa đủ lịch sử. */
  historyRate: Record<CampDayBucket, number> | null;
  editable: boolean;
  locked: boolean;
  onChange: (next: GroupTargets) => void;
}

/** Ngưỡng cảnh báo: target/giờ của nhóm cao hơn GMV/giờ lịch sử của chính nhóm đó bao nhiêu lần thì coi là khó đạt. */
const AMBITIOUS = 1.5;

export const PlanGroupTargetsBlock: React.FC<Props> = ({ month, platform, rows, targets, targetTotal, historyRate, editable, locked, onChange }) => {
  const given = GROUP_BUCKETS.filter((b) => (targets[b] ?? 0) > 0);
  const all = given.length === GROUP_BUCKETS.length;
  const remain = targetTotal - sumGroupTargets(targets);
  const restWithSlots = rows.filter((r) => !r.given && r.slots > 0);
  const names = campNames(GROUP_LABEL, month, platform);
  // Mở sẵn (15/11): để đóng thì cả 18 kế hoạch T10–T12 đều không ai nhập nhóm nào, target đợt camp thành phẳng theo giờ.
  const [open, setOpen] = React.useState(true);
  const set = (b: CampDayBucket, v: number) => {
    const next = { ...targets };
    if (v > 0) next[b] = v;
    else delete next[b];
    onChange(next);
  };
  /** Lấy đúng số engine đang chia (tổng khớp Target tháng từng đồng) làm điểm xuất phát để ops sửa tay. */
  const fillFromEngine = () => {
    const next: GroupTargets = {};
    for (const r of rows) if (r.slots > 0 && r.slotTarget > 0) next[r.bucket] = r.slotTarget;
    onChange(next);
  };
  return (
    <details className="text-xs" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer font-bold text-[var(--text-muted)] min-h-6">
        Target theo nhóm ngày <span className="font-normal text-[var(--text-faint)]">{given.length > 0 ? `— đã nhập ${given.length}/4 nhóm` : "(đang chia theo % cố định)"}</span>
      </summary>
      <div className="mt-2 space-y-2">
        <p className="text-2xs text-[var(--text-faint)] leading-snug">
          Nhập target từng nhóm thì ca của nhóm đó chia đúng số này; nhóm bỏ trống chia phần còn lại của Target tháng theo % cố định (D-Day 21% · Mid-Month 16% · Pay Day 18% · Daily 45%; Campaign nhiều/ít ngày hơn 3 thì % loại đó tăng/giảm theo số ngày){all ? ". Đã nhập đủ 4 nhóm: Target tháng = tổng 4 nhóm." : "."}
        </p>
        {given.length === 0 && editable && !locked && rows.some((r) => r.slotTarget > 0) && (
          <button onClick={fillFromEngine} className="min-h-6 px-2 py-1 text-2xs font-bold rounded-lg border border-[var(--border)] text-[var(--accent-text)] hover:bg-[var(--surface-elevated)]">
            Điền số engine đang chia để sửa tay
          </button>
        )}
        {rows.map((r) => {
          // Hộp "Chia lại target" chưa chia lại ca cho tới lúc xem thử, nên Σ ca vẫn là số cũ — lấy số ops vừa nhập để soi ngay.
          const amount = (r.given ?? 0) > 0 ? (r.given as number) : r.slotTarget;
          const perHour = r.hours > 0 ? amount / r.hours : 0;
          const rate = historyRate?.[r.bucket] ?? 0;
          const ratio = rate > 0 && perHour > 0 ? perHour / rate : 0;
          return (
            <div key={r.bucket} className="space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--text)]">{names[r.bucket]} <span className="font-normal text-[var(--text-faint)]">· {r.slots} ca · {fmtFixed(r.hours, 1)}h</span></span>
                <input
                  type="number" min="0" step="1000000" disabled={!editable || locked}
                  aria-label={`Target ${names[r.bucket]}`}
                  value={targets[r.bucket] || ""} placeholder="tự chia"
                  onChange={(e) => set(r.bucket, Math.max(0, Number(e.target.value) || 0))}
                  className="w-36 bg-[var(--surface-base)] border border-[var(--border)] rounded-lg p-1.5 text-right text-[var(--text)] font-mono disabled:opacity-60"
                />
              </div>
              <div className="text-2xs text-[var(--text-faint)] text-right">
                {r.slots === 0 ? "chưa có ca" : <>Σ ca <b className="text-[var(--text-muted)]">{fmtVndShort(amount)}</b> · {fmtVndShort(perHour)}/giờ{ratio > 0 ? <> · <b className={ratio >= AMBITIOUS ? "text-rose-400" : "text-[var(--text-muted)]"}>×{fmtFixed(ratio, 2)}</b> lịch sử</> : null}</>}
              </div>
              {ratio >= AMBITIOUS && (
                <p className="text-2xs text-rose-400 text-right">Cao hơn GMV/giờ lịch sử của nhóm {fmtFixed(ratio, 1)} lần — {fmtVndShort(rate * r.hours)} mới là mức theo lịch sử.</p>
              )}
              {r.orphaned && <p className="text-2xs text-amber-300 text-right">Đã nhập target nhưng lưới chưa có ca {names[r.bucket]} — phần này chưa chia đi đâu.</p>}
            </div>
          );
        })}
        {!all && given.length > 0 && restWithSlots.length > 0 && (
          remain > 0
            ? <p className="text-2xs text-[var(--text-faint)]">Phần còn lại {fmtVndShort(remain)} chia cho {restWithSlots.map((r) => names[r.bucket]).join(", ")}.</p>
            : <p className="text-2xs text-amber-300">Các nhóm đã nhập đã dùng hết Target tháng — {restWithSlots.map((r) => names[r.bucket]).join(", ")} không còn phần nào (target ca = 0). Nhập thêm target nhóm đó hoặc tăng Target tháng.</p>
        )}
        {/* Audit 27/10: tháng 1 tỷ, nhập D-Day 300tr + Ngày thường 400tr, lưới không có ca Mid-Month/Pay Day ⇒ 300tr không về ca nào
            mà trước đây không một dòng báo — chỉ lộ ở hộp xác nhận lúc Chốt, và chốt xong target tháng thành 700tr. */}
        {!all && given.length > 0 && restWithSlots.length === 0 && remain > 0 && (
          <p className="text-2xs text-amber-300">
            Phần còn lại {fmtVndShort(remain)} của Target tháng KHÔNG có ca nào để chia (lưới chưa có ca của nhóm bỏ trống) — tổng target các ca sẽ thiếu {fmtVndShort(remain)}, chốt xong Target tháng = tổng ca. Thêm ca cho nhóm bỏ trống, hoặc cộng phần này vào một nhóm đã nhập.
          </p>
        )}
        {given.length > 0 && editable && !locked && (
          <button onClick={() => onChange({})} className="min-h-6 px-1 text-2xs text-[var(--text-faint)] hover:text-rose-400 underline">Bỏ target nhóm, chia theo Target tháng</button>
        )}
      </div>
    </details>
  );
};
