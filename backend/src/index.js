require("dotenv").config(); // reload env - 2026-02-19
// Keep the maintenance process independent of PostgreSQL, Socket.IO and workers.
if (process.env.MOLY_MAINTENANCE_MODE === "1") {
  require("../scripts/maintenance.cjs").startMaintenanceServer();
  return;
}
const http = require("http");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const db = require("./config/database");
const { runOptimizations } = require("./config/migrations");
const { aiRequestContextMiddleware } = require("./services/aiRequestContext");
const { getHttpOrigin, parseFeatureFlag } = require("./utils/courseFeatureConfig");
const {
  parseTrustProxySetting,
  ipOnlyKeyGenerator,
  userOrIpKeyGenerator,
  isExamSubmitPath,
  isExamCriticalPath,
  isStudyStationPath,
} = require("./utils/requestRateLimit");

const app = express();
const PORT = process.env.PORT || 5000;
const SERVER_TIMEOUT_MS = Number.parseInt(process.env.API_SERVER_TIMEOUT_MS || "1200000", 10);
// Course migrations are live, so courses are available by default. Keep the
// env flag as an explicit kill switch for deployments that need to disable the
// module temporarily.
const coursesEnabled = parseFeatureFlag(process.env.CSCA_COURSES_ENABLED ?? "true", "CSCA_COURSES_ENABLED");
const videoGatewayOrigin = getHttpOrigin(process.env.VIDEO_GATEWAY_BASE_URL, {
  requireHttps: process.env.NODE_ENV === "production",
});

function configureServerTimeouts(server) {
  if (!server || !Number.isFinite(SERVER_TIMEOUT_MS) || SERVER_TIMEOUT_MS <= 0) return server;
  server.requestTimeout = SERVER_TIMEOUT_MS;
  server.timeout = SERVER_TIMEOUT_MS;
  server.keepAliveTimeout = Number.parseInt(process.env.API_KEEP_ALIVE_TIMEOUT_MS || "65000", 10);
  server.headersTimeout = Math.max(server.keepAliveTimeout + 5000, 70000);
  return server;
}

// ====================================
// MIDDLEWARE
// ====================================

// Trust proxy (Vercel rewrite -> Railway edge -> Express = 2 hops by default)
app.set("trust proxy", parseTrustProxySetting(process.env.TRUST_PROXY_HOPS));

const ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'https://csca-moli-studio.vercel.app',
  'https://molycsca.com',
  'https://www.molycsca.com',
  'https://molystudio.online',
  'https://www.molystudio.online',
  'https://*.molystudio.online',
  'https://moli.studio',
  'https://www.moli.studio',
  'https://*.moli.studio',
];

// Allow FRONTEND_URL env var to add extra origins ( Railway/Vercel deployments )
const extraOrigins = (process.env.FRONTEND_URL || '').split(',').map(s => s.trim()).filter(Boolean);
const frameAncestorOrigins = [...new Set([...ALLOWED_ORIGINS, ...extraOrigins])];

// Security headers + CSP
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "https://accounts.google.com",
          "https://apis.google.com",
        ],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: [
          "'self'",
          "data:",
          "https://res.cloudinary.com",
          "https://ui-avatars.com",
          "https://lh3.googleusercontent.com",
        ],
        connectSrc: [
          "'self'",
          ...frameAncestorOrigins,
          "https://*.vercel.app",
          "https://*.molycsca.com",
          "https://*.molystudio.online",
          "wss://molycsca.com",
          "wss://www.molycsca.com",
          "https://*.moli.studio",
          "wss://molystudio.online",
          "wss://www.molystudio.online",
          "wss://moli.studio",
          "wss://www.moli.studio",
          "ws://localhost:*",
          "ws://127.0.0.1:*",
          ...(videoGatewayOrigin ? [videoGatewayOrigin] : []),
        ],
        mediaSrc: ["'self'", "blob:", ...(videoGatewayOrigin ? [videoGatewayOrigin] : [])],
        // Cho phép frontend nhúng PDF từ backend vào iframe
        frameAncestors: [
          "'self'",
          ...frameAncestorOrigins,
        ],
        objectSrc: ["'none'"],
      },
    },
    // Tắt X-Frame-Options để không conflict với frameAncestors CSP
    frameguard: false,
  }),
);

// Dynamic origin validator: matches against allowed list, supports subdomains
const corsOriginValidator = (origin, callback) => {
  if (!origin) return callback(null, true); // allow no-origin (server-to-server)
  if (process.env.NODE_ENV !== "production" && (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
    return callback(null, origin);
  }
  const allOrigins = [...ALLOWED_ORIGINS, ...extraOrigins];
  const allowed = allOrigins.some((entry) => {
    if (entry === origin || entry === "*") return true;
    if (!entry.includes("*")) return false;
    const pattern = entry
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, "[^/]+");
    return new RegExp(`^${pattern}$`).test(origin);
  });
  if (allowed) return callback(null, origin);
  callback(new Error(`Origin ${origin} not allowed by CORS`));
};

app.use(
  cors({
    origin: corsOriginValidator,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Cache-Control",
      "Pragma",
      "X-Requested-With",
      "X-Integration-Key",
      "X-Previous-Session",
      "X-Device-Id",
    ],
    exposedHeaders: [
      "Content-Disposition",
      "Content-Length",
      "Content-Range",
      "Accept-Ranges",
    ],
  }),
);
app.use(
  compression({
    filter: (req, res) => {
      if (req.path.includes("/files/") && req.path.endsWith("/stream")) {
        return false;
      }
      return compression.filter(req, res);
    },
  }),
); // Compress responses (skip binary delegated file streams to preserve Content-Length & progress)
const jsonBodyLimit = process.env.JSON_BODY_LIMIT || "2mb";
const urlEncodedBodyLimit = process.env.URLENCODED_BODY_LIMIT || "200kb";
app.use(express.json({
  limit: jsonBodyLimit,
  verify: (req, _res, buffer) => {
    req.rawBody = Buffer.from(buffer);
  },
}));
app.use("/sso/callback", (_req, res, next) => {
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store, private");
  next();
});
app.use(express.urlencoded({ extended: true, limit: urlEncodedBodyLimit }));
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
app.use(aiRequestContextMiddleware);

// ====================================
// RATE LIMITING
// ====================================
const isProduction = process.env.NODE_ENV === "production";
const globalWindowMs = Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const globalMax = Number(process.env.RATE_LIMIT_MAX || (isProduction ? 1000 : 5000));
const examActivityMax = Number(process.env.EXAM_RATE_LIMIT_MAX || (isProduction ? 1500 : 10000));
const examSubmitMax = Number(process.env.EXAM_SUBMIT_RATE_LIMIT_MAX || (isProduction ? 60 : 500));
const studyStationMax = Number(process.env.STUDY_STATION_RATE_LIMIT_MAX || (isProduction ? 800 : 5000));

// Global limiter: keyed by verified userId (fallback real client IP) so shared
// proxy / Wi-Fi / CGNAT users never throttle each other.
const globalLimiter = rateLimit({
  windowMs: globalWindowMs,
  max: globalMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKeyGenerator,
  validate: { keyGeneratorIpFallback: false, trustProxy: false },
  skip: (req) =>
    req.method === "OPTIONS" ||
    isExamCriticalPath(req.path) ||
    isStudyStationPath(req.path),
  message: {
    success: false,
    message: "Quá nhiều yêu cầu, vui lòng thử lại sau",
  },
});

// Dedicated high-ceiling limiter for active exam answer saves & violations.
const examActivityLimiter = rateLimit({
  windowMs: globalWindowMs,
  max: examActivityMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKeyGenerator,
  validate: { keyGeneratorIpFallback: false, trustProxy: false },
  skip: (req) => req.method === "OPTIONS" || isExamSubmitPath(`/attempts${req.path}`),
  message: {
    success: false,
    message: "Hệ thống đang quá tải tạm thời khi lưu bài. Vui lòng thử lại sau vài giây.",
  },
});

// Dedicated isolated limiter for exam submissions so heavy answer-saving or
// Study Station traffic can never block submitting an exam.
const examSubmitLimiter = rateLimit({
  windowMs: globalWindowMs,
  max: examSubmitMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKeyGenerator,
  validate: { keyGeneratorIpFallback: false, trustProxy: false },
  skip: (req) => req.method === "OPTIONS",
  message: {
    success: false,
    message: "Bạn gửi yêu cầu nộp bài quá nhanh. Vui lòng chờ vài giây rồi thử lại.",
  },
});

// Isolated limiter for Study Station HTTP fallback/actions so it never affects exams.
const studyStationLimiter = rateLimit({
  windowMs: globalWindowMs,
  max: studyStationMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKeyGenerator,
  validate: { keyGeneratorIpFallback: false, trustProxy: false },
  skip: (req) => req.method === "OPTIONS",
  message: {
    success: false,
    message: "Trạm học tập đang đồng bộ quá nhanh, vui lòng thử lại sau giây lát.",
  },
});

const authWindowMs = Number(
  process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000,
);
const authMax = Number(process.env.AUTH_RATE_LIMIT_MAX || (isProduction ? 40 : 400));

// Strict auth limiter: brute-force protection keyed by real client IP.
const authLimiter = rateLimit({
  windowMs: authWindowMs,
  max: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: ipOnlyKeyGenerator,
  validate: { keyGeneratorIpFallback: false, trustProxy: false },
  message: {
    success: false,
    message: "Quá nhiều yêu cầu xác thực, vui lòng thử lại sau 15 phút",
  },
  // A successful response from /login may only mean that an OTP was sent.
  // Count it as well so attackers cannot spam email OTPs indefinitely.
  skipSuccessfulRequests: false,
});

app.use("/api", globalLimiter);
app.use("/api/attempts/:attemptId/submit", examSubmitLimiter);
app.use("/api/attempts", examActivityLimiter);
app.use("/api/study-station", studyStationLimiter);
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/mobile-login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/google", authLimiter);
app.use("/api/auth/facebook", authLimiter);
app.use("/api/auth/forgot-password", authLimiter);
app.use("/api/auth/reset-password", authLimiter);
app.use("/api/auth/verify-email", authLimiter);

// ====================================
// ROUTES
// ====================================
app.get("/", (req, res) => {
  res.json({
    message: "CSCA API Server",
    version: "1.0.0",
    status: "running",
    endpoints: {
      auth: "/api/auth",
      users: "/api/users",
      posts: "/api/posts",
      exams: "/api/exams",
      stats: "/api/stats",
      materials: "/api/materials",
      vocabulary: "/api/vocabulary",
    },
  });
});

// Health check
app.get("/health", async (req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ status: "healthy", timestamp: new Date().toISOString() });
  } catch {
    // Don't expose DB error details publicly
    res.status(503).json({ status: "unhealthy" });
  }
});

// Integration readiness probe (secret-free DB + migrations 076-082 + runtime posture)
app.get("/health/integration", async (req, res) => {
  try {
    const { collectIntegrationReadiness } = require("./utils/integrationReadiness");
    let runtime = null;
    if (coursesEnabled) {
      try {
        runtime = require("./services/courseIntegrationRuntime");
      } catch {
        runtime = null;
      }
    }
    const readiness = await collectIntegrationReadiness({
      db,
      client: runtime?.client || null,
      env: process.env,
      workerStatus: typeof runtime?.getWorkerStatus === "function" ? runtime.getWorkerStatus() : null,
    });
    res.status(readiness.ready ? 200 : 503).json(readiness);
  } catch {
    res.status(503).json({
      status: "not_ready",
      ready: false,
      timestamp: new Date().toISOString(),
    });
  }
});

// ====================================
// API ROUTES
// ====================================
app.use("/api/auth", require("./routes/auth"));
const { userRouter: ssoUserRouter, inboundRouter: ssoInboundRouter } = require("./routes/ssoRoutes").createMolySsoRouters();
app.use("/api/sso", ssoUserRouter);
app.use("/api/integrations/v1/sso", ssoInboundRouter);
app.use("/api/integrations/v1", require("./routes/integrationRoutes"));
app.use("/api/users", require("./routes/users"));
app.use("/api", require("./routes/exams"));
app.use("/api", require("./routes/upload"));
app.use("/api/subjects", require("./routes/subjects"));
app.use("/api/posts", require("./routes/posts"));
app.use("/api/blog", require("./routes/seoBlogRoutes"));
app.use("/api/admin", require("./routes/adminRoutes"));
app.use("/api/admin/seo-blog", require("./routes/adminSeoBlogRoutes"));
app.use("/api/admin/exams", require("./routes/adminExamRoutes"));
app.use("/api/admin/images", require("./routes/imageRoutes"));
app.use("/api/admin/forum", require("./routes/adminForumRoutes"));
app.use("/api/admin/roadmap", require("./routes/adminRoadmapRoutes"));
app.use("/api/admin/vip", require("./routes/adminVipRoutes"));
app.use("/api/admin/qa", require("./routes/adminQaRoutes")); // Admin QA
app.use("/api/admin/report-center", require("./routes/adminReportCenterRoutes"));
app.use("/api/admin/risk-center", require("./routes/adminRiskCenterRoutes")); // Risk Center
app.use("/api/materials", require("./routes/materials"));
app.use("/api/vocabulary", require("./routes/vocabulary"));
app.use("/api/search", require("./routes/search")); // Global search
app.use("/api/stats", require("./routes/stats")); // Public stats (C8)
app.use("/api/leaderboard", require("./routes/leaderboard")); // Leaderboard
app.use("/api/settings", require("./routes/settings")); // Site settings (exam date)
app.use("/api/ai", require("./routes/ai")); // AI Analysis
app.use("/api/insights", require("./routes/insights")); // Learning Insights
app.use("/api/games", require("./routes/games")); // Mini games
app.use("/api/rank", require("./routes/rank")); // Ranked battles
app.use("/api/wallet", require("./routes/wallet")); // Coin wallet
app.use("/api/unlocks", require("./routes/unlocks")); // Coin unlocks
app.use("/api/notifications", require("./routes/notifications")); // Notifications
app.use("/api/email/preferences", require("./routes/emailPreferences")); // Marketing email preferences
app.use("/api/payments", require("./routes/payments")); // MoMo & Payments
app.use("/api/vip", require("./routes/vipPackageRoutes")); // VIP Packages
app.use("/api/coupons", require("./routes/couponRoutes")); // Coupons (validate & apply)
app.use("/api/contact", require("./routes/contact")); // Public contact form
app.use("/api/admin/coupons", require("./routes/adminCouponRoutes")); // Admin Coupon Management
app.use("/api/admin/gamification", require("./routes/adminGamificationRoutes")); // Admin game/rank/wallet control
app.use("/api/qa", require("./routes/qaRoutes")); // Q&A for Users
app.use("/api/messages", require("./routes/messages")); // Private messaging
app.use("/api/users", require("./routes/userProfile")); // Public user profiles
app.use("/api/users", require("./routes/userActions")); // Block/Report actions
app.use("/api/study-station", require("./routes/studyStationRoutes")); // Motivation station & study rooms

// CSCA Courses stay isolated behind the feature flag, while being enabled by
// default now that the course schema has been rolled out.
// Keep requires inside this block: a disabled/incomplete deployment must remain isolated.
let startCourseOutboxWorker = null;
if (coursesEnabled) {
  const { adminWriteLimiter } = require("./routes/courseRateLimiters");
  app.use("/api/courses", require("./routes/courseRoutes"));
  app.use("/api/me", require("./routes/meCourseRoutes"));
  app.use("/api/learning", require("./routes/learningRoutes"));
  app.use("/api/admin/courses", adminWriteLimiter, require("./routes/adminCourseRoutes"));
  app.use("/api/admin/course-teaching", adminWriteLimiter, require("./routes/teacherCourseRoutes"));
  app.use("/api/admin/course-media", require("./routes/courseMediaRoutes"));
  const {
    createCourseIntegrationMappingService,
  } = require("./services/courseIntegrationMappingService");
  const {
    createCourseIntegrationAdminRoutes,
  } = require("./routes/courseIntegrationAdminRoutes");
  const courseIntegrationRuntime = require("./services/courseIntegrationRuntime");
  startCourseOutboxWorker = () => {
    if (parseFeatureFlag(process.env.COURSE_INTEGRATION_WORKER_ENABLED, "COURSE_INTEGRATION_WORKER_ENABLED")) {
      const handle = courseIntegrationRuntime.startOutboxWorker();
      if (handle) return handle;
    }
    if (parseFeatureFlag(process.env.CSCA_VIDEO_COMMERCE_ENABLED, "CSCA_VIDEO_COMMERCE_ENABLED")) {
      return courseIntegrationRuntime.startVideoMaintenanceWorker();
    }
    return null;
  };
  const {
    authenticate,
    optionalAuth,
    authorizeAnyPermission,
  } = require("./middleware/authMiddleware");
  app.use(
    "/api/admin/course-integrations",
    adminWriteLimiter,
    createCourseIntegrationAdminRoutes({
      service: createCourseIntegrationMappingService(db),
      outbox: courseIntegrationRuntime.outbox,
      ownership: courseIntegrationRuntime.ownership,
      reconciliation: courseIntegrationRuntime.reconciliation,
      catalogSync: courseIntegrationRuntime.catalogSync,
      db,
      client: courseIntegrationRuntime.client,
      env: process.env,
      workerStatus: courseIntegrationRuntime.getWorkerStatus,
      authenticate,
      authorizeAnyPermission,
    }),
  );
  const {
    createCourseIntegrationV2Routes,
  } = require("./routes/courseIntegrationV2Routes");
  app.use(
    "/api/integrations/v2",
    createCourseIntegrationV2Routes({
      catalogSync: courseIntegrationRuntime.catalogSync,
    }),
  );
  if (parseFeatureFlag(process.env.CSCA_BUNNY_STREAM_ENABLED, 'CSCA_BUNNY_STREAM_ENABLED')) {
    app.use('/api/admin/bunny-media', require('./routes/bunnyMediaRoutes'));
  }

  // Disabled deployments never query the new commerce schema.
  if (parseFeatureFlag(process.env.CSCA_VIDEO_COMMERCE_ENABLED, "CSCA_VIDEO_COMMERCE_ENABLED")) {
    const { createVideoCommerceRepository } = require("./repositories/videoCommerceRepository");
    const { createVideoCommerceService } = require("./services/videoCommerceService");
    const { createVideoCommerceRoutes } = require("./routes/videoCommerceRoutes");
    const { authenticate, authorizePermission } = require("./middleware/authMiddleware");
    const { createVideoPaymentRoutes } = require("./routes/videoPaymentRoutes");
    const { createVideoAdminService } = require("./services/videoAdminService");
    const { createVideoCouponAdminService } = require("./services/videoCouponAdminService");
    const { createVideoShopRoutes } = require("./routes/videoShopRoutes");
    const videoAdmin = createVideoAdminService({ db, repository: createVideoCommerceRepository(db),
      payments: require("./services/videoPaymentRuntime"),
      recalculateVip: (id, client) => require("./models/User").recalculateVipSummary(id, client),
      sendRightsEmail: data => require("./services/emailService").sendVideoRightsEmail(data),
      salesEnabled: () => parseFeatureFlag(process.env.CSCA_VIDEO_COMMERCE_SALES_ENABLED, "CSCA_VIDEO_COMMERCE_SALES_ENABLED"),
      courseOutbox: courseIntegrationRuntime.outbox,
      courseOwnership: courseIntegrationRuntime.ownership,
    });
    if (typeof courseIntegrationRuntime.registerRightsEmailMaintenance === "function") {
      courseIntegrationRuntime.registerRightsEmailMaintenance(() => videoAdmin.retryRightsEmails());
    }
    app.use("/api/video-commerce", adminWriteLimiter, createVideoShopRoutes({ service: videoAdmin,
      coupons: createVideoCouponAdminService({ db, admin: videoAdmin }), authenticate, authorizePermission, optionalAuth }));
    app.use("/api/video-commerce/payments", adminWriteLimiter, createVideoPaymentRoutes({
      service: require("./services/videoPaymentRuntime"),
      authenticate,
      authorizePermission,
    }));
    app.use("/api/video-commerce", adminWriteLimiter, createVideoCommerceRoutes({
      service: createVideoCommerceService(createVideoCommerceRepository(db)),
      authenticate,
      authorizePermission,
    }));
  }
}

// ====================================
// ERROR HANDLING
// ====================================
// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: "Not Found" });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Error:", err);

  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Internal server error",
    ...(process.env.NODE_ENV === "development" && { stack: err.stack }),
  });
});

let sessionCleanupTimer = null;
require('./services/examRiskMail').startRetries();
function startSessionCleanupSchedule() {
  if (sessionCleanupTimer) return;
  const DeviceSessionService = require("./services/deviceSessionService");
  const runCleanup = () => {
    DeviceSessionService.cleanupExpired().catch((err) => {
      console.warn("[Sessions] Periodic cleanupExpired error:", err?.message || err);
    });
  };
  runCleanup();
  const intervalMs = Math.max(
    60 * 60 * 1000,
    Number.parseInt(process.env.SESSION_CLEANUP_INTERVAL_MS || String(6 * 60 * 60 * 1000), 10) || (6 * 60 * 60 * 1000),
  );
  sessionCleanupTimer = setInterval(runCleanup, intervalMs);
  if (typeof sessionCleanupTimer.unref === "function") {
    sessionCleanupTimer.unref();
  }
}

// ====================================
// SOCKET.IO
// ====================================
let io = null;
try {
  const { initSocket } = require('./socket');
  const httpServer = http.createServer(app);
  configureServerTimeouts(httpServer);
  io = initSocket(httpServer);
  const { setIO } = require('./socket/singleton');
  setIO(io);
  console.log('✅ Socket.io initialized');

  // ====================================
  // START SERVER
  // ====================================
  httpServer.listen(PORT, async () => {
    console.log(`
╔════════════════════════════════════════╗
║     CSCA API Server Started            ║
╠════════════════════════════════════════╣
║  Port:        ${PORT}                     ║
║  Environment: ${process.env.NODE_ENV || "development"}            ║
║  Database:    ${process.env.DB_NAME || "csca_db"}                ║
║  Socket.io:   Enabled                 ║
╚════════════════════════════════════════╝
  `);
    console.log(`🚀 Server running at http://localhost:${PORT}`);
    console.log(`📚 API Docs: http://localhost:${PORT}/`);
    console.log(`❤️  Health: http://localhost:${PORT}/health`);

    await runOptimizations();
    startSessionCleanupSchedule();
    if (startCourseOutboxWorker) startCourseOutboxWorker();
  });

  // Make io accessible to routes via app.locals
  app.locals.io = io;
} catch (err) {
  console.warn('⚠️  Socket.io failed to initialize, falling back to HTTP-only mode:', err.message);
  const server = app.listen(PORT, async () => {
    console.log(`🚀 Server running at http://localhost:${PORT}`);
    await runOptimizations();
    startSessionCleanupSchedule();
    if (startCourseOutboxWorker) startCourseOutboxWorker();
  });
  configureServerTimeouts(server);
}

// Handle unhandled promise rejections
process.on("unhandledRejection", (err) => {
  console.error("Unhandled Rejection:", err);
  process.exit(1);
});

module.exports = app;
