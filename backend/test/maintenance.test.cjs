const test = require("node:test");
const assert = require("node:assert/strict");
const { createMaintenanceServer } = require("../scripts/maintenance.cjs");

test("the production entry point stops before loading the DB in maintenance", (t) => {
  const maintenance = require("../scripts/maintenance.cjs");
  const old = process.env.MOLY_MAINTENANCE_MODE;
  const entry = require.resolve("../src/index.js");
  const db = require.resolve("../src/config/database.js");
  t.after(() => {
    delete require.cache[entry];
    if (old === undefined) delete process.env.MOLY_MAINTENANCE_MODE;
    else process.env.MOLY_MAINTENANCE_MODE = old;
  });
  process.env.MOLY_MAINTENANCE_MODE = "1";
  const start = t.mock.method(maintenance, "startMaintenanceServer", () => {});
  require(entry);
  assert.equal(start.mock.callCount(), 1);
  assert.equal(require.cache[db], undefined);
});

test("only the maintenance process health probe returns success", async t => {
  const server = createMaintenanceServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const probe = await fetch(base + "/health");
  assert.equal(probe.status, 200);
  assert.equal((await probe.json()).status, "maintenance");
  for (const [method, path] of [
    ["POST", "/health"], ["GET", "/api/settings/public"],
    ["POST", "/api/attempts/1/submit"], ["OPTIONS", "/api/auth/login"],
    ["GET", "/socket.io/"], ["POST", "/webhook"],
  ]) {
    const res = await fetch(base + path, { method });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("retry-after"), "300");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal((await res.json()).code, "MAINTENANCE");
  }
});
