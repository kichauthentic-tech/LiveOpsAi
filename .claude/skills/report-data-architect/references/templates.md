# Mẫu report theo dịch vụ

Dịch vụ là công tắc, không phải 3 mẫu cứng: bật dịch vụ nào thì thêm phần đó. Khai ở CRM → Hợp đồng
(`ServiceKey` trong `src/lib/commercial/terms.ts`: live, ads, affiliate, `shop_ops` = "Vận hành shop"), report đọc qua `reportScopeOf`.

| Phạm vi | Report brand | Phân tích nội bộ thêm |
|---|---|---|
| Khung chung | Tổng quan · Tăng trưởng · Nổi bật và vấn đề · Kế hoạch tháng sau | |
| + Livestream | Livestream | GMV do đâu · khung giờ · sản phẩm · host · khuyến mãi |
| + Ads | Quảng cáo | Chiến dịch và loại ngày nào hiệu quả |
| + Affiliate | Affiliate | Creator nào book tiếp |
| + Vận hành shop | Kênh bán · Khách, khuyến mãi, vận hành | Khách mới/cũ · video và thẻ sản phẩm · rủi ro shop |

Số trang bản gọn: chỉ live 5, thêm Ads + Affiliate 7, vận hành shop 9 (`brandPages`). Phạm vi từng account xem ở CRM, không đoán.

## Trang của mẫu Đầy đủ (mặc định)
- TikTok, `report/theme.ts` `SECTIONS`: summary, keymetrics, nmv (đang tắt), shop, why, products, people, ads, affiliate, next.
- Shopee, `ShopeeMonthlyReportTabs.tsx`: thêm growth, channels, promo.
- Ẩn/hiện trang: `visibleSections` / `shown(id)` ở `MonthlyReportTabs.tsx` và `ShopeeMonthlyReportTabs.tsx`, theo mẫu + dịch vụ + có số hay không.

## Dashboard và Report Tuần
- Account chỉ live: giữ nguyên. Account toàn shop: thêm GMV theo kênh so KPI, huỷ và hoàn, Ads và affiliate, sức khoẻ shop.
- `TreeSection` và `SlotSuggestions` (`dashboard/period/brandExtras.tsx`) là phân tích, đề xuất chuyển khỏi Dashboard.
- `BrandWeeklyReport` (chế độ "Tuần" trong Report Tháng) là bản thứ hai của Report Tuần, đề xuất bỏ.
