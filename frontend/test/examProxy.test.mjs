import test from 'node:test';
import assert from 'node:assert/strict';
import { readExamList } from '../lib/api/examProxy.ts';

function setup(t) {
  const previous = process.env.NEXT_PUBLIC_API_URL;
  process.env.NEXT_PUBLIC_API_URL = 'https://backend.example/api';
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = previous;
  });
  return t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [] }));
}

test('subject proxy forwards identity and slug without storing scores or forwarding browser cookies', async t => {
  const upstream = setup(t);
  const response = await readExamList(new Request('https://web.example/api/subjects/MATH/exams?subjectSlug=toan&unused=1', {
    headers: { authorization: 'Bearer example', 'x-device-id': 'example-device', cookie: 'other=value' },
  }), 'MATH');
  const [url, init] = upstream.mock.calls[0].arguments;
  assert.equal(url.href, 'https://backend.example/api/subjects/MATH/exams?subjectSlug=toan');
  assert.equal(init.headers.get('authorization'), 'Bearer example');
  assert.equal(init.headers.get('x-device-id'), 'example-device');
  assert.equal(init.headers.get('cookie'), null);
  assert.equal(init.cache, 'no-store');
  assert.equal(init.redirect, 'error');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { data: [] });
});

test('lobby sends no user identity and preserves retry status', async t => {
  const upstream = setup(t);
  upstream.mock.mockImplementation(async () => new Response('busy', {status: 429, headers: {'retry-after':'20'}}));
  const response = await readExamList(new Request('https://web.example/api/exams/lobby', {
    headers: { authorization: 'Bearer example' },
  }));
  const [url, init] = upstream.mock.calls[0].arguments;
  assert.equal(url.href, 'https://backend.example/api/exams/lobby');
  assert.equal(init.headers.get('authorization'), null);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '20');
});

test('invalid subject does not reach backend and network failures are retryable', async t => {
  const upstream = setup(t);
  const request = new Request('https://web.example/api/subjects/MATH/exams');
  assert.equal((await readExamList(request, 'bad/code')).status, 400);
  assert.equal(upstream.mock.callCount(), 0);
  upstream.mock.mockImplementation(async () => { throw new Error('offline'); });
  assert.equal((await readExamList(request, 'MATH')).status, 502);
});
