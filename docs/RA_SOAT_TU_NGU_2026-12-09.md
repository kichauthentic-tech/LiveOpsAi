# Rà soát từ khó hiểu trong app (09/12/2026)

**ĐÃ SỬA 09/12** theo bảng dưới. User giữ: sa bàn, engine, backtest, phân vị, dải. "Người hay đi" đã gỡ hẳn. Report Tháng gửi brand giữ "Host PFM" và "trung vị". Danh sách "Vị trí từng câu" là chữ TRƯỚC khi sửa.

Nên giữ: GMV và tên chỉ số, run-rate, ca / phiên, chốt, OT, hoà vốn, No Asst, cast.

## 1. Chữ sai hoặc còn sót (sửa trước)

| Đang viết | Đề xuất | Số câu |
|---|---|---|
| phải bấm "Đã nhận" | Đã xem (đúng tên nút của talent) | 2 |
| giờ phòng hờ | bỏ (từ 26/11 không còn cộng phòng hờ) | 9 |
| Nhượng ca | Nhường ca | 1 |
| Up lúc / Tick / cap ảnh | Tải lên lúc / chọn / chụp ảnh | 4 |
| mã kỹ thuật: DB, 0200, Supabase, tên cột | câu thường: "nhắn admin cập nhật hệ thống" | 22 |

## 2. Chữ tự chế, nói tắt (cùng loại với "hay đi")

| Đang viết | Đề xuất | Số câu |
|---|---|---|
| đứng ca / đứng host | làm ca / làm host | 20 |
| sa bàn | bản thử thêm ca | 4 |
| gãy / gãy rõ | yếu / giảm rõ | 17 |
| trần (giờ, cast) | giới hạn / mức tối đa | 63 |
| tự suy | app tự tính | 13 |
| làn host | nhóm ca của host | 18 |
| co về 1,00 / ca ảo | ít ca thì kéo về mức trung bình | 19 |
| bộ xếp | phần tự xếp lịch | 7 |
| Tự fill / lấp ca | Tự xếp / xếp đủ | 21 |
| rổ khớp / lô / mảnh | danh sách khớp / lần đối soát / đoạn | 27 |
| nạp / nạp bù | tải / nhập bổ sung | 28 |
| chip / ngăn chi tiết / sidebar | nhãn / bảng chi tiết / menu trái | 6 |
| Tải người / Hỏi tải | Khối lượng làm / hỏi xem có quá sức | 2 |
| chiếu / so nền | dự báo / so mức thường | 4 |
| mỏng | ít | 8 |
| đổ xuống / vặn / liên thông | tự tạo / chỉnh / liên quan | 9 |
| đòn bẩy / đầu mối / ngắm không mua | cách xử lý / người xử lý / bỏ | 6 |

## 3. Viết tắt và tiếng Anh lẫn

| Đang viết | Đề xuất | Số câu |
|---|---|---|
| TB | trung bình | 10 |
| ĐK | đăng ký | 3 |
| camp | Campaign | 10 |
| plan | kế hoạch | 8 |
| action | cần xử lý / hành động | 5 |
| PFM | hiệu suất | 14 |
| OP / OPS / ops / OPs (4 kiểu viết) | thống nhất một kiểu: OPS | 61 |

## 4. Thuật ngữ thống kê, kỹ thuật

| Đang viết | Đề xuất | Số câu |
|---|---|---|
| engine | app | 37 |
| v2 / v3 / cách cũ | bỏ tên phiên bản | 34 |
| backtest | thử lại trên tháng cũ | 17 |
| phân vị / p90 | "9/10 ngày không vượt quá" | 8 |
| trung vị | mức giữa | 20 |
| dải | khoảng | 29 |

---

## Vị trí từng câu

### phải bấm "Đã nhận"
- `src/components/roster/ShiftPanel.tsx:427` Ca đã lên lịch: phải ghi lý do; host/trợ nhận thông báo đổi giờ và phải bấm Đã nhận lại.
- `src/hooks/useShiftAcks.ts:36` Không ghi được "Đã nhận": …

### giờ phòng hờ
- `src/components/GlossaryDialog.tsx:39` Hao hụt · giờ phòng hờ (Điều Phối Lịch Live)
- `src/components/GlossaryDialog.tsx:39` Hao hụt = phần giờ đã xếp mà không lên live: ca huỷ + live ngắn hơn lịch (tắt sớm), đo 60 ngày gần nhất của từng kênh để tham khảo. Từ 26/11
- `src/components/roster/MonthDesk.tsx:240` để đủ cam kết, đã gồm phòng hờ
- `src/components/roster/MonthDesk.tsx:347` gồm … giờ phòng hờ
- `src/components/roster/OpenMonthWizard.tsx:297` phòng hờ)
- `src/lib/permissionDefinitions.ts:32` Mở Điều Phối Lịch Live: giờ cam kết + giờ phòng hờ từng kênh, mở lịch tháng sau, hạn đăng ký theo tháng, xếp nháp host/trợ, kiểm luật giờ là
- `src/lib/roster/monthDesk.ts:170` (gồm ~… giờ phòng hờ)
- `src/lib/roster/monthDesk.ts:176` Lịch dư ~… giờ so với cam kết + phòng hờ mà thêm giờ không bù được target: cân nhắc bỏ bớt ca.
- `src/lib/roster/monthDesk.ts:182` Đủ giờ cam kết (đã tính phòng hờ).

### Nhượng ca
- `src/components/TeamReview.tsx:672` Nhượng ca

### Up lúc / Tick / cap ảnh
- `src/components/OpenVacanciesBoard.tsx:168` Mọi ca còn thiếu Host hoặc Trợ live — cap ảnh hoặc chép chữ gửi nhóm Zalo để talent vào Đăng ký ca.
- `src/components/SessionLiveSnapshotUpload.tsx:197` Up lúc
- `src/components/SnapshotRoomPicker.tsx:76` (cả ngày). Tick đúng
- `src/lib/logicRegistry.ts:250` Phòng chỉ GỢI Ý: người giao ca vẫn tick được phòng ngoài cửa sổ

### mã kỹ thuật: DB, 0200, Supabase, tên cột
- `src/App.tsx:1937` Lỗi Tải Dữ Liệu Từ Supabase:
- `src/components/AiTrainingCenter.tsx:84` Chưa có Agent nào được seed trong
- `src/components/GlossaryDialog.tsx:40` Một hạn cho cả tháng, đặt ở Điều Phối Lịch Live → thẻ tháng sau → "Mở lịch tháng …" (0180): đặt xong mỗi host/trợ nhận một tin. Qua hạn, hos
- `src/components/MonthPlan.tsx:1106` • Ca đã chốt người thì KHÔNG xoá được — nếu có, DB sẽ chặn và bạn phải xử từng ca ở Bảng Vận Hành trước.
- `src/components/MyTalentProfile.tsx:178` Tài khoản của bạn chưa được gán hồ sơ Talent (assigned_talent_id) — liên hệ CEO/Admin để gán trước khi dùng trang này.
- `src/components/ResetPasswordScreen.tsx:52` Không tắt được cờ must_change_password:
- `src/components/brand-workspace/BrandAffiliateTable.tsx:721` Database chưa có bảng trạng thái kế hoạch Affiliate (migration 0155). Chạy file
- `src/components/brand-workspace/BrandAffiliateTable.tsx:721` trên Supabase trước khi lưu kế hoạch — lưu bây giờ sẽ báo lỗi.
- `src/components/brand-workspace/BrandCommitmentView.tsx:139` [LiveOps] View "brand_commitment_progress" chưa có trên Supabase — chạy migration 0108.
- `src/components/brand-workspace/BrandNextMonthPlan.tsx:87` [LiveOps] Đọc brand_month_plans lỗi PGRST205 — kiểm tra đã chạy đủ migration.
- `src/components/roster/MonthDesk.tsx:496` — DB chưa chạy 0200: hạn đợt 1 áp cả tháng
- `src/components/roster/OpenMonthWizard.tsx:202` … (DB chưa có 0181: talent nhận 1 tin/kênh)
- `src/components/roster/OpenMonthWizard.tsx:222` (DB chưa có 0200: hạn đợt 1 áp cả tháng)
- `src/components/roster/PersonRulesGrid.tsx:584` · Chưa lưu chung (cần chạy 0229)
- `src/components/talent/CalendarFeedCard.tsx:64` Chưa bật — nhờ admin chạy cập nhật 0177.
- `src/lib/db/brandDataRaw.ts:186` DB chưa mở report_type — migration 0137 Ads TikTok, 0139 Shopee, 0142 Ads Shopee, 0192 Shop+/Product Ads, 0193 file cả shop Shopee
- `src/lib/db/liveReconciliation.ts:133` migration 0166 — cột live_reconciliation_rows.excluded
- `src/lib/db/sessions.ts:38` [LiveOps] View "…" chưa có trên Supabase — đang đọc tạm từ bảng live_sessions.
- `src/lib/db/sessions.ts:39` Role brand vì vậy VẪN thấy số liệu của tháng chưa phát hành. Chạy migration 0107 để đóng lại.
- `src/lib/logicRegistry.ts:148` Một bộ luật cho mọi cửa xếp ca. DB chỉ chặn trùng người; còn lại là cảnh báo để người điều phối tự quyết.
- `src/lib/logicRegistry.ts:152` shiftSwap/swap.ts (DB kiểm lại)
- `src/lib/todoList.ts:193` Kế hoạch tháng chưa có target nên DB chưa tính được target tạm. Mở Kế Hoạch Tháng của kênh này: engine điền target đề xuất (không cộng vào t

### đứng ca / đứng host
- `src/components/GlossaryDialog.tsx:41` Trùng giờ người: công bố vẫn chạy và sửa sau; chốt lẻ, đổi người, dời giờ thì bị chặn. Cảnh báo (không chặn): quá 48 giờ/tuần, nghỉ dưới 10 
- `src/components/SessionWindow.tsx:258` Một người không đứng hai ca cùng lúc — đổi người hoặc giờ ca trước khi lưu.
- `src/components/StaffSegmentsEditor.tsx:160` — không ai đứng ca khoảng này.
- `src/components/TeamReview.tsx:128` Host đứng ca
- `src/components/TeamReview.tsx:128` Trợ live đứng ca
- `src/components/TeamReview.tsx:256` chủ yếu trợ live, có đứng host
- `src/components/TeamReview.tsx:324` ca trễ (theo lý do chọn ở Giao ca; ca trước 09/12 chưa có lý do thì tính cả host và trợ; chỉ tính người đứng đầu ca; "Trợ vào muộn" quá 5' t
- `src/components/TeamReview.tsx:447` Cột đậm = giờ host, nhạt = giờ trợ · số dưới = host/trợ đứng ca · ▲ vào ▼ không còn ca.
- `src/components/TeamReview.tsx:564` Chưa đứng host ca nào có số trong … tháng.
- `src/components/UserRoleSettings.tsx:1032` Người đã đứng ca
- `src/components/roster/QuickAssign.tsx:229` Số ca đã đứng đúng vai này ở kênh này (90 ngày)
- `src/components/roster/ShiftPanel.tsx:70` Ai đứng đúng vai này ở kênh này, cùng giờ bắt đầu, nhiều ca nhất trong 90 ngày lên trước; hoà thì ai nhiều ca ở kênh hơn.
- `src/components/roster/ShiftPanel.tsx:455` 90 ngày qua đã đứng … … ca ở kênh này, cùng giờ bắt đầu
- `src/components/roster/panels.tsx:406` Tính 90 ngày trước tuần đang xem. Dòng cuối: số host đã đứng ≥ 3 ca ở kênh đó. Kênh dưới 3 là kênh mỏng — một người nghỉ là thiếu.
- `src/components/roster/panels.tsx:517` ca nháp sang người rẻ hơn ít nhất 15% trong nhóm đủ điều kiện: rảnh giờ đó, đã đứng kênh ≥ 3 ca, không phạm luật, tuần ≤ 36 giờ sau khi xếp,
- `src/components/scheduling/TalentLoadTimeline.tsx:188` Ai đang đứng ca — ai còn rảnh
- `src/components/scheduling/TalentLoadTimeline.tsx:296` Chưa có ai đứng ca trong ngày này.
- `src/lib/roster/byPerson.ts:67` hồ sơ chưa phải host, chưa đứng host ở kênh này
- `src/lib/roster/rules.ts:380` chỉ được xếp trợ live ở …, không đứng host
- `src/lib/roster/rules.ts:509` … chưa đứng hay trợ kênh này trong 90 ngày — nên có người kèm

### sa bàn
- `src/components/OpsBoard.tsx:130` … kỳ vọng ở mức hiện tại của kênh — cùng số với sa bàn Cả tháng
- `src/components/OpsMonthView.tsx:127` Khung giờ này không còn host/trợ quen kênh rảnh (đã xếp vào ca khác trong sa bàn).
- `src/components/OpsMonthView.tsx:176` Sa bàn · thêm ca, xem tháng đổi ngay
- `src/components/OpsSupport.tsx:97` kỳ vọng cùng số với sa bàn ở "Cả tháng". Phễu theo thứ × giờ trong lịch sử brand.

### gãy / gãy rõ
- `src/components/control-room/ShiftBenchmarkBoard.tsx:52` gãy nặng
- `src/components/control-room/ShiftBenchmarkBoard.tsx:52` gãy
- `src/components/control-room/ShiftBenchmarkBoard.tsx:459` Gãy đầu tiên:
- `src/components/control-room/ShiftBenchmarkBoard.tsx:459` Gãy tiếp:
- `src/components/dashboard/LiveFunnel.tsx:16` gãy rõ
- `src/components/dashboard/LiveFunnel.tsx:49` Ngưỡng chú ý … · gãy rõ … (tính theo số ca của kỳ này và kỳ so)
- `src/components/dashboard/LiveFunnel.tsx:69` Gãy rõ ở
- `src/components/dashboard/LiveFunnel.tsx:71` — chưa tới mức gãy rõ.
- `src/components/dashboard/LiveFunnel.tsx:72` Chưa có tỷ lệ nào gãy.
- `src/lib/performance/shiftBenchmark.ts:435` Phễu không gãy bậc nào và kết quả vượt trung bình ca cùng loại: có thể xin OT.
- `src/lib/performance/shiftBenchmark.ts:436` Phễu quanh mức trung bình ca cùng loại, không có chỗ gãy.
- `src/lib/performance/shiftBenchmark.ts:437` Gãy ở ….
- `src/lib/performance/shiftBenchmark.ts:437` Phễu không gãy bậc nào nhưng … dưới trung bình.
- `src/lib/performance/shiftBenchmark.ts:438` Gãy ở nhiều bậc (…) và … thuộc nhóm yếu nhất: cân nhắc kết thúc sớm nếu xử lý xong mà chưa lên.
- `src/lib/performance/weeklyAnalysis.ts:785` Gãy ở …/… ca cần lưu ý, … host khác nhau ⇒ lỗi chung của kênh (giá, deal, SKU, Ads) hơn là lỗi từng host
- `src/lib/performance/weeklyAnalysis.ts:789` … là điểm gãy chung: …/… ca cần lưu ý
- `src/lib/performance/weeklyReport.ts:519` , gãy ở … (−…)

### trần (giờ, cast)
- `src/components/LaneMixCard.tsx:53` Cast ≤ trần · Daily TikTok
- `src/components/LaneMixCard.tsx:54` Cast ≤ trần · Shopee
- `src/components/MonthPlan.tsx:1604` (trần +
- `src/components/RosterBoard.tsx:1478` Nháp là ca chưa công bố. Vạch đứng là giờ tối thiểu (đảm bảo thu nhập), cuối thanh là giờ tối đa. Giờ tối đa lấy theo trần của từng người ở 
- `src/components/RuleComplianceCard.tsx:113` Cam kết là trần giờ tháng ở Điều Phối. Nửa đầu = giờ ngày 1–15 so với trần nửa đầu. “Dồn nửa đầu” khi vượt trần nửa đầu; “thiếu” khi tháng đ
- `src/components/roster/MonthPlanPanel.tsx:166` người có trần tự suy
- `src/components/roster/PersonRulesGrid.tsx:323` Đã mở tháng mới, mọi người theo trần tự suy
- `src/components/roster/PersonRulesGrid.tsx:410` Trần giờ cả brand
- `src/components/roster/PersonRulesGrid.tsx:415` Trần giờ …
- `src/components/roster/PersonRulesGrid.tsx:577` Mỗi người một dòng, mỗi cột là một luật. Mọi số là trần MỀM: Tự fill ưu tiên người còn dưới trần, hết người mới vượt (ca không bị bỏ trống).
- `src/components/roster/PersonRulesGrid.tsx:608` ; người 2 vai thì giờ thành trần giờ vai. Dòng không khớp tên sẽ báo lại.
- `src/lib/commercial/fees.ts:292` (trần …)
- `src/lib/logicRegistry.ts:64` Giờ tối đa cả tháng, kể cả trần giờ riêng từng người và trần brand / làn / vai
- `src/lib/logicRegistry.ts:64` Luật mềm: tháng đăng ký và giờ live nhiều ít khác nhau nên trần chỉ là mức ưu tiên. Còn người dưới trần thì chỉ xét họ; hết người thì chọn n
- `src/lib/logicRegistry.ts:65` Mọi người có trần giờ tự suy để chia đợt
- `src/lib/logicRegistry.ts:67` Host vượt trần cast bị trừ điểm (luật mềm, không chặn).
- `src/lib/logicRegistry.ts:68` Mọi ca Shopee: host vượt trần cast bị trừ điểm
- `src/lib/logicRegistry.ts:68` Trần Shopee thay trần Daily vì host Shopee phần lớn 170–200K.
- `src/lib/logicRegistry.ts:191` Giờ thêm trả ít hơn giờ trung bình: dùng hệ số co giãn, kẹp trần
- `src/lib/loginName.ts:62` Gõ tên đăng nhập trần (không kèm @), hoặc email thật.
- `src/lib/roster/candidates.ts:226` vượt trần … (…/…h)
- `src/lib/roster/chat/ruleProposal.ts:115` trần tháng
- `src/lib/roster/chat/ruleProposal.ts:115` trần vai
- `src/lib/roster/chat/ruleProposal.ts:122` Brand hoặc trần brand sai.
- `src/lib/roster/chat/ruleProposal.ts:127` Làn … … không có hoặc trần sai.
- `src/lib/roster/chat/ruleProposal.ts:167` Lịch đã có …h, vượt trần mới …h
- `src/lib/roster/lanes.ts:80` rate cao hơn trần cast Daily, PFM cao
- `src/lib/roster/lanes.ts:80` rate cao hơn trần cast Daily, PFM chưa nổi bật
- `src/lib/roster/lanes.ts:82` rate trong trần cast Daily
- `src/lib/roster/monthPlanner.ts:439` đủ trần giờ nửa đầu, chừa cho nửa sau
- `src/lib/roster/monthPlanner.ts:445` vượt trần giờ của vai trong tháng
- `src/lib/roster/monthPlanner.ts:446` vượt trần giờ brand
- `src/lib/roster/monthPlanner.ts:447` vượt trần giờ làn brand × sàn
- `src/lib/roster/monthRules.ts:136` Nửa đầu lớn hơn trần tháng
- `src/lib/roster/monthRules.ts:139` …: trần brand lớn hơn trần tháng
- `src/lib/roster/monthRules.ts:145` … …: trần làn lớn hơn trần brand
- `src/lib/roster/monthRules.ts:152` …: trần brand lớn hơn trần vai …h
- `src/lib/roster/monthRules.ts:156` … …: trần làn lớn hơn trần vai …h
- `src/lib/roster/monthRules.ts:161` Giờ 2 vai (…h) vượt trần tháng …h
- `src/lib/roster/monthRules.ts:166` … …: … + … (…h) vượt trần tháng …h
- `src/lib/roster/monthRules.ts:179` Cộng trần brand… …h thấp hơn trần tháng …h, hụt …h
- `src/lib/roster/monthRules.ts:192` trần tự suy …h
- `src/lib/roster/monthRules.ts:192` chưa đủ lịch sử để tự suy trần
- `src/lib/roster/rulesGrid.ts:178` Trần tự suy
- `src/lib/roster/rulesGrid.ts:179` Trần tháng
- `src/lib/roster/rulesGrid.ts:181` Trần giờ vai
- `src/lib/roster/rulesGrid.ts:255` … …: hồ sơ chỉ cho …, trần … không dùng tới
- `src/lib/roster/rulesGrid.ts:290` = trần tháng
- `src/lib/scheduling/engineParams.ts:217` Kẹp hệ số học từ lịch sử trong [sàn, trần].
- `src/lib/scheduling/engineParams.ts:218` Hệ số Campaign học được — trần
- `src/lib/scheduling/engineParams.ts:221` Hệ số lễ/sự kiện — trần
- `src/lib/scheduling/engineParams.ts:223` Hệ số ngày trùng khuyến mãi — trần
- `src/lib/scheduling/engineParams.ts:226` Học giờ live/ngày theo loại ngày Campaign, xếp ngày Campaign thành khối ca liên tục đủ giờ đó trước khi chia cho ngày Daily; nới trần ca/ngà
- `src/lib/scheduling/engineParams.ts:270` Hệ số hiệu chỉnh — trần
- `src/lib/scheduling/engineParams.ts:274` Trần cast host/giờ — ca Daily/thấp điểm TikTok
- `src/lib/scheduling/engineParams.ts:275` Trần cast host/giờ — mọi ca Shopee
- `src/lib/scheduling/engineParams.ts:275` Áp cho MỌI ca Shopee (thay trần Daily, vì host Shopee phần lớn 170–200K). Chị Trainer: 200K. 0 = tắt.
- `src/lib/scheduling/engineParams.ts:276` Điểm trừ khi host vượt trần cast
- `src/lib/scheduling/engineParams.ts:278` So giờ đã xếp tới ngày của ca với tiến độ tháng (trần giờ riêng, hoặc giờ tối thiểu nếu không đặt trần). Người đã vượt tiến độ mất tới X điể
- `src/lib/scheduling/engineParams.ts:281` Dung sai trần giờ khi chỉ xếp nửa tháng
- `src/lib/scheduling/engineParams.ts:281` Người có trần giờ riêng (vd 40h/tháng) khi xếp ngày 1–15 chỉ được tới trần × tỷ lệ giờ của nửa đầu × (1 + X), phần còn lại chừa cho nửa sau.
- `src/lib/scheduling/engineParams.ts:285` Trần giờ tự suy: dư trên giờ trung bình
- `src/lib/scheduling/engineParams.ts:285` Người nào cũng có trần giờ tháng mà không cần nhập: giờ trung bình các tháng đã qua (tối đa 3, cần ≥ 2 tháng có làm) × (1 + X), kẹp giữa giờ

### tự suy
- `src/components/MonthPlan.tsx:1760` … (tự suy)
- `src/components/MonthPlan.tsx:1770` về mức tự suy
- `src/components/TalentBrandRolesPanel.tsx:128` · tự suy:
- `src/components/TalentBrandRolesPanel.tsx:153` ca chỉ một vai thì bộ xếp tự suy ("tự suy"). Viền vàng = gợi ý theo lịch sử. Chọn "Cả hai" để bỏ hạn chế.
- `src/components/roster/MonthPlanPanel.tsx:166` người có trần tự suy
- `src/components/roster/PersonRulesGrid.tsx:323` Đã mở tháng mới, mọi người theo trần tự suy
- `src/components/roster/PersonRulesGrid.tsx:577` Mỗi người một dòng, mỗi cột là một luật. Mọi số là trần MỀM: Tự fill ưu tiên người còn dưới trần, hết người mới vượt (ca không bị bỏ trống).
- `src/components/roster/PersonRulesGrid.tsx:675` Del xoá về tự suy
- `src/lib/logicRegistry.ts:65` Mọi người có trần giờ tự suy để chia đợt
- `src/lib/roster/monthRules.ts:192` trần tự suy …h
- `src/lib/roster/monthRules.ts:192` chưa đủ lịch sử để tự suy trần
- `src/lib/roster/rulesGrid.ts:178` Trần tự suy
- `src/lib/scheduling/engineParams.ts:285` Trần giờ tự suy: dư trên giờ trung bình

### làn host
- `src/components/LaneMixCard.tsx:55` Giờ khớp làn của host
- `src/components/LaneMixCard.tsx:90` Cơ cấu giờ & làn host
- `src/components/LaneMixCard.tsx:91` Cơ cấu giờ &amp; làn host
- `src/components/LaneMixCard.tsx:92` Giờ tính theo giờ ca đã diễn ra. Campaign = D-Day, Mid-Month, Pay Day. Cao điểm = khung giờ có GMV/giờ cao so với trung vị cùng kênh (tính t
- `src/components/LaneMixCard.tsx:126` điểm thưởng làn
- `src/components/LaneMixCard.tsx:127` Điểm thưởng làn khi thử
- `src/components/LaneMixCard.tsx:129` Dựng lại mọi ca thật của tháng thành ca mở, cho mọi host đã làm trong tháng đều đăng ký, rồi xếp bằng bộ xếp cũ và bộ xếp có làn. Là cận trê
- `src/components/LaneMixCard.tsx:144` Có làn
- `src/components/LaneMixCard.tsx:169` · làn
- `src/lib/logicRegistry.ts:64` Giờ tối đa cả tháng, kể cả trần giờ riêng từng người và trần brand / làn / vai
- `src/lib/logicRegistry.ts:71` Làn host: cao điểm / ca thường / cân bằng (mặc định tắt)
- `src/lib/logicRegistry.ts:71` Làn gợi ý từ rate và PFM ở thẻ Cơ cấu giờ & làn host. Chỉ chạy khi điểm thưởng làn > 0.
- `src/lib/roster/chat/ruleProposal.ts:127` Làn … … không có hoặc trần sai.
- `src/lib/roster/monthPlanner.ts:447` vượt trần giờ làn brand × sàn
- `src/lib/roster/monthRules.ts:145` … …: trần làn lớn hơn trần brand
- `src/lib/roster/monthRules.ts:156` … …: trần làn lớn hơn trần vai …h
- `src/lib/scheduling/engineParams.ts:283` Làn host: điểm thưởng khi giờ khớp làn
- `src/lib/scheduling/engineParams.ts:283` Mỗi host có một làn: cao điểm (nhận chủ yếu ca Campaign và khung mạnh), ca thường (Daily, thấp điểm) hoặc cân bằng (theo cơ cấu giờ của thán

### co về 1,00 / ca ảo
- `src/components/roster/MonthPlanPanel.tsx:213` ngày gần nhất và co về 1,00 khi ít ca. Thành tích host tháng trước dự báo tháng sau yếu (đo 13/10: r từ −0,13 đến 0,23), nên đây là căn cứ p
- `src/components/roster/ShiftPanel.tsx:73` Host có GMV/giờ cao hơn kỳ vọng cùng kênh × khung giờ lên trước (chỉ số co về ×1,00 theo số ca; lặp lại yếu giữa các tháng, r = 0,23).
- `src/lib/logicRegistry.ts:74` PFM tính trên tháng trước, co về 1,00 khi ít ca
- `src/lib/logicRegistry.ts:96` Tỷ trọng mô hình v2 và độ co về 1 khi ít dữ liệu.
- `src/lib/logicRegistry.ts:294` Host hiệu suất: GMV/giờ ÷ trung vị account × tháng × khung giờ, co về 1,00
- `src/lib/logicRegistry.ts:294` Độ co K
- `src/lib/roster/monthPlanner.ts:28` Ưu tiên host có GMV/giờ cao hơn kỳ vọng cùng kênh × khung giờ (chỉ số đã co về 1,00 theo số ca)
- `src/lib/scheduling/engineParams.ts:210` Co ô ít dữ liệu về trung bình brand (shrinkage)
- `src/lib/scheduling/engineParams.ts:234` Mỗi kênh tự học khung bắt đầu nào bán mỗi giờ hơn/kém các ca khác TRONG CÙNG NGÀY (tách ngày thường / ngày Campaign, ưu tiên dữ liệu gần), r
- `src/lib/scheduling/engineParams.ts:235` Khung giờ theo kênh: độ co về 1 (ca ảo)
- `src/lib/scheduling/engineParams.ts:247` Chia target ca: độ co hệ số về 1
- `src/lib/scheduling/engineParams.ts:247` Hệ số loại ngày/khung giờ/vị trí ngày bị kéo về 1 như có thêm X ca ảo. Brand ít ca hoặc nhiễu thì tăng; backtest CROCS gần như không nhạy tr
- `src/lib/scheduling/engineParams.ts:251` Mỗi kênh tự học ngày D-2, D-1 và ngày đôi bán mỗi giờ hơn/kém D-Day trung bình bao nhiêu (co về 1 như allocRidge). Cần cho tháng chỉ có một 
- `src/lib/scheduling/engineParams.ts:252` Engine tự học T7–CN bán mỗi giờ hơn/kém T2–T6 bao nhiêu trên chính kênh đó (so cùng tháng, cùng khung giờ) rồi nhân vào target ca Daily cuối
- `src/lib/scheduling/engineParams.ts:253` Chia target ca: độ co hệ số T7–CN
- `src/lib/scheduling/engineParams.ts:253` Hệ số T7–CN bị kéo về 1 như có thêm X ca ảo — đặt cao vì từng ca lệch nhau ±50% còn chênh cuối tuần chỉ vài %. Giảm thì hệ số bám dữ liệu kê
- `src/lib/scheduling/engineParams.ts:258` Hồ sơ: giờ ảo kéo về mức chung
- `src/lib/scheduling/engineParams.ts:258` Giờ ảo kéo lớp ngày ít dữ liệu về mức chung.
- `src/lib/scheduling/engineParams.ts:272` Ca rơi vào ngày D-Day/Mid-Month/Pay Day hoặc khung giờ có GMV/giờ cao: trọng số Performance của host = trọng số theo mục tiêu + X. Performan

### bộ xếp
- `src/components/ForecastTrainingCard.tsx:229` Chấm mô hình lúc lập: v3 (đang dùng) và bộ xếp ca
- `src/components/ForecastTrainingCard.tsx:240` Bộ xếp ca
- `src/components/LaneMixCard.tsx:129` Dựng lại mọi ca thật của tháng thành ca mở, cho mọi host đã làm trong tháng đều đăng ký, rồi xếp bằng bộ xếp cũ và bộ xếp có làn. Là cận trê
- `src/components/TalentBrandRolesPanel.tsx:153` ca chỉ một vai thì bộ xếp tự suy ("tự suy"). Viền vàng = gợi ý theo lịch sử. Chọn "Cả hai" để bỏ hạn chế.
- `src/lib/logicRegistry.ts:153` Một host hai ca cùng brand + sàn trong ngày: CẢNH BÁO ở Kiểm lịch (bộ xếp tự động thì chặn hẳn)
- `src/lib/logicRegistry.ts:181` Bảng chấm mô hình dự báo: v3 vs bộ xếp ca. App KHÔNG tự đổi mô hình
- `src/lib/scheduling/engineParams.ts:283` Mỗi host có một làn: cao điểm (nhận chủ yếu ca Campaign và khung mạnh), ca thường (Daily, thấp điểm) hoặc cân bằng (theo cơ cấu giờ của thán

### Tự fill / lấp ca
- `src/components/LaneMixCard.tsx:92` Giờ tính theo giờ ca đã diễn ra. Campaign = D-Day, Mid-Month, Pay Day. Cao điểm = khung giờ có GMV/giờ cao so với trung vị cùng kênh (tính t
- `src/components/RosterBoard.tsx:955` … · …: lấp … chỗ vào nháp, còn … chỗ trống….… Nháp, talent chưa thấy.
- `src/components/RosterBoard.tsx:1053` Đã gỡ phần tự fill của …. Ô bạn xếp tay được giữ.
- `src/components/RosterBoard.tsx:1256` Công bố một lần mọi ca có host trong phạm vi đang chọn ở hàng Tự fill; ca thiếu trợ vẫn chốt, ca thiếu host giữ mở
- `src/components/RosterBoard.tsx:1362` Tự fill nháp theo mục tiêu
- `src/components/RosterBoard.tsx:1365` Tự fill nháp
- `src/components/RosterBoard.tsx:1397` Gỡ các ô tự fill đã ghi trong phạm vi này; ô bạn tự xếp được giữ
- `src/components/RosterBoard.tsx:1398` Gỡ tự fill
- `src/components/RuleComplianceCard.tsx:71` Tuân thủ luật Tự fill
- `src/components/roster/MonthPlanPanel.tsx:182` Chỗ đã lấp
- `src/components/roster/MonthPlanPanel.tsx:217` … chỗ do gợi ý này lấp
- `src/components/roster/MonthPlanPanel.tsx:220` … chỗ chưa lấp được
- `src/components/roster/MonthPlanPanel.tsx:252` chưa lấp được
- `src/components/roster/OpenMonthWizard.tsx:325` Mỗi kênh chọn nguồn khung giờ. "Chép tuần mẫu" lấy mọi ca của tuần gần nhất đông ca nhất rồi trải theo thứ ra cả tháng; "Dán từ Sheet" dán m
- `src/components/roster/PersonRulesGrid.tsx:577` Mỗi người một dòng, mỗi cột là một luật. Mọi số là trần MỀM: Tự fill ưu tiên người còn dưới trần, hết người mới vượt (ca không bị bỏ trống).
- `src/lib/logicRegistry.ts:56` Tự fill lịch live
- `src/lib/logicRegistry.ts:69` Người đăng ký ít ca được ưu tiên lấp ca trước
- `src/lib/logicRegistry.ts:70` Trainer đặt ở Điều Phối → Luật đặt giờ từng người (thay phần chữ trong ngoặc ở sheet TỶ LỆ LỊCH: 6-7-CN, camp, daily, JK, crocs, ca đêm). Ca
- `src/lib/scheduling/engineParams.ts:193` Tự fill lịch live (Điều Phối Lịch Live)
- `src/lib/scheduling/engineParams.ts:277` Người đăng ký ít ca hơn mức trung bình được cộng tới X điểm ⇒ các ca họ chịu làm được lấp trước, tránh họ trắng giờ.
- `src/lib/scheduling/engineParams.ts:284` Chị Trainer đặt luật cho từng người ở Điều Phối → Luật đặt giờ từng người (loại ngày, brand, ca đêm). Ca nằm ngoài luật của người đó bị trừ 

### rổ khớp / lô / mảnh
- `src/components/SessionLiveSnapshotUpload.tsx:343` Tải lại file khác sẽ XOÁ hết mảnh room đã ngắt và tính lại từ đầu. Tiếp tục?
- `src/components/brand-workspace/BrandDataRaw.tsx:223` Đã lưu vào Dữ Liệu Gốc và tạo lần đối soát — xem rổ khớp ca ở mục Đối soát số liệu ngay bên dưới rồi bấm Áp dụng.
- `src/components/brand-workspace/BrandDataRaw.tsx:251` Đã tạo lần đối soát từ … — xem rổ khớp ca ở mục Đối soát số liệu ngay bên dưới.
- `src/components/brand-workspace/ReconciliationPanel.tsx:365` Lô này không có ô nào gõ tay.
- `src/components/brand-workspace/ReconciliationPanel.tsx:366` Bỏ … ô gõ tay của lô này? Các ca đó chia tự động lại.
- `src/components/brand-workspace/ReconciliationPanel.tsx:402` • CẢNH BÁO: lô cũ hơn lô đã áp dụng — số mới sẽ bị đè.
- `src/components/brand-workspace/ReconciliationPanel.tsx:416` • Muốn tách lại phải xoá lô, tạo lại từ Lịch Sử Import.
- `src/components/brand-workspace/ReconciliationPanel.tsx:417` • Tổng số của lô không đổi.
- `src/components/brand-workspace/ReconciliationPanel.tsx:444` Xoá lô
- `src/components/brand-workspace/ReconciliationPanel.tsx:482` Xoá lô đối soát … phiên, kỳ …?
- `src/components/brand-workspace/ReconciliationPanel.tsx:485` • Muốn xem lại rổ khớp thì tạo lô mới từ Lịch Sử Import.
- `src/components/brand-workspace/ReconciliationPanel.tsx:486` Xoá lô đối soát
- `src/components/brand-workspace/ReconciliationPanel.tsx:635` Thu gọn lô cũ
- `src/components/brand-workspace/ReconciliationPanel.tsx:635` Xem thêm … lô cũ
- `src/components/brand-workspace/ReconciliationPanel.tsx:736` Lô này cũ hơn lô đã áp dụng (
- `src/components/brand-workspace/ReconciliationPanel.tsx:740` Lô nạp trước khi đối soát gắn brand — xoá rồi tạo lại từ Lịch Sử Import.
- `src/components/brand-workspace/ReconciliationPanel.tsx:984` Gộp các mảnh của cùng một ca thành một phiên; tổng không đổi.
- `src/components/brand-workspace/ReconciliationPanel.tsx:985` Vì sao có mảnh thừa
- `src/components/brand-workspace/ReconciliationPanel.tsx:1001` (… mảnh ngắn)
- `src/lib/logicRegistry.ts:255` Đối soát lô file
- `src/lib/logicRegistry.ts:259` Chỉ lệch tổng (sum_mismatch) mới CHẶN lô; còn lại là việc cần quyết
- `src/lib/logicRegistry.ts:260` Gợi ý gộp restart: mảnh ngắn dính dòng liền kề; hai room dài bị ngắt gộp nếu khớp một ca
- `src/lib/logicRegistry.ts:260` Mảnh ngắn
- `src/lib/reconciliation/verdict.ts:59` Tải file đúng kỳ, hoặc xoá lô này
- `src/lib/reconciliation/verdict.ts:83` … nhóm mảnh restart nên gộp lại
- `src/lib/reconciliation/verdict.ts:140` Số khớp file, không còn việc nào. Lô này đã ghi vào ca.
- `src/lib/scheduling/engineParams.ts:271` Host/trợ đã xếp quá X giờ trong tuần (T2–CN, tính cả ca sắp tới và ca vừa gán trong lô) bị cảnh báo và đẩy xuống cuối hàng khi chốt hàng loạ

### nạp / nạp bù
- `src/App.tsx:1424` Không nạp lại được danh sách ca: …
- `src/components/Accounting.tsx:186` Không nạp được hợp đồng: …
- `src/components/Accounting.tsx:354` ca nạp bù không tính (rate tháng đó không chuẩn).
- `src/components/Accounting.tsx:384` Đang nạp hợp đồng và dữ liệu tháng…
- `src/components/EngineTrainingPanel.tsx:154` Tải lên file ở Dữ Liệu Gốc của brand rồi Áp dụng đối soát, hoặc nạp bù ca từ file.
- `src/components/GlossaryDialog.tsx:52` Nạp bù
- `src/components/MyTalentProfile.tsx:220` Ca nạp bù từ file của tháng cũ không vào bảng lương ở đây — lương những tháng đó đã chốt ngoài app.
- `src/components/SessionLedger.tsx:642` Nạp từ file
- `src/components/SessionLiveSnapshotUpload.tsx:195` Đã nạp số liệu
- `src/components/SessionRoomCase.tsx:357` theo số đã nạp.
- `src/components/SessionWindow.tsx:422` nạp bù từ file
- `src/components/WeeklyReport.tsx:812` Đang nạp kế hoạch tháng…
- `src/components/brand-workspace/BackfillFromRooms.tsx:259` Nạp bù ca từ file
- `src/components/brand-workspace/BackfillFromRooms.tsx:511` Xoá ca nạp bù này (nạp nhầm, hoặc là ca inhouse)
- `src/components/brand-workspace/BrandAffiliateTable.tsx:651` Lập kế hoạch từng phiên creator affiliate trước (dán từ Google Sheet được). Sau khi live, nạp file Live Analysis từ Dữ Liệu Gốc — số thực tế
- `src/components/brand-workspace/BrandAffiliateTable.tsx:699` Nạp Từ Dữ Liệu Gốc
- `src/components/brand-workspace/BrandDataRaw.tsx:431` Đang tải danh sách ca để đối soát / nạp bù — bạn vẫn có thể chọn file ở khung Import phía trên.
- `src/components/brand-workspace/MonthlyReportTabs.tsx:1811` chưa có phiên creator nào có số liệu ở tab Affiliate (kế hoạch + Nạp Từ Dữ Liệu Gốc). Brand không dùng affiliate thì bỏ qua — brand không th
- `src/components/brand-workspace/ReconciliationPanel.tsx:740` Lô nạp trước khi đối soát gắn brand — xoá rồi tạo lại từ Lịch Sử Import.
- `src/components/common/DataSourceBadge.tsx:77` Số nạp từ bảng tính vận hành hoặc tự khai — chưa có số liệu lúc giao ca, chờ đối soát với báo cáo chính thức từ …
- `src/components/scheduling/OpenSlotModal.tsx:297` nạp bù ca đã live
- `src/lib/performance/weeklyAnalysis.ts:751` Nạp số ca thiếu; ca huỷ thì dời target sang ca khác
- `src/lib/report/shopeeSnapshot.ts:523` kiểm lại ca nạp bù
- `src/lib/roster/chat/ruleProposal.ts:100` Luật tháng chưa nạp xong.
- `src/lib/todoList.ts:188` Ca nạp bù hoặc ca OP mở ngoài kế hoạch nên chưa có target. Ở Kế Hoạch Tháng bấm "Chia lại theo lịch hiện có…" để đưa vào và chia target.
- `src/lib/todoList.ts:243` Tải lên file Live Analysis (xem "linked accounts") ở Dữ Liệu Gốc, rồi Nạp Từ Dữ Liệu Gốc ở tab Affiliate. Phiên không diễn ra thì đánh dấu H
- `src/lib/todoList.ts:246` Nạp số Affiliate
- `src/lib/todoList.ts:285` Ca nhập từ file — vào Dữ Liệu Gốc, chọn loại Creator Live Performance, gán host ở lưới nạp bù.

### chip / ngăn chi tiết / sidebar
- `src/components/LiveCalendar.tsx:696` Lịch ca của bạn và toàn agency theo tháng, tuần, ngày. Ca của bạn có chip "Bạn"; ca người khác chỉ xem kết quả.
- `src/components/RosterBoard.tsx:643` Không hoàn tác được: ca trước đó chưa có host — dùng ngăn chi tiết ca.
- `src/components/RosterBoard.tsx:1312` Mở màn Ca thiếu người (sidebar): mọi ca còn thiếu host / trợ, chép ảnh / chữ gửi nhóm Zalo
- `src/components/TeamReview.tsx:323` Không phải xếp hạng. Có chip khi: chỉ số 3 tháng ở một kênh có dải 80% nằm hẳn dưới/trên 1,0 (≥
- `src/components/roster/ChangeLogPanel.tsx:159` Ghi các lần đổi ca đã chốt qua Điều Phối, và đổi ca chưa diễn ra từ Cửa sổ ca, Lịch hay Kế Hoạch Tháng. Lý do mặc định không hiện. Lịch sử c
- `src/components/roster/panels.tsx:224` Viền đỏ: trùng người hoặc ca thiếu host. Chip &quot;cần trợ&quot;: chưa công bố tới khi có trợ live hoặc gắn No Asst. Viền đứt: ca mở (nháp 

### Tải người / Hỏi tải
- `src/components/OpsMonthView.tsx:188` Tải người tháng …
- `src/components/TeamReview.tsx:419` Hỏi tải; cân lại giờ tháng sau

### chiếu / so nền
- `src/components/OpsSupport.tsx:88` Kênh chưa đủ lịch sử để chiếu kỳ vọng (dưới 15 ca có số liệu).
- `src/components/control-room/Panels.tsx:20` Kênh chưa đủ lịch sử để chiếu.
- `src/lib/performance/weeklyReport.ts:331` … … (nền …, ……%)
- `src/lib/performance/weeklyReport.ts:516` GMV/giờ … so nền

### mỏng
- `src/components/roster/panels.tsx:406` Cách đọc bảng kênh mỏng
- `src/components/roster/panels.tsx:406` Tính 90 ngày trước tuần đang xem. Dòng cuối: số host đã đứng ≥ 3 ca ở kênh đó. Kênh dưới 3 là kênh mỏng — một người nghỉ là thiếu.
- `src/lib/logicRegistry.ts:180` Nguyên nhân gốc theo thứ tự: số chưa về → target cao lúc chốt → năng suất giảm → lịch đợt tới mỏng
- `src/lib/logicRegistry.ts:180` Lịch đợt mỏng
- `src/lib/logicRegistry.ts:190` Thứ tự xử lý: số chưa về → ca mở chưa có người → ngày Campaign mỏng → khung giờ nên dồn → giờ cần thêm
- `src/lib/logicRegistry.ts:215` Cảnh báo mẫu mỏng
- `src/lib/scheduling/engineParams.ts:211` Dưới mức này panel ghi 'lịch sử mỏng' và độ tin cậy thấp.
- `src/lib/scheduling/suggestEngine.ts:732` Lịch sử mỏng (… ca, … tháng; cần ≥ … ca và ≥ … tháng) — gợi ý chỉ để tham khảo.

### đổ xuống / vặn / liên thông
- `src/components/AiTrainingHub.tsx:17` Engine học gì + vặn tham số
- `src/components/AllocationTrainingCard.tsx:64` Target ca = Target tháng × (giờ ca × hệ số loại ngày × hệ số khung giờ bắt đầu × hệ số vị trí ngày trong đợt) ÷ tổng. Ba nhóm hệ số học đồng
- `src/components/EngineTrainingPanel.tsx:116` "Huấn luyện" = xem engine học được gì theo brand, vặn tham số, thấy kết quả đổi ngay, rồi lưu. Kết quả lặp lại được và giải thích được — cần
- `src/components/GlossaryDialog.tsx:17` Chỗ nhập duy nhất. Lưu hợp đồng là app tự đổ giờ cam kết ra từng tháng; thiếu giá thì P&L và Dashboard không tính được doanh thu, lợi nhuận.
- `src/components/GlossaryDialog.tsx:36` Nháp: đang soạn, chưa sinh ca. Chốt: ca đổ xuống Bảng Vận Hành (chờ đăng ký) để talent đăng ký. Vẫn sửa được target ca và khung Campaign sau
- `src/components/MonthPlan.tsx:1242` Giờ cam kết + target của tháng → lưới ca → chốt (ca đổ xuống Bảng Vận Hành) → theo dõi ca đạt/hụt ngay trên lưới.
- `src/components/brand-workspace/ReconciliationPanel.tsx:951` Nhóm liên thông là gì
- `src/lib/logicRegistry.ts:257` Kiểm theo NHÓM LIÊN THÔNG ca ↔ phiên: tổng ca = tổng phiên trong file. Chỉ đọc, không tự đổi số.
- `src/lib/todoList.ts:213` Đặt giờ cam kết của tháng ở Kế Hoạch Tháng (hoặc nhập hợp đồng ở CRM — app tự đổ ra từng tháng). Thiếu số này thì không so được giờ đã giao.

### đòn bẩy / đầu mối / ngắm không mua
- `src/components/dashboard/LiveFunnel.tsx:69` · đầu mối xử lý:
- `src/components/dashboard/TreeCard.tsx:44` . Đầu mối xử lý:
- `src/lib/logicRegistry.ts:188` Mọi đòn bẩy ra SỐ từ dữ liệu kênh. Ca gợi ý không tự vào target tháng.
- `src/lib/performance/shiftBenchmark.ts:274` GMV dưới target: ads không phải đòn bẩy rõ ở brand này (chưa thấy ads kéo GMV), kiểm tra sản phẩm gắn giỏ và kịch bản host trước.
- `src/lib/performance/weeklyAnalysis.ts:294` Bấm nhiều nhưng không mua (ngắm không mua)
- `src/lib/performance/weeklyAnalysis.ts:760` Bù bằng đòn bẩy cụ thể (giờ, Ads, deal) hoặc dời target sang campaign

### TB
- `src/components/DailyTargetBriefCard.tsx:56` hoà vốn TB tháng
- `src/components/MonthPlan.tsx:1222` Độ tin dự báo kênh: … · lệch TB …% (… tháng)…
- `src/components/brand-workspace/BrandLiveBasket.tsx:71` Chuyển đổi … (TB …)
- `src/components/brand-workspace/BrandSkuShowcase.tsx:48` Giá bán TB
- `src/components/control-room/ShiftBenchmarkBoard.tsx:446` Xem TB (giây)
- `src/components/pnl/PnlSessions.tsx:103` hoà vốn TB
- `src/components/pnl/ui.tsx:182` 1 giờ OT (TB account): công
- `src/lib/logicRegistry.ts:194` Chi phí giờ thêm = giờ × (rate host + rate trợ TB theo giờ của kênh); không gồm phòng, Ads, hoa hồng
- `src/lib/roster/monthRules.ts:181` Thấp hơn TB …%
- `src/lib/roster/rulesGrid.ts:177` TB 3 tháng

### ĐK
- `src/components/LiveCalendar.tsx:1275` chờ ĐK
- `src/components/roster/QuickAssign.tsx:228` đã ĐK
- `src/components/roster/panels.tsx:159` ĐK

### camp
- `src/components/LaneMixCard.tsx:108` h · cao điểm + camp
- `src/components/LaneMixCard.tsx:136` trợ trong nhóm · cao điểm + camp
- `src/components/PlanGroupTargets.tsx:52` Nhập target từng nhóm thì ca của nhóm đó chia đúng số này; nhóm bỏ trống chia phần còn lại của Target tháng theo % cố định (D-Day 21% · Mid-
- `src/components/RuleComplianceCard.tsx:103` PFM host · camp/cao điểm so với thường
- `src/components/roster/PersonRulesGrid.tsx:609` B.Thy 60h /tháng (6-7-CN, camp)
- `src/lib/logicRegistry.ts:70` Trainer đặt ở Điều Phối → Luật đặt giờ từng người (thay phần chữ trong ngoặc ở sheet TỶ LỆ LỊCH: 6-7-CN, camp, daily, JK, crocs, ca đêm). Ca
- `src/lib/logicRegistry.ts:138` KHÔNG xếp theo GMV/giờ host: đo 13/10 trên 1.197 ca, host chỉ chênh ~±5% sau khi trừ kênh/khung giờ/camp; thành tích không lặp lại tháng sau
- `src/lib/logicRegistry.ts:179` So kỳ trước CÙNG LOẠI NGÀY (thường↔thường, camp↔cùng đợt, cùng vị trí)
- `src/lib/performance/channelHealth.ts:404` Kỳ này có … ngày Campaign, kỳ so … — tỷ lệ có thể lệch vì camp, đọc kèm.
- `src/lib/scheduling/engineParams.ts:243` Ngày Campaign có sàn target (ba dòng “Sàn target…” bên dưới) nên target được ĐẶT cao hơn dự báo — dùng chung ngưỡng ngày thường thì ca camp 

### plan
- `src/components/brand-workspace/report/ActionPlan.tsx:79` Lưu action plan thất bại
- `src/components/roster/MonthReviewPanel.tsx:85` Plan là giờ và tiền cast theo lịch đã xếp. Nghiệm thu là số thực tế (đã cộng OT, trừ ca kết thúc sớm).
- `src/components/roster/MonthReviewPanel.tsx:86` Tháng còn ca chưa diễn ra nên nghiệm thu thấp hơn plan.
- `src/components/roster/MonthReviewPanel.tsx:94` Giờ plan
- `src/lib/metricGlossary.ts:308` Thực đạt ÷ target các ca kế hoạch có ngày ≤ ngày cuối có số liệu (ca huỷ trước ngày dồn target sang ca sau, ca ngoài plan target = 0)
- `src/lib/roster/monthReview.ts:163` Làm ít hơn plan … (…%)
- `src/lib/roster/monthReview.ts:164` Làm nhiều hơn plan …
- `src/lib/roster/monthReviewExport.ts:20` GIỜ PLAN

### action
- `src/components/ForecastTrainingCard.tsx:283` ≤ 5% đạt được ở dự báo trong tháng từ khoảng ngày 15–18 và ở kết quả cuối tháng nếu làm đủ 3 mốc bù giờ (tab Action của Dashboard).
- `src/components/brand-workspace/report/ActionPlan.tsx:79` Lưu action plan thất bại
- `src/components/control-room/ShiftBenchmarkBoard.tsx:24` Cần action
- `src/lib/logicRegistry.ts:213` Chia 4 vùng theo phân vị có trọng số của nhóm brand × sàn: kết thúc sớm / cần action / đúng target / có thể xin OT.
- `src/lib/logicRegistry.ts:216` Vùng: < P15 kết thúc sớm · P15–P40 cần action · P40–P75 đúng target · ≥ P75 có thể xin OT

### PFM
- `src/components/LaneMixCard.tsx:51` PFM host ca Campaign + cao điểm
- `src/components/LaneMixCard.tsx:52` PFM host ca thường
- `src/components/LaneMixCard.tsx:92` Giờ tính theo giờ ca đã diễn ra. Campaign = D-Day, Mid-Month, Pay Day. Cao điểm = khung giờ có GMV/giờ cao so với trung vị cùng kênh (tính t
- `src/components/RuleComplianceCard.tsx:72` Đo trên lịch thực tế của tháng, gồm cả ca Trainer xếp tay. Giờ tính theo giờ ca; ca chưa có rate hoặc giới tính không vào mẫu số. Khung cao 
- `src/components/RuleComplianceCard.tsx:103` PFM host · camp/cao điểm so với thường
- `src/lib/logicRegistry.ts:66` Ca Campaign hoặc cao điểm: ưu tiên host có PFM tháng trước cao
- `src/lib/logicRegistry.ts:71` Làn gợi ý từ rate và PFM ở thẻ Cơ cấu giờ & làn host. Chỉ chạy khi điểm thưởng làn > 0.
- `src/lib/logicRegistry.ts:74` PFM tính trên tháng trước, co về 1,00 khi ít ca
- `src/lib/logicRegistry.ts:74` PFM = GMV/giờ của host ÷ trung vị cùng kênh × khung giờ.
- `src/lib/logicRegistry.ts:121` Hiệu suất: ca đáng đếm, PFM, GMV/giờ
- `src/lib/roster/lanes.ts:80` rate cao hơn trần cast Daily, PFM cao
- `src/lib/roster/lanes.ts:80` rate cao hơn trần cast Daily, PFM chưa nổi bật
- `src/lib/roster/lanes.ts:81` rate thấp, PFM cao
- `src/lib/scheduling/engineParams.ts:272` Ca rơi vào ngày D-Day/Mid-Month/Pay Day hoặc khung giờ có GMV/giờ cao: trọng số Performance của host = trọng số theo mục tiêu + X. Performan

### OP / OPS / ops / OPs (4 kiểu viết)
- `src/App.tsx:1370` Đã gửi — chờ người kia đồng ý, rồi trainer/OPs duyệt. Lịch chưa đổi.
- `src/App.tsx:1372` Đã đồng ý — chờ trainer/OPs duyệt.
- `src/components/FileHandover.tsx:248` OPS đã chốt
- `src/components/ForecastTrainingCard.tsx:197` Chưa có dòng nào. Sổ tự ghi khi ceo/ops/admin mở Dashboard tháng này (mỗi kênh một dòng/ngày) và khi Chốt Kế Hoạch Tháng (dự báo lúc lập).
- `src/components/GlossaryDialog.tsx:19` Talent đăng ký rảnh, ops chốt Host + Trợ live cho từng ca
- `src/components/GlossaryDialog.tsx:30` Chưa bấm thì OP sẽ nhắn/gọi nhắc trước giờ ca.
- `src/components/GlossaryDialog.tsx:31` OP nhận thông báo để thay người; ca chưa đổi gì cho tới khi OP xử lý.
- `src/components/GlossaryDialog.tsx:44` Hết ca, trợ live (ca không có trợ thì OPS) mở ca → Giao ca. Cả hai sàn cùng một cách: tải lên file số liệu tải từ sàn (TikTok: Creator-Live-
- `src/components/GlossaryDialog.tsx:46` … tháng: số ops đặt để chia xuống ca. …: số brand giao cho cả shop, chỉ để Report so. Tổng target: cộng target từng ca — Dashboard dùng số n
- `src/components/HostChangeReports.tsx:122` Trợ live (hoặc OPS khi ca không có trợ) tải số liệu lên khi host xuống.
- `src/components/MonthPlan.tsx:1349` Ca đã live nhưng không thuộc kế hoạch (target 0) — … vẫn cộng vào thực đạt nên run-rate cao hơn thực. Ca tăng cường: OP mở thêm sau chốt, ta
- `src/components/MonthPlan.tsx:1524` Chỉ ceo/admin. Lấy mọi ca đang có trên lịch (kể cả ca OP thêm và ca đã qua), bỏ ca huỷ, chia lại target tháng, có nhật ký
- `src/components/MonthPlan.tsx:1555` Mọi ca của kênh trong tháng (ca trong kế hoạch + ca OP thêm ngoài kế hoạch, kể cả ngày đã qua); ca huỷ về target 0; giờ ca không đổi. Ca OP 
- `src/components/MyTalentProfile.tsx:194` ops chưa nhập
- `src/components/MyTalentProfile.tsx:207` ops chưa nhập rate
- `src/components/MyTalentProfile.tsx:216` Rate của bạn ops chưa nhập nên chưa tính được lương — nhờ ops nhập ở Talent Pool.
- `src/components/MyTalentProfile.tsx:352` thấy sai giờ thì báo OP
- `src/components/RosterBoard.tsx:702` Đã gắn No Asst — ca này chủ ý không có trợ live (OPS giao ca)
- `src/components/SessionRoomCase.tsx:338` do OPS nhập (thay số tự tính).
- `src/components/SessionRoomCase.tsx:415` Chưa có ca sau trên lịch — nhờ OPS thêm ca rồi quay lại.
- `src/components/SessionWindow.tsx:711` — chờ ops xác nhận người thay, và nhớ theo dõi chuông.
- `src/components/SessionWindow.tsx:720` — ops sẽ tìm người thay hoặc huỷ ca, và bạn nhận thông báo khi có kết quả. Báo càng sớm càng dễ thay.
- `src/components/TalentShiftSignup.tsx:103` ✓ Bạn đã đăng ký · chờ ops chọn
- `src/components/TalentShiftSignup.tsx:240` Tài khoản của bạn chưa được gán hồ sơ host/trợ live — nhờ OP gán trước khi tự đăng ký ca.
- `src/components/TalentShiftSignup.tsx:249` Hiện chưa có ca nào cần người. OP mở ca tháng sau khi chốt kế hoạch tháng — bạn sẽ nhận thông báo.
- `src/components/UserRoleSettings.tsx:528` Ca của mình, lịch cả agency, đăng ký ca và hồ sơ cá nhân (giao ca do OP làm trên máy phòng live).
- `src/components/brand-workspace/BrandAffiliateTable.tsx:933` để đưa bản kế hoạch ops đang lập vào, hoặc
- `src/components/brand-workspace/MonthlyReportTabs.tsx:1776` Chỉ ops thấy (không vào bản gửi brand):
- `src/components/brand-workspace/MonthlyReportTabs.tsx:1862` Chỉ ops thấy: target, khung campaign và lịch tháng nhập ở
- `src/components/brand-workspace/ShopeeMonthlyReportTabs.tsx:691` Chỉ ops thấy ·
- `src/components/brand-workspace/ShopeeMonthlyReportTabs.tsx:731` Chỉ ops thấy:
- `src/components/brand-workspace/ShopeeMonthlyReportTabs.tsx:828` Chỉ ops thấy · Chưa có file overview (overview-v2…csv) của tháng — phễu Product Impressions → Clicks → ATC → Orders và nguồn traffic sẽ hiện
- `src/components/brand-workspace/report/AdsPlanPanel.tsx:151` Số Ads theo ngày lấy từ bảng Ads theo ngày của brand (Target và thực tế Live, Product, Creator do ops dán từ sheet)…. ROAS Live = LIVE GMV Y
- `src/components/brand-workspace/report/NextMonthPanels.tsx:343` Refund rate = Refunds ÷ Total GMV (file Shop Analytics). Tạm tính = từ file; Chốt = tỷ lệ ops nhập sau khi sàn chốt (cuối tháng + 15 ngày).
- `src/components/brand-workspace/report/NextMonthPanels.tsx:384` NMV của tháng chưa chốt luôn là ước tính (LIVE GMV × (1 − Refund rate)); khi ops nhập tỷ lệ chốt, tháng đó chuyển sang số thật và các tháng 
- `src/components/control-room/ShiftBenchmarkBoard.tsx:370` GMV để doanh thu agency của ca = công host + trợ đã xếp + chi phí công ty (ước) (dự kiến theo giờ lịch). Mức tham chiếu — OP đối chiếu Dashb
- `src/components/dashboard/period/bridgeParts.tsx:15` OP (Sổ Ca)
- `src/components/roster/ShiftPanel.tsx:170` Ca không có trợ live thì OPS giao ca. Gắn thẻ này để ca được công bố mà không bị tính là thiếu trợ.
- `src/components/shiftSwap/ShiftSwapPanel.tsx:27` — họ đã đồng ý, chờ trainer/OPs duyệt.
- `src/components/shiftSwap/SwapInbox.tsx:54` Bạn đồng ý rồi trainer/OPs duyệt mới đổi — lịch chưa đổi.
- `src/components/shiftSwap/SwapInbox.tsx:71` họ đã đồng ý, chờ trainer/OPs duyệt
- `src/components/shiftSwap/SwapSummary.tsx:56` đồng ý rồi trainer/OPs duyệt. Cả hai được báo ở mỗi bước.
- `src/components/talent/CalendarFeedCard.tsx:61` Thêm một lần: ca tự hiện trong lịch điện thoại, tự nhắc trước giờ live 1 tiếng, OP đổi giờ thì lịch tự đổi.
- `src/components/talent/TalentToday.tsx:123` Tài khoản này chưa gắn với hồ sơ host/trợ live nào — nhờ OP gắn ở Phân Quyền & Role để thấy ca của bạn.
- `src/components/talent/TalentToday.tsx:149` . Một người chỉ đứng được một ca — bấm để xem, mở ca → "Không đi được ca này" để OP đổi người.
- `src/components/talent/TalentToday.tsx:228` chưa có phòng — hỏi OP
- `src/lib/db/shiftRegistrations.ts:118` Ca này đã chốt người hoặc đã huỷ — không huỷ đăng ký được nữa. Không đi được thì báo ops ở Cửa sổ Ca Live.
- `src/lib/handover.ts:30` Ca không có trợ — OPS giao ca
- `src/lib/logicRegistry.ts:193` Chia lại theo lịch hiện có: ca đã qua có chia lại, ca huỷ về 0, ca OP thêm tính ngay
- `src/lib/logicRegistry.ts:205` Ca OP đặt tay (không có dự báo) không tham gia hiệu chỉnh
- `src/lib/logicRegistry.ts:217` User chốt 01/11: rủi ro lộ dữ liệu. OP tự đọc dashboard sàn rồi đối chiếu thang.
- `src/lib/platforms/profiles.ts:205` Trong ca, ops so bằng mắt với dashboard TikTok: Views thấp → tăng traffic (Ads, nội dung mở phiên); LIVE CTR/CVR thấp → tối ưu ưu đãi/kịch b
- `src/lib/platforms/profiles.ts:250` Trong ca, ops so bằng mắt với dashboard Shopee Creator Center: Viewers thấp → tăng traffic; ATC thấp → xu/voucher live, flash deal giờ vàng.
- `src/lib/report/actionPlan.ts:220` ops chấm
- `src/lib/report/reportEngines.ts:86` Số liệu vận hành tính từ các ca có số liệu trong tháng (Dữ Liệu Gốc chỉ dự phòng) và được CHỐT tại một thời điểm — mở report không tính lại;
- `src/lib/scheduling/engineParams.ts:242` Ca bị kỳ vọng quá sức so với lịch sử — ops nên xem lại target hoặc thêm giờ.
- `src/lib/scheduling/rebase.ts:111` ca OP thêm, đã qua
- `src/lib/scheduling/rebase.ts:111` ca OP thêm
- `src/lib/scheduling/suggestEngine.ts:1007` ops đặt tay
- `src/lib/todoList.ts:188` Ca nạp bù hoặc ca OP mở ngoài kế hoạch nên chưa có target. Ở Kế Hoạch Tháng bấm "Chia lại theo lịch hiện có…" để đưa vào và chia target.
- `src/lib/todoList.ts:296` Ca có diễn ra: mở ca → Giao ca (tải lên file số liệu của sàn: TikTok Creator-Live-Performance, Shopee Live List; trợ live giao, ca không trợ

### engine
- `src/components/AiTrainingHub.tsx:17` Engine & tham số
- `src/components/AiTrainingHub.tsx:17` Engine học gì + vặn tham số
- `src/components/AiTrainingHub.tsx:27` Chỉ Admin thấy. Prompt AI đổi có hiệu lực ở lần gọi AI kế tiếp; tham số engine có hiệu lực sau khi bấm Lưu.
- `src/components/AllocationTrainingCard.tsx:63` Engine chia target thế nào
- `src/components/AllocationTrainingCard.tsx:74` tháng, ≥ 15 ca có số liệu) — Kế Hoạch Tháng đang dùng cách cũ hoặc dự báo engine.
- `src/components/EngineTrainingPanel.tsx:111` Engine Kế Hoạch Tháng
- `src/components/EngineTrainingPanel.tsx:114` Engine học từ ca đã đối soát rồi xếp ca theo tham số.
- `src/components/EngineTrainingPanel.tsx:116` "Huấn luyện" = xem engine học được gì theo brand, vặn tham số, thấy kết quả đổi ngay, rồi lưu. Kết quả lặp lại được và giải thích được — cần
- `src/components/EngineTrainingPanel.tsx:131` Engine đã học
- `src/components/EngineTrainingPanel.tsx:139` Engine đã học gì
- `src/components/EngineTrainingPanel.tsx:159` Ca đã đối soát, có … > 0 và có giờ — ca … 0 không dạy được engine
- `src/components/EngineTrainingPanel.tsx:207` Brand chưa có kế hoạch tháng nào đã chốt → chưa có gì để so. Sau tháng đầu tiên chốt kế hoạch và đối soát, engine tự chỉnh
- `src/components/EngineTrainingPanel.tsx:215` · chưa ca nào có dự báo engine để so
- `src/components/ForecastTrainingCard.tsx:110` tháng — engine v3
- `src/components/ForecastTrainingCard.tsx:119` Engine dự báo thế nào
- `src/components/ForecastTrainingCard.tsx:134` engine đang nghĩ gì
- `src/components/ForecastTrainingCard.tsx:136` Chưa đủ lịch sử (cần ≥ 15 ca có số liệu) — Kế Hoạch Tháng dùng engine cũ, Dashboard dùng
- `src/components/MonthPlan.tsx:784` Nhập giờ cam kết tháng này (ô bên phải — mặc định lấy từ hợp đồng ở CRM) để engine biết phải xếp bao nhiêu giờ — hoặc nhập … rồi bấm Xếp the
- `src/components/MonthPlan.tsx:1335` Engine target v3: giờ × loại ngày × khung giờ × vị trí ngày, mức = trung bình nhân 28 ngày gần nhất và 3 tháng gần nhất. Lúc lập kế hoạch mọ
- `src/components/MonthPlan.tsx:1427` Ca main campaign live qua 0h: gõ giờ rạng sáng (vd 01:00) — engine hiểu là hôm sau và gợi ý được ca vắt qua 0h
- `src/components/MonthPlan.tsx:1570` (tuỳ chọn — tham số engine tự được ghi kèm)
- `src/components/MonthPlan.tsx:1665` dự báo engine
- `src/components/MonthPlan.tsx:1748` chưa có ca đối soát nào — engine không có lịch sử riêng để học
- `src/components/MonthPlan.tsx:1834` ca tăng cường đang chờ target (engine chưa có dự báo cho ca này)
- `src/components/MonthPlan.tsx:1962` — engine coi là hơi kém hơn khung đã live nhiều.
- `src/components/PlanGroupTargets.tsx:56` Điền số engine đang chia để sửa tay
- `src/components/monthplan/PlanMonthGrid.tsx:154` Cấm live ngày này (engine bỏ qua)
- `src/components/monthplan/PlanMonthGrid.tsx:245` target tạm … (target/giờ của kế hoạch × giờ ca, engine chưa tính)
- `src/hooks/useWorkspaceData.ts:584` Không tải được tham số engine (dùng mặc định): …
- `src/lib/performance/handlingPlan.ts:160` Ca mở trong lịch × dự báo từng ca (engine target v3: hình dạng tháng × mức đã cập nhật bằng số trong tháng; kênh chưa đủ lịch sử: GMV/giờ 28
- `src/lib/scheduling/engineParams.ts:244` Khi dự báo thiếu target, engine chạy tiếp tới X× giờ cam kết để tìm mốc đủ.
- `src/lib/scheduling/engineParams.ts:248` Dưới mức này chỉ dùng cách cũ (hoặc chia theo dự báo engine nếu cách cũ cũng chưa đủ).
- `src/lib/scheduling/engineParams.ts:252` Engine tự học T7–CN bán mỗi giờ hơn/kém T2–T6 bao nhiêu trên chính kênh đó (so cùng tháng, cùng khung giờ) rồi nhân vào target ca Daily cuối
- `src/lib/scheduling/engineParams.ts:267` Ở 3 mốc (sau đợt D-Day, sau Mid-Month, ngày 20) engine tính số giờ cần thêm cho phần tháng còn lại để dự báo đạt target, kẹp ở +X. Mô phỏng 
- `src/lib/scheduling/suggestEngine.ts:726` MỨC thì không mượn được — đang dùng …/giờ …. Toàn bộ số tiền dưới đây tỷ lệ thuận với con số đó: nó là GIẢ ĐỊNH của bạn, không phải dự báo e
- `src/lib/scheduling/suggestEngine.ts:970` Chưa có giờ cam kết tháng này — nhập ở ô Giờ cam kết của Kế Hoạch Tháng (mặc định lấy từ hợp đồng ở CRM) để engine biết phải xếp bao nhiêu g
- `src/lib/todoList.ts:193` Kế hoạch tháng chưa có target nên DB chưa tính được target tạm. Mở Kế Hoạch Tháng của kênh này: engine điền target đề xuất (không cộng vào t

### v2 / v3 / cách cũ
- `src/components/AllocationTrainingCard.tsx:64` Target ca = Target tháng × (giờ ca × hệ số loại ngày × hệ số khung giờ bắt đầu × hệ số vị trí ngày trong đợt) ÷ tổng. Ba nhóm hệ số học đồng
- `src/components/AllocationTrainingCard.tsx:74` Chưa đủ lịch sử cho mô hình v2 (cần ≥
- `src/components/AllocationTrainingCard.tsx:74` tháng, ≥ 15 ca có số liệu) — Kế Hoạch Tháng đang dùng cách cũ hoặc dự báo engine.
- `src/components/AllocationTrainingCard.tsx:163` v2 riêng
- `src/components/AllocationTrainingCard.tsx:163` v2 trộn
- `src/components/ForecastTrainingCard.tsx:110` tháng — engine v3
- `src/components/ForecastTrainingCard.tsx:229` Chấm mô hình lúc lập: v3 (đang dùng) và bộ xếp ca
- `src/components/MonthPlan.tsx:704` trộn …% mô hình v2 + …% cách cũ
- `src/components/MonthPlan.tsx:704` mô hình v2
- `src/components/MonthPlan.tsx:704` cách cũ — chưa đủ lịch sử cho v2
- `src/components/MonthPlan.tsx:1335` Engine target v3: giờ × loại ngày × khung giờ × vị trí ngày, mức = trung bình nhân 28 ngày gần nhất và 3 tháng gần nhất. Lúc lập kế hoạch mọ
- `src/components/MonthPlan.tsx:1665` mô hình v2 (trộn với cách cũ)
- `src/components/brand-workspace/BrandDataRaw.tsx:52` Export "overview-v2…csv" từ Shopee Seller Centre (Dữ liệu Live → Tổng quan, chọn đúng một tháng) — Sales, Viewers, ATC, Product Impressions/
- `src/components/brand-workspace/ShopeeMonthlyReportTabs.tsx:828` Chỉ ops thấy · Chưa có file overview (overview-v2…csv) của tháng — phễu Product Impressions → Clicks → ATC → Orders và nguồn traffic sẽ hiện
- `src/lib/logicRegistry.ts:94` Target ca = mô hình v2 (loại ngày × khung giờ × vị trí ngày) trộn với cách cũ; ngày Campaign có sàn target.
- `src/lib/logicRegistry.ts:96` Tỷ trọng mô hình v2 và độ co về 1 khi ít dữ liệu.
- `src/lib/logicRegistry.ts:181` Bảng chấm mô hình dự báo: v3 vs bộ xếp ca. App KHÔNG tự đổi mô hình
- `src/lib/performance/allocationModel.ts:354` Chưa đủ tháng để thử (…/…) — dùng v2
- `src/lib/performance/allocationModel.ts:355` Hồ sơ chỉ thắng v2 …/… tháng thử — dùng v2
- `src/lib/performance/allocationModel.ts:356` Chỉ hơn v2 … điểm % (cần ≥ …)
- `src/lib/performance/allocationModel.ts:357` Thắng v2 …/… tháng, sai số …% so với …%
- `src/lib/performance/allocationModel.ts:390` Chưa đủ lịch sử để lập hồ sơ — dùng v2
- `src/lib/performance/allocationModel.ts:495` Cách cũ (loại ngày + khung Daily + vị trí ngày)
- `src/lib/performance/allocationModel.ts:496` Mô hình v2 riêng
- `src/lib/performance/allocationModel.ts:497` v2 trộn với cách cũ (mặc định)
- `src/lib/performance/handlingPlan.ts:160` Ca mở trong lịch × dự báo từng ca (engine target v3: hình dạng tháng × mức đã cập nhật bằng số trong tháng; kênh chưa đủ lịch sử: GMV/giờ 28
- `src/lib/scheduling/engineParams.ts:234` Mỗi kênh tự học khung bắt đầu nào bán mỗi giờ hơn/kém các ca khác TRONG CÙNG NGÀY (tách ngày thường / ngày Campaign, ưu tiên dữ liệu gần), r
- `src/lib/scheduling/engineParams.ts:246` Chia target ca: tỷ trọng mô hình v2
- `src/lib/scheduling/engineParams.ts:246` Target ca = v2 × X + cách cũ × (1−X). 0.5 là mức backtest cho sai số thấp nhất và ổn định nhất qua các brand; 1 = chỉ v2; 0 = chỉ cách cũ. B
- `src/lib/scheduling/engineParams.ts:248` Chia target ca: tháng lịch sử tối thiểu cho v2
- `src/lib/scheduling/engineParams.ts:248` Dưới mức này chỉ dùng cách cũ (hoặc chia theo dự báo engine nếu cách cũ cũng chưa đủ).
- `src/lib/scheduling/engineParams.ts:259` Hồ sơ: phải hơn v2 bao nhiêu
- `src/lib/scheduling/engineParams.ts:259` Hồ sơ phải hơn v2 chừng này (0,02 = 2 điểm %).
- `src/lib/scheduling/engineParams.ts:260` Kênh chưa đủ tháng thử thì dùng v2.

### backtest
- `src/components/AllocationTrainingCard.tsx:137` Backtest: dùng tháng trước đoán tháng sau
- `src/components/AllocationTrainingCard.tsx:139` Chưa đủ dữ liệu để backtest (cần một tháng có ≥ 15 ca và ≥
- `src/components/AllocationTrainingCard.tsx:171` (mô hình + trộn + backtest cùng một file; thêm hệ số mới = thêm cột trong
- `src/components/ForecastTrainingCard.tsx:154` Backtest: chỉ dùng dữ liệu trước mỗi tháng
- `src/components/ForecastTrainingCard.tsx:182` cuối tháng − 1 (xanh: trong ±5% với cột ngày, ±10% với lúc lập). ⚠ = rơi ngoài dải ~80%. Backtest dùng lịch đã live làm lịch kế hoạch nên lạ
- `src/lib/logicRegistry.ts:129` Đo backtest 13/10, 29/09 (slotInsights, candidates)
- `src/lib/logicRegistry.ts:178` Backtest 13 kênh-tháng: bao ~80% ở các mốc ngày 8/15/22. Đổi hệ số = chạy lại backtest.
- `src/lib/scheduling/engineParams.ts:234` Mỗi kênh tự học khung bắt đầu nào bán mỗi giờ hơn/kém các ca khác TRONG CÙNG NGÀY (tách ngày thường / ngày Campaign, ưu tiên dữ liệu gần), r
- `src/lib/scheduling/engineParams.ts:246` Target ca = v2 × X + cách cũ × (1−X). 0.5 là mức backtest cho sai số thấp nhất và ổn định nhất qua các brand; 1 = chỉ v2; 0 = chỉ cách cũ. B
- `src/lib/scheduling/engineParams.ts:247` Hệ số loại ngày/khung giờ/vị trí ngày bị kéo về 1 như có thêm X ca ảo. Brand ít ca hoặc nhiễu thì tăng; backtest CROCS gần như không nhạy tr
- `src/lib/scheduling/engineParams.ts:250` Ngày 1 của Mid-Month/Pay Day mạnh hơn ngày 3 (CROCS ~1,3× so với ~0,8×). Brand có mẫu hình khác thì hệ số tự học theo brand; tắt nếu thấy bả
- `src/lib/scheduling/engineParams.ts:252` Engine tự học T7–CN bán mỗi giờ hơn/kém T2–T6 bao nhiêu trên chính kênh đó (so cùng tháng, cùng khung giờ) rồi nhân vào target ca Daily cuối
- `src/lib/scheduling/engineParams.ts:257` 0 = tắt · 1 = tự chọn từng kênh theo backtest · 2 = ép dùng.
- `src/lib/scheduling/engineParams.ts:261` Mức GMV tháng tới = trung bình nhân của (mức N ngày gần nhất) và (mức 3 tháng gần nhất), mỗi mức đã chia theo hình dạng tháng (loại ngày, kh
- `src/lib/scheduling/engineParams.ts:262` Số đã có của tháng được tin bao nhiêu so với mức lúc lập. 0 = tin hẳn số đã có; 0.1 là mức backtest tốt nhất (sai số tổng tháng CROCS+VERA n
- `src/lib/scheduling/engineParams.ts:263` Nửa dải ±X × dự báo cho kênh có ≥ 3 tháng, mỗi tháng ≥ 40 ca. Backtest walk-forward: 80% tháng lệch ≤ 22%. Trong tháng dải thu lại theo phần
- `src/lib/scheduling/engineParams.ts:266` Khi ≥ 2 tháng gần nhất dự báo lúc lập lệch cùng chiều và trung bình > 5%, nhân dự báo với hệ số bù nửa phần lệch. Mặc định tắt: 3 tháng dữ l

### phân vị / p90
- `src/components/ForecastTrainingCard.tsx:144` · giờ/ngày p90 đã thấy:
- `src/components/MonthPlan.tsx:743` Vượt phân vị 90 số giờ/ngày của chính kênh này trong lịch sử.
- `src/components/MonthPlan.tsx:1818` Một ca chỉ ~20 đơn nên riêng may rủi đã lệch ±16%. Khoảng = p10–p90 thực tế ÷ kỳ vọng ca của kênh 3 tháng gần nhất.
- `src/components/roster/MonthPlanPanel.tsx:159` Đo giờ live thật T8–T10: tối thiểu ≈ phân vị 25, tối đa ≈ phân vị 90 của người có ca.
- `src/lib/logicRegistry.ts:213` Chia 4 vùng theo phân vị có trọng số của nhóm brand × sàn: kết thúc sớm / cần action / đúng target / có thể xin OT.
- `src/lib/logicRegistry.ts:216` Vùng: < P15 kết thúc sớm · P15–P40 cần action · P40–P75 đúng target · ≥ P75 có thể xin OT
- `src/lib/scheduling/engineParams.ts:209` GMV/giờ vượt phân vị này bị cắt xuống — 1 ca đột biến không làm lệch cả ô. 0.95 = p95.
- `src/lib/scheduling/engineParams.ts:265` Ngày có tổng giờ live vượt p90 giờ/ngày cùng loại ngày trong lịch sử: phần giờ vượt chỉ tính X lần GMV/giờ (chưa có bằng chứng thêm giờ ra t

### trung vị
- `src/components/LaneMixCard.tsx:92` Giờ tính theo giờ ca đã diễn ra. Campaign = D-Day, Mid-Month, Pay Day. Cao điểm = khung giờ có GMV/giờ cao so với trung vị cùng kênh (tính t
- `src/components/Leaderboard.tsx:43` ……% so trung vị
- `src/components/Leaderboard.tsx:616` : GMV/giờ so với trung vị cùng account, cùng khung giờ trong tháng; ca Campaign quy về mức Daily để người được xếp nhiều ngày sale không tự 
- `src/components/Leaderboard.tsx:654` GMV/giờ so với trung vị cùng khung giờ của account trong tháng, ca Campaign quy về mức Daily (1,00 = bằng trung vị)
- `src/components/TeamReview.tsx:627` So trung vị ca cùng kênh, cùng khung giờ, đã gỡ ngày Campaign. Kém nhất trước, tốt nhất sau.
- `src/components/brand-workspace/report/HostPage.tsx:109` Trung vị … mỗi phiên
- `src/components/brand-workspace/report/HostPage.tsx:266` Trung vị
- `src/components/brand-workspace/report/HostPage.tsx:345` Bỏ phiên dưới 6 phút. Vạch dọc = trung vị.
- `src/components/brand-workspace/report/ProductsPage.tsx:311` …Kích thước điểm = … · màu = thay đổi hạng so với tháng … · đường nét đứt = trung vị Top ….
- `src/components/brand-workspace/report/ShopeeShopPages.tsx:271` … ngày (…) mỗi ngày trên 3 lần trung vị, cộng lại …, bằng … doanh số tháng và chỉ có … đơn. Doanh số cả shop nhảy theo vài đơn giá trị cao, 
- `src/components/brand-workspace/report/Visuals.tsx:218` Kích thước điểm = GMV · màu = thay đổi hạng so với tháng trước · đường nét đứt = trung vị
- `src/components/brand-workspace/report/Visuals.tsx:353` Mỗi điểm là một host có từ … phiên trở lên · kích thước = số phiên · màu theo … so với trung vị các host · đường nét đứt = trung vị
- `src/components/brand-workspace/report/Visuals.tsx:371` cao hơn trung vị
- `src/lib/logicRegistry.ts:66` Campaign = D-Day / Mid-Month / Pay Day. Cao điểm = khung giờ có GMV/giờ cao hơn trung vị kênh.
- `src/lib/logicRegistry.ts:74` PFM = GMV/giờ của host ÷ trung vị cùng kênh × khung giờ.
- `src/lib/logicRegistry.ts:168` Số đối soát về trễ (trung vị 3 ngày); cắt theo ngày cuối có số bất kỳ làm run-rate tụt giả.
- `src/lib/logicRegistry.ts:294` Host hiệu suất: GMV/giờ ÷ trung vị account × tháng × khung giờ, co về 1,00
- `src/lib/report/sectionInsights.ts:298` Cân nhắc thêm phiên cho … — cao hơn trung bình … nhưng tháng này live ít giờ hơn trung vị nhóm.
- `src/lib/report/sectionInsights.ts:501` … có Product CTR cao (…) nhưng CTOR thấp ( …, trung vị top …: …).
- `src/lib/scheduling/engineParams.ts:282` Khung giờ cao điểm: GMV/giờ ≥ X × trung vị kênh

### dải
- `src/components/ForecastTrainingCard.tsx:104` Rơi trong dải ~80%
- `src/components/ForecastTrainingCard.tsx:144` Dải ~80% lúc lập:
- `src/components/ForecastTrainingCard.tsx:182` cuối tháng − 1 (xanh: trong ±5% với cột ngày, ±10% với lúc lập). ⚠ = rơi ngoài dải ~80%. Backtest dùng lịch đã live làm lịch kế hoạch nên lạ
- `src/components/ForecastTrainingCard.tsx:282` của brand tự lên xuống 5–30% mỗi tháng (Ads, voucher, hàng). Chỉ số đáng giữ là lệch hệ thống và dải 80%.
- `src/components/ForecastTrainingCard.tsx:284` Ca đơn lẻ không bao giờ ≤ 5% (sàn ~18% kể cả khi biết trước) — đánh giá ca bằng dải, không bằng 100%.
- `src/components/MonthPlan.tsx:1335` Engine target v3: giờ × loại ngày × khung giờ × vị trí ngày, mức = trung bình nhân 28 ngày gần nhất và 3 tháng gần nhất. Lúc lập kế hoạch mọ
- `src/components/MonthPlan.tsx:1338` dải
- `src/components/MonthPlan.tsx:1585` (dải
- `src/components/SessionLedger.tsx:591` nằm trong dải tổng ở trên, cũng không nằm trong Report Tháng / Review Đội Live / P&amp;L, và brand không thấy chúng. Bấm vào ca để xem số cũ
- `src/components/TeamReview.tsx:146` Dải dưới
- `src/components/TeamReview.tsx:147` Dải trên
- `src/components/TeamReview.tsx:148` trong dải
- `src/components/TeamReview.tsx:323` Không phải xếp hạng. Có chip khi: chỉ số 3 tháng ở một kênh có dải 80% nằm hẳn dưới/trên 1,0 (≥
- `src/components/TeamReview.tsx:393` …: rõ … mức kênh 3 tháng — <b>…</b> (dải …–…, … ca); … 1 ở …/… tháng đủ ca.
- `src/components/TeamReview.tsx:559` ca. Một tháng lên xuống chủ yếu là may rủi — nhìn xu hướng và dải 3 tháng.
- `src/components/brand-workspace/BrandAffiliateTable.tsx:493` Chưa có batch "Live Analysis" nào phủ dải tháng này trong Dữ Liệu Gốc. Export ở Seller Center với chế độ xem creator affiliate rồi import và
- `src/components/brand-workspace/BrandAffiliateTable.tsx:686` Xuất đúng dải tháng đang xem ra Excel
- `src/components/brand-workspace/BrandAffiliateTable.tsx:979` Chưa có dữ liệu affiliate nào được chốt cho dải tháng này.
- `src/components/brand-workspace/BrandAffiliateTable.tsx:986` Chưa có phiên affiliate nào đã live trong dải tháng này.
- `src/components/brand-workspace/ReconciliationPanel.tsx:726` Đọc dải này thế nào
- `src/lib/logicRegistry.ts:106` Mức gần đây × hình dạng tháng; trong tháng kéo về số đã có; dải 80% theo lịch sử kênh.
- `src/lib/logicRegistry.ts:109` Dải 80% lúc lập (kênh đủ / ít lịch sử).
- `src/lib/logicRegistry.ts:178` Dự báo = đã có + giờ ca còn lại × GMV/giờ 28 ngày; dải tin cậy theo phần tháng còn lại
- `src/lib/logicRegistry.ts:178` Hệ số dải
- `src/lib/scheduling/engineParams.ts:245` Sửa ca trong nháp là target chia lại tự động; dự báo cả lưới hụt quá ngưỡng này thì hiện dải cảnh báo kèm số giờ cần bù và nút bù giờ. 0.03 
- `src/lib/scheduling/engineParams.ts:263` Dải 80% lúc lập — kênh đủ lịch sử
- `src/lib/scheduling/engineParams.ts:263` Nửa dải ±X × dự báo cho kênh có ≥ 3 tháng, mỗi tháng ≥ 40 ca. Backtest walk-forward: 80% tháng lệch ≤ 22%. Trong tháng dải thu lại theo phần
- `src/lib/scheduling/engineParams.ts:264` Dải 80% lúc lập — kênh ít lịch sử
- `src/lib/scheduling/engineParams.ts:264` Như trên cho kênh còn lại (JOCKEY, Franklin, FUJIWA…). Đo 06/11: chỉ 3/8 tháng nằm trong ±30%, sai số thật ở mức 80% là 45–49% ⇒ 0.45 (trước
