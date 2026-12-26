-- 0264 — Kho Dữ Liệu Gốc nhận thêm lịch sử tồn kho TikTok (26/12/2026), cho màn Toàn Cảnh Tháng:
--   tiktok_stock_history  "ton-kho_TikTok_…csv" — mỗi dòng là một SKU trong một ngày: tồn cuối ngày, nhập, bán.
-- Seller Center chỉ giữ lịch sử kho 1 tháng và không có nút xuất, nên file do skill cap-nhat-so-lieu-thang ghi ra.
-- Chỉ mở ràng buộc report_type, không đụng dữ liệu. Danh sách giữ đủ giá trị của 0263_dataraw_add_traffic_files (nhánh
-- report, ĐÃ chạy trên DB) dù file đó chưa có ở main — bỏ sót là lệnh báo lỗi với dòng đã lưu. Chạy lại nhiều lần không sao.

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
    'tiktok_stock_history'
  ]));
end $$;

do $$
begin
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'brand_dataraw_imports_report_type_check')) !~ 'tiktok_video_performance.*tiktok_stock_history' then
    raise exception '0264: danh sách loại file chưa có tiktok_stock_history';
  end if;
end $$;
