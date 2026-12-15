-- 0255 - Sơ đồ Gantt CTKM từng tháng của brand (10/12, user: "mỗi tháng đưa cái Gantt lên app để follow giá, scheme, promotion").
--
-- Mỗi (brand, tháng) một file Gantt HTML tự chứa (4 tab: Gantt CTKM + check chồng chéo, Gantt từng sản phẩm, giá/quà/promotion theo
-- ngày, tổng hợp theo campaign). App chỉ hiển thị trong khung cách ly (iframe sandbox, không có quyền của phiên đăng nhập).
-- Chỉ ceo/operations/admin đọc và ghi. Chạy lại nhiều lần vẫn an toàn.

create table if not exists public.brand_gantt_files (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  file_name text not null default '',
  html text not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (brand_id, month)
);

alter table public.brand_gantt_files enable row level security;

drop policy if exists "brand_gantt_files_ops_all" on public.brand_gantt_files;
create policy "brand_gantt_files_ops_all" on public.brand_gantt_files for all
  using ((select current_user_role()) in ('ceo', 'operations', 'admin'))
  with check ((select current_user_role()) in ('ceo', 'operations', 'admin'));
