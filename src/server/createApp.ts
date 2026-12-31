import express from "express";
import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { isAliasEmail, isLoginName, loginLabel } from "../lib/loginName.js";
import { registerAskRoute } from "./askData.js";
import { registerRosterChatRoute } from "./rosterChat.js";
import { registerCalendarFeedRoutes } from "./calendarFeed.js";
import { cleanToken, registerSheetFeedRoutes } from "./sheetFeed.js";
import * as Sentry from "@sentry/node";

dotenv.config();

// Raw request body bytes, captured by the express.json() verify hook below for HMAC webhook
// signature verification (see the TikTok webhook route further down). body-parser's `verify`
// callback types `req` as the raw `http.IncomingMessage`, not `express.Request` — augment that
// (Express.Request extends it, so the property is visible there too).
declare module "http" {
  interface IncomingMessage {
    rawBody?: Buffer;
  }
}

// Error tracking (Phase 11) — no-op until SENTRY_DSN is set, same gated pattern as
// GEMINI_API_KEY/TIKTOK_APP_KEY: code runs identically either way, just silently
// skips reporting when unconfigured.
if (process.env.SENTRY_DSN) {
  Sentry.init({ dsn: process.env.SENTRY_DSN, tracesSampleRate: 0.1 });
}
process.on("unhandledRejection", (reason) => {
  if (process.env.SENTRY_DSN) Sentry.captureException(reason);
  console.error("Unhandled Rejection:", reason);
});
process.on("uncaughtException", (error) => {
  if (process.env.SENTRY_DSN) Sentry.captureException(error);
  console.error("Uncaught Exception:", error);
});

// Sinh mật khẩu tạm ngẫu nhiên cho tài khoản talent mới (thay "000000" hardcode — audit
// 2026-09-24). Bỏ ký tự dễ nhầm khi đọc/gõ tay (0/O, 1/l/I) vì ops sẽ đọc chuỗi này cho talent
// qua điện thoại/chat, không phải paste — nhầm 1 ký tự là phải Reset Mật Khẩu lại từ đầu.
function generateTempPassword(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(10);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += chars[bytes[i] % chars.length];
  return out;
}

// Builds the Express app with every API route registered, but no listen()/static
// serving/Vite middleware — those differ between local dev (server.ts) and Vercel
// serverless (api/index.ts), so callers attach what they need after createApp().
export function createApp() {
  const app = express();

  // Capture the raw request body bytes alongside the parsed JSON. Needed for
  // HMAC webhook signature verification (TikTok signs the raw bytes it sent,
  // not a client-side re-serialization of the parsed object — key order/
  // whitespace differences would otherwise make a genuine signature fail,
  // or worse, make a forged one that happens to re-stringify identically
  // pass).
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      }
    })
  );

  // Lazy initialization helper for Gemini
  const getGeminiClient = () => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return null;
    }
    return new GoogleGenAI({ apiKey });
  };

  // Admin Supabase client — uses the service role key, which must only ever live
  // server-side (never VITE_-prefixed, never shipped to the browser). Needed for
  // account-level operations (invite/delete auth users) the anon key can't do.
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseAdmin =
    supabaseUrl && serviceRoleKey
      ? createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
      : null;

  type CallerResult = { userId: string; role?: string; reason?: undefined } | { userId?: undefined; role?: undefined; reason: string };

  // Bearer token → id tài khoản đã đăng nhập (mọi role). `reason` đi thẳng vào body 403 để lỗi cấu
  // hình (sai project Supabase, phiên hết hạn, role chưa set) chẩn đoán được từ client, không cần log.
  const authUserOf = async (req: express.Request): Promise<CallerResult> => {
    if (!supabaseAdmin) return { reason: "server_not_configured" };
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return { reason: "no_token" };
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data.user) return { reason: `invalid_token: ${error?.message || "unknown"}` };
    return { userId: data.user.id };
  };

  // Trả lời khi `requireRoleCaller`/`authUserOf` không ra được người gọi. Phân biệt hai chuyện mà trước đây cùng một
  // câu "Chỉ tài khoản CEO/Admin…": (1) phiên đăng nhập không còn hợp lệ → 401 + bảo đăng nhập lại (client tự đăng xuất
  // khi nhận 401, xem src/lib/authedFetch.ts); (2) đăng nhập rồi nhưng sai role → 403 như cũ, kèm lý do để chẩn đoán.
  const callerDenial = (caller: CallerResult, forbiddenMsg: string): { status: 401 | 403; error: string } => {
    const reason = caller.reason ?? "unknown";
    if (reason === "no_token" || reason.startsWith("invalid_token")) {
      return { status: 401, error: `Phiên đăng nhập đã hết hạn hoặc đã bị thu hồi. Hãy đăng nhập lại rồi thử lại. (${reason})` };
    }
    return { status: 403, error: `${forbiddenMsg} (${reason})` };
  };
  const denyCaller = (res: express.Response, caller: CallerResult, forbiddenMsg: string) => {
    const d = callerDenial(caller, forbiddenMsg);
    return res.status(d.status).json({ error: d.error });
  };

  // Như authUserOf, thêm điều kiện `profiles.role` thuộc `roles`.
  const requireRoleCaller = async (req: express.Request, roles: readonly string[]): Promise<CallerResult> => {
    const caller = await authUserOf(req);
    if (!caller.userId || !supabaseAdmin) return caller;
    const { data: profile, error } = await supabaseAdmin.from("profiles").select("role").eq("id", caller.userId).single();
    if (error) return { reason: `profile_lookup_failed: ${error.message}` };
    if (!profile) return { reason: "profile_not_found" };
    if (!roles.includes(profile.role)) return { reason: `role_is_${profile.role}` };
    return { userId: caller.userId, role: profile.role };
  };

  // Role cấp được qua route tạo tài khoản. Admin chỉ do Admin cấp (user chốt 23/09: admin > CEO) — cùng luật
  // với trigger `guard_profile_update` (0136) ở DB; route này đi bằng service_role nên trigger không chặn hộ.
  const ASSIGNABLE_ROLES = ["admin", "ceo", "operations", "trainer", "brand", "talent"];

  // ceo hoặc admin (Admin là tập cha của CEO) — quản lý tài khoản, kết nối TikTok Shop.
  const requireCeoCaller = (req: express.Request) => requireRoleCaller(req, ["ceo", "admin"]);
  // CHỈ admin — AI Training Center (system prompt), cố ý KHÔNG mở cho `ceo` (xem RLS
  // ai_agent_prompts trong 0012_admin_ai_training_setup.sql).
  const requireAdminCaller = (req: express.Request) => requireRoleCaller(req, ["admin"]);

  // Returns the admin-configured system prompt for an AI agent (`ai_agent_prompts.system_prompt`),
  // falling back to `hardcodedDefault` when the table is missing, unseeded, or the row's prompt
  // is empty — keeps every /api/gemini/* route working identically before migration 0012 is
  // applied and before any admin has customized a given agent.
  const getAgentPrompt = async (agentKey: string, hardcodedDefault: string): Promise<string> => {
    if (!supabaseAdmin) return hardcodedDefault;
    try {
      const { data, error } = await supabaseAdmin
        .from("ai_agent_prompts")
        .select("system_prompt")
        .eq("agent_key", agentKey)
        .maybeSingle();
      if (error || !data?.system_prompt?.trim()) return hardcodedDefault;
      return data.system_prompt;
    } catch {
      return hardcodedDefault;
    }
  };

  // API Route: Invite a new user account (creates a real Supabase Auth user + triggers
  // the `handle_new_user` trigger to create its `profiles` row).
  app.post("/api/admin/users/invite", async (req, res) => {
    try {
      if (!supabaseAdmin) {
        return res.status(503).json({ error: "Server chưa cấu hình SUPABASE_SERVICE_ROLE_KEY." });
      }
      const caller = await requireCeoCaller(req);
      if (!caller.userId) {
        return denyCaller(res, caller, "Chỉ tài khoản CEO/Admin mới được tạo tài khoản mới.");
      }
      const { name, email, role, customRoleTitle, assignedBrandId, assignedTalentId, newTalentProfile, generatePassword } = req.body || {};
      if (!name || !email || !role) {
        return res.status(400).json({ error: "Thiếu name/email/role." });
      }
      if (!ASSIGNABLE_ROLES.includes(role)) {
        return res.status(400).json({ error: `Vai trò không hợp lệ: ${role}` });
      }
      if (role === "admin" && caller.role !== "admin") {
        return res.status(403).json({ error: "Chỉ tài khoản Admin mới tạo được tài khoản Admin." });
      }
      // Tài khoản chưa có email (email nội bộ @liveops.invalid, lib/loginName.ts): không gửi thư mời được ⇒ bắt buộc mật khẩu tạm.
      if (isAliasEmail(email)) {
        if (!isLoginName(loginLabel(email))) {
          return res.status(400).json({ error: "Tên đăng nhập chỉ gồm chữ thường không dấu, số, dấu . _ - (3–30 ký tự)." });
        }
        if (!generatePassword) {
          return res.status(400).json({ error: "Tài khoản chưa có email phải dùng mật khẩu tạm." });
        }
      }
      // Cấp tài khoản cho hồ sơ talent CÓ SẴN (Đợt 3 lịch 2 sàn, 06/10): kiểm TRƯỚC khi tạo auth user — hồ sơ đã có
      // tài khoản thì từ chối, kẻo hai tài khoản cùng trỏ một hồ sơ (ai giao ca, ai xem lương sẽ lẫn).
      if (assignedTalentId) {
        if (role !== "talent") {
          return res.status(400).json({ error: "Chỉ tài khoản Host / Trợ live mới gắn hồ sơ talent." });
        }
        const { data: t, error: tErr } = await supabaseAdmin.from("talents").select("id, profile_id").eq("id", assignedTalentId).maybeSingle();
        if (tErr || !t) {
          return res.status(400).json({ error: "Không thấy hồ sơ talent này." });
        }
        const { count } = await supabaseAdmin.from("profiles").select("id", { count: "exact", head: true }).eq("assigned_talent_id", assignedTalentId);
        if (t.profile_id || (count ?? 0) > 0) {
          return res.status(409).json({ error: "Hồ sơ này đã có tài khoản — sửa tài khoản đó ở danh sách bên dưới." });
        }
      }
      // Mặc định: gửi email mời, người dùng tự đặt mật khẩu qua link (luồng "Tạo Tài Khoản
      // Mới" ở Phân Quyền & Role). Khi `generatePassword` = true — dùng cho quick-add "Thêm
      // Talent Mới" ở Talent Pool (ceo/admin) — tạo tài khoản với mật khẩu NGẪU NHIÊN do server
      // tự sinh (không tin tưởng client gửi mật khẩu lên — audit 2026-09-24, trước đây hardcode
      // "000000" cho mọi talent), không gửi email mời, để ceo/admin giao mật khẩu trực tiếp cho
      // talent. `must_change_password` được set true ngay dưới, ép đổi mật khẩu lần đăng nhập đầu.
      let data: { user: { id: string } | null };
      let error: { message: string } | null;
      let tempPassword: string | null = null;
      if (generatePassword) {
        tempPassword = generateTempPassword();
        const result = await supabaseAdmin.auth.admin.createUser({
          email,
          password: tempPassword,
          email_confirm: true,
          user_metadata: { name, role, custom_role_title: customRoleTitle || "" }
        });
        data = result.data;
        error = result.error;
      } else {
        // Supabase's invite email otherwise falls back to the dashboard's Site URL
        // (commonly left at the localhost default), sending invitees to a dead link —
        // derive the real origin from the request instead.
        const requestOrigin = (req.headers.origin as string) || `${req.protocol}://${req.get("host")}`;
        const result = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
          data: { name, role, custom_role_title: customRoleTitle || "" },
          redirectTo: requestOrigin
        });
        data = result.data;
        error = result.error;
      }
      if (error) {
        console.error("Tạo auth user error:", error);
        return res.status(400).json({ error: error.message });
      }
      let assignmentWarning: string | null = null;
      // Cấp role THẬT ở đây, bằng service_role — trigger `handle_new_user` từ 0110 luôn tạo
      // profile ở role thấp nhất (`talent`) và KHÔNG còn đọc role từ user_metadata nữa, vì
      // `options.data` của `auth.signUp()` là do client tự đặt: ai có khoá anon đều POST thẳng
      // `/auth/v1/signup` với `{"role":"ceo"}` được. Quyền cấp role vì vậy phải nằm sau
      // `requireCeoCaller` ở route này, không nằm trong trigger. Cùng pattern best-effort với
      // gán assigned_brand_id/assigned_talent_id bên dưới — tài khoản đã tạo xong dù bước này lỗi.
      if (data.user) {
        const { error: roleError } = await supabaseAdmin
          .from("profiles")
          .update({
            role,
            custom_role_title: customRoleTitle || "",
            ...(tempPassword ? { must_change_password: true } : {})
          })
          .eq("id", data.user.id);
        if (roleError) {
          console.error("Cấp role sau khi tạo tài khoản thất bại:", roleError);
          assignmentWarning = `Tài khoản đã được tạo nhưng chưa cấp được role "${role}" — vào Phân Quyền & Role sửa lại thủ công.`;
        }
      }
      // Đảo chiều: role=talent không chọn hồ sơ có sẵn (assignedTalentId) nhưng có
      // newTalentProfile → tự tạo row `talents` rồi link 2 chiều, thay vì bắt phải tạo
      // Talent Pool trước ở màn hình khác. Best-effort, không transaction (cùng pattern
      // gán assignedBrandId/assignedTalentId phía dưới) — tài khoản đã tạo xong dù bước này lỗi.
      let effectiveTalentId: string | null = assignedTalentId || null;
      if (data.user && role === "talent" && !assignedTalentId && newTalentProfile?.name) {
        const { data: newTalent, error: talentInsertError } = await supabaseAdmin
          .from("talents")
          .insert({
            name: newTalentProfile.name,
            phone: newTalentProfile.phone || "",
            role: newTalentProfile.role || "Host",
            gender: newTalentProfile.gender || "",
            niches: Array.isArray(newTalentProfile.niches) ? newTalentProfile.niches : [],
            avatar: newTalentProfile.avatar || "",
            // Hiệu suất (GMV/CTR/CVR/điểm) mặc định 0 nếu không truyền — sẽ tự tính từ
            // báo cáo phiên live thật sau này, không nhập tay khi tạo mới.
            avg_gmv_per_session: newTalentProfile.avgGmvPerSession || 0,
            total_gmv: newTalentProfile.totalGmv || 0,
            ctr_avg: newTalentProfile.ctrAvg || 0,
            cvr_avg: newTalentProfile.cvrAvg || 0,
            overall_score: newTalentProfile.overallScore || 0,
            rate_per_session: newTalentProfile.ratePerSession || 0,
            rate_per_hour: newTalentProfile.ratePerHour || 0,
            assistant_rate_per_hour: newTalentProfile.assistantRatePerHour || 0,
            commission_rate: newTalentProfile.commissionRate || 0,
            availability_status: newTalentProfile.availabilityStatus || "Available",
            profile_id: data.user.id
          })
          .select("id")
          .single();
        if (talentInsertError || !newTalent) {
          console.error("Tự tạo hồ sơ Talent Pool thất bại sau khi invite:", talentInsertError);
          assignmentWarning = "Tài khoản đã được tạo nhưng tự tạo hồ sơ Talent Pool thất bại — vui lòng tạo/gán thủ công.";
        } else {
          effectiveTalentId = newTalent.id;
        }
      }
      if (data.user && (assignedBrandId || effectiveTalentId)) {
        const { error: assignError } = await supabaseAdmin
          .from("profiles")
          .update({
            assigned_brand_id: assignedBrandId || null,
            assigned_talent_id: effectiveTalentId
          })
          .eq("id", data.user.id);
        if (assignError) {
          console.error("Gán assigned_brand_id/assigned_talent_id thất bại sau khi invite:", assignError);
          assignmentWarning = "Tài khoản đã được tạo nhưng gán Brand/Talent thất bại — vui lòng sửa lại thủ công.";
        }
      }
      // Link NGƯỢC talents.profile_id (audit 2026-09-21): nhánh "tạo hồ sơ mới" phía trên đã ghi
      // sẵn, nhưng nhánh chọn talent CÓ SẴN thì trước đây không ghi — trong khi `talents_secure`
      // (0047…0089) dựa vào đúng cột đó để quyết định talent có được xem rate của chính mình không.
      // Kết quả: talent thật mở "Hồ Sơ Của Tôi" thấy rate bằng 0. Migration 0100 đã nới điều kiện
      // của view sang `profiles.assigned_talent_id`, chỗ này giữ cho 2 chiều luôn khớp nhau.
      if (data.user && assignedTalentId) {
        const { error: backLinkError } = await supabaseAdmin
          .from("talents")
          .update({ profile_id: data.user.id })
          .eq("id", assignedTalentId);
        if (backLinkError) {
          console.error("Gán ngược talents.profile_id thất bại sau khi invite:", backLinkError);
        }
      }
      res.json({ success: true, id: data.user?.id, warning: assignmentWarning, generatedPassword: tempPassword });
    } catch (err) {
      console.error("Invite user error:", err);
      res.status(500).json({ error: "Lỗi hệ thống khi tạo tài khoản mới." });
    }
  });

  // Chặn chung cho hai route sửa tài khoản người khác dưới đây: ceo/admin, không tự sửa mình qua đây (dùng Tài Khoản Của Tôi),
  // CEO không đụng tài khoản Admin (cùng luật xoá tài khoản).
  const requireManageTarget = async (req: express.Request, targetId: string): Promise<{ error?: [number, string] }> => {
    const caller = await requireCeoCaller(req);
    if (!caller.userId) { const d = callerDenial(caller, "Chỉ tài khoản CEO/Admin mới làm được việc này."); return { error: [d.status, d.error] }; }
    if (targetId === caller.userId) return { error: [400, "Tài khoản của chính mình thì sửa ở Tài Khoản Của Tôi."] };
    const { data: target } = await supabaseAdmin!.from("profiles").select("role").eq("id", targetId).maybeSingle();
    if (!target) return { error: [404, "Không thấy tài khoản."] };
    if (target.role === "admin" && caller.role !== "admin") return { error: [403, "Chỉ tài khoản Admin mới sửa được tài khoản Admin."] };
    return {};
  };

  // Thêm/đổi email đăng nhập (tài khoản cấp trước bằng tên đăng nhập, bổ sung email sau — 06/10). Đổi bằng service_role nên
  // không cần xác nhận qua thư; trigger sync_profile_email (0047) chép sang profiles.email.
  app.patch("/api/admin/users/:id/email", async (req, res) => {
    try {
      if (!supabaseAdmin) return res.status(503).json({ error: "Server chưa cấu hình SUPABASE_SERVICE_ROLE_KEY." });
      const guard = await requireManageTarget(req, req.params.id);
      if (guard.error) return res.status(guard.error[0]).json({ error: guard.error[1] });
      const email = String(req.body?.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || isAliasEmail(email)) {
        return res.status(400).json({ error: "Email chưa đúng dạng." });
      }
      const { error } = await supabaseAdmin.auth.admin.updateUserById(req.params.id, { email, email_confirm: true });
      if (error) return res.status(400).json({ error: /already|registered|exists/i.test(error.message) ? "Email này đã thuộc tài khoản khác." : error.message });
      await supabaseAdmin.from("profiles").update({ email }).eq("id", req.params.id);
      res.json({ success: true });
    } catch (err) {
      console.error("Set email error:", err);
      res.status(500).json({ error: "Lỗi hệ thống khi đổi email." });
    }
  });

  // Đặt lại mật khẩu: server sinh mật khẩu tạm, trả về MỘT lần, bắt đổi ở lần đăng nhập tới. Thay "Quên mật khẩu" cho tài khoản
  // chưa có email (thư không gửi được) — dùng được cho mọi tài khoản.
  app.post("/api/admin/users/:id/reset-password", async (req, res) => {
    try {
      if (!supabaseAdmin) return res.status(503).json({ error: "Server chưa cấu hình SUPABASE_SERVICE_ROLE_KEY." });
      const guard = await requireManageTarget(req, req.params.id);
      if (guard.error) return res.status(guard.error[0]).json({ error: guard.error[1] });
      const password = generateTempPassword();
      const { error } = await supabaseAdmin.auth.admin.updateUserById(req.params.id, { password });
      if (error) return res.status(400).json({ error: error.message });
      const { error: flagError } = await supabaseAdmin.from("profiles").update({ must_change_password: true }).eq("id", req.params.id);
      if (flagError) console.error("Bật must_change_password thất bại sau khi đặt lại mật khẩu:", flagError);
      res.json({ success: true, generatedPassword: password });
    } catch (err) {
      console.error("Reset password error:", err);
      res.status(500).json({ error: "Lỗi hệ thống khi đặt lại mật khẩu." });
    }
  });

  // API Route: Permanently delete a user account (cascades to its `profiles` row).
  app.delete("/api/admin/users/:id", async (req, res) => {
    try {
      if (!supabaseAdmin) {
        return res.status(503).json({ error: "Server chưa cấu hình SUPABASE_SERVICE_ROLE_KEY." });
      }
      const caller = await requireCeoCaller(req);
      if (!caller.userId) {
        return denyCaller(res, caller, "Chỉ tài khoản CEO/Admin mới được xoá tài khoản.");
      }
      const callerId = caller.userId;
      const { id } = req.params;
      if (id === callerId) {
        return res.status(400).json({ error: "Không thể tự xoá tài khoản của chính mình." });
      }
      if (caller.role !== "admin") {
        const { data: target } = await supabaseAdmin.from("profiles").select("role").eq("id", id).maybeSingle();
        if (target?.role === "admin") {
          return res.status(403).json({ error: "Chỉ tài khoản Admin mới xoá được tài khoản Admin." });
        }
      }
      const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
      if (error) {
        return res.status(400).json({ error: error.message });
      }
      res.json({ success: true });
    } catch (err) {
      console.error("Delete user error:", err);
      res.status(500).json({ error: "Lỗi hệ thống khi xoá tài khoản." });
    }
  });

  // ============================================================
  // Giai đoạn 13: AI Training Center — chỉ 'admin' đọc/ghi được (kể cả 'ceo' cũng
  // không có quyền, xem RLS trong 0012_admin_ai_training_setup.sql). Client không bao
  // giờ query bảng `ai_agent_prompts` trực tiếp, luôn đi qua 2 route dưới đây.
  // ============================================================
  app.get("/api/admin/ai-agent-prompts", async (req, res) => {
    try {
      if (!supabaseAdmin) {
        return res.status(503).json({ error: "Server chưa cấu hình Supabase Admin." });
      }
      // Đọc prompts SONG SONG với bước xác thực (getUser → profiles): trước 2026-10-04 là 3 vòng nối tiếp,
      // đo ~1 s. Kết quả chỉ được trả khi caller là admin — không phải admin thì bỏ đi, không lộ gì.
      const promptsQuery = supabaseAdmin.from("ai_agent_prompts").select("*").order("category").order("agent_key");
      const [caller, { data, error }] = await Promise.all([requireAdminCaller(req), promptsQuery]);
      if (!caller.userId) {
        return denyCaller(res, caller, "Chỉ tài khoản Admin mới được xem AI Training Center.");
      }
      if (error) {
        return res.status(500).json({ error: error.message });
      }
      res.json({ prompts: data || [] });
    } catch (err) {
      console.error("Fetch AI agent prompts error:", err);
      res.status(500).json({ error: "Lỗi hệ thống khi tải AI Training Center." });
    }
  });

  app.patch("/api/admin/ai-agent-prompts/:agentKey", async (req, res) => {
    try {
      if (!supabaseAdmin) {
        return res.status(503).json({ error: "Server chưa cấu hình Supabase Admin." });
      }
      const caller = await requireAdminCaller(req);
      if (!caller.userId) {
        return denyCaller(res, caller, "Chỉ tài khoản Admin mới được sửa AI Training Center.");
      }
      const callerId = caller.userId;
      const { agentKey } = req.params;
      const { systemPrompt } = req.body || {};
      if (typeof systemPrompt !== "string" || !systemPrompt.trim()) {
        return res.status(400).json({ error: "System prompt không được để trống." });
      }
      const { data, error } = await supabaseAdmin
        .from("ai_agent_prompts")
        .update({ system_prompt: systemPrompt, updated_by: callerId, updated_at: new Date().toISOString() })
        .eq("agent_key", agentKey)
        .select("*")
        .single();
      if (error) {
        return res.status(500).json({ error: error.message });
      }
      res.json({ prompt: data });
    } catch (err) {
      console.error("Update AI agent prompt error:", err);
      res.status(500).json({ error: "Lỗi hệ thống khi lưu system prompt." });
    }
  });

  // ============================================================
  // Giai đoạn 9: TikTok Shop Partner API — OAuth + Webhook thật.
  // Toàn bộ token (access/refresh) sống trong bảng `tiktok_shop_connections`, chỉ
  // đọc/ghi được bằng admin client (service_role) — client không bao giờ query bảng
  // này trực tiếp, luôn đi qua các endpoint dưới đây.
  // ============================================================
  const TIKTOK_APP_KEY = process.env.TIKTOK_APP_KEY || "";
  const TIKTOK_APP_SECRET = process.env.TIKTOK_APP_SECRET || "";
  const TIKTOK_WEBHOOK_SECRET = process.env.TIKTOK_WEBHOOK_SECRET || "";
  // Nơi TikTok redirect lại sau khi seller cấp quyền — phải khớp 100% với URL đã khai báo
  // trong TikTok Shop Partner Center khi tạo app.
  const TIKTOK_REDIRECT_URI = process.env.TIKTOK_REDIRECT_URI || "";
  const tiktokConfigured = () => Boolean(TIKTOK_APP_KEY && TIKTOK_APP_SECRET && TIKTOK_REDIRECT_URI);

  // CSRF protection for the OAuth flow: `state` must be a value this server actually issued
  // via /oauth/authorize, single-use, and short-lived — otherwise the callback would accept
  // any `code` regardless of `state`, which defeats the point of having one.
  //
  // NOTE (Vercel serverless): this Map is per-instance/per-process memory, unlike the local
  // dev server which is a single long-lived process. On Vercel, /oauth/authorize and
  // /oauth/callback can land on different function instances, so a state issued by one
  // instance may not be visible to another — an OAuth connect attempt could occasionally fail
  // with "phiên xác thực không hợp lệ" and need a retry. Acceptable for a low-volume,
  // CEO-only, one-time connect flow; if this becomes a real problem, move state to a Supabase
  // table with a short TTL instead of in-memory.
  const pendingOAuthStates = new Map<string, number>();
  const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
  const pruneExpiredOAuthStates = () => {
    const now = Date.now();
    for (const [state, expiresAt] of pendingOAuthStates) {
      if (expiresAt < now) pendingOAuthStates.delete(state);
    }
  };

  // Minimal in-memory fixed-window rate limiter (no new dependency) for the two public,
  // unauthenticated-by-nature endpoints (webhook receiver, OAuth callback) that a bot could
  // otherwise hammer.
  //
  // NOTE (Vercel serverless): same caveat as pendingOAuthStates above — each function instance
  // has its own bucket map, so this limits per-instance, not globally. Still meaningfully
  // reduces abuse (a hammering bot mostly hits warm instances), just not a hard global cap.
  // Fine for now; revisit with a real rate limiter (e.g. Upstash Redis) if abuse is observed.
  const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
  const rateLimit = (windowMs: number, max: number) => (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = `${req.path}:${req.ip}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= max) {
      return res.status(429).json({ error: "Quá nhiều yêu cầu, thử lại sau." });
    }
    bucket.count += 1;
    next();
  };

  // Link lịch riêng của host/trợ (.ics, migration 0177) — xem calendarFeed.ts.
  registerCalendarFeedRoutes(app, { supabaseAdmin, authUserOf, rateLimit });

  // Bản sao Working File trên Google Sheet (01/12/2026) — sheet tự kéo, mã SHEET_FEED_TOKEN. Xem sheetFeed.ts.
  registerSheetFeedRoutes(app, { supabaseAdmin, rateLimit });

  // API Route: returns a one-time-use TikTok authorization URL. The client redirects the
  // browser to it (window.location = url); TikTok then redirects the seller back to
  // TIKTOK_REDIRECT_URI with a `code` + `state` query param.
  app.get("/api/tiktok/oauth/authorize", async (req, res) => {
    try {
      if (!tiktokConfigured()) {
        return res.status(503).json({ error: "Server chưa cấu hình TIKTOK_APP_KEY/TIKTOK_APP_SECRET/TIKTOK_REDIRECT_URI." });
      }
      const caller = await requireCeoCaller(req);
      if (!caller.userId) {
        return denyCaller(res, caller, "Chỉ tài khoản CEO/Admin mới được kết nối TikTok Shop.");
      }
      pruneExpiredOAuthStates();
      const state = crypto.randomBytes(16).toString("hex");
      pendingOAuthStates.set(state, Date.now() + OAUTH_STATE_TTL_MS);
      // TikTok Shop Partner Center authorization entry point (Shop API for Partners, v2).
      const url = `https://services.tiktokshop.com/open/authorize?service_id=${encodeURIComponent(TIKTOK_APP_KEY)}&state=${state}`;
      res.json({ url, state });
    } catch (err) {
      console.error("TikTok oauth/authorize error:", err);
      res.status(500).json({ error: "Lỗi hệ thống khi tạo authorization URL." });
    }
  });

  // API Route: OAuth callback — TikTok redirects the seller's browser here after approval.
  app.get("/api/tiktok/oauth/callback", rateLimit(60_000, 30), async (req, res) => {
    if (!supabaseAdmin || !tiktokConfigured()) {
      return res.status(503).send("TikTok integration chưa được cấu hình đầy đủ trên server.");
    }
    const code = String(req.query.code || "");
    if (!code) {
      return res.status(400).send("Thiếu authorization code từ TikTok.");
    }
    const state = String(req.query.state || "");
    pruneExpiredOAuthStates();
    if (!state || !pendingOAuthStates.has(state)) {
      console.error("TikTok OAuth callback rejected: missing/unknown/expired state.");
      return res.status(400).send("Phiên xác thực TikTok không hợp lệ hoặc đã hết hạn, vui lòng kết nối lại.");
    }
    pendingOAuthStates.delete(state); // single-use
    try {
      const tokenResp = await fetch(
        `https://auth.tiktok-shops.com/api/v2/token/get?app_key=${encodeURIComponent(TIKTOK_APP_KEY)}&app_secret=${encodeURIComponent(TIKTOK_APP_SECRET)}&auth_code=${encodeURIComponent(code)}&grant_type=authorized_code`
      );
      interface TikTokTokenFields {
        code?: number;
        message?: string;
        seller_id?: string;
        shop_id?: string;
        open_id?: string;
        seller_name?: string;
        access_token?: string;
        access_token_expire_in?: number;
        refresh_token?: string;
        refresh_token_expire_in?: number;
        scope?: string[] | string;
        data?: TikTokTokenFields;
      }
      const tokenJson: TikTokTokenFields = await tokenResp.json();
      if (!tokenResp.ok || tokenJson.code) {
        console.error("TikTok token exchange error:", tokenJson);
        return res.status(400).send(`Lỗi trao đổi token với TikTok: ${tokenJson.message || tokenResp.statusText}`);
      }
      const data = tokenJson.data || tokenJson;
      const shopId = String(data.seller_id || data.shop_id || data.open_id || "unknown");
      const now = Date.now();
      const row = {
        shop_id: shopId,
        shop_name: data.seller_name || "",
        access_token: data.access_token,
        access_token_expires_at: new Date(now + (data.access_token_expire_in || 0) * 1000).toISOString(),
        refresh_token: data.refresh_token,
        refresh_token_expires_at: new Date(now + (data.refresh_token_expire_in || 0) * 1000).toISOString(),
        scope: Array.isArray(data.scope) ? data.scope.join(",") : String(data.scope || "")
      };
      const { error } = await supabaseAdmin.from("tiktok_shop_connections").upsert(row, { onConflict: "shop_id" });
      if (error) {
        console.error("Lưu TikTok connection thất bại:", error);
        return res.status(500).send("Lưu kết nối TikTok thất bại.");
      }
      res.redirect("/?tiktok=connected");
    } catch (err) {
      console.error("TikTok OAuth callback error:", err);
      res.status(500).send("Lỗi hệ thống khi xử lý callback TikTok.");
    }
  });

  // API Route: connection status — safe subset only (no tokens ever leave the server).
  app.get("/api/tiktok/status", async (req, res) => {
    if (!supabaseAdmin) {
      return res.json({ configured: false, connected: false });
    }
    if (!(await authUserOf(req)).userId) {
      return res.status(401).json({ error: "Cần đăng nhập để xem trạng thái kết nối." });
    }
    const { data, error } = await supabaseAdmin
      .from("tiktok_shop_connections")
      .select("shop_id, shop_name, scope, access_token_expires_at, updated_at")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      console.error("Đọc TikTok connection status thất bại:", error);
      return res.status(500).json({ error: error.message });
    }
    res.json({
      configured: tiktokConfigured(),
      connected: Boolean(data),
      shopId: data?.shop_id || null,
      shopName: data?.shop_name || null,
      scope: data?.scope || null,
      accessTokenExpiresAt: data?.access_token_expires_at || null,
      updatedAt: data?.updated_at || null
    });
  });

  // API Route: disconnect — CEO-only, removes stored tokens.
  app.post("/api/tiktok/disconnect", async (req, res) => {
    try {
      if (!supabaseAdmin) {
        return res.status(503).json({ error: "Server chưa cấu hình Supabase Admin." });
      }
      const caller = await requireCeoCaller(req);
      if (!caller.userId) {
        return denyCaller(res, caller, "Chỉ tài khoản CEO/Admin mới được ngắt kết nối TikTok Shop.");
      }
      // FIX L10 (audit 2026-08-21): .neq("shop_id", "") xoá MỌI hàng (mọi shop_id khác chuỗi rỗng
      // đều khớp) thay vì đúng shop đang được ngắt — nếu có nhiều shop kết nối cùng lúc, ngắt 1
      // shop sẽ vô tình xoá sạch token của các shop khác. Bắt buộc client gửi đúng shop_id cần
      // ngắt (lấy từ /api/tiktok/status), chỉ xoá đúng hàng đó.
      const shopId = String(req.body?.shop_id || "").trim();
      if (!shopId) {
        return res.status(400).json({ error: "Thiếu shop_id cần ngắt kết nối." });
      }
      const { error } = await supabaseAdmin.from("tiktok_shop_connections").delete().eq("shop_id", shopId);
      if (error) {
        return res.status(500).json({ error: error.message });
      }
      res.json({ success: true });
    } catch (err) {
      console.error("TikTok disconnect error:", err);
      res.status(500).json({ error: "Lỗi hệ thống khi ngắt kết nối TikTok." });
    }
  });

  // API Route: webhook receiver — TikTok Shop pushes live/order events here. Must respond
  // fast (TikTok retries/kills the subscription on repeated timeouts), so we just verify +
  // persist the raw event; any downstream processing (matching to a live_session, updating
  // GMV) happens as a follow-up read of `tiktok_webhook_events`, not inline here.
  app.post("/api/tiktok/webhook", rateLimit(60_000, 120), async (req, res) => {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: "Server chưa cấu hình Supabase Admin." });
    }
    // Fail closed: without a configured secret there is no way to verify the
    // caller is really TikTok, so refuse the event instead of accepting an
    // unauthenticated POST from anyone who finds this URL. (Previously this
    // skipped verification entirely and accepted the event when the secret
    // was unset — a silent fail-open.)
    if (!TIKTOK_WEBHOOK_SECRET) {
      console.error("TIKTOK_WEBHOOK_SECRET chưa cấu hình — từ chối webhook event.");
      return res.status(503).json({ error: "Server chưa cấu hình TIKTOK_WEBHOOK_SECRET." });
    }
    // Signature verification: TikTok Shop signs the raw webhook body bytes with the app
    // secret. Header name varies by webhook version configured in Partner Center — confirm
    // exact header once the real app + webhook subscription exists, this checks the
    // documented default. Signs `rawBody` (captured in the express.json() verify hook above),
    // not a re-stringified req.body, since re-serialization can differ from what TikTok signed.
    const signature = String(req.headers["x-tts-signature"] || "");
    const rawBody: Buffer = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const expected = crypto.createHmac("sha256", TIKTOK_WEBHOOK_SECRET).update(rawBody).digest("hex");
    const signatureBuf = Buffer.from(signature, "hex");
    const expectedBuf = Buffer.from(expected, "hex");
    // timingSafeEqual throws on mismatched lengths, so check that first — an invalid/absent
    // signature just fails the check below rather than crashing the request.
    const signatureValid =
      signature.length > 0 &&
      signatureBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(signatureBuf, expectedBuf);
    if (!signatureValid) {
      console.error("TikTok webhook signature mismatch — event rejected.");
      return res.status(401).json({ error: "Invalid signature." });
    }
    const body = req.body || {};
    const { error } = await supabaseAdmin.from("tiktok_webhook_events").insert({
      event_type: String(body.type || body.event_type || "unknown"),
      shop_id: String(body.shop_id || ""),
      payload: body
    });
    if (error) {
      console.error("Lưu TikTok webhook event thất bại:", error);
      return res.status(500).json({ error: error.message });
    }
    res.json({ success: true });
  });

  // API Routes
  // Monitoring (Phase 11) — actually checks DB reachability, not just "process is alive",
  // so an uptime monitor gets a real 503 when Supabase is unreachable, not a false "ok".
  app.get("/api/health", async (_req, res) => {
    let databaseOk = false;
    // Public/unauthenticated endpoint — never echo raw Supabase error text (could leak
    // internal table/column names to anyone probing this URL). Log the detail server-side,
    // return only a generic reason in the response body.
    let databaseError: string | null = null;
    if (supabaseAdmin) {
      try {
        const { error } = await supabaseAdmin.from("profiles").select("id", { count: "exact", head: true }).limit(1);
        if (error) throw error;
        databaseOk = true;
      } catch (err) {
        console.error("Health check DB query failed:", err);
        databaseError = "Không kết nối được tới Supabase.";
      }
    } else {
      databaseError = "SUPABASE_SERVICE_ROLE_KEY chưa cấu hình — không kiểm tra được kết nối DB";
    }

    res.status(databaseOk ? 200 : 503).json({
      status: databaseOk ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      checks: {
        database: databaseOk,
        databaseError,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
        tiktokConfigured: Boolean(process.env.TIKTOK_APP_KEY && process.env.TIKTOK_APP_SECRET),
        sentryConfigured: Boolean(process.env.SENTRY_DSN),
        // Bản sao Working File (sheetFeed.ts) — chỉ báo CÓ/KHÔNG, không lộ giá trị.
        sheetFeedConfigured: cleanToken(process.env.SHEET_FEED_TOKEN).length >= 20,
      },
    });
  });

  // Gemini routes previously had no auth check at all — any unauthenticated caller could
  // invoke them and drive up Gemini API usage/cost. Every /api/gemini/* route now requires
  // a signed-in caller (any role — these AI features aren't role-restricted in the app),
  // and rejects oversized payloads to bound per-request token cost.
  const requireAuthedCallerOrReject = async (req: express.Request, res: express.Response): Promise<string | null> => {
    if (!supabaseAdmin) {
      res.status(503).json({ error: "Server chưa cấu hình Supabase Admin." });
      return null;
    }
    const { userId } = await authUserOf(req);
    if (!userId) {
      res.status(401).json({ error: "Cần đăng nhập để dùng tính năng AI." });
      return null;
    }
    return userId;
  };
  const MAX_AI_PAYLOAD_CHARS = 50_000;
  const rejectIfPayloadTooLarge = (req: express.Request, res: express.Response): boolean => {
    if (JSON.stringify(req.body || {}).length > MAX_AI_PAYLOAD_CHARS) {
      res.status(413).json({ error: `Nội dung gửi AI quá dài (giới hạn ${MAX_AI_PAYLOAD_CHARS.toLocaleString()} ký tự).` });
      return true;
    }
    return false;
  };

  // FIX L10 (audit 2026-08-21): /api/gemini/match-talents và /api/gemini/optimize-schedule trước
  // đây JSON.stringify nguyên mảng talents từ req.body thẳng vào prompt gửi Google — bao gồm
  // ratePerSession/ratePerHour/commissionRate (rate nội bộ, đã che khỏi mọi role trừ ceo/admin/
  // chính talent đó ở tầng UI/RLS — xem "Bảo Mật Rate/Finance") và phone (PII), dù AI chỉ cần
  // niches/CVR/GMV để chấm điểm phù hợp. Lọc chỉ giữ field thật sự cần trước khi gửi ra ngoài.
  interface AiTalentInput {
    id?: string;
    name?: string;
    niches?: string[];
    avgGmvPerSession?: number;
    totalGmv?: number;
    cvrAvg?: number;
    ctrAvg?: number;
    overallScore?: number;
  }
  const sanitizeTalentsForAi = (talents: unknown): AiTalentInput[] =>
    (Array.isArray(talents) ? (talents as AiTalentInput[]) : []).map((t) => ({
      id: t?.id,
      name: t?.name,
      niches: t?.niches,
      avgGmvPerSession: t?.avgGmvPerSession,
      totalGmv: t?.totalGmv,
      cvrAvg: t?.cvrAvg,
      ctrAvg: t?.ctrAvg,
      overallScore: t?.overallScore
    }));

  // Chưa có GEMINI_API_KEY thì KHÔNG bịa câu trả lời.
  //
  // Trước 2026-10-01 cả 3 route /api/gemini/* đều trả `isMock: true` KÈM nội dung tự nghĩ ra. Và vì
  // `GEMINI_API_KEY` đang RỖNG trên môi trường thật, đó chính là thứ người dùng nhận được mỗi lần
  // bấm: lời khuyên CEO nhắc "Studio B đang trống 25% công suất", "Host Yến Nhi", "Brand
  // La Roche-Posay" — không thực thể nào trong số đó tồn tại trong tài khoản này — và Match Score
  // chính là VỊ TRÍ TRONG MẢNG (96 − index×5) in ra dưới dạng "% phù hợp".
  //
  // Một cái nhãn "câu trả lời mẫu" không cứu được việc nội dung là bịa: người đọc vẫn ra quyết định
  // trên con số đó. Nay trả 503 kèm `code` để UI nói thẳng "chưa bật" và KHÔNG hiện gì thêm.
  const AI_NOT_CONFIGURED =
    "Chưa cấu hình GEMINI_API_KEY trên server — tính năng AI chưa bật. Đặt biến môi trường rồi khởi động lại server.";

  // Gemini lỗi/quá tải: trả MỘT câu đọc được, chi tiết thật để ở log server. Trước đây đẩy thẳng
  // `errorMessage(error)` ra UI nên người dùng nhận nguyên khối JSON của Google
  // ({"error":{"code":503,"message":"This model is currently experiencing high demand"...}}).
  // Đây cũng là đường hay gặp nhất trong thực tế — bắt gặp đúng lúc verify 2026-10-01.
  const AI_UPSTREAM_ERROR = "Gemini không trả lời được lúc này (quá tải hoặc lỗi tạm thời) — thử lại sau ít phút.";

  // API Route: AI Talent Matching — replaces the old client-side `96 - idx*5` formula.
  app.post("/api/gemini/match-talents", async (req, res) => {
    try {
      if (!(await requireAuthedCallerOrReject(req, res))) return;
      if (rejectIfPayloadTooLarge(req, res)) return;
      const { brand, targetCategory, talents, platform } = req.body;
      // Số GMV trong danh sách talent là của MỘT sàn (client chọn) — user chốt 07/10: không gộp hiệu suất TikTok với Shopee.
      const platformLabel = platform === "Shopee" ? "Shopee" : "TikTok Shop";
      const ai = getGeminiClient();

      if (!ai) return res.status(503).json({ success: false, code: "ai_not_configured", error: AI_NOT_CONFIGURED });

      const systemPrompt = await getAgentPrompt(
        "talent_matcher",
        "Bạn là Talent Matcher AI cho Agency Livestream TikTok Shop, chuyên ghép Host/KOC phù hợp nhất cho từng Brand dựa trên dữ liệu thật."
      );
      const prompt = `${systemPrompt}

Thương hiệu cần ghép: ${brand?.name || "Brand"} (Ngành: ${brand?.industry || "N/A"})
Danh mục sản phẩm SKU mục tiêu: ${targetCategory}
Sàn livestream của ca: ${platformLabel} (mọi số GMV bên dưới chỉ tính các ca trên sàn này)

Danh sách Talent hiện có (dữ liệu thật từ hệ thống):
${JSON.stringify(sanitizeTalentsForAi(talents))}

Hãy chấm điểm mức độ phù hợp (matchScore, 0-100) cho MỖI talent trong danh sách trên dựa trên: mức độ khớp ngành hàng (niches) với ngành của Brand/SKU, CVR, GMV trung bình mỗi phiên, GMV tích luỹ. Đưa ra lý do (reasoning) ngắn gọn, cụ thể dựa trên số liệu thật đã cho — không bịa số liệu không có trong dữ liệu.

Định dạng JSON trả về (mảng, giữ nguyên thứ tự talentId đầu vào):
{
  "results": [
    { "talentId": "...", "name": "...", "matchScore": 92, "predictedGmv": "150M – 190M", "reasoning": "..." }
  ]
}`;

      const response = await ai.models.generateContent({
        model: "gemini-flash-latest",
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });

      const data = JSON.parse(response.text || "{}");
      return res.json({ success: true, results: data.results || [] });
    } catch (error) {
      console.error("Gemini Talent Matching Error:", error);
      res.status(502).json({ success: false, code: "ai_upstream_error", error: AI_UPSTREAM_ERROR });
    }
  });

  // API Route: AI Executive Brief cho tab Toàn cảnh (Analytics) — chỉ diễn giải từ JSON số liệu đã tính sẵn, tuyệt đối không bịa số.
  app.post("/api/gemini/analytics-brief", rateLimit(60_000, 20), async (req, res) => {
    try {
      if (!(await requireAuthedCallerOrReject(req, res))) return;
      if (rejectIfPayloadTooLarge(req, res)) return;
      const ai = getGeminiClient();
      if (!ai) return res.status(503).json({ success: false, code: "ai_not_configured", error: AI_NOT_CONFIGURED });

      const { brandName, platform, periodLabel, compareLabel, kpis, channelBridge, funnelBridge, forecast, drivers, leaks, diagnostics } = req.body ?? {};
      const cleanPayload = {
        brandName: String(brandName ?? "Brand").slice(0, 80),
        platform: platform === "Shopee" ? "Shopee" : "TikTok Shop",
        periodLabel: String(periodLabel ?? "").slice(0, 80),
        compareLabel: compareLabel ? String(compareLabel).slice(0, 80) : null,
        kpis: Array.isArray(kpis) ? kpis.slice(0, 8) : [],
        channelBridge: Array.isArray(channelBridge) ? channelBridge.slice(0, 6) : [],
        funnelBridge: Array.isArray(funnelBridge) ? funnelBridge.slice(0, 4) : [],
        forecast: forecast ?? null,
        drivers: Array.isArray(drivers) ? drivers.slice(0, 5) : [],
        leaks: Array.isArray(leaks) ? leaks.slice(0, 5) : [],
        diagnostics: diagnostics ?? null
      };

      const prompt = `Bạn là Giám đốc vận hành thương mại điện tử (E-commerce Operations Lead) viết bản phân tích gốc rễ (Root Cause Brief) cho cuộc họp tuần/tháng với sếp và Brand của tài khoản ${cleanPayload.brandName} trên ${cleanPayload.platform}.

Dữ liệu ĐÃ KIỂM CHỨNG của kỳ "${cleanPayload.periodLabel}"${cleanPayload.compareLabel ? ` (${cleanPayload.compareLabel})` : ""}:
${JSON.stringify(cleanPayload)}

Quy tắc BẮT BUỘC:
1. Chỉ sử dụng đúng các con số, tên kênh, tên SKU, tên creator có trong JSON trên. TUYỆT ĐỐI KHÔNG tự bịa thêm số liệu hoặc tên thực thể không có trong JSON.
2. Nếu có dữ liệu đối chứng Creator 2×2, Nửa đầu vs Nửa sau tháng, Lủng size/Restock hoặc cảnh báo Stock Plan tháng sau trong "diagnostics", hãy dùng chúng để chỉ rõ nguyên nhân gốc rễ (Root Cause).
3. Viết tiếng Việt chuyên nghiệp, ngắn gọn, đi thẳng vào nguyên nhân tác động đến GMV và hành động cụ thể. Không dùng khẩu ngữ.
4. Trả về đúng định dạng JSON:
{
  "verdict": "1 câu kết luận sắc bén về bức tranh tổng thể và nguyên nhân chính chi phối GMV kỳ này",
  "highlights": [
    "Highlight: điểm tăng trưởng / hiệu quả tốt nhất kèm số cụ thể",
    "Root Cause / Đối chứng: giải thích rõ nguyên nhân tăng giảm theo kênh, phễu hoặc nửa đầu/nửa sau tháng",
    "Warning: rủi ro lớn nhất về tồn kho, CIR Ads, Creator hoặc tỷ lệ huỷ"
  ],
  "actions": [
    { "priority": "Cao", "title": "Tiêu đề hành động ngắn (5-10 từ)", "detail": "1 câu cụ thể cần làm gì tuần/tháng tới với Brand hoặc đội vận hành" }
  ]
}
Tối đa 4 highlights và 3 actions.`;

      const response = await ai.models.generateContent({
        model: "gemini-flash-latest",
        contents: prompt,
        config: { responseMimeType: "application/json" }
      });

      const parsed = JSON.parse(response.text || "{}");
      if (!parsed || typeof parsed.verdict !== "string" || !parsed.verdict.trim()) {
        return res.status(502).json({ success: false, code: "ai_upstream_error", error: AI_UPSTREAM_ERROR });
      }
      return res.json({
        success: true,
        brief: {
          verdict: parsed.verdict.trim(),
          highlights: Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 4).map(String) : [],
          actions: Array.isArray(parsed.actions)
            ? parsed.actions.slice(0, 4).map((a: Record<string, unknown>) => ({
                priority: String(a?.priority ?? "Cao"),
                title: String(a?.title ?? ""),
                detail: String(a?.detail ?? "")
              }))
            : []
        }
      });
    } catch (error) {
      console.error("Gemini Analytics Brief Error:", error);
      res.status(502).json({ success: false, code: "ai_upstream_error", error: AI_UPSTREAM_ERROR });
    }
  });

  // API Route: AI Điều tra nguyên nhân gốc rễ (nhiều lượt hỏi đáp trên Evidence Pack, hỗ trợ Nhanh / Chuyên sâu).
  app.post("/api/gemini/analytics-investigate", rateLimit(60_000, 30), async (req, res) => {
    try {
      if (!(await requireAuthedCallerOrReject(req, res))) return;
      if (rejectIfPayloadTooLarge(req, res)) return;

      const { question, history, evidence, mode } = req.body ?? {};
      const q = String(question ?? "").trim().slice(0, 800);
      if (!q) return res.status(400).json({ success: false, error: "Vui lòng nhập câu hỏi cần điều tra." });
      const deep = mode === "deep";

      const anthropicKey = (process.env.ANTHROPIC_API_KEY || "").trim();
      const ai = getGeminiClient();
      if (!ai) {
        if (!deep || !anthropicKey) {
          return res.status(503).json({ success: false, code: "ai_not_configured", error: AI_NOT_CONFIGURED });
        }
      }

      const recentHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((m: Record<string, unknown>) => `${m?.role === "assistant" ? "Chuyên viên phân tích" : "Quản lý"}: ${String(m?.text ?? "").slice(0, 1200)}`)
            .join("\n")
        : "";

      const prompt = `Bạn là Giám đốc vận hành thương mại điện tử trả lời thẳng câu hỏi của quản lý dựa trên dữ liệu ĐÃ KIỂM CHỨNG dưới đây.

Dữ liệu bằng chứng:
${JSON.stringify(evidence ?? {})}

${recentHistory ? `Trao đổi trước đó:\n${recentHistory}\n\n` : ""}Câu hỏi của quản lý:
"${q}"

Quy tắc BẮT BUỘC:
1. TỰ suy luận và loại trừ các giả thuyết ngầm trong đầu — TUYỆT ĐỐI KHÔNG liệt kê dài dòng từng giả thuyết hay những yếu tố bằng 0 / không liên quan. Đi thẳng vào KẾT LUẬN.
2. Không viết câu mở bài ("Dưới đây là báo cáo..."). Bắt đầu ngay bằng \`### Kết luận\`.
3. CHỈ dùng số liệu có thật trong dữ liệu trên, tuyệt đối không bịa số. KHÔNG nhắc tên biến kỹ thuật/JSON (\`isCamp\`, \`creatorLives\`, \`pinnedDayXRay\`, \`null\`, \`false\`...).
4. Giữ tổng câu trả lời thật súc tích (khoảng 120–220 từ), đúng 3 mục gọn:
### Kết luận
(1–2 câu chốt thẳng nguyên nhân chính kèm con số quyết định)

### Bằng chứng chính
- (Tối đa 3–4 gạch đầu dòng súc tích, chỉ giữ các yếu tố thực sự tác động, in đậm **con số**)

### Hành động đề xuất
- (2–3 đầu việc cụ thể làm ngay; chỉ thêm 1 dòng "- Cần xác minh thêm: ..." nếu thực sự thiếu dữ liệu quan trọng)`;

      let answer = "";
      let modelLabel = "Gemini Flash";

      // Chế độ Chuyên sâu: ưu tiên Claude Sonnet (nếu có key) → Gemini Pro → fallback Gemini Flash
      if (deep && anthropicKey) {
        try {
          const { default: Anthropic } = await import("@anthropic-ai/sdk");
          const client = new Anthropic({ apiKey: anthropicKey });
          const msg = await client.messages.create({
            model: "claude-sonnet-5-5",
            max_tokens: 1800,
            messages: [{ role: "user", content: prompt }]
          });
          answer = msg.content
            .filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text")
            .map((b) => b.text)
            .join("\n")
            .trim();
          modelLabel = "Claude Sonnet";
        } catch (claudeErr) {
          console.warn("Claude Sonnet fallback to Gemini:", claudeErr);
        }
      }

      if (!answer && ai) {
        const tryModels = deep
          ? [
              { id: "gemini-pro-latest", label: "Gemini Pro" },
              { id: "gemini-flash-latest", label: "Gemini Flash" }
            ]
          : [{ id: "gemini-flash-latest", label: "Gemini Flash" }];
        let lastErr: unknown = null;
        for (const m of tryModels) {
          try {
            const response = await ai.models.generateContent({ model: m.id, contents: prompt });
            const txt = String(response.text ?? "").trim();
            if (txt) {
              answer = txt;
              modelLabel = m.label;
              break;
            }
          } catch (e) {
            lastErr = e;
          }
        }
        if (!answer && lastErr) throw lastErr;
      }

      if (!answer) return res.status(502).json({ success: false, code: "ai_upstream_error", error: AI_UPSTREAM_ERROR });
      return res.json({ success: true, answer, modelLabel });
    } catch (error) {
      console.error("Gemini Analytics Investigate Error:", error);
      res.status(502).json({ success: false, code: "ai_upstream_error", error: AI_UPSTREAM_ERROR });
    }
  });

  // Hỏi số liệu (Phòng Điều Hành, 11/10/2026): Claude + Gemini, tự chuyển khi một bên hết lượt — src/server/askData.ts.
  registerAskRoute(app, requireRoleCaller);
  // Trợ lý lịch của Điều Phối Lịch Live (02/12/2026): một lượt model mỗi request, vòng công cụ chạy ở trình duyệt — src/server/rosterChat.ts.
  registerRosterChatRoute(app, requireRoleCaller, rateLimit);

  // `/api/gemini/optimize-schedule` ĐÃ GỠ 2026-10-01. Màn gọi nó bị bỏ từ 53674f6 (Lịch & Studio chỉ
  // còn "Mở ca chờ đăng ký"), nên route chỉ còn tồn tại để trả một gợi ý BỊA khi chưa có API key:
  // khung giờ cứng theo ngành + tên host cứng ("Yến Nhi"/"Hoàng Nam"/"Bích Ngọc", không ai trong
  // số đó có trong hệ thống) + predictedGmvLift "+25%". Nó còn rơi về đúng bản bịa đó cả khi ĐÃ có
  // key mà model trả JSON thiếu trường. Cần lại thì dựng từ dữ liệu thật, đừng khôi phục bản này.

  if (process.env.SENTRY_DSN) {
    Sentry.setupExpressErrorHandler(app);
  }

  return app;
}
