-- 0247 — Ca huỷ được MỞ LẠI mà dòng kế hoạch đang target 0 ⇒ tự cấp target, tổng tháng giữ nguyên.
--
-- Vết đo 07/12/2026 (30 ca T12: VERA TikTok 10, VERA Shopee 14, Franklin Shopee 6): các ca này đang huỷ lúc target T12 được chia
-- (01/12) nên dòng kế hoạch nhận 0 — đúng. Ngày 03–04/12 OP mở lại (khôi phục ca / công bố ca mở) và không đường nào cấp target:
-- 0236 chỉ TRẢ LẠI `cancelled_target` mà chính nó đã dồn đi, ca huỷ từ trước khi có target thì không có gì để trả. Thẻ ca trống,
-- không ai được báo.
--
-- Luật cấp (cùng cách đã bù tay 07/12, user duyệt):
--   · Mức/giờ = trung bình các ca còn chạy CÙNG NGÀY; cả ngày chưa có target thì trung vị ngày cùng đợt, cùng trong tuần/cuối tuần.
--   · Lấy phần đó từ MỌI ca còn chạy từ ngày mai của kế hoạch theo cùng một tỷ lệ (không chỉ cùng đợt: đợt ngày thường nhỏ, gom
--     một chỗ làm ca ngày thường mất tới một nửa target).
-- Chỉ chạy khi ca TỪ HUỶ SỐNG LẠI. Target 0 do người đặt ở lưới hay do "Chia lại" thì giữ nguyên.
-- Chạy lại nhiều lần không sao.

create or replace function private.grant_reopened_target(p_plan_slot_id uuid) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_ps brand_month_plan_slots%rowtype;
  v_plan brand_month_plans%rowtype;
  v_camp jsonb;
  v_bucket text;
  v_weekend boolean;
  v_hours numeric;
  v_rate numeric;
  v_pool numeric;
  v_want numeric;
  v_amount numeric;
  v_label text;
  v_batch uuid := gen_random_uuid();
  v_prev text := coalesce(current_setting('app.retarget_plan', true), '');
begin
  -- "Chia lại theo lịch hiện có" tự đặt target mọi ca.
  if v_prev <> '' then
    return 0;
  end if;
  -- Ca có phần đã dồn đi thì 0236 trả lại trước (idempotent — trigger của 0236 chạy sau cũng không trả hai lần).
  perform rebalance_cancelled_plan_slot(p_plan_slot_id);

  select * into v_ps from brand_month_plan_slots where id = p_plan_slot_id for update;
  if v_ps.id is null or coalesce(v_ps.target_gmv, 0) > 0 or v_ps.date < v_today
     or not private.plan_slot_is_live(v_ps.slot_id) then
    return 0;
  end if;
  select * into v_plan from brand_month_plans where id = v_ps.plan_id;
  if v_plan.status is distinct from 'locked' then
    return 0;
  end if;

  v_camp := coalesce(v_plan.camp_ranges, '{}'::jsonb);
  v_bucket := private.plan_camp_bucket(v_ps.date, v_camp);
  v_weekend := extract(isodow from v_ps.date) in (6, 7);
  v_hours := extract(epoch from (v_ps.end_time - v_ps.start_time
             + case when v_ps.end_time <= v_ps.start_time then interval '24 hours' else interval '0' end)) / 3600;

  with r as (
    select ps.date,
           ps.target_gmv / nullif(extract(epoch from (ps.end_time - ps.start_time
             + case when ps.end_time <= ps.start_time then interval '24 hours' else interval '0' end)) / 3600, 0) as rate
      from brand_month_plan_slots ps
     where ps.plan_id = v_ps.plan_id and ps.id <> v_ps.id and ps.target_gmv > 0
       and private.plan_slot_is_live(ps.slot_id)
  )
  select coalesce(
           (select avg(rate)::numeric from r where date = v_ps.date),
           (select (percentile_cont(0.5) within group (order by rate))::numeric from r
             where private.plan_camp_bucket(date, v_camp) = v_bucket and (extract(isodow from date) in (6, 7)) = v_weekend),
           (select (percentile_cont(0.5) within group (order by rate))::numeric from r
             where private.plan_camp_bucket(date, v_camp) = v_bucket),
           (select (percentile_cont(0.5) within group (order by rate))::numeric from r))
    into v_rate;

  select coalesce(sum(ps.target_gmv), 0) into v_pool
    from brand_month_plan_slots ps
   where ps.plan_id = v_ps.plan_id and ps.id <> v_ps.id and ps.date > v_today and private.plan_slot_is_live(ps.slot_id);

  -- Kế hoạch chưa có target, hoặc không còn ca nào phía trước để lấy: để 0.
  if v_rate is null or v_pool <= 0 or v_hours <= 0 then
    return 0;
  end if;
  v_want := v_rate * v_hours;
  v_amount := round(v_pool * v_want / (v_pool + v_want) / 1000) * 1000;
  if v_amount <= 0 then
    return 0;
  end if;

  v_label := to_char(v_ps.date, 'DD/MM') || ' ' || to_char(v_ps.start_time, 'HH24:MI');
  -- '*' không trùng đợt nào ⇒ spread_plan_target chia trên cả tháng. Số trả về mang dấu của số lấy ra.
  v_amount := -private.spread_plan_target(v_ps.plan_id, v_ps.id, '*', -v_amount, v_batch, 'Bù target cho ca mở lại ' || v_label);
  if v_amount <= 0 then
    return 0;
  end if;
  perform set_config('app.retarget_plan', v_ps.plan_id::text, true);
  update brand_month_plan_slots set target_gmv = v_amount where id = v_ps.id;
  perform set_config('app.retarget_plan', v_prev, true);
  insert into plan_target_audit (batch_id, plan_id, plan_slot_id, date, start_time, end_time, old_target, new_target, note, changed_by)
  values (v_batch, v_ps.plan_id, v_ps.id, v_ps.date, v_ps.start_time, v_ps.end_time, 0, v_amount, 'Ca mở lại — cấp target', auth.uid());
  return v_amount;
end;
$$;
revoke all on function private.grant_reopened_target(uuid) from public, anon, authenticated;

-- ===== Bốn đường một ca huỷ sống lại =====
-- 1) Ca chờ / slot đổi từ 'cancelled' về mở hoặc chốt (Điều Phối mở lại, khôi phục ca).
create or replace function private.trg_grant_from_shift_slot() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  for r in select id from brand_month_plan_slots where slot_id = new.id loop
    perform private.grant_reopened_target(r.id);
  end loop;
  return new;
end;
$$;

-- 2) Phiên đổi từ 'Cancelled' về trạng thái khác.
create or replace function private.trg_grant_from_session() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  for r in
    select ps.id from brand_month_plan_slots ps join shift_slots s on s.id = ps.slot_id where s.session_id = new.id
  loop
    perform private.grant_reopened_target(r.id);
  end loop;
  return new;
end;
$$;

-- 3) Dòng kế hoạch rời một ca đã huỷ sang ca thay thế (0219 nối lại, Chốt lại).
create or replace function private.trg_grant_from_plan_slot() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from shift_slots where id = old.slot_id and status <> 'cancelled') then
    perform private.grant_reopened_target(new.id);
  end if;
  return new;
end;
$$;

-- 4) Ca mới tạo đúng khung của một ca đã huỷ (mở lại ca không còn slot; 0219 nối dòng kế hoạch đang trống slot).
create or replace function private.trg_grant_from_new_slot() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  if not exists (
       select 1 from shift_slots t
        where t.id <> new.id and t.status = 'cancelled' and t.brand_id = new.brand_id and t.platform = new.platform
          and t.date = new.date and t.start_time = new.start_time and t.end_time = new.end_time)
     and not exists (
       select 1 from live_sessions x
        where x.status = 'Cancelled' and x.brand_id = new.brand_id and x.platform = new.platform
          and x.date = new.date and x.start_time = new.start_time and x.end_time = new.end_time) then
    return new;
  end if;
  for r in select id from brand_month_plan_slots where slot_id = new.id loop
    perform private.grant_reopened_target(r.id);
  end loop;
  return new;
end;
$$;

-- Deferred như 0236: đọc trạng thái CUỐI của transaction.
drop trigger if exists trg_grant_reopened_target on shift_slots;
create constraint trigger trg_grant_reopened_target
  after update of status on shift_slots
  deferrable initially deferred
  for each row
  when (old.status = 'cancelled' and new.status <> 'cancelled')
  execute function private.trg_grant_from_shift_slot();

drop trigger if exists trg_grant_reopened_target on live_sessions;
create constraint trigger trg_grant_reopened_target
  after update of status on live_sessions
  deferrable initially deferred
  for each row
  when (old.status = 'Cancelled' and new.status <> 'Cancelled')
  execute function private.trg_grant_from_session();

drop trigger if exists trg_grant_reopened_target on brand_month_plan_slots;
create constraint trigger trg_grant_reopened_target
  after update of slot_id on brand_month_plan_slots
  deferrable initially deferred
  for each row
  when (old.slot_id is not null and new.slot_id is not null and new.slot_id is distinct from old.slot_id)
  execute function private.trg_grant_from_plan_slot();

drop trigger if exists trg_grant_reopened_target_new on shift_slots;
create constraint trigger trg_grant_reopened_target_new
  after insert on shift_slots
  deferrable initially deferred
  for each row
  when (new.status <> 'cancelled')
  execute function private.trg_grant_from_new_slot();

do $$
begin
  if (select count(*) from pg_trigger where tgname in ('trg_grant_reopened_target', 'trg_grant_reopened_target_new')) < 4 then
    raise exception '0247: thiếu trigger cấp target ca mở lại';
  end if;
end $$;
