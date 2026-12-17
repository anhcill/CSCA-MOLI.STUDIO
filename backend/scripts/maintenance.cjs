// Standalone entry point. Never import the application, DB or workers here.
const http = require("node:http");

function createMaintenanceServer() {
  return http.createServer((req, res) => {
    const probe = ["GET", "HEAD"].includes(req.method) && req.url === "/health";
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-Maintenance-Mode", "1");
    if (probe) {
      // Liveness of the maintenance process only.
      res.end(JSON.stringify({ status: "maintenance" }));
      return;
    }
    res.statusCode = 503;
    res.setHeader("Retry-After", "300");
    res.end(JSON.stringify({
      success: false,
      code: "MAINTENANCE",
      message: "Hệ thống đang bảo trì. Vui lòng thử lại sau.",
    }));
  });
}

function startMaintenanceServer() {
  const server = createMaintenanceServer();
  server.listen(Number(process.env.PORT || 5000), "0.0.0.0");
  process.once("SIGTERM", () => server.close());
}

if (require.main === module) startMaintenanceServer();
module.exports = { createMaintenanceServer, startMaintenanceServer };
