-- 0275 — Chữ trong câu lỗi / thông báo của DB theo đợt rà câu từ 28/12 (bảng từ ở tests/uiWording.test.ts).
-- Chỉ đổi chữ, cùng cách với 0253: thay NGAY TRÊN định nghĩa đang chạy để không mất các bản vá trước. Chạy lại nhiều lần không sao.
-- Chưa chạy thì app vẫn dùng bình thường, chỉ 4 câu thông báo này còn chữ cũ.

do $mig$
declare
  pairs text[][] := array[
    ['Vào Đăng Ký Ca để báo rảnh', 'Vào Đăng Ký Ca để đăng ký'],
    ['Hạn báo rảnh:', 'Hạn đăng ký:'],
    ['Giờ live: gõ cả giờ bắt đầu', 'Giờ live: nhập cả giờ bắt đầu'],
    ['Dùng "Gõ GMV đúng"', 'Dùng "Nhập GMV đúng"']
  ];
  r record;
  def text;
  new_def text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
  loop
    def := pg_get_functiondef(r.oid);
    new_def := def;
    for i in 1 .. array_length(pairs, 1) loop
      new_def := replace(new_def, pairs[i][1], pairs[i][2]);
    end loop;
    if new_def <> def then
      execute new_def;
    end if;
  end loop;
end
$mig$;

-- Kết quả mong đợi: 0.
select count(*) as con_chu_cu
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private')
  and p.prosrc ~ 'để báo rảnh|Hạn báo rảnh:|Giờ live: gõ cả|"Gõ GMV đúng"';
