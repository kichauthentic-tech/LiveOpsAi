"""Điền lịch live tháng + target từng ca vào format "Calendar" (file mẫu brand gửi).

Việc làm hàng tháng (bắt đầu T12/2026). Chạy:
  python3 -I scripts/monthly_live_targets.py \
    --lich  "~/Downloads/Lich_live_T12-2026_tat_ca_brand.xlsx" \
    --mau   "~/Downloads/Bảng tính không có tiêu đề.xlsx" \
    --out   "~/Downloads/Lich_target_T12_CROCS_Franklin.xlsx" \
    --thang 2026-12 \
    --target "CROCS TikTok=6200000" --target "Franklin TikTok=650000" --target "Franklin Shopee=650000"

- Target nhập theo NGHÌN ĐỒNG (đơn vị của file mẫu: 6,2 tỷ = 6200000).
- Tên sau dấu = là tên sheet trong file lịch app xuất ("<Brand> <Sàn>").
- Ca gạch ngang (strike) trong file lịch = ca huỷ → bỏ qua.
- Nhóm ngày theo lịch camp cố định của app (src/lib/campaignDays.ts): D-Day = (M-2..M)/M,
  Mid-Month 13–15, Pay Day 23–25, còn lại Daily. Ghi đè bằng --dday/--mid/--payday "a-b".
- Tỷ lệ nhóm mặc định 21/16/18/45 (D-Day/Mid/Payday/Daily), đổi bằng --share "21,16,18,45".
- Trong nhóm: chia theo giờ ca × hệ số khung giờ (ước từ target/giờ file mẫu CROCS T11),
  làm tròn 1.000 (= 1 triệu) bằng largest-remainder, tổng nhóm khớp tuyệt đối.
"""
import argparse, calendar, copy, datetime, os, re

import openpyxl
from openpyxl.utils import get_column_letter as L


def slot_factor(start):
    if start < 12: return 1.0
    if start < 15: return 0.9
    if start < 18: return 0.8
    if start < 20: return 1.0
    return 1.15


def parse_t(s):
    h, m = map(int, s.strip().split(":"))
    return h + m / 60


def fmt(h):
    hh = int(h) % 24
    mm = round((h - int(h)) * 60)
    return f"{hh}H" + (f"{mm:02d}" if mm else "")


def rng(s):
    a, b = s.split("-")
    return int(a), int(b)


def read_sched(ws, month):
    out, datecols = {}, None
    tag = f"thg {month}"
    for r in range(1, ws.max_row + 1):
        row = [ws.cell(r, c) for c in range(1, 8)]
        if any(isinstance(c.value, str) and c.value.strip().endswith(tag) for c in row):
            datecols = {c.column: int(c.value.split("-")[0]) for c in row if isinstance(c.value, str) and "thg" in c.value}
            continue
        if not datecols:
            continue
        for c in row:
            v = c.value
            if not (isinstance(v, str) and re.match(r"\s*\d+:\d\d\s*-\s*\d+:\d\d", v)) or c.font.strike:
                continue
            if c.column not in datecols:
                continue
            a, b = [parse_t(x) for x in v.split("-")]
            if b <= a:
                b += 24
            out.setdefault(datecols[c.column], []).append((a, b))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lich", required=True)
    ap.add_argument("--mau", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--thang", required=True, help="YYYY-MM")
    ap.add_argument("--target", action="append", required=True, help='"<Sheet lịch>=<nghìn đồng>"')
    ap.add_argument("--share", default="21,16,18,45")
    ap.add_argument("--dday"); ap.add_argument("--mid", default="13-15"); ap.add_argument("--payday", default="23-25")
    a = ap.parse_args()

    y, m = map(int, a.thang.split("-"))
    ndays = calendar.monthrange(y, m)[1]
    dd = rng(a.dday) if a.dday else (m - 2, m)
    mid, pay = rng(a.mid), rng(a.payday)
    share = dict(zip(["dday", "midmonth", "payday", "daily"], [float(x) / 100 for x in a.share.split(",")]))

    def bucket(d):
        if dd[0] <= d <= dd[1]: return "dday"
        if mid[0] <= d <= mid[1]: return "midmonth"
        if pay[0] <= d <= pay[1]: return "payday"
        return "daily"

    targets = [(t.split("=")[0].strip(), int(t.split("=")[1])) for t in a.target]
    src = openpyxl.load_workbook(os.path.expanduser(a.lich))
    wb = openpyxl.load_workbook(os.path.expanduser(a.mau))
    base = wb.worksheets[0]
    st_day = {r: copy.copy(base.cell(r, 20)._style) for r in range(1, 36)}
    st_tot = {r: copy.copy(base.cell(r, 50)._style) for r in range(1, 36)}
    st_blank = {r: copy.copy(base.cell(r, 60)._style) for r in range(1, 36)}
    width = base.column_dimensions["T"].width or 11.75
    sheets = [base] + [wb.copy_worksheet(base) for _ in targets[1:]]
    tot_col = ndays + 3

    for (name, tot), ws in zip(targets, sheets):
        brand, plat = name.split()[0], " ".join(name.split()[1:])
        ws.title = f"{brand.upper()} {plat.upper()} T{m}"[:31]
        cas = [{"d": d, "a": s, "b": e, "w": (e - s) * slot_factor(s), "bk": bucket(d)}
               for d, lst in read_sched(src[name], m).items() for s, e in lst]
        for bk, sh in share.items():
            grp = [c for c in cas if c["bk"] == bk]
            budget = round(tot * sh)
            if not grp:
                raise SystemExit(f"{name}: nhóm {bk} không có ca nào nhưng được chia {budget:,}")
            W = sum(c["w"] for c in grp)
            raw = [c["w"] / W * budget / 1000 for c in grp]
            for c, x in zip(grp, raw): c["t"] = int(x) * 1000
            units = (budget - sum(c["t"] for c in grp)) // 1000
            for i in sorted(range(len(grp)), key=lambda i: raw[i] - int(raw[i]), reverse=True)[:units]:
                grp[i]["t"] += 1000
            max(grp, key=lambda c: c["t"])["t"] += budget - sum(c["t"] for c in grp)
        assert sum(c["t"] for c in cas) == tot

        for mr in list(ws.merged_cells.ranges):
            if mr.max_col >= 3: ws.unmerge_cells(str(mr))
        for r in range(1, ws.max_row + 1):
            for col in range(3, ws.max_column + 1):
                ws.cell(r, col).value = None
        for r in range(1, 36):
            for col in range(3, ws.max_column + 1):
                ws.cell(r, col)._style = copy.copy(st_day[r] if col < tot_col else st_tot[r] if col == tot_col else st_blank[r])
        for col in range(3, tot_col): ws.column_dimensions[L(col)].width = width
        ws["A1"] = f"{brand.upper()} {plat.upper()} · T{m}/{y} · Target {tot:,} (nghìn đ)"
        for d in range(1, ndays + 1):
            col = d + 2; C = L(col)
            ws.cell(3, col).value = datetime.datetime(y, m, d)
            ws.cell(2, col).value = f'=IF(WEEKDAY({C}3)=1,"Chủ nhật","Thứ "&WEEKDAY({C}3))'
            lst = sorted([c for c in cas if c["d"] == d], key=lambda c: c["a"])
            if len(lst) > 5: raise SystemExit(f"{name} ngày {d}: {len(lst)} ca > 5 dòng ca của mẫu")
            for i, c in enumerate(lst):
                ws.cell(11 + 2 * i, col).value = f'{fmt(c["a"])}-{fmt(c["b"])}'
                ws.cell(12 + 2 * i, col).value = c["t"]
            ws.cell(21, col).value = sum(c["b"] - c["a"] for c in lst)
            ws.cell(27, col).value = f"=SUM({C}12,{C}14,{C}16,{C}18,{C}20)"
        T = L(tot_col)
        ws[f"{T}21"] = f"=SUM(C21:{L(tot_col - 1)}21)"; ws[f"{T}27"] = f"=SUM(C27:{L(tot_col - 1)}27)"

        for bk in list(share) + ["TOTAL"]:
            g = cas if bk == "TOTAL" else [c for c in cas if c["bk"] == bk]
            h = sum(c["b"] - c["a"] for c in g); t = sum(c["t"] for c in g)
            print(f"{name:16} {bk:9} ca={len(g):3} giờ={h:6.1f} target={t:>10,} /giờ={t / h:,.0f}")
    wb.save(os.path.expanduser(a.out))
    print("Đã lưu", a.out)


if __name__ == "__main__":
    main()
