-- Kiểm 0252 (lịch sử xếp người) trên Postgres TRỐNG bằng bảng giả tối thiểu.
-- Chạy từ thư mục gốc, trên một DB trống:  psql -v ON_ERROR_STOP=1 -f supabase/tests/0252_roster_assignment_log.sql
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create role anon; create role authenticated;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function current_user_role() returns text language sql as $$ select 'trainer'::text $$;
create table profiles (id uuid primary key, name text);
create table live_sessions (id uuid primary key default gen_random_uuid(), brand_id uuid, platform text default 'TikTok', date date, start_time time, host_id uuid, co_host_id uuid);
create table shift_slots (id uuid primary key default gen_random_uuid(), brand_id uuid, platform text default 'TikTok', date date, start_time time, status text default 'open', session_id uuid);
create table roster_drafts (slot_id uuid primary key references shift_slots(id) on delete cascade, host_id uuid, co_host_id uuid, updated_by uuid, updated_at timestamptz default now());
create table roster_changes (id uuid primary key default gen_random_uuid(), session_id uuid, kind text, reason text, before jsonb, after jsonb, changed_by uuid, changed_at timestamptz default now());

-- người
create function p(c text) returns uuid language sql immutable as $$ select case when c is null then null else md5(c)::uuid end $$;
insert into profiles values (p('trainer'), 'Trainer');
select set_config('t.uid', p('trainer')::text, false);

-- dữ liệu có TRƯỚC migration: một ca đã đổi X -> Y, một nháp đang có
insert into live_sessions (id, date, start_time, host_id) values (p('old'), '2026-12-01', '18:00', p('Y'));
insert into roster_changes (session_id, kind, reason, before, after, changed_by, changed_at)
values (p('old'), 'reassign', 'x', jsonb_build_object('host_id', p('X'), 'co_host_id', null), jsonb_build_object('host_id', p('Y'), 'co_host_id', null), p('trainer'), '2026-11-30 10:00+07');
insert into shift_slots (id, date, start_time) values (p('slot0'), '2026-12-02', '08:00');
insert into roster_drafts values (p('slot0'), p('Z'), null, p('trainer'), '2026-11-29 09:00+07');

\i supabase/migrations/0252_roster_assignment_log.sql
\i supabase/migrations/0252_roster_assignment_log.sql

create function check_eq(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% : got %, want %', label, got, want; end if;
  raise warning 'OK %', label;
end $$;
create function trail(slot uuid) returns text language sql as $$
  select string_agg(l.role || ':' || coalesce((select c from unnest(array['A','B','C','D','X','Y','Z']) c where p(c) = l.from_talent_id), '-')
         || '>' || coalesce((select c from unnest(array['A','B','C','D','X','Y','Z']) c where p(c) = l.to_talent_id), '-') || '/' || l.stage, ' ' order by l.id)
    from roster_assignment_log l where l.slot_id = slot or l.session_id = slot
$$;

select check_eq('nạp cũ: đổi trên ca đã chốt, không nhân đôi khi chạy lại', trail(p('old')), 'host:X>Y/published');
select check_eq('nạp cũ: nháp đang có', trail(p('slot0')), 'host:->Z/draft');

-- đúng tình huống user: A+B, rồi C+B
insert into shift_slots (id, date, start_time) values (p('s1'), '2026-12-10', '18:00');
insert into roster_drafts (slot_id, host_id, co_host_id) values (p('s1'), p('A'), p('B'));
update roster_drafts set host_id = p('C') where slot_id = p('s1');
update roster_drafts set updated_at = now() where slot_id = p('s1');   -- không đổi người thì không ghi
select check_eq('nháp: mỗi lần đổi một dòng', trail(p('s1')), 'host:->A/draft co_host:->B/draft host:A>C/draft');

-- công bố: tạo phiên, gắn slot, xoá nháp (đúng thứ tự publish_roster_week)
insert into live_sessions (id, date, start_time, host_id, co_host_id) values (p('ses1'), '2026-12-10', '18:00', p('C'), p('B'));
update shift_slots set session_id = p('ses1'), status = 'finalized' where id = p('s1');
delete from roster_drafts where slot_id = p('s1');
select check_eq('công bố: có mốc chốt, không ghi "gỡ người"', trail(p('s1')),
  'host:->A/draft co_host:->B/draft host:A>C/draft host:->C/finalize co_host:->B/finalize');
select check_eq('công bố: mọi dòng có cả slot lẫn phiên',
  (select count(*)::text from roster_assignment_log where (slot_id = p('s1') or session_id = p('ses1')) and (slot_id is null or session_id is null)), '0');

-- đổi trên ca đã chốt + dời ca
update live_sessions set host_id = p('D') where id = p('ses1');
update live_sessions set date = '2026-12-11', start_time = '19:00' where id = p('ses1');
select check_eq('ca đã chốt: ghi đổi người', trail(p('ses1')),
  'host:->A/draft co_host:->B/draft host:A>C/draft host:->C/finalize co_host:->B/finalize host:C>D/published');
select check_eq('dời ca: lịch sử đi theo',
  (select string_agg(distinct date || ' ' || start_time, ',') from roster_assignment_log where session_id = p('ses1')), '2026-12-11 19:00:00');
select check_eq('ghi tên người đổi',
  (select distinct changed_by_name from roster_assignment_log where session_id = p('ses1')), 'Trainer');

-- bỏ nháp trên ca còn mở thì ghi; xoá hẳn ca thì không ghi thêm nhưng giữ lịch sử
insert into shift_slots (id, date, start_time) values (p('s2'), '2026-12-12', '18:00');
insert into roster_drafts (slot_id, host_id) values (p('s2'), p('A'));
delete from roster_drafts where slot_id = p('s2');
select check_eq('bỏ nháp', trail(p('s2')), 'host:->A/draft host:A>-/draft');
insert into roster_drafts (slot_id, host_id) values (p('s2'), p('B'));
delete from shift_slots where id = p('s2');
select check_eq('xoá ca: lịch sử còn', trail(p('s2')), 'host:->A/draft host:A>-/draft host:->B/draft');

-- talent / khách không ghi thẳng được
select check_eq('authenticated chỉ đọc',
  has_table_privilege('authenticated', 'roster_assignment_log', 'insert')::text || has_table_privilege('authenticated', 'roster_assignment_log', 'select')::text
  || has_table_privilege('anon', 'roster_assignment_log', 'select')::text, 'falsetruefalse');
