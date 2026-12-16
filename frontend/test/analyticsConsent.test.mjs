import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preferenceKey, readChoice, recordChoice, saveChoice, skipAnalytics, updateAnalytics } from '../lib/analyticsConsent.ts';

test('analytics requires successful logging and offline withdrawal is immediate', async t => {
  browser(t);
  const offline = async () => { throw new Error('offline'); };
  assert.equal(await recordChoice(true, offline), false);
  assert.equal(readChoice(), false);
  const events = [];
  assert.equal(await recordChoice(true, async event => events.push(event)), true);
  assert.equal(readChoice(), true);
  const request = recordChoice(false, offline);
  assert.equal(readChoice(), false);
  assert.equal(await request, false);
  await recordChoice(false, async event => events.push(event));
  assert.equal(events[0].browserId, events[1].browserId);
  assert.deepEqual(events.map(x => x.allowed), [true, false]);
});

const id = 'G-TEST123';
test('authentication, callback and exam routes are excluded from analytics', () => {
  for (const path of ['/auth/facebook/callback', '/login', '/register', '/reset-password', '/admin', '/exam/1', '/exam-room']) {
    assert.equal(skipAnalytics(path), true);
  }
  assert.equal(skipAnalytics('/privacy'), false);
});

function browser(t) {
  const store = new Map();
  const scripts = [];
  const removed = [];
  const globals = {
    localStorage: {
      getItem: key => store.get(key),
      setItem: (key, value) => store.set(key, value),
    },
    location: { origin: 'https://app.example.com', hostname: 'app.example.com', pathname: '/home', search: '?email=secret', hash: '#token=secret' },
    window: {},
    document: {
      getElementById: key => scripts.find(s => s.id === key),
      createElement: () => ({}),
      head: { appendChild: s => scripts.push(s) },
      get cookie() { return '_ga=123; _ga_TEST123=xyz; session=secret; _game=on'; },
      set cookie(value) { removed.push(value); },
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  return { store, scripts, removed };
}

test('unknown, declined, damaged or obsolete preferences never load Google', t => {
  const { store, scripts } = browser(t);
  assert.equal(readChoice(), null);
  assert.equal(saveChoice(false), true);
  assert.equal(readChoice(), false);
  for (const value of [store.get(preferenceKey), 'bad json', '{"allowed":true,"version":"old"}']) {
    store.set(preferenceKey, value);
    updateAnalytics(id, readChoice() === true);
  }
  assert.equal(scripts.length, 0);
  assert.equal(window['ga-disable-' + id], true);
});

test('opt-in loads once and withdrawal disables Analytics without deleting session cookies', t => {
  const { scripts, removed } = browser(t);
  assert.equal(saveChoice(true), true);
  assert.equal(readChoice(), true);
  updateAnalytics(id, readChoice());
  updateAnalytics(id, readChoice());
  assert.equal(scripts.length, 1);
  assert.equal(window['ga-disable-' + id], false);
  assert.equal(window.dataLayer[1][2].page_location, 'https://app.example.com/home');
  assert.equal(saveChoice(false), true);
  updateAnalytics(id, readChoice());
  assert.equal(window['ga-disable-' + id], true);
  assert.deepEqual([...new Set(removed.map(value => value.split('=')[0]))], ['_ga', '_ga_TEST123']);
});

test('blocked storage and invalid measurement IDs fail closed', t => {
  const { scripts } = browser(t);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('blocked'); } });
  assert.equal(saveChoice(true), false);
  assert.equal(readChoice(), null);
  updateAnalytics(id, readChoice() === true);
  updateAnalytics('invalid', true);
  assert.equal(scripts.length, 0);
});
