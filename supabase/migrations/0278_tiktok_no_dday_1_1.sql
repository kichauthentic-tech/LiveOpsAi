-- 0278 — TikTok không có đợt D-Day 1.1: 30–31/12/2026 là ngày thường (1/1 đã bỏ ở 0277). Shopee giữ nguyên.
-- Bản TypeScript: CALENDAR_EXCEPTIONS trong src/lib/campaignDays.ts. Cần 0277 đã chạy. Chạy lại nhiều lần không sao.
-- Không đổi target đang có.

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
  if coalesce(p_platform, 'TikTok') <> 'TikTok' or v_month not in ('2026-12', '2027-01', '2027-02', '2027-03') then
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
  if v_month = '2026-12' then
    if v_d between 10 and 12 then v_fixed := 'dday';
    elsif v_d between 13 and 15 then v_fixed := 'midmonth';
    elsif v_d between 23 and 25 then v_fixed := 'payday';
    end if;
  elsif v_month = '2027-01' then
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

-- Kết quả mong đợi: tiktok_31_12 = daily, shopee_31_12 = dday, tiktok_12_12 = dday.
select
  private.plan_camp_bucket(date '2026-12-31', '{}'::jsonb, 'TikTok') as tiktok_31_12,
  private.plan_camp_bucket(date '2026-12-31', '{}'::jsonb, 'Shopee') as shopee_31_12,
  private.plan_camp_bucket(date '2026-12-12', '{}'::jsonb, 'TikTok') as tiktok_12_12;
