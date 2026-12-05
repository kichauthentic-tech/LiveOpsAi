import { supabase } from "../supabaseClient";
import { BrandContract, BrandMonthlyCommitment } from "../../types";
import { contractsFromTerms } from "../commercial/terms";
import { fetchTermsPeriods } from "./brandTerms";
import { prefetchable } from "./prefetch";
import { platformOf, type ReportPlatform } from "../reportPlatform";

// Lớp cam kết hợp đồng (migration 0081). RLS chỉ mở cho ceo/admin/operations — talent và role
// brand query thẳng 2 bảng này sẽ ra rỗng chứ không ra lỗi, nên đừng dựa vào "fetch được = có
// quyền" ở phía UI, luôn gate bằng nav perm như các module thương mại khác.

interface DbBrandMonthlyCommitment {
  id: string;
  brand_id: string;
  contract_id: string | null;
  period_month: string;
  committed_hours: number;
  committed_gmv: number | null;
  platform?: ReportPlatform | null;
  is_override: boolean;
  note: string | null;
}

function commitmentFromDb(row: DbBrandMonthlyCommitment): BrandMonthlyCommitment {
  return {
    id: row.id,
    brandId: row.brand_id,
    contractId: row.contract_id ?? undefined,
    periodMonth: row.period_month,
    platform: platformOf(row),
    committedHours: row.committed_hours,
    committedGmv: row.committed_gmv ?? undefined,
    isOverride: row.is_override,
    note: row.note ?? undefined
  };
}

// 05/12: hợp đồng = các bản điều khoản (brand_service_terms) — bảng brand_contracts không còn đọc/ghi (giờ + GMV cam kết đã
// chép vào bản điều khoản ở 0242). Bảng chưa có (0191 chưa chạy) ⇒ rỗng.
export async function fetchBrandContracts(): Promise<BrandContract[]> {
  return contractsFromTerms((await fetchTermsPeriods()) ?? []);
}

export async function fetchBrandMonthlyCommitments(): Promise<BrandMonthlyCommitment[]> {
  const { data, error } = await supabase
    .from("brand_monthly_commitments")
    .select("*")
    .order("period_month", { ascending: true });
  if (error) throw error;
  return ((data as DbBrandMonthlyCommitment[]) ?? []).map(commitmentFromDb);
}

// Ghi cam kết của MỘT tháng — chỉ Kế Hoạch Tháng / Mở lịch tháng gọi. `isOverride` do NƠI GỌI tính bằng cách so với bản hợp
// đồng phủ tháng đó: khác ⇒ true (thắng hợp đồng), bằng ⇒ false (hợp đồng thắng — sửa hợp đồng ở CRM thì tháng này đổi theo).
// Không có hợp đồng ⇒ nơi gọi truyền true. contract_id luôn null từ 05/12 (bản hợp đồng không nằm ở brand_contracts nữa).
export async function upsertMonthlyCommitment(input: {
  brandId: string;
  periodMonth: string;
  platform?: ReportPlatform;
  committedHours: number;
  committedGmv?: number;
  isOverride: boolean;
  note?: string;
}): Promise<BrandMonthlyCommitment> {
  const { data, error } = await supabase
    .from("brand_monthly_commitments")
    .upsert(
      {
        brand_id: input.brandId,
        period_month: input.periodMonth,
        platform: platformOf(input),
        committed_hours: input.committedHours,
        committed_gmv: input.committedGmv ?? null,
        contract_id: null,
        note: input.note || null,
        is_override: input.isOverride
      },
      { onConflict: "brand_id,period_month,platform" }
    )
    .select()
    .single();
  if (error) throw error;
  return commitmentFromDb(data as DbBrandMonthlyCommitment);
}


// ---------------------------------------------------------------------------
// Đường đọc cho Brand Workspace (migration 0108)
// ---------------------------------------------------------------------------
// Role `brand` KHÔNG có policy nào trên `brand_contracts`/`brand_monthly_commitments` (0081 khoá ở
// ceo/admin/ops, và 0108 cố ý không nới), nên 2 hàm fetch bên trên trả về mảng rỗng cho họ. Đường
// đọc duy nhất của brand là view `brand_commitment_progress` — nó đã bỏ sẵn cột `note` (ghi chú
// nội bộ agency) và tự lọc theo brand đang đăng nhập.
//
// ops đọc view này được luôn, và thấy MỌI brand — cố ý, để mở Brand Workspace hộ khách qua
// switcher là thấy đúng cái khách thấy.
export interface BrandCommitmentRow {
  brandId: string;
  periodMonth: string;
  platform: ReportPlatform;
  committedHours: number;
  committedGmv?: number;
  isOverride: boolean;
  contractCode?: string;
  contractStartMonth?: string;
  contractEndMonth?: string;
}

interface DbBrandCommitmentRow {
  brand_id: string;
  period_month: string;
  platform?: ReportPlatform | null;
  committed_hours: number | string | null;
  committed_gmv: number | string | null;
  is_override: boolean | null;
  contract_code: string | null;
  contract_start_month: string | null;
  contract_end_month: string | null;
}

// Postgres `numeric` về PostgREST là STRING, không phải number — cộng thẳng sẽ nối chuỗi.
const num = (v: number | string | null): number => (v == null ? 0 : typeof v === "number" ? v : Number(v) || 0);

export async function fetchBrandCommitmentProgress(brandId: string): Promise<BrandCommitmentRow[]> {
  const { data, error } = await supabase
    .from("brand_commitment_progress")
    .select("*")
    .eq("brand_id", brandId)
    .order("period_month", { ascending: true });
  if (error) throw error;
  return ((data as DbBrandCommitmentRow[]) ?? []).map((r) => ({
    brandId: r.brand_id,
    periodMonth: r.period_month,
    platform: platformOf(r),
    committedHours: num(r.committed_hours),
    committedGmv: r.committed_gmv == null ? undefined : num(r.committed_gmv),
    isOverride: !!r.is_override,
    contractCode: r.contract_code ?? undefined,
    contractStartMonth: r.contract_start_month ?? undefined,
    contractEndMonth: r.contract_end_month ?? undefined
  }));
}

// Lượt đọc nạp-trước-được (lib/db/prefetch.ts) — định nghĩa MỘT chỗ cạnh hàm db để mọi màn dùng chung đúng key.
export const contractsRead = prefetchable("brandContracts", fetchBrandContracts);
export const commitmentsRead = prefetchable("monthlyCommitments", fetchBrandMonthlyCommitments);
export const commitmentProgressRead = prefetchable("commitmentProgress", fetchBrandCommitmentProgress);
