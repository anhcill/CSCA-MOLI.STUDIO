const jwt = require("jsonwebtoken");
const { ipKeyGenerator } = require("express-rate-limit");

function parseTrustProxySetting(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return 2; // Vercel rewrite / CDN -> Railway Edge -> Express
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  const asNumber = Number.parseInt(normalized, 10);
  if (Number.isFinite(asNumber) && asNumber >= 0) {
    return asNumber;
  }
  return rawValue;
}

function normalizeIpValue(raw) {
  if (!raw || typeof raw !== "string") return "";
  const first = raw.split(",")[0].trim();
  if (!first) return "";
  return first.replace(/^::ffff:/i, "");
}

function extractClientIp(req) {
  const cfIp = normalizeIpValue(req.headers?.["cf-connecting-ip"]);
  if (cfIp) return cfIp;

  const vercelIp = normalizeIpValue(req.headers?.["x-vercel-forwarded-for"]);
  if (vercelIp) return vercelIp;

  const expressIp = normalizeIpValue(req.ip);
  if (expressIp) return expressIp;

  const forwarded = normalizeIpValue(req.headers?.["x-forwarded-for"]);
  if (forwarded) return forwarded;

  return normalizeIpValue(req.socket?.remoteAddress) || "unknown";
}

function getVerifiedUserIdForRateLimit(req) {
  if (req._rateLimitUserIdChecked) {
    return req._rateLimitUserId || null;
  }
  req._rateLimitUserIdChecked = true;

  if (req.user?.id) {
    req._rateLimitUserId = String(req.user.id);
    return req._rateLimitUserId;
  }

  const authHeader = req.headers?.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    req._rateLimitUserId = null;
    return null;
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    req._rateLimitUserId = null;
    return null;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    req._rateLimitUserId = null;
    return null;
  }

  try {
    const decoded = jwt.verify(token, secret);
    if (decoded && decoded.id !== undefined && decoded.id !== null) {
      req._rateLimitUserId = String(decoded.id);
      return req._rateLimitUserId;
    }
  } catch {
    // Expired or invalid tokens fall back to client IP limiting
  }

  req._rateLimitUserId = null;
  return null;
}

function ipOnlyKeyGenerator(req) {
  const ip = extractClientIp(req);
  if (ip === "unknown") return "ip:unknown";
  return `ip:${ipKeyGenerator(ip)}`;
}

function userOrIpKeyGenerator(req) {
  const userId = getVerifiedUserIdForRateLimit(req);
  if (userId) return `user:${userId}`;
  return ipOnlyKeyGenerator(req);
}

function isExamSubmitPath(pathValue) {
  return /^\/attempts\/\d+\/submit\/?$/i.test(String(pathValue || ""));
}

function isExamCriticalPath(pathValue) {
  const path = String(pathValue || "");
  return (
    isExamSubmitPath(path) ||
    /^\/attempts\/\d+\/answers(\/batch)?\/?$/i.test(path) ||
    /^\/attempts\/\d+\/violations\/?$/i.test(path)
  );
}

function isStudyStationPath(pathValue) {
  return /^\/study-station(\/|$)/i.test(String(pathValue || ""));
}

module.exports = {
  parseTrustProxySetting,
  extractClientIp,
  getVerifiedUserIdForRateLimit,
  ipOnlyKeyGenerator,
  userOrIpKeyGenerator,
  isExamSubmitPath,
  isExamCriticalPath,
  isStudyStationPath,
};
