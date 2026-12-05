-- 0242 — HỢP ĐỒNG = CÁC BẢN ĐIỀU KHOẢN (05/12). Đề xuất https://claude.ai/artifact/RHsutJDYzu4DdnP2TeKK4G, user duyệt 05/12.
--
-- Trước: "Hợp đồng" (giờ + GMV cam kết theo THÁNG, bảng brand_contracts) và "Điều khoản" (giá theo NGÀY, brand_service_terms)
-- nhập ở hai tab, ngày lệch nhau ở 5/6 account; ca trước ngày có điều khoản tính theo cấu hình cũ (brands.billing_model +
-- brand_platform_rates) — hai đường tính tiền.
-- Sau: mỗi bản điều khoản mang luôn `commitHours` / `commitGmv` (JSON, không đổi bảng). Client dựng "hợp đồng" từ các bản chính
-- (lib/commercial/terms.ts contractsFromTerms) và KHÔNG còn đọc/ghi brand_contracts (bảng giữ nguyên làm lưu trữ, không xoá).
--
--   1) Chép giờ + GMV cam kết của hợp đồng đang hiệu lực (mới nhất của brand × sàn) vào mọi bản CHÍNH có khoảng ngày giao với
--      khoảng tháng của hợp đồng đó. Bản đã có khoá commitHours (người dùng đã khai ở form mới) giữ nguyên.
--   2) Bản lịch sử: brand × sàn đã có điều khoản mà còn ca (không huỷ) TRƯỚC bản chính đầu tiên ⇒ tạo một bản chính
--      "Bản lịch sử (giá cũ)" từ ngày ca sớm nhất tới hôm trước bản đầu tiên, đúng cách tính cũ: brand thu theo giờ ⇒ đơn giá
--      hiện tại; thu theo % ⇒ % hoa hồng hiện tại trên NMV; dịch vụ theo cột phạm vi cũ. Không có giá cũ ⇒ không tạo (ca vẫn
--      "thiếu giá" như trước). Đo 05/12: đơn giá/% cũ của 6 account trước ngày điều khoản = số hiện tại (lịch sử giá chỉ có từ
--      06/10, các dòng lỗi gõ thừa số 0 đều nằm SAU ngày điều khoản) ⇒ doanh thu các tháng cũ không đổi.
--
-- Chạy lại nhiều lần không sao (1 bỏ qua bản đã có commitHours; 2 chỉ tạo khi còn ca trước bản đầu tiên).

-- 1) Giờ + GMV cam kết vào bản điều khoản -----------------------------------------------------------------------------------
with c as (
  select distinct on (brand_id, platform) brand_id, platform, start_month, end_month, monthly_hours, monthly_gmv
  from brand_contracts
  where status = 'active'
  order by brand_id, platform, start_month desc
)
update brand_service_terms t
set terms = t.terms || jsonb_build_object('commitHours', c.monthly_hours, 'commitGmv', coalesce(c.monthly_gmv, 0))
from c
where c.brand_id = t.brand_id
  and c.platform = t.platform
  and t.kind = 'standard'
  and not (t.terms ? 'commitHours')
  -- khoảng ngày của bản giao khoảng tháng của hợp đồng
  and t.start_date <= coalesce((c.end_month + interval '1 month - 1 day')::date, 'infinity'::date)
  and coalesce(t.end_date, 'infinity'::date) >= c.start_month;

-- Bản chính còn lại (không giao hợp đồng nào) ghi rõ 0 để client đọc thống nhất.
update brand_service_terms
set terms = terms || jsonb_build_object('commitHours', 0, 'commitGmv', 0)
where kind = 'standard' and not (terms ? 'commitHours');

-- 2) Bản lịch sử cho ca trước bản điều khoản đầu tiên --------------------------------------------------------------------------
with first_std as (
  select brand_id, platform, min(start_date) as first_start
  from brand_service_terms
  where kind = 'standard'
  group by brand_id, platform
),
earliest as (
  select f.brand_id, f.platform, f.first_start, min(s.date) as first_session
  from first_std f
  join live_sessions s
    on s.brand_id = f.brand_id
   and coalesce(s.platform::text, 'TikTok') = f.platform  -- live_sessions.platform là enum session_platform
   and s.date < f.first_start
   and s.status::text <> 'Cancelled'  -- enum session_status, not null
  group by f.brand_id, f.platform, f.first_start
),
legacy as (
  select e.*, b.billing_model, r.rate_per_hour, r.commission_rate,
         coalesce(r.scope_ads, true) as scope_ads, coalesce(r.scope_affiliate, true) as scope_affiliate,
         coalesce(r.has_inhouse_live, false) as inhouse,
         c.monthly_hours, c.monthly_gmv
  from earliest e
  join brands b on b.id = e.brand_id
  left join brand_platform_rates r on r.brand_id = e.brand_id and r.platform::text = e.platform  -- enum session_platform
  left join lateral (
    select monthly_hours, monthly_gmv from brand_contracts bc
    where bc.brand_id = e.brand_id and bc.platform = e.platform and bc.status = 'active'
      and bc.start_month <= (e.first_start - 1)
      and coalesce(bc.end_month, 'infinity'::date) >= date_trunc('month', e.first_session)::date
    order by bc.start_month desc limit 1
  ) c on true
)
insert into brand_service_terms (brand_id, platform, kind, label, start_date, end_date, terms, note)
select l.brand_id, l.platform, 'standard', 'Bản lịch sử (giá cũ)', l.first_session, l.first_start - 1,
  jsonb_build_object(
    'v', 1,
    'services', to_jsonb(array_remove(array['live',
      case when l.scope_ads then 'ads' end,
      case when l.scope_affiliate then 'affiliate' end], null)),
    'inhouseLive', l.inhouse,
    'adsBudgetBy', 'brand',
    'fees', case
      when l.billing_model = 'hourly' then jsonb_build_array(jsonb_build_object('id', 'f-legacy-hour', 'kind', 'per_hour', 'rate', l.rate_per_hour, 'coHostExtra', 0, 'rules', '[]'::jsonb))
      else jsonb_build_array(jsonb_build_object('id', 'f-legacy-pct', 'kind', 'pct_nmv', 'pct', l.commission_rate, 'basis', 'nmv'))
    end,
    'shortfall', jsonb_build_object('mode', 'none'),
    'gmvBonus', null,
    'gmvPenalty', null,
    'commitHours', coalesce(l.monthly_hours, 0),
    'commitGmv', coalesce(l.monthly_gmv, 0)
  ),
  'Tự tạo 05/12 (0242) từ cách tính cũ để mọi ca đi một đường tính tiền.'
from legacy l
where (l.billing_model = 'hourly' and coalesce(l.rate_per_hour, 0) > 0)
   or (l.billing_model <> 'hourly' and l.commission_rate is not null)
on conflict do nothing;

notify pgrst, 'reload schema';
