-- 0253 — Chữ trong câu lỗi / thông báo của DB theo đợt rà từ khó hiểu 09/12 (bảng từ ở tests/uiWording.test.ts).
-- Chỉ đổi chữ. Thay NGAY TRÊN định nghĩa đang chạy (pg_get_functiondef) vì nhiều hàm đã được vá kiểu này ở các
-- migration trước — chép lại thân hàm từ file cũ sẽ làm mất bản vá. Chạy lại nhiều lần không sao.

do $mig$
declare
  pairs text[][] := array[
    ['được nạp số liệu cho ca', 'được nhập số liệu cho ca'],
    ['ca cần nạp số liệu', 'ca cần nhập số liệu'],
    ['Không thấy lô đối soát', 'Không thấy lần đối soát'],
    ['ca nạp từ file', 'ca nhập từ file'],
    ['người đứng ca', 'người làm ca'],
    ['xoá ca nạp bù', 'xoá ca nhập bổ sung'],
    ['do nạp bù sinh ra', 'do nhập bổ sung sinh ra'],
    ['không thuộc lô này hoặc không nằm ở rổ khớp ca', 'không thuộc lần đối soát này hoặc không nằm ở danh sách khớp ca'],
    ['trainer/OPs', 'trainer/OPS']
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
  and p.prosrc ~ 'nạp số liệu cho ca|lô đối soát|ca nạp từ file|người đứng ca|ca nạp bù|rổ khớp|trainer/OPs';
