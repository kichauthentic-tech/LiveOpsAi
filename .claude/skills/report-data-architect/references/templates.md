# Mẫu report theo dịch vụ

Dịch vụ là công tắc, không phải 3 mẫu cứng: bật dịch vụ nào thì thêm phần đó. Khai ở CRM → Hợp đồng
(`ServiceKey` trong `src/lib/commercial/terms.ts`: live, ads, affiliate, `shop_ops` = "Vận hành shop"), report đọc qua `reportScopeOf`.

## Report gửi brand: 5 trang cố định
| Trang | Trả lời | Khối bật theo dịch vụ |
|---|---|---|
| Kết quả | GMV so tháng trước, livestream so target | |
| Vì sao | GMV đổi bao nhiêu tiền do lượt khách, tỷ lệ mua, giá trị đơn; livestream do giờ, views, CTR, CTOR, AOV | Shopee: người mua mới / cũ |
| Do kênh nào | Livestream, video, creator, Product card tăng giảm bao nhiêu tiền; khách bỏ ở bước nào | Ads khi có dịch vụ Ads |
| Do sản phẩm nào | Mã kéo lên/xuống; bấm nhiều mua ít; dễ mua mà ít người thấy | Số khuyến mãi khi vận hành shop |
| Tháng sau làm gì | 3 việc: vấn đề, cách làm, ai làm, số cần đạt; GMV/giờ cần đạt | |

Dịch vụ chỉ đổi khối bên trong trang (`BRAND_PAGES`, `StoryPages.tsx`). Phạm vi từng account xem ở CRM, không đoán.
Phân tích nội bộ (`ANALYSIS_PAGES`) có thêm: khung giờ và host, tiền đang hụt theo SKU, mã bị hoàn nhiều, livestream hay cả shop.

## Trang của bản đủ trang (Nội bộ → Tra số; brand chỉ thấy ở report đã phát hành trước T12/2026)
- TikTok, `report/theme.ts` `SECTIONS`: summary, keymetrics, nmv (đang tắt), shop, why, products, people, ads, affiliate, next.
- Shopee, `ShopeeMonthlyReportTabs.tsx`: thêm growth, channels, promo.
- Ẩn/hiện trang: `visibleSections` / `shown(id)` ở `MonthlyReportTabs.tsx` và `ShopeeMonthlyReportTabs.tsx`, theo mẫu + dịch vụ + có số hay không.

## Dashboard và Report Tuần
- Account chỉ live: giữ nguyên. Account toàn shop: thêm GMV theo kênh so KPI, huỷ và hoàn, Ads và affiliate, sức khoẻ shop.
- `TreeSection` và `SlotSuggestions` (`dashboard/period/brandExtras.tsx`) là phân tích, đề xuất chuyển khỏi Dashboard.
- `BrandWeeklyReport` (chế độ "Tuần" trong Report Tháng) là bản thứ hai của Report Tuần, đề xuất bỏ.
