-- 0261 — Bịt hai đường còn làm ca mở lại bị target 0 (nối tiếp 0247; thay thân hàm private.grant_reopened_target, trigger giữ nguyên).
--
-- User 22/12/2026: "sửa luôn để không mắc lỗi này nữa" (VERA Shopee 04/12 10h + 07/12 20h: huỷ lúc chia target 01/12, mở lại 04/12,
-- trước 0247 nên target 0; đã bù tay). Rà code 0247 còn hai chỗ trả về 0:
--   1) Ca mở lại SAU ngày live (điều kiện date < hôm nay) ⇒ nay vẫn cấp, miễn còn trong tháng hiện tại.
--   2) Không còn ca nào từ ngày mai để lấy (cuối tháng) ⇒ nay lấy đều từ mọi ca còn chạy của tháng, kể cả ca đã live.
-- Giữ nguyên: tổng tháng không đổi; target 0 do người đặt / do "Chia lại" không bị đụng; kế hoạch chưa có target thì để 0;
-- tháng đã khép không đụng. Chạy lại nhiều lần không sao.
-- Cần 0247 đã chạy trước.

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
  v_past boolean := false;
  v_cut numeric;
  v_taken numeric := 0;
  v_row record;
  v_prev text := coalesce(current_setting('app.retarget_plan', true), '');
begin
  -- "Chia lại theo lịch hiện có" tự đặt target mọi ca.
  if v_prev <> '' then
    return 0;
  end if;
  -- Ca có phần đã dồn đi thì 0236 trả lại trước (idempotent — trigger của 0236 chạy sau cũng không trả hai lần).
  perform rebalance_cancelled_plan_slot(p_plan_slot_id);

  select * into v_ps from brand_month_plan_slots where id = p_plan_slot_id for update;
  if v_ps.id is null or coalesce(v_ps.target_gmv, 0) > 0
     or not private.plan_slot_is_live(v_ps.slot_id) then
    return 0;
  end if;
  select * into v_plan from brand_month_plans where id = v_ps.plan_id;
  if v_plan.status is distinct from 'locked' then
    return 0;
  end if;
  -- Tháng đã khép: không đụng target nữa (report tháng đó đã chốt số).
  if v_ps.date < date_trunc('month', v_today)::date then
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

  -- 0261: cuối tháng không còn ca phía trước ⇒ lấy đều từ mọi ca còn chạy của tháng (mỗi ca giảm rất ít).
  if v_pool <= 0 then
    v_past := true;
    select coalesce(sum(ps.target_gmv), 0) into v_pool
      from brand_month_plan_slots ps
     where ps.plan_id = v_ps.plan_id and ps.id <> v_ps.id and ps.target_gmv > 0 and private.plan_slot_is_live(ps.slot_id);
  end if;

  -- Kế hoạch chưa có target: để 0.
  if v_rate is null or v_pool <= 0 or v_hours <= 0 then
    return 0;
  end if;
  v_want := v_rate * v_hours;
  v_amount := round(v_pool * v_want / (v_pool + v_want) / 1000) * 1000;
  if v_amount <= 0 then
    return 0;
  end if;

  v_label := to_char(v_ps.date, 'DD/MM') || ' ' || to_char(v_ps.start_time, 'HH24:MI');
  if v_past then
    perform set_config('app.retarget_plan', v_ps.plan_id::text, true);
    for v_row in
      select ps.id, ps.date, ps.start_time, ps.end_time, ps.target_gmv
        from brand_month_plan_slots ps
       where ps.plan_id = v_ps.plan_id and ps.id <> v_ps.id and ps.target_gmv > 0 and private.plan_slot_is_live(ps.slot_id)
       order by ps.date, ps.start_time
         for update of ps
    loop
      v_cut := least(round(v_amount * v_row.target_gmv / v_pool), v_row.target_gmv);
      if v_cut <= 0 then
        continue;
      end if;
      update brand_month_plan_slots set target_gmv = v_row.target_gmv - v_cut where id = v_row.id;
      insert into plan_target_audit (batch_id, plan_id, plan_slot_id, date, start_time, end_time, old_target, new_target, note, changed_by)
      values (v_batch, v_ps.plan_id, v_row.id, v_row.date, v_row.start_time, v_row.end_time, v_row.target_gmv, v_row.target_gmv - v_cut, 'Bù target cho ca mở lại ' || v_label, auth.uid());
      v_taken := v_taken + v_cut;
    end loop;
    perform set_config('app.retarget_plan', v_prev, true);
    v_amount := v_taken; -- cấp đúng số đã lấy ra ⇒ tổng tháng giữ từng đồng
  else
    -- '*' không trùng đợt nào ⇒ spread_plan_target chia trên cả tháng. Số trả về mang dấu của số lấy ra.
    v_amount := -private.spread_plan_target(v_ps.plan_id, v_ps.id, '*', -v_amount, v_batch, 'Bù target cho ca mở lại ' || v_label);
  end if;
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

do $$
begin
  if (select count(*) from pg_trigger where tgname in ('trg_grant_reopened_target', 'trg_grant_reopened_target_new')) < 4 then
    raise exception '0261: thiếu trigger của 0247 — chạy 0247 trước';
  end if;
end $$;
