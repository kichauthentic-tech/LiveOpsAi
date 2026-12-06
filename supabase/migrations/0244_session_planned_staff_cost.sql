-- 0244 — MỐC HOÀ VỐN TỪNG CA CHO VẬN HÀNH (user 06/12: "đưa ra mức hoà vốn cho từng ca để OP tự quyết").
--
-- Mốc hoà vốn của ca (account thu % NMV) = công host + trợ DỰ KIẾN của ca ÷ doanh thu agency trên 1 đồng GMV. Phần doanh thu
-- (% NMV, % hoàn) role operations đã đọc được (brand_service_terms, brand_platform_rates) nên client tự tính như menu P&L. Phần
-- công thì KHÔNG: từ 0197 operations không đọc được rate người (đúng ý). Không mở RLS rate: hàm này chỉ trả TỔNG công dự kiến
-- của từng ca, đúng luật `plannedCost` / `shiftCost` (src/lib/roster/candidates.ts) — host: rate/giờ, không có thì rate/phiên;
-- trợ: rate trợ/giờ, không có thì rate/giờ, rồi rate/phiên; rate theo ngày ca (talent_rate_history), không có dòng lịch sử thì
-- rate hiện tại ở talents; × giờ lịch (ca qua đêm +24h, giờ bắt đầu = kết thúc ⇒ 0 giờ).
--
-- Chỉ trả ca của account đang có điều khoản % NMV phủ ngày ca (account thu theo giờ không có mốc hoà vốn theo GMV ⇒ không cần
-- công của họ). Chưa xếp host hoặc người chưa có rate ⇒ missing = true, cost = phần tính được.
--
-- Không đổi bảng. Chạy lại được. Client gặp DB chưa chạy 0244 ⇒ PGRST202 ⇒ không hiện mốc, không báo lỗi.

create or replace function public.session_planned_staff_cost(p_from date, p_to date)
returns table (session_id uuid, cost numeric, missing boolean)
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select ls.id, ls.date, ls.host_id, ls.co_host_id,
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
    select s.id, 'host' as role, s.host_id as talent_id, s.date, s.hours from s
    union all
    select s.id, 'co_host', s.co_host_id, s.date, s.hours from s where s.co_host_id is not null
  ),
  priced as (
    select p.id, p.role, p.hours, tl.id as tid, h.talent_id as hid,
           case when h.talent_id is not null then coalesce(h.rate_per_hour, 0) else coalesce(tl.rate_per_hour, 0) end as hour_rate,
           case when h.talent_id is not null then coalesce(h.assistant_rate_per_hour, 0) else coalesce(tl.assistant_rate_per_hour, 0) end as asst_rate,
           coalesce(h.rate_per_session, tl.rate_per_session, 0) as session_rate
      from people p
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
             when role = 'co_host' and asst_rate > 0 then asst_rate * hours
             when hour_rate > 0 then hour_rate * hours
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
