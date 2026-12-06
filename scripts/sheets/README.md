# Working File — bản sao từ app (Google Sheet)

Lưới an toàn 1–2 tháng đầu dùng app: số ca trong app tự chép sang một Google Sheet có cùng bố cục với Working File cũ
(tab theo brand × sàn: VERA TTS., VERA SHOPEE., FUJIWA TTS., CROCS., FRANKLIN, FRANKLIN SPE.). App lỗi thì team gõ tiếp
ngay trong sheet; cần tra nhanh thì mở sheet.

**Chỉ một chiều app → sheet, và chỉ chạy khi bấm** (LiveOps ▸ Đồng bộ ngay) — không có hẹn giờ tự chạy (chốt 02/12). Gõ trên sheet KHÔNG chảy ngược vào app.

## Cài đặt (một lần, ~5 phút)

1. **Tạo mã đồng bộ** (một chuỗi bí mật), ví dụ ở máy có Node:
   ```bash
   node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
   ```
2. **Vercel ▸ Project ▸ Settings ▸ Environment Variables**: thêm `SHEET_FEED_TOKEN` = mã vừa tạo (Production), rồi
   **Redeploy** để server nhận biến mới. Chưa có biến này thì đường dẫn trả 401 (tính năng tắt).
3. **Tạo Google Sheet mới** (đặt tên kiểu "Working File — bản sao từ app"). Chia sẻ chỉ cho tài khoản công ty — sheet có GMV
   theo từng host.
   - Muốn giữ đúng tab + cột cũ: tạo bản sao file Working File cũ rồi dùng bản sao đó. Script nhận cột theo **tên tiêu đề**,
     tự thêm cột `Nguồn số` + `app_id` (ẩn) ở cuối, và nối ca mới dưới dữ liệu cũ.
   - Sheet trống: script tự tạo tab + tiêu đề.
4. Trong sheet: **Extensions ▸ Apps Script** → xoá code mẫu → dán toàn bộ [`WorkingFileSync.gs`](WorkingFileSync.gs) →
   **Project Settings ▸ Time zone = (GMT+07:00) Ho Chi Minh** → Lưu.
5. Tải lại trang sheet ⇒ có menu **LiveOps**. Bấm **LiveOps ▸ Cài đặt…**:
   - địa chỉ app (vd `https://<tên-app>.vercel.app`),
   - mã đồng bộ ở bước 1.
   Google hỏi quyền (đọc/sửa sheet này, gọi URL bên ngoài, chạy hẹn giờ) ⇒ Cho phép. Script chạy lần đầu: tháng trước +
   tháng này tới hết hôm nay.

## Dùng

| Menu LiveOps | Làm gì |
|---|---|
| Đồng bộ ngay | Hỏi app "có gì đổi từ lần bấm trước" (~0,2 KB nếu không đổi) ⇒ chỉ tải ca vừa đổi, ghi đè đúng dòng. Bấm lúc cần (mỗi ngày / tuần). |
| Đồng bộ lại cả tháng… | Nhập `2026-11` ⇒ ghi lại mọi ca của tháng đó (dùng cho tháng cũ hơn cửa sổ mặc định). |
| Làm mới Tổng quan + Chấm công | Tính lại Tổng quan, sổ công, bảng công từ dữ liệu đang có trên sheet (kể cả dòng gõ tay) — không cần app. |
| Chốt / Mở chốt bảng công… | Khoá / mở bảng công một tháng (xem mục Chấm công). |
| Làm đẹp lại các tab | Áp lại màu / độ rộng / luật tô màu (lỡ tay xoá định dạng, hoặc vừa dán bản sao file cũ). |
| Dựng lại các tab từ đầu… | Xoá các tab ca do script tạo + Tổng quan rồi chép lại (sau khi dán bản script mới). Dòng gõ tay trong các tab đó mất. |

Tab **`_Đồng bộ`**: nhật ký mỗi lượt có thay đổi (số ca đọc / cập nhật / thêm / đánh dấu xoá / lỗi) và ô "Hỏi app lần cuối".
Ô này đứng yên lâu ⇒ app hoặc server có vấn đề.

## Bố cục (đã gọn so với Working File cũ)

**Tab ca (mỗi brand × sàn một tab).** Dòng 1 là dải nhóm màu, dòng 2 tên cột; cố định cột Thứ → Host khi kéo ngang.

| Nhóm | TikTok | Shopee |
|---|---|---|
| CA | Thứ · Ngày · Bắt đầu · Kết thúc · Giờ live | như TikTok |
| NGƯỜI | Host · Trợ | như TikTok |
| KẾT QUẢ | GMV Live · **GMV/giờ** (tô xanh đậm dần theo mức cao) · Giá TB/đơn | + ATC |
| TRAFFIC | View · Impression (gập) · ERR · CTR LIVE · CTOR · Xem TB | View · Xem TB · GPM |
| VẬN HÀNH | Trễ (chữ đỏ) · Ghi chú ca · Link 1 · Link 2 (gập) | Trễ · Ghi chú ca · Link 1 |
| THEO DÕI | Nguồn số (nhãn màu) · Ghi chú tay · app_id (ẩn) | như TikTok |

Đã BỎ (đo T11): GMV, GMV CROSS, CROSS LIVE (0% ca có số, cả app lẫn sheet cũ); ADS COST, CO, Xu đã tung (app không có số
theo ca — Ads xem theo ngày trong app); RESTART gộp vào "Ghi chú ca" ("Restart 2 lần", 22% ca TikTok có). Nhìn nhanh:
kẻ sọc theo NGÀY, dòng "THÁNG n" nền đen, ca huỷ / đã xoá / gõ tay trùng app thì xám + gạch ngang.

**Tab Tổng quan** (đầu tiên; chọn tháng ở ô B2 — ô ghi chữ "Tháng 11/2026": ghi "2026-11" thì Google tự đổi thành ngày và chọn tháng không ăn): (1) theo kênh — biểu đồ cột GMV theo ngày, ca, giờ, GMV, GMV/giờ, ca chưa
có số, ca huỷ; mỗi sàn một khối, dòng cộng chỉ cộng ca + giờ (GMV/giờ trộn brand là số vô nghĩa); (2) host theo TỪNG KÊNH —
thanh so với host cao nhất cùng kênh, số lần trễ; (3) giờ làm theo người (host + trợ, mọi kênh). Tính từ chính dữ liệu trên
sheet, nên lúc app lỗi dòng gõ tay vẫn được cộng. Ca đổi người giữa ca: GMV chia theo giờ (≈) — số chính thức xem app.

## Chấm công (chỉ GIỜ — file gửi được cho talent)

Khuôn "Bảng chấm công" (mẫu 01a-LĐTL) nhưng đơn vị là **giờ**. Từ 06/12 **không có đơn giá / thành tiền / tab "Đơn giá"**
(file gửi cả cho talent — bảo mật rate); kế toán tính tiền ngoài file.

| Tab | Dùng để |
|---|---|
| **Công MM/YYYY** (mỗi tháng một tab, dựng lại từ sổ công mỗi lần đồng bộ) | Mỗi dòng = **một người × một vai**: người làm cả host lẫn trợ trong tháng có **2 dòng liền nhau (Host, Trợ)** — ô ngày 1…31, Số ca, Giờ công, Giờ đêm, OT, Kết thúc sớm, Trễ của TỪNG vai; STT / Họ tên / Tên gọi / Xác nhận / Ghi chú gộp dọc. Người một vai: 1 dòng. Dòng Tổng cộng · khung ký Người lập biểu / Kế toán / Giám đốc |
| **Chấm công · chi tiết** | Sổ công = NƠI LƯU: 1 dòng / người / vai / ca (ngày, kênh, ca theo lịch, phút, OT, sớm, trễ, giờ công, nguồn App / Gõ tay, Giờ đêm (phút) — cột cuối). Có bộ lọc. |

- **Giờ công = giờ ca theo LỊCH + OT − kết thúc sớm − trễ**; ca đổi người: mỗi người theo đoạn giờ của mình, OT/sớm/trễ tính cho
  người đứng tới cuối ca. Đúng luật tính lương của app (server chép `computeSessionPnl`) — đối chiếu T11: 401 ca, 38 người,
  2.116,62 giờ, **khớp app tới từng phút**. Ca huỷ / chưa diễn ra / nạp bù không tính; ca bị loại khỏi báo cáo vẫn tính (như app).
- **Giờ đêm** = phần Giờ công rơi vào khung đêm của vai: host sau 00:00, trợ sau 23:00 (tới 06:00), theo giờ làm thật
  (trễ / OT / kết thúc sớm), chỉ ca từ 01/12/2026 — chép `lib/nightOt.ts`. Đã NẰM TRONG Giờ công (không cộng thêm); % phụ cấp
  không ghi ra sheet. Đối chiếu 01/11→06/12: 930 dòng công khớp app 0 lệch (giờ công + phút đêm).
- App không gửi lương / rate ra sheet.
- Ca **gõ tay** lúc app lỗi cũng vào sổ công (nguồn "Gõ tay", giờ = bắt đầu → kết thúc trên dòng) và bảng tháng ghi chú
  "Có ca gõ tay — kiểm lại".
- **LiveOps ▸ Chốt bảng công tháng…** (nhập `11/2026`): khoá tab tháng đó — không dựng lại nữa, bảo vệ tab; ca sửa trên app sau
  chốt chỉ hiện "app hiện lệch ±x giờ" ở dòng 3. **Mở chốt bảng công…** để mở lại.
- Ô Xác nhận / Ghi chú kế toán được giữ khi bảng tự dựng lại (theo người; tìm cột theo tên tiêu đề nên bảng bố cục cũ có Đơn giá
  chuyển sang bố cục mới vẫn giữ). Người 2 vai: ô nằm ở dòng Host.
- **Cập nhật script 06/12:** (sau khi server mới đã deploy) dán lại `WorkingFileSync.gs` vào Apps Script → **Đồng bộ lại cả tháng…**
  nhập `2026-12` (ca T12 đã có trong sổ lấy lại phút đêm; T11 không có). Script mới chạy được với server cũ (Giờ đêm trống). Tab **Đơn giá** cũ script KHÔNG xoá (dữ liệu kế toán nhập) — tự xoá tay trước khi gửi file cho talent.

## Luật ghi

- Mỗi ca của app = một dòng, nhận ra bằng cột ẩn `app_id`. Đổi host/trợ, đổi giờ, up lại snapshot, đối soát… ⇒ dòng đó
  được ghi đè ở lượt kế tiếp.
- **Dòng không có `app_id` = người gõ tay ⇒ không bao giờ bị sửa/xoá.** Nếu app có ca trùng ngày + giờ bắt đầu (±30 phút),
  cột Nguồn số ghi "Gõ tay · đã có trên app" để ops dọn.
- Cột **`Ghi chú tay`** và mọi cột script không nhận ra tên (GMV CROSS, ADS COST, CO, Xu đã tung, …) ⇒ không đụng.
- Ô đang là công thức ⇒ giữ nguyên. Dòng mới được điền công thức Thứ / Giờ live / GMV/giờ.
- Ca huỷ / bị loại khỏi báo cáo ⇒ dòng giữ lại, chữ xám, Status live ghi lý do. Ca bị **xoá hẳn** trên app ⇒ chữ xám,
  Nguồn số "ĐÃ XOÁ TRÊN APP". Không xoá dòng (tránh lệch tham chiếu của người đang xem).
- **Sửa tay một ô số trên dòng có `app_id` sẽ bị app ghi đè** — app là nguồn chuẩn. Ghi chú thì để ở `Ghi chú tay`.

## Số trên sheet khác Working File cũ thế nào

- Tab là bản sao file cũ vẫn chạy: script nhận cột theo tên cũ (Thời gian bắt đầu, Status live, LINK DASHBOARD 1…),
  chỉ thêm luật tô màu, không đổi bố cục cũ.
- **Một ca một dòng, số riêng của ca** (app đã chia số theo ca), không gộp ô cho cả phiên. Đổi người giữa ca ghi
  "Trang (2h) → Nhật (1h)".
- **GMV cao hơn số team từng gõ** (đo T11: −2% tới +21% theo tab): sheet cũ gõ lúc hết ca, app lấy số đã đối soát.
  Cột Nguồn số cho biết: Giao ca / Đã đối soát / Nhập tay trên app / Chưa có số / Chưa live.
- **ERR, CTR LIVE, CTOR tính lại từ số đếm của riêng ca** (ERR = View ÷ Impression; CTR LIVE = click sản phẩm ÷ View;
  CTOR = đơn ÷ click), nên có thể khác tỷ lệ dashboard TikTok của cả room mà team từng chép.
- Ca **hôm nay chưa live** cũng có dòng (giờ lịch, Nguồn số "Chưa live") — app lỗi thì team điền số vào chính dòng đó.
- Link dashboard: TikTok dựng từ room id. Shopee: app không có mã phiên Shopee ⇒ trống, trừ khi người giao ca đã dán link.

## Cập nhật script

Apps Script trong sheet là BẢN DÁN — sửa `WorkingFileSync.gs` trong repo thì phải dán lại: Extensions ▸ Apps Script ▸ chọn
hết ▸ dán bản mới ▸ Lưu ▸ tải lại sheet. Đổi bố cục / định dạng thì bấm thêm LiveOps ▸ Dựng lại các tab từ đầu….

## Kỹ thuật

- Server: `POST /api/sheet-feed` ([src/server/sheetFeed.ts](../../src/server/sheetFeed.ts)), header
  `Authorization: Bearer <SHEET_FEED_TOKEN>`. Đọc bằng service role, trả đúng các cột trên (không lương/rate/target).
- Egress Supabase đo 01/12 trên DB thật: hỏi khi không đổi 0,2 KB; ca tương lai thay đổi (ngoài cửa sổ) 0,2 KB; mỗi ca đổi
  ~1 KB; cả cửa sổ 1/11→1/12 (506 ca) 494 KB. Ước ~10–15 MB/tháng ≈ 0,2–0,3% hạn mức Free 5 GB (bằng ~2–3 lần admin mở app).
- Test: [tests/sheetFeed.test.ts](../../tests/sheetFeed.test.ts) chạy chính file `.gs` trong vm với Google Sheet giả.
- Công thức (Thứ, Giờ live, GMV/giờ, SPARKLINE) viết theo vùng của sheet: Google KHÔNG tự đổi dấu khi script ghi
  (02/12: sheet vùng Việt Nam ra toàn #ERROR!). Lần chạy đầu script thử `=SUM(1,2)` để biết sheet dùng "," hay ";"
  (vùng VN: đối số ";", mảng `{a\b;c\d}`), nhớ theo vùng, rồi đổi mọi công thức (`fx_`). Đổi vùng sheet ⇒ tự thử lại.
- Lộ mã ⇒ đổi `SHEET_FEED_TOKEN` trên Vercel + Redeploy, rồi LiveOps ▸ Cài đặt… dán mã mới.
