-- 0265 — Kho Dữ Liệu Gốc nhận file đơn hàng (26/12/2026), cho phần Đơn hàng của Toàn Cảnh Tháng và Report Tháng:
--   tiktok_orders      "Tất cả đơn hàng-….csv" (Đơn hàng → Quản lý đơn hàng → Xuất)
--   tiktok_settlement  "income_….xlsx" (Tài chính → Giao dịch → Đã quyết toán → Xuất): phí sàn
--   shopee_orders      "Order.all….xlsx" (Quản Lý Đơn Hàng → Tất cả → Xuất), đã mở từ 0263, giữ lại
-- Dòng lưu là số đếm theo ngày, giờ, kênh. Không có mã đơn, không có tên, số điện thoại, địa chỉ hay tài khoản của khách.
-- Chỉ mở ràng buộc report_type, không đụng dữ liệu. Danh sách giữ đủ giá trị của 0264. Chạy lại nhiều lần không sao.

do $$
begin
  alter table brand_dataraw_imports drop constraint if exists brand_dataraw_imports_report_type_check;
  alter table brand_dataraw_imports add constraint brand_dataraw_imports_report_type_check check (report_type = any (array[
    'shop_promotion', 'product_list', 'live_analysis', 'shop_analytics', 'live_performance_core_stats',
    'product_card_traffic_stats', 'creator_live_performance', 'transaction_analysis_creator_list', 'ads_campaign_overview',
    'shopee_live_list', 'shopee_product_list', 'shopee_daily', 'shopee_overview',
    'shopee_ads', 'affiliate_live_analysis',
    'shopee_shop_ads', 'shopee_product_ads',
    'shopee_shop_stats', 'shopee_voucher', 'shopee_discount', 'shopee_composition', 'shopee_shop_products',
    'shopee_traffic', 'shopee_product_overview', 'shopee_product_detail', 'shopee_flash_sale', 'shopee_kol', 'shopee_orders',
    'tiktok_video_performance',
    'tiktok_stock_history',
    'tiktok_orders', 'tiktok_settlement'
  ]));
end $$;

do $$
begin
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'brand_dataraw_imports_report_type_check')) !~ 'tiktok_stock_history.*tiktok_orders.*tiktok_settlement' then
    raise exception '0265: danh sách loại file chưa có file đơn hàng';
  end if;
end $$;
