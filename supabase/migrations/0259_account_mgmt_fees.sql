-- 0259 - PHÍ QUẢN LÝ ACCOUNT (user 19/12/2026)
--
-- Thay cách chia chi phí công ty theo giờ (0250/0251): mỗi account (brand × sàn) gánh MỘT khoản cố định mỗi tháng, đã gồm chi phí
-- công ty. Không đổi bảng: company_cost_estimates.items nay là [{ key: '*' | '<brandId>|<sàn>', label, amount }] — '*' là mức mặc
-- định, khoá khác là mức riêng của account. Bản cũ (danh sách khoản, không có key) vẫn đọc được: app chia đều tổng cho các account.
--
-- Hàm này cho mọi role thấy mức Hoà vốn (ceo, admin, operations, trainer): trả các dòng có key (phí theo account, không lộ lương);
-- bản cũ chỉ trả TỔNG như 0251, không trả từng khoản.
--
-- Không gieo số ở đây (repo công khai): nhập trong app, P&L › "Phí quản lý account". Chạy lại được. Chạy sau 0258.

create or replace function public.company_account_fees()
returns table (effective_month text, items jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select c.effective_month,
         case
           when exists (select 1 from jsonb_array_elements(c.items) i where i ? 'key') then
             coalesce((select jsonb_agg(jsonb_build_object('key', i ->> 'key', 'label', coalesce(i ->> 'label', ''), 'amount', (i ->> 'amount')::numeric))
                         from jsonb_array_elements(c.items) i where i ? 'key'), '[]'::jsonb)
           else
             jsonb_build_array(jsonb_build_object('label', '', 'amount',
               coalesce((select sum((i ->> 'amount')::numeric) from jsonb_array_elements(c.items) i), 0)))
         end
    from company_cost_estimates c
   where (select current_user_role()) in ('ceo', 'admin', 'operations', 'trainer')
   order by c.effective_month;
$$;

revoke all on function public.company_account_fees() from public, anon;
grant execute on function public.company_account_fees() to authenticated;
