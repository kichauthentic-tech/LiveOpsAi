-- 0240 — TALENT THẤY TARGET CA (user 02/12: "ở role talent cũng cần thấy target ca").
--
-- Target ca không nằm trên live_sessions (cột target_gmv = 0 ở mọi ca) mà ở Kế Hoạch Tháng đã chốt (brand_month_plan_slots, nối
-- qua slot_id → shift_slots → session) và ca tăng cường (plan_boost_slots). RLS hai bảng chỉ cho ceo/ops/trainer/admin (+ brand đọc
-- kế hoạch của mình) ⇒ app talent nạp về 0 dòng, thẻ ca không có viên target, Cửa sổ ca không có "% target".
--
-- Không mở RLS cả bảng cho talent: dòng kế hoạch còn ghi chú, ngân sách Ads, target shop… Hàm này chỉ trả ĐÚNG hai thứ client cần
-- để gắn target vào ca (applyAllocatedTargets): id shift_slot + target, kèm cờ ca tăng cường (không cộng vào target tháng).
-- Talent đã thấy GMV/target ca của người khác như ops (user chốt 11/10, phương án A) ⇒ trả mọi ca trong cửa sổ, không lọc theo người.
--
-- Cửa sổ: từ p_from (client gửi đầu tháng trước — cùng cửa sổ cặp slot → ca của fetchTalentShiftSlots). Chỉ role talent gọi được
-- (role khác đọc thẳng bảng như cũ). Đo trước khi viết: ~1.300 dòng kế hoạch đã chốt toàn bộ lịch sử; cửa sổ 2–3 tháng ~400 dòng
-- × ~60 byte ⇒ ~25 KB mỗi lần mở app talent.
--
-- Không đổi bảng. Chạy lại được. Client mới gặp DB chưa chạy 0240 ⇒ PGRST202 ⇒ không có target (như trước), không báo lỗi.

create or replace function public.talent_shift_targets(p_from date)
returns table (slot_id uuid, target_gmv numeric, is_boost boolean)
language sql
stable
security definer
set search_path = public
as $$
  select ps.slot_id, ps.target_gmv, false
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
     and b.date >= p_from;
$$;

revoke all on function public.talent_shift_targets(date) from public, anon;
grant execute on function public.talent_shift_targets(date) to authenticated;

-- Chốt: hàm có mặt, security definer, anon không gọi được.
do $$
begin
  if to_regprocedure('public.talent_shift_targets(date)') is null then
    raise exception '0240 chốt 1: thiếu talent_shift_targets(date)';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.talent_shift_targets(date)'::regprocedure) then
    raise exception '0240 chốt 2: talent_shift_targets phải là security definer';
  end if;
  if has_function_privilege('anon', 'public.talent_shift_targets(date)', 'execute') then
    raise exception '0240 chốt 3: anon không được gọi talent_shift_targets';
  end if;
end $$;
