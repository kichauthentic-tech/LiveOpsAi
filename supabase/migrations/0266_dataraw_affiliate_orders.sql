-- 0266 — Kho Dữ Liệu Gốc nhận file đơn affiliate (27/12/2026), cho màn Affiliate:
--   tiktok_affiliate_orders  "affiliate_orders_….csv" (Trung tâm liên kết → Đơn hàng liên kết → Xuất đơn hàng)
--   shopee_affiliate_orders  báo cáo chuyển đổi của Shopee (Tiếp thị liên kết → Báo cáo chuyển đổi), mở sẵn
-- File KOL Shopee dùng loại shopee_kol đã mở từ 0263.
-- Dòng lưu gộp theo ngày, creator, sản phẩm. Không có mã đơn, không có thông tin khách.
-- Chỉ mở ràng buộc report_type, không đụng dữ liệu. Danh sách giữ đủ giá trị của 0265.
-- KHÔNG chạy lại file này sau 0267: 0267 đã gồm danh sách dưới đây và thêm campaign sàn, chạy lại 0266 thì app từ chối file campaign.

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
    'tiktok_orders', 'tiktok_settlement',
    'tiktok_affiliate_orders', 'shopee_affiliate_orders'
  ]));
end $$;

do $$
begin
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'brand_dataraw_imports_report_type_check')) !~ 'tiktok_settlement.*tiktok_affiliate_orders.*shopee_affiliate_orders' then
    raise exception '0266: danh sách loại file chưa có file đơn affiliate';
  end if;
end $$;
