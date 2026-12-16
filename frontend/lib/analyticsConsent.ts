export const preferenceKey = 'moly.analytics.v1';
export const changeEvent = 'moly:analytics-preference';
export const savedEvent = 'moly:analytics-changed';
export const noticeVersion = '2026-12-17';
type Choice = { allowed: boolean; version: string; decidedAt: string };

export function skipAnalytics(path: string) {
  return /^\/(admin|auth|login|register|forgot-password|reset-password|verify-email|exam|exam-room)(\/|$)/.test(path);
}

export function readChoice(): boolean | null {
  try {
    const value: Choice | null = JSON.parse(localStorage.getItem(preferenceKey) || 'null');
    if (value?.version !== noticeVersion || typeof value.allowed !== 'boolean'
        || typeof value.decidedAt !== 'string' || !Number.isFinite(Date.parse(value.decidedAt))) return null;
    return value.allowed;
  } catch {
    return null;
  }
}

export function saveChoice(allowed: boolean) {
  try {
    const record: Choice = { allowed, version: noticeVersion, decidedAt: new Date().toISOString() };
    localStorage.setItem(preferenceKey, JSON.stringify(record));
    return readChoice() === allowed;
  } catch {
    return false;
  }
}

type CookieEvent = { browserId: string; allowed: boolean; version: string };

export async function recordChoice(allowed: boolean, send: (event: CookieEvent) => Promise<unknown>) {
  try {
    if (!allowed) saveChoice(false);
    const key = 'moly.cookieBrowser';
    const browserId = localStorage.getItem(key) || crypto.randomUUID();
    localStorage.setItem(key, browserId);
    await send({ browserId, allowed, version: noticeVersion });
    return saveChoice(allowed);
  } catch {
    saveChoice(false);
    return false;
  }
}

export function updateAnalytics(id: string, enabled: boolean) {
  if (!/^G-[A-Z0-9]+$/.test(id)) return;
  const host = window as Window & {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  };
  Reflect.set(host, `ga-disable-${id}`, !enabled);
  if (!enabled) {
    // Keep session, device and other essential cookies intact.
    const labels = location.hostname.split('.');
    const domains = [''];
    for (let i = 0; i < labels.length - 1; i++) domains.push('; Domain=' + labels.slice(i).join('.'));
    try {
      for (const cookie of document.cookie.split(';')) {
        const name = cookie.split('=')[0].trim();
        if (!/^_ga(?:_[a-z0-9]+)?$/i.test(name)) continue;
        for (const domain of domains) document.cookie = name + '=; Max-Age=0; Path=/' + domain;
      }
    } catch { /* Cookies can be blocked independently of local storage. */ }
    return;
  }
  if (document.getElementById('moly-analytics')) return;
  host.dataLayer ||= [];
  host.gtag ||= function () { host.dataLayer!.push(arguments); };
  host.gtag('js', new Date());
  host.gtag('config', id, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    page_location: location.origin + location.pathname,
    page_referrer: '',
  });
  const script = document.createElement('script');
  script.id = 'moly-analytics';
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
  document.head.appendChild(script);
}
