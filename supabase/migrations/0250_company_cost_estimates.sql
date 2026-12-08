-- 0250 - CHI PHÍ CÔNG TY ƯỚC TÍNH (user 08/12/2026)
--
-- Màn P&L chỉ trừ công host + trợ. User muốn mốc GMV/giờ tính cả chi phí công ty ước tính (lương văn phòng, studio, điện…).
-- Một dòng cho mỗi "áp dụng từ tháng": tháng xem dùng bản mới nhất không sau nó (tháng trước bản đầu tiên dùng bản đầu tiên).
-- CHỈ ceo / admin đọc và ghi (nhân sự, talent, brand không đọc được).
--
-- Không gieo số ở đây (repo công khai): nhập trong app, P&L › "Chi phí công ty". Chạy lại không đụng dữ liệu.
-- Chạy sau 0249.

create table if not exists company_cost_estimates (
  effective_month text primary key check (effective_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

alter table company_cost_estimates enable row level security;
drop policy if exists company_cost_estimates_ceo_admin on company_cost_estimates;
create policy company_cost_estimates_ceo_admin on company_cost_estimates for all to authenticated
  using (coalesce((select current_user_role())::text, '') in ('ceo', 'admin'))
  with check (coalesce((select current_user_role())::text, '') in ('ceo', 'admin'));
revoke all on company_cost_estimates from public, anon, authenticated;
grant select, insert, update on company_cost_estimates to authenticated;
