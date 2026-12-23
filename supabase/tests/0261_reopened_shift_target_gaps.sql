-- Kiểm 0261 trên Postgres TRỐNG (nạp luôn bộ kiểm 0247 làm nền). Chạy từ thư mục gốc:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/0261_reopened_shift_target_gaps.sql
-- Ca thử nằm quanh "hôm nay" trong tháng này. Ngày mùng 1 không có "hôm qua cùng tháng" nên S7 tự bỏ qua.
\i supabase/tests/0247_reopened_shift_gets_target.sql
\i supabase/migrations/0261_reopened_shift_target_gaps.sql
\i supabase/migrations/0261_reopened_shift_target_gaps.sql

update brand_month_plans set status = 'draft';
select mk('p', -1, 10, 0, true);
select mk('q', 0, 10, 0, true);
select mk('r', 5, 10, 0, true);
select mk('old', -40, 10, 0, true);
update brand_month_plans set status = 'locked';
select total() as t0 \gset
select extract(day from today()) > 1 as has_yesterday \gset

-- S7: mở lại SAU ngày live.
\if :has_yesterday
update live_sessions set status = 'Completed' where id = md5('sp')::uuid;
update shift_slots set status = 'finalized' where id = md5('p')::uuid;
select check_('S7 ca hôm qua mở lại có target', t('p') > 0);
select check_('S7 tổng tháng giữ nguyên', total() = :t0);
\endif

-- S8: ca sắp tới vẫn như 0247.
update live_sessions set status = 'Upcoming' where id = md5('sr')::uuid;
update shift_slots set status = 'finalized' where id = md5('r')::uuid;
select check_('S8 ca sắp tới mở lại có target', t('r') > 0);
select check_('S8 tổng tháng giữ nguyên', total() = :t0);

-- S9: tháng đã khép không đụng.
update live_sessions set status = 'Completed' where id = md5('sold')::uuid;
update shift_slots set status = 'finalized' where id = md5('old')::uuid;
select check_('S9 tháng đã khép giữ 0', t('old') = 0);

-- S10: cuối tháng — không còn ca nào từ ngày mai. Dời mọi ca đang có về các ngày đã qua (tắt trigger khi dựng cảnh).
set session_replication_role = replica;
update brand_month_plan_slots set date = date - 10 where date > today();
set session_replication_role = origin;
update live_sessions set status = 'Upcoming' where id = md5('sq')::uuid;
update shift_slots set status = 'finalized' where id = md5('q')::uuid;
select check_('S10 ca cuối tháng mở lại có target', (select target_gmv from brand_month_plan_slots where slot_id = md5('q')::uuid) > 0);
select check_('S10 tổng tháng giữ nguyên', total() = :t0);
select check_('S10 không ca nào âm', not exists (select 1 from brand_month_plan_slots where target_gmv < 0));
select check_('S10 cửa retarget đã đóng', coalesce(current_setting('app.retarget_plan', true), '') = '');
