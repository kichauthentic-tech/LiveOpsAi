# Bản đồ dữ liệu (đọc từ file thật và Seller Center, 2026-12-24)

Trạng thái: ĐANG = app đã nhận · THÊM CỘT = đã nhận nhưng còn cột hữu ích chưa đọc · MỚI = app chưa nhận · CẮT = đề xuất bỏ.
Đường menu ghi theo lần xem 23/12, có thể đổi.

## TikTok Shop
| File | Trạng thái | Trả lời câu gì | Ghi chú |
|---|---|---|---|
| Creator Live Performance | ĐANG | Từng phiên live | Nguồn chính của trang live |
| Shop Analytics | ĐANG, THÊM CỘT | Cả shop theo ngày: GMV từng kênh, đơn, khách, hoàn, khách truy cập | Nguồn đúng cho **mọi** số theo kênh, kể cả thẻ sản phẩm |
| product_list (175 cột) | ĐANG | SKU: phễu, kênh bán, hoàn | Phễu đọc ở `productFunnel.ts` (24/12). Lượt hiển thị / bấm của LIVE shop nằm ở khối nhà sáng tạo ⇒ không tách live với video. Tổng "GMV thẻ sản phẩm" của file này **thấp hơn** Shop Analytics ở nhiều shop ⇒ không dùng làm số kênh |
| shop_promotion | ĐANG | Từng chương trình khuyến mãi | GMV các chương trình chồng nhau, không cộng |
| Ads: LIVE và Product GMV Max theo ngày | ĐANG | Chi, ROI | GMV của GMV Max gần bằng Total GMV, ROI không phải phần Ads mang thêm |
| affiliate_live_analysis | ĐANG | Phiên live của creator | |
| live_performance_core_stats | CẮT | | Report Tháng không dùng |
| live_analysis | CẮT cùng `BrandWeeklyReport` | | Chỉ `weeklySlice.ts` đọc |
| Video Performance List (32 cột) | ĐANG (25/12, 0263) | Video nào ra đơn, bấm vào live, tỷ lệ xem hết | Phân tích → Video → Chi tiết → Xuất. Một dòng mỗi video, tổng cả kỳ |
| Product Card Traffic Stats (16 cột), tùy chọn | ĐANG (25/12, 0263) | Phễu thẻ sản phẩm: xem → bấm → giỏ → mua | Có dòng theo ngày |
| Transaction_Analysis_Creator_List (22 cột) | ĐANG (25/12, 0263) | GMV từng creator theo live / video / thẻ, hoàn, mẫu | Dòng đầu dưới tiêu đề là **giải thích cột**, phải bỏ. Kỳ chỉ nằm ở tên file. Không đọc hoa hồng |
| Khách mới/cũ, giao hàng, đánh giá, chat | MỚI, chưa thấy nút xuất | Kịch bản cho nhóm khách nào, rủi ro shop | Chỉ xem trên màn hình |
| Sample_Analysis, `<shop>_<roomId>_product` , La bàn dữ liệu, Product_Traffic_Shop | Chưa cần | | Nhiều file, ít đổi quyết định |

Chỉ xem được trên màn hình, hữu ích khi phân tích: LIVE → Tối ưu (so shop cùng ngành làm tốt), LIVE → nguồn người xem, Tăng trưởng (ACE).

## Shopee
| File | Trạng thái | Trả lời câu gì | Ghi chú |
|---|---|---|---|
| 4 file Live (overview, daily, live_list, product_list) | ĐANG | Phiên live | live_list là ảnh chụp, tải lại có thể mất phiên cũ |
| shop-stats (12 sheet) | ĐANG | Đặt / xác nhận / thanh toán, huỷ, hoàn, người mua mới / hiện tại, nguồn | Doanh số "đặt" gồm cả đơn sau đó bị huỷ; luôn nhìn cùng số huỷ. Bản tiếng Việt và tiếng Anh khác tên cột |
| Voucher, Discount, Composition, Product Card | ĐANG | Khuyến mãi, cơ cấu, SKU | |
| 3 file Ads | ĐANG | Live Ads, Shop, Product | |
| In_Shop_Flash_Sale_Metrics, tùy chọn | ĐANG (24/12, 0263) | Flash Sale của shop: đơn, người mua, hiển thị | |
| AMSAffiliatePerformance (.csv, 11 cột) | ĐANG (25/12, 0263) | KOL nào ra đơn, ai ngừng, ai mới | File không ghi tháng; chỉ giữ 3 tháng; không lưu hoa hồng, ROI |
| traffic_overview, tùy chọn | ĐANG (24/12, 0263) | Khách vào shop: mới / cũ, thoát ngay, thời gian xem | Tên cột tiếng Anh |
| productoverview, tùy chọn | ĐANG (24/12, 0263) | Khách xem → giỏ → đặt → xác nhận | Khách tính theo từng ngày, cộng ngày thì trùng người |
| Order.all (62 cột) | ĐANG (25/12, 0263) | Lý do hủy, khách bỏ hẳn hay đặt lại, sản phẩm hay bị hủy | Có thông tin cá nhân: đếm trong trình duyệt, chỉ lưu số tổng. Giờ đặt, tỉnh chưa dùng |
| parentskudetail (40 cột), tùy chọn | ĐANG (24/12, 0263) | Giỏ hàng, chuyển đổi, mua lại, giá kém cạnh tranh theo SKU | |
| Sức khoẻ shop (điểm phạt, đơn không thành công, giao trễ, phản hồi) | MỚI, chỉ xem màn hình | Shop có bị phạt không | |

## Bẫy
- Số TikTok: Shop Analytics ghi số trần; product_list và khuyến mãi dùng dấu chấm nghìn và "₫". Đọc sai là lệch 1.000 lần mà không báo lỗi.
- Tên cột đổi theo thời gian (vd "GMV nhờ video của nhà sáng tạo" thành "GMV đến từ video liên kết"). Sau khi đọc, cộng các kênh phải gần 100% Total GMV.
- File phủ nhiều tháng làm hỏng so sánh tháng. Mỗi tháng một file, từ ngày 1.
- Người xem và người mua là số không trùng: không cộng theo ngày, không trừ hai bản luỹ kế. Các số cộng dồn (GMV, đơn, chi) trừ được để ra số tuần.
- Listing quà tặng làm phồng doanh số, số món và người mua. Shopee có lớp tách riêng (`shop.gift`).
- Tiền hoàn trong kỳ thuộc cả đơn của kỳ trước ⇒ tỷ lệ hoàn chỉ là ước tính.
- PDF đã xuất không tự sửa khi app sửa lỗi; đối chiếu ngày xuất trước khi trích lại số.

## Cập nhật theo tuần (đề xuất)
Xuất luỹ kế từ ngày 1 tới Chủ nhật. Hiện app thay bản cùng tháng nên mất bản tuần trước; muốn có số tuần cho file không có dòng theo ngày
(video, creator, SKU) phải giữ bản từng tuần rồi lấy hiệu.
