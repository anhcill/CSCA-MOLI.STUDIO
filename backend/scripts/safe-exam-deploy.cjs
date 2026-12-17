// Run in Railway's pre-deploy container, never as the server's start command.
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { performance } = require('node:perf_hooks');

// Match examTiming.js for scheduled and individually timed papers. Allow two
// minutes for queued answers / late submissions. Practice has no hard deadline.
const ACTIVITY_SQL = `
  WITH attempts AS (
    SELECT a.id, a.status, a.start_time,
      CASE WHEN a.status = 'practice' THEN NULL
           WHEN e.start_time IS NOT NULL AND e.end_time IS NOT NULL THEN e.end_time
           WHEN e.duration > 0 THEN a.start_time + e.duration * interval '1 minute'
      END AS deadline
    FROM exam_attempts a LEFT JOIN exams e ON e.id = a.exam_id
    WHERE a.status IN ('in_progress', 'practice')
  )
  SELECT
    count(*) FILTER (WHERE deadline > now() - interval '2 minutes')::int AS timed,
    count(*) FILTER (WHERE deadline IS NULL AND (
      start_time IS NULL OR start_time > now() - interval '30 minutes' OR
      EXISTS (SELECT 1 FROM user_answers ua WHERE ua.attempt_id = attempts.id
        AND ua.created_at > now() - interval '30 minutes')
    ))::int AS untimed,
    (SELECT count(*)::int FROM exam_attempts WHERE submit_time > now() - interval '2 minutes') AS submitting,
    (SELECT count(*)::int FROM exams WHERE status = 'published' AND deleted_at IS NULL
       AND start_time BETWEEN now() - interval '5 minutes' AND now() + interval '5 minutes'
       AND (end_time IS NULL OR end_time > now())) AS opening
  FROM attempts`;

async function activity(client) {
  const { rows: [counts] } = await client.query(ACTIVITY_SQL);
  if (![counts?.timed, counts?.untimed, counts?.submitting, counts?.opening].every(n => Number.isInteger(n) && n >= 0)) {
    throw new Error('Unknown exam activity');
  }
  return { ...counts, clear: !counts.timed && !counts.untimed && !counts.submitting && !counts.opening };
}

// New attempts hold a shared row lock until commit. This second check therefore
// sees starts that raced with the first check, or makes them wait for the lease.
async function reserve(client) {
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  try {
    await client.query("SET LOCAL lock_timeout = '3s'");
    const lock = await client.query(
      'SELECT hold_until > now() AS busy FROM exam_deploy_gate WHERE singleton FOR UPDATE'
    );
    if (!lock.rows.length) throw new Error('Missing deployment gate');
    if (lock.rows[0].busy || !(await activity(client)).clear) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query("UPDATE exam_deploy_gate SET hold_until = clock_timestamp() + interval '90 seconds' WHERE singleton");
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function waitForWindow(client, {
  wait = sleep, now = () => performance.now(), log = console.log,
  maxWaitMs = 3 * 60 * 60 * 1000,
} = {}) {
  const end = now() + maxWaitMs;
  let quietSince = null;
  while (now() < end) {
    const state = await activity(client);
    log('[safe-deploy]', state);
    if (!state.clear) quietSince = null;
    else {
      quietSince ??= now();
      if (now() - quietSince >= 30000) {
        if (await reserve(client)) return;
        quietSince = null;
      }
    }
    await wait(Math.min(15000, Math.max(0, end - now())));
  }
  throw new Error('No safe exam window');
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  if (!checkOnly && process.env.MOLY_MAINTENANCE_MODE === '1') {
    // A dedicated maintenance instance may intentionally have no DB access.
    console.log('[safe-deploy] Explicit offline maintenance mode. Follow the maintenance runbook.');
    return;
  }
  if (!checkOnly && process.env.RAILWAY_ENVIRONMENT_NAME !== 'production') throw new Error('Use --check outside production');
  const { pool } = require('../src/config/database');
  try {
    const client = await pool.connect();
    try {
      await client.query("SET statement_timeout = '10s'");
      await client.query("SET lock_timeout = '3s'");
      await client.query("SET TIME ZONE 'UTC'");
      if (checkOnly) {
        const state = await activity(client);
        console.log('[safe-deploy]', state);
        if (!state.clear) process.exitCode = 2;
        return;
      }
      await client.query(readFileSync(resolve(__dirname, '../../database/migrations/20261218_exam_deploy_gate.sql'), 'utf8'));
      await waitForWindow(client);
      console.log('[safe-deploy] Ready. New attempts paused for 90s.');
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) main().catch(error => {
  console.error('[safe-deploy] Deployment stopped.', error.code || error.name);
  process.exitCode = 1;
});

module.exports = { activity, reserve, waitForWindow, ACTIVITY_SQL };
