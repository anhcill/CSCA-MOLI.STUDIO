const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/database');
const User = require('../src/models/User');
const emailService = require('../src/services/emailService');
const DeviceSessionService = require('../src/services/deviceSessionService');
const vipGrantService = require('../src/services/vipGrantService');

test('grantVipForEmail grants multi-item subjects atomically for existing user and sends one email', async () => {
  const originalConnect = db.pool.connect;
  const originalGrant = User.grantVipEntitlement;
  const originalActivatedEmail = emailService.sendVipActivatedEmail;

  const queries = [];
  const grantCalls = [];
  const emailsSent = [];

  db.pool.connect = async () => ({
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('FROM vip_packages')) {
        return {
          rows: [{
            id: 17,
            name: 'Gói Mini',
            duration_days: 90,
            tier: 'vip',
            allowed_subjects: ['MATH', 'PHYSICS', 'CHEMISTRY'],
            requires_subject_choice: true,
          }],
        };
      }
      if (sql.includes('FROM users')) {
        return { rows: [{ id: 42, email: 'Student@Example.com', full_name: 'Nguyễn A', username: 'nguyena' }] };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });

  User.grantVipEntitlement = async (userId, days, tier, options) => {
    grantCalls.push({ userId, days, tier, options });
    const subjects = grantCalls.flatMap((c) => c.options.allowedSubjects);
    return {
      id: userId,
      is_vip: true,
      subscription_tier: tier,
      vip_expires_at: new Date('2027-03-01T00:00:00Z'),
      vip_allowed_subjects: [...new Set(subjects)],
      entitlement_id: 100 + grantCalls.length,
      entitlement_expires_at: new Date('2027-03-01T00:00:00Z'),
    };
  };

  emailService.sendVipActivatedEmail = async (payload) => {
    emailsSent.push(payload);
  };

  try {
    const res = await vipGrantService.grantVipForEmail({
      email: 'student@example.com',
      items: [
        { packageId: 17, selectedSubjectCode: 'MATH' },
        { packageId: 17, selectedSubjectCode: 'PHYSICS' },
      ],
      reason: 'Học viên lớp Live',
      actorAdminId: 1,
      actorLabel: 'Admin',
    });

    assert.equal(res.status, 'granted');
    assert.equal(grantCalls.length, 2);
    assert.deepEqual(grantCalls[0].options.allowedSubjects, ['MATH']);
    assert.deepEqual(grantCalls[1].options.allowedSubjects, ['PHYSICS']);
    assert.deepEqual(res.user.vip_allowed_subjects, ['MATH', 'PHYSICS']);
    assert.equal(emailsSent.length, 1);
    assert.match(emailsSent[0].packageName, /Toán/);
    assert.match(emailsSent[0].packageName, /Vật lý/);
  } finally {
    db.pool.connect = originalConnect;
    User.grantVipEntitlement = originalGrant;
    emailService.sendVipActivatedEmail = originalActivatedEmail;
  }
});

test('grantVipForEmail creates pending_vip_grants and sends invite email when user does not exist', async () => {
  const originalConnect = db.pool.connect;
  const originalInviteEmail = emailService.sendVipPendingInviteEmail;

  const insertedParams = [];
  const inviteEmails = [];

  db.pool.connect = async () => ({
    query: async (sql, params) => {
      if (sql.includes('FROM users')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO pending_vip_grants')) {
        insertedParams.push(params);
        return {
          rows: [{
            id: 77,
            email: params[0],
            email_normalized: params[1],
            package_name: params[4],
            tier: params[5],
            duration_days: params[6],
            allowed_subjects: params[8],
            status: 'pending',
          }],
        };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => {},
  });

  emailService.sendVipPendingInviteEmail = async (payload) => {
    inviteEmails.push(payload);
  };

  try {
    const res = await vipGrantService.grantVipForEmail({
      email: 'NewStudent@Moly.vn',
      fullName: 'Trần B',
      items: [{ durationDays: 90, tier: 'vip', allowedSubjects: ['MATH', 'PHYSICS'] }],
      reason: 'Học viên lớp Live',
      source: 'internal_live_sync',
      allowPending: true,
    });

    assert.equal(res.status, 'pending_created');
    assert.equal(res.pendingGrants.length, 1);
    assert.equal(insertedParams[0][1], 'newstudent@moly.vn');
    assert.deepEqual(insertedParams[0][8], ['MATH', 'PHYSICS']);
    assert.equal(inviteEmails.length, 1);
    assert.equal(inviteEmails[0].email, 'NewStudent@Moly.vn');
    assert.deepEqual(inviteEmails[0].subjectLabels, ['Toán', 'Vật lý']);
  } finally {
    db.pool.connect = originalConnect;
    emailService.sendVipPendingInviteEmail = originalInviteEmail;
  }
});

test('claimPendingGrantsForUser materializes pending grants on first login/register', async () => {
  const originalConnect = db.pool.connect;
  const originalGrant = User.grantVipEntitlement;
  const originalActivatedEmail = emailService.sendVipActivatedEmail;

  const claimedUpdates = [];
  const grantCalls = [];
  const emailsSent = [];

  db.pool.connect = async () => ({
    query: async (sql, params) => {
      if (sql.includes('FROM pending_vip_grants')) {
        return {
          rows: [{
            id: 77,
            email: 'newstudent@moly.vn',
            package_id: null,
            package_name: 'Gói VIP 90 ngày (Toán, Vật lý)',
            tier: 'vip',
            duration_days: 90,
            fixed_expires_at: null,
            allowed_subjects: ['MATH', 'PHYSICS'],
            source: 'internal_live_sync',
          }],
        };
      }
      if (sql.includes('UPDATE pending_vip_grants')) {
        claimedUpdates.push(params);
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });

  User.grantVipEntitlement = async (userId, days, tier, options) => {
    grantCalls.push({ userId, days, tier, options });
    return {
      id: userId,
      is_vip: true,
      subscription_tier: 'vip',
      vip_expires_at: new Date('2027-04-01T00:00:00Z'),
      vip_allowed_subjects: options.allowedSubjects,
    };
  };

  emailService.sendVipActivatedEmail = async (payload) => {
    emailsSent.push(payload);
  };

  try {
    const res = await vipGrantService.claimPendingGrantsForUser({
      id: 99,
      email: 'NewStudent@Moly.vn',
      full_name: 'Trần B',
    });

    assert.equal(res.claimedCount, 1);
    assert.equal(grantCalls.length, 1);
    assert.deepEqual(grantCalls[0].options.allowedSubjects, ['MATH', 'PHYSICS']);
    assert.equal(claimedUpdates.length, 1);
    assert.deepEqual(claimedUpdates[0], [77, 99]);
    assert.equal(emailsSent.length, 1);
  } finally {
    db.pool.connect = originalConnect;
    User.grantVipEntitlement = originalGrant;
    emailService.sendVipActivatedEmail = originalActivatedEmail;
  }
});

test('revokeVip clears users VIP fields, deactivates entitlements, cancels pending and kills sessions', async () => {
  const originalConnect = db.pool.connect;
  const originalRemoveSessions = DeviceSessionService.removeAllUserSessions;

  const executedSql = [];
  let killedUserId = null;

  db.pool.connect = async () => ({
    query: async (sql) => {
      executedSql.push(sql);
      if (sql.includes('UPDATE users')) {
        return { rows: [{ id: 42, email: 'student@example.com', full_name: 'Nguyễn A', subscription_tier: 'basic' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE pending_vip_grants')) {
        return { rows: [], rowCount: 2 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });

  DeviceSessionService.removeAllUserSessions = async (uid) => {
    killedUserId = uid;
  };

  try {
    const res = await vipGrantService.revokeVip({ userId: 42, actorLabel: 'Admin' });
    assert.equal(res.revokedUser.id, 42);
    assert.equal(res.cancelledPendingCount, 2);
    assert.equal(killedUserId, 42);
    assert.ok(executedSql.some((s) => s.includes('vip_allowed_subjects = ARRAY[]::text[]')));
    assert.ok(executedSql.some((s) => s.includes('UPDATE user_vip_entitlements')));
  } finally {
    db.pool.connect = originalConnect;
    DeviceSessionService.removeAllUserSessions = originalRemoveSessions;
  }
});
