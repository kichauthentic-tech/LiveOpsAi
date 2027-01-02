-- 0280 - TALENT XÁC NHẬN GIỜ CÔNG THÁNG (user 03/01/2027)
--
-- Host/trợ xem bảng công của mình trên app rồi bấm "Xác nhận" hoặc báo sai từng ca; HCNS thấy kết quả ở tab HCNS.
-- Một dòng = một người × một tháng (lần gửi sau thay lần trước). Lưu kèm số phút từng ca LÚC GỬI (`lines`): HCNS sửa giờ sau
-- đó thì app so ra ca nào đổi và hỏi xác nhận lại — không cần trigger theo dõi live_sessions.
-- Giờ công vẫn tính ở app (lib/shiftLog/sheetRows.ts). Bảng này KHÔNG phải nguồn tính lương.
--
-- Ghi chỉ qua RPC submit_my_timesheet: đúng người đang đăng nhập, tháng đã hết, ca phải là ca của họ.
-- Đọc: CEO / admin (cùng quyền với tab HCNS) và chính người đó. Không có số tiền.
--
-- Chỉ thêm bảng + hàm. Chạy lại được.

create table if not exists timesheet_confirmations (
  talent_id uuid not null references talents(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text not null check (status in ('confirmed', 'disputed')),
  -- [{"session_id", "role": "host"|"co_host", "minutes", "night"}]
  lines jsonb not null,
  -- [{"session_id", "note"}] — rỗng khi status = confirmed
  disputes jsonb not null default '[]'::jsonb,
  submitted_at timestamptz not null default now(),
  primary key (talent_id, month)
);
create index if not exists timesheet_confirmations_month_idx on timesheet_confirmations (month);

alter table timesheet_confirmations enable row level security;
revoke all on timesheet_confirmations from public, anon, authenticated;
grant select on timesheet_confirmations to authenticated;

drop policy if exists timesheet_confirmations_read on timesheet_confirmations;
create policy timesheet_confirmations_read on timesheet_confirmations for select to authenticated using (
  coalesce((select current_user_role())::text, '') in ('ceo', 'admin')
  or talent_id = (select current_user_talent_id())
);

create or replace function public.submit_my_timesheet(p_month text, p_lines jsonb, p_disputes jsonb default '[]'::jsonb)
returns timesheet_confirmations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := (select current_user_talent_id());
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_from date;
  v_to date;
  v_row timesheet_confirmations;
begin
  if v_me is null or coalesce((select current_user_role())::text, '') <> 'talent' then
    raise exception 'Chỉ host / trợ live xác nhận được giờ công của mình.' using errcode = '42501';
  end if;
  if coalesce(p_month, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Tháng không hợp lệ.' using errcode = '22023';
  end if;
  v_from := (p_month || '-01')::date;
  v_to := (v_from + interval '1 month')::date;
  if v_today < v_to then
    raise exception 'Hết tháng mới xác nhận được giờ công.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 300
     or jsonb_typeof(p_disputes) is distinct from 'array' or jsonb_array_length(p_disputes) > 100 then
    raise exception 'Bảng công không hợp lệ. Tải lại trang rồi thử lại.' using errcode = '22023';
  end if;

  -- Ca trong bảng gửi lên phải là ca của chính người này, trong tháng đó.
  if exists (
    select 1
      from (select x->>'session_id' as sid from jsonb_array_elements(p_lines) x
            union select x->>'session_id' from jsonb_array_elements(p_disputes) x) a
     where not exists (
       select 1 from live_sessions s
        where s.id::text = a.sid and s.date >= v_from and s.date < v_to
          and (s.host_id = v_me or s.co_host_id = v_me
               or exists (select 1 from session_staff_segments g where g.session_id = s.id and g.talent_id = v_me))
     )
  ) then
    raise exception 'Lịch ca vừa đổi. Tải lại trang rồi thử lại.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_disputes) x where length(btrim(coalesce(x->>'note', ''))) not between 1 and 500) then
    raise exception 'Ghi rõ sai ở đâu cho từng ca báo sai (tối đa 500 ký tự).' using errcode = '22023';
  end if;

  insert into timesheet_confirmations (talent_id, month, status, lines, disputes, submitted_at)
  select v_me, p_month, case when jsonb_array_length(p_disputes) = 0 then 'confirmed' else 'disputed' end,
         (select jsonb_agg(jsonb_build_object('session_id', x->>'session_id', 'role', x->>'role', 'minutes', (x->>'minutes')::numeric, 'night', (x->>'night')::numeric))
            from jsonb_array_elements(p_lines) x),
         coalesce((select jsonb_agg(jsonb_build_object('session_id', x->>'session_id', 'note', btrim(x->>'note')))
                     from jsonb_array_elements(p_disputes) x), '[]'::jsonb),
         now()
  on conflict (talent_id, month) do update
    set status = excluded.status, lines = excluded.lines, disputes = excluded.disputes, submitted_at = excluded.submitted_at
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.submit_my_timesheet(text, jsonb, jsonb) from public, anon;
grant execute on function public.submit_my_timesheet(text, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
