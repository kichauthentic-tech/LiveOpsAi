-- 0263 — Talent "Đã nghỉ" (26/12, user: người đã nghỉ không còn hiện khi xếp ca).
--
-- talents.left_on = ngày nghỉ (NULL = đang làm). Từ ngày đó người này không vào danh sách chọn cho ca có ngày >= left_on.
-- Ca trước ngày nghỉ vẫn chọn được để sửa sổ cũ; ca, lương, số liệu đã có KHÔNG đổi. Không tự gỡ người khỏi ca sắp tới.
-- Ghi qua policy talents_write_ceo_ops sẵn có (ceo/admin/operations); talent không tự đổi được (0058 whitelist 3 cột).
--
-- View talents_secure: cùng cột, cùng thứ tự với 0198, chỉ THÊM left_on ở cuối (create or replace view chỉ cho thêm cuối).
-- left_on không che: app talent cần để không mời người đã nghỉ nhận ca (đổi ca / nhường ca).
-- Chạy trước hay sau deploy đều được: client cũ bỏ qua cột mới; client mới thiếu cột thì coi mọi người đang làm.
-- Chạy lại nhiều lần vẫn an toàn.

alter table public.talents add column if not exists left_on date;
comment on column public.talents.left_on is 'Ngày nghỉ việc; NULL = đang làm. Từ ngày này không hiện khi xếp ca.';

create or replace view public.talents_secure as
select
  id,
  name,
  avatar,
  role,
  gender,
  niches,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then avg_gmv_per_session end as avg_gmv_per_session,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then total_gmv end as total_gmv,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then ctr_avg end as ctr_avg,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then cvr_avg end as cvr_avg,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then rate_per_session end as rate_per_session,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then commission_rate end as commission_rate,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then overall_score end as overall_score,
  availability_status,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then brands_worked_with end as brands_worked_with,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then phone end as phone,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then date_of_birth end as date_of_birth,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'operations', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then profile_id end as profile_id,
  created_at,
  updated_at,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then rate_per_hour end as rate_per_hour,
  nickname,
  case when coalesce((select current_user_role())::text, '') in ('ceo', 'admin', 'trainer')
         or profile_id = (select auth.uid()) or id = (select current_user_talent_id())
       then assistant_rate_per_hour end as assistant_rate_per_hour,
  left_on
from public.talents;

revoke all on public.talents_secure from public, anon, authenticated;
grant select on public.talents_secure to authenticated;

-- Chốt tự kiểm
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'talents_secure' and column_name = 'left_on') then
    raise exception '0263: talents_secure thiếu left_on';
  end if;
  if has_table_privilege('authenticated', 'public.talents_secure', 'UPDATE') or has_table_privilege('anon', 'public.talents_secure', 'SELECT') then
    raise exception '0263: talents_secure mở quyền thừa';
  end if;
end $$;

notify pgrst, 'reload schema';
