import { platformText } from "../../lib/metricGlossary";
import React from "react";
import { Building2, CheckCircle2, Clock, LucideIcon, Mic, Target, Users, XCircle } from "lucide-react";
import { Brand, LiveSession, ShiftSlot, Talent } from "../../types";
import { talentShortName } from "../../lib/talentName";
import { durationDeviationInfo, hasSessionData, minutesLabel, targetPct } from "../../lib/sessionStatus";
import { clockAtOffset, hasStaffSegments, roleTimeline, segmentsOfRole } from "../../lib/staffSegments";
import { BrandTheme } from "../../lib/brandTheme";
import { getBrandLogoAsset } from "../../lib/brandLogos";
import { getBrandEmoji } from "../../lib/brandIcons";
import { fmtVndShort, fmtVndFull } from "../../lib/format";
import { PlatformLogo } from "./PlatformLogo";

// Thẻ ca trên MỌI lịch (Agency tháng/tuần/ngày, Brand, Nhân sự ca) — một thiết kế, đã thiết kế lại 07/10:
//   · nền = màu brand pha loãng + viền brand, logo brand 24px là điểm nhấn (không còn gradient đậm nuốt logo);
//   · nền tảng = logo TikTok/Shopee (PlatformLogo), không ghi chữ;
//   · trạng thái = biểu tượng (tích xanh xong / X đỏ huỷ / chấm LIVE / đồng hồ chờ đăng ký), không còn nhãn chữ XONG/HUỶ;
//   · Target GMV = viên thuốc đặc màu "mực" của brand (BrandTheme.ink) để không chìm trên nền thẻ.
// CSS (bố cục theo độ rộng của chính thẻ — container query) ở src/index.css, khối `.sc`.
//
// Component CHỈ trình bày: mọi dữ liệu (giờ, host, GMV...) do call-site tính rồi truyền vào. Không còn giới hạn
// số chip ("+N"): chip tự xuống dòng, ô lịch cao ra theo số thẻ — thiếu thông tin trên thẻ là lỗi, không phải
// đánh đổi. **Mở rộng thông tin sau này** (PCU, co-host thứ hai...) → thêm phần tử vào mảng `meta`.
export interface SessionCardMeta {
  icon?: LucideIcon;
  label: string;
  /** Tooltip riêng cho chip (vd tên host đầy đủ khi label đã rút gọn). */
  title?: string;
  /** Chip cảnh báo (đỏ): thiếu người, v.v. — thứ ops phải xử lý, khác chip tên người. */
  warn?: boolean;
  /** Chip của chính người đang xem (app talent: "Bạn") — nền đảo màu để thấy ngay ca mình trên lịch toàn agency. */
  me?: boolean;
  /** Vai có đổi người / vào muộn: vẽ bảng "giờ vào · tên · làm bao lâu" thay cho chip (`label` chỉ còn là tóm tắt tên). */
  rows?: SessionCardSegRow[];
}

export interface SessionCardSegRow {
  time: string;
  name: string;
  dur: string;
  title: string;
  /** Khoảng chưa có người. */
  gap?: boolean;
  me?: boolean;
}

export type SessionCardTone = "live" | "upcoming" | "completed" | "cancelled" | "pending";

interface SessionEventCardProps {
  theme: BrandTheme;
  /** Brand để vẽ logo ảnh thật; brand chưa có file logo thì rơi về emoji. */
  brand?: Pick<Brand, "name" | "logo"> | null;
  brandName: string;
  /** Giờ bắt đầu/kết thúc tách riêng: thẻ vi mô (<=100px, ca 1 tiếng trên lịch Ngày) chỉ hiện giờ bắt đầu. */
  startTime: string;
  endTime: string;
  /** Tên phiên — chỉ hiện từ thẻ "vừa" (>=200px) trở lên. */
  title?: string;
  /** Nền tảng — vẽ logo ở góc phải hàng đầu. */
  platform?: LiveSession["platform"];
  meta?: SessionCardMeta[];
  /** Target GMV — viên thuốc màu riêng cuối thẻ. Không truyền = không hiện (ca chờ đăng ký chưa có target, role brand). */
  targetGmv?: number;
  /** GMV hoà vốn cả ca (lib/breakEven.ts, chỉ account % NMV) — dòng "Hoà vốn" ngay dưới Target. Không truyền = không hiện. */
  breakEvenGmv?: number;
  /** Trạng thái: live | completed (tích xanh) | cancelled (X đỏ, giờ gạch, mờ) | pending (đồng hồ, kèm viền đứt) | upcoming (không dấu). */
  tone?: SessionCardTone;
  /** Ca chờ đăng ký: viền đứt + nền nhạt hơn để phân biệt với phiên đã chốt cùng brand. */
  pending?: boolean;
  /** Thời lượng live lệch kế hoạch (từ durationDeviationInfo): OT (tím đặc) / off sớm (viền đỏ rỗng) ở hàng đầu thẻ. `prefix` ("OT ", "Off ") ẩn ở thẻ hẹp. */
  durationBadge?: { kind: "ot" | "early"; prefix: string; value: string; title: string };
  /** Room bật trễ (chỉ ca đầu chuỗi, user 01/12): `lost` = trễ không bù (mất giờ) — khi đó thay luôn huy hiệu Off. */
  lateBadge?: { value: string; lost: boolean; title: string };
  /** Ca đã xong: viên Target thành 3 phần "% | GMV thực đạt | ◎ target" (màu % theo `level`). Chỉ có hiệu lực khi có `targetGmv`. */
  pctBadge?: { label: string; level: "hit" | "mid" | "low"; actualGmv: number; title: string };
  /** GMV thực đạt khi ca KHÔNG có target (app talent xem lại tháng cũ — xem buildResultGmv): viên sáng một phần. Có target thì bỏ qua. */
  resultGmv?: number;
  /** Đang bị kéo (drag) — làm mờ card gốc. */
  dragging?: boolean;
  draggable?: boolean;
  tooltip?: string;
  onClick?: (e: React.MouseEvent) => void;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
  className?: string;
  /** Thẻ cao đúng bằng ô cha (lịch Ngày: mọi thẻ cùng một chiều cao, Target GMV ghim đáy) thay vì cao theo nội dung. */
  fill?: boolean;
}

const STATUS_TEXT: Record<SessionCardTone, string | undefined> = {
  live: "Đang live",
  upcoming: undefined,
  completed: "Đã xong",
  cancelled: "Đã huỷ",
  pending: "Chờ đăng ký"
};

const StatusIcon: React.FC<{ tone: SessionCardTone }> = ({ tone }) => {
  const label = STATUS_TEXT[tone];
  if (tone === "live") {
    return (
      <span className="sc-live" title={label} role="img" aria-label={label}>
        <b>LIVE</b>
      </span>
    );
  }
  if (tone === "completed") return <CheckCircle2 className="sc-st text-emerald-600 dark:text-emerald-400" strokeWidth={2.4} aria-label={label} role="img"><title>{label}</title></CheckCircle2>;
  if (tone === "cancelled") return <XCircle className="sc-st text-rose-600 dark:text-rose-400" strokeWidth={2.4} aria-label={label} role="img"><title>{label}</title></XCircle>;
  if (tone === "pending") return <Clock className="sc-st text-[var(--text-muted)]" strokeWidth={2.4} aria-label={label} role="img"><title>{label}</title></Clock>;
  return null;
};

export const SessionEventCard: React.FC<SessionEventCardProps> = ({
  theme,
  brand,
  brandName,
  startTime,
  endTime,
  title,
  platform,
  meta = [],
  targetGmv,
  breakEvenGmv,
  tone = "upcoming",
  pending,
  dragging,
  draggable,
  tooltip,
  onClick,
  onDragStart,
  onDragEnd,
  className = "",
  fill,
  durationBadge,
  lateBadge,
  pctBadge,
  resultGmv
}) => {
  const logo = getBrandLogoAsset(brand ?? { name: brandName });
  const style = {
    "--b": theme.accent,
    "--pbg": theme.ink,
    "--pfg": "#ffffff",
    "--pbg-d": theme.inkDark,
    "--pfg-d": theme.inkDarkOn,
    opacity: dragging ? 0.3 : undefined
  } as React.CSSProperties;
  const isPending = pending || tone === "pending";
  const shownTone: SessionCardTone = isPending && tone === "upcoming" ? "pending" : tone;

  const showDur = !!durationBadge && !(lateBadge?.lost && durationBadge.kind === "early");
  const pctWidth = pctBadge ? Math.min(100, Math.max(0, parseInt(pctBadge.label, 10) || 0)) : 0;

  return (
    <div className={`sc-wrap${fill ? " sc-wrap-fill" : ""}`}>
      <div
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={onClick}
        title={tooltip ?? `${brandName}${platform ? ` · ${platform}` : ""}`}
        data-tone={tone}
        data-pending={isPending ? "true" : undefined}
        data-clickable={onClick || draggable ? "true" : undefined}
        data-draggable={draggable ? "true" : undefined}
        style={style}
        className={`sc${fill ? " sc-fill" : ""} ${className}`}
      >
        {/* Tầng 1: Đầu ca — luôn gọn đúng 1 hàng (Logo + Giờ · Sàn + Trạng thái). */}
        <div className="sc-head">
          {logo ? (
            <img className="sc-blogo" data-pad={logo.needsLightChip ? "true" : undefined} src={logo.src} alt={`Logo ${logo.alt}`} loading="lazy" draggable={false} />
          ) : (
            <span className="sc-emoji">{getBrandEmoji(brand ?? { name: brandName, logo: "" })}</span>
          )}
          <span className="sc-time">
            {startTime}
            <span className="sc-te">–{endTime}</span>
          </span>
          <span className="sc-bname">{brandName}</span>
          <span className="sc-badges">
            <PlatformLogo platform={platform} />
            <StatusIcon tone={shownTone} />
          </span>
        </div>

        {/* Tầng 2: Nhân sự (chữ gọn có icon, bỏ hộp xám dày; đổi người giữ bảng thẳng cột). */}
        {meta.length > 0 && (
          <div className="sc-who">
            {meta.map((m, i) =>
              m.rows ? (
                <div key={i} className="sc-seg" title={m.title}>
                  {m.icon && <m.icon className="sc-seg-icon" aria-hidden />}
                  {m.rows.map((r) => (
                    <div key={r.time} className="sc-seg-row" title={r.title}>
                      <time>{r.time}</time>
                      <span data-gap={r.gap ? "true" : undefined} data-me={r.me ? "true" : undefined}>{r.name}</span>
                      <em>{r.dur}</em>
                    </div>
                  ))}
                </div>
              ) : (
                <span key={i} title={m.title ?? m.label} className="sc-chip" data-warn={m.warn ? "true" : undefined} data-me={m.me ? "true" : undefined}>
                  {m.icon && <m.icon aria-hidden />}
                  <span>{m.label}</span>
                </span>
              )
            )}
          </div>
        )}

        {/* Dòng lệch giờ / trễ (chỉ hiện khi có, gọn nhẹ không đẩy hàng đầu xuống dòng). */}
        {(lateBadge || showDur) && (
          <div className="sc-alerts">
            {lateBadge && (
              <span className="sc-dur sc-late" data-kind={lateBadge.lost ? "late-lost" : "late"} title={lateBadge.title}>
                <span className="sc-late-pre">Trễ </span>
                {lateBadge.value}
              </span>
            )}
            {showDur && durationBadge && (
              <span className="sc-dur" data-kind={durationBadge.kind} title={durationBadge.title}>
                <span className="sc-dur-pre">{durationBadge.prefix}</span>
                {durationBadge.value}
              </span>
            )}
          </div>
        )}

        {/* Tầng 3: GMV / Target full-width + thanh tiến độ 3px. */}
        {(!!targetGmv || resultGmv !== undefined || title) && (
          <div className="sc-foot">
            {title && <span className="sc-title">{title}</span>}
            {!targetGmv && resultGmv !== undefined && (
              <span className="sc-pill sc-pill-result" title={`GMV thực đạt: ${fmtVndFull(resultGmv)}`}>
                {fmtVndShort(resultGmv)}
              </span>
            )}
            {!!targetGmv && (
              pctBadge ? (
                <div className="sc-metric" data-level={pctBadge.level} title={`${pctBadge.title} · ${platformText("Target GMV", platform === "Website" ? null : platform)}: ${fmtVndFull(targetGmv)}`}>
                  <div className="sc-metric-row">
                    <span className="sc-metric-vals">
                      <b>{fmtVndShort(pctBadge.actualGmv)}</b>
                      <i>/ {fmtVndShort(targetGmv)}</i>
                    </span>
                    <em className="sc-metric-pct" data-level={pctBadge.level}>{pctBadge.label}</em>
                  </div>
                  <div className="sc-bar" aria-hidden>
                    <span style={{ width: `${pctWidth}%` }} data-level={pctBadge.level} />
                  </div>
                </div>
              ) : (
                <span className="sc-pill" title={`${platformText("Target GMV", platform === "Website" ? null : platform)}: ${fmtVndFull(targetGmv)}`}>
                  <Target className="sc-tg" strokeWidth={2.4} aria-label="Target" />{fmtVndShort(targetGmv)}
                </span>
              )
            )}
          </div>
        )}
        {!!breakEvenGmv && (
          <div className="sc-be" title={`GMV để doanh thu agency của ca = công host + trợ đã xếp + phí quản lý account (ước): ${fmtVndFull(breakEvenGmv)}. Mức tham chiếu, không phải target.`}>
            <span>Hoà vốn</span>
            <b>{fmtVndShort(breakEvenGmv)}</b>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Map dữ liệu thật → props card. Để ở đây (không lặp ở từng calendar) để Agency
// và Brand Workspace luôn hiện cùng một bộ thông tin trên cùng một session.
// ---------------------------------------------------------------------------

export const SESSION_TONE: Record<LiveSession["status"], SessionCardTone> = {
  "Live Now": "live",
  Upcoming: "upcoming",
  Completed: "completed",
  Cancelled: "cancelled"
};

// Tên trên chip: nickname ops đặt (0087) nếu tra được talent, không thì cắt 2 từ cuối họ tên
// (Nguyễn Thị Mai Anh → Mai Anh) — xem lib/talentName.ts.
type TalentLookup = (id: string | undefined) => Pick<Talent, "name" | "nickname"> | undefined;

/** Huy hiệu OT / off sớm theo thời lượng live — chỉ agency (liên quan tính công). Giờ vào/ra thật trong tooltip là giờ của room trong file. */
export const buildDurationBadge = (s: LiveSession, viewerRole?: "agency" | "brand"): SessionEventCardProps["durationBadge"] => {
  if (viewerRole === "brand") return undefined;
  const dev = durationDeviationInfo(s);
  if (!dev) return undefined;
  const ot = dev.kind === "ot";
  const window = dev.actualStart && dev.actualEnd ? `Room ${dev.actualStart}–${dev.actualEnd}. ` : "";
  return {
    kind: dev.kind,
    prefix: ot ? "OT " : "Off ",
    value: `${ot ? "+" : "−"}${minutesLabel(dev.minutes)}`,
    title: `${ot ? "Live quá giờ" : "Live thiếu giờ"} ${dev.minutes} phút: ${minutesLabel(dev.liveMinutes)} thật / ${minutesLabel(dev.plannedMinutes)} kế hoạch. ${window}(${dev.declared ? "theo Report ca" : "theo file số liệu"})`
  };
};

/**
 * Huy hiệu "Trễ" (user 01/12) — chỉ agency, chỉ ca bật room trễ (ca đầu chuỗi, `lateStart` từ useLateStarts; ca nối sau lùi theo
 * không có). Trễ mà giao đúng giờ (report.lateMinutes > 0, trừ giờ) ⇒ cam "Trễ −X" và thay huy hiệu Off; còn lại xám "Trễ X" chỉ để biết.
 */
export const buildLateBadge = (s: LiveSession, lateStart: number | undefined, viewerRole?: "agency" | "brand"): SessionEventCardProps["lateBadge"] => {
  if (viewerRole === "brand" || s.status === "Cancelled" || s.isBackfill) return undefined;
  const lost = s.report?.lateMinutes ?? 0;
  if (lost > 0) {
    return { value: `−${minutesLabel(lost)}`, lost: true, title: `Trễ không bù: trừ ${lost} phút giờ ca` };
  }
  if (!lateStart || lateStart <= 0) return undefined;
  return { value: minutesLabel(lateStart), lost: false, title: `Room bật trễ ${lateStart} phút so với lịch` };
};

/** Phần % Target + GMV thực đạt của viên Target — chỉ agency, ca đã xong có số liệu và có target (xem targetPct). */
export const buildPctBadge = (s: LiveSession, viewerRole?: "agency" | "brand"): SessionEventCardProps["pctBadge"] => {
  if (viewerRole === "brand") return undefined;
  const t = targetPct(s);
  if (!t) return undefined;
  return { label: `${t.pct}%`, level: t.level, actualGmv: s.actualGmv ?? 0, title: `% Target${s.boostTarget ? " đề xuất (ca tăng cường — không thuộc target tháng)" : ""}: ${fmtVndFull(s.actualGmv ?? 0)} / ${fmtVndFull(s.targetGmv)}` };
};

/** GMV thực đạt của ca đã xong nhưng không có target (app talent chỉ nạp target từ đầu tháng trước) — để xem lại tháng cũ vẫn thấy kết quả. */
export const buildResultGmv = (s: LiveSession): number | undefined =>
  s.status === "Completed" && s.monthPublished !== false && !s.excludedFromReports && !(s.targetGmv > 0) && hasSessionData(s) ? s.actualGmv ?? 0 : undefined;

/** Chip Host + Trợ live. Target GMV KHÔNG nằm trong danh sách này — nó có viên thuốc riêng cuối thẻ (prop
 * `targetGmv` của SessionEventCard, đổ trực tiếp từ `s.targetGmv` ở call-site).
 * GMV thực đạt cũng nằm trong viên đó (`pctBadge`, user 23/12), không phải chip ở đây. */
export const buildSessionMeta = (
  s: LiveSession,
  lookup?: TalentLookup,
  /** Cách nhìn của người đang xem. "brand" bỏ các chip là chuyện nội bộ agency — xem ghi chú dưới. */
  viewerRole?: "agency" | "brand",
  /** Talent đang xem (app talent): chip của chính họ ghi "Bạn" và đảo màu. */
  meId?: string
): SessionCardMeta[] => {
  // Nền tảng KHÔNG nằm trong meta nữa — thẻ vẽ logo sàn qua prop `platform`.
  const meta: SessionCardMeta[] = [];
  // Một vai có thể do nhiều người đứng nối nhau (đổi người giữa ca, 0138): thẻ vẽ bảng giờ vào · tên · số giờ (`rows`, 15/12).
  const roleChip = (role: "host" | "co_host", icon: LucideIcon, fallbackName: string, fallbackId: string | undefined, roleLabel: string): SessionCardMeta | null => {
    if (hasStaffSegments(s, role)) {
      const segs = segmentsOfRole(s, role);
      const names = segs.map((g) => (meId && g.talentId === meId ? "Bạn" : talentShortName(lookup?.(g.talentId), g.talentName)));
      const label = names.filter((n, i) => n !== names[i - 1]).join(" → ");
      const title = `${roleLabel}: ${segs.map((g) => `${g.talentName || "?"} ${clockAtOffset(s, g.fromMin)}–${clockAtOffset(s, g.toMin)}`).join(" → ")}`;
      const rows = roleTimeline(s, role)?.map((g): SessionCardSegRow => {
        const gap = !g.talentId;
        const me = !!meId && g.talentId === meId;
        const dur = minutesLabel(g.toMin - g.fromMin);
        const who = gap ? "chưa có người" : g.talentName || "?";
        return {
          time: clockAtOffset(s, g.fromMin),
          name: gap ? "trống" : me ? "Bạn" : talentShortName(lookup?.(g.talentId!), g.talentName),
          dur,
          title: `${roleLabel}: ${who} ${clockAtOffset(s, g.fromMin)}–${clockAtOffset(s, g.toMin)} (${dur})`,
          gap,
          me
        };
      });
      return label ? { icon, label, title, rows, me: !!meId && segs.some((g) => g.talentId === meId) } : null;
    }
    if (!fallbackName) return null;
    const me = !!meId && fallbackId === meId;
    return { icon, label: me ? "Bạn" : talentShortName(lookup?.(fallbackId), fallbackName), title: `${roleLabel}: ${fallbackName}`, me };
  };
  const host = roleChip("host", Mic, s.hostName, s.hostId, "Host");
  if (host) meta.push(host);
  // Ca sắp/đang diễn ra mà chưa có host: chip đỏ để ops quét lịch thấy chỗ hở (trước đây thẻ chỉ trống, nhìn như bình thường).
  // Brand không thấy: chuyện xếp người là của agency.
  else if (viewerRole !== "brand" && (s.status === "Upcoming" || s.status === "Live Now")) {
    meta.push({ icon: Mic, label: "Chưa có host", title: "Ca này chưa xếp host", warn: true });
  }
  // Trợ live là nhân sự nội bộ agency bố trí, không phải thứ brand mua. SessionWindow đã giấu chip
  // này (và cả studio + Target GMV) với role brand từ trước — lịch thì không, nên cùng một ca hiện
  // hai kiểu ở hai màn. Audit 2026-09-22 chọn theo SessionWindow: nó là màn chi tiết, lập trường ở
  // đó mới là lập trường đã cân nhắc.
  if (viewerRole !== "brand") {
    const co = roleChip("co_host", Users, s.coHostName, s.coHostId, "Trợ live");
    if (co) meta.push(co);
  }
  return meta;
};

/** Ca chờ đăng ký chưa có host — phòng + ghi chú điều phối (nền tảng là logo ở góc thẻ). */
export const buildSlotMeta = (sl: ShiftSlot, viewerRole?: "agency" | "brand"): SessionCardMeta[] => {
  const meta: SessionCardMeta[] = [];
  // Phòng live + ghi chú điều phối là chuyện bố trí nội bộ, cùng lý do với chip trợ live ở
  // buildSessionMeta bên trên.
  if (sl.studioName && viewerRole !== "brand") {
    meta.push({ icon: Building2, label: sl.studioName.split(" - ")[0], title: `Studio: ${sl.studioName}` });
  }
  if (sl.notes && viewerRole !== "brand") meta.push({ label: sl.notes, title: sl.notes });
  return meta;
};
