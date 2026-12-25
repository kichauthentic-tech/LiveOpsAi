---
name: report-data-architect
description: Design, audit or build the reporting side of LiveOps AI — report templates by cooperation scope (live only / live + ads + affiliate / whole shop), brand-facing report vs internal analysis, Dashboard, weekly/monthly report, and the raw-data files (TikTok Shop, Shopee) that feed them. Use when the user asks to add, cut or change a report page, metric, dashboard block or raw-data file, to plan a report template for an account, to ask "which data do we need for X", or to judge whether a number belongs in the brand report or in internal analysis. For learning to read or present a finished report use report-coach instead.
---

# Kiến trúc report & dữ liệu

Trả lời tiếng Việt, câu ngắn. Đọc `WORKSPACE_DESIGN.md` trước; quyết định mới hơn ở đó thắng file này.

## Trạng thái (2026-12-26)
Đã build: report gửi brand kể theo câu chuyện, 5 trang (nút "Gửi brand"), màn "Nội bộ" (Phân tích, Tra số), 3 file TikTok và 4 file Shopee mới, khối "vì đâu" ở
Dashboard. User đã chê hai bản trước vì xếp lại số cũ và toàn bảng: mỗi khối phải là một hình + một câu có kết luận.
26/12 user thấy rối vì thêm quá nhiều ⇒ không thêm khối, file hay nút cho tới khi user chốt report mẫu Franklin TikTok T11.
Bản đồ code: `lib/report/reportLayout.ts` (trang của từng mẫu), `story.ts` (tách mức đổi ra tiền), `brandHighlights.ts` (việc tháng sau),
`components/brand-workspace/report/StoryPages.tsx` (5 trang), `CompactPages.tsx` (trang việc + trang kết luận), công tắc ở `BrandMonthlyReport.tsx`.

## Quy trình cho mọi yêu cầu
1. **Ai đọc?** Brand, đội YFB, hay sếp. Một khối chỉ phục vụ một người đọc.
2. **Trả lời câu gì, và đổi được việc gì?** Không nêu được việc sẽ đổi ⇒ không thêm.
3. **Dịch vụ nào cần?** Tra `references/templates.md`. Phạm vi lấy từ `reportScopeOf` (CRM → Hợp đồng), không đoán theo "có file hay không".
4. **Số lấy từ đâu?** Tra `references/data-map.md`: file đang có, cột chưa đọc, hay phải thêm file. Ưu tiên cột chưa đọc của file đang có.
5. **Số đó đã có ở màn khác chưa?** Mỗi khái niệm một hàm, một nơi nhập (`WORKSPACE_DESIGN.md` §5.5).
6. **Kiểm trên số thật** trước khi đề xuất hay báo xong: cộng kênh phải ra Total GMV, so với Seller Center, thử ít nhất một account mỗi phạm vi.

## Brand hay nội bộ
| Vào report brand | Chỉ ở phân tích nội bộ |
|---|---|
| Kết quả so mục tiêu theo từng dịch vụ YFB nhận | Phân rã GMV/giờ, 19 Key Metrics đầy đủ |
| So tháng trước và trung bình 3 tháng, cùng số ngày | Host, xếp hạng người, cặp host và khung giờ |
| 3 điểm nổi bật, 3 vấn đề, cách khắc phục, ai làm | Khung giờ peak / thấp, bảng phiên |
| Kế hoạch tháng sau, điều cần brand duyệt | Sản phẩm đẩy / sửa / bỏ, khuyến mãi giữ / đổi / dừng, khách mới / cũ |
| Tiền hoàn, huỷ (chỉ account Vận hành shop) | Traffic, video, thẻ sản phẩm, creator, sức khoẻ shop |

Phân tích nội bộ viết theo **câu hỏi → số → một câu kết luận → một việc**. Việc được chọn mới đi sang trang kế hoạch của report brand.

## Luật đã chốt, không tự đổi
- Không cộng số hiệu suất giữa hai sàn. Mỗi sàn một report.
- Dashboard chỉ có số; diễn giải ở nơi khác. Mỗi phát hiện: một biểu đồ và một câu.
- Đổi dưới 10% không tô màu, không kết luận. Tháng chưa đủ ngày thì so cùng số ngày.
- Với brand: gọi "phiên", "YFB"; Shopee gọi "Sales". Không phí, điều khoản, giá host, câu về AI hay câu tự giới thiệu file.
- Khuyến mãi là phạm vi của brand: chỉ trình số, không khuyến nghị (account toàn shop: đang chờ user chốt).
- Chữ report song ngữ bằng `t(vi, en)`.
- Không thêm ô nhập bắt buộc. Thiếu dữ liệu thì ẩn khối, không để trang toàn dấu gạch.
- Chưa nối TikTok API (user chốt 12/2026); dữ liệu vào bằng file.
- Không đề lại các ý đã bỏ: grep `docs/WORKSPACE_HISTORY.md` và mục "Đề xuất đã bỏ" trong memory trước khi đề xuất.

## Thêm một loại file dữ liệu
1. Dump cột từ file thật (`python3 -I`, openpyxl), giữ cả bản tiếng Việt và tiếng Anh vì Seller Center xuất theo ngôn ngữ giao diện.
2. Nhận loại file bằng **tên sheet và cột**, không bằng tên file (mẫu: `detectShopeeShopKind`).
3. Migration nới check `report_type` (mẫu `0193`), idempotent; user tự dán SQL.
4. **Tổng hợp ngay lúc upload** vào `summary` (mẫu `buildProductListAgg`), tránh tải hàng nghìn dòng mỗi lần mở report.
5. File có tên, số điện thoại, địa chỉ khách: chỉ lưu số tổng, không lưu dòng.
6. Test parser bằng mẫu đã xoá dữ liệu thật. Repo public: không commit file mẫu, doanh số, phí.

## Khi xem Seller Center
Chỉ đọc. Gặp CAPTCHA, màn hình yêu cầu mật khẩu hay trang chặn lưu lượng thì dừng và nhờ user tải file.

## Cuối việc
Cập nhật `references/` nếu biết thêm cột, bẫy hay quyết định; rồi `WORKSPACE_DESIGN.md`.
