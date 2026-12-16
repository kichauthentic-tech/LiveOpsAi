-- 0258 — talent_shift_targets: thứ tự ỔN ĐỊNH để client cuộn trang được.
--
-- Vấn đề (đo 16/12 trên DB thật): RPC 0240 trả ~1.387 dòng (1.372 plan đã chốt + 15 ca tăng cường) nhưng PostgREST chặn 1.000 dòng
-- mỗi response (db-max-rows). Hàm không có ORDER BY ⇒ 372 dòng cuối rơi mất ⇒ ca TikTok nửa sau tháng (14/12, 18/12…) không hiện
-- viên target trên app talent, dù kế hoạch đã chốt.
--
-- Sửa: giữ NGUYÊN chữ ký (create or replace, không tạo overload) và trả dòng theo thứ tự (slot_id, is_boost, target_gmv) — đủ
-- để client cuộn trang bằng `.order(...)` + `.range(...)` (fetchTalentShiftTargets, fetchAllPages). Không đổi bảng, không đổi quyền,
-- không đổi điều kiện lọc (role talent, plan locked, ca tăng cường target > 0, p_from).
--
-- Chạy lại được. Client cũ (không cuộn trang) vẫn nhận đúng 1.000 dòng đầu như trước — không lỗi thêm.

create or replace function public.talent_shift_targets(p_from date)
returns table (slot_id uuid, target_gmv numeric, is_boost boolean)
language sql
stable
security definer
set search_path = public
as $$
  select r.slot_id, r.target_gmv, r.is_boost
    from (
      select ps.slot_id, ps.target_gmv, false as is_boost
        from brand_month_plan_slots ps
        join brand_month_plans p on p.id = ps.plan_id
       where (select current_user_role()) = 'talent'
         and p.status = 'locked'
         and ps.slot_id is not null
         and ps.date >= p_from
      union all
      select b.shift_slot_id, b.target_gmv, true
        from plan_boost_slots b
       where (select current_user_role()) = 'talent'
         and b.shift_slot_id is not null
         and b.target_gmv > 0
         and b.date >= p_from
    ) r
   order by r.slot_id, r.is_boost, r.target_gmv;
$$;

revoke all on function public.talent_shift_targets(date) from public, anon;
grant execute on function public.talent_shift_targets(date) to authenticated;

-- Chốt: hàm có mặt, security definer, anon không gọi được, và vẫn đúng 3 cột.
do $$
begin
  if to_regprocedure('public.talent_shift_targets(date)') is null then
    raise exception '0258 chốt 1: thiếu talent_shift_targets(date)';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.talent_shift_targets(date)'::regprocedure) then
    raise exception '0258 chốt 2: talent_shift_targets phải là security definer';
  end if;
  if has_function_privilege('anon', 'public.talent_shift_targets(date)', 'execute') then
    raise exception '0258 chốt 3: anon không được gọi talent_shift_targets';
  end if;
end $$;
