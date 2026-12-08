-- 0251 - HOÀ VỐN = ĐỦ CHI PHÍ CÔNG TY (user 08/12/2026)
--
-- Mức "Hoà vốn" ở Bảng Vận Hành, Bản tin target, Điều Phối nay gồm cả chi phí công ty (0250). Role operations / trainer không đọc
-- được bảng company_cost_estimates (đúng ý: không thấy từng khoản lương, thuê). Hàm này chỉ trả TỔNG của mỗi "áp dụng từ tháng".
--
-- Không đổi bảng. Chạy lại được. Chạy sau 0250. DB chưa chạy ⇒ ceo/admin vẫn đúng (đọc thẳng bảng), operations/trainer thấy mức cũ.

create or replace function public.company_cost_totals()
returns table (effective_month text, total numeric)
language sql
stable
security definer
set search_path = public
as $$
  select c.effective_month,
         coalesce((select sum((i ->> 'amount')::numeric) from jsonb_array_elements(c.items) i), 0)
    from company_cost_estimates c
   where (select current_user_role()) in ('ceo', 'admin', 'operations', 'trainer')
   order by c.effective_month;
$$;

revoke all on function public.company_cost_totals() from public, anon;
grant execute on function public.company_cost_totals() to authenticated;
