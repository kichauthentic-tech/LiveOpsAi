---
name: cap-nhat-so-lieu-thang
description: Tự vào TikTok Shop Seller Center hoặc Shopee Seller Centre lấy đủ số liệu một tháng của một brand, đối chiếu rồi nhập vào app để màn Analytics và Report Tháng có số. Dùng khi user nhắn "cập nhật số liệu <brand>", "nhập data <brand>", "đã đăng nhập <brand>" sau khi hẹn lấy số, "lấy số tháng này", "tồn kho tháng", hoặc khi màn Analytics (tên cũ Toàn Cảnh Tháng) báo "Chưa có". TikTok: VERA, CROCS, FUJIWA, FRANKLIN. Shopee: VERA, FRANKLIN.
---

# Cập nhật số liệu tháng

User chỉ làm ba việc: đăng nhập đúng shop trên Chrome, xem bảng tóm tắt, trả lời "lưu". Mọi việc còn lại Claude làm.
Trả lời tiếng Việt, câu ngắn.

## Chạy ở đâu
App chính (bản production) hoặc app mở bằng `preview_start` từ `main` đều được, cùng ghi vào một DB công ty.
Nhập bằng đúng màn của app, không ghi thẳng DB.

## Sáu lượt đăng nhập
Mỗi shop một tài khoản, làm xong shop này mới xin shop kế: TikTok VERA, CROCS, FUJIWA, FRANKLIN; Shopee VERA, FRANKLIN. User đã đăng nhập shop nào thì làm shop đó trước.
Riêng file Creator Live Performance nằm ở trang streamer, đăng nhập bằng **tài khoản TikTok live của brand**, không phải tài khoản Seller Center: xin user đăng nhập thêm khi tới file này. Đừng bắt user đăng nhập khi tháng đó đã đủ file.

## Khi nào chạy
Ngày 1 (tháng vừa xong) và ngày 15 (nửa tháng đang chạy). **Tồn kho chỉ giữ 1 tháng trên TikTok**: trễ quá là mất, không lấy lại được.
Shop Analytics, khuyến mãi, sản phẩm vẫn lấy lại được sau đó.

## Luật
- Seller Center: chỉ xem và xuất file. Không sửa tồn, không bấm "Về lại hàng", không đổi khuyến mãi, không đổi tài khoản đăng nhập.
- Gặp trang đăng nhập, CAPTCHA, mã xác minh: dừng, nhờ user làm trên chính tab đó.
- Kiểm **tên shop** ở góc phải trước khi lấy số. Sai shop thì dừng, nhờ user đổi.
- Không ghi vào app khi user chưa trả lời "lưu". Một lần "lưu" chỉ cho các file trong bảng tóm tắt vừa gửi.
- Repo công khai: không commit file tải về, không đưa doanh số vào commit hay PR. Không giữ mã đơn, tên khách.
- Không đoán. Số không thấy trên Seller Center thì ghi "chưa có".

## Lấy ở đâu
Gốc: `https://seller-vn.tiktok.com`. Địa chỉ có thể đổi, khi đó tìm theo tên menu.

| File | Trang | Kỳ chọn | Vào mục nào của app | Cho dòng nào |
|---|---|---|---|---|
| Shop Analytics (`Shop_Performance_…xlsx`, trước 26/12/2026 tên `Shop Analytics_Key metrics_…`) | `/compass/data-overview`, Xuất | cả tháng, theo ngày | Dữ Liệu Gốc → Shop Analytics | GMV, đơn, khách, voucher sàn |
| Shop Promotion List | `/compass/promotion-analytics`, Xuất | cả tháng | Dữ Liệu Gốc → Khuyến Mãi | Giảm giá, voucher, combo, quà, flash sale |
| Product List | `/compass/product-analysis`, Xuất | cả tháng | Dữ Liệu Gốc → Sản Phẩm | Hàng bán được, để biết hàng nào hết là đáng nói |
| Creator Live Performance (`Creator-Live-Performance_…xlsx`) | `https://shop.tiktok.com/streamer/compass/live-performance/view`, Xuất. Trang tự nhảy sang `business.tiktokshop.com` là chưa đăng nhập | cả tháng, từ ngày 1 | Menu Agency → Chốt số ca (không tải ở Dữ Liệu Gốc) | Số từng ca, phiên live của Report Tháng |
| Live Analysis (`Live Analysis….xlsx`) | `/compass/live-analysis/live-details`, tab **Tài khoản kết nối**, Xuất | cả tháng | Dữ Liệu Gốc → Live Analysis | Cột đối chiếu của Report Tuần |
| Live Analysis — Affiliate (cùng khuôn file) | cùng trang, tab **Tài khoản liên kết**, Xuất | cả tháng | Dữ Liệu Gốc → Live Analysis — Affiliate | Phiên live của creator affiliate: kế hoạch Affiliate, mục Affiliate của Chốt tháng |
| Ads theo ngày ("Campaign overview data") | `/ads-creation`, chọn kỳ bằng lịch, bấm nút tải xuống (không cần vào TikTok Ads Manager) | cả tháng, theo ngày | Nhập Ads | Ads |
| Lịch sử tồn kho | `/product/stock`, chạy `scripts/stock_history.js` | tối đa 30 ngày gần nhất | Dữ Liệu Gốc → Tồn kho | Hàng |
| Nguồn khách của Thẻ sản phẩm | `/compass/product-card-analytics`, chạy `scripts/traffic_sources.js` (nút Xuất không có nguồn) | cả tháng, trang chỉ giữ khoảng 3 tháng | Dữ Liệu Gốc → Nguồn khách | Tab Nguồn khách |
| Khách hàng | `/compass/user-analytics`, chạy `scripts/customers.js` (trang không có nút Xuất) | cả tháng, trang chỉ giữ khoảng 4 tháng | Dữ Liệu Gốc → Khách hàng | Tab Khách hàng |
| Campaign sàn (`campaign-san_TikTok_…csv`) | `/promotion/campaign-tools/management` rồi `/workbench/campaign?lang=vi-VN`, chạy `scripts/campaign_san.js` ở cả hai | tháng cần lấy, tự kèm các đợt trước đó 100 ngày | Dữ Liệu Gốc → Campaign sàn | Campaign sàn |
| Đơn từng ngày (`don-tung-ngay_TikTok_…csv`) | `/compass/promotion-analytics` rồi `/compass/promotion-analytics/program?shop_region=VN&tab=flash_sale_program`, chạy `scripts/promo_days.js` ở cả hai (sàn không có nút xuất) | cả tháng, trang chỉ giữ 90 ngày | Dữ Liệu Gốc → Đơn từng ngày | Nút Đơn từng ngày của Analytics: mỗi khuyến mãi mỗi ngày bao nhiêu đơn |
| Đơn hàng (`Tất cả đơn hàng-…csv`) | `/order`, Bộ lọc "Thời gian đã tạo" đúng tháng, tab Tất cả, Xuất CSV | đúng một tháng | Dữ Liệu Gốc → Đơn hàng | Khách đặt giờ nào, trả bao nhiêu, vì sao hủy |
| Quyết toán (`income_…xlsx`) | `/finance/transactions`, Đã quyết toán, Xuất | đúng một tháng (sàn cho tối đa 90 ngày) | Dữ Liệu Gốc → Phí sàn | Phí sàn |
| Creator affiliate (`Transaction_Analysis_Creator_List_<từ>-<đến>.xlsx`) | `/compass/affiliate-transaction-analysis`, bảng **Chi tiết** (ô chọn kỳ riêng, không theo ô kỳ phía trên), Tùy chỉnh từ ngày 1, tab Nhà sáng tạo, Xuất | đúng một tháng, từ ngày 1, giữ nguyên tên file (sàn cho 180 ngày gần nhất) | Dữ Liệu Gốc → Creator affiliate | Màn Affiliate: lượt xem, lượt nhấp, ai có khách nhấp mà chưa ra đơn. Tổng GMV phải bằng "GMV nhờ nhà sáng tạo" trên trang |
| Video affiliate (`Transaction_Analysis_Video_List_<từ>-<đến>.xlsx`) | cùng trang và cùng bảng **Chi tiết** với Creator affiliate, tab Video, Xuất | như Creator affiliate | Dữ Liệu Gốc → Video affiliate | Màn Affiliate, tab Video và live: tên, ngày đăng, lượt xem, lượt nhấp, video có khách nhấp mà chưa ra đơn |
| Live affiliate (`Transaction_Analysis_Live_List_<từ>-<đến>.xlsx`) | cùng chỗ, tab Buổi LIVE, Xuất | như Creator affiliate | Dữ Liệu Gốc → Live affiliate | Màn Affiliate, tab Video và live: mỗi creator live bao nhiêu, ra được gì |
| Đơn affiliate (`affiliate_orders_….csv`) | Trung tâm liên kết → Đơn hàng liên kết (`https://affiliate.tiktok.com/product/order?shop_region=VN`), Xuất đơn hàng, chọn kỳ **trong hộp xuất** (mở sẵn 3 tháng), theo "Thời gian tạo đơn hàng", không lọc gì thêm | đúng một tháng, từ ngày 1 | Dữ Liệu Gốc → Đơn affiliate | Màn Affiliate: creator, hủy trả, hoa hồng |

- Hai file Live Analysis cùng tên, cùng cột: xuất xong ghi lại ngay file nào của tab nào. Mở file xem tài khoản: chỉ có tài khoản shop là Live Analysis, có creator ngoài là Live Analysis — Affiliate. Thả nhầm mục thì số affiliate lẫn vào số shop.
- Creator Live Performance: **user tự tải**, trang này cần đăng nhập bằng tài khoản TikTok live. Đừng mở trang, đừng xin đăng nhập: xem Downloads có file đúng tháng chưa, có thì đối chiếu như file khác, chưa có thì ghi "chờ user tải" trong bảng tóm tắt.
- Creator Live Performance: file theo tháng hay rụng ngày đầu tháng, nên so phiên đầu tiên trong file với ca ngày 1 trong app. Không để hai file phủ cùng một tháng, report đọc cả hai là đếm đôi.
- Mục "Live Performance" (`Live Performance Core Stats_…xlsx`, `/compass/live-analysis`) **không cần lấy**: không màn nào dùng.

**Campaign sàn** (hai sàn cùng một script, chỉ xem):
- Mở trang thứ nhất, dán cả `scripts/campaign_san.js` vào `javascript_tool`, gọi `await campaignSan.read()`. Sang trang thứ hai **trong cùng tab**, dán lại, `read()` lần nữa, rồi `campaignSan.save("2026-12")`. Script báo thiếu trang nào thì mở trang đó.
- Chỉ đóng tab khi đã thấy file trong Downloads: đóng sớm thì mất file và phải đọc lại.
- Trang mở chậm (TikTok khoảng 5 giây, Shopee có lúc hơn 10 giây). Báo "Không thấy…" thì đợi thêm rồi gọi lại, đừng kết luận là không có campaign.
- Số to trên bảng điều khiển chiến dịch của TikTok là doanh số **cả shop** trong đợt, không phải của campaign. Đơn thật của voucher sàn nằm ở ô "Chiến dịch phụ"; đợt nào ô đó trống thì file ghi "Sàn không có số", app không ghi 0 đơn.
- Không bấm Đăng ký, Quản lý, Phê duyệt, Xác nhận, Đặt mục tiêu, Bật / Tắt khung Flash Sale. "Chờ xác nhận" chỉ báo user: giá campaign sàn có thể đè giá scheme, shop có khi cố ý không nhận.

Giờ live, doanh số phiên và chiến dịch đã có sẵn trong app (Sổ Ca, Kế Hoạch Tháng), không cần lấy.
Trong ô chọn ngày của Seller Center, ngày cuối trên địa chỉ trang là **ngày không tính**: `2026-11-01|2026-12-01` là tới hết 30/11. File Shop Promotion List cũng ghi kỳ kiểu này: `~ 2026-12-27` là tới hết 26/12.

**Chọn kỳ trên TikTok.** Live Analysis và Khuyến mãi bỏ qua kỳ ghi trên địa chỉ, mở ra là 7 ngày: bấm ô kỳ → Tháng → chọn tháng, đọc lại ô kỳ rồi mới Xuất. Product List thì nhận kỳ trên địa chỉ.

### Shopee (VERA, FRANKLIN)
Màn Shopee có khung riêng, khai ở `SHOPEE_TIMELINE` theo đúng số Shopee có: doanh số theo bốn kênh, lượt nhấp theo nguồn, chuyển đổi, Ads ba loại, Flash Sale, khuyến mãi, voucher. Đừng bê khung TikTok sang.
Gốc: `https://banhang.shopee.vn`. Bước chạy, luật và cách đối chiếu giống TikTok.

| Số | Trang | Vào mục nào của app | Cho dòng nào |
|---|---|---|---|
| Shop Stats (`…shopee-shop-stats…xlsx`) | Phân tích bán hàng → Tổng quan (`/datacenter/overview`) | Dữ Liệu Gốc → nhóm cả shop | Doanh số theo kênh, lượt nhấp, chuyển đổi, bán qua Ads, tab Nguồn khách, tab Khách hàng |
| Sales Composition (`sales_composition_…xlsx`) | Phân tích bán hàng → Doanh số → Chi tiết doanh số (`/datacenter/sales/composition`) | Dữ Liệu Gốc → nhóm cả shop | Doanh số khách mới, khách quen và tầm giá ở tab Khách hàng; Report Tháng |
| Sản phẩm cả shop (`producttraffic_Product_Card…xlsx`) | Phân tích bán hàng → Hiệu quả của sản phẩm → Lưu lượng truy cập sản phẩm (`/datacenter/product/traffic?tab=product`), nút Theo sản phẩm | Dữ Liệu Gốc → nhóm cả shop | Sản phẩm của Report Tháng |
| Tổng quan tháng (`overview-v2_1m_…csv`) | Kênh Marketing → Live & Video (`/creator-center/insight/live`), tab Tổng Quan, Tải dữ liệu | Dữ Liệu Gốc → nhóm LIVE, Tổng quan tháng | Report Tháng, Chốt tháng |
| Theo ngày (`export-sc__1m_…csv`) | cùng trang, tab Xu hướng, Tải dữ liệu | Dữ Liệu Gốc → nhóm LIVE, Theo ngày | Report Tháng, Dashboard, Chốt tháng |
| Live List (`…live_stream_list_export…xlsx`) | cùng trang, tab Danh Sách Livestreams, Tải dữ liệu | Menu Agency → Chốt số ca (không tải ở Dữ Liệu Gốc) | Số từng ca, Report Tháng |
| Sản phẩm (Shopee) (`…live_product_list_export…xlsx`) | cùng trang, tab Danh Sách Sản Phẩm (`/creator-center/insight/live/product-list`), Tải dữ liệu | Dữ Liệu Gốc → nhóm LIVE, Sản phẩm (Shopee) | Report Tháng |
| Ba file Ads theo chiến dịch (`Shopee-Ads-Overall-Data…`, `Shop+-Ads-Overall-Data…`, `Shopee-Live-Ads-Overall-Data…csv`, hoặc tên tiếng Việt "Dữ liệu … Dịch vụ Hiển thị …") | Dịch vụ Hiển thị (`/portal/marketing/pas/index`), kéo xuống Hiệu quả, chọn kỳ từ ngày 1, nút Tải dữ liệu ở từng tab Dịch vụ Hiển thị Sản Phẩm, Shop+, Livestream. Tab Shop+ chọn "Dữ liệu DVHT Shop+", không chọn "cấp độ từ khóa" | Nhập Ads, sàn Shopee, ô chọn file, thả cả ba | Trang Quảng cáo của Report Tháng |
| Ads theo ngày | Dịch vụ Hiển thị (`/portal/marketing/pas/index`), chạy `scripts/shopee_ads.js` | Nhập Ads, sàn Shopee, ô dán | Chi Ads |
| Flash Sale (`In_Shop_Flash_Sale_Metrics_…xlsx`) | Phân tích bán hàng → Marketing (`/datacenter/marketing/flash`) | Dữ Liệu Gốc → nhóm cả shop | Flash Sale |
| Discount (`discount_…xlsx`) | Phân tích bán hàng → Marketing (`/datacenter/marketing/discount`) | Dữ Liệu Gốc → nhóm cả shop | Giảm giá, combo, quà |
| Voucher (`voucher_…xlsx`) | Phân tích bán hàng → Marketing (`/datacenter/marketing/voucher`) | Dữ Liệu Gốc → nhóm cả shop | Voucher, tiền voucher |
| Campaign sàn (`campaign-san_Shopee_…csv`) | `/portal/marketing/cmt/campaign?tab=2` rồi `/portal/marketing/shop-flash-sale/list`, chạy `scripts/campaign_san.js` ở cả hai | Dữ Liệu Gốc → nhóm cả shop | Campaign sàn, giờ của khung Flash Sale |
| Đơn từng ngày (`don-tung-ngay_Shopee_…csv`) | `/datacenter/marketing/discount` rồi `/datacenter/marketing/voucher`, chạy `scripts/promo_days_shopee.js` | Dữ Liệu Gốc → File cả shop | Nút Đơn từng ngày: từng voucher, giảm giá, combo, quà mỗi ngày bao nhiêu đơn |
| Đơn hàng (`Order.all.…xlsx`) | Quản Lý Đơn Hàng → Tất cả (`/portal/sale/order`) → Xuất, đúng một tháng (sàn cho tối đa 31 ngày) | Dữ Liệu Gốc → nhóm cả shop | Khách đặt giờ nào, trả bao nhiêu, vì sao hủy, phí sàn |
| Đơn affiliate (`SellerConversionReport_….csv`) | Tăng Đơn Cùng KOL → Báo cáo chuyển đổi (`/portal/web-seller-affiliate/conversion_report`), đúng một tháng → Xuất dữ liệu → Tải xuống (27/12 chỉ chọn được từ 1/10) | Dữ Liệu Gốc → nhóm cả shop | Màn Affiliate: GMV, đơn hủy, hoa hồng, kênh, từng ngày |
| KOL affiliate (`AMSAffiliatePerformance_….csv`) | Tiếp thị liên kết → Phân tích → Tăng đơn cùng KOL (`/portal/web-seller-affiliate/affiliate_analytics`), Xuất, đúng một tháng | Dữ Liệu Gốc → nhóm cả shop, chọn đúng tháng trước khi thả | Màn Affiliate: lượt nhấp, khách mới theo KOL; GMV và đơn chỉ khi tháng chưa có file Đơn affiliate |

- Phân tích bán hàng đòi **mật khẩu lần nữa** dù đã đăng nhập: nhờ user nhập trên tab đó. Live & Video và Dịch vụ Hiển thị không đòi: làm hai trang này trước trong lúc chờ.
- Nhóm LIVE: mỗi tab có ô kỳ riêng, chuyển tab là phải chọn lại "Theo Tháng". Danh Sách Livestreams mở sẵn ở "Trực tuyến, hôm nay", quên đổi là chỉ có phiên hôm nay.
- Chọn kỳ: ô "Khung Thời Gian" → "Theo tháng" → chọn tháng. Tháng đang chạy cũng chọn được, ra từ ngày 1 tới hôm qua.
- **Quà tặng bị ghi giá**: mã "(Quà tặng không bán)" vẫn vào doanh số, kể cả đơn đã hủy (Franklin gặp ở T9, T11, T12). Màn Analytics tự nêu ra khi file Shop Stats có mã đó; nhắc user khi báo cáo, đừng đọc doanh số tổng như bán thật.
- Ads theo ngày: file xuất chỉ có tổng cả kỳ, số từng ngày nằm trên biểu đồ. Mở trang với `?from=<giây>&to=<giây>&type=product_homepage&group=custom&view_mode=classic` (0h ngày 1 tới 23:59:59 ngày cuối, giờ Việt Nam), dán script, `read("product")`; bấm tab Shop+ rồi `read("shop")`, tab Livestream rồi `read("live")`. `chi` phải khớp hai số (lệch vài đồng là do làm tròn). Ghép bằng `shopeeAds.paste(product, shop, live)`. Total lớn hơn Live + Product vì có Shop+, app hiểu điều này.
- Dán Ads là **ghi đè cả target và ghi chú** của ngày đó: ngày đã có target thì phải giữ lại trong khối dán.
- Đơn trong file Voucher, Discount là đơn **của kỳ xuất**, không phải luỹ kế như TikTok: mỗi file đúng một tháng.
- Shopee không có lịch sử tồn kho, chỉ có tồn hiện tại. Màn không vẽ làn Hàng, không tính là thiếu.
- "Lượt truy cập" của Shopee gồm cả người xem live, đừng chia đơn cho số này. Chuyển đổi = đơn ÷ lượt nhấp vào sản phẩm.
- Ngày cuối kỳ là hôm qua thì Shopee có thể chưa tổng hợp xong: app chặn file rỗng, tải lại sau vài giờ.

- Ô "Khung Thời Gian": **rê chuột** vào "Theo tháng" thì lưới tháng mới hiện, bấm không ăn. "Theo tuần" nằm ngay trên, dễ rê nhầm: đọc lại ô kỳ phải là "Theo tháng 2026.12" rồi mới tải.
- Tổng quan tháng và Sản phẩm của nhóm LIVE ghi kỳ tới ngày cuối tháng dù số mới tới hôm qua. File có cả "đơn đã đặt" lẫn "đơn được xác nhận", giữ nguyên ô loại đơn.

### Bấm tải hai lần
Các file này không tự về máy: bấm Xuất, chờ xử lý xong rồi bấm **Tải xuống / Tải về** trong danh sách báo cáo.
- TikTok: Quyết toán, Đơn hàng, Đơn affiliate.
- Shopee: ba file Ads theo chiến dịch, Đơn hàng, Đơn affiliate, KOL affiliate, Sản phẩm cả shop.

### Số tới ngày nào
Xuất ngày 27 thì phần lớn file tới 26. Khách hàng và ba file affiliate (Creator, Video, Live) của TikTok, KOL affiliate của Shopee chỉ tới 25: trễ hai ngày là bình thường. Muốn đủ tháng thì lấy từ ngày 2 tháng sau.
Đơn affiliate TikTok: trang đếm **dòng sản phẩm**, app đếm **đơn**, nên số trên trang lớn hơn.

### Lấy đủ mọi mục
Mặc định lấy **mọi dòng** trong bảng của sàn đang làm, không đợi user nói làm report. Mục shop không chạy (không có affiliate, không có Ads, không có Flash Sale) thì mở trang xem, thấy trống mới ghi "không chạy".
Sàn thêm mục mới mà bảng này chưa có: đọc danh sách mục trong Dữ Liệu Gốc trên app, mục nào không có trong bảng thì báo user, đừng lờ đi.

**Ngày Chốt số.** Report Tháng có ô "Chốt số tới" (thường ngày 25). Xem ô đó trước khi xuất file; ô trống thì lấy cả tháng như thường. Chỉ xem, không đổi: đổi ngày là report dựng lại ngay.
- File chỉ có số tổng cả kỳ phải xuất **từ ngày 1 tới đúng ngày chốt**. TikTok: Product List, Shop Promotion List, Đơn hàng. Shopee: Shop Stats, Sales Composition, Discount, Voucher, Sản phẩm cả shop, Đơn hàng, Tổng quan tháng và Sản phẩm của nhóm LIVE, ba file Ads theo chiến dịch; KOL affiliate chỉ khi tháng chưa có file Đơn affiliate.
- File theo ngày hoặc theo phiên thì app tự cắt, chỉ cần phủ tới ngày chốt: Shop Analytics, Ads theo ngày, Đơn affiliate, Theo ngày, Live List.
- App giữ một file mỗi tháng: bản tới ngày chốt **thay** bản cả tháng, Analytics cũng mất các ngày sau đó. Nói rõ điều này trong bảng tóm tắt trước khi hỏi "lưu". Report đã phát hành mà user cần Analytics đủ tháng thì nạp lại bản cả tháng, không cập nhật report nữa.
- Report báo "File chỉ có số tổng cả kỳ đang phủ quá mốc…" hoặc "File chưa phủ tới mốc…" thì lấy lại đúng các file được nêu.

## Các bước
1. Tìm chỗ thiếu của tháng cần lấy (và tháng liền trước):
   - Dòng "Chưa có…" dưới tiêu đề Analytics: nguồn chưa có gì.
   - Dữ Liệu Gốc, "Lịch Sử Import" của từng mục: kỳ dừng trước ngày cuối tháng là file cũ, phải lấy lại. Nhập Ads: "Thực tế tới dd/mm".
   - Ads dừng sớm chưa chắc là thiếu: ngày sau đó có thể không chạy. Mở trang Ads xem trước khi kết luận.
   Chỉ lấy cái thiếu hoặc cũ. Báo user cần đăng nhập shop nào.
2. Mở Seller Center bằng Claude in Chrome, tab mới. Kiểm tên shop.
3. Xuất từng file cho đúng một tháng, từ ngày 1. File nằm trong thư mục Downloads.
4. Tồn kho: mở `/product/stock`, dán cả `scripts/stock_history.js` vào `javascript_tool`, gọi `stockHistory.start({...})`.
   - **Chỉ đọc top 50 sản phẩm** theo GMV của tháng (từ Product List), áp dụng cho mọi shop: truyền 50 tên vào `only`. Shop có từ 50 sản phẩm trở xuống thì để trống `only`, đọc hết. Thêm sản phẩm nằm trong top 50 tháng trước mà tháng này rơi khỏi top: rơi có khi vì hết hàng.
   - `capped: true` là còn SKU của top 50 chưa đọc vì đụng trần 1.000 SKU: gọi `start` lại với `maxSku` lớn hơn.
   - Hỏi `stockHistory.status()` tới khi `state = "done"`, 2–6 giây một SKU, để ở tab nền thì chậm gấp ba. Chạy mục này trước tiên, đừng đóng hay chuyển trang tab đó, làm mục khác ở tab khác. Có SKU trong `failed` thì gọi `start` lại, SKU đã đọc được bỏ qua.
   - `suspect` phải rỗng: SKU ở đó có tồn đầu kỳ âm, tức là đọc thiếu hoặc nhầm. Mở tay SKU đó đối chiếu trước khi dùng file.
   - `stockHistory.save()` tải mỗi tháng một file. App tự ghép với bản cùng tháng đã lưu.
   - Nguồn khách: chọn kỳ (ô lịch → Tháng), dán `scripts/traffic_sources.js`, `trafficSources.read()` phải ra `ok: true` (tổng lượt xem và GMV khớp trang) rồi mới `save()`.
   - Khách hàng: chọn kỳ (ô lịch → Tháng), dán `scripts/customers.js`, `customers.read()` (khoảng 40 giây) phải ra `ok: true` và `miss` rỗng rồi mới `save()`. `ok` = khách mới cộng từng ngày bằng đúng ô tổng.
   - Đơn từng ngày: ở từng trang chọn kỳ (ô lịch → Tháng → bấm tháng), dán cả `scripts/promo_days.js`. Trang khuyến mãi: `promoDays.read()` rồi hỏi `promoDays.status()` tới khi `done` (FUJIWA khoảng 1 phút, shop nhiều khuyến mãi lâu hơn); `miss` và `off` phải rỗng, `off` là khuyến mãi có tổng từng ngày khác tổng trên bảng. Trang Flash Sale, **trong cùng tab**: `await promoDays.readFlash()`, rồi `promoDays.save()`. Có lỗi thì đọc lại trang đó, đừng tự điền số.
5. Đối chiếu trước khi tải lên:
   - GMV cả tháng của Shop Analytics khớp số trên màn Tổng quan.
   - Số ngày có dòng = số ngày của kỳ. Khuyến mãi có đủ trạng thái đang chạy, hết hạn, bị tắt.
   - Tồn kho: 3 SKU bất kỳ, tồn cuối khớp cột "Có sẵn" trên màn.
6. Gửi bảng tóm tắt có **đủ mọi dòng** của bảng sàn đó, mỗi dòng một trạng thái: đã lấy (file, kỳ, số dòng, một con số để user nhận ra), app đã có đủ, không chạy, hoặc chưa lấy được và vì sao. Hỏi "lưu" hay không.
7. User trả lời "lưu": nhập từng thứ, **chờ app báo xong rồi mới chuyển trang**. Nút còn chữ "Đang lưu…" là chưa xong, file lớn mất tới 30 giây: hỏi lại trang tới khi hết chữ đó, đừng chờ theo số giây cố định. Lưu đè xoá bản cũ trước, nên chuyển trang giữa chừng là **mất cả bản cũ** (đã bị hai lần). Lỡ rồi hoặc gặp lỗi mạng: mở lại mục đó xem còn gì, nạp lại file, kiểm đủ số.
   - Nhập Ads mở sẵn ở tháng trước: chuyển đúng tháng rồi mới thả file:
   - File TikTok: Dữ Liệu Gốc, đúng mục trong bảng trên. File Shopee nhóm cả shop: Dữ Liệu Gốc → "File cả shop", thả vào một ô, app tự nhận loại. Nhóm LIVE: chọn đúng mục rồi mới thả.
   - Creator Live Performance và Live List thả ở **Chốt số ca**. Thả là app **ghi luôn số vào từng ca**, nên trong bảng tóm tắt phải nói rõ hai file này sẽ đổi số của ca, user đồng ý mới thả. Thả xong báo user: bao nhiêu ca được ghi, GMV trước và sau, chỗ nào app nhờ xem. Đừng tự bấm "Ghi lại", "Trả về số trước đó" hay gõ GMV.
   - Tìm ô chọn file bằng `find` với `type="file"`, đưa file bằng `file_upload`, không bấm nút chọn file. Đọc bản xem trước (đúng brand, đúng kỳ, đúng tổng) rồi mới bấm Lưu.
   - Ads Shopee: Nhập Ads, sàn Shopee, dán khối của `shopeeAds.paste(...)`, so tổng từng tháng ở bản xem trước, bấm Lưu, chờ dòng "Đã lưu N ngày".
   - Mở lại đúng mục đó, thấy file và kỳ mới thì mới tính là đã lưu.
8. Mở Analytics của tháng đó. Có ngày GMV đổi mạnh mà biểu đồ không cho thấy lý do thì hỏi user, **tối đa 3 câu**, câu nào cũng nêu ngày và số.
   Trả lời của user lưu bằng nút "Ghi chú ngày này" trên màn (không tạo ô nhập khác).
9. Tháng đó đã có Report Tháng: report giữ số lúc chốt, nạp file xong **không tự đổi**. Hỏi user rồi mới bấm "Cập nhật số liệu" trên report, mỗi sàn một report.
   - Report đã phát hành thì nút là "Cập nhật & phát hành lại", brand thấy số mới ngay: không tự bấm, chỉ báo user.
   - Report Shopee tự trừ hàng quà tặng bị ghi giá khi bấm cập nhật. File Shop Stats lưu trước 27/12/2026 chưa có dòng quà tặng: nạp lại file trước rồi mới cập nhật.
10. Đóng tab đã mở. Báo: đã lưu gì, còn thiếu gì, 2–3 điều đáng chú ý nhất đọc được từ màn.

## Bẫy đã gặp
- File KOL Shopee **không ghi kỳ bên trong**: tải tháng nào thì ghi lại ngay, app chỉ tin tháng đang chọn. File cũ không rõ tháng thì tải lại, đừng đoán.
- File đơn affiliate TikTok cũng không ghi kỳ xuất: chọn thiếu ngày đầu tháng thì app không biết. Các trang affiliate của cả hai sàn hay đòi kéo hình: nhờ user.
- File đơn hàng có tên, số điện thoại, địa chỉ khách: chỉ đưa thẳng vào app, không in ra, không chép đi nơi khác, không commit. App tự đếm và chỉ lưu số đã cộng. Trên trang đơn hàng chỉ xem và xuất, không bấm xác nhận, hủy hay giao đơn.
- File đơn TikTok quên chọn kỳ sẽ có nhiều tháng, app từ chối: tách theo cột `Created Time` thành mỗi tháng một file, giữ nguyên dòng, nhập xong thì xoá bản tách.
- Đơn Shopee phải xuất ở tab "Tất cả" (`Order.all`), file tab Đơn hủy bị app từ chối.
- Khuyến mãi: cột "Loại" trống với voucher, quà và flash sale. Đơn và GMV là **luỹ kế từ lúc bật**: app trừ file tháng trước để ra đơn của tháng, nên phải có đủ file từng tháng.
- Đơn từng ngày Shopee: ở `/datacenter/marketing/discount` rồi `/datacenter/marketing/voucher`, **cùng một tab**, dán cả `scripts/promo_days_shopee.js`, gọi `shopeePromoDays.read("promo", "<tháng>")` / `read("voucher", "<tháng>")`, hỏi `status()` tới khi `done` (khoảng 2 phút mỗi trang), `bad` phải rỗng, rồi `shopeePromoDays.save()`. Thả vào Dữ Liệu Gốc → File cả shop. Lấy cùng lúc với file Voucher và Discount: app chỉ dùng khi cộng các ngày bằng số cả kỳ trong hai file đó.
- Đơn từng ngày TikTok: `tooltipTitle` trên biểu đồ TikTok lệch một ngày, script dùng `timestamp`. Flash Sale của TikTok đếm theo món, không theo đơn.
- Khuyến mãi bị tắt giữa chừng vẫn ghi ngày kết thúc theo lịch. App vẽ mờ dần.
- "OpenAPI" trong lịch sử kho là kho của brand tự đồng bộ (thường do bán ở kênh khác), không phải nhập hàng.
- Đơn hủy trả hàng về kho bằng dòng +1 trong "Lịch sử mua hàng".
- Tồn trên TikTok có thể lệch kho thật 1–2 cái. App coi còn ≤ 2 cái là hết.
- "Download Inventory Record" trong mục Kho vận là của kho khác, không dùng.
- CROCS: brand tự chạy Ads, không có file; số Ads lấy từ bảng ở Nhập Ads.
