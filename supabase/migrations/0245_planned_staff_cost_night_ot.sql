-- 0245 — OT ĐÊM VÀO CÔNG DỰ KIẾN (user 06/12: "Host sau 12h đêm OT 30%, trợ sau 11h đêm OT 50%").
--
-- Luật ở src/lib/nightOt.ts (một nơi cho lương thật lib/pnl.ts và công dự kiến plannedCost): phần giờ người đó làm rơi vào
-- khung đêm được cộng thêm % trên rate theo giờ của vai —
--   host: từ 00:00 đến 06:00 sáng hôm sau, +30%;  trợ: từ 23:00 đến 06:00 sáng hôm sau, +50%.
-- Ca bắt đầu sau nửa đêm (vd 00:30 ghi ngày D) cũng tính phần trước 06:00. Chỉ áp khi người đó ăn rate THEO GIỜ (rate/phiên là
-- số cố định cả ca) và chỉ ca từ ngày 2026-12-01 (lương các tháng trước đã chốt ngoài app).
--
-- Thay hàm session_planned_staff_cost (0244) cho khớp: mốc hoà vốn ca đêm tính cả phần OT đêm. Không đổi bảng, chạy lại được.
-- DB chưa chạy 0245 ⇒ hàm cũ vẫn chạy, mốc hoà vốn ca đêm chỉ thấp hơn một chút (thiếu phần OT).

create or replace function public.session_planned_staff_cost(p_from date, p_to date)
returns table (session_id uuid, cost numeric, missing boolean)
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select ls.id, ls.date, ls.host_id, ls.co_host_id,
           (extract(hour from ls.start_time) * 60 + extract(minute from ls.start_time))::numeric as start_min,
           case
             when extract(epoch from (ls.end_time - ls.start_time)) < 0 then extract(epoch from (ls.end_time - ls.start_time)) / 3600 + 24
             else extract(epoch from (ls.end_time - ls.start_time)) / 3600
           end as hours
      from live_sessions ls
     where (select current_user_role()) in ('ceo', 'admin', 'operations', 'trainer')
       and ls.date between p_from and p_to
       and ls.status::text <> 'Cancelled'
       and exists (
         select 1 from brand_service_terms t
          where t.brand_id = ls.brand_id
            and t.platform = ls.platform::text
            and t.start_date <= ls.date
            and (t.end_date is null or t.end_date >= ls.date)
            and coalesce(t.terms -> 'fees', '[]'::jsonb) @> '[{"kind": "pct_nmv"}]'::jsonb
       )
  ),
  people as (
    select s.id, 'host' as role, s.host_id as talent_id, s.date, s.hours, s.start_min, 1440::numeric as night_from, 0.30::numeric as night_pct from s
    union all
    select s.id, 'co_host', s.co_host_id, s.date, s.hours, s.start_min, 1380::numeric, 0.50::numeric from s where s.co_host_id is not null
  ),
  timed as (
    select p.*,
           -- Phút đêm: giao [start, start + giờ] với [night_from, 30:00] và [night_from − 24h, 06:00].
           case when p.date >= date '2026-12-01' then
             greatest(0, least(p.start_min + p.hours * 60, 1800) - greatest(p.start_min, p.night_from))
             + greatest(0, least(p.start_min + p.hours * 60, 360) - greatest(p.start_min, p.night_from - 1440))
           else 0 end as night_min
      from people p
  ),
  priced as (
    select p.id, p.role, p.hours, p.night_min, p.night_pct, tl.id as tid, h.talent_id as hid,
           case when h.talent_id is not null then coalesce(h.rate_per_hour, 0) else coalesce(tl.rate_per_hour, 0) end as hour_rate,
           case when h.talent_id is not null then coalesce(h.assistant_rate_per_hour, 0) else coalesce(tl.assistant_rate_per_hour, 0) end as asst_rate,
           coalesce(h.rate_per_session, tl.rate_per_session, 0) as session_rate
      from timed p
      left join talents tl on tl.id = p.talent_id
      left join lateral (
        select r.talent_id, r.rate_per_hour, r.assistant_rate_per_hour, r.rate_per_session
          from talent_rate_history r
         where r.talent_id = p.talent_id
           and r.effective_from <= p.date
           and (r.effective_to is null or r.effective_to >= p.date)
         order by r.effective_from asc
         limit 1
      ) h on true
  ),
  costed as (
    select id,
           case
             when tid is null then 0
             when role = 'co_host' and asst_rate > 0 then asst_rate * (hours + night_min / 60 * night_pct)
             when hour_rate > 0 then hour_rate * (hours + night_min / 60 * night_pct)
             else session_rate
           end as amount,
           tid is null
             or (not (role = 'co_host' and asst_rate > 0) and hour_rate <= 0 and session_rate <= 0) as miss
      from priced
  )
  select c.id, sum(c.amount), bool_or(c.miss)
    from costed c
   group by c.id;
$$;

revoke all on function public.session_planned_staff_cost(date, date) from public, anon;
grant execute on function public.session_planned_staff_cost(date, date) to authenticated;
