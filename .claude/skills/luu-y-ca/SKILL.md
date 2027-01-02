---
name: luu-y-ca
description: Lấy số từ Seller Center (hàng hết, mã đang bán được trên live, CTKM đang chạy) và soạn thành Lưu ý ca cho trợ live, host của một brand, rồi dán vào Bảng Vận Hành. Dùng khi user nhắn "cào <brand>", "lấy lưu ý ca <brand>", "cập nhật lưu ý ca", "hôm nay <brand> hết hàng gì", "soạn note cho trợ live".
---

# Lưu ý ca

User gọi khi cần, không có lịch chạy. Trả lời tiếng Việt, câu ngắn. Một lần khoảng 5 phút mỗi shop (đo VERA TikTok 03/01/2027).

## Luật
- Seller Center chỉ xem và xuất file: không sửa tồn, không bấm "Về lại hàng", "Sao chép", không đổi khuyến mãi, không đổi tài khoản.
- Gặp đăng nhập, CAPTCHA, mã xác minh: dừng, nhờ user làm trên chính tab đó.
- Kiểm **tên shop ở góc phải**. Mỗi shop nằm ở một cửa sổ Chrome riêng: gọi `list_connected_browsers`, thử từng cái tới khi đúng tên shop. Không thấy thì nhờ user mở.
- Chưa dán vào app khi user chưa duyệt bản soạn.
- Repo công khai: không commit file tải về, tồn kho, doanh số.
- Không đoán. Khuyến mãi không hiểu thì hỏi user, đừng viết.

## Các bước (TikTok, gốc `https://seller-vn.tiktok.com`)
1. **Tồn kho** `/product/stock`: dán cả `scripts/stock_now.js` vào `javascript_tool`, gọi `stockNow.start()`, hỏi `stockNow.status()` tới khi `done` (khoảng 90 giây). `out` phải bằng ô "Hết hàng" ở đầu trang. Xong gọi `stockNow.save("<BRAND>")`.
2. **CTKM** `/promotion/marketing-tools/management`, tab **Đang diễn ra**. Rê chuột vào mũi tên cạnh tên để đọc nội dung thật (vd "M2/5" = mua 2 giảm 5%).
   Không dùng file khuyến mãi tháng: nó không biết khuyến mãi đã bị tắt. Voucher qua chat (vd "VC SORRY") và giảm giá nền không phải thứ để nói trên live, bỏ qua.
3. **Bán 7 ngày** `/compass/product-analysis`: mở ra là 7 ngày tính cả hôm nay, bấm Xuất.
4. `node .claude/skills/luu-y-ca/scripts/draft.mjs <ton.csv> <product_list.xlsx>` in ra hai danh sách ứng viên.
5. Viết lại thành câu ngắn rồi gửi user xem:
   - **Hết hàng:** gom theo mã; nói màu, size đã hết và còn gì thay. Cùng mã còn ở listing khác thì không ghi là hết. Quà tặng hết thì ghi "đừng hứa tặng".
   - **Cần đẩy:** 3 tới 5 mã, xếp theo **doanh số live của shop**, còn đủ tồn. Không xếp theo doanh số toàn shop.
   - **CTKM, deal:** nội dung và ngày kết thúc. Quà đang chạy mà vừa bị tắt thì nhắc đừng nói nữa.
   - Không viết "sắp hết" (đo tháng 12 chỉ đúng 35%).
6. User duyệt thì mở app, **Bảng Vận Hành → Lưu ý ca → chọn kênh**, dán đúng dạng dưới, bấm Lưu:

```
SỐ TỪ SÀN | VERA | TikTok | 2027-01-03 00:18
Hết hàng: …
Cần đẩy: …
CTKM: …
```

Dòng đầu phải đúng tên brand như trong app, sàn và giờ lấy số. Bản mới thay hết dòng từ sàn cũ của kênh, dòng OPS ghi tay giữ nguyên. Dòng từ sàn hiện tới hết ngày kế tiếp rồi tự ẩn.

## Chưa làm
Shopee: chưa thử trang nào. Lần đầu user yêu cầu thì dò trang tồn kho, khuyến mãi, sản phẩm rồi bổ sung vào đây.
