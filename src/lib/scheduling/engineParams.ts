// Tham số của engine Kế Hoạch Tháng (gợi ý lịch + hiệu chỉnh + lớp host). Engine không phải LLM —
// không có prompt để sửa; "huấn luyện" nghĩa là vặn các hằng số này và xem engine học được gì.
// Mọi hằng số ở đây có mặc định trong code; DB (`engine_params`, 0095) chỉ giữ phần admin đã đổi,
// thiếu khoá nào dùng mặc định — không bao giờ vỡ vì thiếu dữ liệu.
//
// KHÔNG đưa BLOCK_HOURS (khối 2h) vào đây: khoá ô "thứ|khối" đã nằm trong hệ số hiệu chỉnh lưu cùng
// kế hoạch; đổi khối là số cũ vô nghĩa.

export interface EngineParams {
  // --- Học lịch sử ---
  recencyLambda: number; // trọng số ca cũ = e^(−λ·tháng)
  winsorizePct: number; // chặn GMV/giờ ở phân vị này (0.95 = p95)
  shrinkK: number; // số quan sát "ảo" kéo ô về trung bình brand
  minHistorySessions: number; // dưới mức này → "lịch sử mỏng"
  minHistoryMonths: number;
  minCampSessions: number; // ca tối thiểu để học hệ số Campaign
  campMultMin: number;
  campMultMax: number;
  campDefaultDday: number; // hệ số Campaign khi chưa học được
  campDefaultMidmonth: number;
  campDefaultPayday: number;
  minEventSessions: number; // ca tối thiểu để học hệ số lễ/sự kiện & khuyến mãi
  eventMultMin: number;
  eventMultMax: number;
  schemeMultMin: number;
  schemeMultMax: number;
  diminishingMinHours: number; // giờ quan sát tối thiểu để học lợi suất giảm dần ca thứ k
  diminishingMin: number;
  // --- Khuôn ngày camp ---
  campPatternEnabled: boolean; // lấp ngày Campaign đủ giờ/ngày lịch sử trước, bằng khối liên tục
  minCampDays: number; // số ngày Campaign tối thiểu để học giờ/ngày
  // --- Xếp lịch ---
  weekEvenCap: number; // tuần vượt X× TB thì phạt
  weekEvenPenalty: number;
  balancedWeekCap: number;
  balancedWeekPenalty: number;
  anchorMinDays: number; // cùng giờ bắt đầu đã có ≥ N ngày → thưởng đều đặn
  anchorBonus: number;
  frameByChannel: boolean; // khung giờ xếp ca theo hiệu suất riêng từng kênh (so cùng ngày, tự kiểm theo tháng) — lib/scheduling/frameEffects.ts
  frameShrinkK: number; // số ca ảo kéo hệ số khung về 1
  frameHalfLifeDays: number; // nửa đời trọng số ngày (ngày gần nặng hơn)
  balancedAnchorBonus: number;
  balancedMaxPerDay: number; // phương án cân bằng: tối đa ca/ngày Daily
  balancedSecondSlotPenalty: number;
  leanExtraHours: number; // phương án tiết kiệm: ca dài hơn mặc định bao nhiêu giờ
  leanNewDayPenalty: number;
  // --- Target ---
  highExpectationRatio: number; // target/ca > dự báo × X → cờ đỏ "kỳ vọng quá sức"
  // Ngày Campaign có sàn target (allocFloor*) nên target vốn ĐƯỢC đặt cao hơn dự báo — dùng chung ngưỡng ngày thường thì
  // gần như ca Campaign nào cũng bị cờ, cờ mất nghĩa (đo 15/11: VERA TikTok 32/32 ca Campaign bị cờ).
  highExpectationRatioCamp: number;
  hoursToHitMultiplier: number; // tìm giờ cần cho target tới X× cam kết
  targetGapWarnPct: number; // lưới nháp dự báo thiếu > X% target → dải cảnh báo + phương án bù giờ
  // --- Chia target ca (engine v2, lib/performance/allocationModel.ts) ---
  allocEnsembleShare: number; // tỷ trọng mô hình v2 khi trộn với cách cũ (0 = chỉ cách cũ, 1 = chỉ v2)
  allocRidge: number; // phạt ridge: hệ số co về 1 khi ít dữ liệu (đơn vị "ca ảo")
  allocMinMonths: number; // tháng lịch sử tối thiểu để dùng mô hình v2
  allocUseBand: boolean; // hệ số khung giờ bắt đầu
  allocUseCampPos: boolean; // hệ số vị trí ngày trong đợt Mid-Month/Pay Day
  allocUseDdayPos: boolean; // hệ số ngày D-2 / D-1 / ngày đôi trong đợt D-Day (dự báo, chia target, xếp ca)
  allocUseWeekend: boolean; // hệ số T7–CN của ngày Daily (tự học theo kênh, co mạnh về 1)
  allocWeekendRidge: number; // độ co riêng của hệ số T7–CN (đơn vị "ca ảo")
  // Sàn target ngày Campaign (15/11): target là CAM KẾT, không phải dự báo — ngày camp phải nhận target/giờ cao hơn ngày thường
  // ít nhất chừng này, kể cả khi lịch sử của kênh nói ngày camp không mạnh hơn. 0 = tắt, chia đúng theo lịch sử.
  allocFloorDday: number;
  allocFloorMidmonth: number;
  allocFloorPayday: number;
  // Hồ sơ account (01/12): chia target theo GMV/giờ thật của từng ngày trong đợt của CHÍNH kênh (lib/performance/allocationModel.ts).
  allocProfileMode: number; // 0 = tắt · 1 = tự chọn theo kênh bằng backtest walk-forward · 2 = ép dùng cho mọi kênh có đủ lịch sử
  allocProfileShrinkH: number; // giờ "ảo" kéo lớp ngày ít giờ về mức chung của loại ngày
  allocProfileMargin: number; // chế độ 1: hồ sơ phải hơn v2 ít nhất chừng này (tỷ lệ sai số ca, 0,02 = 2 điểm %)
  allocProfileMinFolds: number; // chế độ 1: số tháng thử tối thiểu
  // --- Dự báo GMV tháng (engine target v3, lib/performance/monthForecast.ts) ---
  fcRecentDays: number; // mức "gần đây" = GMV ÷ trọng số của N ngày cuối lịch sử
  fcCredibility: number; // trong tháng: số đã có kéo về mức lập kế hoạch bao nhiêu (0 = tin hẳn số đã có)
  fcBandBig: number; // nửa dải 80% lúc lập, kênh đủ lịch sử (tỷ lệ của dự báo)
  fcBandSmall: number; // nửa dải 80% lúc lập, kênh ít lịch sử
  fcOutOfRangeFactor: number; // giờ/ngày vượt p90 lịch sử chỉ ra X lần GMV của giờ trong vùng
  fcBiasCorrect: boolean; // tự hiệu chỉnh khi các tháng trước dự báo lệch cùng chiều > 5%
  fcCheckpointCap: number; // mốc điều chỉnh: bù tối đa +X giờ của phần tháng còn lại
  // --- Hiệu chỉnh kế hoạch vs thực tế ---
  calibrationK: number;
  calibrationMin: number;
  calibrationMax: number;
  // --- Host ---
  fatigueWeekHours: number; // > X giờ/tuần → cảnh mệt, đẩy xuống cuối hàng khi chốt hàng loạt
  // --- Tự fill lịch live (Điều Phối Lịch Live, lib/roster/monthPlanner.ts; brief chị Trainer 17/11) ---
  rosterPeakPerfAdd: number; // ca Campaign / cao điểm: cộng thêm vào trọng số Performance của host
  rosterRegularCostAdd: number; // ca Daily / thấp điểm: cộng thêm vào trọng số chi phí (ưu tiên cast thấp)
  rosterRegularCastCap: number; // trần cast host/giờ ca Daily/thấp điểm TikTok; vượt thì trừ điểm. 0 = tắt
  rosterShopeeCastCap: number; // trần cast host/giờ mọi ca Shopee, thay trần Daily cho ca Shopee. 0 = tắt
  rosterCastOverPenalty: number; // điểm trừ khi host vượt trần cast
  rosterScarcityWeight: number; // thưởng người đăng ký ít ca hơn trung bình (fill đủ ca cho họ trước)
  rosterPaceWeight: number; // thưởng nhịp giờ đều: người đã vượt tiến độ tháng bị trừ
  rosterMaleAsstSport: number; // điểm cộng trợ nam ở brand thể thao (Franklin, CROCS)
  rosterMaleAsstNight: number; // điểm cộng trợ nam ở ca đêm (an toàn cho bạn nữ)
  rosterRangeTolerance: number; // dung sai trần giờ khi chỉ xếp một phần tháng (0.1 = +10%)
  rosterPeakBandRatio: number; // khung giờ có GMV/giờ ≥ X × mức giữa của kênh = cao điểm
  rosterLaneWeight: number; // làn host (peak/regular/balanced): điểm thưởng khi cơ cấu giờ host khớp làn; 0 = tắt
  rosterRuleMissPenalty: number; // ca ngoài luật đặt giờ của người (loại ngày / brand / ca đêm): điểm bị trừ khi xếp; 0 = tắt
  rosterAutoCapSlack: number; // trần giờ TỰ SUY cho mọi người = giờ TB 3 tháng đã qua × (1 + X); 0 = tắt
}

export const DEFAULT_ENGINE_PARAMS: EngineParams = {
  recencyLambda: 0.35,
  winsorizePct: 0.95,
  shrinkK: 3,
  minHistorySessions: 20,
  minHistoryMonths: 2,
  minCampSessions: 3,
  campMultMin: 0.8,
  campMultMax: 3,
  campDefaultDday: 1.3,
  campDefaultMidmonth: 1.15,
  campDefaultPayday: 1.15,
  minEventSessions: 5,
  eventMultMin: 0.6,
  eventMultMax: 2.5,
  schemeMultMin: 0.8,
  schemeMultMax: 2,
  diminishingMinHours: 6,
  diminishingMin: 0.4,
  campPatternEnabled: true,
  minCampDays: 3,
  weekEvenCap: 1.3,
  weekEvenPenalty: 0.9,
  balancedWeekCap: 1.15,
  balancedWeekPenalty: 0.75,
  anchorMinDays: 3,
  anchorBonus: 1.05,
  frameByChannel: true,
  frameShrinkK: 8,
  frameHalfLifeDays: 45,
  balancedAnchorBonus: 1.1,
  balancedMaxPerDay: 2,
  balancedSecondSlotPenalty: 0.9,
  leanExtraHours: 1,
  leanNewDayPenalty: 0.92,
  highExpectationRatio: 1.3,
  highExpectationRatioCamp: 1.8,
  hoursToHitMultiplier: 2,
  targetGapWarnPct: 0.03,
  allocEnsembleShare: 0.5,
  allocRidge: 3,
  allocMinMonths: 2,
  allocUseBand: true,
  allocUseCampPos: true,
  allocUseDdayPos: true,
  allocUseWeekend: false,
  allocWeekendRidge: 40,
  allocFloorDday: 1.5,
  allocFloorMidmonth: 1.2,
  allocFloorPayday: 1.2,
  allocProfileMode: 1,
  allocProfileShrinkH: 5,
  allocProfileMargin: 0.02,
  allocProfileMinFolds: 2,
  fcRecentDays: 28,
  fcCredibility: 0.1,
  fcBandBig: 0.22,
  fcBandSmall: 0.45,
  fcOutOfRangeFactor: 0.5,
  fcBiasCorrect: false,
  fcCheckpointCap: 0.3,
  calibrationK: 3,
  calibrationMin: 0.5,
  calibrationMax: 1.6,
  fatigueWeekHours: 24,
  rosterPeakPerfAdd: 0.25,
  rosterRegularCostAdd: 0.25,
  rosterRegularCastCap: 150000,
  rosterShopeeCastCap: 200000,
  rosterCastOverPenalty: 0.3,
  rosterScarcityWeight: 0.15,
  rosterPaceWeight: 0.15,
  rosterMaleAsstSport: 0.05,
  rosterMaleAsstNight: 0.1,
  rosterRangeTolerance: 0.1,
  rosterPeakBandRatio: 1.15,
  rosterLaneWeight: 0,
  rosterRuleMissPenalty: 2,
  rosterAutoCapSlack: 0.15
};

export type EngineParamGroup = "history" | "camp" | "schedule" | "target" | "calibration" | "host" | "roster";
export const ENGINE_GROUP_LABEL: Record<EngineParamGroup, string> = {
  history: "Học từ lịch sử",
  camp: "Khuôn ngày Campaign",
  schedule: "Xếp lịch",
  target: "Target",
  calibration: "Hiệu chỉnh kế hoạch vs thực tế",
  host: "Host",
  roster: "Tự xếp lịch live (Điều Phối Lịch Live)"
};

export interface EngineParamMeta {
  key: keyof EngineParams;
  group: EngineParamGroup;
  label: string; // ý nghĩa vận hành, không phải tên biến
  help: string;
  kind: "number" | "boolean";
  min?: number;
  max?: number;
  step?: number;
}

export const ENGINE_PARAM_META: EngineParamMeta[] = [
  { key: "recencyLambda", group: "history", label: "Quên dần ca cũ", help: "Ca cách đây N tháng nặng e^(−λ·N). 0.35 ≈ tháng trước còn 70%, 2 tháng còn 50%. Tăng để chạy theo xu hướng mới, giảm nếu dữ liệu ít.", kind: "number", min: 0, max: 2, step: 0.05 },
  { key: "winsorizePct", group: "history", label: "Giới hạn ca đột biến (outlier)", help: "GMV/giờ vượt phân vị này bị cắt xuống — 1 ca đột biến không làm lệch cả ô. 0.95 = p95.", kind: "number", min: 0.5, max: 1, step: 0.01 },
  { key: "shrinkK", group: "history", label: "Ô ít dữ liệu thì kéo về trung bình brand", help: "Ô thứ×giờ có n ca được trộn với k ca 'ảo' ở mức trung bình brand. k lớn = thận trọng hơn với ô ít ca.", kind: "number", min: 0, max: 20, step: 1 },
  { key: "minHistorySessions", group: "history", label: "Ca tối thiểu để tin gợi ý", help: "Dưới mức này panel ghi 'lịch sử còn ít' và độ tin cậy thấp.", kind: "number", min: 0, max: 200, step: 1 },
  { key: "minHistoryMonths", group: "history", label: "Tháng tối thiểu để tin gợi ý", help: "", kind: "number", min: 0, max: 12, step: 1 },
  { key: "minCampSessions", group: "history", label: "Ca tối thiểu để học hệ số Campaign", help: "Không đủ thì dùng hệ số mặc định bên dưới.", kind: "number", min: 1, max: 50, step: 1 },
  { key: "campDefaultDday", group: "history", label: "Hệ số D-Day mặc định", help: "Dùng khi brand chưa đủ ca D-Day để học.", kind: "number", min: 0.5, max: 3, step: 0.05 },
  { key: "campDefaultMidmonth", group: "history", label: "Hệ số Mid-Month mặc định", help: "", kind: "number", min: 0.5, max: 3, step: 0.05 },
  { key: "campDefaultPayday", group: "history", label: "Hệ số Pay Day mặc định", help: "", kind: "number", min: 0.5, max: 3, step: 0.05 },
  { key: "campMultMin", group: "history", label: "Hệ số Campaign học được — sàn", help: "Giữ hệ số học từ lịch sử trong khoảng [thấp nhất, cao nhất].", kind: "number", min: 0.1, max: 2, step: 0.05 },
  { key: "campMultMax", group: "history", label: "Hệ số Campaign học được — cao nhất", help: "", kind: "number", min: 1, max: 10, step: 0.1 },
  { key: "minEventSessions", group: "history", label: "Ca tối thiểu để học lễ/sự kiện & khuyến mãi", help: "Không đủ → ×1.0 và chỉ ghi nhãn trên lưới.", kind: "number", min: 1, max: 50, step: 1 },
  { key: "eventMultMin", group: "history", label: "Hệ số lễ/sự kiện — sàn", help: "", kind: "number", min: 0.1, max: 2, step: 0.05 },
  { key: "eventMultMax", group: "history", label: "Hệ số lễ/sự kiện — cao nhất", help: "", kind: "number", min: 1, max: 10, step: 0.1 },
  { key: "schemeMultMin", group: "history", label: "Hệ số ngày trùng khuyến mãi — sàn", help: "", kind: "number", min: 0.1, max: 2, step: 0.05 },
  { key: "schemeMultMax", group: "history", label: "Hệ số ngày trùng khuyến mãi — cao nhất", help: "", kind: "number", min: 1, max: 10, step: 0.1 },
  { key: "diminishingMinHours", group: "history", label: "Giờ tối thiểu để học lợi suất giảm dần", help: "Ca thứ 2/3/4 trong ngày có GMV/giờ thấp hơn ca đầu bao nhiêu — cần đủ giờ quan sát ở vị trí đó.", kind: "number", min: 1, max: 100, step: 1 },
  { key: "diminishingMin", group: "history", label: "Lợi suất giảm dần — sàn", help: "GMV ước tính của ca thứ k không thấp hơn X× ca đầu.", kind: "number", min: 0.1, max: 1, step: 0.05 },
  { key: "campPatternEnabled", group: "camp", label: "Ưu tiên xếp đủ giờ ngày Campaign theo lịch sử", help: "Học giờ live/ngày theo loại ngày Campaign, xếp ngày Campaign thành khối ca liên tục đủ giờ đó trước khi chia cho ngày Daily; nới số ca tối đa/ngày của ngày Campaign theo. Tắt → ngày Campaign xếp như ngày Daily (chỉ khác hệ số GMV/giờ).", kind: "boolean" },
  { key: "minCampDays", group: "camp", label: "Ngày Campaign tối thiểu để học giờ/ngày", help: "", kind: "number", min: 1, max: 30, step: 1 },
  { key: "weekEvenCap", group: "schedule", label: "Tuần vượt X× trung bình thì phạt", help: "Rải đều giữa các tuần trong tháng (phương án Tối đa/Tiết kiệm).", kind: "number", min: 1, max: 3, step: 0.05 },
  { key: "weekEvenPenalty", group: "schedule", label: "Mức phạt tuần lệch", help: "Điểm ca nhân với hệ số này khi tuần đã quá tải.", kind: "number", min: 0.1, max: 1, step: 0.05 },
  { key: "balancedWeekCap", group: "schedule", label: "Cân bằng: tuần vượt X× thì phạt", help: "", kind: "number", min: 1, max: 3, step: 0.05 },
  { key: "balancedWeekPenalty", group: "schedule", label: "Cân bằng: mức phạt tuần lệch", help: "", kind: "number", min: 0.1, max: 1, step: 0.05 },
  { key: "anchorMinDays", group: "schedule", label: "Giờ neo: cùng giờ bắt đầu ≥ N ngày", help: "Ưu tiên lặp cùng giờ mở live nhiều ngày — khán giả nhớ giờ, host dễ xếp.", kind: "number", min: 1, max: 15, step: 1 },
  { key: "anchorBonus", group: "schedule", label: "Thưởng giờ neo", help: "", kind: "number", min: 1, max: 2, step: 0.01 },
  { key: "frameByChannel", group: "schedule", label: "Khung giờ theo hiệu suất riêng từng kênh", help: "Mỗi kênh tự học khung bắt đầu nào bán mỗi giờ hơn/kém các ca khác TRONG CÙNG NGÀY (tách ngày thường / ngày Campaign, ưu tiên dữ liệu gần), rồi tự kiểm trên 3 tháng gần nhất: chỉ dùng hệ số nếu nó đoán đúng hơn \u201cmọi khung như nhau\u201d. Không dùng thì xếp theo khung kênh đã chứng minh + giờ quen. Backtest T8–T11/2026: ngày thường không cách nào hơn \u201cnhư nhau\u201d; ngày Campaign sai số 23,4% → 21,8% (VERA Shopee, CROCS: khung tối/khuya ×1,2–1,4). Tắt = tính theo ô 2 giờ, ít ca thì kéo về mức chung ( mọi kênh ra 18–21 + 21–00).", kind: "boolean" },
  { key: "frameShrinkK", group: "schedule", label: "Khung giờ theo kênh: mức kéo về 1 khi ít ca", help: "", kind: "number", min: 0, max: 50, step: 1 },
  { key: "frameHalfLifeDays", group: "schedule", label: "Khung giờ theo kênh: nửa đời dữ liệu (ngày)", help: "Ngày cách đây X ngày nặng bằng một nửa hôm nay. 0 = mọi ngày như nhau.", kind: "number", min: 0, max: 365, step: 5 },
  { key: "balancedAnchorBonus", group: "schedule", label: "Cân bằng: thưởng giờ neo", help: "", kind: "number", min: 1, max: 2, step: 0.01 },
  { key: "balancedMaxPerDay", group: "schedule", label: "Cân bằng: tối đa ca/ngày Daily", help: "Ngày Campaign vẫn theo khuôn Campaign.", kind: "number", min: 1, max: 8, step: 1 },
  { key: "balancedSecondSlotPenalty", group: "schedule", label: "Cân bằng: phạt ca thứ 2 trong ngày", help: "", kind: "number", min: 0.1, max: 1, step: 0.05 },
  { key: "leanExtraHours", group: "schedule", label: "Tiết kiệm: ca dài thêm (giờ)", help: "Ca = mặc định + X giờ, ít ca hơn, ít ngày hơn.", kind: "number", min: 0, max: 6, step: 0.5 },
  { key: "leanNewDayPenalty", group: "schedule", label: "Tiết kiệm: phạt mở ngày mới", help: "", kind: "number", min: 0.1, max: 1, step: 0.01 },
  { key: "highExpectationRatio", group: "target", label: "Cờ đỏ khi target/ca > dự báo × X", help: "Ca bị kỳ vọng quá sức so với lịch sử — OPS nên xem lại target hoặc thêm giờ.", kind: "number", min: 1, max: 3, step: 0.05 },
  { key: "highExpectationRatioCamp", group: "target", label: "Cờ đỏ ngày Campaign khi target/ca > dự báo × X", help: "Ngày Campaign có sàn target (ba dòng \u201cSàn target\u2026\u201d bên dưới) nên target được ĐẶT cao hơn dự báo — dùng chung ngưỡng ngày thường thì ca Campaign nào cũng bị cờ và cờ mất nghĩa. Đo 15/11: VERA TikTok 32/32 ca Campaign bị cờ ở ngưỡng 1,3.", kind: "number", min: 1, max: 5, step: 0.05 },
  { key: "hoursToHitMultiplier", group: "target", label: "Tìm giờ cần cho target tới X× cam kết", help: "Khi dự báo thiếu target, engine chạy tiếp tới X× giờ cam kết để tìm mốc đủ.", kind: "number", min: 1, max: 5, step: 0.5 },
  { key: "targetGapWarnPct", group: "target", label: "Cảnh báo khi lưới nháp dự báo thiếu > X target", help: "Sửa ca trong nháp là target chia lại tự động; dự báo cả lưới hụt quá ngưỡng này thì hiện dải cảnh báo kèm số giờ cần bù và nút bù giờ. 0.03 = 3%.", kind: "number", min: 0, max: 0.5, step: 0.01 },
  { key: "allocEnsembleShare", group: "target", label: "Chia target ca: tỷ trọng cách học hệ số", help: "Target ca = cách học hệ số × X + cách đơn giản × (1−X). 0.5 là mức backtest cho sai số thấp nhất và ổn định nhất qua các brand; 1 = chỉ học hệ số; 0 = chỉ cách đơn giản. Bảng backtest ngay bên dưới cho thấy đổi số này tác động sai số ra sao.", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "allocRidge", group: "target", label: "Chia target ca: mức kéo hệ số về 1", help: "Hệ số loại ngày/khung giờ/vị trí ngày bị kéo về 1 như có thêm X ca ở mức trung bình. Brand ít ca hoặc nhiễu thì tăng; backtest CROCS gần như không nhạy trong 0.5–8.", kind: "number", min: 0, max: 50, step: 0.5 },
  { key: "allocMinMonths", group: "target", label: "Chia target ca: tháng lịch sử tối thiểu để học hệ số", help: "Dưới mức này chỉ dùng cách đơn giản (hoặc chia theo dự báo engine nếu cách này cũng chưa đủ).", kind: "number", min: 1, max: 6, step: 1 },
  { key: "allocUseBand", group: "target", label: "Chia target ca: dùng hệ số khung giờ", help: "Ca bắt đầu 11–14h lịch sử CROCS chỉ ~0,8× trung bình nhóm, 18–21h ~1,07×; áp cho cả D-Day, Mid-Month, Pay Day. Tắt để thấy khung giờ đóng góp bao nhiêu điểm sai số.", kind: "boolean" },
  { key: "allocUseCampPos", group: "target", label: "Chia target ca: dùng hệ số vị trí ngày trong đợt", help: "Ngày 1 của Mid-Month/Pay Day mạnh hơn ngày 3 (CROCS ~1,3× so với ~0,8×). Brand có mẫu hình khác thì hệ số tự học theo brand; tắt nếu thấy bảng backtest không cải thiện.", kind: "boolean" },
  { key: "allocUseDdayPos", group: "target", label: "Phân biệt 3 ngày trong đợt D-Day (D-2 / D-1 / ngày đôi)", help: "Mỗi kênh tự học ngày D-2, D-1 và ngày đôi bán mỗi giờ hơn/kém D-Day trung bình bao nhiêu (ít ca thì kéo về 1, cùng mức ở dòng “mức kéo hệ số về 1”). Cần cho tháng chỉ có một phần đợt: tháng 1 có 1/1 (ngày đôi) và 31/1 (D-2 của 2.2), tháng 12 có 30–31/12. Đo T6–T11/2026 so ngày thường: VERA Shopee D-2 ×0,97 / D-1 ×4,3 / ngày đôi ×5,9. Áp cho dự báo ca, chia target ca và điểm xếp ca của Kế Hoạch Tháng.", kind: "boolean" },
  { key: "allocUseWeekend", group: "target", label: "Chia target ca: dùng hệ số T7–CN (ngày Daily)", help: "Engine tự học T7–CN bán mỗi giờ hơn/kém T2–T6 bao nhiêu trên chính kênh đó (so cùng tháng, cùng khung giờ) rồi nhân vào target ca Daily cuối tuần (ngày Campaign không áp). Mặc định TẮT: backtest 08/11 trên 6 kênh, bật ở mọi mức kéo về 1 đều kém hơn tắt (sai số theo ngày 21,48% → 21,53–21,96%); hệ số học được: CROCS ×0,96, Franklin TikTok ×0,91, VERA TikTok ×1,04, JOCKEY TikTok ×1,03, VERA Shopee ×1,00. Hệ số của kênh đang xem hiện ở khối “Đã học gì” kể cả khi tắt.", kind: "boolean" },
  { key: "allocWeekendRidge", group: "target", label: "Chia target ca: mức kéo hệ số T7–CN về 1", help: "Hệ số T7–CN bị kéo về 1 như có thêm X ca ở mức trung bình — đặt cao vì từng ca lệch nhau ±50% còn chênh cuối tuần chỉ vài %. Giảm thì hệ số bám dữ liệu kênh hơn (dễ nhiễu).", kind: "number", min: 0, max: 200, step: 5 },
  { key: "allocFloorDday", group: "target", label: "Sàn target ngày D-Day (lần ngày thường)", help: "Target là CAM KẾT, không phải dự báo: ngày D-Day phải nhận target mỗi giờ ít nhất X lần ngày thường, kể cả khi lịch sử kênh nói nó không mạnh hơn. Phần nâng lên lấy từ ngày thường, tổng target tháng không đổi. 0 = tắt, chia đúng theo lịch sử. Dự báo và run-rate KHÔNG dùng sàn này.", kind: "number", min: 0, max: 5, step: 0.05 },
  { key: "allocFloorMidmonth", group: "target", label: "Sàn target ngày Mid-Month (lần ngày thường)", help: "Như trên cho Mid-Month. Lịch sử nhiều kênh TikTok cho Mid-Month ngang hoặc thấp hơn ngày thường — đặt sàn để ngày Campaign trên kế hoạch luôn cao hơn ngày thường.", kind: "number", min: 0, max: 5, step: 0.05 },
  { key: "allocFloorPayday", group: "target", label: "Sàn target ngày Pay Day (lần ngày thường)", help: "Như trên cho Pay Day.", kind: "number", min: 0, max: 5, step: 0.05 },
  { key: "allocProfileMode", group: "target", label: "Chia target ca: hồ sơ account", help: "0 = tắt · 1 = tự chọn từng kênh theo backtest · 2 = ép dùng.", kind: "number", min: 0, max: 2, step: 1 },
  { key: "allocProfileShrinkH", group: "target", label: "Hồ sơ: mức kéo về chung khi ít dữ liệu", help: "Thêm chừng này giờ ở mức chung cho lớp ngày ít dữ liệu.", kind: "number", min: 0, max: 60, step: 1 },
  { key: "allocProfileMargin", group: "target", label: "Hồ sơ: phải hơn cách mặc định bao nhiêu", help: "Hồ sơ phải hơn cách mặc định chừng này (0,02 = 2 điểm %).", kind: "number", min: 0, max: 0.2, step: 0.005 },
  { key: "allocProfileMinFolds", group: "target", label: "Hồ sơ: số tháng thử tối thiểu", help: "Kênh chưa đủ tháng thử thì dùng cách mặc định.", kind: "number", min: 1, max: 6, step: 1 },
  { key: "fcRecentDays", group: "target", label: "Dự báo tháng: số ngày của mức gần đây", help: "Mức GMV tháng tới = trung bình nhân của (mức N ngày gần nhất) và (mức 3 tháng gần nhất), mỗi mức đã chia theo hình dạng tháng (loại ngày, khung giờ). Backtest 10/10: 28 ngày; 14–56 chênh ≤1,5 điểm %.", kind: "number", min: 7, max: 90, step: 1 },
  { key: "fcCredibility", group: "target", label: "Dự báo trong tháng: kéo về mức lập kế hoạch", help: "Số đã có của tháng được tin bao nhiêu so với mức lúc lập. 0 = tin hẳn số đã có; 0.1 là mức backtest tốt nhất (sai số tổng tháng CROCS+VERA ngày 8: 8%, ngày 15: 5%, ngày 18: 3%; Dashboard cũ 12% / 8% / 6%). Tăng khi đầu tháng hay có ngày đột biến.", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "fcBandBig", group: "target", label: "Dải 80% lúc lập — kênh đủ lịch sử", help: "Nửa dải ±X × dự báo cho kênh có ≥ 3 tháng, mỗi tháng ≥ 40 ca. Backtest walk-forward: 80% tháng lệch ≤ 22%. Trong tháng dải thu lại theo phần còn lại (X × phần chưa về).", kind: "number", min: 0.05, max: 1, step: 0.01 },
  { key: "fcBandSmall", group: "target", label: "Dải 80% lúc lập — kênh ít lịch sử", help: "Như trên cho kênh còn lại (JOCKEY, Franklin, FUJIWA…). Đo 06/11: chỉ 3/8 tháng nằm trong ±30%, sai số thật ở mức 80% là 45–49% ⇒ 0.45 (trước 0.3). Kênh nào đã chấm được ≥ 3 tháng mà sai nhiều hơn mức này thì dải tự nới theo sai số thật của kênh.", kind: "number", min: 0.05, max: 1, step: 0.01 },
  { key: "fcOutOfRangeFactor", group: "target", label: "Giờ vượt vùng lịch sử ra bao nhiêu", help: "Ngày có tổng giờ live vượt p90 giờ/ngày cùng loại ngày trong lịch sử: phần giờ vượt chỉ tính X lần GMV/giờ (chưa có bằng chứng thêm giờ ra thêm GMV — VERA T10 tuần đầu giờ gấp đôi, GMV gần như đứng yên). 1 = nhân tuyến tính như cũ.", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "fcBiasCorrect", group: "target", label: "Tự hiệu chỉnh khi dự báo lệch cùng chiều", help: "Khi ≥ 2 tháng gần nhất dự báo lúc lập lệch cùng chiều và trung bình > 5%, nhân dự báo với hệ số bù nửa phần lệch. Mặc định tắt: 3 tháng dữ liệu chưa đủ để chứng minh có lợi (backtest ở thẻ Dự báo tháng); lệch luôn được hiện ra dù tắt.", kind: "boolean" },
  { key: "fcCheckpointCap", group: "target", label: "Mốc điều chỉnh: bù tối đa bao nhiêu giờ", help: "Ở 3 mốc (sau đợt D-Day, sau Mid-Month, ngày 20) engine tính số giờ cần thêm cho phần tháng còn lại để dự báo đạt target, kẹp ở +X. Mô phỏng 10/10: +30% ⇒ 9/9 tháng CROCS+VERA đạt ≥ 95% target.", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "calibrationK", group: "calibration", label: "Kéo hệ số hiệu chỉnh về 1", help: "Ô có ít ca kế hoạch đã có thực tế bị kéo về 1 (không hiệu chỉnh). k lớn = thận trọng hơn.", kind: "number", min: 0, max: 20, step: 1 },
  { key: "calibrationMin", group: "calibration", label: "Hệ số hiệu chỉnh — sàn", help: "", kind: "number", min: 0.1, max: 1, step: 0.05 },
  { key: "calibrationMax", group: "calibration", label: "Hệ số hiệu chỉnh — cao nhất", help: "", kind: "number", min: 1, max: 5, step: 0.1 },
  { key: "fatigueWeekHours", group: "host", label: "Ngưỡng quá tải (giờ/tuần)", help: "Host/trợ đã xếp quá X giờ trong tuần (T2–CN, tính cả ca sắp tới và ca vừa gán trong lần đó) bị cảnh báo và đẩy xuống cuối hàng khi chốt hàng loạt.", kind: "number", min: 1, max: 80, step: 1 },
  { key: "rosterPeakPerfAdd", group: "roster", label: "Ca Campaign / cao điểm: cộng trọng số Performance", help: "Ca rơi vào ngày D-Day/Mid-Month/Pay Day hoặc khung giờ có GMV/giờ cao: trọng số Performance của host = trọng số theo mục tiêu + X. Performance = hiệu suất THÁNG TRƯỚC (chỉ số GMV/giờ ÷ kỳ vọng cùng kênh × khung giờ, ít ca thì kéo về mức trung bình 1,00).", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "rosterRegularCostAdd", group: "roster", label: "Ca Daily / thấp điểm: cộng trọng số chi phí", help: "Ca không phải Campaign và không phải cao điểm: trọng số chi phí = trọng số theo mục tiêu + X ⇒ ưu tiên người cast thấp trong số đã đăng ký.", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "rosterRegularCastCap", group: "roster", label: "Cast host tối đa/giờ — ca Daily/thấp điểm TikTok", help: "Host có cast/giờ cao hơn mức này ở ca Daily/thấp điểm TikTok bị trừ điểm (luật mềm, không chặn). Chị Trainer: 150K. 0 = tắt.", kind: "number", min: 0, max: 1000000, step: 10000 },
  { key: "rosterShopeeCastCap", group: "roster", label: "Cast host tối đa/giờ — mọi ca Shopee", help: "Áp cho MỌI ca Shopee (thay mức Daily, vì host Shopee phần lớn 170–200K). Chị Trainer: 200K. 0 = tắt.", kind: "number", min: 0, max: 1000000, step: 10000 },
  { key: "rosterCastOverPenalty", group: "roster", label: "Điểm trừ khi host vượt cast tối đa", help: "Trừ thẳng vào điểm người đó ở ca đang xét. Tổng các trọng số khoảng 1 nên 0,3 đủ đẩy sang người khác nhưng vẫn xếp được nếu họ là người duy nhất.", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "rosterScarcityWeight", group: "roster", label: "Thưởng người đăng ký ít ca", help: "Người đăng ký ít ca hơn mức trung bình được cộng tới X điểm ⇒ các ca họ chịu làm được xếp trước, tránh họ trắng giờ.", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "rosterPaceWeight", group: "roster", label: "Thưởng nhịp giờ đều", help: "So giờ đã xếp tới ngày của ca với tiến độ tháng (giờ tối đa riêng, hoặc giờ tối thiểu nếu không đặt). Người đã vượt tiến độ mất tới X điểm ⇒ giờ rải đều cả tháng thay vì dồn đầu tháng.", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "rosterMaleAsstSport", group: "roster", label: "Trợ nam ở brand thể thao (Franklin, CROCS)", help: "Cộng nhẹ cho trợ nam ở brand có tên chứa Franklin hoặc CROCS. Chị Trainer: chỉ hơi ưu tiên.", kind: "number", min: 0, max: 0.5, step: 0.01 },
  { key: "rosterMaleAsstNight", group: "roster", label: "Trợ nam ở ca đêm", help: "Cộng cho trợ nam ở ca kết thúc từ giờ khuya trong luật Điều Phối (mặc định 23:00) hoặc qua nửa đêm — an toàn cho bạn nữ. Dùng giới tính ở hồ sơ talent.", kind: "number", min: 0, max: 0.5, step: 0.01 },
  { key: "rosterRangeTolerance", group: "roster", label: "Dung sai giờ tối đa khi chỉ xếp nửa tháng", help: "Người có giờ tối đa riêng (vd 40h/tháng) khi xếp ngày 1–15 chỉ được tới mức đó × tỷ lệ giờ của nửa đầu × (1 + X), phần còn lại chừa cho nửa sau.", kind: "number", min: 0, max: 0.5, step: 0.05 },
  { key: "rosterPeakBandRatio", group: "roster", label: "Khung giờ cao điểm: GMV/giờ ≥ X × mức giữa của kênh", help: "Đo trên 90 ngày gần nhất theo kênh × khung (sáng / chiều / tối / khuya), cần ≥ 5 ca mỗi khung.", kind: "number", min: 1, max: 2, step: 0.05 },
  { key: "rosterLaneWeight", group: "roster", label: "Nhóm ca của host: điểm thưởng khi giờ đúng nhóm", help: "Mỗi host thuộc một nhóm ca: cao điểm (nhận chủ yếu ca Campaign và khung mạnh), ca thường (Daily, thấp điểm) hoặc cân bằng (theo cơ cấu giờ của tháng). Phần tự xếp lịch cộng điểm khi cơ cấu giờ của host sau ca này gần nhóm của họ. 0 = tắt (mặc định, chờ so thử trên tháng đã qua).", kind: "number", min: 0, max: 1, step: 0.05 },
  { key: "rosterRuleMissPenalty", group: "roster", label: "Luật đặt giờ từng người: điểm trừ khi ca ngoài luật", help: "Chị Trainer đặt luật cho từng người ở Điều Phối → Luật đặt giờ từng người (loại ngày, brand, ca đêm). Ca nằm ngoài luật của người đó bị trừ chừng này điểm; đủ lớn để gần như luôn chọn người khác, nhưng vẫn xếp ca khi không còn ai. 0 = bỏ qua luật.", kind: "number", min: 0, max: 5, step: 0.25 },
  { key: "rosterAutoCapSlack", group: "roster", label: "Giờ tối đa app tự tính: dư trên giờ trung bình", help: "Người nào cũng có giờ tối đa tháng mà không cần nhập: giờ trung bình các tháng đã qua (tối đa 3, cần ≥ 2 tháng có làm) × (1 + X), kẹp giữa giờ tối thiểu và tối đa của vai. Dùng để chia giờ theo đợt khi xếp nửa tháng (không hạ giờ tối đa tháng). Cam kết nhập tay ghi đè. 0 = tắt.", kind: "number", min: 0, max: 1, step: 0.05 }
];

// Trộn phần admin đã đổi với mặc định; bỏ khoá lạ, bỏ giá trị không hợp kiểu.
export function mergeEngineParams(saved: Partial<Record<string, unknown>> | null | undefined): EngineParams {
  const out: EngineParams = { ...DEFAULT_ENGINE_PARAMS };
  if (!saved) return out;
  for (const m of ENGINE_PARAM_META) {
    const v = saved[m.key];
    if (v === undefined || v === null) continue;
    if (m.kind === "boolean") {
      if (typeof v === "boolean") (out as unknown as Record<string, unknown>)[m.key] = v;
    } else if (typeof v === "number" && Number.isFinite(v)) {
      (out as unknown as Record<string, unknown>)[m.key] = v;
    }
  }
  return out;
}

// Chỉ những khoá khác mặc định — để DB không phình và reset mặc định = xoá khoá.
export function diffFromDefaults(p: EngineParams): Partial<EngineParams> {
  const out: Partial<Record<string, unknown>> = {};
  for (const m of ENGINE_PARAM_META) {
    if (p[m.key] !== DEFAULT_ENGINE_PARAMS[m.key]) out[m.key] = p[m.key];
  }
  return out as Partial<EngineParams>;
}
