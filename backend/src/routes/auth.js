const express = require("express");
const router = express.Router();
const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = require("express-rate-limit");
const authController = require("../controllers/authController");
const { authenticate } = require("../middleware/authMiddleware");
const { createTurnstileVerifier } = require("../middleware/turnstileMiddleware");
const { validateRegister, validateLogin } = require("../utils/validators");
const DeviceSessionService = require("../services/deviceSessionService");

const verifyRegisterTurnstile = createTurnstileVerifier("register");
const verifyLoginTurnstile = createTurnstileVerifier("login");
const verifyOtpResendTurnstile = createTurnstileVerifier("otp_resend");

const otpLimiter = rateLimit({
  windowMs: Number(process.env.OTP_RATE_LIMIT_WINDOW_MS || 5 * 60 * 1000),
  max: Number(process.env.OTP_RATE_LIMIT_MAX || 8),
  standardHeaders: true,
  legacyHeaders: false,
  // IP-only prevents an attacker from bypassing the limiter by rotating
  // guessed userId/challenge values. Per-challenge attempts are enforced in DB.
  keyGenerator: (req) => ipKeyGenerator(req.ip),
  message: {
    success: false,
    message: "Bạn nhập OTP quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.",
  },
});

const verificationEmailLimiter = rateLimit({
  windowMs: Number(process.env.VERIFICATION_EMAIL_RATE_LIMIT_WINDOW_MS || 10 * 60 * 1000),
  max: Number(process.env.VERIFICATION_EMAIL_RATE_LIMIT_MAX || 3),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    return `${ipKeyGenerator(req.ip)}:${email || "unknown"}`;
  },
  message: {
    success: false,
    message: "Bạn đã yêu cầu quá nhiều lần. Vui lòng đợi 10 phút rồi thử lại.",
  },
});

// Verify browser challenges in addition to credential, device and rate-limit checks.
router.post("/register", verifyRegisterTurnstile, validateRegister, authController.register);
router.post("/login", verifyLoginTurnstile, validateLogin, authController.login);
// Ứng dụng di động không thể nhúng widget Turnstile của trình duyệt. Endpoint
// này vẫn chạy đủ mật khẩu, giới hạn tốc độ, device limit và OTP challenge;
// không coi header client là một cơ chế bảo mật.
router.post("/mobile-login", validateLogin, authController.login);
if (process.env.NODE_ENV !== "production") {
  router.post("/dev-login", authController.devLogin);
}
router.get("/me", authenticate, authController.getCurrentUser);
router.post("/logout", authenticate, authController.logout);
router.post("/refresh", authController.refreshToken);
router.get("/oauth-config", authController.getOAuthConfig);
router.post("/google", authController.googleAuth);
router.get("/facebook", authController.facebookAuthStart);
router.get("/facebook/callback", authController.facebookAuthCallback);

// Password reset (public - no auth needed)
router.post("/forgot-password", authController.forgotPassword);
router.post("/reset-password", authController.resetPassword);

router.post("/verify-email", authController.verifyEmail);
router.post(
  "/resend-verification-email",
  verificationEmailLimiter,
  verifyLoginTurnstile,
  authController.resendVerificationEmail,
);

// OTP routes
router.post("/otp/verify", otpLimiter, authController.verifyOtp);
router.post("/otp/resend", otpLimiter, verifyOtpResendTurnstile, authController.resendOtp);

// Admin Microsoft Authenticator MFA. Public because admin has no auth token yet.
router.post("/admin-mfa/setup/start", otpLimiter, authController.adminMfaSetupStart);
router.post("/admin-mfa/setup/confirm", otpLimiter, authController.adminMfaSetupConfirm);
router.post("/admin-mfa/verify", otpLimiter, authController.adminMfaVerify);

// Device replacement login requests
router.get("/device-login-requests/:token/status", authController.getDeviceLoginRequestStatus);
router.get("/device-login-requests/:token/qr", authController.getDeviceLoginRequestQr);
router.post("/device-login-requests/:token/target", otpLimiter, authController.selectDeviceLoginTarget);
router.post("/device-login-requests/:token/approve", authenticate, authController.approveDeviceLoginRequest);
router.post("/device-login-requests/:token/otp", otpLimiter, authController.sendDeviceReplacementOtp);
router.post("/device-login-requests/:token/otp/verify", otpLimiter, authController.verifyDeviceReplacementOtp);

// Device session management
router.get("/sessions", authenticate, async (req, res) => {
  try {
    const paidPolicy = await DeviceSessionService.hasPaidDevicePolicy(req.user.id);
    if (paidPolicy) {
      await DeviceSessionService.hydrateRememberedDevices(req.user.id);
      const [rememberedDevices, sessions, currentDeviceKey] = await Promise.all([
        DeviceSessionService.getRememberedDevices(req.user.id),
        DeviceSessionService.getActiveSessions(req.user.id),
        DeviceSessionService.getSessionDeviceKey(req.user.jti, req.user.id),
      ]);
      const usage = rememberedDevices.reduce((acc, device) => {
        const type = device.device_type === "mobile" ? "mobile" : "desktop";
        acc[type] = (acc[type] || 0) + 1;
        return acc;
      }, { mobile: 0, desktop: 0 });
      return res.json({
        success: true,
        data: {
          paidPolicy: true,
          adminOnly: true,
          maxDevices: 2,
          usedDevices: rememberedDevices.length,
          rememberedDevices: rememberedDevices.map((device) => ({
            id: device.id,
            device_type: device.device_type || "desktop",
            device_info: device.device_info,
            ip_address: device.ip_address,
            first_seen_at: device.first_seen_at,
            last_seen_at: device.last_seen_at,
            last_login_at: device.last_login_at,
            isCurrent: Boolean(currentDeviceKey && device.device_key === currentDeviceKey),
          })),
          sessions,
          limits: { mobile: 2, desktop: 2 },
          usage,
          currentJti: req.user.jti,
          contactPhone: "0815913408",
          contactUrl: "https://zalo.me/0815913408",
        },
      });
    }

    const sessions = await DeviceSessionService.getActiveSessions(req.user.id);
    const limits = await DeviceSessionService.getDeviceLimits(req.user.id);
    const usage = sessions.reduce((acc, session) => {
      const type = session.device_type || "desktop";
      acc[type] = (acc[type] || 0) + 1;
      return acc;
    }, { mobile: 0, desktop: 0 });
    res.json({
      success: true,
      data: {
        paidPolicy: false,
        adminOnly: false,
        rememberedDevices: [],
        sessions,
        limits: { mobile: limits.mobile, desktop: limits.desktop },
        usage,
        maxDevices: limits.mobile + limits.desktop,
        currentJti: req.user.jti,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Lỗi lấy danh sách thiết bị" });
  }
});

router.delete("/sessions/:jti", authenticate, async (req, res) => {
  try {
    if (await DeviceSessionService.hasPaidDevicePolicy(req.user.id)) {
      return res.status(403).json({
        success: false,
        code: "DEVICE_ADMIN_ONLY",
        message: "Tài khoản đã mua gói học. Chỉ quản trị viên mới có thể xóa hoặc đổi thiết bị đã nhớ.",
        contactPhone: "0815913408",
        contactUrl: "https://zalo.me/0815913408",
      });
    }
    const removed = await DeviceSessionService.removeSession(req.params.jti, req.user.id);
    if (!removed) {
      return res.status(404).json({ success: false, message: "Không tìm thấy thiết bị" });
    }
    res.json({ success: true, message: "Đã đăng xuất thiết bị" });
  } catch (error) {
    res.status(500).json({ success: false, message: "Lỗi đăng xuất thiết bị" });
  }
});

router.delete("/sessions", authenticate, async (req, res) => {
  try {
    if (await DeviceSessionService.hasPaidDevicePolicy(req.user.id)) {
      return res.status(403).json({
        success: false,
        code: "DEVICE_ADMIN_ONLY",
        message: "Tài khoản đã mua gói học. Chỉ quản trị viên mới có thể xóa hoặc đổi thiết bị đã nhớ.",
        contactPhone: "0815913408",
        contactUrl: "https://zalo.me/0815913408",
      });
    }
    const removed = await DeviceSessionService.removeAllUserSessions(req.user.id, { exceptJti: req.user.jti });
    res.json({ success: true, message: "Đã đăng xuất tất cả thiết bị khác", data: { removed } });
  } catch (error) {
    res.status(500).json({ success: false, message: "Lỗi đăng xuất thiết bị khác" });
  }
});

module.exports = router;
