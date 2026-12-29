-- 0277 — Lịch chiến dịch TikTok Shop Quý 1/2027 (Tết) cho phần database: dồn / trả target khi huỷ, mở lại ca (0236, 0247, 0261).
-- TikTok: T1 Sắm Tết 13–25 (không D-Day, không Pay Day riêng) · T2 Lương Về 24–25, 3.3 pre-sale 26–28 · T3 3.3 ngày 1–3,
-- giữa tháng 13–15, Lương Về 24–25. Shopee và mọi tháng khác giữ lịch cũ.
-- Bản TypeScript: CALENDAR_EXCEPTIONS trong src/lib/campaignDays.ts — sửa lịch thì sửa cả hai.
-- Cần 0261 đã chạy. Sửa NGAY TRÊN định nghĩa đang chạy (cùng cách 0253/0275) nên giữ các bản vá trước. Chạy lại nhiều lần không sao.
-- Không đổi target đang có: chỉ đổi cách chọn "cùng đợt ngày" cho những lần huỷ / mở lại ca sau này.

create or replace function private.plan_camp_bucket(p_date date, p_camp jsonb, p_platform text) returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_month text := to_char(p_date, 'YYYY-MM');
  v_d int := extract(day from p_date);
  v_type text;
  v_r jsonb;
  v_fixed text := 'daily';
begin
  if coalesce(p_platform, 'TikTok') <> 'TikTok' or v_month not in ('2027-01', '2027-02', '2027-03') then
    return private.plan_camp_bucket(p_date, p_camp);
  end if;
  -- Khung nhập tay của kế hoạch thắng lịch sàn.
  foreach v_type in array array['dday', 'midmonth', 'payday'] loop
    v_r := p_camp -> v_type;
    if v_r is not null and coalesce(v_r ->> 'start', '') <> '' and coalesce(v_r ->> 'end', '') <> ''
       and p_date between (v_r ->> 'start')::date and (v_r ->> 'end')::date then
      return v_type;
    end if;
  end loop;
  if v_month = '2027-01' then
    if v_d between 13 and 25 then v_fixed := 'midmonth'; end if;
  elsif v_month = '2027-02' then
    if v_d between 24 and 25 then v_fixed := 'payday'; elsif v_d between 26 and 28 then v_fixed := 'dday'; end if;
  else
    if v_d between 1 and 3 then v_fixed := 'dday';
    elsif v_d between 13 and 15 then v_fixed := 'midmonth';
    elsif v_d between 24 and 25 then v_fixed := 'payday';
    end if;
  end if;
  if v_fixed = 'daily' then
    return 'daily';
  end if;
  v_r := p_camp -> v_fixed;
  if v_r is not null and coalesce(v_r ->> 'start', '') <> '' and coalesce(v_r ->> 'end', '') <> '' then
    return 'daily';
  end if;
  return v_fixed;
end;
$$;

do $mig$
declare
  pairs text[][] := array[
    ['private.plan_camp_bucket(ps.date, v_camp)', 'private.plan_camp_bucket(ps.date, v_camp, (select platform from brand_month_plans where id = p_plan_id))'],
    ['private.plan_camp_bucket(v_ps.date, coalesce(v_plan.camp_ranges, ''{}''::jsonb))', 'private.plan_camp_bucket(v_ps.date, coalesce(v_plan.camp_ranges, ''{}''::jsonb), v_plan.platform)'],
    ['private.plan_camp_bucket(v_ps.date, v_camp)', 'private.plan_camp_bucket(v_ps.date, v_camp, v_plan.platform)'],
    ['private.plan_camp_bucket(date, v_camp)', 'private.plan_camp_bucket(date, v_camp, v_plan.platform)']
  ];
  r record;
  def text;
  new_def text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f' and p.proname <> 'plan_camp_bucket'
  loop
    def := pg_get_functiondef(r.oid);
    new_def := def;
    for i in 1 .. array_length(pairs, 1) loop
      new_def := replace(new_def, pairs[i][1], pairs[i][2]);
    end loop;
    if new_def <> def then
      execute new_def;
    end if;
  end loop;
end
$mig$;

-- Kết quả mong đợi: ham_con_goi_cu = 0, ngay_18_tiktok = midmonth, ngay_18_shopee = daily, ngay_31_tiktok = daily.
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname <> 'plan_camp_bucket'
      and p.prosrc ~ 'plan_camp_bucket\((ps\.date, v_camp\)|v_ps\.date, v_camp\)|date, v_camp\))') as ham_con_goi_cu,
  private.plan_camp_bucket(date '2027-01-18', '{}'::jsonb, 'TikTok') as ngay_18_tiktok,
  private.plan_camp_bucket(date '2027-01-18', '{}'::jsonb, 'Shopee') as ngay_18_shopee,
  private.plan_camp_bucket(date '2027-01-31', '{}'::jsonb, 'TikTok') as ngay_31_tiktok;
