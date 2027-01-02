import { useEffect, useMemo, useState } from "react";
import type { Brand, BrandChannel, BrandContract, BrandMonthPlan, BrandMonthPlanSlot, BrandMonthlyCommitment, LiveSession, SessionFinance, ShiftSlot, Talent, TalentRateHistoryEntry } from "../../types";
import { computeSessionPnl } from "../../lib/pnl";
import { platformsOfBrand } from "../../lib/channels";
import { fetchMonthPlan, fetchPlanStatuses } from "../../lib/db/monthPlans";
import { monthCommitmentOf } from "../../lib/performance/brandCommitment";
import { planRunRate } from "../../lib/performance/planRunRate";
import { AccountPlanRow, gmvPerPlanHour, planNumbers, planStaffCost, platformTotals } from "../../lib/scheduling/accountPlan";
import { brandPlatformKey, channelTitle, platformOf, type ReportPlatform } from "../../lib/reportPlatform";
import { errorMessage } from "../../lib/errorMessage";
import { fmtMonth, fmtVndShort } from "../../lib/format";
import { BrandLogo } from "../ui/BrandLogo";

interface Props {
  month: string;
  today: string;
  brands: Brand[];
  channels: BrandChannel[];
  platforms: ReportPlatform[];
  sessions: LiveSession[];
  shiftSlots: ShiftSlot[];
  commitments: BrandMonthlyCommitment[];
  contracts: BrandContract[];
  /** Có thì hiện cột chi phí nhân sự (chỉ role đọc được rate). */
  pay?: { talents: Talent[]; finances: SessionFinance[]; rateHistory: TalentRateHistoryEntry[] };
  onOpen: (brandId: string, platform: ReportPlatform) => void;
}

type Loaded = { month: string; plans: Map<string, { plan: BrandMonthPlan; slots: BrandMonthPlanSlot[] }> };

const STATUS = {
  locked: { label: "Đã chốt", cls: "text-[var(--success)] border-[var(--success)]/40" },
  draft: { label: "Nháp", cls: "text-[var(--warning)] border-[var(--warning)]/40" },
  none: { label: "Chưa lập", cls: "text-[var(--text-faint)] border-[var(--border)]" }
} as const;

const h = (n: number | null) => (n == null ? "—" : n.toLocaleString("vi-VN", { maximumFractionDigits: 1 }));
const money = (n: number | null) => (n == null ? "—" : fmtVndShort(n));

/** Kế hoạch của mọi account trong một tháng — mỗi kênh brand × sàn một dòng, mỗi sàn một dòng tổng. */
export function AccountPlanTable({ month, today, brands, channels, platforms, sessions, shiftSlots, commitments, contracts, pay, onOpen }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<{ month: string; text: string } | null>(null);
  const refs = useMemo(
    () => platforms.flatMap((p) => brands.filter((b) => platformsOfBrand(channels, b.id).includes(p)).map((brand) => ({ brand, platform: p }))),
    [platforms, brands, channels]
  );
  const refKey = refs.map((r) => brandPlatformKey(r.brand.id, r.platform)).join(",");

  useEffect(() => {
    let alive = true;
    fetchPlanStatuses(month)
      .then((statuses) =>
        Promise.all(
          refs
            .filter((r) => statuses.has(brandPlatformKey(r.brand.id, r.platform)))
            .map(async (r) => [brandPlatformKey(r.brand.id, r.platform), await fetchMonthPlan(r.brand.id, month, r.platform)] as const)
        )
      )
      .then((rows) => {
        if (!alive) return;
        setError(null);
        setLoaded({ month, plans: new Map(rows.flatMap(([k, v]) => (v ? [[k, v] as const] : []))) });
      })
      .catch((e) => alive && setError({ month, text: errorMessage(e) }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refKey là khoá của refs
  }, [month, refKey]);

  const rows = useMemo<AccountPlanRow[]>(() => {
    if (loaded?.month !== month) return [];
    const talentById = Object.fromEntries((pay?.talents ?? []).map((x) => [x.id, x]));
    const financeById = Object.fromEntries((pay?.finances ?? []).map((x) => [x.sessionId, x]));
    const brandById = Object.fromEntries(brands.map((x) => [x.id, x]));
    // Công của ca = đúng phép tính Finance/P&L (rate tại ngày ca, OT đêm, đổi người giữa ca); chỉ lấy phần trả host + trợ.
    const payOf = (s: LiveSession) => {
      const x = computeSessionPnl(s, financeById, talentById, brandById, [], pay?.rateHistory ?? [], []);
      return { cost: x.hostPayout + x.coHostPayout, missingHost: x.missingInputs.includes("host_rate") };
    };
    return refs.map(({ brand, platform }) => {
      const key = brandPlatformKey(brand.id, platform);
      const p = loaded.plans.get(key);
      const commit = monthCommitmentOf(commitments, contracts, brand.id, platform, `${month}-01`);
      let numbers: { hours: number; target: number | null } | null = null;
      let staff: AccountPlanRow["staff"] = null;
      if (p) {
        const own = sessions.filter((s) => s.brandId === brand.id && platformOf(s) === platform);
        const linked = planRunRate(month, p.slots, shiftSlots, own, today, platform, p.plan.campRanges).slots;
        const cancelled = new Set(p.plan.status === "locked" ? linked.filter((x) => x.state === "cancelled").map((x) => x.planSlot.id) : []);
        numbers = planNumbers(p.slots, cancelled);
        if (pay) staff = planStaffCost(linked.filter((x) => x.state !== "cancelled").map((x) => (x.session ? payOf(x.session) : null)));
      }
      return {
        key,
        brandId: brand.id,
        name: channelTitle(brand.name, platform, platformsOfBrand(channels, brand.id).length > 1),
        platform,
        status: p ? p.plan.status : "none",
        committedHours: commit.source === "none" ? null : commit.hours,
        plannedHours: numbers ? numbers.hours : null,
        target: numbers?.target ?? null,
        staff
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refKey là khoá của refs
  }, [loaded, month, refKey, commitments, contracts, sessions, shiftSlots, today, channels, pay, brands]);

  if (error?.month === month) return <p className="text-xs rounded-lg border border-[var(--danger)]/35 bg-[var(--danger)]/10 text-[var(--danger)] px-3 py-2">Không tải được kế hoạch các account: {error.text}</p>;
  if (loaded?.month !== month) return <p role="status" className="text-xs text-[var(--text-muted)] px-1">Đang tải kế hoạch tháng {fmtMonth(month)}…</p>;

  const th = "py-2 px-3 font-medium text-right whitespace-nowrap";
  const td = "py-2 px-3 text-right tabular-nums whitespace-nowrap";
  return (
    <div className="space-y-3">
      {platforms.map((p) => {
        const list = rows.filter((r) => r.platform === p);
        if (list.length === 0) return null;
        const total = platformTotals(list);
        return (
          <section key={p} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden" aria-label={`Kế hoạch ${p} tháng ${fmtMonth(month)}`}>
            <h2 className="px-3 py-2 text-sm font-black text-[var(--text)] border-b border-[var(--border)]">
              {p} <span className="text-xs font-medium text-[var(--text-faint)]">· đã chốt {total.lockedCount}/{list.length} account</span>
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-2xs text-[var(--text-muted)]">
                  <tr className="border-b border-[var(--border-muted)]">
                    <th className="py-2 px-3 font-medium text-left">Account</th>
                    <th className={th}>Giờ cam kết</th>
                    <th className={th} title="Giờ các ca trong Kế Hoạch Tháng; ca huỷ không tính">Giờ live đã plan</th>
                    <th className={th} title="Σ target các ca của kế hoạch đã chốt. Số xám = kế hoạch còn nháp">Target chốt</th>
                    <th className={th} title="Target ÷ giờ live đã plan">GMV/giờ plan</th>
                    {pay && <th className={th} title="Công host + trợ của các ca kế hoạch theo người đang xếp trên lịch, gồm OT đêm; không gồm phòng, Ads">Chi phí nhân sự</th>}
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => {
                    const draft = r.status === "draft" ? "text-[var(--text-faint)]" : "text-[var(--text)]";
                    const brand = brands.find((b) => b.id === r.brandId)!;
                    return (
                      <tr key={r.key} className="border-b border-[var(--border-muted)] hover:bg-[var(--surface-hover)]">
                        <td className="py-2 px-3">
                          <button type="button" onClick={() => onOpen(r.brandId, r.platform)} className="flex items-center gap-2 min-h-[28px] font-bold text-[var(--text)] hover:underline">
                            <BrandLogo brand={brand} size="xs" />
                            <span className="whitespace-nowrap">{r.name}</span>
                            <span className={`text-2xs font-bold px-1.5 rounded-full border ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                          </button>
                        </td>
                        <td className={`${td} text-[var(--text)]`}>{h(r.committedHours)}</td>
                        <td className={`${td} ${draft}`}>{h(r.plannedHours)}</td>
                        <td className={`${td} font-bold ${draft}`}>{money(r.target)}</td>
                        <td className={`${td} ${draft}`}>{money(gmvPerPlanHour(r.target, r.plannedHours))}</td>
                        {pay && (
                          <td className={`${td} text-[var(--text)]`}>
                            {money(r.staff?.cost ?? null)}
                            {r.staff && r.staff.missing > 0 && <span className="block text-2xs text-[var(--warning)]">thiếu {r.staff.missing}/{r.staff.shifts} ca</span>}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  <tr className="font-black text-[var(--text)] bg-[var(--surface-elevated)]">
                    <td className="py-2 px-3">Tổng {p}</td>
                    <td className={td}>{h(total.committedHours)}</td>
                    <td className={td}>{h(total.plannedHours)}</td>
                    <td className={td}>{money(total.target)}</td>
                    <td className={td} title="Chỉ tính account đã chốt">{money(total.gmvPerHour)}</td>
                    {pay && (
                      <td className={td}>
                        {money(total.staffCost)}
                        {total.staffCost != null && total.staffIncomplete > 0 && <span className="block text-2xs font-bold text-[var(--warning)]">{total.staffIncomplete} account còn thiếu</span>}
                      </td>
                    )}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
