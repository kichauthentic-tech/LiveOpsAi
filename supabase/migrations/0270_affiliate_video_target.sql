-- 0270 — Affiliate: target video theo tháng (27/12/2026).
--
-- Kế hoạch Affiliate (0155) chỉ có target cho từng phiên live, trong khi phần lớn doanh số affiliate đến từ video.
-- Thêm hai số KHÔNG BẮT BUỘC vào dòng (brand, tháng) sẵn có: GMV từ video, số video đăng mới. Để trống = chưa đặt target.
-- Thực đạt không lưu ở đây: tính từ file đơn và file Video ở Dữ Liệu Gốc.
--
-- Chỉ thêm cột, không đụng dữ liệu cũ, không đổi quyền. Không liên quan 0269 (loại file): chạy trước hay sau đều được. Chạy lại không sao.
-- App bản mới chạy được khi chưa có hai cột này: phần target video báo chưa bật, phần còn lại như cũ.

alter table brand_affiliate_plan_months add column if not exists video_target_gmv numeric check (video_target_gmv >= 0);
alter table brand_affiliate_plan_months add column if not exists video_target_posts integer check (video_target_posts >= 0);

comment on column brand_affiliate_plan_months.video_target_gmv is 'Target GMV từ video affiliate của tháng. Trống = chưa đặt.';
comment on column brand_affiliate_plan_months.video_target_posts is 'Target số video affiliate đăng mới trong tháng. Trống = chưa đặt.';

notify pgrst, 'reload schema';
