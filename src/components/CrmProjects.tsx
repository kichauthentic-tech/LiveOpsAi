import React, { useEffect, useRef, useState } from "react";
import type { ServiceScopePatch } from "../lib/db/brandPlatformRates";
import { Brand, BrandChannel, BrandContract, BrandMonthlyCommitment, BrandPlatformRate, BrandStudio, Studio, SystemUser, UserRole } from "../types";
import { Building2, Plus, Edit3, Trash2, X } from "lucide-react";
import { BrandLogo } from "./ui/BrandLogo";
import { BrandConfigPanel } from "./BrandConfigPanel";
import { ContractsTable } from "./crm/ContractsTable";
import type { TermsPeriod } from "../lib/commercial/terms";
import { useConfirm } from "../hooks/useConfirm";
import { statusLabel } from "../lib/statusLabels";
import { PageHeader } from "./common/PageHeader";
import { commitmentsRead, contractsRead, fetchBrandContracts, fetchBrandMonthlyCommitments } from "../lib/db/brandContracts";
import type { TabPrefetchCtx } from "../lib/db/prefetch";
import { todayVn } from "../lib/performance/brandCommitment";
import { SCHEDULE_PLATFORMS, type SchedulePlatform } from "../lib/reportPlatform";
import { findChannel, schedulePlatformsOfBrand } from "../lib/channels";
import { WebsiteChannelPanel } from "./WebsiteChannelPanel";
import { takeCrmFocus } from "../lib/crmFocus";
import { errorMessage } from "../lib/errorMessage";

interface CrmProjectsProps {
  brands: Brand[];
  users?: SystemUser[];
  onAddBrand?: (brand: Brand) => void;
  onUpdateBrand?: (brand: Brand) => void;
  onDeleteBrand?: (id: string) => void;
  currentRole: UserRole;
  brandPlatformRates: BrandPlatformRate[];
  onSaveRate: (brandId: string, platform: "TikTok" | "Shopee", ratePerHour: number) => Promise<boolean>;
  onSaveReturnRate: (brandId: string, platform: "TikTok" | "Shopee", returnRate: number) => Promise<boolean>;
  onSaveCommissionRate: (brandId: string, platform: "TikTok" | "Shopee", commissionRate: number) => Promise<boolean>;
  onSaveServiceScope?: (brandId: string, platform: "TikTok" | "Shopee", patch: ServiceScopePatch) => Promise<boolean>;
  studios: Studio[];
  brandStudios: BrandStudio[];
  onSetBrandStudio: (brandId: string, platform: SchedulePlatform, studioId: string) => Promise<boolean>;
  /** Sang Kế Hoạch Tháng của brand × sàn (sửa cam kết một tháng). */
  onOpenMonthPlan?: (brandId: string, platform: "TikTok" | "Shopee") => void;
  /** Kênh brand × sàn (0149) — CRM là chỗ DUY NHẤT thêm / sửa / tạm dừng kênh. */
  channels: BrandChannel[];
  /** false = DB chưa có bảng kênh (0149 chưa chạy): ẩn nút thêm kênh. */
  channelsEditable: boolean;
  onCreateChannel: (brandId: string, platform: SchedulePlatform) => Promise<unknown>;
  onUpdateChannel: (id: string, patch: Partial<Pick<BrandChannel, "shopName" | "shopRef" | "status">>) => Promise<unknown>;
  /** Hợp đồng (bản điều khoản 0191) của mọi account. */
  termPeriods: TermsPeriod[];
  termsAvailable: boolean;
  onTermsChanged: (next: TermsPeriod[]) => void;
}

// Lượt đọc lúc mở màn — nạp trước trong lúc chờ đợt nạp chung (lib/db/prefetch.ts).
export function prefetchCrm(_ctx: TabPrefetchCtx): void {
  contractsRead.prefetch();
  commitmentsRead.prefetch();
}

// Ngoài component: lint React Compiler coi Date.now() trong thân component là gọi hàm không thuần lúc render.
const newBrandId = () => `brand-${Date.now()}`;

export const CrmProjects: React.FC<CrmProjectsProps> = ({
  brands,
  users = [],
  onAddBrand,
  onUpdateBrand,
  onDeleteBrand,
  currentRole,
  brandPlatformRates,
  onSaveRate,
  onSaveReturnRate,
  onSaveCommissionRate,
  onSaveServiceScope,
  studios,
  brandStudios,
  onSetBrandStudio,
  onOpenMonthPlan,
  channels,
  channelsEditable,
  onCreateChannel,
  onUpdateChannel,
  termPeriods,
  termsAvailable,
  onTermsChanged
}) => {
  const confirm = useConfirm();
  const today = todayVn();
  const canEdit = currentRole === "ceo" || currentRole === "admin" || currentRole === "operations";
  // Internal agency staff eligible to be KAM owners
  const staffUsers = users.filter((u) => u.role === "ceo" || u.role === "admin" || u.role === "operations");
  // "Hợp đồng & giá" — mở 1 brand × sàn tại 1 thời điểm. Nút "Sửa ở CRM" của màn khác bung sẵn đúng brand (crmFocus).
  const [focus, setFocus] = useState<{ brandId: string; platform: SchedulePlatform } | null>(() => takeCrmFocus());
  const [contracts, setContracts] = useState<BrandContract[]>([]);
  const [commitments, setCommitments] = useState<BrandMonthlyCommitment[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Khối sửa nằm dưới lưới thẻ brand — bấm mở (hoặc tới từ nút "Sửa ở CRM") thì cuộn tới, không thì trên điện thoại
  // người dùng bấm mà tưởng không có gì xảy ra.
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus?.brandId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    Promise.all([contractsRead.take(), commitmentsRead.take()])
      .then(([c, m]) => {
        setContracts(c);
        setCommitments(m);
      })
      .catch((e) => setLoadError(errorMessage(e, "Không tải được hợp đồng")));
  }, []);
  const reloadContracts = async () => {
    const [c, m] = await Promise.all([fetchBrandContracts(), fetchBrandMonthlyCommitments()]);
    setContracts(c);
    setCommitments(m);
  };

  // Sàn hiện trên thẻ = kênh brand đã có (0149), kể cả kênh tạm dừng.
  const platformsOf = (brandId: string) => schedulePlatformsOfBrand(channels, brandId);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [addingChannel, setAddingChannel] = useState<string | null>(null);
  const addChannel = async (brandId: string, platform: SchedulePlatform) => {
    setChannelError(null);
    setAddingChannel(`${brandId}|${platform}`);
    try {
      await onCreateChannel(brandId, platform);
      setFocus({ brandId, platform });
    } catch (e) {
      setChannelError(errorMessage(e, "Không thêm được kênh"));
    } finally {
      setAddingChannel(null);
    }
  };

  // Guards against a rapid double-click firing two creates before React re-renders the
  // disabled button — a ref (not state) because the check must be synchronous on the very
  // first line of the handler, before any state update has a chance to flush.
  const isSavingBrandRef = useRef(false);

  // Brand Modal State
  const [isBrandModalOpen, setIsBrandModalOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
  const [brandName, setBrandName] = useState("");
  const [brandLogo, setBrandLogo] = useState("");
  const [brandIndustry, setBrandIndustry] = useState("");
  const [brandContactName, setBrandContactName] = useState("");
  const [brandPhone, setBrandPhone] = useState("");
  const [brandEmail, setBrandEmail] = useState("");
  const [brandOwner, setBrandOwner] = useState("");
  const [brandOwnerUserId, setBrandOwnerUserId] = useState<string>("");
  const [brandContractStatus, setBrandContractStatus] = useState<"Active" | "Pending" | "Completed">("Active");

  const kamName = (b: Brand) => (b.ownerUserId ? users.find((u) => u.id === b.ownerUserId)?.name ?? b.owner : b.owner);

  // Form thêm brand mở TRỐNG (audit người mới 2026-10-04): bản cũ điền sẵn SĐT "0909 123 456", email
  // "contact@brand.com", KAM "Lê Quốc Bảo (KAM Lead)", doanh thu 500.000.000 và để trống thì lưu "Nguyễn Văn A" —
  // Franklin + CROCS trên production mang đúng SĐT mẫu đó, cả 4 brand mang KAM mẫu (không có tài khoản nào tên đó).
  const openAddBrandModal = () => {
    setEditingBrand(null);
    setBrandName("");
    setBrandLogo("");
    setBrandIndustry("");
    setBrandContactName("");
    setBrandPhone("");
    setBrandEmail("");
    setBrandOwner("");
    setBrandOwnerUserId("");
    setBrandContractStatus("Active");
    setIsBrandModalOpen(true);
  };

  const openEditBrandModal = (b: Brand) => {
    setEditingBrand(b);
    setBrandName(b.name);
    setBrandLogo(b.logo);
    setBrandIndustry(b.industry);
    setBrandContactName(b.contactName);
    setBrandPhone(b.phone);
    setBrandEmail(b.email || "");
    setBrandOwner(b.owner);
    setBrandOwnerUserId(b.ownerUserId || "");
    setBrandContractStatus(b.contractStatus);
    setIsBrandModalOpen(true);
  };

  const handleBrandOwnerSelect = (userId: string) => {
    setBrandOwnerUserId(userId);
    const staff = staffUsers.find((u) => u.id === userId);
    setBrandOwner(staff ? `${staff.name} (${staff.customRoleTitle})` : "");
  };

  const handleSaveBrand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) return;
    if (isSavingBrandRef.current) return;
    isSavingBrandRef.current = true;

    const kam = staffUsers.find((u) => u.id === brandOwnerUserId);
    const brandPayload: Brand = {
      id: editingBrand ? editingBrand.id : newBrandId(),
      name: brandName,
      logo: brandLogo || "🏢",
      industry: brandIndustry,
      contactName: brandContactName.trim(),
      phone: brandPhone.trim(),
      email: brandEmail.trim(),
      // Cột "doanh thu tích luỹ" gõ tay đã bỏ khỏi form — GMV thật cộng từ ca. Giữ nguyên giá trị cũ khi sửa.
      totalGmv: editingBrand?.totalGmv ?? 0,
      contractStatus: brandContractStatus,
      // Có danh sách tài khoản thì chữ KAM luôn suy từ tài khoản đang chọn — không để chữ cũ lệch tài khoản gắn kèm.
      owner: staffUsers.length > 0 ? (kam ? `${kam.name} (${kam.customRoleTitle})` : "") : brandOwner,
      ownerUserId: brandOwnerUserId || undefined,
      // Cách thu phí đặt ở "Hợp đồng & giá" (cùng chỗ với đơn giá/hoa hồng) — form brand giữ nguyên giá trị đang có.
      billingModel: editingBrand?.billingModel ?? "gmv_commission"
    };

    if (editingBrand) {
      if (onUpdateBrand) onUpdateBrand(brandPayload);
    } else {
      if (onAddBrand) onAddBrand(brandPayload);
    }

    setIsBrandModalOpen(false);
    isSavingBrandRef.current = false;
  };

  const handleDeleteBrand = async (id: string, name: string) => {
    if (await confirm(`Bạn có chắc chắn muốn xóa thương hiệu "${name}"?`, { danger: true })) {
      if (onDeleteBrand) onDeleteBrand(id);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Building2}
        title="CRM"
        description="Brand đang hợp tác và hợp đồng từng account (giá, phí Ads, thưởng, giờ + GMV cam kết) — chỗ nhập duy nhất; màn khác chỉ đọc."
        actions={
          <button
            onClick={openAddBrandModal}
            className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow transition-all"
          >
            <Plus className="w-4 h-4" /> Thêm brand
          </button>
        }
      />
      {loadError && <p className="text-xs text-rose-300 bg-rose-950/30 border border-rose-900 rounded-lg px-3 py-2">{loadError}</p>}

      {termsAvailable && (
        <ContractsTable
          brands={brands}
          channels={channels}
          periods={termPeriods}
          today={today}
          selected={focus}
          onPick={(brandId, platform) => setFocus(focus?.brandId === brandId && focus.platform === platform ? null : { brandId, platform })}
        />
      )}

      {/* Khung của brand × sàn đang chọn — mở NGAY dưới bảng hợp đồng (05/12; trước nằm dưới lưới thẻ brand, phải cuộn tìm). */}
      {focus && brands.some((b) => b.id === focus.brandId) && (() => {
        const b = brands.find((x) => x.id === focus.brandId)!;
        if (focus.platform !== "Website") {
          return (
            <div ref={panelRef} className="scroll-mt-4">
              <BrandConfigPanel
                brand={b}
                platform={focus.platform}
                channel={findChannel(channels, b.id, focus.platform)}
                onUpdateChannel={channelsEditable ? onUpdateChannel : undefined}
                canEdit={canEdit}
                rates={brandPlatformRates}
                contracts={contracts}
                commitments={commitments}
                studios={studios}
                brandStudios={brandStudios}
                onSaveRate={onSaveRate}
                onSaveReturnRate={onSaveReturnRate}
                onSaveCommissionRate={onSaveCommissionRate}
                onSaveServiceScope={onSaveServiceScope}
                onSetBrandStudio={onSetBrandStudio}
                onContractsChanged={reloadContracts}
                onOpenMonthPlan={onOpenMonthPlan && ((p) => onOpenMonthPlan(b.id, p))}
                termPeriods={termPeriods}
                termsAvailable={termsAvailable}
                onTermsChanged={onTermsChanged}
                onClose={() => setFocus(null)}
              />
            </div>
          );
        }
        return (
          <div ref={panelRef} className="bg-[var(--surface)] p-4 sm:p-5 rounded-2xl border border-blue-500/40 shadow-sm space-y-3 scroll-mt-4">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-[var(--text)] text-base">{b.name} · Website</h3>
              <button onClick={() => setFocus(null)} className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded transition-all" title="Đóng" aria-label="Đóng">
                <X className="w-4 h-4" />
              </button>
            </div>
            <WebsiteChannelPanel
              brand={b}
              channel={findChannel(channels, b.id, "Website")}
              studios={studios}
              brandStudios={brandStudios}
              canEdit={canEdit}
              onUpdateChannel={channelsEditable ? onUpdateChannel : undefined}
              onSetBrandStudio={onSetBrandStudio}
            />
          </div>
        );
      })()}

      {/* Brand CRM Section — sắp lại 10/10: bỏ thẻ bọc "Brand đang hợp tác (N)" (thẻ trong thẻ), nút Thêm brand lên thẻ đầu trang. */}
      <div className="space-y-4">
        <div className="grid md:grid-cols-2 gap-4">
          {brands.map((b) => (
            <div key={b.id} className="p-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm space-y-3 hover:border-[var(--accent)]/50 transition-all relative group">
              <div className="flex justify-between items-start">
                <div className="flex items-center space-x-3">
                  <BrandLogo brand={b} size="md" className="bg-[var(--surface-elevated)] border border-[var(--border)] shadow-sm" />
                  <div>
                    <h4 className="font-bold text-[var(--text)] text-sm">{b.name}</h4>
                    <p className="text-xs text-[var(--accent-text)] font-medium">{b.industry}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className={`text-2xs font-bold px-2.5 py-1 rounded-full ${
                    b.contractStatus === "Active" ? "bg-emerald-900/85 text-emerald-300" :
                    b.contractStatus === "Pending" ? "bg-amber-900/85 text-amber-300" : "bg-[var(--surface-hover)] text-[var(--text-muted)]"
                  }`}>
                    {statusLabel(b.contractStatus)}
                  </span>
                  <button
                    onClick={() => openEditBrandModal(b)}
                    className="p-1.5 text-[var(--text-muted)] hover:text-[var(--accent-text)] rounded transition-all"
                    title="Chỉnh sửa Brand"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDeleteBrand(b.id, b.name)}
                    className="p-1.5 text-[var(--text-muted)] hover:text-red-400 rounded transition-all"
                    title="Xóa Brand"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs bg-[var(--surface-elevated)]/60 p-2.5 rounded-xl border border-[var(--border)] text-[var(--text-muted)]">
                <div>Đại diện brand: <strong className="text-[var(--text)] block">{[b.contactName, b.phone].filter(Boolean).join(" · ") || <span className="font-normal text-[var(--text-faint)]">Chưa nhập</span>}</strong></div>
                {/* KAM = tài khoản đã chọn (một nguồn); chữ `owner` chỉ dùng khi không có danh sách tài khoản (form gõ tay). */}
                <div>KAM phụ trách: <strong className="text-[var(--text)] block">{kamName(b) || <span className="font-normal text-[var(--text-faint)]">Chưa chọn</span>}</strong></div>
              </div>

              {/* Kênh của brand — 05/12: chỉ còn nút tên kênh (giá, cam kết, phòng đã ở bảng hợp đồng phía trên; trước lặp lại ở đây). */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {platformsOf(b.id).map((p) => {
                    const open = focus?.brandId === b.id && focus.platform === p;
                    const ch = findChannel(channels, b.id, p);
                    return (
                      <button
                        key={p}
                        onClick={() => setFocus(open ? null : { brandId: b.id, platform: p })}
                        aria-expanded={open}
                        className={`min-h-6 inline-flex items-center gap-1 text-2xs font-bold px-2.5 py-1 rounded-lg border transition-all ${open ? "border-blue-500/60 bg-blue-950/20 text-[var(--text)]" : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-blue-500/40"}`}
                      >
                        {p}
                        {ch?.status === "paused" && <span className="text-amber-300">· tạm dừng</span>}
                      </button>
                    );
                  })}
                  {canEdit && channelsEditable && SCHEDULE_PLATFORMS.filter((p) => !platformsOf(b.id).includes(p)).map((p) => (
                    <button
                      key={p}
                      onClick={() => void addChannel(b.id, p)}
                      disabled={addingChannel === `${b.id}|${p}`}
                      className="min-h-6 inline-flex items-center gap-1 text-2xs font-bold px-2 py-1 rounded-lg border border-dashed border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-blue-500/50 disabled:opacity-50"
                    >
                      <Plus className="w-3 h-3" /> {p}
                    </button>
                  ))}
                </div>
                {platformsOf(b.id).length === 0 && <p className="text-2xs text-amber-300">Brand chưa có kênh nào — thêm kênh để lập kế hoạch, mở ca, nhập giá.</p>}
                {channelError && addingChannel === null && <p className="text-2xs text-rose-300">{channelError}</p>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Brand Form Modal */}
      {isBrandModalOpen && (
        <div className="fixed inset-0 bg-[var(--surface)]/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] w-full max-w-lg rounded-2xl shadow-2xl border border-[var(--border)] overflow-hidden max-h-[90vh] flex flex-col">
            <div className="bg-[var(--surface)] text-[var(--text)] px-6 py-4 flex justify-between items-center shrink-0">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[var(--accent-text)]" />
                {editingBrand ? `Sửa brand: ${editingBrand.name}` : "Thêm brand"}
              </h3>
              <button onClick={() => setIsBrandModalOpen(false)} className="p-1.5 -m-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text)]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBrand} className="p-6 space-y-4 text-xs overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Tên brand *</label>
                  <input
                    type="text"
                    required
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder="VD: CROCS"
                    className="w-full p-2.5 border border-[var(--border)] rounded-xl font-semibold bg-[var(--surface-base)] text-[var(--text)] placeholder:text-[var(--text-faint)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Logo / Emoji</label>
                  <input
                    type="text"
                    value={brandLogo}
                    onChange={(e) => setBrandLogo(e.target.value)}
                    placeholder="🌿"
                    className="w-full p-2.5 border border-[var(--border)] rounded-xl text-center font-bold text-lg bg-[var(--surface-base)] text-[var(--text)] placeholder:text-[var(--text-faint)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Ngành hàng</label>
                  <input
                    type="text"
                    value={brandIndustry}
                    onChange={(e) => setBrandIndustry(e.target.value)}
                    placeholder="VD: Mỹ Phẩm Skincare"
                    className="w-full p-2.5 border border-[var(--border)] rounded-xl font-semibold bg-[var(--surface-base)] text-[var(--text)] placeholder:text-[var(--text-faint)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Trạng thái hợp tác</label>
                  <select
                    value={brandContractStatus}
                    onChange={(e) => setBrandContractStatus(e.target.value as "Active" | "Pending" | "Completed")}
                    className="w-full p-2.5 border border-[var(--border)] rounded-xl font-semibold bg-[var(--surface-base)] text-[var(--text)]"
                  >
                    <option value="Active">Đang chạy</option>
                    <option value="Pending">Đang đàm phán</option>
                    <option value="Completed">Đã dừng</option>
                  </select>
                </div>
              </div>

              <p className="text-2xs text-[var(--text-faint)]">
                Cách thu phí, giá, hợp đồng + giờ cam kết và phòng live mặc định nhập ở khối “Hợp đồng & giá” trên thẻ brand (sau khi lưu brand).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Người đại diện phía brand</label>
                  <input
                    type="text"
                    value={brandContactName}
                    onChange={(e) => setBrandContactName(e.target.value)}
                    placeholder="VD: Nguyễn Thị Lan"
                    className="w-full p-2.5 border border-[var(--border)] rounded-xl font-semibold bg-[var(--surface-base)] text-[var(--text)] placeholder:text-[var(--text-faint)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">SĐT người đại diện</label>
                  <input
                    type="text"
                    value={brandPhone}
                    onChange={(e) => setBrandPhone(e.target.value)}
                    placeholder="Số điện thoại"
                    className="w-full p-2.5 border border-[var(--border)] rounded-xl font-semibold bg-[var(--surface-base)] text-[var(--text)] placeholder:text-[var(--text-faint)]"
                  />
                </div>
              </div>

              <div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">KAM phụ trách</label>
                  {staffUsers.length > 0 ? (
                    <select
                      value={brandOwnerUserId}
                      onChange={(e) => handleBrandOwnerSelect(e.target.value)}
                      className="w-full p-2.5 border border-[var(--border)] rounded-xl font-semibold bg-[var(--surface-base)] text-[var(--text)]"
                    >
                      <option value="">Chưa chọn</option>
                      {staffUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.customRoleTitle})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={brandOwner}
                      onChange={(e) => setBrandOwner(e.target.value)}
                      placeholder="Tên nhân sự phụ trách"
                      className="w-full p-2.5 border border-[var(--border)] rounded-xl font-semibold bg-[var(--surface-base)] text-[var(--text)] placeholder:text-[var(--text-faint)]"
                    />
                  )}
                </div>
              </div>

              <div className="pt-4 border-t border-[var(--border)] flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsBrandModalOpen(false)}
                  className="px-4 py-2 text-[var(--text-muted)] font-bold hover:bg-[var(--surface-elevated)] rounded-xl transition-all"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold rounded-xl shadow transition-all"
                >
                  {editingBrand ? "Lưu" : "Thêm brand"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
