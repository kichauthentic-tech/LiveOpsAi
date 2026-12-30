import React, { useState } from "react";
import { Brand, AppNotification } from "../types";
import { NotificationBell } from "./NotificationBell";
import { LogOut, Building2, ChevronDown, Check, Palette, HelpCircle, Globe } from "lucide-react";
import { useTheme, THEME_OPTIONS, DENSITY_OPTIONS } from "../hooks/useTheme";
import { BrandLogo } from "./ui/BrandLogo";
import { profileOf } from "../lib/platforms/profiles";
import { type ReportPlatform } from "../lib/reportPlatform";

// Giai đoạn A (Workspace Agency ↔ Brand) — xem docs/WORKSPACE_HISTORY.md.
export type WorkspaceContext = { type: "agency" } | { type: "brand"; brandId: string; /** "Website" = workspace riêng của kênh Website (sàn chỉ lịch) của brand. */ channel?: "Website" };

interface HeaderProps {
  onSignOut?: () => void;
  // Switcher chỉ hiện cho role có quyền nhìn xuyên brand (ceo/admin/operations) —
  // role "brand" tự khoá vào workspace của họ ở App.tsx, không truyền props này xuống.
  workspace?: WorkspaceContext;
  onWorkspaceChange?: (next: WorkspaceContext) => void;
  /** Kênh của từng brand (0149) — ghi cạnh tên brand trong bộ chọn. */
  brandPlatforms?: Record<string, ReportPlatform[]>;
  /** Brand có kênh Website (sàn chỉ lịch) — mỗi brand một workspace "<brand> Website" riêng trong bộ chọn. */
  websiteBrandIds?: string[];
  brands?: Brand[];
  /** Mở "Từ điển và cách dùng" (GlossaryDialog). */
  onOpenHelp?: () => void;
  /** Thanh chọn sàn của màn đang mở (bố cục 18/10) — đứng cạnh bộ chọn workspace vì cả hai là PHẠM VI của màn, không phải
   *  nội dung. Trước đây là một dải riêng trên đầu trang, đè lên tiêu đề. Chỉ hiện từ lg; màn hẹp App vẽ ở đầu nội dung. */
  scopeControl?: React.ReactNode;
  // Chuông thông báo (migration 0083). App giữ state qua useNotifications và quyết định bấm vào
  // thì nhảy tab nào — Header chỉ vẽ. Không truyền là không hiện chuông (màn chưa đăng nhập).
  notifications?: {
    items: AppNotification[];
    unreadCount: number;
    onMarkRead: (ids?: string[]) => void;
    onOpen: (n: AppNotification) => void;
  };
  /** Lối vào trang Tài khoản trên điện thoại cho role talent (thanh bên bị ẩn nên không còn thẻ người dùng ở góc dưới). */
  mobileAccount?: {
    name: string;
    avatar?: string;
    active?: boolean;
    onOpen: () => void;
  };
}

const WorkspaceSwitcher: React.FC<{
  workspace: WorkspaceContext;
  brands: Brand[];
  onChange: (next: WorkspaceContext) => void;
  brandPlatforms?: Record<string, ReportPlatform[]>;
  websiteBrandIds?: string[];
}> = ({ workspace, brands, onChange, brandPlatforms, websiteBrandIds }) => {
  const [open, setOpen] = useState(false);
  const currentBrand = workspace.type === "brand" ? brands.find((b) => b.id === workspace.brandId) : undefined;
  const isWeb = workspace.type === "brand" && workspace.channel === "Website";
  const label = workspace.type === "agency" ? "Agency" : `${currentBrand?.name ?? "Brand"}${isWeb ? " Website" : ""}`;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-1.5 sm:gap-2 bg-[var(--surface-elevated)]/80 hover:bg-[var(--surface-hover)] border border-[var(--border)]/60 px-2.5 sm:px-3 py-1.5 rounded-full transition-colors"
      >
        {workspace.type === "agency" ? <Building2 className="w-3.5 h-3.5 text-blue-400 shrink-0" /> : <BrandLogo brand={currentBrand} size="xs" />}
        <span className="text-xs font-bold text-[var(--text)] whitespace-nowrap truncate max-w-[6.5rem] sm:max-w-[12rem]">{label}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full mt-2 w-64 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-2xl z-50 py-1.5 max-h-96 overflow-y-auto">
            {/* Bước 3 đa sàn (07/10): sàn KHÔNG còn là workspace — Agency một mục, mỗi brand một mục (kênh của brand ghi bên
                cạnh); sàn chọn ở thanh đầu nội dung của từng màn. */}
            <button
              onClick={() => {
                onChange({ type: "agency" });
                setOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-elevated)]/80 transition-colors"
            >
              <Building2 className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="flex-1 text-left">
                Agency
                <span className="block text-2xs font-normal text-[var(--text-faint)]">Mọi brand, mọi kênh</span>
              </span>
              {workspace.type === "agency" && <Check className="w-3.5 h-3.5 text-blue-400" />}
            </button>
            <div className="border-t border-[var(--border)] my-1.5" />
            <p className="px-3 pb-1 text-2xs font-semibold text-[var(--text-faint)]">Brand</p>
            {brands.length === 0 && <p className="px-3 py-2 text-2xs text-[var(--text-faint)]">Chưa có Brand nào.</p>}
            {brands.map((b) => {
              const plats = brandPlatforms?.[b.id] ?? [];
              const active = workspace.type === "brand" && workspace.brandId === b.id && workspace.channel !== "Website";
              const webActive = workspace.type === "brand" && workspace.brandId === b.id && workspace.channel === "Website";
              return (
                <React.Fragment key={b.id}>
                <button
                  onClick={() => {
                    onChange({ type: "brand", brandId: b.id });
                    setOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-elevated)]/80 transition-colors"
                >
                  <BrandLogo brand={b} size="sm" />
                  <span className="flex-1 text-left truncate">
                    {b.name}
                    {plats.length > 0 && (
                      <span className="ml-1.5 font-normal">
                        {plats.map((p) => (
                          <span key={p} className={`ml-1 text-2xs font-bold ${profileOf(p).textClass}`}>{p}</span>
                        ))}
                      </span>
                    )}
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-blue-400" />}
                </button>
                {websiteBrandIds?.includes(b.id) && (
                  <button
                    onClick={() => {
                      onChange({ type: "brand", brandId: b.id, channel: "Website" });
                      setOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-elevated)]/80 transition-colors"
                  >
                    <span className="w-6 h-6 shrink-0 rounded-md bg-[var(--surface-elevated)] flex items-center justify-center">
                      <Globe className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    </span>
                    <span className="flex-1 text-left truncate">
                      {b.name} <span className="font-bold text-[var(--text-muted)]">Website</span>
                      <span className="block text-2xs font-normal text-[var(--text-faint)]">Chỉ lịch + giờ công</span>
                    </span>
                    {webActive && <Check className="w-3.5 h-3.5 text-blue-400" />}
                  </button>
                )}
                </React.Fragment>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

// Giao diện = theme (màu, hình khối, font) + mật độ (khoảng cách). Hai lựa chọn độc lập, cùng lưu trong trình duyệt.
const ThemeSwitcher: React.FC = () => {
  const { theme, setTheme, density, setDensity } = useTheme();
  const [open, setOpen] = useState(false);
  const current = THEME_OPTIONS.find((t) => t.id === theme);

  const group = (dark: boolean) => (
    <div className="py-1">
      <p className="px-3 pb-1 text-2xs font-semibold text-[var(--text-faint)]">{dark ? "Tối" : "Sáng"}</p>
      {THEME_OPTIONS.filter((t) => t.dark === dark).map((opt) => (
        <button
          key={opt.id}
          onClick={() => setTheme(opt.id)}
          className="w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-[var(--text)] hover:bg-[var(--surface-elevated)]/80 transition-colors"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-xs font-semibold">{opt.label}</span>
            <span className="block text-2xs text-[var(--text-faint)] truncate">{opt.hint}</span>
          </span>
          {theme === opt.id && <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />}
        </button>
      ))}
    </div>
  );

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]/80 hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text)] transition-all"
        title={`Giao diện: ${current?.label ?? theme}`}
        aria-label="Giao diện"
        aria-expanded={open}
      >
        <Palette className="w-4 h-4" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-2 w-60 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-2xl z-50 py-1.5">
            {group(true)}
            <div className="mx-3 border-t border-[var(--border)]" />
            {group(false)}
            <div className="mx-3 border-t border-[var(--border)]" />
            <div className="px-3 pt-2 pb-1.5">
              <p className="pb-1.5 text-2xs font-semibold text-[var(--text-faint)]">Mật độ</p>
              <div className="flex rounded-lg border border-[var(--border)] p-0.5 gap-0.5" role="group" aria-label="Mật độ">
                {DENSITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => setDensity(opt.id)}
                    aria-pressed={density === opt.id}
                    className={`flex-1 rounded-md border px-2 py-1 text-xs ${
                      density === opt.id ? "seg-on" : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export const Header: React.FC<HeaderProps> = ({
  onSignOut,
  workspace,
  onWorkspaceChange,
  brandPlatforms,
  websiteBrandIds,
  brands = [],
  notifications,
  onOpenHelp,
  scopeControl,
  mobileAccount
}) => {
  return (
    <header className="h-16 px-2 sm:px-6 flex items-center justify-between bg-[var(--surface)]/40 backdrop-blur-md relative z-40 text-[var(--text)] gap-2 sm:gap-4">
      {/* Active Region & Live Status */}
      <div className="flex items-center gap-2 sm:gap-4 min-w-0">
        {workspace && onWorkspaceChange && (
          <WorkspaceSwitcher workspace={workspace} brands={brands} onChange={onWorkspaceChange} brandPlatforms={brandPlatforms} websiteBrandIds={websiteBrandIds} />
        )}
        {scopeControl && <div className="hidden lg:flex items-center min-w-0">{scopeControl}</div>}
      </div>

      {/* Tên + vai trò người đăng nhập không lặp ở đây nữa (bố cục 18/10): thẻ người dùng cuối sidebar đã ghi, sidebar luôn
          hiện từ md — còn dưới md khối này vốn đã ẩn. */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">

        {onOpenHelp && (
          <button
            onClick={onOpenHelp}
            className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]/80 hover:border-[var(--accent)] text-[var(--text-muted)] hover:text-[var(--text)] transition-all"
            title="Từ điển và cách dùng"
            aria-label="Từ điển và cách dùng"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        )}

        {notifications && <NotificationBell {...notifications} />}

        {mobileAccount && (
          <button
            type="button"
            onClick={mobileAccount.onOpen}
            title={`${mobileAccount.name} — Tài khoản`}
            aria-label="Tài khoản của tôi"
            aria-current={mobileAccount.active ? "page" : undefined}
            className={`md:hidden w-9 h-9 rounded-full overflow-hidden border flex items-center justify-center shrink-0 transition-colors ${
              mobileAccount.active
                ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/30"
                : "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--text)] hover:border-[var(--accent)]"
            }`}
          >
            {mobileAccount.avatar ? (
              <img src={mobileAccount.avatar} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-xs font-black uppercase">{mobileAccount.name.trim().charAt(0) || "?"}</span>
            )}
          </button>
        )}

        <ThemeSwitcher />

        {onSignOut && (
          <button
            onClick={onSignOut}
            className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]/80 hover:bg-red-950/60 hover:border-red-500/50 text-[var(--text-muted)] hover:text-red-300 transition-all"
            title="Đăng xuất"
            aria-label="Đăng xuất"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  );
};

