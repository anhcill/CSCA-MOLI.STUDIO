const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const db = require('../src/config/database');
const User = require('../src/models/User');
const UserActivity = require('../src/models/UserActivity');
const DeviceSessionService = require('../src/services/deviceSessionService');
const emailService = require('../src/services/emailService');
const authController = require('../src/controllers/authController');
const { OAuth2Client } = require('google-auth-library');

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    redirectUrl: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    redirect(url) {
      this.redirectUrl = url;
      return this;
    },
  };
}

test('self-registration requires affirmative age confirmation', async () => {
  for (const ageConfirmed of [false, undefined, 'true', 1]) {
    const res = responseRecorder();
    await authController.register({ body: {
      ageConfirmed, acceptedTerms: true, username: 'student', email: 'a@example.org', password: 'testOnly123'
    } }, res);
    assert.equal(res.body.code, 'AGE_CONFIRMATION_REQUIRED');
  }
});

test('email registration rejects absent or non-boolean consent', async () => {
  for (const acceptedTerms of [false, undefined, 'true', 1]) {
    const res = responseRecorder();
    await authController.register({
      body: { ageConfirmed: true, username: 'new_student', email: 'student@example.org', password: 'Password123', acceptedTerms },
    }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, 'LEGAL_CONSENT_REQUIRED');
  }
});

test('registration ignores client-supplied legal version strings and signs in directly', async (t) => {
  t.mock.method(require('../src/services/vipGrantService'), 'claimPendingGrantsForUser', async () => ({ claimedCount: 0 }));
  const originals = {
    findByEmail: User.findByEmail,
    findByUsername: User.findByUsername,
    create: User.create,
    query: db.query,
    registerSession: DeviceSessionService.registerSession,
    sendWelcomeEmail: emailService.sendWelcomeEmail,
    activityLog: UserActivity.log,
    jwtSecret: process.env.JWT_SECRET,
    jwtRefreshSecret: process.env.JWT_REFRESH_SECRET,
  };
  let capturedCreate;

  process.env.JWT_SECRET = 'legal-consent-test-secret';
  process.env.JWT_REFRESH_SECRET = 'legal-consent-refresh-secret';

  User.findByEmail = async () => null;
  User.findByUsername = async () => null;
  User.create = async (data) => {
    capturedCreate = data;
    return {
      id: 101,
      username: data.username,
      email: data.email,
      full_name: data.full_name,
      role: 'student',
      is_active: true,
      is_verified: true,
    };
  };
  DeviceSessionService.registerSession = async ({ jti }) => ({ jti });
  db.query = async () => ({ rows: [] });
  emailService.sendWelcomeEmail = async () => ({ sent: true });
  UserActivity.log = () => {};

  const req = {
    body: {
      username: 'legal_controller',
      email: 'legal-controller@example.com',
      password: 'Password123',
      full_name: 'Legal Controller',
      ageConfirmed: true,
      acceptedTerms: true,
      termsVersion: 'attacker-version',
      privacyVersion: 'attacker-version',
    },
    headers: {},
    get: () => 'RegressionTest/1.0',
    ip: '203.0.113.11',
    connection: {},
  };
  const res = responseRecorder();

  try {
    await authController.register(req, res);
    assert.equal(res.statusCode, 201);
    assert.equal(capturedCreate.termsVersion, '2026-12-16');
    assert.equal(capturedCreate.privacyVersion, '2026-12-17');
    assert.notEqual(capturedCreate.termsVersion, req.body.termsVersion);
    assert.ok(res.body.data?.token);
    assert.ok(res.body.data?.refreshToken);
  } finally {
    User.findByEmail = originals.findByEmail;
    User.findByUsername = originals.findByUsername;
    User.create = originals.create;
    db.query = originals.query;
    DeviceSessionService.registerSession = originals.registerSession;
    emailService.sendWelcomeEmail = originals.sendWelcomeEmail;
    UserActivity.log = originals.activityLog;
    if (originals.jwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originals.jwtSecret;
    if (originals.jwtRefreshSecret === undefined) delete process.env.JWT_REFRESH_SECRET;
    else process.env.JWT_REFRESH_SECRET = originals.jwtRefreshSecret;
  }
});

test('Facebook registration consent is preserved in signed OAuth state', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalAppId = process.env.FACEBOOK_APP_ID;
  process.env.JWT_SECRET = 'facebook-consent-regression-secret';
  process.env.FACEBOOK_APP_ID = 'facebook-test-app';

  try {
    for (const acceptedTerms of [false, true]) {
      const redirect = 'https://molystudio.online/auth/facebook/callback';
      const req = {
        query: {
          redirect,
          ...(acceptedTerms ? { acceptedTerms: 'true' } : {}),
        },
        protocol: 'https',
        get: () => 'api.example.com',
      };
      const res = responseRecorder();
      await authController.facebookAuthStart(req, res);

      const authUrl = new URL(res.redirectUrl);
      const state = authUrl.searchParams.get('state');
      const decoded = jwt.verify(state, process.env.JWT_SECRET, {
        issuer: 'csca-app',
        audience: 'facebook-oauth',
      });
      assert.equal(decoded.redirect, redirect);
      assert.equal(decoded.acceptedTerms, acceptedTerms);
    }
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    if (originalAppId === undefined) delete process.env.FACEBOOK_APP_ID;
    else process.env.FACEBOOK_APP_ID = originalAppId;
  }
});

test('Google requires explicit registration and boolean consent only for new accounts', async (t) => {
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({
    getPayload: () => ({ sub: 'google-test', email: 'test@example.org', email_verified: true }),
  }));
  t.mock.method(User, 'findByGoogleId', async () => null);
  t.mock.method(User, 'findByEmail', async () => null);
  t.mock.method(emailService, 'sendWelcomeEmail', async () => {});
  // An inactive fixture stops after the account lookup, before any session writes.
  const inactive = { id: 7, is_active: false };
  const create = t.mock.method(User, 'createFromGoogle', async () => inactive);
  async function signIn(fields) {
    const res = responseRecorder();
    await authController.googleAuth({ body: { credential: 'fixture', ...fields } }, res);
    return res;
  }
  for (const fields of [{}, { acceptedTerms: true }, { intent: 'register', acceptedTerms: true }, { intent: 'register', acceptedTerms: 'true' }]) {
    assert.equal((await signIn(fields)).body.code, 'LEGAL_CONSENT_REQUIRED');
  }
  assert.equal(create.mock.callCount(), 0);
  await signIn({ intent: 'register', ageConfirmed: true, acceptedTerms: true });
  assert.equal(create.mock.calls[0].arguments[0].privacyVersion, '2026-12-17');
  User.findByGoogleId.mock.mockImplementation(async () => inactive);
  assert.equal((await signIn({})).statusCode, 403);
  assert.equal(create.mock.callCount(), 1);
});

test('Facebook trusts only registration and consent in the signed state', async (t) => {
  const saved = { ...process.env };
  t.after(() => {
    for (const key of ['JWT_SECRET', 'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
  process.env.JWT_SECRET = 'facebook-test-legal-state';
  process.env.FACEBOOK_APP_ID = 'test';
  process.env.FACEBOOK_APP_SECRET = 'test';
  t.mock.method(global, 'fetch', async () => ({
    ok: true,
    json: async () => ({ access_token: 'fixture', id: 'facebook-test', email: 'test@example.org' }),
  }));
  t.mock.method(User, 'findByFacebookId', async () => null);
  t.mock.method(User, 'findByEmail', async () => null);
  t.mock.method(emailService, 'sendWelcomeEmail', async () => {});
  const create = t.mock.method(User, 'createFromFacebook', async () => ({ is_active: false }));
  for (const query of [{ acceptedTerms: 'true' }, { intent: 'register' }, { intent: 'register', ageConfirmed: 'true', acceptedTerms: 'true' }]) {
    const req = { query, protocol: 'https', get: () => 'api.example.com' };
    const start = responseRecorder();
    await authController.facebookAuthStart(req, start);
    const state = new URL(start.redirectUrl).searchParams.get('state');
    const res = responseRecorder();
    await authController.facebookAuthCallback({
      ...req, query: { code: 'test', state, acceptedTerms: 'true', intent: 'register' },
    }, res);
    if (!query.intent || !query.acceptedTerms) {
      assert.match(res.redirectUrl, /legal_consent_required/);
      assert.equal(create.mock.callCount(), 0);
    }
  }
  assert.equal(create.mock.callCount(), 1);
  assert.equal(create.mock.calls[0].arguments[0].privacyVersion, '2026-12-17');
});
