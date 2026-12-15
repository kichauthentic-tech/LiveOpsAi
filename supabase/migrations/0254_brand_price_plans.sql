-- 0254 - Giá dự kiến theo sản phẩm (10/12, user: "mỗi tháng đưa bảng giá/scheme lên app để biết giá phiên live tầm bao nhiêu,
-- lệch nhiều là bất thường").
--
-- Mỗi (brand, sàn, tháng) một bản kế hoạch giá: payload = { products:[{name,match,floor,prices:{ngày:giá}}], layers:[giảm của sàn],
-- bandPct }. Bản này là BẢNG GIÁ BÀY (sau chương trình giá + flash của shop) kèm các lớp giảm do sàn chịu (voucher sàn, Extra),
-- nhập từ file Excel; app tự tính giá khách trả và so với giá bán thực tế trong file Sản Phẩm.
-- Chỉ ceo/operations/admin đọc & ghi (có giá sàn nội bộ) — brand không thấy.
-- Chạy lại nhiều lần vẫn an toàn.

create table if not exists public.brand_price_plans (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  platform text not null check (platform in ('TikTok', 'Shopee')),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  payload jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (brand_id, platform, month)
);

alter table public.brand_price_plans enable row level security;

drop policy if exists "brand_price_plans_ops_all" on public.brand_price_plans;
create policy "brand_price_plans_ops_all" on public.brand_price_plans for all
  using ((select current_user_role()) in ('ceo', 'operations', 'admin'))
  with check ((select current_user_role()) in ('ceo', 'operations', 'admin'));
