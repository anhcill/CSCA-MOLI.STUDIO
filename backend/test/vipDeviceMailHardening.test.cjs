const assert = require('node:assert/strict');
const { test, describe } = require('node:test');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { PGlite } = require('@electric-sql/pglite');

const db = require('../src/config/database');
const User = require('../src/models/User');
const UserActivity = require('../src/models/UserActivity');
const emailService = require('../src/services/emailService');
const vipGrantService = require('../src/services/vipGrantService');
const DeviceSessionService = require('../src/services/deviceSessionService');
const { hasPaidEntitlementHistory } = require('../src/services/paidEntitlementService');
const { validateRegister } = require('../src/utils/validators');
const {
  ALL_SUBJECTS,
  normalizeSubjectCode,
  normalizeSubjectList,
  resolveSubjectCode,
  canAccessVipContent,
} = require('../src/utils/vipEntitlements');
const materialsController = require('../src/controllers/materialsController');
const authController = require('../src/controllers/authController');
const { authenticate } = require('../src/middleware/authMiddleware');

function createRes() {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    redirectUrl: null,
    headers,
    setHeader(name, value) { headers[String(name).toLowerCase()] = value; },
    getHeader(name) { return headers[String(name).toLowerCase()]; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    redirect(url) { this.redirectUrl = url; return this; },
  };
}

async function runExpressChain(middlewares, req, res) {
  for (const mw of middlewares) {
    let nextCalled = false;
    await new Promise((resolve, reject) => {
      try {
        const ret = mw(req, res, (err) => {
          if (err) return reject(err);
          nextCalled = true;
          resolve();
        });
        if (ret && typeof ret.then === 'function') {
          ret.then(() => { if (!nextCalled) resolve(); }, reject);
        } else if (!nextCalled && res.body !== null) {
          resolve();
        }
      } catch (err) {
        reject(err);
      }
    });
    if (!nextCalled) break;
  }
}

describe('1. Email normalization & EmailService fixes', () => {
  test('validateRegister preserves Gmail dots and +subaddress while lowercasing', async () => {
    const req = {
      body: {
        username: 'dot_student_01',
        email: '  John.Doe+CSCA@Gmail.com  ',
        password: 'Password123',
        full_name: 'John Doe',
        acceptedTerms: true,
      },
    };
    const res = createRes();
    await runExpressChain(validateRegister, req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(req.body.email, 'john.doe+csca@gmail.com');
  });

  test('sendVipPendingInviteEmail renders clean HTML with ZERO literal <strong>, no double-escaping, and plain text', async () => {
    const originalSend = emailService._send;
    let captured;
    emailService._send = async (payload) => {
      captured = payload;
      return { ok: true, sent: true, messageId: 'msg-1' };
    };
    try {
      const result = await emailService.sendVipPendingInviteEmail({
        email: 'nguyen.van.a@gmail.com',
        name: 'Minh & An',
        packageName: 'Gói Toán & Lý',
        durationDays: 90,
        subjectLabels: ['Toán', 'Vật lý'],
      });
      assert.equal(result.ok, true);
      assert.ok(captured);
      assert.doesNotMatch(captured.html, /&lt;strong&gt;/);
      assert.match(captured.html, /<strong>nguyen\.van\.a@gmail\.com<\/strong>/);
      assert.doesNotMatch(captured.html, /&amp;amp;/);
      assert.match(captured.html, /Minh &amp; An/);
      assert.match(captured.html, /Gói Toán &amp; Lý/);
      assert.ok(captured.text && captured.text.includes('nguyen.van.a@gmail.com'));
      assert.ok(captured.text.includes('Gói Toán & Lý'));
    } finally {
      emailService._send = originalSend;
    }
  });

  test('EmailService default sender is notification@molystudio.online, attaches replyTo, and respects email_suppressions for non-OTP', async () => {
    const originalDb = emailService._db;
    const originalClient = emailService.client;
    const originalCriticalClient = emailService.criticalClient;
    const originalApiKey = emailService.apiKey;
    const originalCriticalApiKey = emailService.criticalApiKey;
    const originalReplyTo = emailService.replyToEmail;

    const posted = [];
    const mockClient = {
      post: async (url, body) => {
        posted.push({ url, body });
        return { data: { messageId: 'brevo-ok' } };
      },
    };
    emailService.apiKey = 'test-api-key';
    emailService.criticalApiKey = 'test-api-key';
    emailService.client = mockClient;
    emailService.criticalClient = mockClient;
    emailService.replyToEmail = 'support@molystudio.online';
    emailService._db = {
      query: async (_sql, [emails]) => ({
        rows: emails.includes('bounced@example.com') ? [{ email: 'bounced@example.com' }] : [],
      }),
    };

    try {
      assert.notEqual(emailService.senderEmail, 'cloudlystudio05@gmail.com');
      if (!process.env.EMAIL_SENDER) {
        assert.equal(emailService.senderEmail, 'notification@molystudio.online');
      }

      // Non-OTP email to suppressed address is skipped
      const skippedRes = await emailService.sendVipActivatedEmail({
        email: 'bounced@example.com',
        name: 'Bounced User',
        packageName: 'Gói Tự Nhiên',
        durationDays: 90,
      });
      assert.equal(skippedRes.ok, false);
      assert.equal(skippedRes.skipped, true);
      assert.equal(skippedRes.reason, 'suppressed');
      assert.equal(posted.length, 0);

      // OTP email bypasses suppression and attaches replyTo + clean plain text
      const otpRes = await emailService.sendOtpEmail({
        email: 'bounced@example.com',
        name: 'Bounced User',
        otp: '654321',
        reason: 'login',
      });
      assert.equal(otpRes.ok, true);
      assert.equal(posted.length, 1);
      assert.deepEqual(posted[0].body.replyTo, {
        email: 'support@molystudio.online',
        name: emailService.criticalSenderName,
      });
      assert.match(posted[0].body.textContent, /654321/);
    } finally {
      emailService._db = originalDb;
      emailService.client = originalClient;
      emailService.criticalClient = originalCriticalClient;
      emailService.apiKey = originalApiKey;
      emailService.criticalApiKey = originalCriticalApiKey;
      emailService.replyToEmail = originalReplyTo;
    }
  });
});

describe('2. VIP anti-hijack, idempotency, source-scoped revoke & gating', () => {
  test('ALL is normalized as wildcard * subject', () => {
    assert.equal(normalizeSubjectCode('all'), ALL_SUBJECTS);
    assert.deepEqual(normalizeSubjectList(['ALL']), ['*']);
    assert.equal(resolveSubjectCode('vat-ly'), 'PHYSICS');
    assert.equal(resolveSubjectCode('tieng-trung-tn'), 'CHINESE_SCI');
    assert.equal(resolveSubjectCode('tieng-trung-xh'), 'CHINESE_SOC');
  });

  test('local register with pending VIP requires email verification and does NOT claim VIP yet', async () => {
    const originals = {
      findByEmail: User.findByEmail,
      findByUsername: User.findByUsername,
      create: User.create,
      query: db.query,
      sendVerificationEmail: emailService.sendVerificationEmail,
      claim: vipGrantService.claimPendingGrantsForUser,
    };
    let createdPayload = null;
    let verificationEmails = 0;
    let claimCalled = 0;

    User.findByEmail = async () => null;
    User.findByUsername = async () => null;
    User.create = async (data) => {
      createdPayload = data;
      return { id: 501, username: data.username, email: data.email, full_name: data.full_name, is_verified: false, email_verified: false };
    };
    db.query = async (sql) => {
      if (sql.includes('FROM pending_vip_grants')) return { rows: [{ '?column?': 1 }] };
      return { rows: [] };
    };
    emailService.sendVerificationEmail = async () => {
      verificationEmails++;
      return { ok: true, sent: true };
    };
    vipGrantService.claimPendingGrantsForUser = async () => {
      claimCalled++;
      return { claimedCount: 1 };
    };

    try {
      const req = {
        body: {
          username: 'hijack_attempt',
          email: 'Victim.User@gmail.com',
          password: 'Password123',
          full_name: 'Victim',
          ageConfirmed: true,
          acceptedTerms: true,
        },
        headers: {},
        get: () => 'TestAgent',
      };
      const res = createRes();
      await authController.register(req, res);

      assert.equal(res.statusCode, 201);
      assert.equal(res.body.requiresEmailVerification, true);
      assert.equal(res.body.hasPendingVip, true);
      assert.equal(res.body.data.token, undefined);
      assert.equal(createdPayload.emailVerified, false);
      assert.equal(createdPayload.email, 'victim.user@gmail.com');
      assert.equal(verificationEmails, 1);
      assert.equal(claimCalled, 0);
    } finally {
      User.findByEmail = originals.findByEmail;
      User.findByUsername = originals.findByUsername;
      User.create = originals.create;
      db.query = originals.query;
      emailService.sendVerificationEmail = originals.sendVerificationEmail;
      vipGrantService.claimPendingGrantsForUser = originals.claim;
    }
  });

  test('verifyEmail never leaks account email on invalid token and claims pending VIP on valid token', async () => {
    const originals = {
      query: db.query,
      findById: User.findById,
      claim: vipGrantService.claimPendingGrantsForUser,
    };
    let claimedFor = null;
    vipGrantService.claimPendingGrantsForUser = async (u) => {
      claimedFor = u;
      return { claimedCount: 1 };
    };
    User.findById = async () => ({ id: 501, email: 'victim@gmail.com', is_verified: true, email_verified: true });

    try {
      // Invalid token case
      db.query = async (sql) => {
        if (sql.includes('SELECT id, email, is_verified FROM users')) {
          return { rows: [{ id: 501, email: 'secret-victim@gmail.com', is_verified: false }] };
        }
        return { rows: [] };
      };
      const badRes = createRes();
      await authController.verifyEmail({ body: { token: 'wrong-token', userId: 501 } }, badRes);
      assert.equal(badRes.statusCode, 400);
      assert.equal(badRes.body.data, undefined);
      assert.doesNotMatch(JSON.stringify(badRes.body), /secret-victim@gmail\.com/);

      // Valid token case
      db.query = async (sql) => {
        if (sql.includes('SELECT id, email, is_verified FROM users')) {
          return { rows: [{ id: 501, email: 'victim@gmail.com', is_verified: false }] };
        }
        if (sql.includes('email_verify_token = $2')) {
          return { rows: [{ id: 501 }] };
        }
        return { rows: [] };
      };
      const okRes = createRes();
      await authController.verifyEmail({ body: { token: 'valid-token', userId: 501 } }, okRes);
      assert.equal(okRes.statusCode, 200);
      assert.equal(okRes.body.claimedVipCount, 1);
      assert.equal(claimedFor.id, 501);
      assert.equal(claimedFor.email_verified, true);
    } finally {
      db.query = originals.query;
      User.findById = originals.findById;
      vipGrantService.claimPendingGrantsForUser = originals.claim;
    }
  });

  test('grantVipForEmail enforces externalRef idempotency for existing users without double-grant or duplicate email', async () => {
    const originalConnect = db.pool.connect;
    const originalGrant = User.grantVipEntitlement;
    const originalRecalc = User.recalculateVipSummary;
    const originalEmail = emailService.sendVipActivatedEmail;

    let grantCalls = 0;
    let emailCalls = 0;
    db.pool.connect = async () => ({
      query: async (sql) => {
        if (sql.includes('FROM users')) {
          return { rows: [{ id: 42, email: 'stu@example.com', full_name: 'Stu', is_vip: true, subscription_tier: 'vip', vip_allowed_subjects: ['MATH'] }] };
        }
        if (sql.includes('FROM user_vip_entitlements') && sql.includes('external_ref = $1')) {
          return { rows: [{ id: 901, user_id: 42, tier: 'vip', allowed_subjects: ['MATH'], expires_at: new Date('2027-05-01T00:00:00Z'), external_ref: 'sync-ref-1' }] };
        }
        return { rows: [], rowCount: 1 };
      },
      release() {},
    });
    User.grantVipEntitlement = async () => { grantCalls++; return {}; };
    User.recalculateVipSummary = async () => ({ id: 42, is_vip: true, subscription_tier: 'vip', vip_expires_at: new Date('2027-05-01T00:00:00Z'), vip_allowed_subjects: ['MATH'] });
    emailService.sendVipActivatedEmail = async () => { emailCalls++; return { ok: true }; };

    try {
      const res = await vipGrantService.grantVipForEmail({
        email: 'stu@example.com',
        items: [{ durationDays: 90, tier: 'vip', allowedSubjects: ['MATH'] }],
        source: 'internal_live_sync',
        externalRef: 'sync-ref-1',
        sendEmail: true,
      });
      assert.equal(res.status, 'granted');
      assert.equal(res.idempotent, true);
      assert.equal(grantCalls, 0);
      assert.equal(emailCalls, 0);
    } finally {
      db.pool.connect = originalConnect;
      User.grantVipEntitlement = originalGrant;
      User.recalculateVipSummary = originalRecalc;
      emailService.sendVipActivatedEmail = originalEmail;
    }
  });

  test('source-scoped revokeVip deactivates ONLY matching source and preserves other active VIP entitlements', async () => {
    const pg = new PGlite();
    const originalConnect = db.pool.connect;
    const originalRemoveSessions = DeviceSessionService.removeAllUserSessions;
    const query = (sql, params) => pg.query(sql, params);
    db.pool.connect = async () => ({ query, release() {} });
    DeviceSessionService.removeAllUserSessions = async () => 1;

    try {
      await pg.exec(`
        CREATE TABLE users (
          id SERIAL PRIMARY KEY,
          email VARCHAR(255),
          full_name VARCHAR(255),
          is_vip BOOLEAN DEFAULT FALSE,
          subscription_tier VARCHAR(20) DEFAULT 'basic',
          vip_expires_at TIMESTAMPTZ,
          vip_package_id INT,
          vip_allowed_subjects TEXT[] DEFAULT ARRAY[]::text[],
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE user_vip_entitlements (
          id SERIAL PRIMARY KEY,
          user_id INT NOT NULL,
          package_id INT,
          tier VARCHAR(20) DEFAULT 'vip',
          allowed_subjects TEXT[] NOT NULL DEFAULT ARRAY['*']::text[],
          starts_at TIMESTAMPTZ DEFAULT NOW(),
          expires_at TIMESTAMPTZ,
          source VARCHAR(40) NOT NULL,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE pending_vip_grants (
          id SERIAL PRIMARY KEY,
          email_normalized VARCHAR(255),
          source VARCHAR(40),
          status VARCHAR(20) DEFAULT 'pending',
          cancelled_at TIMESTAMPTZ,
          cancelled_by_label VARCHAR(255),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        INSERT INTO users(id, email, full_name, is_vip, subscription_tier, vip_allowed_subjects)
        VALUES (10, 'dual@example.com', 'Dual', TRUE, 'vip', ARRAY['MATH','PHYSICS']);
        INSERT INTO user_vip_entitlements(user_id, tier, allowed_subjects, expires_at, source, is_active)
        VALUES
          (10, 'vip', ARRAY['MATH'], NOW() + INTERVAL '60 days', 'payment', TRUE),
          (10, 'vip', ARRAY['PHYSICS'], NOW() + INTERVAL '90 days', 'internal_live_sync', TRUE);
      `);

      const outcome = await vipGrantService.revokeVip({
        email: 'dual@example.com',
        source: 'internal_live_sync',
        actorLabel: 'Internal:Tester',
      });

      assert.equal(outcome.revokedEntitlementCount, 1);
      assert.equal(outcome.revokedUser.is_vip, true);
      assert.deepEqual(outcome.revokedUser.vip_allowed_subjects, ['MATH']);

      const remaining = await pg.query(`SELECT source, is_active FROM user_vip_entitlements WHERE user_id = 10 ORDER BY id`);
      assert.equal(remaining.rows[0].source, 'payment');
      assert.equal(remaining.rows[0].is_active, true);
      assert.equal(remaining.rows[1].source, 'internal_live_sync');
      assert.equal(remaining.rows[1].is_active, false);
    } finally {
      db.pool.connect = originalConnect;
      DeviceSessionService.removeAllUserSessions = originalRemoveSessions;
      await pg.close();
    }
  });

  test('materialsController.getMaterials strips premium content for unauthorized or wrong-subject VIP callers', async () => {
    const originalQuery = db.query;
    db.query = async () => ({
      rows: [
        {
          id: 1,
          title: 'Free Math',
          subject: 'toan',
          is_premium: false,
          vip_tier: 'basic',
          content_html: '<p>free</p>',
          content_text: 'free',
          content_meta: { pages: 1 },
          file_url: '/api/materials/blob/free',
        },
        {
          id: 2,
          title: 'VIP Physics',
          subject: 'vat-ly',
          is_premium: true,
          vip_tier: 'vip',
          content_html: '<p>secret-physics</p>',
          content_text: 'secret-physics',
          content_meta: { pages: 10 },
          file_url: '/api/materials/blob/phys',
        },
        {
          id: 3,
          title: 'VIP Math',
          subject: 'toan',
          is_premium: true,
          vip_tier: 'vip',
          content_html: '<p>secret-math</p>',
          content_text: 'secret-math',
          content_meta: { pages: 5 },
          file_url: '/api/materials/blob/math',
        },
      ],
    });

    try {
      const mathVipUser = {
        id: 20,
        role: 'student',
        is_vip: true,
        subscription_tier: 'vip',
        vip_expires_at: new Date(Date.now() + 86400000).toISOString(),
        vip_allowed_subjects: ['MATH'],
      };
      const res = createRes();
      await materialsController.getMaterials({ query: {}, user: mathVipUser }, res);

      assert.equal(res.statusCode, 200);
      const [freeMat, physMat, mathMat] = res.body.data;
      assert.equal(freeMat.locked, false);
      assert.equal(freeMat.content_html, '<p>free</p>');

      assert.equal(physMat.locked, true);
      assert.equal(physMat.content_html, null);
      assert.equal(physMat.content_text, null);
      assert.equal(physMat.file_url, null);

      assert.equal(mathMat.locked, false);
      assert.equal(mathMat.content_html, '<p>secret-math</p>');
    } finally {
      db.query = originalQuery;
    }
  });
});

describe('3. Device limit hardening (internal_live_sync, one-time claim, hydration cap, lock enforcement)', () => {
  test('hasPaidEntitlementHistory returns true for internal_live_sync without transaction_id', async () => {
    const pg = new PGlite();
    try {
      await pg.exec(`
        CREATE TABLE users (id INT PRIMARY KEY, role VARCHAR(20) DEFAULT 'student');
        CREATE TABLE transactions (id SERIAL PRIMARY KEY, user_id INT, status VARCHAR(20), amount BIGINT, paid_at TIMESTAMPTZ);
        CREATE TABLE user_vip_entitlements (id SERIAL PRIMARY KEY, user_id INT, transaction_id INT, source VARCHAR(40), is_active BOOLEAN DEFAULT TRUE);
        CREATE TABLE user_video_entitlements (id SERIAL PRIMARY KEY, user_id INT, transaction_id INT, source VARCHAR(40));
        INSERT INTO users(id, role) VALUES (1, 'student'), (2, 'student'), (3, 'admin');
        INSERT INTO user_vip_entitlements(user_id, transaction_id, source) VALUES (1, NULL, 'internal_live_sync');
        INSERT INTO user_vip_entitlements(user_id, transaction_id, source) VALUES (3, NULL, 'internal_live_sync');
      `);

      assert.equal(await hasPaidEntitlementHistory(1, pg), true);
      assert.equal(await hasPaidEntitlementHistory(2, pg), false);
      assert.equal(await hasPaidEntitlementHistory(3, pg), false);
    } finally {
      await pg.close();
    }
  });

  test('device-login-requests/:token/status is strictly one-time claim and blocks locked users', async () => {
    const pg = new PGlite();
    const originals = {
      query: db.query,
      connect: db.pool.connect,
      findById: User.findById,
      secret: process.env.JWT_SECRET,
      refreshSecret: process.env.JWT_REFRESH_SECRET,
    };
    process.env.JWT_SECRET = 'claim-test-secret';
    process.env.JWT_REFRESH_SECRET = 'claim-refresh-secret';
    db.query = (sql, params) => pg.query(sql, params);
    db.pool.connect = async () => ({ query: db.query, release() {} });

    try {
      await pg.exec(`
        CREATE TABLE users (
          id INT PRIMARY KEY,
          email TEXT,
          username TEXT,
          role TEXT DEFAULT 'student',
          is_active BOOLEAN DEFAULT TRUE,
          device_limit_locked_at TIMESTAMPTZ,
          device_limit_attempts INT DEFAULT 0
        );
        CREATE TABLE user_roles (user_id INT, role_id INT);
        CREATE TABLE roles (id INT, code TEXT);
        CREATE TABLE role_permissions (role_id INT, permission_id INT);
        CREATE TABLE permissions (id INT, code TEXT);
        CREATE TABLE user_sessions (
          id SERIAL PRIMARY KEY,
          user_id INT,
          jti TEXT UNIQUE,
          device_key TEXT,
          expires_at TIMESTAMPTZ,
          last_active TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE device_login_requests (
          id SERIAL PRIMARY KEY,
          user_id INT,
          challenge_token TEXT UNIQUE,
          device_type TEXT DEFAULT 'desktop',
          status TEXT DEFAULT 'pending',
          replacement_jti TEXT,
          claimed_at TIMESTAMPTZ,
          expires_at TIMESTAMPTZ
        );
        INSERT INTO users(id, email, username, is_active) VALUES (55, 'claim@example.com', 'claimer', TRUE);
        INSERT INTO user_sessions(user_id, jti, expires_at) VALUES (55, 'jti-once-1234', NOW() + INTERVAL '7 days');
        INSERT INTO device_login_requests(user_id, challenge_token, status, replacement_jti, expires_at)
        VALUES (55, 'tok-one-time', 'completed', 'jti-once-1234', NOW() + INTERVAL '5 minutes');
      `);
      User.findById = async () => ({
        id: 55,
        email: 'claim@example.com',
        username: 'claimer',
        role: 'student',
        is_active: true,
        device_limit_locked_at: null,
        device_limit_attempts: 0,
      });

      const firstRes = createRes();
      await authController.getDeviceLoginRequestStatus({ params: { token: 'tok-one-time' }, headers: {}, get: () => 'Chrome' }, firstRes);
      assert.equal(firstRes.statusCode, 200);
      assert.equal(firstRes.body.status, 'completed');
      assert.ok(firstRes.body.data?.token);

      // Second attempt MUST be rejected (one-time token)
      const secondRes = createRes();
      await authController.getDeviceLoginRequestStatus({ params: { token: 'tok-one-time' }, headers: {}, get: () => 'Chrome' }, secondRes);
      assert.equal(secondRes.statusCode, 409);
      assert.equal(secondRes.body.code, 'DEVICE_REQUEST_ALREADY_CLAIMED');
    } finally {
      db.query = originals.query;
      db.pool.connect = originals.connect;
      User.findById = originals.findById;
      if (originals.secret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originals.secret;
      if (originals.refreshSecret === undefined) delete process.env.JWT_REFRESH_SECRET;
      else process.env.JWT_REFRESH_SECRET = originals.refreshSecret;
      await pg.close();
    }
  });

  test('hydrateRememberedDevices caps Free->Paid migration at 2 most recently active devices', async () => {
    const pg = new PGlite();
    const originalQuery = db.query;
    const originalConnect = db.pool.connect;
    db.query = (sql, params) => (sql.includes('pg_advisory_xact_lock') ? { rows: [] } : pg.query(sql, params));
    db.pool.connect = async () => ({ query: db.query, release() {} });

    try {
      await pg.exec(`
        CREATE TABLE user_sessions (
          id SERIAL PRIMARY KEY,
          user_id INT,
          jti TEXT UNIQUE,
          device_key TEXT,
          device_type TEXT DEFAULT 'desktop',
          device_info TEXT,
          user_agent TEXT,
          ip_address TEXT,
          expires_at TIMESTAMPTZ,
          last_active TIMESTAMPTZ
        );
        CREATE TABLE user_remembered_devices (
          id SERIAL PRIMARY KEY,
          user_id INT,
          device_key TEXT,
          device_type TEXT DEFAULT 'desktop',
          device_info TEXT,
          user_agent TEXT,
          ip_address TEXT,
          first_seen_at TIMESTAMPTZ DEFAULT NOW(),
          last_seen_at TIMESTAMPTZ DEFAULT NOW(),
          last_login_at TIMESTAMPTZ DEFAULT NOW(),
          revoked_at TIMESTAMPTZ,
          revoked_by INT,
          UNIQUE(user_id, device_key)
        );
        INSERT INTO user_sessions(user_id, jti, device_key, device_info, expires_at, last_active) VALUES
          (88, 'j1', 'key-1', 'Oldest', NOW() + INTERVAL '5 days', NOW() - INTERVAL '4 hours'),
          (88, 'j2', 'key-2', 'Third',  NOW() + INTERVAL '5 days', NOW() - INTERVAL '3 hours'),
          (88, 'j3', 'key-3', 'Second', NOW() + INTERVAL '5 days', NOW() - INTERVAL '2 hours'),
          (88, 'j4', 'key-4', 'Newest', NOW() + INTERVAL '5 days', NOW() - INTERVAL '1 hour');
      `);

      await DeviceSessionService.hydrateRememberedDevices(88);
      const remembered = await DeviceSessionService.getRememberedDevices(88);
      assert.equal(remembered.length, 2);
      assert.deepEqual(remembered.map((d) => d.device_key).sort(), ['key-3', 'key-4']);
    } finally {
      db.query = originalQuery;
      db.pool.connect = originalConnect;
      await pg.close();
    }
  });

  test('authMiddleware enforces device_limit_locked_at even when is_active is still true', async () => {
    const originalQuery = db.query;
    const originalAssert = DeviceSessionService.assertActiveSession;
    const originalTouch = DeviceSessionService.touchSession;
    const originalSecret = process.env.JWT_SECRET;

    process.env.JWT_SECRET = 'middleware-lock-secret';
    DeviceSessionService.assertActiveSession = async () => true;
    DeviceSessionService.touchSession = async () => true;
    db.query = async (sql) => {
      if (sql.includes('FROM token_blacklist')) return { rows: [] };
      if (sql.includes('FROM users u')) {
        return {
          rows: [{
            id: 77,
            email: 'locked@example.com',
            role: 'student',
            is_active: true,
            is_banned: false,
            device_limit_locked_at: new Date().toISOString(),
            device_limit_attempts: 4,
            is_vip: true,
            subscription_tier: 'vip',
            vip_allowed_subjects: ['*'],
          }],
        };
      }
      return { rows: [] };
    };

    try {
      const token = jwt.sign({ id: 77, jti: 'jti-locked' }, process.env.JWT_SECRET, { expiresIn: '1h' });
      const res = createRes();
      let nextCalled = false;
      await authenticate({ headers: { authorization: `Bearer ${token}` } }, res, () => { nextCalled = true; });
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 403);
      assert.equal(res.body.code, 'DEVICE_LIMIT_LOCKED');
    } finally {
      db.query = originalQuery;
      DeviceSessionService.assertActiveSession = originalAssert;
      DeviceSessionService.touchSession = originalTouch;
      if (originalSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originalSecret;
    }
  });

  test('refreshToken rejects legacy token missing jti and blocks device_limit_locked_at users', async () => {
    const originals = {
      findById: User.findById,
      refreshSecret: process.env.JWT_REFRESH_SECRET,
      jwtSecret: process.env.JWT_SECRET,
    };
    process.env.JWT_REFRESH_SECRET = 'refresh-sec-test';
    process.env.JWT_SECRET = 'jwt-sec-test';

    try {
      // Missing jti
      User.findById = async () => ({ id: 9, email: 'a@b.com', role: 'student', is_active: true, device_limit_locked_at: null });
      const legacyToken = jwt.sign({ id: 9 }, process.env.JWT_REFRESH_SECRET, { issuer: 'csca-app', expiresIn: '7d' });
      const res1 = createRes();
      await authController.refreshToken({ body: { refreshToken: legacyToken }, headers: {} }, res1);
      assert.equal(res1.statusCode, 401);
      assert.equal(res1.body.code, 'SESSION_REVOKED');

      // Locked user
      User.findById = async () => ({
        id: 9,
        email: 'a@b.com',
        role: 'student',
        is_active: true,
        device_limit_locked_at: new Date().toISOString(),
        device_limit_attempts: 4,
      });
      const lockedToken = jwt.sign({ id: 9, jti: 'jti-valid' }, process.env.JWT_REFRESH_SECRET, { issuer: 'csca-app', expiresIn: '7d' });
      const res2 = createRes();
      await authController.refreshToken({ body: { refreshToken: lockedToken }, headers: {} }, res2);
      assert.equal(res2.statusCode, 403);
      assert.equal(res2.body.code, 'DEVICE_LIMIT_LOCKED');
    } finally {
      User.findById = originals.findById;
      if (originals.refreshSecret === undefined) delete process.env.JWT_REFRESH_SECRET;
      else process.env.JWT_REFRESH_SECRET = originals.refreshSecret;
      if (originals.jwtSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originals.jwtSecret;
    }
  });

  test('login only sends sendSecurityAlert on new device and not on routine same-device login', async () => {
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
    process.env.JWT_SECRET = 'alert-jwt-secret';
    process.env.JWT_REFRESH_SECRET = 'alert-refresh-secret';

    let alertsSent = 0;
    let isNew = false;
    User.findByEmail = async () => ({
      id: 61,
      username: 'routine_user',
      email: 'routine@example.com',
      password: 'hash',
      is_active: true,
      is_verified: true,
      email_verified: true,
      role: 'student',
      device_limit_locked_at: null,
    });
    User.comparePassword = async () => true;
    db.query = async (sql) => {
      if (sql.includes('device_limit_locked_at')) return { rows: [{ device_limit_locked_at: null, device_limit_attempts: 0 }] };
      return { rows: [] };
    };
    DeviceSessionService.registerSession = async ({ jti }) => ({ jti, isNewDevice: isNew });
    emailService.sendSecurityAlert = async () => { alertsSent++; return { ok: true }; };
    UserActivity.log = () => {};

    try {
      // Routine login on known device -> NO alert email
      isNew = false;
      const res1 = createRes();
      await authController.login({
        body: { email: 'routine@example.com', password: 'Password123' },
        headers: { 'x-device-id': 'known-device-1234567890' },
        get: () => 'Chrome',
      }, res1);
      assert.equal(res1.statusCode, 200);
      assert.equal(alertsSent, 0);
      // Verify moly_device_id HttpOnly cookie was minted
      assert.ok(String(res1.headers['set-cookie'] || '').includes('moly_device_id='));

      // New device login -> sends security alert
      isNew = true;
      const res2 = createRes();
      await authController.login({
        body: { email: 'routine@example.com', password: 'Password123' },
        headers: { 'x-device-id': 'brand-new-device-987654321' },
        get: () => 'Chrome',
      }, res2);
      assert.equal(res2.statusCode, 200);
      assert.equal(alertsSent, 1);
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

  test('completeLoginForUser runs registerSession BEFORE claimPendingGrantsForUser so blocked login never claims VIP', async () => {
    const originals = {
      registerSession: DeviceSessionService.registerSession,
      recordViolation: DeviceSessionService.recordDeviceLimitViolation,
      claim: vipGrantService.claimPendingGrantsForUser,
    };
    let claimCalled = 0;
    DeviceSessionService.registerSession = async () => {
      throw new DeviceSessionService.DeviceLimitError({
        userId: 70,
        deviceType: 'desktop',
        maxDevices: 2,
        sessions: [],
        paidPolicy: true,
      });
    };
    DeviceSessionService.recordDeviceLimitViolation = async () => ({ device_limit_attempts: 1, device_limit_locked_at: null });
    vipGrantService.claimPendingGrantsForUser = async () => {
      claimCalled++;
      return { claimedCount: 1 };
    };

    try {
      await assert.rejects(
        authController.completeLoginForUser(
          { headers: {}, get: () => 'Chrome' },
          { id: 70, email: 'blocked@example.com', role: 'student', is_verified: true, email_verified: true },
        ),
        { code: 'DEVICE_LIMIT_REACHED' },
      );
      assert.equal(claimCalled, 0);
    } finally {
      DeviceSessionService.registerSession = originals.registerSession;
      DeviceSessionService.recordDeviceLimitViolation = originals.recordViolation;
      vipGrantService.claimPendingGrantsForUser = originals.claim;
    }
  });

  test('facebookAuthCallback redirects cleanly on paidPolicy device limit & lock (never raw JSON, never requestToken=undefined)', async () => {
    const originals = {
      fetch: global.fetch,
      findByFacebookId: User.findByFacebookId,
      registerSession: DeviceSessionService.registerSession,
      recordViolation: DeviceSessionService.recordDeviceLimitViolation,
      secret: process.env.JWT_SECRET,
      fbId: process.env.FACEBOOK_APP_ID,
      fbSecret: process.env.FACEBOOK_APP_SECRET,
    };
    process.env.JWT_SECRET = 'fb-redirect-test-secret';
    process.env.FACEBOOK_APP_ID = 'fb-app-1';
    process.env.FACEBOOK_APP_SECRET = 'fb-secret-1';

    global.fetch = async () => ({
      ok: true,
      json: async () => ({ access_token: 'tok', id: 'fb-99', email: 'fb99@example.com', name: 'FB User' }),
    });
    DeviceSessionService.recordDeviceLimitViolation = async () => ({ device_limit_attempts: 2, device_limit_locked_at: null });

    try {
      const startReq = {
        query: { redirect: 'https://molystudio.online/auth/facebook/callback' },
        protocol: 'https',
        headers: {},
        get: () => 'api.molystudio.online',
      };
      const startRes = createRes();
      await authController.facebookAuthStart(startReq, startRes);
      const state = new URL(startRes.redirectUrl).searchParams.get('state');
      assert.ok(String(startRes.headers['set-cookie'] || '').includes('moly_device_id='));

      // Case 1: paidPolicy DEVICE_LIMIT_REACHED -> redirects with paidPolicy=1 and NO requestToken=undefined
      User.findByFacebookId = async () => ({
        id: 99, email: 'fb99@example.com', role: 'student', is_active: true, device_limit_locked_at: null,
      });
      DeviceSessionService.registerSession = async () => {
        throw new DeviceSessionService.DeviceLimitError({
          userId: 99, deviceType: 'desktop', maxDevices: 2, sessions: [], paidPolicy: true,
        });
      };
      const resPaid = createRes();
      await authController.facebookAuthCallback({
        ...startReq,
        query: { code: 'abc', state },
      }, resPaid);
      assert.ok(resPaid.redirectUrl, 'must redirect, not return JSON');
      assert.match(resPaid.redirectUrl, /error=device_limit_reached/);
      assert.match(resPaid.redirectUrl, /paidPolicy=1/);
      assert.doesNotMatch(resPaid.redirectUrl, /requestToken=undefined/);

      // Case 2: DEVICE_LIMIT_LOCKED -> redirects with error=device_limit_locked (never raw JSON)
      User.findByFacebookId = async () => ({
        id: 99, email: 'fb99@example.com', role: 'student', is_active: true,
        device_limit_locked_at: new Date().toISOString(), device_limit_attempts: 4,
      });
      const resLocked = createRes();
      await authController.facebookAuthCallback({
        ...startReq,
        query: { code: 'abc', state },
      }, resLocked);
      assert.ok(resLocked.redirectUrl, 'must redirect, not return JSON');
      assert.equal(resLocked.body, null);
      assert.match(resLocked.redirectUrl, /error=device_limit_locked/);
    } finally {
      global.fetch = originals.fetch;
      User.findByFacebookId = originals.findByFacebookId;
      DeviceSessionService.registerSession = originals.registerSession;
      DeviceSessionService.recordDeviceLimitViolation = originals.recordViolation;
      if (originals.secret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = originals.secret;
      if (originals.fbId === undefined) delete process.env.FACEBOOK_APP_ID;
      else process.env.FACEBOOK_APP_ID = originals.fbId;
      if (originals.fbSecret === undefined) delete process.env.FACEBOOK_APP_SECRET;
      else process.env.FACEBOOK_APP_SECRET = originals.fbSecret;
    }
  });

  test('User.recalculateVipSummary preserves permanent VIP and avoids inflating short Premium expiry to longer Mini VIP', async () => {
    const pg = new PGlite();
    try {
      await pg.exec(`
        CREATE TABLE users (
          id INT PRIMARY KEY,
          is_vip BOOLEAN DEFAULT FALSE,
          subscription_tier VARCHAR(20) DEFAULT 'basic',
          vip_expires_at TIMESTAMPTZ,
          vip_package_id INT,
          vip_allowed_subjects TEXT[] DEFAULT ARRAY[]::text[],
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE TABLE user_vip_entitlements (
          id SERIAL PRIMARY KEY,
          user_id INT NOT NULL,
          package_id INT,
          tier VARCHAR(20) NOT NULL DEFAULT 'vip',
          allowed_subjects TEXT[] NOT NULL DEFAULT ARRAY['*']::text[],
          expires_at TIMESTAMPTZ,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        INSERT INTO users(id) VALUES (1), (2);
        -- User 1: permanent VIP + 30-day VIP -> vip_expires_at MUST remain NULL
        INSERT INTO user_vip_entitlements(user_id, tier, allowed_subjects, expires_at) VALUES
          (1, 'vip', ARRAY['*'], NULL),
          (1, 'vip', ARRAY['MATH'], NOW() + INTERVAL '30 days');
        -- User 2: 7-day Premium + 90-day Mini VIP -> vip_expires_at MUST reflect 7-day Premium, NOT 90 days
        INSERT INTO user_vip_entitlements(user_id, tier, allowed_subjects, expires_at) VALUES
          (2, 'vip', ARRAY['MATH'], '2028-06-01T00:00:00Z'),
          (2, 'premium', ARRAY['*'], '2027-01-15T00:00:00Z');
      `);

      const u1 = await User.recalculateVipSummary(1, pg);
      assert.equal(u1.is_vip, true);
      assert.equal(u1.vip_expires_at, null);

      const u2 = await User.recalculateVipSummary(2, pg);
      assert.equal(u2.is_vip, true);
      assert.equal(u2.subscription_tier, 'premium');
      assert.equal(new Date(u2.vip_expires_at).toISOString(), '2027-01-15T00:00:00.000Z');
    } finally {
      await pg.close();
    }
  });
});
