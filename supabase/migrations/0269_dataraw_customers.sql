-- 0269 — Kho Dữ Liệu Gốc nhận file khách hàng TikTok (27/12/2026), cho tab Khách hàng của Analytics:
--   tiktok_customers   "khach-hang_TikTok_<tháng>.csv" do skill cap-nhat-so-lieu-thang đọc từ trang Phân tích khách hàng
-- Chỉ mở ràng buộc report_type, không đụng dữ liệu. Danh sách giữ đủ giá trị của 0268 (video và live affiliate) ⇒ chạy trước hay sau
-- 0268 đều được, nhưng chạy 0268 SAU file này thì phải chạy lại file này. Chạy lại nhiều lần không sao.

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
    'tiktok_affiliate_videos', 'tiktok_affiliate_lives',
    'tiktok_customers'
  ]));
end $$;

do $$
begin
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'brand_dataraw_imports_report_type_check')) !~ 'shopee_campaigns.*tiktok_affiliate_videos.*tiktok_affiliate_lives.*tiktok_customers' then
    raise exception '0269: danh sách loại file chưa có khách hàng';
  end if;
end $$;
