import React from "react";
import { MapPin } from "lucide-react";
import { Brand, BrandChannel, BrandContract, BrandMonthlyCommitment, BrandPlatformRate, BrandStudio, Studio } from "../types";
import { findBrandStudioId } from "../lib/db/brandStudios";
import { todayVn } from "../lib/performance/brandCommitment";
import { rateOf } from "../lib/brandPricing";
import { type ReportPlatform } from "../lib/reportPlatform";
import type { ServiceScopePatch } from "../lib/db/brandPlatformRates";
import { feeOf, type CommercialTerms, type TermsPeriod } from "../lib/commercial/terms";
import { TermsPanel } from "./crm/TermsPanel";

// Khung “Hợp đồng” của MỘT brand × sàn ở CRM — chỗ nhập DUY NHẤT cho điều khoản thương mại (gộp cấu hình 06/10).
// 05/12 gọn lần 2 (user: "trình bày rối rắm quá"): MỘT thẻ phẳng — tiêu đề brand · sàn + Sửa + đóng; giá, cam kết, lưu ý; một dòng
// "Phòng live · Tạm dừng kênh"; lịch sử gập. Bỏ: nút gạt sàn (bảng hợp đồng đã chọn đúng brand × sàn), khối gập "Kênh, phòng &
// điều khoản host", ô tên gian hàng / handle (1/7 kênh có tên, 0/7 có handle, không màn nào đọc handle) và luật host ưu tiên /
// cấm / độc quyền (0 luật trên DB; luật xếp người đã ở lưới luật tháng bên Điều Phối — bảng brand_talent_rules giữ nguyên).

interface Props {
  brand: Brand;
  platform: ReportPlatform;
  /** Kênh đang mở (brand × `platform`). Vắng = DB chưa có bảng kênh. */
  channel?: BrandChannel;
  onUpdateChannel?: (id: string, patch: Partial<Pick<BrandChannel, "status">>) => Promise<unknown>;
  canEdit: boolean;
  rates: BrandPlatformRate[];
  contracts: BrandContract[];
  commitments: BrandMonthlyCommitment[];
  studios: Studio[];
  brandStudios: BrandStudio[];
  onSaveRate: (brandId: string, platform: ReportPlatform, ratePerHour: number) => Promise<boolean>;
  onSaveReturnRate: (brandId: string, platform: ReportPlatform, returnRate: number) => Promise<boolean>;
  onSaveCommissionRate: (brandId: string, platform: ReportPlatform, commissionRate: number) => Promise<boolean>;
  /** Phạm vi dịch vụ (0190) — Report Tháng chọn trang theo đây. */
  onSaveServiceScope?: (brandId: string, platform: ReportPlatform, patch: ServiceScopePatch) => Promise<boolean>;
  onSetBrandStudio: (brandId: string, platform: ReportPlatform, studioId: string) => Promise<boolean>;
  /** Đọc lại hợp đồng + cam kết sau khi ghi. */
  onContractsChanged: () => Promise<void>;
  /** Sang Kế Hoạch Tháng của đúng brand × sàn (sửa cam kết một tháng). */
  onOpenMonthPlan?: (platform: ReportPlatform) => void;
  termPeriods: TermsPeriod[];
  termsAvailable: boolean;
  onTermsChanged: (next: TermsPeriod[]) => void;
  onClose?: () => void;
}

export const BrandConfigPanel: React.FC<Props> = ({
  brand,
  platform,
  channel,
  onUpdateChannel,
  canEdit,
  rates,
  contracts,
  commitments,
  studios,
  brandStudios,
  onSaveRate,
  onSaveReturnRate,
  onSaveCommissionRate,
  onSaveServiceScope,
  onSetBrandStudio,
  onContractsChanged,
  onOpenMonthPlan,
  termPeriods,
  termsAvailable,
  onTermsChanged,
  onClose
}) => {
  const today = todayVn();
  const rate = rateOf(rates, brand.id, platform);
  const studioId = findBrandStudioId(brandStudios, brand.id, platform);
  const realChannel = !!channel && !channel.id.startsWith("derived:");
  const paused = realChannel && channel!.status === "paused";

  // Bản chính đang chạy vừa lưu ⇒ chép đơn giá / % / phạm vi sang các cột màn cũ còn đọc (nhãn giá khi chưa có hợp đồng, phạm vi
  // Report của tháng cũ). Chỗ GHI DUY NHẤT của các cột đó; 05/12: khoản không còn thì ghi 0 cho khỏi “giá ma” (CROCS còn 720K/giờ
  // trong khi đã tính % NMV).
  async function mirrorLegacy(terms: CommercialTerms) {
    const hourlyFee = feeOf(terms, "per_hour");
    const pctFee = feeOf(terms, "pct_nmv");
    const hourRate = hourlyFee?.rate ?? 0;
    if (hourRate !== (rate?.ratePerHour ?? 0)) await onSaveRate(brand.id, platform, hourRate);
    if (pctFee && pctFee.pct !== rate?.commissionRate) await onSaveCommissionRate(brand.id, platform, pctFee.pct);
    await onSaveServiceScope?.(brand.id, platform, { scopeAds: terms.services.includes("ads"), scopeAffiliate: terms.services.includes("affiliate"), hasInhouseLive: terms.inhouseLive });
  }

  const channelLine = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-2xs text-[var(--text-muted)]">
      <label className="flex items-center gap-1.5">
        <MapPin className="w-3.5 h-3.5 text-blue-400" /> Phòng live
        <select
          value={studioId}
          disabled={!canEdit}
          aria-label={`Phòng live mặc định ${platform}`}
          onChange={(e) => void onSetBrandStudio(brand.id, platform, e.target.value)}
          className={`bg-[var(--surface-elevated)] text-[var(--text)] text-xs px-2 py-1 rounded-lg border ${studioId ? "border-[var(--border)]" : "border-amber-700"} disabled:opacity-60`}
        >
          <option value="">— Chưa chọn —</option>
          {studios.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.roomNumber})</option>)}
        </select>
      </label>
      {paused && <span className="font-bold text-amber-300">Kênh đang tạm dừng</span>}
      {canEdit && realChannel && onUpdateChannel && (
        <button
          type="button"
          onClick={() => void onUpdateChannel(channel!.id, { status: paused ? "active" : "paused" })}
          className="font-bold text-[var(--text-muted)] hover:text-[var(--text)] underline-offset-2 hover:underline"
          title={paused ? "Kênh chạy lại: hiện ở mọi màn lập lịch" : "Brand ngưng sàn này: không nhắc kế hoạch / giá / cam kết; dữ liệu cũ giữ nguyên"}
        >
          {paused ? "Chạy lại kênh" : "Tạm dừng kênh"}
        </button>
      )}
    </div>
  );

  return (
    <TermsPanel
      key={`${brand.id}|${platform}`}
      brand={brand}
      platform={platform}
      canEdit={canEdit}
      today={today}
      available={termsAvailable}
      periods={termPeriods}
      rate={rate}
      onPeriodsChanged={onTermsChanged}
      onMirrorLegacy={mirrorLegacy}
      onSaveReturnRate={(v) => onSaveReturnRate(brand.id, platform, v)}
      contracts={contracts}
      commitments={commitments}
      onCommitmentsChanged={onContractsChanged}
      onOpenMonthPlan={onOpenMonthPlan && (() => onOpenMonthPlan(platform))}
      onClose={onClose}
      channelLine={channelLine}
    />
  );
};
