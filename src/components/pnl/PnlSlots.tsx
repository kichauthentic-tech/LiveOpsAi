import React, { useMemo } from "react";
import { BUCKET_COLOR, Card, WEEKDAY, money } from "../dashboard/shared";
import { CAMP_DAY_BUCKET_LABEL, CAMP_DAY_BUCKET_ORDER } from "../../lib/campaignDays";
import { SLOT_LABELS, campaignStats, filterRows, marginOf, perHourOf, slotHeat, type PnlData, type PnlFilter } from "../../lib/pnlDashboard";
import { HBars, pctText } from "./ui";

// Tab Khung giờ & campaign: lãi mỗi giờ live theo thứ × giờ bắt đầu, và theo campaign (khung camp của Kế Hoạch Tháng).

export const PnlSlots: React.FC<{ data: PnlData; f: PnlFilter }> = ({ data, f }) => {
  const rows = useMemo(() => filterRows(data.rows, f), [data.rows, f]);
  const heat = useMemo(() => slotHeat(rows), [rows]);
  const camp = useMemo(() => campaignStats(rows), [rows]);
  const mx = Math.max(1, ...heat.flat().map((c) => Math.abs(perHourOf(c) ?? 0)));
  const cm = Math.max(1, ...CAMP_DAY_BUCKET_ORDER.map((k) => Math.abs(perHourOf(camp[k]) ?? 0)));
  return (
    <div className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">
      <Card>
        <h3 className="text-base font-black mb-3">Lãi mỗi giờ live · thứ × giờ bắt đầu</h3>
        <div className="grid grid-cols-[2.4rem_repeat(5,minmax(0,1fr))] gap-1 text-xs">
          <span />
          {SLOT_LABELS.map((b) => (
            <span key={b} className="text-center text-[var(--text-muted)]">{b}</span>
          ))}
          {WEEKDAY.map((w, i) => (
            <React.Fragment key={w}>
              <span className="self-center text-center text-[var(--text-muted)]">{w}</span>
              {heat[i].map((c, j) => {
                const v = perHourOf(c);
                if (v == null) return <div key={j} className="rounded-md py-1.5 text-center font-black bg-[var(--surface-base)] text-[var(--text-faint)]">—</div>;
                return (
                  <div
                    key={j}
                    className="rounded-md py-1.5 px-0.5 text-center font-black tabular-nums min-w-0"
                    style={{ background: `color-mix(in srgb, ${v < 0 ? "var(--danger)" : "var(--success)"} ${Math.round(12 + (Math.abs(v) / mx) * 58)}%, transparent)` }}
                  >
                    <span className="block truncate">{money(v)}</span>
                    <small className="block font-medium opacity-80 truncate">{c.sessions} ca</small>
                  </div>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </Card>
      <Card>
        <h3 className="text-base font-black mb-3">Lãi mỗi giờ live theo campaign</h3>
        <HBars
          max={cm}
          rows={CAMP_DAY_BUCKET_ORDER.map((k) => {
            const v = perHourOf(camp[k]);
            return {
              id: k,
              label: <span className="inline-flex items-center gap-1.5"><i className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: BUCKET_COLOR[k] }} />{CAMP_DAY_BUCKET_LABEL[k]}</span>,
              value: Math.max(0, v ?? 0),
              color: (v ?? 0) < 0 ? "var(--danger)" : "var(--success)",
              text: (
                <>
                  {v == null ? "—" : money(v)}{" "}
                  <span className="text-2xs font-medium text-[var(--text-faint)]">{camp[k].sessions ? `biên ${pctText(marginOf(camp[k]))} · ${camp[k].sessions} ca` : ""}</span>
                </>
              )
            };
          })}
        />
      </Card>
    </div>
  );
};
