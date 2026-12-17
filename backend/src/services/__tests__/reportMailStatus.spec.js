jest.mock('../../config/database', () => ({ query: jest.fn() }));
jest.mock('../emailService', () => ({ apiKey: 'test', client: { get: jest.fn() } }));
const mail = require('../emailService');
const db = require('../../config/database');
const { summarize, lookup } = require('../reportMailStatus');

const row = {
  id: 1, source: 'question', source_id: 11, message_id: '<new>',
  title: 'Vật lý · Câu 46', reporter_email: 'student@example.org',
  sent_at: '2026-12-17T11:35:47.438Z',
};
const request = {
  messageId: '<new>', email: row.reporter_email, subject: 'Moly — Vật lý · Câu 46 · Sai đáp án',
  event: 'requests', date: '2026-12-17T18:35:47.499+07:00',
};
const delivered = { ...request, event: 'delivered', date: '2026-12-17T11:35:48Z' };
const opened = { ...request, event: 'opened', date: '2026-12-17T11:37:48Z' };

test('resending does not inherit the first message opens or infer a read from delivery', () => {
  const state = summarize(row, [delivered, { ...opened, messageId: '<old>' }, { ...opened, event: 'proxy_open' }]);
  expect(state.delivered_at).toBe(delivered.date);
  expect(state.opened_at).toBeFalsy();
  expect(state.message_id).toBeUndefined();
  expect(state.reporter_email).toBeUndefined();
});

test('takes earliest open independent of event order and ignores invalid dates', () => {
  const state = summarize(row, [{ ...opened, date: 'invalid' }, { ...opened, date: '2026-12-18' }, opened, delivered]);
  expect(state.opened_at).toBe(opened.date);
  expect(summarize(row, [{ ...request, event: 'blocked' }]).failed_at).toBe(request.date);
});

test('legacy match requires unique timestamp, email and report context', () => {
  const old = { ...row, message_id: null };
  expect(summarize(old, [request, delivered]).delivered_at).toBe(delivered.date);
  for (const events of [[request, { ...request, messageId: '<other>' }], [{ ...request, subject: 'other' }],
    [{ ...request, email: 'other@example.org' }], [{ ...request, date: '2026-12-16' }]]) {
    expect(summarize(old, [...events, delivered]).unverified).toBe(true);
  }
});

test('coalesces concurrent requests, persists status and preserves prior data on provider error', async () => {
  const recent = { ...row, sent_at: new Date() };
  mail.client.get.mockResolvedValueOnce({ data: { events: [request, delivered] } });
  db.query.mockResolvedValueOnce({ rows: [{ delivered_at: delivered.date }] });
  const [result] = await Promise.all([lookup(recent), lookup(recent)]);
  expect(result.delivered_at).toBe(delivered.date);
  expect(mail.client.get).toHaveBeenCalledTimes(1);
  expect(db.query.mock.calls[0][1][4]).toBe(row.message_id);
  mail.client.get.mockRejectedValueOnce(new Error('offline'));
  const fallback = await lookup({ ...recent, delivered_at: delivered.date });
  expect(fallback.unavailable).toBe(true);
  expect(fallback.delivered_at).toBe(delivered.date);
});

test('keeps previously observed delivery beyond provider history', async () => {
  const result = await lookup({ ...row, sent_at: '2000-01-01', delivered_at: delivered.date });
  expect(result.expired).toBe(true);
  expect(result.delivered_at).toBe(delivered.date);
});
