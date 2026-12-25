import React, { useState } from "react";
import { errorMessage } from "../../../lib/errorMessage";
import { fmtFixed } from "../../../lib/format";
import { t } from "../../../lib/displayLang";
import { AUDIENCE_SHOPEE_LABEL, AUDIENCE_STAGES, audienceLabel, audienceSentence, encodeAudience, parseCount, peerText, vsPeer, weakStep, type Audience, type AudienceStage } from "../../../lib/report/audience";
import { DemoLegend, DemoPanel, Html } from "./DemoBlocks";
import { hbars } from "./demoCharts";

// Khách đang ở bước nào, so với đối thủ (report Shopee, trang Vì sao). Chưa nhập thì brand không thấy gì, ops thấy ô nhập.

const cell: React.CSSProperties = { width: "100%", minWidth: 0, background: "var(--panel2)", border: "1px solid var(--line)", borderRadius: 8, padding: "6px 8px", color: "var(--cream)", fontSize: 13, textAlign: "right" };
const link: React.CSSProperties = { minHeight: 24, fontWeight: 700, fontSize: 12, textDecoration: "underline", color: "var(--gold)" };
/** Thanh dài nhất là 200% mức đối thủ: một bước hơn hẳn không ép các bước khác thành chấm. */
const CAP = 200;

type Draft = Record<AudienceStage, [string, string]>;
const toDraft = (a: Audience | null): Draft => Object.fromEntries(AUDIENCE_STAGES.map((s) => [s, a ? [fmtFixed(a[s][0]), fmtFixed(a[s][1])] : ["", ""]])) as Draft;

export const AudiencePanel: React.FC<{ saved: Audience | null; canEdit: boolean; onSave: (text: string | null) => Promise<void> }> = ({ saved, canEdit, onSave }) => {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!saved && !canEdit) return null;

  const run = async (text: string | null) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(text);
      setDraft(null);
    } catch (e) {
      setError(errorMessage(e, "Lưu thất bại"));
    } finally {
      setSaving(false);
    }
  };
  const submit = () => {
    if (!draft) return;
    const parsed = AUDIENCE_STAGES.map((s) => [s, draft[s].map(parseCount)] as const);
    const bad = parsed.find(([, [own, peer]]) => own == null || !peer);
    if (bad) return setError(`Bước "${AUDIENCE_SHOPEE_LABEL[bad[0]]}" chưa đủ hai số.`);
    void run(encodeAudience(Object.fromEntries(parsed) as Audience));
  };

  const weak = saved && weakStep(saved);
  const edit = draft && (
    <div data-export-hide style={{ display: "grid", gap: 8, marginTop: 10, maxWidth: 460 }}>
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Shopee → Phân Tích Bán Hàng → Người dùng, "Ngày đã chọn" là ngày cuối tháng.</p>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)", gap: "6px 8px", alignItems: "center", fontSize: 13 }}>
        <span /><b style={{ textAlign: "right" }}>Shop</b><b style={{ textAlign: "right" }}>Đối thủ</b>
        {AUDIENCE_STAGES.map((s) => (
          <React.Fragment key={s}>
            <span>{AUDIENCE_SHOPEE_LABEL[s]}</span>
            {([0, 1] as const).map((i) => (
              <input key={i} inputMode="numeric" aria-label={`${AUDIENCE_SHOPEE_LABEL[s]}, ${i ? "đối thủ" : "shop"}`} style={cell} value={draft[s][i]}
                onChange={(e) => { const v = e.target.value; setDraft((d) => d && { ...d, [s]: i ? [d[s][0], v] : [v, d[s][1]] }); }} />
            ))}
          </React.Fragment>
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
        <button type="button" style={link} disabled={saving} onClick={submit}>{saving ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" style={{ ...link, color: "var(--muted)" }} disabled={saving} onClick={() => { setDraft(null); setError(null); }}>Huỷ</button>
        {saved && <button type="button" style={{ ...link, color: "var(--muted)" }} disabled={saving} onClick={() => void run(null)}>Bỏ số của tháng này</button>}
      </div>
    </div>
  );
  const panel = (
    <DemoPanel title={t("Khách đang ở bước nào, so với đối thủ", "Where shoppers stand vs competitors")}>
      {saved && !draft && (
        <>
          <p className="say">{audienceSentence(saved)}</p>
          <Html className="hb wide" html={hbars(AUDIENCE_STAGES.map((s) => ({
            name: audienceLabel(s),
            value: Math.min(vsPeer(saved, s), CAP),
            mark: 100,
            cls: weak?.to === s ? "red" : undefined,
            text: `${peerText(vsPeer(saved, s))}<small>${fmtFixed(saved[s][0])} / ${fmtFixed(saved[s][1])}</small>`
          })))} />
          <DemoLegend><span>{t("Vạch là mức đối thủ. Số nhỏ: người của shop / của đối thủ. Người mua tính trong 1 năm gần nhất.", "The line is the competitor level. Small figures: shop / competitors. Buyers are counted over the past year.")}</span></DemoLegend>
        </>
      )}
      {!saved && !draft && <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Chưa có số tháng này, brand không thấy khối này.</p>}
      {canEdit && !draft && <button type="button" data-export-hide style={{ ...link, marginTop: 8 }} onClick={() => setDraft(toDraft(saved))}>{saved ? "Sửa số" : "Nhập 10 số"}</button>}
      {edit}
      {error && <p data-export-hide role="alert" style={{ margin: "8px 0 0", fontSize: 12, color: "var(--red)" }}>{error}</p>}
    </DemoPanel>
  );
  // Chưa có số: cả khối chỉ để ops nhập, không lọt vào file gửi brand.
  return saved ? panel : <div data-export-hide>{panel}</div>;
};
