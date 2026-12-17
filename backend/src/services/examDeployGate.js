// Only the production Railway service participates. Never gate saves or submits.
function enabled() {
  return process.env.RAILWAY_ENVIRONMENT_NAME === 'production';
}

async function checkStartGate(client) {
  if (!enabled()) return;
  const { rows: [gate] } = await client.query(`
    SELECT CASE WHEN hold_until > clock_timestamp()
      THEN CEIL(EXTRACT(EPOCH FROM hold_until - clock_timestamp())) ELSE 0 END AS seconds
    FROM exam_deploy_gate WHERE singleton FOR SHARE`);
  if (!gate) throw new Error('Missing exam deployment gate');
  if (Number(gate.seconds) > 0) {
    const error = new Error('Hệ thống đang cập nhật. Vui lòng thử mở bài mới sau ' + gate.seconds + ' giây. Bài đang làm vẫn lưu và nộp được.');
    error.statusCode = 503;
    error.appCode = 'DEPLOY_IN_PROGRESS';
    error.retryAfter = Number(gate.seconds);
    throw error;
  }
}

async function withStartGate(pool, work) {
  if (!enabled()) return work(pool);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await checkStartGate(client);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { checkStartGate, withStartGate };
