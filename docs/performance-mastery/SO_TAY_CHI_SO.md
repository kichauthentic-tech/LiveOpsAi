# Sổ tay chỉ số & chẩn đoán — Livestream / E-com / Performance

> v1 · 2026-12-01. Viết cho TikTok Shop (Report Tháng của app LiveOps). Shopee ghi riêng ở §7.
> Nguyên tắc: định nghĩa ở đây khớp `src/lib/metricGlossary.ts` và cách app tính; nguồn ngoài ghi ở §9 (phần lớn là blog/agency — chỉ tham khảo).

---

## 1. Từ điển chỉ số (19 dòng Key Metrics + vài chỉ số shop)

Đọc mỗi chỉ số theo 4 câu: **Là gì · Phản ánh khâu nào · Cái gì làm nó lên/xuống · Bẫy khi đọc.**

### 1.1 Kết quả (số lượng — đi theo số giờ live)
| Chỉ số | Công thức / nguồn | Phản ánh | Lên/xuống do | Bẫy |
|---|---|---|---|---|
| **GMV** (LIVE GMV) | Tổng giá trị đơn đặt trong các phiên YFB vận hành (file từng phiên Creator Live Performance) | Kết quả cuối | = Giờ × GMV/giờ | Là GMV **đặt**, chưa trừ hủy/hoàn. Không cộng với GMV kênh khác. |
| **Total GMV** | GMV cả shop mọi kênh (Shop Analytics) | Sức khỏe cả shop | Live + Affiliate + Video + Product card | KPI shop (vd 9,05B) ≠ Target Live. |
| **Orders** | Số đơn | Quy mô | Views × LIVE CTR × CTOR | — |
| **Items sold** | Số món | Quy mô | Orders × UPT | **Quà tặng 0đ/vài nghìn cũng là "món"** → Items sold phồng khi có chương trình quà. |
| **Giờ live** | Tổng giờ phát | Đầu vào do **lịch** quyết định | Kế hoạch | Không phải "tốt/xấu" — đọc kèm GMV/giờ. |
| **GMV/giờ** | GMV ÷ Giờ live | **Năng suất** — chỉ số quan trọng nhất của vận hành live | Views/giờ × LIVE CTR × CTOR × AOV | Bị ảnh hưởng mạnh bởi **cơ cấu loại ngày** (nhiều giờ Daily → GMV/giờ trung bình thấp đi mà không ai làm kém). |

### 1.2 Lưu lượng (traffic)
| Chỉ số | Công thức | Phản ánh | Lên/xuống do | Bẫy |
|---|---|---|---|---|
| **LIVE impressions** | Số lần phiên live được hiện ra (feed, tab LIVE, quảng cáo…) | Thuật toán + Ads đẩy phiên đi bao xa | Ads budget, độ "nóng" phòng (giữ chân, tương tác), ngày sale | Ads tăng → impressions tăng nhưng chất lượng có thể giảm. |
| **ERR** (Enter room rate) | **Views ÷ LIVE impressions** (cột "Tap through rate" trong file) | Sức hút **ngoài phòng**: thumbnail/khung hình, tiêu đề, cảnh đầu, ưu đãi treo | Hình ảnh lúc người lướt qua, host đang làm gì đúng lúc đó, nhãn ưu đãi | KHÔNG phải tỷ lệ tương tác. Impressions tăng mạnh (đẩy Ads rộng) thường làm ERR giảm. |
| **Views** | Lượt xem (vào lại tính thêm lượt) | Traffic vào phòng | Impressions × ERR | Không phải số người (Viewers). |
| **Views/giờ** | Views ÷ Giờ | Sức kéo traffic mỗi giờ | Ngày sale, Ads, host giữ chân tốt (thuật toán thưởng) | Pay Day/D-Day tự nhiên cao — so cùng loại ngày. |
| **LIVE impressions/giờ** | Impressions ÷ Giờ | Độ phủ mỗi giờ | Ads, thuật toán | — |
| **Avg. view** | Thời gian xem trung bình (giây) | **Giữ chân** — tín hiệu thuật toán dùng để đẩy tiếp | Nhịp nói, hook, game/flash deal, phản hồi comment | 30–40s là bình thường với live bán hàng; giảm kéo theo impressions giảm phiên sau. |

### 1.3 Chuyển đổi
| Chỉ số | Công thức | Phản ánh | Lên/xuống do | Bẫy |
|---|---|---|---|---|
| **Product impressions** | Lần sản phẩm được hiện (giỏ, thẻ ghim) | Sản phẩm được phơi ra bao nhiêu | Ghim sản phẩm, số lần mở giỏ | — |
| **Product clicks** | Lần bấm vào sản phẩm | Quan tâm sản phẩm | — | Một người bấm nhiều lần. |
| **Product CTR** | Product clicks ÷ Product impressions | Sản phẩm hiện ra có hấp dẫn không (ảnh, giá, tên) | Giá hiển thị, ưu đãi, ảnh, SKU hot | Khác LIVE CTR. |
| **LIVE CTR** | **Product clicks ÷ Views** | Host **làm người xem bấm vào sản phẩm** được không | Cách trình bày, ghim đúng lúc, CTA, deal hấp dẫn | Có thể > 50% vì 1 lượt xem bấm nhiều lần. |
| **CTOR** | **Orders ÷ Product clicks** | Bấm rồi có **mua** không — "chốt đơn" | Giá cuối sau voucher, size/tồn kho, độ tin, ship, urgency (giới hạn thời gian/số lượng) | ~1–2% là vùng thường thấy của CROCS. CTOR thấp + CTR cao = "ngắm không mua" → xem giá/size/tồn. |

### 1.4 Giỏ hàng
| Chỉ số | Công thức | Phản ánh | Bẫy |
|---|---|---|---|
| **AOV** | GMV ÷ Orders | Giá trị một đơn | = UPT × Avg. price — nếu UPT tăng mà AOV phẳng, kiểm tra quà. |
| **UPT** | Items sold ÷ Orders | Mỗi đơn mấy món | **Gồm quà tặng** → luôn xem dòng "UPT không tính quà tặng". |
| **Avg. price** | GMV ÷ Items sold | Giá trung bình một món | Quà 0đ chia vào mẫu → Avg. price giảm giả. |
| **Direct GMV %** | Direct ÷ (Direct + Indirect) | Phần đơn chốt **ngay trong phiên** | Direct cao = chốt nhanh/urgency tốt; Indirect = người xem live rồi mua sau (giỏ hàng, quay lại). |

### 1.5 Chỉ số shop, quảng cáo, sau bán
| Chỉ số | Công thức | Ghi nhớ |
|---|---|---|
| **CVR shop** | Orders ÷ Lượt truy cập (app) | Seller Center dùng Customers ÷ Visitors (thấp hơn chút) — nói rõ định nghĩa nếu brand so. |
| **ROAS** | GMV ÷ Ads cost | **Không phải "Ads mang về X lần"**. 17,5x ⇔ Ads chiếm 1/17,5 = 5,7% GMV. Xem §5. |
| **% Ads/GMV (TACoS)** | Ads cost ÷ GMV | Cách nói dễ hiểu với brand: "cứ 100 đồng doanh thu tốn ~6 đồng quảng cáo". |
| **Refund rate / NMV** | NMV ≈ GMV × (1 − tỷ lệ hoàn hủy) | Chỉ là ước tính; số hoàn chưa "chín" nếu file xuất sớm; refund toàn shop ≠ riêng Live. Giày/thời trang hoàn cao do size. |
| **ROI khuyến mãi** | GMV đơn dùng chương trình ÷ tiền giảm | KHÔNG phải lợi nhuận, KHÔNG phải doanh thu tăng thêm. |

---

## 2. Cây nguyên nhân (driver tree) — xương sống của mọi phân tích

```
LIVE GMV = Giờ live × GMV/giờ
GMV/giờ  = Views/giờ × LIVE CTR × CTOR × AOV
             │            │          │       └─ UPT × Avg. price   (giỏ hàng: giá, combo, quà)
             │            │          └─ Orders/Clicks              (chốt: giá cuối, size, tồn, niềm tin, urgency)
             │            └─ Clicks/Views                          (trình bày: ghim, CTA, deal)
             └─ Impressions/giờ × ERR                              (traffic: Ads, thuật toán, sức hút ngoài phòng)
```
Kiểm tra nhẩm: 2.650 Views/giờ × 55,0% × 1,33% × 1,07M ≈ 20,7M/giờ ✔ (CROCS T11).

**Phân rã (waterfall) đọc thế nào:** mỗi cột = số tiền GMV thay đổi nếu chỉ yếu tố đó thay đổi, các yếu tố khác giữ nguyên.
Cột "Giờ live" là **lịch**, các cột còn lại là **hiệu suất**. Tổng các cột = chênh lệch GMV giữa 2 kỳ.

**Quy tắc chẩn đoán nhanh (đọc tỷ lệ theo từng khâu):**
| Triệu chứng | Khâu hỏng | Hướng kiểm tra |
|---|---|---|
| Impressions ↑, ERR ↓, Views/giờ ≈ | Ads/thuật toán đẩy rộng nhưng người lướt không vào | Thumbnail/cảnh lúc lướt, ưu đãi treo, nhắm đối tượng Ads |
| Views/giờ ↓, Avg. view ↓ | Giữ chân kém → thuật toán bớt đẩy | Hook, nhịp, khoảng chết khi đổi sản phẩm |
| LIVE CTR ↓ | Trình bày sản phẩm kém / ghim không đúng lúc | Xem lại video phiên: bao lâu mới ghim, CTA |
| LIVE CTR ↑, CTOR ↓ | Người xem tò mò nhưng không mua | Giá cuối, voucher hết, size hết, phí ship, SKU bị đẩy không hợp |
| CTOR ↑, AOV ↓ | Bán được nhưng món rẻ hơn/ít món | Cơ cấu SKU, ngưỡng voucher quá thấp |
| UPT ↑ mà AOV ≈ | Gần như chắc là **quà tặng** | Dòng "UPT không tính quà tặng" |

---

## 3. So sánh — "so với cái gì?" quyết định 80% kết luận

1. **Cùng kỳ:** tháng đang chạy thì so 1–25 với 1–25 (so với cả tháng trước sẽ thấy giảm giả ~−18 → −40%).
2. **Cùng loại ngày:** Daily · D-Day (ngày đôi 9.9/10.10/11.11/12.12 và các ngày quanh đó) · Mid-Month (giữa tháng) · Pay Day (cuối tháng, nhận lương).
   Lịch sale khác nhau giữa các tháng ⇒ so GMV/giờ cả tháng dễ sai; so **từng loại ngày** mới công bằng.
3. **Nhóm đối chứng:** livestream YFB vs các kênh còn lại của shop (affiliate, video, product card). Nếu cả shop cùng giảm → do thị trường/brand
   (traffic, giá, mùa vụ), không phải do live. Live lệch ≥ 10 điểm % so với các kênh khác mới là khác xu hướng.
4. **Cùng host, cùng ca:** host so với trung bình **cùng loại ngày, cùng buổi** (sáng/chiều/tối), gộp nhiều tháng + khoảng tin cậy 95%.
5. **Ngưỡng 10% của report:** ô chỉ tô màu khi đổi ≥ 10% so tháng trước. Dưới 10% = coi như phẳng, đừng diễn giải.

---

## 4. Bẫy đọc số (phần làm nên "master")

1. **Hiệu ứng cơ cấu (mix effect / Simpson):** host có 5/6 phiên rơi vào D-Day/Pay Day sẽ có GMV/giờ thô rất cao dù so cùng loại ngày chỉ ngang trung bình.
   Khung "chiều" có GMV/giờ cao nhất nhưng vì nhiều phiên chiều rơi vào ngày sale. → Luôn đọc cột "so trung bình cùng loại ngày".
2. **Quà tặng làm méo giỏ hàng:** quà (< 20K/món) cộng vào Items sold → UPT tăng, Avg. price giảm, AOV gần như không đổi. Đừng nói "khách mua nhiều món hơn".
3. **Mẫu nhỏ:** < 5 phiên không xếp hạng host; creator < 3 phiên không kết luận. Một phiên tốt/xấu có thể là ngẫu nhiên.
4. **Thêm giờ ≠ thêm doanh thu:** khi nhu cầu Daily phẳng, thêm giờ chỉ "chia mỏng" traffic: Giờ +16%, GMV/giờ −15% ⇒ GMV gần như đứng yên.
   Đây là **lợi suất giảm dần** — luận điểm mạnh khi bàn số giờ Daily.
5. **ROAS ≠ doanh thu Ads mang về:** GMV Max của TikTok ghi nhận cả đơn tự nhiên và affiliate trong phòng live; ở các shop YFB, GMV Max ≈ 98–112% Total GMV.
   ROAS chỉ là tỷ lệ chi phí. Muốn biết Ads có hiệu quả thật: so ngày chi nhiều vs ít trong cùng loại ngày, hoặc thử tắt/giảm có kiểm soát.
6. **Tương quan ≠ nhân quả:** "đơn dùng quà có giỏ lớn hơn 9–26%" có thể vì quà đặt ngưỡng đơn tối thiểu (khách vốn định mua nhiều), không phải quà làm khách mua thêm.
7. **Kỳ số khác nhau:** report chốt tới một ngày (vd 25/11) nhưng file khuyến mãi/sản phẩm có thể tới ngày xuất file. Nói rõ "tới 25/11".
8. **Target gốc vs target đã chỉnh:** target tháng có thể đã tăng giữa tháng hoặc gồm phiên đã hủy → % đạt đổi theo. Biết target nào brand đã đồng ý.
9. **Số tuyệt đối vs %:** −19% của Mid-Month (14 phiên) ít tiền hơn −15% của Daily (37 phiên)? Luôn quy ra **tiền** khi chọn ưu tiên.

---

## 5. Quảng cáo TikTok (GMV Max) — hiểu đúng để không bị hỏi vặn

- Từ 07/2025 GMV Max là loại chiến dịch mặc định cho TikTok Shop Ads (Live GMV Max cho phòng live, Product GMV Max cho sản phẩm).
- LIVE GMV Max tối ưu **cả phòng live** (gồm vị trí tự nhiên), ghi nhận cả đơn trả phí và tự nhiên trong phiên → ROI trên Ads Manager không phải doanh thu tăng thêm.
- Cách nói chuẩn: "ROAS Live 17,5x tức chi phí Ads Live bằng 5,7% LIVE GMV. Con số này đo **hiệu quả chi phí**, không đo phần doanh thu do Ads tạo thêm."
- Dấu hiệu chi Ads chưa hiệu quả: ngày chi vượt target mà Views/giờ/CTOR không lên; ROAS thấp ở loại ngày có phễu rò (CTOR giảm) — **sửa phễu trước, tăng chi sau**.
- Seller Center và Ads Manager không bao giờ khớp từng đồng (khác cửa sổ quy đổi, khác cách tính) — đừng cố đối chiếu tới đồng.

## 6. Bối cảnh ngành Việt Nam (tham khảo, kiểm lại mỗi năm)
- Thương mại điện tử VN 2025 tăng ~34% (9 tháng đầu năm, Metric); TikTok Shop tăng nhanh, thu hẹp khoảng cách với Shopee.
- Quanh ngày đôi (11.11, 12.12) năm 2025 (báo cáo Ecomobi dùng dữ liệu Kalodata, nguồn thứ ba): mua sắm tăng rõ từ 3–5 ngày trước;
  ngày **D+1 đạt ~1,67 lần ngày thường — cao hơn chính ngày sale**; D+2…D+4 vẫn cao hơn ngày thường 24–51%;
  **12.12 tăng ít hơn 11.11 ở cả 10 ngành theo dõi.** → So cả "cửa sổ campaign", không so riêng một ngày.
- Giày/thời trang: hoàn hàng thường 15–30% tùy nguồn, lý do lớn nhất là size/fit. So với lịch sử chính brand, không so "ngành".
- Chưa có benchmark đáng tin cho GMV/giờ, ERR, CTOR theo ngành → dùng **lịch sử của chính brand** làm mốc.

## 7. Shopee (khác TikTok)
- Gọi doanh số là **Sales** (Placed Order). Hủy = 1 − Confirmed ÷ Placed. Không có ERR / LIVE CTR / CTOR / Direct–Indirect.
- Cây: Sales = Giờ × Viewers/giờ × ATC/Viewer × Sales/ATC. GPM Shopee = Sales trên 1.000 Views.

## 8. Văn phong khi nói với brand
- "phiên" (không "ca"), "YFB" (không "agency"), "campaign" (không "camp"), "trong/vượt ngưỡng dao động" (không "biên").
- Mỗi trang: **câu chốt → con số chứng minh → nguyên nhân (dữ liệu cho thấy / giả thuyết) → đề xuất có chủ, hạn, chỉ số đo**.
- **Trả lời câu hỏi khó = Trả lời thẳng → 1 con số → hụt ở đâu → làm gì.** Không mở đầu bằng phòng thủ ("lịch tối ưu nhất", "chắc chắn không phải do mình");
  không đưa ý kiến khi có số; không nói "không đáng kể" về bất kỳ số nào đang nằm trên slide.
- Trước khi đổ cho thị trường/tâm lý khách, tự hỏi: **"Tháng trước cũng vậy mà?"** — nếu điều kiện đó tháng nào cũng có, nó không giải thích được vì sao tháng này kém hơn.
- Không nói "có ý nghĩa thống kê" trừ chỗ report đã tính khoảng tin cậy (host). Không nói "chắc chắn" với giả thuyết.
- Ước tính "nếu X về mức tháng trước thì +Y" luôn kèm "giữ các yếu tố khác không đổi".

## 9. Nguồn tham khảo (đọc 01/12/2026)
- TikTok Ads Help — Key reporting metrics for LIVE Shopping Ads: https://ads.tiktok.com/help/article/key-reporting-metrics-for-live-shopping-ads?lang=en (cập nhật 03/2026; GMV Max là loại duy nhất cho Shop Ads từ 07/2025)
- TikTok Ads Help — About attribution for GMV Max: https://ads.tiktok.com/help/article/about-attribution-for-gmv-max?lang=en
- TikTok Ads Help — Differences between LIVE Shopping Ads and LIVE GMV Max: https://ads.tiktok.com/help/article/differences-between-live-shopping-ads-and-live-gmv-max-campaigns
- Kalodata — phân rã GPM = CTR × CO × AOV: https://kalodata.com/blog/tiktok/how-to-get-more-sales-with-tiktok-live-with-data-and-analysis
- Hubfluence — TikTok LIVE analytics (CTR, CTOR): https://www.hubfluence.io/blog/tiktok-live-analytics
- Advertising Vietnam — "Giải mã Double Day 2026" (Ecomobi/Kalodata): https://advertisingvietnam.com/article/giai-ma-double-day-2026-ngay-sale-lon-nhat-chua-chac-la-ngay-ban-chay-nhat-tren-tiktok-shop (không mở được trực tiếp, số lấy từ kết quả tìm kiếm — kiểm lại)
- The Investor — VN e-commerce +34% 9T/2025: https://theinvestor.vn/vietnams-e-commerce-sales-soars-34-in-jan-sep-on-stronger-demand-d17498.html
- Kiến thức nội bộ: `docs/REPORT_SCRIPT_FRAMEWORK.md` (khung kịch bản thuyết trình), `src/lib/metricGlossary.ts`.
