// Tên tiếng Anh cho chữ do file sàn (giao diện tiếng Việt) ghi: nguồn truy cập, trạng thái, loại chiến dịch. Chỉ dùng khi report bật EN;
// tên chưa có trong bảng thì giữ nguyên tên của sàn.
import { t } from "../displayLang";

const EN: Record<string, string> = {
  "cửa hàng": "Shop page", "đề xuất": "Recommendations", "khuyến nghị": "Recommendations", "tìm kiếm": "Search", "khuyến mãi": "Promotions", "trang trưng bày": "Creator showcase",
  "giỏ hàng": "Cart", "đơn mua của tôi": "My purchases", "mua hàng của tôi": "My purchases", "trang chủ shopee live": "Shopee Live home", "thẻ live": "Live tab", "khác": "Other",
  "thẻ sản phẩm": "Product card", "tiếp thị liên kết": "Affiliate marketing", "tất cả": "All",
  "đang diễn ra": "Ongoing", "tạm dừng": "Paused", "đã dừng": "Stopped", "đã kết thúc": "Ended", "sắp diễn ra": "Upcoming",
  "tối ưu lượt xem": "Views optimisation", "giá thầu tự động": "Auto bidding", "giá thầu thủ công": "Manual bidding", "quảng cáo tự động": "Auto keywords",
  "combo khuyến mãi": "Bundle deal", "mua kèm deal sốc": "Add-on deal"
};

export const platformName = (n: string): string => t(n, EN[n.trim().toLowerCase()] ?? n);
