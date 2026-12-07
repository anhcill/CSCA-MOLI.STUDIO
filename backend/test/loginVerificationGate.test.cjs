const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../src/config/database');
const User = require('../src/models/User');
const UserActivity = require('../src/models/UserActivity');
const emailService = require('../src/services/emailService');
const DeviceSessionService = require('../src/services/deviceSessionService');
const adminMfaService = require('../src/services/adminMfaService');
const authController = require('../src/controllers/authController');

function responseRecorder() {
  let resolve;
  const done = new Promise(value => { resolve = value; });
  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      resolve(this);
      return this;
    },
  };
  return { response, done };
}

test('student login completes directly without email verification or OTP gate', async () => {
  const originals = {
    findByEmail: User.findByEmail,
    comparePassword: User.comparePassword,
    query: db.query,
    registerSession: DeviceSessionService.registerSession,
    sendSecurityAlert: emailService.sendSecurityAlert,
    activityLog: UserActivity.log,
    jwtSecret: process.env.JWT_SECRET,
    jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
  };

  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.JWT_REFRESH_SECRET = 'test-jwt-refresh-secret';

  User.findByEmail = async () => ({
    id: 91,
    username: 'new_user',
    email: 'new@example.com',
    full_name: 'New User',
    password: 'stored-hash',
    is_active: true,
    is_verified: false,
    terms_accepted_at: new Date('2026-04-01T00:00:00.000Z'),
    role: 'student',
  });
  User.comparePassword = async () => true;
  DeviceSessionService.registerSession = async ({ jti }) => ({ jti });
  emailService.sendSecurityAlert = async () => ({ sent: true });
  UserActivity.log = () => {};
  db.query = async (sql) => {
    if (sql.includes('device_limit_locked_at')) {
      return { rows: [{ device_limit_locked_at: null, device_limit_attempts: 0 }] };
    }
    return { rows: [] };
  };

  const req = {
    body: { email: 'new@example.com', password: 'Password123' },
    get: () => 'RegressionTest/1.0',
    headers: {},
    ip: '203.0.113.10',
    connection: {},
  };
  const { response, done } = responseRecorder();

  try {
    await authController.login(req, response);
    const result = await done;
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.success, true);
    assert.equal(result.body.requiresOtp, undefined);
    assert.ok(result.body.data?.token);
    assert.ok(result.body.data?.refreshToken);
    assert.equal(result.body.data?.user?.email, 'new@example.com');
  } finally {
    User.findByEmail = originals.findByEmail;
    User.comparePassword = originals.comparePassword;
    db.query = originals.query;
    DeviceSessionService.registerSession = originals.registerSession;
    emailService.sendSecurityAlert = originals.sendSecurityAlert;
    UserActivity.log = originals.activityLog;
    if (originals.jwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originals.jwtSecret;
    if (originals.jwtRefreshSecret === undefined) delete process.env.JWT_REFRESH_SECRET;
    else process.env.JWT_REFRESH_SECRET = originals.jwtRefreshSecret;
  }
});

test('admin login still requires Microsoft Authenticator MFA', async () => {
  const originals = {
    findByEmail: User.findByEmail,
    comparePassword: User.comparePassword,
    query: db.query,
    isMfaEnabled: adminMfaService.isMfaEnabled,
    jwtSecret: process.env.JWT_SECRET,
  };

  process.env.JWT_SECRET = 'test-jwt-secret';
  User.findByEmail = async () => ({
    id: 1,
    username: 'admin_user',
    email: 'admin@example.com',
    password: 'stored-hash',
    is_active: true,
    is_verified: true,
    role: 'admin',
  });
  User.comparePassword = async () => true;
  adminMfaService.isMfaEnabled = async () => true;
  db.query = async (sql) => {
    if (sql.includes('device_limit_locked_at')) {
      return { rows: [{ device_limit_locked_at: null, device_limit_attempts: 0 }] };
    }
    return { rows: [] };
  };

  const req = {
    body: { email: 'admin@example.com', password: 'Password123' },
    get: () => 'RegressionTest/1.0',
    headers: {},
    ip: '203.0.113.10',
    connection: {},
  };
  const { response, done } = responseRecorder();

  try {
    await authController.login(req, response);
    const result = await done;
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.success, true);
    assert.equal(result.body.requiresAdminMfa, true);
    assert.ok(result.body.mfaToken);
  } finally {
    User.findByEmail = originals.findByEmail;
    User.comparePassword = originals.comparePassword;
    db.query = originals.query;
    adminMfaService.isMfaEnabled = originals.isMfaEnabled;
    if (originals.jwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originals.jwtSecret;
  }
});
