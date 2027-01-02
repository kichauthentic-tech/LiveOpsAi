import { platformText } from "../lib/metricGlossary";
import React, { useState } from "react";
import { BookOpen, X } from "lucide-react";
import { UserRole } from "../types";
import { METRIC_HINT } from "../lib/metricGlossary";
import { useEscapeKey } from "../hooks/useEscapeKey";

// "Từ điển & cách dùng" — mở từ nút ? trên thanh đầu trang (audit người mới 2026-10-04, Nhóm 5). Trước đây app không
// có chỗ nào giải thích "snapshot", "đối soát", "nạp bù", "run-rate"… hay thứ tự việc trong tháng; người mới phải
// hỏi người cũ. Chỉ số lấy thẳng từ lib/metricGlossary.ts (một nguồn tên + công thức cho cả app).

interface Props {
  currentRole: UserRole;
  onClose: () => void;
}

const OPS_STEPS: { step: string; where: string; why: string }[] = [
  { step: "Một lần cho mỗi brand × sàn: cách thu phí, giá (đơn giá/giờ hoặc % hoa hồng, tỷ lệ hoàn huỷ), hợp đồng + giờ cam kết mỗi tháng, phòng live mặc định", where: "CRM → \"Hợp đồng & giá\" trên thẻ brand", why: "Chỗ nhập duy nhất. Lưu hợp đồng là app tự chia giờ cam kết ra từng tháng; thiếu giá thì P&L và Dashboard không tính được doanh thu, lợi nhuận." },
  { step: "Lập Kế Hoạch Tháng: giờ cam kết của tháng (mặc định theo hợp đồng), lưới ca, target từng ca, khung ngày Campaign — rồi bấm Chốt", where: "Kế Hoạch Tháng", why: "Chốt xong mới có ca để talent đăng ký; target tháng = tổng target các ca. Tháng brand mua thêm/bớt giờ thì sửa giờ cam kết ngay ở đây." },
  { step: "Talent đăng ký ca, OPS chốt Host + Trợ live cho từng ca", where: "Điều Phối Lịch Live (xếp nháp, công bố tuần, hoặc chốt ngay một ca gấp; talent đăng ký ở Đăng Ký Ca)", why: "Ca chốt người xong mới thành ca thật trên lịch." },
  { step: "Cuối ca: giao ca — tải lên file số liệu của sàn (TikTok Creator-Live-Performance / Shopee Live List) trên máy phòng live", where: "Bảng Vận Hành → bấm vào ca (Cửa sổ Ca Live) → Giao ca", why: "Giữ ranh giới số giữa 2 ca chung một phòng live." },
  { step: "Hằng tuần: tải file của từng kênh từ sàn, thả vào Chốt số ca", where: "Chốt số ca", why: `TikTok còn cập nhật ${platformText("GMV", "all")} nhiều giờ sau khi tắt live; số đối soát là số cuối.` },
  { step: "Hết tháng (brand có chạy Ads): tải file \"Campaign overview data\" theo ngày (hoặc 2 file Live + Product campaign data theo ngày) từ TikTok Ads", where: "Nhập Ads (trong từng brand)", why: "Report Tháng phần 6 lấy chi phí Ads, ROI, ROI theo loại ngày từ file này." },
  { step: "Hết tháng: tạo Report Tháng, kiểm số, rồi Phát hành cho brand", where: "Report Tháng (trong từng brand) · Bảng Vận Hành → Cả tháng → Chốt tháng", why: "Phát hành = đóng sổ tháng: số của tháng không đổi nữa." },
  { step: "Theo dõi: tiến độ tháng, đội live đổi gì, P&L", where: "Dashboard · Review Đội Live · P&L", why: "" }
];

const TALENT_STEPS: { step: string; where: string; why: string }[] = [
  { step: "Đăng ký những ca bạn rảnh", where: "Đăng ký ca", why: "OPS chốt người từ danh sách đăng ký." },
  { step: "Xem ca đã được chốt cho bạn", where: "Ca của tôi", why: "" },
  { step: "Có ca mới / ca đổi giờ: bấm \"Đã xem\" để báo đã nhận lịch", where: "Ca Của Tôi (thanh trên cùng)", why: "Chưa bấm thì OPS sẽ nhắn/gọi nhắc trước giờ ca." },
  { step: "Không đi được ca: bấm vào ca → báo bận (ghi lý do)", where: "Ca Của Tôi → bấm vào ca", why: "OPS nhận thông báo để thay người; ca chưa đổi gì cho tới khi OPS xử lý." }
];

const TERMS: { term: string; meaning: string }[] = [
  { term: "Ca / phiên live", meaning: "Ca là một khung giờ có host trực trong app. Phiên là một lần bật live trên TikTok. Một phiên dài có thể chia cho nhiều ca." },
  { term: "Kế hoạch nháp / đã chốt", meaning: "Nháp: đang soạn, chưa sinh ca. Chốt: ca tự tạo ở Bảng Vận Hành (chờ đăng ký) để talent đăng ký. Vẫn sửa được target ca và khung Campaign sau khi chốt." },
  { term: "Ca chờ đăng ký", meaning: "Ca đã mở nhưng chưa chốt người." },
  { term: "Điều Phối Lịch Live · nháp · công bố tuần", meaning: "Màn của trainer (người quản lý nhân sự live). Trainer lập + chốt Kế Hoạch Tháng (ca mở) và đặt MỘT hạn đăng ký cho cả tháng (thẻ tháng ở đầu màn → \"Mở lịch tháng …\") → host/trợ đăng ký tới hạn → trainer xếp NHÁP người cho từng ca mở (talent và brand chưa thấy) → nút \"Công bố\": mọi ca nháp của tuần thành ca thật cùng lúc, mỗi người nhận một tin liệt kê ca của mình. Sau công bố, đổi người hay dời giờ phải ghi lý do (có nhật ký)." },
  { term: "Hao hụt (Điều Phối Lịch Live)", meaning: "Hao hụt = phần giờ đã xếp mà không lên live: ca huỷ + live ngắn hơn lịch (tắt sớm), đo 60 ngày gần nhất của từng kênh để tham khảo. Từ 26/11 giờ cần xếp = đúng giờ cần giao, không cộng thêm. Giờ cam kết đếm theo giờ live thật (ca chưa có giờ thật tạm tính theo lịch)." },
  { term: "Lưu ý ca", meaning: "Việc trợ live và host cần biết trong ngày của một kênh: hết hàng, cần đẩy, CTKM, lưu ý khác. OPS và trainer ghi ở Bảng Vận Hành; trợ live, host đọc ở Ca của tôi, chọn được kênh và ngày, báo được hàng vừa hết và dòng chưa đúng. Số từ sàn chỉ hiện ngày lấy và ngày kế tiếp." },
  { term: "Hạn đăng ký", meaning: "Một hạn cho cả tháng, đặt ở Điều Phối Lịch Live → thẻ tháng sau → \"Mở lịch tháng …\": đặt xong mỗi host/trợ nhận một tin. Qua hạn, host/trợ không đăng ký hay rút đăng ký được nữa (người xếp lịch vẫn xếp hộ được)." },
  { term: "Luật giờ làm (Điều Phối Lịch Live)", meaning: "Trùng giờ người: công bố vẫn chạy và sửa sau; chốt lẻ, đổi người, dời giờ thì bị chặn. Cảnh báo (không chặn): quá 48 giờ/tuần, nghỉ dưới 10 giờ sau ca khuya, quá 9 giờ/ngày, làm quá 6 ngày liền, nối ca sát giờ mà phải đổi phòng, host chưa làm kênh nào trong 90 ngày. Ngưỡng sửa ở tab Luật." },
  { term: "Report TikTok / Report Shopee", meaning: `Mỗi brand mỗi tháng có thể có hai report độc lập, một cho từng sàn. Phát hành, thu hồi và đóng sổ riêng từng sàn; brand chỉ thấy số của sàn đã phát hành. Report Shopee lấy số từ 4 file Shopee Live (Live List, theo ngày, tổng quan tháng, sản phẩm) — ${platformText("GMV", "all")} Shopee là Sales(Placed Order); Sales (Confirmed Order) là số liệu thực tế nhận (sau đơn huỷ). Tên chỉ số trong report Shopee lấy đúng tên cột file Shopee (Viewers, Views, ATC, ABS, GPM…) — Shopee không có AOV, CTOR, LIVE CTR, ERR hay CO.` },
  { term: "Đổi người giữa ca", meaning: "Host hoặc trợ live vào thay / ra sớm giữa chừng. Ghi ở Sửa ca → \"Đổi người giữa ca\": ai làm từ giờ nào đến giờ nào. Ca vẫn là một ca (một GMV); lương, giờ làm, trùng lịch và hiệu suất tính theo giờ từng người." },
  { term: "Giao ca", meaning: "Hết ca, trợ live (ca không có trợ thì OPS) mở ca → Giao ca. Cả hai sàn cùng một cách: tải lên file số liệu tải từ sàn (TikTok: Creator-Live-Performance; Shopee: Live List) rồi chọn sự cố — ca nối (nhiều ca chung một phòng/phiên live) vẫn tải lên file mới nhất, app tự trừ lần tải lên của ca trước. Số lúc giao ca thường thấp hơn số chốt 16–23% vì đơn còn về sau; số chốt lấy từ file đối soát cuối kỳ. Chuông nhắc 15 phút sau giờ hết ca." },
  { term: "Trùng người", meaning: "Một người (host hay trợ live) chỉ làm một ca tại một thời điểm, bất kể brand hay sàn. App không cho chốt/sửa ca đưa người vào ca thứ hai cùng giờ; chỗ trùng đã có trên lịch hiện viền đỏ, ở Bảng Vận Hành và trong Việc cần làm. Hai ca nối đuôi (ca này hết đúng giờ ca kia bắt đầu) không tính là trùng." },
  { term: `${platformText("Target GMV", "all")} tháng · ${platformText("KPI GMV", "all")} · Tổng target`, meaning: `${platformText("Target GMV", "all")} tháng: số OPS đặt để chia xuống ca. ${platformText("KPI GMV", "all")}: số brand giao cho toàn shop, chỉ để Report so. Tổng target: cộng target từng ca — Dashboard dùng số này.` },
  { term: "Ngày Campaign (D-Day, Mid-Month, Pay Day)", meaning: "Các đợt sale trong tháng. Mặc định D-Day = ngày trùng tháng (10/10), Mid-Month 13–15, Pay Day 23–25; đổi ở Kế Hoạch Tháng." },
  { term: "Cam kết giờ", meaning: "Số giờ live brand mua mỗi tháng theo hợp đồng; tính theo giờ ca trong lịch. Điều khoản nhập ở CRM, số riêng của một tháng sửa ở Kế Hoạch Tháng." },
  { term: "Số tự khai", meaning: "Số host/trợ live tự nhập trong report ca. Tin cậy thấp nhất." },
  { term: "Snapshot (số lúc giao ca)", meaning: "File số liệu (TikTok Creator-Live-Performance, Shopee Live List) trợ live tải lên ngay lúc hết ca. Dùng để tách số của 2 ca liền nhau cùng một phòng/phiên live." },
  { term: "Đối soát", meaning: "Thả file sàn vào Chốt số ca để thay số lúc giao ca. Số đã đối soát là số tin được nhất." },
  { term: "Nhập bổ sung", meaning: "Ca tạo lại từ file TikTok cho những tháng chưa dùng app (T6–T9/2026). Không cần snapshot/report; không tính vào P&L." },
  { term: "Run-rate", meaning: "Thực đạt ÷ target của các ca kế hoạch tính tới ngày cuối có số liệu. Dưới 100% là đang chậm so với kế hoạch." },
  { term: "Dự báo cuối tháng", meaning: `Số đã có + giờ các ca còn trong lịch × ${platformText("GMV/giờ", "all")} gần đây. Thử lại trên T7–T8: lệch khoảng ±8%.` },
  { term: "File Ads (Campaign overview)", meaning: `File TikTok Ads (${platformText("GMV", "all")} Max) theo ngày của cả cửa hàng: chi phí, đơn SKU, doanh thu gộp. Tải ở Nhập Ads, mỗi tháng một file. ROI = doanh thu gộp ÷ chi phí. Doanh thu gộp tính trước huỷ/hoàn nên có thể lớn hơn ${platformText("GMV", "all")} của shop — không lấy làm % ${platformText("GMV", "all")}.` },
  { term: "Phát hành report", meaning: "Gửi Report Tháng cho brand xem. Từ lúc đó số và lịch của tháng bị khoá tới khi thu hồi." },
  { term: "Agency / Brand Workspace", meaning: "Agency: nhìn mọi brand (chọn ở góc trên bên trái). Brand: mọi màn của riêng một brand — Dashboard, Lịch, Report, Dữ Liệu Gốc…" }
];

export const GlossaryDialog: React.FC<Props> = ({ currentRole, onClose }) => {
  const [tab, setTab] = useState<"steps" | "terms" | "metrics">("steps");
  useEscapeKey(true, onClose);
  const steps = currentRole === "talent" ? TALENT_STEPS : OPS_STEPS;
  const tabCls = (on: boolean) => `px-3 py-1.5 rounded-lg text-xs font-bold ${on ? "bg-[var(--accent)] text-white" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`;
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Từ điển và cách dùng"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 p-4 border-b border-[var(--border)]">
          <h2 className="font-bold text-[var(--text)] flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[var(--accent-text)]" /> Từ điển và cách dùng
          </h2>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]" aria-label="Đóng">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex gap-1 p-2 border-b border-[var(--border)]">
          <button className={tabCls(tab === "steps")} onClick={() => setTab("steps")}>Việc trong tháng</button>
          <button className={tabCls(tab === "terms")} onClick={() => setTab("terms")}>Từ ngữ</button>
          <button className={tabCls(tab === "metrics")} onClick={() => setTab("metrics")}>Chỉ số</button>
        </div>
        <div className="overflow-y-auto p-4 text-xs text-[var(--text)]">
          {tab === "steps" && (
            <ol className="space-y-3">
              {steps.map((s, i) => (
                <li key={s.step} className="flex gap-3">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-[var(--accent)]/20 text-[var(--accent-text)] font-bold flex items-center justify-center">{i + 1}</span>
                  <div>
                    <p className="font-bold">{s.step}</p>
                    <p className="text-[var(--text-muted)]">Ở màn: {s.where}</p>
                    {s.why && <p className="text-[var(--text-faint)]">{s.why}</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
          {tab === "terms" && (
            <dl className="space-y-3">
              {TERMS.map((t) => (
                <div key={t.term}>
                  <dt className="font-bold">{t.term}</dt>
                  <dd className="text-[var(--text-muted)]">{t.meaning}</dd>
                </div>
              ))}
            </dl>
          )}
          {tab === "metrics" && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
              {Object.entries(METRIC_HINT).map(([name, hint]) => (
                <div key={name}>
                  <dt className="font-bold">{name}</dt>
                  <dd className="text-[var(--text-muted)]">{hint}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </div>
  );
};
