# Audit Backlog — Bảo mật, Hiệu suất & Kiến trúc (2026-12-29)

Tài liệu này lưu lại các phát hiện **ngoài phạm vi UI/UX** từ đợt audit tổng thể ngày 29/12/2026 để xử lý dần ở các PR tiếp theo (PR `fix/ui-ux-audit` chỉ xử lý hạng mục UI/UX & Layout).

> Không ghi số liệu kinh doanh, tài khoản thật hay giá trị biến môi trường vào file này.

---

## P0 — Ưu tiên cao (nên làm sớm)

### Bảo mật & Xử lý lỗi
- [ ] **Same-origin Stored XSS khi mở toàn màn hình file Gantt `.html`** — `src/components/brand-workspace/BrandScheme.tsx:81-86`, `src/lib/db/brandGanttFiles.ts:34-42`
  - `openFull` tạo `blob:` URL cùng origin rồi gọi `window.open(...)`, mất cơ chế cách ly `sandbox` đang dùng ở `<iframe>` inline.
  - **Cách sửa:** Mở modal toàn màn hình chứa `<iframe srcDoc={file.html} sandbox="allow-scripts allow-popups" />` hoặc tải xuống dạng attachment.
- [ ] **Stored XSS qua `dangerouslySetInnerHTML` ở bảng Shopee Ads** — `src/components/brand-workspace/report/ShopeeAdsPage.tsx:18, 122-138, 207`, `src/components/brand-workspace/report/demoCharts.ts:8`
  - Tên chiến dịch/từ khoá/objective/bidding/status từ CSV/Excel import đi thẳng vào HTML string không qua `esc()`; `esc()` trong `demoCharts.ts:8` thiếu escape `"` (`&quot;`) và `'` (`&#39;`).
  - **Cách sửa:** Bổ sung escape `"`/`'` vào `esc()` và bọc `esc(...)` cho mọi trường import trong `ShopeeAdsPage.tsx` (hoặc chuyển `DemoTable` sang JSX).
- [ ] **Trạng thái `Inactive` ("Tạm khoá") chỉ mang tính hiển thị** — `src/components/UserRoleSettings.tsx:966-971`, `src/server/createApp.ts:95-129`, `src/hooks/useAuth.tsx:53-62`
  - `profiles.status = 'Inactive'` chưa được kiểm tra ở middleware Express, client auth, hay RLS helper.
  - **Cách sửa:** Kiểm tra `status === 'Active'` trong `authUserOf`/`requireRoleCaller`, ban user qua `supabaseAdmin.auth.admin.updateUserById` khi khoá, đăng xuất ở client nếu không Active, và thêm điều kiện vào RLS helper (`current_user_role()`).
- [ ] **Fail-open khi kiểm tra role đích ở `DELETE /api/admin/users/:id` và `requireManageTarget`** — `src/server/createApp.ts:337-340, 396-401`
  - Không kiểm tra `{ error }` khi query `profiles.role`; nếu DB lỗi tạm thời thì `target` là `null` và request vẫn chạy tiếp.
  - **Cách sửa:** Kiểm tra `targetErr` (trả `500`) và `!target` (trả `404`), dùng chung `requireManageTarget` cho route `DELETE`.

### Công cụ & Hiệu suất cốt lõi
- [ ] **Sửa `npm run lint` đang lỗi trên máy có git worktrees** — `eslint.config.js:18-21`
  - Chưa ignore `.claude/worktrees/**` và thiếu `parserOptions.tsconfigRootDir` → báo lỗi parsing hàng loạt khi có worktree phụ.
  - **Cách sửa:** Thêm `".claude/worktrees/**"` vào `ignores` và set `tsconfigRootDir: import.meta.dirname`.
- [ ] **PostgREST cắt im lặng ở trần 1.000 dòng** — `src/server/sheetFeed.ts:133-155`, `src/lib/db/sessionTimeChecks.ts:48-61`, `src/lib/db/monthPlans.ts:524`
  - Dùng `.limit(2000)` / `.limit(5000)` / `.limit(1000)` trực tiếp thay vì phân trang.
  - **Cách sửa:** Chuyển qua `fetchAllPages(...)` kèm `.order(...)` có cột phá hoà (`id`/`session_id`).
- [ ] **Over-fetch & truy vấn thiếu chunking ở `monthPlans.ts`** — `src/lib/db/monthPlans.ts:336-343, 524, 560`
  - `fetchBrandLockedPlanSlots` gọi `.select("*,plan:brand_month_plans!inner(*)")` không phân trang; `fetchPlanCoverage` thiếu cột phá hoà; `countRegistrationsBySlot` gọi `.in(...)` không chia chunk.
  - **Cách sửa:** Chỉ select `brand_id,platform,status` từ `plan`, thêm tie-breaker `.order("id")`, chia chunk 150 id cho `.in(...)`.
- [ ] **Giới hạn `express.json()` mặc định 100 KB xung đột với AI routes** — `src/server/createApp.ts:63-69`, `src/server/askData.ts:22`, `src/server/rosterChat.ts:17`
  - AI routes cho phép 160K–400K ký tự nhưng parser chặn ở 100 KB với lỗi HTML 413.
  - **Cách sửa:** Đặt `limit: "1mb"` (hoặc `"512kb"`) rõ ràng và trả JSON error nhất quán cho `entity.too.large`.
- [ ] **Phân trang bảng `BrandDataRaw` & debounce ô tìm kiếm** — `src/components/brand-workspace/BrandDataRaw.tsx:329-333, 617-621`
  - Render thẳng toàn bộ `filteredRows` (có thể >1.000 dòng × 175 cột) và filter mọi cột trên từng phím gõ.
  - **Cách sửa:** Phân trang 50–100 dòng/trang + `useDeferredValue`/debounce 200ms.
- [ ] **Đưa parse Excel/CSV sang Web Worker** — `src/lib/dataraw/parseDataRawExcel.ts:87-95`, `src/components/brand-workspace/BrandPricePlan.tsx:88-117`
  - `XLSX.read` + `sheet_to_json` chạy đồng bộ trên main thread gây đơ UI với file lớn.

---

## P1 — Ưu tiên trung bình

### Bảo mật & Độ tin cậy API
- [ ] **Thêm Security Headers** (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `Permissions-Policy`, CSP) — `vercel.json:14-24`, `src/server/createApp.ts:55-68`.
- [ ] **Sửa Auth-before-data ở `GET /api/admin/ai-agent-prompts`** — `src/server/createApp.ts:390-395` (không query DB bằng `service_role` trước khi xác thực admin).
- [ ] **Gắn rate limiting cho `/api/ai/ask`, `/api/gemini/match-talents`, `/api/admin/*` + dọn `rateLimitBuckets` + `trust proxy`** — `src/server/createApp.ts:460-476, 843`, `src/server/askData.ts:116`.
- [ ] **Kiểm tra allowlist cho `redirectTo`** ở `/api/admin/users/invite` — `src/server/createApp.ts:216-220`.
- [ ] **Thêm timeout cho Gemini (`/api/gemini/match-talents`) và TikTok OAuth `fetch`** — `src/server/createApp.ts:578-580, 878-882`.
- [ ] **Validate input/output AI & UUID/độ dài cho route admin** — `src/server/createApp.ts:843-885`.
- [ ] **Thêm `.catch()` cho `setSession`/`getSession`** — `src/hooks/useAuth.tsx:103-114` (tránh kẹt `loading = true`).
- [ ] **Kiểm tra `pg_proc` cho hàm `SECURITY DEFINER` cũ (migrations `0001`–`0061`) thiếu `SET search_path`** và tạo migration ghim bổ sung.

### Hiệu suất & Bundle
- [ ] **Giảm over-fetching lúc đăng nhập** — `src/hooks/useWorkspaceData.ts:304-397, 658-677`, `src/lib/db/brandSkus.ts:43-56` (gate theo role/tab cho `fetchBoostTargets`, `fetchSessionFinances`, `fetchTalentRateHistory`, `fetchBrandPlatformRateHistory`, `fetchEquipments`, `fetchAllMonthlyReports`, `completePastSessions`; lọc `fetchBrandSkus` theo `brandId`).
- [ ] **Giới hạn cửa sổ lịch sử ca mặc định cho non-talent** — `src/hooks/useWorkspaceData.ts:364-396` (nạp 6–12 tháng gần nhất + tải thêm khi cần).
- [ ] **Cấu hình `manualChunks` trong `vite.config.ts`** (entry chunk hiện ~725 KB raw / ~220 KB gzip).
- [ ] **Đánh giá hợp nhất 2 thư viện Excel** (`exceljs` 918 KB + `xlsx` 488 KB) — `package.json:21-31`.
- [ ] **Chuyển `useShiftExpectations` xuống `OpsBoard`** — `src/hooks/useShiftExpectations.ts:52-71`, `src/App.tsx:699`.
- [ ] **Phân trang 500 dòng audit log** — `src/components/UserRoleSettings.tsx:855`.
- [ ] **Song song hoá chunk query & bổ sung chunking** — `src/server/sheetFeed.ts:157-205`, `src/lib/db/sessionTimeChecks.ts:74`, `src/server/calendarFeed.ts:254-264`.

---

## P2 — Nợ kỹ thuật & Dọn dẹp

- [ ] **Giảm re-render toàn cây:** tách `nowMs` tick 60s khỏi `useWorkspaceData`, memoize `value` của 4 Context Provider (`SessionActionsContext`, `AuthContext`, `ThemeContext`, `ToastContext`).
- [ ] **Tách dần các "God components":** `src/App.tsx` (2.789 dòng), `MonthPlan.tsx` (1.987), `MonthlyReportTabs.tsx` (1.911), `RosterBoard.tsx` (1.736), `LiveCalendar.tsx` (1.668), `useWorkspaceData.ts` (921), `sessions.ts` (934), `createApp.ts` (905), `types.ts` (848).
- [ ] **Gỡ mutate module-scope trong render (`setDisplayLang`)** — chuyển sang Context (`BrandMonthlyReport.tsx:174`, `App.tsx:214`, `displayLang.ts:8`).
- [ ] **Sửa state/stale closure nhỏ:** `OpsBoard.tsx:417` (`nowMs` cố định lúc mount), `BrandDataRaw.tsx:142` (hardcode default TikTok khi prefetch Shopee), `App.tsx:722-724` (`inScope` ngoài deps).
- [ ] **Gom code lặp:** tách `<ReportShell>` + `useReportNextPlan` cho TikTok/Shopee; gom `prevMonth`/`nextMonth`/`fmtHours`/`fmtPct` (tách rõ `fmtPctRatio` vs `fmtPctValue`).
- [ ] **Dọn type & code chết:** gỡ 3 chỗ `as never`, 6 file `UNUSED FILE` từ `npm run audit:dead` (`ActionPlan.tsx`, `BrandPages.tsx`, `HostPerformancePanel.tsx`, `reportTerms.tsx`, `GoLink.tsx`, `TalentSessionCard.tsx`), và rà lại 64 dead export.
- [ ] **Khắc phục lỗi bảo mật/hiệu suất mức thấp:** ẩn chi tiết nội bộ ở `/api/health`, không trả `error.message` DB thô, fail-closed webhook khi thiếu `rawBody`, `crypto.randomInt` cho `generateTempPassword`, env `APP_URL` cố định cho `calendarFeed`, `disabled={busy}` nút xoá Gantt, prefix `userId` cho fallback `localStorage` của `dashboardNotes`, dynamic import `html-to-image`, nén logo sang WebP + thêm `width`/`height`, xoá cache `useLateStarts` khi đổi user.
