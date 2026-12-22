const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const QRCode = require("qrcode");
const User = require("../models/User");
const UserActivity = require("../models/UserActivity");
const { OAuth2Client } = require("google-auth-library");
const emailService = require("../services/emailService");
const DeviceSessionService = require("../services/deviceSessionService");
const db = require("../config/database");
const { getAuthorizationContext } = require("../services/rbacService");
const adminMfaService = require("../services/adminMfaService");
const { getPrimaryFrontendUrl } = require("../utils/frontendUrl");
const {
  readSsoCookie,
  setSsoBrowserCookie,
  shouldUseSecureSsoCookie,
} = require("../utils/ssoPathPolicy");

const MOLY_DEVICE_ID_COOKIE = "moly_device_id";
const DEVICE_ID_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const CURRENT_TERMS_VERSION = "2026-12-16";
const CURRENT_PRIVACY_VERSION = "2026-12-17";
const SOCIAL_CONSENT_MESSAGE = "Hãy đọc và xác nhận điều khoản trên trang đăng ký để tạo tài khoản.";

const createEmailVerification = async (userId) => {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.query(
    `UPDATE users
     SET email_verify_token = $1, email_verify_expires = $2, updated_at = NOW()
     WHERE id = $3`,
    [tokenHash, expiresAt, userId],
  );
  const frontendUrl = getPrimaryFrontendUrl();
  return {
    verifyUrl: `${frontendUrl}/verify-email?token=${rawToken}&id=${userId}`,
    expiresAt,
  };
};

const getGooglePayloadFromCredential = async (credential) => {
  const ticket = await googleClient.verifyIdToken({
    idToken: credential,
    audience: process.env.GOOGLE_CLIENT_ID,
  });
  return ticket.getPayload();
};

const getGooglePayloadFromAccessToken = async (accessToken) => {
  const tokenInfo = await googleClient.getTokenInfo(accessToken);
  const audience = tokenInfo.audience || tokenInfo.aud;
  const validAudience = Array.isArray(audience)
    ? audience.includes(process.env.GOOGLE_CLIENT_ID)
    : audience === process.env.GOOGLE_CLIENT_ID;

  if (!validAudience) {
    throw new Error("Invalid Google token audience");
  }

  const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    throw new Error("Google userinfo request failed");
  }

  return response.json();
};

// ─── Rate limiting (in-memory, dùng Redis nếu scale) ─────────────────────────
const loginAttempts = new Map(); // email -> { count, lastAttempt }
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 phút

function checkRateLimit(email) {
  const key = email.toLowerCase();
  const now = Date.now();
  const attempts = loginAttempts.get(key);

  if (attempts) {
    // Reset nếu đã qua thời gian lockout
    if (now - attempts.lastAttempt > LOCKOUT_DURATION_MS) {
      loginAttempts.delete(key);
      return { blocked: false };
    }
    if (attempts.count >= MAX_LOGIN_ATTEMPTS) {
      const remainingMs = LOCKOUT_DURATION_MS - (now - attempts.lastAttempt);
      const remainingMin = Math.ceil(remainingMs / 60000);
      return { blocked: true, remainingMin };
    }
  }
  return { blocked: false };
}

function recordFailedAttempt(email) {
  const key = email.toLowerCase();
  const now = Date.now();
  const attempts = loginAttempts.get(key);
  if (attempts) {
    attempts.count++;
    attempts.lastAttempt = now;
  } else {
    loginAttempts.set(key, { count: 1, lastAttempt: now });
  }
}

function clearAttempts(email) {
  loginAttempts.delete(email.toLowerCase());
}

// ─── Input validation ─────────────────────────────────────────────────────────
function validateEmail(email) {
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(String(email).toLowerCase());
}

function validatePassword(password) {
  if (!password || password.length < 8)
    return "Mật khẩu phải có ít nhất 8 ký tự";
  if (!/[A-Za-z]/.test(password)) return "Mật khẩu phải chứa ít nhất 1 chữ cái";
  if (!/[0-9]/.test(password)) return "Mật khẩu phải chứa ít nhất 1 chữ số";
  return null; // valid
}

// ─── OTP helpers ──────────────────────────────────────────────────────────────
const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 phút
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function generateOtp() {
  // Math.random() không phù hợp cho mã xác thực. randomInt dùng nguồn ngẫu
  // nhiên mật mã của Node và không tạo ra giới hạn modulo dễ đoán.
  return crypto.randomInt(100000, 1000000).toString();
}

const hashChallengeToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

const isValidChallengeToken = (token) =>
  typeof token === "string" && /^[A-Za-z0-9_-]{40,128}$/.test(token);

const invalidateAuthChallenge = async (challengeToken) => {
  if (!isValidChallengeToken(challengeToken)) return;
  await db.query(
    `UPDATE auth_challenges
     SET consumed_at = COALESCE(consumed_at, NOW())
     WHERE challenge_hash = $1 AND consumed_at IS NULL`,
    [hashChallengeToken(challengeToken)],
  );
};

/**
 * Tạo challenge OTP opaque. Client không nhận userId/reason; mọi ràng buộc
 * của challenge được giữ trong DB và challenge cũ cùng mục đích sẽ bị hủy.
 */
async function createOtpChallenge(user, purpose = "login") {
  const challengeToken = crypto.randomBytes(32).toString("base64url");
  const challengeHash = hashChallengeToken(challengeToken);
  const otp = generateOtp();
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS);
  const client = await db.pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [Number(user.id)]);
    const activeChallenge = await client.query(
      `SELECT otp_sent_at
       FROM auth_challenges
       WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [user.id, purpose],
    );
    if (activeChallenge.rows[0]) {
      const elapsed = Date.now() - new Date(activeChallenge.rows[0].otp_sent_at).getTime();
      if (elapsed < OTP_RESEND_COOLDOWN_MS) {
        const error = new Error("OTP resend cooldown");
        error.code = "OTP_RESEND_TOO_SOON";
        error.statusCode = 429;
        error.retryAfterSeconds = Math.ceil(
          (OTP_RESEND_COOLDOWN_MS - elapsed) / 1000,
        );
        throw error;
      }
    }
    await client.query(
      `UPDATE auth_challenges
       SET consumed_at = COALESCE(consumed_at, NOW())
       WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
      [user.id, purpose],
    );
    await client.query(
      `INSERT INTO auth_challenges (
         challenge_hash, user_id, purpose, otp_hash, otp_expires_at, otp_sent_at
       ) VALUES ($1, $2, $3, $4, $5, NOW())`,
      [challengeHash, user.id, purpose, otpHash, expiresAt],
    );
    await client.query("COMMIT");
    return { challengeToken, otp, expiresAt };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Xác thực và consume challenge trong transaction. FOR UPDATE + điều kiện
 * consumed_at bảo đảm hai request song song không thể dùng lại cùng một OTP.
 */
async function verifyOtp(challengeToken, otp) {
  if (!isValidChallengeToken(challengeToken)) {
    return { valid: false, reason: "no_otp" };
  }

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT id, user_id, otp_hash, otp_expires_at, attempts, consumed_at
       FROM auth_challenges
       WHERE challenge_hash = $1 AND purpose = 'login'
       FOR UPDATE`,
      [hashChallengeToken(challengeToken)],
    );
    const challenge = result.rows[0];
    if (!challenge) {
      await client.query("ROLLBACK");
      return { valid: false, reason: "no_otp" };
    }
    if (challenge.consumed_at) {
      await client.query("ROLLBACK");
      return { valid: false, reason: "already_used" };
    }
    if (new Date(challenge.otp_expires_at) <= new Date()) {
      await client.query("ROLLBACK");
      return { valid: false, reason: "expired" };
    }
    if (Number(challenge.attempts) >= OTP_MAX_ATTEMPTS) {
      await client.query("ROLLBACK");
      return { valid: false, reason: "locked" };
    }

    const match = await bcrypt.compare(String(otp), challenge.otp_hash);
    if (!match) {
      await client.query(
        `UPDATE auth_challenges
         SET attempts = attempts + 1,
             consumed_at = CASE
               WHEN attempts + 1 >= $2 THEN NOW()
               ELSE consumed_at
             END
         WHERE id = $1`,
        [challenge.id, OTP_MAX_ATTEMPTS],
      );
      await client.query("COMMIT");
      return {
        valid: false,
        reason: Number(challenge.attempts) + 1 >= OTP_MAX_ATTEMPTS
          ? "locked"
          : "invalid",
      };
    }

    await client.query(
      `UPDATE auth_challenges
       SET consumed_at = NOW()
       WHERE id = $1 AND consumed_at IS NULL`,
      [challenge.id],
    );
    await client.query("COMMIT");
    return { valid: true, userId: Number(challenge.user_id) };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function resendOtpForChallenge(challengeToken) {
  if (!isValidChallengeToken(challengeToken)) {
    return { ok: false, reason: "no_otp" };
  }

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT c.id, c.user_id, c.otp_hash, c.otp_expires_at, c.otp_sent_at,
               c.attempts, c.consumed_at,
              u.email, u.full_name, u.username, u.is_active
       FROM auth_challenges c
       JOIN users u ON u.id = c.user_id
       WHERE c.challenge_hash = $1 AND c.purpose = 'login'
       FOR UPDATE`,
      [hashChallengeToken(challengeToken)],
    );
    const challenge = result.rows[0];
    if (!challenge || challenge.consumed_at || !challenge.is_active) {
      await client.query("ROLLBACK");
      return { ok: false, reason: "no_otp" };
    }
    if (new Date(challenge.otp_expires_at) <= new Date()) {
      await client.query("ROLLBACK");
      return { ok: false, reason: "expired" };
    }
    const sentAt = new Date(challenge.otp_sent_at).getTime();
    const elapsed = Date.now() - sentAt;
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      await client.query("ROLLBACK");
      return {
        ok: false,
        reason: "too_soon",
        retryAfterSeconds: Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000),
      };
    }

    const otp = generateOtp();
    const otpHash = await bcrypt.hash(otp, 10);
    const otpExpiresAt = new Date(Date.now() + OTP_EXPIRY_MS);

    await client.query(
      `UPDATE auth_challenges
       SET otp_hash = $2,
           otp_expires_at = $3,
           otp_sent_at = NOW(),
           attempts = 0
       WHERE id = $1 AND consumed_at IS NULL`,
      [challenge.id, otpHash, otpExpiresAt],
    );
    await client.query("COMMIT");
    return {
      ok: true,
      otp,
      email: challenge.email,
      name: challenge.full_name || challenge.username,
      restore: {
        challengeId: challenge.id,
        replacementOtpHash: otpHash,
        otpHash: challenge.otp_hash,
        otpExpiresAt: challenge.otp_expires_at,
        otpSentAt: challenge.otp_sent_at,
        attempts: Number(challenge.attempts || 0),
      },
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function restoreOtpAfterFailedResend(restore) {
  if (!restore) return;
  await db.query(
    `UPDATE auth_challenges
     SET otp_hash = $1,
         otp_expires_at = $2,
         otp_sent_at = $3,
         attempts = $4
     WHERE id = $5
       AND otp_hash = $6
       AND consumed_at IS NULL`,
    [
      restore.otpHash,
      restore.otpExpiresAt,
      restore.otpSentAt,
      restore.attempts,
      restore.challengeId,
      restore.replacementOtpHash,
    ],
  );
}

// ─── Parse user agent ────────────────────────────────────────────────────────
function parseUserAgent(ua) {
  if (!ua) return 'Thiết bị không xác định';
  if (/mobile/i.test(ua)) return 'Điện thoại di động';
  if (/tablet|ipad/i.test(ua)) return 'Máy tính bảng';
  if (/bot|crawler|spider/i.test(ua)) return 'Trình duyệt tự động';
  return 'Máy tính';
}

// ─── Get client IP ───────────────────────────────────────────────────────────
function getClientIp(req) {
  return (
    req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
    req?.headers?.['x-real-ip'] ||
    req?.connection?.remoteAddress ||
    '127.0.0.1'
  );
}

function getDeviceCookieSecret() {
  return String(process.env.DEVICE_ID_COOKIE_SECRET || process.env.JWT_SECRET || '').trim();
}

function signDeviceIdCookie(rawId) {
  const secret = getDeviceCookieSecret();
  if (!secret) return rawId;
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`moly_device_id:v1:${rawId}`)
    .digest("hex")
    .slice(0, 16);
  return `v1.${rawId}.${sig}`;
}

function parseDeviceIdCookie(cookieValue) {
  const raw = String(cookieValue || "").trim();
  if (!raw) return null;
  const secret = getDeviceCookieSecret();
  const signedMatch = raw.match(/^v1\.([A-Za-z0-9_-]{16,128})\.([a-f0-9]{16})$/);
  if (signedMatch) {
    if (!secret) return signedMatch[1];
    const expected = crypto
      .createHmac("sha256", secret)
      .update(`moly_device_id:v1:${signedMatch[1]}`)
      .digest("hex")
      .slice(0, 16);
    const a = Buffer.from(signedMatch[2], "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return signedMatch[1];
    }
    return null;
  }
  if (!secret && DEVICE_ID_RE.test(raw)) {
    return raw;
  }
  return null;
}

function readDeviceIdCookie(req) {
  if (!req) return null;
  const raw = readSsoCookie(req, MOLY_DEVICE_ID_COOKIE);
  return parseDeviceIdCookie(raw);
}

function getHeaderDeviceId(req) {
  const value = String(req?.headers?.['x-device-id'] || '').trim();
  return DEVICE_ID_RE.test(value) ? value : null;
}

function getClientDeviceId(req) {
  return readDeviceIdCookie(req) || getHeaderDeviceId(req);
}

function ensureDeviceIdCookie(req, res, { mintIfMissing = false } = {}) {
  const fromCookie = readDeviceIdCookie(req);
  const fromHeader = getHeaderDeviceId(req);
  const resolved = fromCookie || fromHeader || (mintIfMissing ? crypto.randomBytes(18).toString("base64url") : null);
  if (resolved && res && typeof res.setHeader === "function" && !fromCookie) {
    setSsoBrowserCookie(res, {
      name: MOLY_DEVICE_ID_COOKIE,
      value: signDeviceIdCookie(resolved),
      maxAgeSeconds: DEVICE_ID_COOKIE_MAX_AGE_SECONDS,
      path: "/",
      secure: shouldUseSecureSsoCookie(req),
    });
  }
  return resolved;
}

async function getUserDeviceLockState(user) {
  if (!user?.id) return null;
  if (user.device_limit_locked_at !== undefined) {
    return {
      device_limit_locked_at: user.device_limit_locked_at,
      device_limit_attempts: Number(user.device_limit_attempts || 0),
    };
  }
  try {
    const result = await db.query(
      `SELECT device_limit_locked_at, COALESCE(device_limit_attempts, 0) AS device_limit_attempts
       FROM users WHERE id = $1 LIMIT 1`,
      [user.id],
    );
    return result.rows[0] || null;
  } catch {
    return null;
  }
}

// ─── Token generation ─────────────────────────────────────────────────────────
const generateToken = (payload) => {
  const jti = payload?.jti || crypto.randomBytes(16).toString("hex"); // unique token ID
  return jwt.sign({ ...payload, jti }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "1d",
    issuer: "csca-app",
  });
};

const generateRefreshToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
    issuer: "csca-app",
  });
};

// VIP helper — checks both flag and expiry
const isVipActive = (user) =>
  user &&
  (user.is_vip === true ||
    user.subscription_tier === 'vip' ||
    user.subscription_tier === 'premium') &&
  (!user.vip_expires_at || new Date(user.vip_expires_at) > new Date());

const buildTokenPayload = (user) => ({
  id: user.id,
  email: user.email,
  role: user.role || "student",
  is_vip: isVipActive(user),
  vip_expires_at: user.vip_expires_at || null,
  jti: user.jti || null,
  subscription_tier: user.subscription_tier || 'basic',
  vip_package_id: user.vip_package_id || null,
  vip_allowed_subjects: user.vip_allowed_subjects || [],
});

const MODULE_ROLE_CODES = ['user_admin', 'exam_admin', 'content_admin', 'forum_admin', 'roadmap_admin', 'course_teacher'];
const ADMIN_MFA_TOKEN_AUDIENCE = "admin-mfa";

const isAdminUser = (user) => user?.role === "admin";

const generateAdminMfaToken = (user, stage = "verify") =>
  jwt.sign(
    { id: user.id, email: user.email, purpose: "admin_mfa", stage },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.ADMIN_MFA_TOKEN_TTL || "10m",
      issuer: "csca-app",
      audience: ADMIN_MFA_TOKEN_AUDIENCE,
    },
  );

const verifyAdminMfaToken = async (token) => {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, {
    issuer: "csca-app",
    audience: ADMIN_MFA_TOKEN_AUDIENCE,
  });
  if (decoded?.purpose !== "admin_mfa" || !decoded.id) {
    throw new Error("Invalid admin MFA token");
  }
  const user = await User.findById(decoded.id);
  if (!user || !user.is_active || !isAdminUser(user)) {
    throw new Error("Invalid admin MFA user");
  }
  return user;
};

const buildSafeUser = (user, authz, avatarFallback = null) => ({
  id: user.id,
  username: user.username,
  email: user.email,
  full_name: user.full_name,
  avatar: user.avatar || user.avatar_url || avatarFallback,
  avatar_url: user.avatar_url || avatarFallback,
  role: user.role || "student",
  bio: user.bio,
  is_vip: isVipActive(user),
  subscription_tier: user.subscription_tier || "basic",
  vip_expires_at: user.vip_expires_at || null,
  vip_package_id: user.vip_package_id || null,
  vip_allowed_subjects: user.vip_allowed_subjects || [],
  roles: authz.roles,
  permissions: authz.permissions,
  created_at: user.created_at,
});

const buildTokenPayloadWithMfa = (user, jti) => {
  const payload = buildTokenPayload({ ...user, jti, subscription_tier: user.subscription_tier || "basic" });
  if (isAdminUser(user)) {
    payload.admin_mfa = true;
    payload.admin_mfa_at = Math.floor(Date.now() / 1000);
  }
  return payload;
};

const buildRefreshPayloadWithMfa = (user, jti = null) => {
  const payload = { id: user.id };
  if (jti) payload.jti = jti;
  if (isAdminUser(user)) {
    payload.admin_mfa = true;
  }
  return payload;
};

const createDeviceLimitPayload = (error) => ({
  success: false,
  code: "DEVICE_LIMIT_REACHED",
  message: error.message || (error.paidPolicy ? "Tài khoản của bạn đã đạt giới hạn tối đa 2 thiết bị theo chính sách gói học. Vui lòng liên hệ Admin qua Zalo 0815913408 để được hỗ trợ kiểm tra hoặc cấp quyền thiết bị mới." : "Bạn đã dùng hết slot thiết bị."),
  data: {
    deviceType: error.deviceType,
    maxDevices: error.maxDevices,
    sessions: error.sessions || [],
    requestToken: error.requestToken || null,
    approveUrl: error.approveUrl || null,
    expiresAt: error.expiresAt || null,
    paidPolicy: Boolean(error.paidPolicy),
    attempts: Number(error.attempts || 0),
    adminOnly: Boolean(error.paidPolicy),
    contactPhone: "0815913408",
    contactUrl: "https://zalo.me/0815913408",
  },
});

const createDeviceLimitLockedPayload = (attempts = 4) => ({
  success: false,
  code: "DEVICE_LIMIT_LOCKED",
  message: "Tài khoản đã bị tạm khóa do vượt quá số lần thử đăng nhập thiết bị mới. Vui lòng liên hệ Admin qua Zalo 0815913408 để được hỗ trợ mở khóa.",
  data: { attempts, contactPhone: "0815913408", contactUrl: "https://zalo.me/0815913408" },
});

const isDeviceLimitError = (error) => error?.code === "DEVICE_LIMIT_REACHED";

const getFrontendUrl = () => getPrimaryFrontendUrl();

const buildDeviceApprovalUrl = (challengeToken) =>
  `${getFrontendUrl()}/login?deviceApproval=${encodeURIComponent(challengeToken)}`;

const maskEmail = (email = "") => {
  const [local, domain] = String(email).split("@");
  if (!local || !domain) return "email tài khoản";
  return `${local.slice(0, 2)}${"*".repeat(Math.max(3, local.length - 2))}@${domain}`;
};

const buildCompletedAuthData = async (user, jti) => {
  const authz = await resolveAuthorizationContext(user);
  return {
    user: buildSafeUser(user, authz),
    token: generateToken(buildTokenPayloadWithMfa(user, jti)),
    refreshToken: generateRefreshToken(buildRefreshPayloadWithMfa(user, jti)),
  };
};

const completeDeviceLoginRequest = async (req, res, request) => {
  const claimed = await DeviceSessionService.claimApprovedLoginRequest(request.challenge_token);
  if (!claimed) {
    const err = new Error("Yêu cầu thay thiết bị đã được sử dụng hoặc đã hết hạn.");
    err.statusCode = 409;
    err.code = "DEVICE_REQUEST_ALREADY_CLAIMED";
    throw err;
  }

  const user = await User.findById(claimed.user_id);
  const lockState = user ? await getUserDeviceLockState(user) : null;
  if (!user || !user.is_active || lockState?.device_limit_locked_at) {
    const err = new Error(
      lockState?.device_limit_locked_at
        ? createDeviceLimitLockedPayload(Number(lockState.device_limit_attempts || 4)).message
        : "Tài khoản không hợp lệ hoặc đã bị khóa.",
    );
    err.statusCode = 403;
    err.code = lockState?.device_limit_locked_at ? "DEVICE_LIMIT_LOCKED" : "ACCOUNT_DISABLED";
    throw err;
  }

  const deviceId = ensureDeviceIdCookie(req, res, { mintIfMissing: true });
  let jti = crypto.randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + (parseInt(process.env.JWT_REFRESH_EXPIRES_MS || "604800000", 10)));
  const session = await DeviceSessionService.registerSession({
    userId: user.id,
    jti,
    deviceInfo: claimed.new_device_info || req.get?.("User-Agent")?.substring(0, 200) || "Unknown",
    deviceType: claimed.device_type || DeviceSessionService.getDeviceTypeFromUserAgent(claimed.new_user_agent),
    ipAddress: claimed.new_ip_address || getClientIp(req),
    userAgent: claimed.new_user_agent || req.get?.("User-Agent"),
    expiresAt,
    deviceId,
  });
  jti = session.jti;

  return buildCompletedAuthData(user, jti);
};

const createAdminMfaRequiredResponse = async (user) => {
  const enabled = await adminMfaService.isMfaEnabled(user.id);
  return {
    success: true,
    message: enabled
      ? "Vui lòng nhập mã Microsoft Authenticator để hoàn tất đăng nhập admin."
      : "Admin cần bật Microsoft Authenticator để tiếp tục.",
    requiresAdminMfa: enabled,
    requiresAdminMfaSetup: !enabled,
    mfaToken: generateAdminMfaToken(user, enabled ? "verify" : "setup"),
    adminEmail: user.email,
  };
};

const completeLoginForUser = async (
  req,
  user,
  deviceInfo = "Unknown",
  activityAction = "login",
  avatarFallback = null,
  options = {},
) => {
  const resolvedDeviceId = options?.deviceId || getClientDeviceId(req);
  let jti = crypto.randomBytes(16).toString("hex");
  let isNewDevice = false;
  const expiresAt = new Date(Date.now() + (parseInt(process.env.JWT_REFRESH_EXPIRES_MS || "604800000", 10)));
  try {
    const session = await DeviceSessionService.registerSession({
      userId: user.id,
      jti,
      deviceInfo: req.get?.("User-Agent")?.substring(0, 200) || deviceInfo,
      ipAddress: getClientIp(req),
      userAgent: req.get?.("User-Agent"),
      expiresAt,
      previousSessionToken: req.get?.("X-Previous-Session"),
      deviceId: resolvedDeviceId,
    });
    jti = session.jti;
    isNewDevice = session?.isNewDevice === true;
  } catch (error) {
    if (isAdminUser(user) && isDeviceLimitError(error)) {
      console.warn(`[AUTH] Admin user ${user.id} bypassed DeviceLimitError: ${error.message}`);
    } else {
      if (!isDeviceLimitError(error)) throw error;
      if (error.paidPolicy) {
        const state = await DeviceSessionService.recordDeviceLimitViolation(user.id);
        if (state.device_limit_locked_at) {
          await DeviceSessionService.removeAllUserSessions(user.id).catch(() => {});
          const locked = new Error(createDeviceLimitLockedPayload(Number(state.device_limit_attempts || 4)).message);
          locked.statusCode = 403;
          locked.code = "DEVICE_LIMIT_LOCKED";
          locked.attempts = Number(state.device_limit_attempts || 4);
          throw locked;
        }
        throw error;
      }
      const deviceRequest = await DeviceSessionService.createLoginRequest({
        userId: user.id,
        deviceType: error.deviceType || DeviceSessionService.getDeviceTypeFromUserAgent(req.get?.("User-Agent")),
        deviceInfo: req.get?.("User-Agent")?.substring(0, 200) || deviceInfo,
        ipAddress: getClientIp(req),
        userAgent: req.get?.("User-Agent"),
        deviceId: resolvedDeviceId,
      });
      error.requestToken = deviceRequest.challengeToken;
      error.approveUrl = buildDeviceApprovalUrl(deviceRequest.challengeToken);
      error.expiresAt = deviceRequest.expiresAt;
      throw error;
    }
  }

  // Only claim pending VIP grants AFTER device session succeeds AND email is verified
  // (Google OAuth / Facebook OAuth / CSCA-Course SSO / verified email accounts).
  const isVerifiedAccount = user.email_verified !== false && user.is_verified !== false;
  if (isVerifiedAccount) {
    try {
      const vipGrantService = require("../services/vipGrantService");
      const claimed = await vipGrantService.claimPendingGrantsForUser(user);
      if (claimed?.claimedCount > 0) {
        const freshUser = await User.findById(user.id);
        if (freshUser) {
          user = { ...user, ...freshUser };
        }
      }
    } catch (claimErr) {
      console.error(`[AUTH] Pending VIP auto-claim failed for user#${user?.id}:`, claimErr.message);
    }
  }

  UserActivity.log(user.id, activityAction, {
    ip: getClientIp(req),
    userAgent: req.get?.("User-Agent"),
  });

  const authz = await resolveAuthorizationContext(user);
  const token = generateToken(buildTokenPayloadWithMfa(user, jti));
  const refreshToken = generateRefreshToken(buildRefreshPayloadWithMfa(user, jti));

  const authData = {
    user: buildSafeUser(user, authz, avatarFallback),
    token,
    refreshToken,
  };
  Object.defineProperty(authData, "_isNewDevice", {
    value: isNewDevice,
    enumerable: false,
  });
  return authData;
};

const respondWithCompletedLogin = async (req, res, user, message, activityAction = "login", avatarFallback = null) => {
  const data = await completeLoginForUser(req, user, "Unknown", activityAction, avatarFallback);
  return res.json({
    success: true,
    message,
    data,
  });
};

const resolveAuthorizationContext = async (user) => {
  let authz = { roles: [], permissions: [] };

  try {
    authz = await getAuthorizationContext(user.id);
  } catch (error) {
    console.error("Get auth context error:", error.message);
  }

  // Legacy fallback: chỉ áp dụng nếu user HOÀN TOÀN không có RBAC roles
  // Không được ghi đè roles module-specific (exam_admin, forum_admin, v.v.)
  const hasAnyModuleRole = authz.roles.some(r => MODULE_ROLE_CODES.includes(r) || r === 'super_admin');

  if (!hasAnyModuleRole && user.role === 'admin') {
    // User admin cũ chưa được migrate RBAC roles → fallback tạm thời
    console.warn(`[RBAC] User #${user.id} (${user.email}) is 'admin' but has no RBAC roles — applying legacy fallback. Please re-assign admin roles.`);
    authz.roles = ['super_admin'];
    authz.permissions = ['*'];
  }

  return authz;
};

// ─── Register ─────────────────────────────────────────────────────────────────
const register = async (req, res) => {
  try {
    const {
      username,
      email,
      password,
      full_name,
      acceptedTerms,
    } = req.body;

    // Validate input
    if (!username || !email || !password) {
      return res
        .status(400)
        .json({ success: false, message: "Vui lòng điền đầy đủ thông tin" });
    }

    if (req.body.ageConfirmed !== true) {
      return res.status(400).json({ success: false, code: "AGE_CONFIRMATION_REQUIRED", message: "Người dưới 16 tuổi cần liên hệ Moly cùng người đại diện để đăng ký." });
    }

    if (acceptedTerms !== true) {
      return res.status(400).json({
        success: false,
        code: "LEGAL_CONSENT_REQUIRED",
        message: "Bạn cần đồng ý Điều khoản sử dụng và Chính sách bảo mật",
      });
    }

    if (!validateEmail(email)) {
      return res
        .status(400)
        .json({ success: false, message: "Email không hợp lệ" });
    }

    if (username.length < 3 || username.length > 30) {
      return res
        .status(400)
        .json({ success: false, message: "Tên đăng nhập phải từ 3-30 ký tự" });
    }

    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Tên đăng nhập chỉ được chứa chữ cái, số và dấu gạch dưới",
        });
    }

    const pwError = validatePassword(password);
    if (pwError) {
      return res.status(400).json({ success: false, message: pwError });
    }

    const normalizedEmail = String(email).trim().toLowerCase();

    // Check duplicates
    const existingEmail = await User.findByEmail(normalizedEmail);
    if (existingEmail) {
      return res
        .status(409)
        .json({ success: false, message: "Email này đã được đăng ký" });
    }

    const existingUsername = await User.findByUsername(username);
    if (existingUsername) {
      return res
        .status(409)
        .json({ success: false, message: "Tên đăng nhập đã được sử dụng" });
    }

    // Pending VIP anti-hijack: if this email has an unclaimed pending VIP grant,
    // require real email ownership verification (or Google OAuth) before activating VIP.
    let hasPendingVip = false;
    try {
      const pendingRes = await db.query(
        `SELECT 1
         FROM pending_vip_grants
         WHERE email_normalized = $1
           AND status = 'pending'
         LIMIT 1`,
        [normalizedEmail],
      );
      hasPendingVip = pendingRes.rows.length > 0;
    } catch (pendingErr) {
      if (pendingErr?.code !== "42P01") {
        console.warn("[AUTH] Pending VIP pre-register check failed:", pendingErr.message);
      }
    }

    if (hasPendingVip) {
      const user = await User.create({
        username,
        email: normalizedEmail,
        password,
        full_name,
        emailVerified: false,
        termsVersion: CURRENT_TERMS_VERSION,
        privacyVersion: CURRENT_PRIVACY_VERSION,
      });

      let emailVerificationSent = false;
      try {
        const { verifyUrl } = await createEmailVerification(user.id);
        await emailService.sendVerificationEmail(
          user.email,
          user.full_name || username,
          verifyUrl,
        );
        emailVerificationSent = true;
      } catch (verifyMailErr) {
        console.error("[AUTH] Pending VIP verification email error:", verifyMailErr.message);
      }

      return res.status(201).json({
        success: true,
        requiresEmailVerification: true,
        hasPendingVip: true,
        message: "Đăng ký thành công! Email này có gói VIP chờ kích hoạt — vui lòng kiểm tra hộp thư để xác nhận email (hoặc đăng nhập bằng Google) để nhận VIP.",
        data: {
          email: user.email,
          emailVerificationSent,
          requiresEmailVerification: true,
          hasPendingVip: true,
        },
      });
    }

    // Create normal free user (preserves seamless free signup)
    const user = await User.create({
      username,
      email: normalizedEmail,
      password,
      full_name,
      termsVersion: CURRENT_TERMS_VERSION,
      privacyVersion: CURRENT_PRIVACY_VERSION,
    });

    emailService.sendWelcomeEmail(normalizedEmail, user.full_name || username).catch(() => {});

    const deviceId = ensureDeviceIdCookie(req, res, { mintIfMissing: true });
    const data = await completeLoginForUser(req, user, "Web Registration", "register", null, { deviceId });

    return res.status(201).json({
      success: true,
      message: "Đăng ký thành công!",
      data,
    });
  } catch (error) {
    console.error("Register error:", error.message);
    return res
      .status(500)
      .json({ success: false, message: "Đăng ký thất bại, vui lòng thử lại" });
  }
};

// ─── Login ────────────────────────────────────────────────────────────────────
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ success: false, message: "Vui lòng nhập email/tên đăng nhập và mật khẩu" });
    }

    // Accept email or username as identifier
    const rawIdentifier = String(email).trim();
    const identifier = rawIdentifier.includes("@")
      ? rawIdentifier.toLowerCase()
      : rawIdentifier;
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
    if (isEmail) {
      if (!validateEmail(identifier)) {
        return res
          .status(400)
          .json({ success: false, message: "Email không hợp lệ" });
      }
    }

    // Rate limit check
    const { blocked, remainingMin } = checkRateLimit(identifier);
    if (blocked) {
      return res.status(429).json({
        success: false,
        message: `Quá nhiều lần thử sai. Vui lòng thử lại sau ${remainingMin} phút`,
      });
    }

    const user = isEmail
      ? await User.findByEmail(identifier)
      : await User.findByUsername(identifier);

    if (!user || !user.password) {
      // Don't reveal whether email exists
      recordFailedAttempt(identifier);
      return res
        .status(401)
        .json({ success: false, message: "Tên đăng nhập hoặc mật khẩu không đúng" });
    }

    const deviceLock = user?.id
      ? (await db.query(`SELECT device_limit_locked_at, device_limit_attempts FROM users WHERE id = $1`, [user.id])).rows[0]
      : null;
    if (deviceLock?.device_limit_locked_at) {
      return res.status(403).json(createDeviceLimitLockedPayload(Number(deviceLock.device_limit_attempts || 4)));
    }
    if (!user.is_active) {
      return res
        .status(403)
        .json({ success: false, message: "Tài khoản đã bị vô hiệu hóa" });
    }

    const isPasswordValid = await User.comparePassword(password, user.password);
    if (!isPasswordValid) {
      recordFailedAttempt(identifier);
      return res
        .status(401)
        .json({ success: false, message: "Tên đăng nhập hoặc mật khẩu không đúng" });
    }

    // Success - clear attempts
    clearAttempts(identifier);

    if (isAdminUser(user)) {
      const mfaResponse = await createAdminMfaRequiredResponse(user);
      return res.json(mfaResponse);
    }

    const clientIp = getClientIp(req);
    const device = parseUserAgent(req.get('User-Agent'));
    const deviceId = ensureDeviceIdCookie(req, res, { mintIfMissing: true });
    const data = await completeLoginForUser(req, user, "Unknown", "login", null, { deviceId });

    if (data._isNewDevice) {
      emailService.sendSecurityAlert({
        email: user.email,
        name: user.full_name || user.username,
        event: 'login',
        ip: clientIp,
        location: null,
        device,
        time: new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
      }).catch(err => console.error('Login security email error:', err.message));
    }

    return res.json({
      success: true,
      message: "Đăng nhập thành công",
      data,
    });
  } catch (error) {
    if (error?.code === "DEVICE_LIMIT_LOCKED") {
      return res.status(403).json(createDeviceLimitLockedPayload(Number(error.attempts || 4)));
    }
    if (isDeviceLimitError(error)) {
      return res.status(409).json(createDeviceLimitPayload(error));
    }
    console.error("Login error:", error.message);
    return res
      .status(500)
      .json({
        success: false,
        message: "Đăng nhập thất bại, vui lòng thử lại",
      });
  }
};

  // ─── Get current user ─────────────────────────────────────────────────────────
const getCurrentUser = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }
    // Chỉ trả về các field an toàn, không bao giờ trả password hay reset token
    const authz = await resolveAuthorizationContext(user);
    
    // Tạo token mới để đồng bộ các thuộc tính như is_vip, subscription_tier
    const token = generateToken(buildTokenPayloadWithMfa({ ...user, jti: req.user.jti }, req.user.jti));

    return res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          full_name: user.full_name,
          display_name: user.full_name,
          avatar: user.avatar,
          avatar_url: user.avatar_url,
          role: user.role,
          bio: user.bio,
          phone: user.phone,
          study_goal: user.study_goal,
          target_score: user.target_score,
          is_verified: user.is_verified,
          is_active: user.is_active,
          is_vip: isVipActive(user),
          subscription_tier: user.subscription_tier || 'basic',
          vip_expires_at: user.vip_expires_at || null,
          vip_package_id: user.vip_package_id || null,
          vip_allowed_subjects: user.vip_allowed_subjects || [],
          coins: user.coins || 0,
          current_streak: user.current_streak || 0,
          longest_streak: user.longest_streak || 0,
          roles: authz.roles,
          permissions: authz.permissions,
          created_at: user.created_at,
        },
        token, // Gửi về frontend token mới
      },
    });
  } catch (error) {
    console.error("Get current user error:", error.message);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi lấy thông tin người dùng" });
  }
};

// ─── Logout ───────────────────────────────────────────────────────────────────
const logout = async (req, res) => {
  try {
    const { jti, exp, id } = req.user || {};

    // Log hành vi đăng xuất
    if (id) {
      UserActivity.log(id, 'logout', {
        ip: req.ip || req.connection?.remoteAddress,
        userAgent: req.get('User-Agent'),
      });
    }

    if (jti) {
      const refreshTtlMs = parseInt(process.env.JWT_REFRESH_EXPIRES_MS || "604800000", 10);
      const safeRefreshTtlMs = Number.isFinite(refreshTtlMs) && refreshTtlMs > 0 ? refreshTtlMs : 7 * 24 * 60 * 60 * 1000;
      const minExpiresAt = new Date(Date.now() + safeRefreshTtlMs);
      const accessExp = exp ? new Date(exp * 1000) : minExpiresAt;
      const expiresAt = accessExp > minExpiresAt ? accessExp : minExpiresAt;
      await db.query(
        `INSERT INTO token_blacklist (token_jti, user_id, expires_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (token_jti) DO UPDATE
         SET expires_at = GREATEST(token_blacklist.expires_at, EXCLUDED.expires_at)`,
        [jti, id, expiresAt],
      );
      // Also remove from device sessions
      await DeviceSessionService.removeSession(jti).catch(() => {});
      db.query("DELETE FROM token_blacklist WHERE expires_at < NOW()").catch(
        () => {},
      );
    }
    return res.json({ success: true, message: "Đăng xuất thành công" });
  } catch (error) {
    console.error("Logout error:", error.message);
    return res.status(503).json({
      success: false,
      code: "LOGOUT_REVOCATION_FAILED",
      message: "Chưa thể thu hồi phiên trên máy chủ. Vui lòng thử lại.",
    });
  }
};

// ─── Refresh Token ────────────────────────────────────────────────────────────
const refreshToken = async (req, res) => {
  try {
    const { refreshToken: token } = req.body;

    if (!token) {
      return res
        .status(400)
        .json({ success: false, message: "Refresh token không được để trống" });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET, {
        issuer: "csca-app",
      });
    } catch (err) {
      return res
        .status(401)
        .json({
          success: false,
          message: "Refresh token không hợp lệ hoặc đã hết hạn",
        });
    }

    const user = await User.findById(decoded.id);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    const deviceLock = await getUserDeviceLockState(user);
    if (deviceLock?.device_limit_locked_at) {
      return res
        .status(403)
        .json(createDeviceLimitLockedPayload(Number(deviceLock.device_limit_attempts || 4)));
    }

    if (!user.is_active) {
      return res
        .status(403)
        .json({ success: false, message: "Tài khoản đã bị vô hiệu hóa" });
    }

    if (isAdminUser(user) && decoded.admin_mfa !== true) {
      return res.status(401).json({
        success: false,
        message: "Admin can dang nhap lai va xac minh Microsoft Authenticator.",
        code: "ADMIN_MFA_REQUIRED",
      });
    }

    const sessionJti = decoded.jti;
    if (!sessionJti) {
      return res.status(401).json({
        success: false,
        message: "Phiên đăng nhập không hợp lệ, vui lòng đăng nhập lại",
        code: "SESSION_REVOKED",
      });
    }

    const activeSession = await DeviceSessionService.assertActiveSession(sessionJti, user.id);
    if (!activeSession) {
      return res.status(401).json({
        success: false,
        message: "Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại",
        code: "SESSION_REVOKED",
      });
    }
    await DeviceSessionService.touchSession(sessionJti, user.id).catch(() => {});

    const newToken = generateToken(buildTokenPayloadWithMfa(user, sessionJti));
    const newRefreshToken = generateRefreshToken(buildRefreshPayloadWithMfa(user, sessionJti));
    const expiresAt = new Date(jwt.decode(newRefreshToken).exp * 1000);
    if (!await DeviceSessionService.renewSession(sessionJti, user.id, expiresAt)) {
      return res.status(401).json({ success: false, code: "SESSION_REVOKED",
        message: "Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại" });
    }

    ensureDeviceIdCookie(req, res, { mintIfMissing: true });

    return res.json({
      success: true,
      data: { token: newToken, refreshToken: newRefreshToken },
    });
  } catch (error) {
    console.error("Refresh token error:", error.message);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi làm mới token" });
  }
};

// ─── Facebook OAuth (Authorization Code Flow) ───────────────────────────────
const FACEBOOK_OAUTH_VERSION = process.env.FACEBOOK_OAUTH_VERSION || 'v21.0';

const getBackendBaseUrl = (req) => {
  const configured = process.env.BACKEND_PUBLIC_URL;
  if (configured) return configured.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
};

const getFacebookRedirectUri = (req) => {
  return `${getBackendBaseUrl(req)}/api/auth/facebook/callback`;
};

const getFrontendCallbackUrl = () => {
  return `${getPrimaryFrontendUrl()}/auth/facebook/callback`;
};

const getAllowedFacebookRedirectOrigins = () => {
  const configured = (process.env.FRONTEND_URL || '')
    .split(',')
    .map(url => url.trim())
    .filter(Boolean);

  return new Set([
    'http://localhost:3000',
    'https://molycsca.com',
    'https://www.molycsca.com',
    'https://molystudio.online',
    'https://www.molystudio.online',
    'https://moli.studio',
    'https://www.moli.studio',
    ...configured,
  ].map(url => {
    try {
      return new URL(url).origin;
    } catch {
      return null;
    }
  }).filter(Boolean));
};

const isSafeRedirectUrl = (redirectUrl, fallbackUrl) => {
  try {
    const requested = new URL(redirectUrl);
    const fallback = new URL(fallbackUrl);
    return requested.pathname === '/auth/facebook/callback'
      && (requested.origin === fallback.origin || getAllowedFacebookRedirectOrigins().has(requested.origin));
  } catch {
    return false;
  }
};

const createFacebookState = (redirectUrl, acceptedTerms = false, registration = false) => {
  return jwt.sign({
    redirect: redirectUrl,
    acceptedTerms: acceptedTerms === true,
    registration,
  }, process.env.JWT_SECRET, {
    expiresIn: '10m',
    issuer: 'csca-app',
    audience: 'facebook-oauth',
  });
};

const parseFacebookState = (state, fallbackUrl) => {
  try {
    const decoded = jwt.verify(state, process.env.JWT_SECRET, {
      issuer: 'csca-app',
      audience: 'facebook-oauth',
    });
    if (decoded?.redirect && isSafeRedirectUrl(decoded.redirect, fallbackUrl)) {
      return {
        valid: true,
        redirect: decoded.redirect,
        acceptedTerms: decoded.acceptedTerms === true,
        registration: decoded.registration === true,
      };
    }
  } catch {
    // Ignore invalid/expired state
  }
  return { valid: false, redirect: fallbackUrl, acceptedTerms: false };
};

const getOAuthConfig = async (req, res) => {
  return res.json({
    success: true,
    data: {
      googleClientId: process.env.GOOGLE_CLIENT_ID || '',
      facebookEnabled: Boolean(process.env.FACEBOOK_APP_ID),
    },
  });
};

const buildRedirectWithHash = (baseUrl, params) => {
  const cleanBase = baseUrl.split('#')[0];
  const hash = new URLSearchParams(params).toString();
  return hash ? `${cleanBase}#${hash}` : cleanBase;
};

const facebookAuthStart = async (req, res) => {
  try {
    const facebookAppId = process.env.FACEBOOK_APP_ID;

    if (!facebookAppId) {
      return res
        .status(500)
        .json({ success: false, message: 'Thiếu cấu hình Facebook App' });
    }

    const fallbackRedirect = getFrontendCallbackUrl();
    const requestedRedirect = typeof req.query.redirect === 'string' ? req.query.redirect : '';
    const redirectTarget =
      requestedRedirect && isSafeRedirectUrl(requestedRedirect, fallbackRedirect)
        ? requestedRedirect
        : fallbackRedirect;

    const acceptedTerms = req.query.acceptedTerms === 'true';
    const state = createFacebookState(redirectTarget, acceptedTerms, req.query.intent === 'register' && req.query.ageConfirmed === 'true');
    const redirectUri = getFacebookRedirectUri(req);

    ensureDeviceIdCookie(req, res, { mintIfMissing: true });

    const authUrl = `https://www.facebook.com/${FACEBOOK_OAUTH_VERSION}/dialog/oauth?client_id=${encodeURIComponent(
      facebookAppId,
    )}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(
      state,
    )}&scope=email,public_profile&response_type=code`;

    return res.redirect(authUrl);
  } catch (error) {
    console.error('Facebook auth start error:', error.message);
    return res
      .status(500)
      .json({ success: false, message: 'Không thể khởi tạo đăng nhập Facebook' });
  }
};

const facebookAuthCallback = async (req, res) => {
  const fallbackRedirect = getFrontendCallbackUrl();
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const facebookState = state
    ? parseFacebookState(state, fallbackRedirect)
    : { valid: false, redirect: fallbackRedirect, acceptedTerms: false };
  const redirectTarget = facebookState.redirect;

  try {
    const { code, error, error_description } = req.query;
    const facebookAppId = process.env.FACEBOOK_APP_ID;
    const facebookAppSecret = process.env.FACEBOOK_APP_SECRET;

    if (!facebookState.valid) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'invalid_state',
          message: 'Phiên đăng nhập Facebook không hợp lệ hoặc đã hết hạn.',
        }),
      );
    }

    if (error) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: String(error),
          message: String(error_description || 'Facebook login failed'),
        }),
      );
    }

    if (!facebookAppId || !facebookAppSecret) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'missing_config',
          message: 'Thiếu cấu hình Facebook App',
        }),
      );
    }

    if (!code || typeof code !== 'string') {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'missing_code',
          message: 'Thiếu mã xác thực Facebook',
        }),
      );
    }

    const redirectUri = getFacebookRedirectUri(req);
    const tokenUrl = `https://graph.facebook.com/${FACEBOOK_OAUTH_VERSION}/oauth/access_token?client_id=${encodeURIComponent(
      facebookAppId,
    )}&redirect_uri=${encodeURIComponent(redirectUri)}&client_secret=${encodeURIComponent(
      facebookAppSecret,
    )}&code=${encodeURIComponent(code)}`;

    const tokenRes = await fetch(tokenUrl);
    const tokenData = await tokenRes.json();

    if (!tokenRes.ok || !tokenData?.access_token) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'token_exchange_failed',
          message: 'Không thể lấy access token từ Facebook',
        }),
      );
    }

    const accessToken = tokenData.access_token;
    const profileUrl = `https://graph.facebook.com/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(
      accessToken,
    )}`;
    const profileRes = await fetch(profileUrl);
    const profileData = await profileRes.json();

    if (!profileRes.ok || !profileData?.id) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'profile_fetch_failed',
          message: 'Không thể xác thực Facebook',
        }),
      );
    }

    const { id: facebookId, email, name, picture } = profileData;
    const avatarUrl = picture?.data?.url || null;
    const displayName = name || email;

    if (!email) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'missing_email',
          message: 'Facebook không cung cấp email. Vui lòng cho phép quyền email.',
        }),
      );
    }

    let user = await User.findByFacebookId(facebookId);

    if (!user) {
      const existingUser = await User.findByEmail(email);

      if (existingUser) {
        user = await User.linkFacebookAccount(existingUser.id, facebookId, avatarUrl);
      } else {
        // Older login pages sent acceptedTerms automatically. Require explicit sign-up.
        if (!facebookState.registration || !facebookState.acceptedTerms) {
          return res.redirect(buildRedirectWithHash(redirectTarget, {
            error: 'legal_consent_required',
            message: SOCIAL_CONSENT_MESSAGE,
          }));
        }
        user = await User.createFromFacebook({
          facebookId,
          email,
          name: displayName,
          picture: avatarUrl,
          termsVersion: CURRENT_TERMS_VERSION,
          privacyVersion: CURRENT_PRIVACY_VERSION,
        });
        emailService.sendWelcomeEmail(email, displayName).catch(() => {});
      }
    }

    if (user.device_limit_locked_at) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'device_limit_locked',
          message: createDeviceLimitLockedPayload(Number(user.device_limit_attempts || 4)).message,
        }),
      );
    }

    if (!user.is_active) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'account_disabled',
          message: 'Tài khoản đã bị vô hiệu hóa',
        }),
      );
    }

    const fbDeviceLock = await getUserDeviceLockState(user);
    if (fbDeviceLock?.device_limit_locked_at) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'device_limit_locked',
          message: createDeviceLimitLockedPayload(Number(fbDeviceLock.device_limit_attempts || 4)).message,
        }),
      );
    }

    if (isAdminUser(user)) {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'admin_mfa_required',
          message: 'Admin vui long dang nhap bang Google hoac email de xac minh Microsoft Authenticator.',
        }),
      );
    }

    const deviceId = ensureDeviceIdCookie(req, res, { mintIfMissing: true });
    const data = await completeLoginForUser(req, user, "Facebook OAuth", "facebook_login", avatarUrl, { deviceId });

    return res.redirect(
      buildRedirectWithHash(redirectTarget, {
        token: data.token,
        refreshToken: data.refreshToken,
      }),
    );
  } catch (error) {
    console.error('Facebook auth callback error:', error.message);
    if (error?.code === "DEVICE_LIMIT_LOCKED") {
      return res.redirect(
        buildRedirectWithHash(redirectTarget, {
          error: 'device_limit_locked',
          message: error.message || createDeviceLimitLockedPayload(Number(error.attempts || 4)).message,
        }),
      );
    }
    if (isDeviceLimitError(error)) {
      const hashParams = {
        error: 'device_limit_reached',
        message: error.message,
      };
      if (error.paidPolicy) hashParams.paidPolicy = '1';
      if (error.requestToken) hashParams.requestToken = error.requestToken;
      return res.redirect(buildRedirectWithHash(redirectTarget, hashParams));
    }
    return res.redirect(
      buildRedirectWithHash(redirectTarget, {
        error: 'server_error',
        message: 'Đăng nhập Facebook thất bại, vui lòng thử lại',
      }),
    );
  }
};

// ─── Google OAuth ─────────────────────────────────────────────────────────────
const googleAuth = async (req, res) => {
  try {
    const {
      credential,
      accessToken,
      acceptedTerms,
    } = req.body;

    if (!credential && !accessToken) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Google credential không được để trống",
        });
    }

    // Verify Google token
    let payload;
    try {
      payload = credential
        ? await getGooglePayloadFromCredential(credential)
        : await getGooglePayloadFromAccessToken(accessToken);
    } catch (err) {
      return res
        .status(401)
        .json({ success: false, message: "Google token không hợp lệ" });
    }

    const { sub: googleId, email, name, picture, email_verified } = payload;
    const isGoogleEmailVerified = email_verified === true || email_verified === 'true';

    if (!isGoogleEmailVerified) {
      return res
        .status(400)
        .json({ success: false, message: "Email Google chưa được xác thực" });
    }

    // 1. Tìm theo Google ID (user đã đăng nhập Google trước)
    let user = await User.findByGoogleId(googleId);

    if (!user) {
      // 2. Tìm theo email
      const existingUser = await User.findByEmail(email);

      if (existingUser) {
        // If auto-linking Google onto an unverified local account (possible pre-hijack),
        // invalidate the local password and revoke any prior sessions.
        const wasUnverified = existingUser.email_verified === false || existingUser.is_verified === false;
        user = await User.linkGoogleAccount(existingUser.id, googleId, picture, {
          invalidatePassword: wasUnverified,
        });
        if (wasUnverified) {
          await DeviceSessionService.removeAllUserSessions(existingUser.id).catch(() => {});
        }
      } else {
        if (req.body.intent !== 'register' || req.body.ageConfirmed !== true || acceptedTerms !== true) {
          return res.status(400).json({
            success: false,
            code: 'LEGAL_CONSENT_REQUIRED',
            message: SOCIAL_CONSENT_MESSAGE,
          });
        }
        user = await User.createFromGoogle({
          googleId,
          email,
          name,
          picture,
          termsVersion: CURRENT_TERMS_VERSION,
          privacyVersion: CURRENT_PRIVACY_VERSION,
        });

        // Gửi email chào mừng (không block response)
        emailService.sendWelcomeEmail(email, name).catch(() => {});
      }
    }

    if (user.device_limit_locked_at) {
      return res
        .status(403)
        .json(createDeviceLimitLockedPayload(Number(user.device_limit_attempts || 4)));
    }

    if (!user.is_active) {
      return res
        .status(403)
        .json({ success: false, message: "Tài khoản đã bị vô hiệu hóa" });
    }

    const googleDeviceLock = await getUserDeviceLockState(user);
    if (googleDeviceLock?.device_limit_locked_at) {
      return res
        .status(403)
        .json(createDeviceLimitLockedPayload(Number(googleDeviceLock.device_limit_attempts || 4)));
    }

    if (isAdminUser(user)) {
      const mfaResponse = await createAdminMfaRequiredResponse(user);
      return res.json(mfaResponse);
    }

    const deviceId = ensureDeviceIdCookie(req, res, { mintIfMissing: true });
    const data = await completeLoginForUser(req, user, "Google OAuth", "google_login", picture, { deviceId });

    return res.json({
      success: true,
      message: "Đăng nhập Google thành công",
      data,
    });
  } catch (error) {
    if (error?.code === "DEVICE_LIMIT_LOCKED") {
      return res.status(403).json(createDeviceLimitLockedPayload(Number(error.attempts || 4)));
    }
    if (isDeviceLimitError(error)) {
      return res.status(409).json(createDeviceLimitPayload(error));
    }
    console.error("Google auth error:", error.message);
    return res
      .status(500)
      .json({
        success: false,
        message: "Đăng nhập Google thất bại, vui lòng thử lại",
      });
  }
};


// ─── Forgot Password ──────────────────────────────────────────────────────────
const forgotPassword = async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();

    if (!email || !/\S+@\S+\.\S+/.test(email)) {
      return res
        .status(400)
        .json({ success: false, message: "Email không hợp lệ" });
    }

    // Always return 200 to prevent user enumeration
    const user = await User.findByEmail(email);
    if (!user || !user.is_active) {
      return res.json({
        success: true,
        message:
          "Nếu email tồn tại, chúng tôi đã gửi hướng dẫn đặt lại mật khẩu.",
      });
    }

    // Generate cryptographically secure token
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    await db.query(
      "UPDATE users SET password_reset_token = $1, password_reset_expires = $2 WHERE id = $3",
      [tokenHash, expiresAt, user.id],
    );

    const frontendUrl = getPrimaryFrontendUrl();
    const resetUrl = `${frontendUrl}/reset-password?token=${rawToken}&id=${user.id}`;

    try {
      await emailService.sendPasswordResetEmail(email, resetUrl);
    } catch (emailErr) {
      console.error("❌ Failed to send reset email:", emailErr.message);
    }

    return res.json({
      success: true,
      message:
        "Nếu email tồn tại, chúng tôi đã gửi hướng dẫn đặt lại mật khẩu.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi server, vui lòng thử lại" });
  }
};

// ─── Reset Password ───────────────────────────────────────────────────────────
const resetPassword = async (req, res) => {
  try {
    const { token, userId, newPassword } = req.body;
    const numericUserId = Number(userId);

    if (
      typeof token !== "string" ||
      !/^[a-f0-9]{64}$/i.test(token) ||
      !Number.isInteger(numericUserId) ||
      numericUserId <= 0 ||
      typeof newPassword !== "string" ||
      !newPassword
    ) {
      return res
        .status(400)
        .json({ success: false, message: "Thiếu thông tin bắt buộc" });
    }

    if (newPassword.length < 8) {
      return res
        .status(400)
        .json({ success: false, message: "Mật khẩu phải có ít nhất 8 ký tự" });
    }
    if (!/[a-zA-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Mật khẩu phải có ít nhất 1 chữ cái và 1 số",
        });
    }

    // Hash the incoming token to compare with stored hash
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

    const newHash = await bcrypt.hash(newPassword, 12);

    // Đổi mật khẩu và thu hồi mọi phiên trong cùng transaction. Điều này
    // ngăn token reset bị dùng hai lần và không để phiên cũ còn hiệu lực.
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      const updated = await client.query(
        `UPDATE users
         SET password = $1,
             password_reset_token = NULL,
             password_reset_expires = NULL,
             updated_at = NOW()
         WHERE id = $2
           AND password_reset_token = $3
           AND password_reset_expires > NOW()
         RETURNING id`,
        [newHash, numericUserId, tokenHash],
      );

      if (updated.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          message: "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn",
        });
      }

      const sessions = await client.query(
        `DELETE FROM user_sessions
         WHERE user_id = $1
         RETURNING jti, user_id, expires_at`,
        [numericUserId],
      );
      if (sessions.rows.length > 0) {
        const values = sessions.rows
          .map((_, index) => `($${index * 3 + 1}, $${index * 3 + 2}, $${index * 3 + 3})`)
          .join(', ');
        const params = sessions.rows.flatMap((session) => [
          session.jti,
          session.user_id,
          session.expires_at,
        ]);
        await client.query(
          `INSERT INTO token_blacklist (token_jti, user_id, expires_at)
           VALUES ${values}
           ON CONFLICT (token_jti) DO NOTHING`,
          params,
        );
      }
      await client.query("COMMIT");
    } catch (transactionError) {
      await client.query("ROLLBACK").catch(() => {});
      throw transactionError;
    } finally {
      client.release();
    }

    return res.json({
      success: true,
      message:
        "Đặt lại mật khẩu thành công. Vui lòng đăng nhập với mật khẩu mới.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi server, vui lòng thử lại" });
  }
};

// ─── Verify OTP ────────────────────────────────────────────────────────────────
const verifyOtpController = async (req, res) => {
  try {
    const challengeToken = String(req.body?.challengeToken || '').trim();
    const otp = String(req.body?.otp || '').trim();

    if (!isValidChallengeToken(challengeToken) || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ success: false, message: 'Thiếu challenge hoặc OTP hợp lệ.' });
    }

    const result = await verifyOtp(challengeToken, otp);
    if (!result.valid) {
      const msgs = {
        no_otp: 'Không tìm thấy phiên xác thực. Vui lòng đăng nhập lại.',
        expired: 'Mã OTP đã hết hạn. Vui lòng đăng nhập lại để nhận mã mới.',
        already_used: 'Mã OTP đã được sử dụng. Vui lòng đăng nhập lại.',
        invalid: 'Mã OTP không đúng. Vui lòng thử lại.',
        locked: 'Bạn đã nhập sai OTP quá nhiều lần. Vui lòng đăng nhập lại.',
      };
      return res.status(result.reason === 'locked' ? 429 : 400).json({
        success: false,
        code: result.reason === 'locked' ? 'OTP_ATTEMPTS_EXCEEDED' : 'OTP_INVALID',
        message: msgs[result.reason] || 'OTP không hợp lệ.',
      });
    }

    const user = await User.findById(result.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    }
    const otpDeviceLock = await getUserDeviceLockState(user);
    if (otpDeviceLock?.device_limit_locked_at) {
      return res.status(403).json(createDeviceLimitLockedPayload(Number(otpDeviceLock.device_limit_attempts || 4)));
    }
    if (!user.is_active) {
      return res.status(403).json({ success: false, message: 'Tài khoản đã bị vô hiệu hóa' });
    }

    if (isAdminUser(user)) {
      const mfaResponse = await createAdminMfaRequiredResponse(user);
      return res.json(mfaResponse);
    }

    // Xác thực thành công — tạo token
    const deviceId = ensureDeviceIdCookie(req, res, { mintIfMissing: true });
    let jti = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + (parseInt(process.env.JWT_REFRESH_EXPIRES_MS || '604800000')));
    const session = await DeviceSessionService.registerSession({
      userId: user.id,
      jti,
      deviceInfo: req.get('User-Agent')?.substring(0, 200) || 'Unknown',
      ipAddress: getClientIp(req),
      userAgent: req.get('User-Agent'),
      expiresAt,
      previousSessionToken: req.get('X-Previous-Session'),
      deviceId,
    });
    jti = session.jti;

    const token = generateToken(buildTokenPayload({ ...user, jti, subscription_tier: user.subscription_tier || 'basic' }));
    const refreshToken = generateRefreshToken(buildRefreshPayloadWithMfa({ ...user, jti }, jti));
    const authz = await resolveAuthorizationContext(user);

    return res.json({
      success: true,
      message: 'Xác thực OTP thành công',
      data: {
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          full_name: user.full_name,
          avatar: user.avatar,
          avatar_url: user.avatar_url,
          role: user.role,
          bio: user.bio,
          is_vip: isVipActive(user),
          subscription_tier: user.subscription_tier || 'basic',
          vip_expires_at: user.vip_expires_at || null,
          vip_package_id: user.vip_package_id || null,
          vip_allowed_subjects: user.vip_allowed_subjects || [],
          roles: authz.roles,
          permissions: authz.permissions,
          created_at: user.created_at,
        },
        token,
        refreshToken,
      },
    });
  } catch (error) {
    if (error?.code === "DEVICE_LIMIT_LOCKED") {
      return res.status(403).json(createDeviceLimitLockedPayload(Number(error.attempts || 4)));
    }
    if (isDeviceLimitError(error)) {
      if (error.paidPolicy) {
        const state = await DeviceSessionService.recordDeviceLimitViolation(error.userId || 0).catch(() => null);
        if (state?.device_limit_locked_at) return res.status(403).json(createDeviceLimitLockedPayload(Number(state.device_limit_attempts || 4)));
      }
      return res.status(409).json(createDeviceLimitPayload(error));
    }
    console.error('Verify OTP error:', error);
    return res.status(500).json({ success: false, message: 'Lỗi xác thực OTP.' });
  }
};

// ─── Resend OTP ───────────────────────────────────────────────────────────────
const adminMfaSetupStart = async (req, res) => {
  try {
    const { mfaToken } = req.body;
    if (!mfaToken) {
      return res.status(400).json({ success: false, message: "Thieu token MFA." });
    }

    const user = await verifyAdminMfaToken(mfaToken);
    const enabled = await adminMfaService.isMfaEnabled(user.id);
    if (enabled) {
      return res.status(400).json({
        success: false,
        message: "Admin da bat Microsoft Authenticator. Hay nhap ma de dang nhap.",
      });
    }

    const setup = await adminMfaService.createSetupChallenge(user);
    return res.json({
      success: true,
      message: "Quet QR bang Microsoft Authenticator roi nhap ma 6 so.",
      data: setup,
    });
  } catch (error) {
    console.error("Admin MFA setup start error:", error.message);
    return res.status(401).json({
      success: false,
      message: "Phien MFA khong hop le hoac da het han. Vui long dang nhap lai.",
      code: "ADMIN_MFA_TOKEN_INVALID",
    });
  }
};

const adminMfaSetupConfirm = async (req, res) => {
  try {
    const { mfaToken, code } = req.body;
    if (!mfaToken || !code) {
      return res.status(400).json({ success: false, message: "Thieu token MFA hoac ma xac minh." });
    }

    const user = await verifyAdminMfaToken(mfaToken);
    const result = await adminMfaService.confirmSetup(user, code);
    if (!result.success) {
      return res.status(400).json(result);
    }

    const data = await completeLoginForUser(req, user, "Microsoft Authenticator", "admin_mfa_setup");
    return res.json({
      success: true,
      message: "Da bat Microsoft Authenticator. Hay luu ma du phong.",
      data,
      backupCodes: result.backupCodes,
    });
  } catch (error) {
    if (error?.code === "DEVICE_LIMIT_LOCKED") {
      return res.status(403).json(createDeviceLimitLockedPayload(Number(error.attempts || 4)));
    }
    if (isDeviceLimitError(error)) {
      return res.status(409).json(createDeviceLimitPayload(error));
    }
    console.error("Admin MFA setup confirm error:", error.message);
    return res.status(401).json({
      success: false,
      message: "Phien MFA khong hop le hoac da het han. Vui long dang nhap lai.",
      code: "ADMIN_MFA_TOKEN_INVALID",
    });
  }
};

const adminMfaVerify = async (req, res) => {
  try {
    const { mfaToken, code } = req.body;
    if (!mfaToken || !code) {
      return res.status(400).json({ success: false, message: "Thieu token MFA hoac ma xac minh." });
    }

    const user = await verifyAdminMfaToken(mfaToken);
    const result = await adminMfaService.verifyLoginCode(user, code);
    if (!result.success) {
      return res.status(400).json(result);
    }

    const data = await completeLoginForUser(req, user, "Microsoft Authenticator", "admin_mfa_login");
    return res.json({
      success: true,
      message: result.usedBackupCode
        ? `Dang nhap thanh cong bang ma du phong. Con ${result.remainingBackupCodes} ma.`
        : "Xac minh Microsoft Authenticator thanh cong.",
      data,
    });
  } catch (error) {
    if (error?.code === "DEVICE_LIMIT_LOCKED") {
      return res.status(403).json(createDeviceLimitLockedPayload(Number(error.attempts || 4)));
    }
    if (isDeviceLimitError(error)) {
      return res.status(409).json(createDeviceLimitPayload(error));
    }
    console.error("Admin MFA verify error:", error.message);
    return res.status(401).json({
      success: false,
      message: "Phien MFA khong hop le hoac da het han. Vui long dang nhap lai.",
      code: "ADMIN_MFA_TOKEN_INVALID",
    });
  }
};

const getDeviceLoginRequestStatus = async (req, res) => {
  try {
    const request = await DeviceSessionService.getLoginRequest(req.params.token);
    if (!request) {
      return res.status(404).json({ success: false, message: "Yêu cầu thay thiết bị không tồn tại." });
    }
    if (new Date(request.expires_at) < new Date() && request.status === "pending") {
      await DeviceSessionService.expireLoginRequest(request.challenge_token);
      return res.status(410).json({ success: false, code: "DEVICE_REQUEST_EXPIRED", message: "Yêu cầu thay thiết bị đã hết hạn." });
    }
    if (request.status === "completed" && request.replacement_jti) {
      if (request.claimed_at) {
        return res.status(409).json({
          success: false,
          code: "DEVICE_REQUEST_ALREADY_CLAIMED",
          message: "Yêu cầu thay thiết bị đã được sử dụng.",
        });
      }
      if (new Date(request.expires_at) < new Date()) {
        return res.status(410).json({ success: false, code: "DEVICE_REQUEST_EXPIRED", message: "Yêu cầu thay thiết bị đã hết hạn." });
      }
      const claimed = await DeviceSessionService.claimCompletedLoginRequest(request.challenge_token);
      if (!claimed) {
        return res.status(409).json({
          success: false,
          code: "DEVICE_REQUEST_ALREADY_CLAIMED",
          message: "Yêu cầu thay thiết bị đã được sử dụng hoặc đã hết hạn.",
        });
      }
      const user = await User.findById(claimed.user_id);
      const lockState = user ? await getUserDeviceLockState(user) : null;
      if (!user || !user.is_active || lockState?.device_limit_locked_at) {
        return res.status(403).json(
          lockState?.device_limit_locked_at
            ? createDeviceLimitLockedPayload(Number(lockState.device_limit_attempts || 4))
            : { success: false, code: "ACCOUNT_DISABLED", message: "Tài khoản không hợp lệ hoặc đã bị khóa." },
        );
      }
      const active = await DeviceSessionService.assertActiveSession(claimed.replacement_jti, claimed.user_id);
      if (!active) {
        return res.status(410).json({ success: false, code: "DEVICE_REQUEST_EXPIRED", message: "Phiên đăng nhập mới không còn hiệu lực." });
      }
      ensureDeviceIdCookie(req, res, { mintIfMissing: true });
      const data = await buildCompletedAuthData(user, claimed.replacement_jti);
      return res.json({ success: true, status: "completed", data });
    }
    if (request.status === "approved") {
      const data = await completeDeviceLoginRequest(req, res, request);
      return res.json({ success: true, status: "completed", data });
    }
    const sessions = (await DeviceSessionService.getActiveSessions(request.user_id))
      .filter((session) => (session.device_type || "desktop") === request.device_type);
    const maxDevices = await DeviceSessionService.getUserMaxDevices(request.user_id, request.device_type);
    return res.json({
      success: true,
      status: request.status,
      expiresAt: request.expires_at,
      deviceType: request.device_type,
      deviceLimit: request.status === "pending" ? {
        deviceType: request.device_type,
        maxDevices,
        sessions,
        requestToken: request.challenge_token,
        approveUrl: buildDeviceApprovalUrl(request.challenge_token),
        expiresAt: request.expires_at,
        targetSessionJti: request.target_session_jti || null,
      } : undefined,
    });
  } catch (error) {
    console.error("Device login status error:", error.message);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Không kiểm tra được yêu cầu thay thiết bị." });
  }
};

const getDeviceLoginRequestQr = async (req, res) => {
  try {
    const request = await DeviceSessionService.getLoginRequest(req.params.token);
    if (!request || request.status !== "pending" || new Date(request.expires_at) < new Date()) {
      return res.status(410).json({ success: false, code: "DEVICE_REQUEST_EXPIRED", message: "Yêu cầu thay thiết bị đã hết hạn." });
    }
    if (await DeviceSessionService.hasPaidDevicePolicy(request.user_id)) {
      return res.status(403).json({
        success: false,
        code: "DEVICE_ADMIN_ONLY",
        message: "Tài khoản đã mua gói học. Chỉ quản trị viên mới có thể xóa hoặc đổi thiết bị.",
      });
    }
    const svg = await QRCode.toString(buildDeviceApprovalUrl(request.challenge_token), {
      type: "svg",
      margin: 1,
      width: 180,
      errorCorrectionLevel: "M",
    });
    res.set("Cache-Control", "no-store");
    return res.type("image/svg+xml").send(svg);
  } catch (error) {
    console.error("Device approval QR error:", error.message);
    return res.status(500).json({ success: false, message: "Không thể tạo mã QR." });
  }
};

const selectDeviceLoginTarget = async (req, res) => {
  try {
    const { sessionJti } = req.body || {};
    if (!sessionJti) {
      return res.status(400).json({ success: false, message: "Vui lòng chọn thiết bị cần đăng xuất." });
    }
    const existingRequest = await DeviceSessionService.getLoginRequest(req.params.token);
    if (existingRequest && await DeviceSessionService.hasPaidDevicePolicy(existingRequest.user_id)) {
      return res.status(403).json({
        success: false,
        code: "DEVICE_ADMIN_ONLY",
        message: "Tài khoản đã mua gói học. Chỉ quản trị viên mới có thể xóa hoặc đổi thiết bị.",
      });
    }
    const request = await DeviceSessionService.setLoginRequestTarget(req.params.token, sessionJti);
    if (!request) {
      return res.status(409).json({ success: false, code: "DEVICE_TARGET_INVALID", message: "Thiết bị đã chọn không còn khả dụng hoặc yêu cầu đã hết hạn." });
    }
    return res.json({ success: true, message: "Đã chọn thiết bị cần thay.", targetSessionJti: request.target_session_jti });
  } catch (error) {
    console.error("Select device target error:", error.message);
    return res.status(500).json({ success: false, message: "Không thể chọn thiết bị cần thay." });
  }
};

const approveDeviceLoginRequest = async (req, res) => {
  try {
    const request = await DeviceSessionService.getLoginRequest(req.params.token);
    if (!request) {
      return res.status(404).json({ success: false, message: "Yêu cầu thay thiết bị không tồn tại." });
    }
    if (request.user_id !== req.user.id) {
      return res.status(403).json({ success: false, message: "Bạn không có quyền duyệt yêu cầu này." });
    }
    if (request.status !== "pending" || new Date(request.expires_at) < new Date()) {
      return res.status(410).json({ success: false, code: "DEVICE_REQUEST_EXPIRED", message: "Yêu cầu thay thiết bị đã hết hạn." });
    }

    const newJti = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + parseInt(process.env.JWT_REFRESH_EXPIRES_MS || "604800000", 10));
    await DeviceSessionService.approveLoginRequestWithSession(
      request.challenge_token,
      req.user.id,
      req.user.jti,
      newJti,
      expiresAt,
    );
    return res.json({ success: true, message: "Đã duyệt thiết bị mới. Thiết bị hiện tại sẽ đăng xuất." });
  } catch (error) {
    console.error("Device login approve error:", error.message);
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.message || "Không thể duyệt thiết bị mới.",
    });
  }
};

const sendDeviceReplacementOtp = async (req, res) => {
  try {
    const request = await DeviceSessionService.getLoginRequest(req.params.token);
    if (!request || request.status !== "pending" || new Date(request.expires_at) < new Date()) {
      return res.status(410).json({ success: false, code: "DEVICE_REQUEST_EXPIRED", message: "Yêu cầu thay thiết bị đã hết hạn." });
    }
    if (await DeviceSessionService.hasPaidDevicePolicy(request.user_id)) {
      return res.status(403).json({
        success: false,
        code: "DEVICE_ADMIN_ONLY",
        message: "Tài khoản đã mua gói học. Chỉ quản trị viên mới có thể xóa hoặc đổi thiết bị.",
      });
    }
    if (!request.target_session_jti) {
      return res.status(400).json({ success: false, code: "DEVICE_TARGET_REQUIRED", message: "Vui lòng chọn thiết bị cần đăng xuất trước." });
    }
    if (request.otp_sent_at && Date.now() - new Date(request.otp_sent_at).getTime() < 60000) {
      const retryAfterSeconds = Math.ceil((60000 - (Date.now() - new Date(request.otp_sent_at).getTime())) / 1000);
      return res.status(429).json({ success: false, code: "OTP_RESEND_TOO_SOON", message: `Vui lòng đợi ${retryAfterSeconds} giây trước khi gửi lại OTP.`, retryAfterSeconds });
    }
    const user = await User.findById(request.user_id);
    if (!user || !user.email) {
      return res.status(404).json({ success: false, message: "Không tìm thấy tài khoản." });
    }
    const otp = generateOtp();
    const otpHash = await bcrypt.hash(otp, 10);
    const otpExpiresAt = new Date(Date.now() + OTP_EXPIRY_MS);
    const stored = await DeviceSessionService.storeLoginRequestOtp(request.challenge_token, otpHash, otpExpiresAt);
    if (!stored) {
      return res.status(410).json({ success: false, code: "DEVICE_REQUEST_EXPIRED", message: "Yêu cầu thay thiết bị đã hết hạn." });
    }
    await emailService.sendOtpEmail({
      email: user.email,
      name: user.full_name || user.username,
      otp,
      reason: "device_replace",
    });
    return res.json({
      success: true,
      message: `Đã gửi OTP đến ${maskEmail(user.email)}.`,
      maskedEmail: maskEmail(user.email),
      retryAfterSeconds: 60,
    });
  } catch (error) {
    console.error("Device replacement OTP error:", error.message);
    return res.status(500).json({ success: false, message: "Không thể gửi OTP thay thiết bị." });
  }
};

const verifyDeviceReplacementOtp = async (req, res) => {
  try {
    const { otp } = req.body || {};
    if (!/^\d{6}$/.test(String(otp || ""))) {
      return res.status(400).json({ success: false, message: "OTP phải gồm đúng 6 chữ số." });
    }
    const jti = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + parseInt(process.env.JWT_REFRESH_EXPIRES_MS || "604800000", 10));
    const request = await DeviceSessionService.replaceSessionWithOtp({
      challengeToken: req.params.token,
      otp: String(otp),
      newJti: jti,
      expiresAt,
    });
    const user = await User.findById(request.user_id);
    const data = await buildCompletedAuthData(user, jti);
    emailService.sendSecurityAlert({
      email: user.email,
      name: user.full_name || user.username,
      event: "device_replaced",
      ip: request.new_ip_address || getClientIp(req),
      location: null,
      device: parseUserAgent(request.new_user_agent),
      time: new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }),
    }).catch(() => {});
    return res.json({ success: true, message: "Đã xác minh và đăng nhập thiết bị mới.", data });
  } catch (error) {
    console.error("Device replacement verify error:", error.message);
    return res.status(error.statusCode || 500).json({ success: false, code: error.code, message: error.message || "Không thể xác minh thay thiết bị." });
  }
};

const resendOtp = async (req, res) => {
  try {
    const challengeToken = String(req.body?.challengeToken || '').trim();
    if (!isValidChallengeToken(challengeToken)) {
      return res.status(400).json({ success: false, message: 'Phiên xác thực không hợp lệ.' });
    }

    const result = await resendOtpForChallenge(challengeToken);
    if (!result.ok) {
      if (result.reason === 'too_soon') {
        return res.status(429).json({
          success: false,
          code: 'OTP_RESEND_TOO_SOON',
          retryAfterSeconds: result.retryAfterSeconds,
          message: `Vui lòng đợi ${result.retryAfterSeconds} giây trước khi gửi lại OTP.`,
        });
      }
      return res.status(result.reason === 'expired' ? 410 : 400).json({
        success: false,
        code: 'OTP_CHALLENGE_INVALID',
        message: 'Phiên xác thực đã hết hạn. Vui lòng đăng nhập lại.',
      });
    }

    try {
      await emailService.sendOtpEmail({
        email: result.email,
        name: result.name,
        otp: result.otp,
        reason: 'login',
      });
    } catch (emailError) {
      await restoreOtpAfterFailedResend(result.restore).catch((restoreError) => {
        console.error('Restore OTP after email failure:', restoreError.message);
      });
      throw emailError;
    }

    return res.json({
      success: true,
      message: 'Đã gửi lại mã OTP.',
      retryAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    });
  } catch (error) {
    console.error('Resend OTP error:', error);
    return res.status(500).json({ success: false, message: 'Lỗi gửi lại OTP.' });
  }
};

// ─── Resend Email Verification ───────────────────────────────────────────────
const resendVerificationEmail = async (req, res) => {
  const genericResponse = {
    success: true,
    message:
      "Nếu tài khoản tồn tại và chưa xác minh, Moly đã gửi một email xác minh mới.",
  };

  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!validateEmail(email)) {
      return res.status(400).json({ success: false, message: "Email không hợp lệ" });
    }

    const user = await User.findByEmail(email);
    if (!user || !user.is_active || user.is_verified) {
      return res.json(genericResponse);
    }

    const { verifyUrl } = await createEmailVerification(user.id);
    try {
      await emailService.sendVerificationEmail(
        user.email,
        user.full_name || user.username,
        verifyUrl,
      );
    } catch (emailError) {
      console.error("Resend verification email failed:", emailError.message);
    }
    return res.json(genericResponse);
  } catch (error) {
    console.error("Resend verification email error:", error);
    return res.status(500).json({
      success: false,
      message: "Chưa thể gửi lại email xác minh. Vui lòng thử lại sau.",
    });
  }
};

// ─── Verify Email ─────────────────────────────────────────────────────────────
const verifyEmail = async (req, res) => {
  try {
    const { token, userId } = req.body;

    if (!token || !userId) {
      return res
        .status(400)
        .json({ success: false, message: "Thiếu thông tin xác nhận" });
    }

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

    const accountResult = await db.query(
      "SELECT id, email, is_verified FROM users WHERE id = $1",
      [userId],
    );
    const account = accountResult.rows[0];
    if (!account) {
      return res.status(400).json({
        success: false,
        code: "EMAIL_VERIFICATION_LINK_INVALID",
        message: "Liên kết xác nhận không hợp lệ hoặc đã hết hạn",
      });
    }
    if (account.is_verified) {
      return res.json({
        success: true,
        message: "Email đã được xác minh trước đó. Bạn có thể đăng nhập.",
      });
    }

    const result = await db.query(
      `SELECT id FROM users
       WHERE id = $1
         AND email_verify_token = $2
         AND email_verify_expires > NOW()`,
      [userId, tokenHash],
    );

    if (result.rows.length === 0) {
      return res
        .status(400)
        .json({
          success: false,
          code: "EMAIL_VERIFICATION_LINK_INVALID",
          message: "Liên kết xác nhận không hợp lệ hoặc đã hết hạn",
        });
    }

    await db.query(
      `UPDATE users
       SET is_verified = true,
           email_verified = true,
           email_verify_token = NULL,
           email_verify_expires = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [userId],
    );

    let claimedVipCount = 0;
    try {
      const verifiedUser = (await User.findById(userId)) || {
        id: Number(userId),
        email: account.email,
      };
      const vipGrantService = require("../services/vipGrantService");
      const claimed = await vipGrantService.claimPendingGrantsForUser({
        ...verifiedUser,
        is_verified: true,
        email_verified: true,
      });
      claimedVipCount = Number(claimed?.claimedCount || 0);
    } catch (claimErr) {
      console.error(`[AUTH] Pending VIP claim on verifyEmail failed for user#${userId}:`, claimErr.message);
    }

    return res.json({
      success: true,
      claimedVipCount,
      message: claimedVipCount > 0
        ? "Email đã được xác nhận và gói VIP chờ kích hoạt của bạn đã được mở thành công! Bạn có thể đăng nhập ngay."
        : "Email đã được xác nhận thành công! Bạn có thể đăng nhập bình thường.",
    });
  } catch (error) {
    console.error("Verify email error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi server, vui lòng thử lại" });
  }
};

const devLogin = async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({ success: false, message: "Dev login is not allowed in production." });
  }

  try {
    const targetEmail = req.body?.email || "ducanhle28072003@gmail.com";
    const user = (await User.findByEmail(targetEmail)) || (await User.findById(5));
    if (!user) {
      return res.status(404).json({ success: false, message: "Dev user not found" });
    }

    let jti = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + (parseInt(process.env.JWT_REFRESH_EXPIRES_MS || "604800000", 10)));
    try {
      const session = await DeviceSessionService.registerSession({
        userId: user.id,
        jti,
        deviceInfo: "Local Dev Environment",
        deviceType: "desktop",
        ipAddress: getClientIp(req),
        userAgent: req.get("User-Agent") || "Local Dev",
        expiresAt,
        deviceId: getClientDeviceId(req),
      });
      jti = session.jti;
    } catch (e) {
      console.warn("[devLogin] registerSession ignored:", e.message);
    }

    const data = await buildCompletedAuthData(user, jti);
    return res.json({
      success: true,
      message: "Đăng nhập Local Dev thành công",
      data,
    });
  } catch (error) {
    console.error("devLogin error:", error.message);
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  devLogin,
  register,
  login,
  getCurrentUser,
  logout,
  refreshToken,
  getOAuthConfig,
  googleAuth,
  facebookAuthStart,
  facebookAuthCallback,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerificationEmail,
  verifyOtp: verifyOtpController,
  getDeviceLoginRequestStatus,
  getDeviceLoginRequestQr,
  selectDeviceLoginTarget,
  approveDeviceLoginRequest,
  sendDeviceReplacementOtp,
  verifyDeviceReplacementOtp,
  adminMfaSetupStart,
  adminMfaSetupConfirm,
  adminMfaVerify,
  resendOtp,
  completeLoginForUser,
  ensureDeviceIdCookie,
  createDeviceLimitLockedPayload,
  createDeviceLimitPayload,
  isDeviceLimitError,
};
