-- 0263 — Kho Dữ Liệu Gốc nhận thêm 6 file Shopee và file video TikTok mà trước đây app chưa đọc (25/12/2026):
--   shopee_traffic           "traffic_overview_…xlsx"            — khách vào shop: mới / cũ, tỷ lệ thoát, thời gian xem
--   shopee_product_overview  "productoverview…xlsx"              — khách xem → thêm giỏ → đặt → xác nhận theo ngày
--   shopee_product_detail    "parentskudetail…xlsx"              — từng sản phẩm: thêm giỏ, mua lại, giá kém cạnh tranh
--   shopee_flash_sale        "In_Shop_Flash_Sale_Metrics_…xlsx"  — Flash Sale của shop
--   shopee_kol               "AMSAffiliatePerformance_…csv"      — KOL ra đơn trong tháng (không lưu hoa hồng)
--   shopee_orders            "Order.all…xlsx"                    — số tổng về đơn huỷ (không lưu thông tin khách)
--   tiktok_video_performance "Video Performance List_…xlsx"      — từng video: lượt xem, bấm vào sản phẩm, đơn, GMV
-- (Creator List và Product Card Traffic Stats của TikTok đã có trong danh sách từ 0064 / 0074.)
-- Chỉ mở ràng buộc report_type, không đụng dữ liệu; danh sách giữ đủ giá trị của 0193. Chạy lại nhiều lần không sao.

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
    'tiktok_video_performance'
  ]));
end $$;

do $$
begin
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'brand_dataraw_imports_report_type_check')) !~ 'shopee_flash_sale.*shopee_kol.*shopee_orders.*tiktok_video_performance' then
    raise exception '0263: danh sách loại file chưa có shopee_flash_sale / shopee_kol / shopee_orders / tiktok_video_performance';
  end if;
end $$;
