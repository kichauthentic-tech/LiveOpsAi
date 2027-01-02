-- Kiểm 0279 trên DB trắng: ai đọc, ai ghi, thay dòng từ sàn, báo hết hàng, báo chưa đúng. Cách chạy: README.
create schema if not exists auth;
create schema if not exists private;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create or replace function public.current_user_role() returns text language sql stable as $$ select nullif(current_setting('t.role', true), '') $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
end $$;
grant usage on schema public, auth to authenticated, anon;
create table if not exists public.brands (id uuid primary key);
create table if not exists public.profiles (id uuid primary key, name text not null default '');
\ir ../migrations/0279_shift_notes.sql
\ir ../migrations/0279_shift_notes.sql

insert into public.brands values ('00000000-0000-0000-0000-0000000000b1');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000a1', 'Trâm'), ('00000000-0000-0000-0000-0000000000a2', 'Thảo');
do $$
declare n int; b uuid := '00000000-0000-0000-0000-0000000000b1'; r text; d date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; i uuid; t text;
begin
  set local role authenticated;
  perform set_config('t.uid', '00000000-0000-0000-0000-0000000000a1', true);
  foreach r in array array['ceo', 'admin', 'operations', 'trainer'] loop
    perform set_config('t.role', r, true);
    insert into public.shift_notes (brand_id, platform, kind, body, from_date, to_date, created_by_name) values (b, 'TikTok', 'note', r, d, d, 'giả danh');
    update public.shift_notes set body = body || '!' where body = r;
    get diagnostics n = row_count; if n <> 1 then raise exception '% không sửa được', r; end if;
  end loop;
  select count(*) into n from public.shift_notes where created_by_name = 'Trâm';
  if n <> 4 then raise exception 'tên người ghi sai, đúng % dòng', n; end if;
  raise notice 'OK bốn vai ghi, sửa được; tên lấy từ hồ sơ';

  perform set_config('t.role', 'trainer', true);
  if public.replace_shop_notes(b, 'TikTok', now(), '[{"kind":"out","body":"A"},{"kind":"push","body":"B"}]') <> 2 then raise exception 'thiếu dòng'; end if;
  perform public.replace_shop_notes(b, 'TikTok', now(), '[{"kind":"deal","body":"C"}]');
  perform public.replace_shop_notes(b, 'Shopee', now(), '[{"kind":"deal","body":"S"}]');
  select string_agg(body, ',' order by body) into t from public.shift_notes where source = 'shop';
  if t <> 'C,S' then raise exception 'thay dòng sàn sai: %', t; end if;
  select count(*) into n from public.shift_notes where source = 'manual';
  if n <> 4 then raise exception 'mất dòng ghi tay'; end if;
  begin perform public.replace_shop_notes(b, 'TikTok', now(), '[{"kind":"x","body":"C"}]'); raise exception 'nhận kind lạ'; exception when check_violation then null; end;
  select count(*) into n from public.shift_notes where body = 'C';
  if n <> 1 then raise exception 'lỗi giữa chừng mà mất dòng cũ'; end if;
  raise notice 'OK lấy số mới chỉ thay dòng từ sàn của đúng kênh, lỗi thì giữ bản cũ';

  perform set_config('t.uid', '00000000-0000-0000-0000-0000000000a2', true);
  perform set_config('t.role', 'talent', true);
  select count(*) into n from public.shift_notes; if n <> 6 then raise exception 'talent đọc % dòng', n; end if;
  begin insert into public.shift_notes (brand_id, platform, kind, body, from_date, to_date) values (b, 'TikTok', 'note', 'x', d, d); raise exception 'talent ghi thẳng được'; exception when insufficient_privilege then null; end;
  delete from public.shift_notes; get diagnostics n = row_count; if n <> 0 then raise exception 'talent xoá được'; end if;
  update public.shift_notes set body = 'z'; get diagnostics n = row_count; if n <> 0 then raise exception 'talent sửa được'; end if;
  begin perform public.replace_shop_notes(b, 'TikTok', now(), '[{"kind":"deal","body":"C"}]'); raise exception 'talent thay dòng sàn được'; exception when insufficient_privilege then null; end;
  perform public.report_out_of_stock(b, 'TikTok', d, ' M1016 B80 ');
  perform public.report_out_of_stock(b, 'TikTok', d - 1, 'ca qua đêm');
  select count(*) into n from public.shift_notes where source = 'team' and kind = 'out' and created_by_name = 'Thảo' and d between from_date and to_date;
  if n <> 2 then raise exception 'báo hết hàng sai: %', n; end if;
  begin perform public.report_out_of_stock(b, 'TikTok', d - 5, 'cũ'); raise exception 'nhận ngày cũ'; exception when invalid_parameter_value then null; end;
  begin perform public.report_out_of_stock(b, 'TikTok', d, '  '); raise exception 'nhận dòng trống'; exception when check_violation then null; end;
  select id into i from public.shift_notes where body = 'C';
  perform public.flag_shift_note(i);
  select wrong_by_name into t from public.shift_notes where id = i; if t <> 'Thảo' then raise exception 'cờ sai'; end if;
  raise notice 'OK talent đọc, báo hết hàng, báo chưa đúng; không ghi, sửa, xoá thẳng được';

  foreach r in array array['brand', ''] loop
    perform set_config('t.role', r, true);
    select count(*) into n from public.shift_notes; if n <> 0 then raise exception 'vai % đọc được', r; end if;
    begin perform public.report_out_of_stock(b, 'TikTok', d, 'x'); raise exception 'vai % báo được', r; exception when insufficient_privilege then null; end;
    begin perform public.flag_shift_note(i); raise exception 'vai % đánh dấu được', r; exception when insufficient_privilege then null; end;
  end loop;
  set local role anon;
  begin perform count(*) from public.shift_notes; raise exception 'anon đọc được'; exception when insufficient_privilege then null; end;
  begin perform public.flag_shift_note(i); raise exception 'anon gọi được hàm'; exception when insufficient_privilege then null; end;
  raise notice 'OK brand, chưa đăng nhập, anon bị chặn';
end $$;
