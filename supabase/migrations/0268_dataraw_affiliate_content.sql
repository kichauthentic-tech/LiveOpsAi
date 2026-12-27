-- 0268 — Kho Dữ Liệu Gốc nhận hai file cho tab Video và live của màn Affiliate (27/12/2026):
--   tiktok_affiliate_videos   "Transaction_Analysis_Video_List_….xlsx", mỗi video của creator một dòng
--   tiktok_affiliate_lives    "Transaction_Analysis_Live_List_….xlsx", mỗi buổi live của creator một dòng
-- Chỉ mở ràng buộc report_type, không đụng dữ liệu. Danh sách giữ đủ giá trị của 0267. Đừng chạy lại 0265, 0266, 0267 sau file này.
-- Chạy lại nhiều lần không sao.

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
    'tiktok_affiliate_orders', 'shopee_affiliate_orders',
    'tiktok_campaigns', 'shopee_campaigns',
    'tiktok_affiliate_videos', 'tiktok_affiliate_lives'
  ]));
end $$;

do $$
begin
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'brand_dataraw_imports_report_type_check')) !~ 'tiktok_affiliate_orders.*shopee_campaigns.*tiktok_affiliate_videos.*tiktok_affiliate_lives' then
    raise exception '0268: danh sách loại file chưa có video và live affiliate';
  end if;
end $$;
