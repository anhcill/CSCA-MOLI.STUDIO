const db = require('../config/database');
const mail = require('./emailService');
const inflight = new Map();

function legacyId(row, events) {
  const title = String(row.title || '').replace(/[\r\n]+/g, ' ');
  const marker = ' — ' + title + ' · ' + (row.source === 'question' ? '' : '#' + row.source_id);
  const matches = events.filter(e => e.event === 'requests' && e.messageId &&
    e.email?.toLowerCase() === row.reporter_email.trim().toLowerCase() &&
    Math.abs(Date.parse(e.date) - new Date(row.sent_at).getTime()) <= 10000 &&
    (row.source === 'question' ? e.subject?.includes(marker) : e.subject?.endsWith(marker)));
  return matches.length === 1 ? matches[0].messageId : null;
}

function summarize(row, events) {
  const id = row.message_id || (row.reporter_email && legacyId(row, events));
  const result = {
    sent_at: row.sent_at, delivered_at: row.delivered_at, opened_at: row.opened_at,
    failed_at: row.failed_at, checked_at: row.checked_at,
  };
  if (!id) return { ...result, unverified: true };
  for (const e of events) {
    if (e.messageId !== id || !Number.isFinite(Date.parse(e.date))) continue;
    let key;
    if (e.event === 'delivered') key = 'delivered_at';
    else if (['opened', 'unique_opened', 'uniqueOpened'].includes(e.event)) key = 'opened_at';
    else if (['hardBounces', 'hardBounce', 'hard_bounce', 'blocked', 'invalid', 'error'].includes(e.event)) key = 'failed_at';
    if (key && (!result[key] || Date.parse(e.date) < new Date(result[key]).getTime())) result[key] = e.date;
  }
  return result;
}

async function update(row) {
  const previous = summarize(row, []);
  delete previous.unverified;
  if ((row.opened_at && row.delivered_at) || (row.failed_at && !row.delivered_at) ||
      Date.now() - new Date(row.checked_at).getTime() < 30000) return previous;
  if (Date.now() - new Date(row.sent_at).getTime() >= 90 * 86400000) {
    return { ...previous, expired: true };
  }
  if (!mail.apiKey || (!row.message_id && !row.reporter_email?.trim())) return { ...previous, unavailable: true };
  const params = row.message_id ? { messageId: row.message_id } : { email: row.reporter_email.trim() };
  try {
    const { data } = await mail.client.get('/smtp/statistics/events', {
      params: { ...params, days: 90, limit: 500 }, timeout: 6000, maxRedirects: 0,
    });
    const status = summarize(row, data.events || []);
    if (status.unverified) return status;
    const { rows } = await db.query(`
      INSERT INTO report_mail_events (audit_id, delivered_at, opened_at, failed_at, message_id)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (audit_id) DO UPDATE SET
        delivered_at = LEAST(report_mail_events.delivered_at, excluded.delivered_at),
        opened_at = LEAST(report_mail_events.opened_at, excluded.opened_at),
        failed_at = LEAST(report_mail_events.failed_at, excluded.failed_at),
        checked_at = now()
      RETURNING delivered_at, opened_at, failed_at, checked_at`,
    [row.id, status.delivered_at, status.opened_at, status.failed_at, row.message_id || legacyId(row, data.events)]);
    return { ...status, ...rows[0] };
  } catch {
    return { ...previous, unavailable: true };
  }
}

function lookup(row) {
  if (!inflight.has(row.id)) {
    inflight.set(row.id, update(row).finally(() => inflight.delete(row.id)));
  }
  return inflight.get(row.id);
}

module.exports = { lookup, summarize };
