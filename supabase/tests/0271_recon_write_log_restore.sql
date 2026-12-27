-- Kiểm migration 0271 (lưu số cũ trước khi ghi đối soát + trả về + nhận kênh theo mã phiên). Chạy trên bản REPLAY cả chuỗi
-- (README.md). Mỗi mục in "OK ..."; ERROR là hỏng. Thiếu 0271 thì đỏ ngay mục A.
-- Một phòng, hai ca nối 09-12 / 12-15 có file giao ca (10M rồi 25M); một ca Shopee có ATC.
\set ON_ERROR_STOP on
set client_min_messages = notice;
create or replace function pg_temp.chk(label text, ok boolean) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAIL %', label; end if;
  raise notice 'OK  %', label;
end $$;
create or replace function pg_temp.ts(p_t text) returns timestamptz language sql as $$ select ((current_date - 10) + p_t::time) at time zone 'Asia/Ho_Chi_Minh' $$;

insert into auth.users (id, email) values ('a0000000-0000-0000-0000-000000000271', 'admin271@t') on conflict do nothing;
insert into brands (id, name) values ('b0000000-0000-0000-0000-000000000271', 'KENH A'), ('b0000000-0000-0000-0000-000000000272', 'KENH B') on conflict (id) do nothing;
insert into brand_channels (brand_id, platform) values
  ('b0000000-0000-0000-0000-000000000271', 'TikTok'), ('b0000000-0000-0000-0000-000000000271', 'Shopee'), ('b0000000-0000-0000-0000-000000000272', 'Shopee') on conflict do nothing;
insert into profiles (id, name, email, role) values ('a0000000-0000-0000-0000-000000000271', 'Admin', 'admin271@t', 'admin') on conflict (id) do update set role = 'admin';
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000271', false);

insert into live_sessions (id, title, brand_id, brand_name, date, start_time, end_time, status, platform) values
  ('c0000000-0000-0000-0000-000000000001', 'c1', 'b0000000-0000-0000-0000-000000000271', 'KENH A', current_date - 10, '09:00', '12:00', 'Completed', 'TikTok'),
  ('c0000000-0000-0000-0000-000000000002', 'c2', 'b0000000-0000-0000-0000-000000000271', 'KENH A', current_date - 10, '12:00', '15:00', 'Completed', 'TikTok'),
  ('c0000000-0000-0000-0000-000000000003', 's1', 'b0000000-0000-0000-0000-000000000271', 'KENH A', current_date - 10, '09:00', '12:00', 'Completed', 'Shopee');

create or replace function pg_temp.snap(p_id uuid, p_gmv numeric, p_at text) returns void language plpgsql as $$
begin
  perform apply_session_live_snapshot(p_id, 'snap.xlsx', null, jsonb_build_array(jsonb_build_object(
    'roomId', 'R271', 'startedAt', pg_temp.ts('09:00'), 'endedAt', pg_temp.ts(p_at), 'gmv', p_gmv, 'orders', 100, 'views', 5000, 'productClicks', 300,
    'durationMinutes', extract(epoch from (pg_temp.ts(p_at) - pg_temp.ts('09:00'))) / 60, 'raw', jsonb_build_object('picked', true))));
end $$;
select pg_temp.snap('c0000000-0000-0000-0000-000000000001', 10000000, '12:00');
select pg_temp.snap('c0000000-0000-0000-0000-000000000002', 25000000, '15:00');
update session_live_snapshots set captured_at = pg_temp.ts('15:00') where session_id = 'c0000000-0000-0000-0000-000000000002';
update session_live_snapshots set captured_at = pg_temp.ts('12:00') where session_id = 'c0000000-0000-0000-0000-000000000001';
insert into live_session_reports (session_id, atc_count) values ('c0000000-0000-0000-0000-000000000003', 7);

create temp table goc as select id, to_jsonb(s) - 'updated_at' as j from live_sessions s where brand_id = 'b0000000-0000-0000-0000-000000000271';
create or replace function pg_temp.giong_goc(p_ids uuid[]) returns boolean language sql as $$
  select bool_and((to_jsonb(s) - 'updated_at') = g.j) from live_sessions s join goc g on g.id = s.id where s.id = any(p_ids) $$;
create or replace function pg_temp.imp(p_gmv numeric, p_label text) returns uuid language sql as $$
  select import_live_reconciliation('f.xlsx', p_label, current_date - 12, current_date - 5, jsonb_build_array(jsonb_build_object(
    'roomId', 'R271', 'startedAt', pg_temp.ts('09:00'), 'endedAt', pg_temp.ts('15:00'), 'gmv', p_gmv, 'orders', 300, 'views', 9000, 'productClicks', 500, 'durationMinutes', 360)),
    'b0000000-0000-0000-0000-000000000271', 'TikTok') $$;

-- A: ghi lần 1 (30M) ⇒ sổ có một dòng đúng số trước / sau.
create temp table w(n int, id uuid);
select apply_live_reconciliation(pg_temp.imp(30000000, 'lan1'));
insert into w select 1, id from live_reconciliation_writes where undone_at is null and brand_id = 'b0000000-0000-0000-0000-000000000271';
select pg_temp.chk('A1 sổ ghi: 2 ca, 25M trước, 30M sau', (select session_count = 2 and gmv_before = 25000000 and round(gmv_after) = 30000000 from live_reconciliation_writes where id = (select id from w where n = 1)));
select pg_temp.chk('A2 số trên ca = 30M', (select round(sum(actual_gmv)) = 30000000 from live_sessions where id in (select id from goc) and platform = 'TikTok'));

-- B: tải lại file cùng kỳ (36M): lần đối soát cũ bị thay nhưng sổ lần 1 còn.
select apply_live_reconciliation(pg_temp.imp(36000000, 'lan2'));
insert into w select 2, id from live_reconciliation_writes where id not in (select id from w) and brand_id = 'b0000000-0000-0000-0000-000000000271';
select pg_temp.chk('B1 sổ lần 1 còn sau khi thay file', exists (select 1 from live_reconciliation_writes where id = (select id from w where n = 1) and batch_id is null));

-- C: không trả lần 1 khi lần 2 đang giữ số.
do $$ begin
  perform undo_live_reconciliation_write((select id from w where n = 1));
  raise exception 'FAIL C trả được lần cũ khi lần mới đang giữ số';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'OK  C chặn: %', sqlerrm;
end $$;

-- D: trả lần 2 ⇒ về số lần 1; trả tiếp lần 1 ⇒ y hệt ban đầu, mọi cột.
select pg_temp.chk('D1 trả lần 2: 2 ca', undo_live_reconciliation_write((select id from w where n = 2)) = 2);
select pg_temp.chk('D2 về 30M, vẫn là số file sàn', (select round(sum(actual_gmv)) = 30000000 and bool_and(data_source::text = 'tiktok_reconciled') from live_sessions where id in (select id from goc) and platform = 'TikTok'));
select pg_temp.chk('D3 lần đối soát về "chưa ghi"', (select applied_at is null from live_reconciliation_batches where period_label = 'lan2'));
select pg_temp.chk('D4 trả lần 1: 2 ca', undo_live_reconciliation_write((select id from w where n = 1)) = 2);
select pg_temp.chk('D5 y hệt ban đầu, mọi cột', pg_temp.giong_goc(array['c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002']::uuid[]));
do $$ begin
  perform undo_live_reconciliation_write((select id from w where n = 1));
  raise exception 'FAIL D6 trả hai lần';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'OK  D6 chặn trả hai lần';
end $$;

-- E: file giao ca tải lên SAU khi ghi ⇒ trả về phải theo file giao ca mới, không phải số cũ hơn nó.
delete from live_reconciliation_batches where period_label = 'lan2';
select apply_live_reconciliation(pg_temp.imp(40000000, 'lan3'));
update live_reconciliation_writes set written_at = written_at - interval '1 hour' where undone_at is null and brand_id = 'b0000000-0000-0000-0000-000000000271';
update live_sessions set reconciled_at = reconciled_at - interval '1 hour' where id in (select id from goc) and platform = 'TikTok';
select pg_temp.snap('c0000000-0000-0000-0000-000000000002', 28000000, '15:00');
select pg_temp.chk('E1 đang giữ số file sàn khi tải giao ca muộn', (select round(sum(actual_gmv)) = 40000000 from live_sessions where id in (select id from goc) and platform = 'TikTok'));
select undo_live_reconciliation_write((select id from live_reconciliation_writes where undone_at is null and brand_id = 'b0000000-0000-0000-0000-000000000271'));
select pg_temp.chk('E2 trả về = file giao ca mới (28M)', (select round(sum(actual_gmv)) = 28000000 and bool_and(data_source::text = 'live_snapshot') from live_sessions where id in (select id from goc) and platform = 'TikTok'));

-- F: Shopee, ATC cũng được trả về.
select apply_live_reconciliation(import_live_reconciliation('l.xlsx', 'shp', current_date - 12, current_date - 5, jsonb_build_array(jsonb_build_object(
  'roomId', 'SHP-X-0900', 'startedAt', pg_temp.ts('09:00'), 'endedAt', pg_temp.ts('12:00'), 'gmv', 5000000, 'orders', 10, 'views', 100, 'durationMinutes', 180, 'raw', jsonb_build_object('atc', 55))),
  'b0000000-0000-0000-0000-000000000271', 'Shopee'));
select pg_temp.chk('F1 ATC theo file = 55', (select atc_count = 55 from live_session_reports where session_id = 'c0000000-0000-0000-0000-000000000003'));
select undo_live_reconciliation_write((select id from live_reconciliation_writes where undone_at is null and platform = 'Shopee' and brand_id = 'b0000000-0000-0000-0000-000000000271'));
select pg_temp.chk('F2 ATC về 7, ca y hệt ban đầu', (select atc_count = 7 from live_session_reports where session_id = 'c0000000-0000-0000-0000-000000000003') and pg_temp.giong_goc(array['c0000000-0000-0000-0000-000000000003']::uuid[]));

-- G: nhận kênh.
select pg_temp.chk('G1 mã phiên TikTok ⇒ đúng kênh', (select brand_id = 'b0000000-0000-0000-0000-000000000271' and hits = 1 from guess_recon_channel('TikTok', array['R271', 'LA']) limit 1));
select pg_temp.chk('G2 mã lạ ⇒ không đoán', not exists (select 1 from guess_recon_channel('TikTok', array['LA'])));
select pg_temp.chk('G3 không lẫn sàn', not exists (select 1 from guess_recon_channel('Shopee', array['R271'])));
insert into brand_dataraw_imports (brand_id, report_type, summary, period_start) values ('b0000000-0000-0000-0000-000000000272', 'shopee_live_list', '{"shopId": "999"}', current_date);
select pg_temp.chk('G4 Shopee: mã shop thắng mã phiên trùng phút', (select brand_id = 'b0000000-0000-0000-0000-000000000272' and same_shop from guess_recon_channel('Shopee', array['SHP-X-0900'], '999') limit 1));

-- H: chỉ ceo/admin/operations.
update profiles set role = 'talent' where id = 'a0000000-0000-0000-0000-000000000271';
do $$ begin
  perform undo_live_reconciliation_write((select id from w where n = 1));
  raise exception 'FAIL H talent trả được số';
exception when others then
  if sqlerrm like 'FAIL%' or sqlerrm not like 'Không có quyền%' then raise; end if;
  raise notice 'OK  H talent bị chặn';
end $$;
set role authenticated;
select pg_temp.chk('H2 talent không đọc được sổ ghi', (select count(*) = 0 from live_reconciliation_writes));
do $$ begin
  perform 1 from live_reconciliation_write_sessions;
  raise exception 'FAIL H3 đọc được bảng số cũ';
exception when insufficient_privilege then raise notice 'OK  H3 bảng số cũ không đọc được từ ngoài';
end $$;
reset role;
