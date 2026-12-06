import { PermissionDefinition } from "../types";

// Nhãn + mô tả của từng PermissionKey cho lưới Ma Trận Phân Quyền. Dữ liệu tĩnh của app (trước
// 2026-10-02 nằm ở src/data/mockData.ts dù chẳng có gì là mock). Bất biến key ↔ nav item: types.ts.
//
// Mô tả = ĐÚNG những màn công tắc này mở trong menu (appNav.ts), không hơn (audit người mới 2026-10-04: bản cũ
// còn hứa "ghim SKU, chạy kịch bản live", "kiểm kê thiết bị bằng mã QR", "chấm điểm skill" — đều đã gỡ hoặc chưa
// từng có). Đổi gate trong appNav.ts thì sửa câu ở đây theo.
export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  {
    key: "manage_sessions",
    label: "Kế hoạch, ca và số liệu",
    category: "Vận hành",
    description: "Mở Dashboard, Sổ Ca, Báo Cáo Tuần, Leader Board và phát hành Report Tháng."
  },
  {
    key: "manage_month_plan",
    label: "Kế Hoạch Tháng",
    category: "Vận hành",
    description: "Mở Kế Hoạch Tháng: nhập cam kết tháng, lập lưới ca + target, chốt kế hoạch để mở ca chờ đăng ký."
  },
  {
    key: "manage_calendar",
    label: "Bảng Vận Hành",
    category: "Vận hành",
    description: "Mở Bảng Vận Hành: ca hôm nay/tuần, lịch theo phòng live, mở ca chờ đăng ký."
  },
  {
    key: "manage_roster",
    label: "Điều Phối Lịch Live",
    category: "Nhân sự",
    description: "Mở Điều Phối Lịch Live: giờ cam kết + giờ phòng hờ từng kênh, mở lịch tháng sau, hạn đăng ký theo tháng, xếp nháp host/trợ, kiểm luật giờ làm, công bố lịch tuần, đổi người/dời ca có ghi lý do."
  },
  {
    key: "manage_talents",
    label: "Talent Pool",
    category: "Nhân sự",
    description: "Mở Talent Pool (thêm/sửa hồ sơ host và trợ live, rate, gợi ý ghép host bằng AI) và Review Đội Live."
  },
  {
    key: "manage_studios_gear",
    label: "Studios & Gear",
    category: "Vận hành",
    description: "Mở Studios & Gear: phòng live và thiết bị gắn với từng phòng."
  },
  {
    key: "manage_crm_projects",
    label: "CRM và hợp đồng",
    category: "Kinh doanh",
    description: "Mở CRM: thông tin brand và Hợp đồng & giá (cách thu phí, giá, hợp đồng + giờ cam kết, phòng live mặc định)."
  },
  {
    key: "manage_tiktok_api",
    label: "TikTok API",
    category: "Hệ thống",
    description: "Mở màn kết nối TikTok Shop. Chưa dùng được: đang chờ TikTok cấp quyền."
  },
  {
    key: "manage_users_permissions",
    label: "Phân quyền và tài khoản",
    category: "Hệ thống",
    description: "Mở Phân Quyền & Role: tạo tài khoản, đổi quyền theo vai trò hoặc từng người, xem nhật ký."
  }
];
