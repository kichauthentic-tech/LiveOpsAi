-- 0272 — Affiliate: creator, video nào do YFB book (28/12/2026).
--
-- File đơn affiliate của sàn không ghi ai book creator, nên màn Affiliate không tách được phần của YFB. Bảng này giữ dấu do nội bộ đánh:
--   kind = 'creator': key = tài khoản creator (chữ thường, không @). from_date = đơn từ ngày này mới tính, trống = mọi đơn.
--   kind = 'content': key = mã video hoặc mã buổi live, đứng trên dấu của creator.
--   yfb  = false: đã xem và không phải của YFB (để app không gợi ý lại).
-- Dùng chung cho mọi tháng. Số tiền không lưu ở đây, tính từ file đơn ở Dữ Liệu Gốc.
--
-- Chỉ ceo, admin, operations đọc và ghi; brand không thấy. Không đụng dữ liệu cũ. Chạy lại không sao.
-- App bản mới chạy được khi chưa có bảng này: màn Affiliate như cũ, chỗ tách YFB báo chưa bật.

create table if not exists public.brand_affiliate_yfb_marks (
  brand_id uuid not null references public.brands(id) on delete cascade,
  platform text not null check (platform in ('TikTok', 'Shopee')),
  kind text not null check (kind in ('creator', 'content')),
  key text not null check (key <> ''),
  yfb boolean not null default true,
  from_date date,
  updated_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (brand_id, platform, kind, key)
);

alter table public.brand_affiliate_yfb_marks enable row level security;
revoke all on public.brand_affiliate_yfb_marks from anon;
grant select, insert, update, delete on public.brand_affiliate_yfb_marks to authenticated;

drop policy if exists "brand_affiliate_yfb_marks_ops_all" on public.brand_affiliate_yfb_marks;
create policy "brand_affiliate_yfb_marks_ops_all" on public.brand_affiliate_yfb_marks for all to authenticated
  using ((select current_user_role()) in ('ceo', 'operations', 'admin'))
  with check ((select current_user_role()) in ('ceo', 'operations', 'admin'));

notify pgrst, 'reload schema';
