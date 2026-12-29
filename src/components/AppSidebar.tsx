import React from "react";
import { ChevronRight, X } from "lucide-react";
import { PermissionKey, SystemUser, UserRole } from "../types";
import { NavGroup } from "../lib/appNav";

// Sidebar trái: nhóm nav lọc theo quyền + thẻ người dùng ở chân. Tách khỏi App.tsx 2026-10-01 —
// 155 dòng JSX thuần trình bày, không giữ state nào của riêng nó. Chuyển nguyên văn, không đổi
// class hay hành vi; `onSelectTab` gói đúng cặp `setActiveTab` + đóng menu mobile mà bản cũ gọi
// lồng trong từng onClick.
interface AppSidebarProps {
  navGroups: NavGroup[];
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  checkPermission: (permKey: PermissionKey) => boolean;
  /** Ma Trận Phân Quyền chưa về: hiện khung xám thay vì menu rỗng (menu rỗng đọc như "mất quyền"). */
  permissionsLoading: boolean;
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
  activeUser: SystemUser;
  currentRole: UserRole;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  navGroups,
  activeTab,
  onSelectTab,
  checkPermission,
  permissionsLoading,
  sidebarCollapsed,
  mobileMenuOpen,
  onCloseMobileMenu,
  activeUser,
  currentRole
}) => (
  <aside
    className={`fixed inset-y-0 left-0 z-50 w-64 overflow-hidden bg-[var(--surface)]/90 backdrop-blur-md border-r border-[var(--border)] flex flex-col transition-all duration-300 md:translate-x-0 ${
      mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
    } ${sidebarCollapsed ? "md:w-16" : "md:w-64"}`}
  >
    <div
      className={`border-b border-[var(--border)] flex items-center justify-between ${
        sidebarCollapsed ? "h-16 shrink-0 px-6 md:px-0 md:justify-center" : "h-16 shrink-0 px-6"
      }`}
    >
      <div className={sidebarCollapsed ? "md:hidden" : ""}>
        <div className="text-xl font-bold tracking-tighter text-[var(--accent-text)]">LIVEOPS AI</div>
        {/* Daylight đặt chữ nhỏ 13px: giãn chữ widest thì dòng này xuống 2 hàng và đẩy logo ra khỏi khung h-16. */}
        <p className="text-2xs uppercase tracking-widest [.theme-daylight_&]:tracking-wide whitespace-nowrap text-[var(--text-faint)] font-semibold">
          Agency Operating System
        </p>
      </div>
      {sidebarCollapsed && (
        <span
          className="hidden md:flex w-9 h-9 rounded-xl bg-[var(--accent)]/10 border border-[var(--accent)]/20 text-[var(--accent-text)] items-center justify-center text-sm font-black tracking-tighter"
          title="LIVEOPS AI"
        >
          LO
        </span>
      )}
      <button
        onClick={() => onCloseMobileMenu()}
        aria-label="Đóng menu"
        className="p-1.5 -m-1.5 rounded md:hidden text-[var(--text-muted)] hover:text-[var(--text)]"
      >
        <X className="w-5 h-5" />
      </button>
    </div>

    <nav
      className={`flex-1 py-3 space-y-4 overflow-y-auto scrollbar-thin ${
        sidebarCollapsed ? "px-3 md:px-2" : "px-3"
      }`}
    >
      {/* Trong lúc Ma Trận Phân Quyền chưa về, checkPermission() nào cũng false nên MỌI nav
          item có `perm` biến mất — sidebar còn trơ 1-2 mục và trông như tài khoản vừa bị thu
          quyền. Hiện skeleton thay vì sự thật sai đó (cùng lý do với nhánh render bên dưới). */}
      {permissionsLoading
        ? Array.from({ length: 6 }).map((_, i) => (
            <div
              key={`nav-skeleton-${i}`}
              className="mx-1 h-9 rounded-xl bg-[var(--surface-elevated)]/60 animate-pulse"
            />
          ))
        : navGroups.map((group) => {
        const visibleItems = group.items.filter(
          (item) => !item.perm || checkPermission(item.perm)
        );

        if (visibleItems.length === 0) return null;

        return (
          <div key={group.label} className="space-y-0.5">
            {group.label && (
              <p
                className={`px-3 pb-0.5 text-2xs font-semibold text-[var(--text-faint)] ${
                  sidebarCollapsed ? "md:hidden" : ""
                }`}
              >
                {group.label}
              </p>
            )}
            {/* Ở chế độ thu gọn, nhóm nav chỉ còn được phân tách bằng 1 gạch mảnh. */}
            {sidebarCollapsed && <div className="hidden md:block mx-2 border-t border-[var(--border)]" />}
            {visibleItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;

              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  title={item.label}
                  aria-current={isActive ? "page" : undefined}
                  className={`w-full flex items-center justify-between gap-2 py-[7px] rounded-lg transition-colors text-[13px] ${
                    sidebarCollapsed ? "px-3 md:px-0 md:justify-center" : "px-3"
                  } ${
                    isActive
                      ? "bg-[var(--accent)]/12 text-[var(--text)] font-bold shadow-[inset_2px_0_0_var(--accent)]"
                      : "text-[var(--text-muted)] font-medium hover:bg-[var(--surface-elevated)]/80 hover:text-[var(--text)]"
                  }`}
                >
                  <div className={`flex items-center gap-3 min-w-0 ${sidebarCollapsed ? "md:gap-0" : ""}`}>
                    <div className="relative shrink-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${isActive ? "text-[var(--accent-text)]" : "text-[var(--text-muted)]"}`}
                      />
                      {/* Thu gọn: badge NEW co lại thành chấm nhỏ trên icon cho khỏi mất tín hiệu. */}
                      {sidebarCollapsed && (item.badge || !!item.count) && (
                        <span className="hidden md:block absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-rose-500" />
                      )}
                    </div>
                    <span className={`truncate ${sidebarCollapsed ? "md:hidden" : ""}`}>{item.label}</span>
                  </div>

                  <div className={`flex items-center gap-1.5 shrink-0 ${sidebarCollapsed ? "md:hidden" : ""}`}>
                    {!!item.count && <span className="min-w-5 h-5 px-1.5 rounded-full bg-rose-600 text-white text-2xs font-bold inline-flex items-center justify-center" aria-label={`${item.count} việc chờ`}>{item.count}</span>}
                    {item.badge && (
                      // Bố cục 18/10: nhãn đỏ viết hoa "CHƯA DÙNG" là chỗ chói nhất sidebar cho một mục không ai dùng — chữ mờ là đủ báo.
                      <span className="text-2xs font-medium text-[var(--text-faint)]">{item.badge}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        );
          })}
    </nav>

    {/* Thẻ tên — bấm để mở trang Tài khoản (tên, hồ sơ, lịch điện thoại, email, mật khẩu; 09/11 gộp luôn "Cài đặt" của talent) */}
    <div className={`mt-auto border-t border-[var(--border)] ${sidebarCollapsed ? "p-3 md:p-2" : "p-3"}`}>
      <button
        type="button"
        onClick={() => onSelectTab("account_settings")}
        title={`${activeUser.name} • ${currentRole} — Tài khoản`}
        className={`w-full flex items-center gap-3 rounded-xl border transition-colors text-left ${
          activeTab === "account_settings"
            ? "bg-[var(--accent)]/10 border-[var(--accent)]/20"
            : "bg-[var(--surface-elevated)]/50 border-[var(--border)]/50 hover:bg-[var(--surface-elevated)] hover:border-[var(--text-faint)]"
        } ${sidebarCollapsed ? "p-2.5 md:p-2 md:justify-center" : "p-2.5"}`}
      >
        {activeUser.avatar ? (
          <img
            src={activeUser.avatar}
            alt={activeUser.name}
            className="w-9 h-9 rounded-full object-cover border border-[var(--border)] shrink-0"
          />
        ) : (
          <div className="w-9 h-9 rounded-full border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--text-muted)] flex items-center justify-center text-xs font-bold uppercase shrink-0">
            {activeUser.name.charAt(0) || "?"}
          </div>
        )}
        <div className={`text-xs min-w-0 flex-1 ${sidebarCollapsed ? "md:hidden" : ""}`}>
          <p className="font-bold text-[var(--text)] truncate">{activeUser.name}</p>
          {/* Chức danh đã chứa role ("Quản Trị Viên Hệ Thống (Admin)") — in thêm role phía trước là
              lặp "ADMIN • ... (ADMIN)". Chỉ rơi về tên role khi chưa đặt chức danh. */}
          <p className="text-[var(--accent-text)] text-2xs font-bold truncate">
            {activeUser.customRoleTitle || currentRole.toUpperCase()}
          </p>
        </div>
        <ChevronRight
          className={`w-4 h-4 text-[var(--text-faint)] shrink-0 ${sidebarCollapsed ? "md:hidden" : ""}`}
        />
      </button>
    </div>
  </aside>
);
