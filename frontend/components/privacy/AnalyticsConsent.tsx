'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/utils/axios';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { changeEvent, savedEvent, preferenceKey, readChoice, recordChoice, skipAnalytics, updateAnalytics } from '@/lib/analyticsConsent';

const messages = {
  vi: {
    title: 'Cho phép cookie phân tích?',
    description: 'Moly dùng cookie cần thiết để đăng nhập và bảo vệ tài khoản. Nếu bạn cho phép, Google Analytics sẽ đo lượt xem và tương tác để cải thiện trang. Bạn vẫn học và thi được khi từ chối.',
    privacy: 'Chính sách bảo mật', deny: 'Chỉ dùng cookie cần thiết', allow: 'Cho phép phân tích',
    error: 'Không lưu được tùy chọn. Phân tích đã tắt trong trang này.', close: 'Đóng',
  },
  en: {
    title: 'Allow analytics cookies?',
    description: 'Essential cookies support sign-in and account security. With your permission, Google Analytics measures views and interactions to improve the site. You can study and take exams without analytics.',
    privacy: 'Privacy policy', deny: 'Essential only', allow: 'Allow analytics',
    error: 'Could not save your choice. Analytics is off on this page.', close: 'Close',
  },
  zh: {
    title: '允许使用分析 Cookie 吗？',
    description: '必要的 Cookie 用于登录和保障账户安全。经你同意后，我们将使用 Google Analytics 统计浏览和互动情况，改进网站。拒绝后仍可正常学习和考试。',
    privacy: '隐私政策', deny: '仅使用必要的 Cookie', allow: '允许分析',
    error: '无法保存设置，当前页面的分析功能已关闭。', close: '关闭',
  },
};

export function AnalyticsConsent({ measurementId }: { measurementId?: string }) {
  const path = usePathname();
  const { language } = useLanguage();
  const copy = messages[language];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = measurementId?.trim() || '';
  const restricted = skipAnalytics(path);

  useEffect(() => {
    if (!/^G-[A-Z0-9]+$/.test(id)) return;
    const sync = () => {
      const allowed = readChoice();
      // Avoid loading the tag on account, callback, exam and administration pages.
      if (!restricted || allowed !== true) updateAnalytics(id, allowed === true);
      else Reflect.set(window, `ga-disable-${id}`, true);
      setOpen(allowed === null);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === preferenceKey || event.key === null) sync();
    };
    const show = () => { setFailed(false); setOpen(true); };
    sync();
    window.addEventListener('storage', onStorage);
    window.addEventListener(changeEvent, show);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(changeEvent, show);
    };
  }, [id, restricted]);

  async function choose(allow: boolean) {
    if (busy) return;
    setBusy(true);
    // Withdrawal takes effect even when the consent log is unavailable.
    updateAnalytics(id, false);
    const saved = await recordChoice(allow, event =>
      api.post('/users/privacy/cookies', event, { timeout: 10000 }));
    updateAnalytics(id, saved && allow && !skipAnalytics(window.location.pathname));
    setFailed(!saved);
    setOpen(!saved);
    setBusy(false);
    window.dispatchEvent(new Event(savedEvent));
  }

  if (!open || restricted) return null;
  return (
    <aside aria-labelledby="analytics-title" className="fixed bottom-3 left-3 right-3 z-[100] max-h-[75dvh] max-w-md overflow-auto rounded-2xl border border-stone-200 bg-white p-5 text-stone-900 shadow-2xl sm:bottom-6 sm:left-6">
      <h2 id="analytics-title" className="font-bold">{copy.title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-stone-700">
        {copy.description}{' '}<Link href="/privacy" className="font-semibold text-red-800 dark:text-red-300 underline">{copy.privacy}</Link>
      </p>
      {failed ? (
        <div role="alert" className="mt-3 text-sm">{copy.error}{' '}
          <button type="button" className="font-semibold underline" onClick={() => setOpen(false)}>{copy.close}</button>
        </div>
      ) : (
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button type="button" disabled={busy} onClick={() => choose(false)} className="min-h-11 rounded-xl border border-stone-400 px-2 py-2 text-sm font-semibold hover:bg-stone-100 dark:hover:bg-slate-700">{copy.deny}</button>
          <button type="button" disabled={busy} onClick={() => choose(true)} className="min-h-11 rounded-xl bg-[#b91c1c] px-2 py-2 text-sm font-semibold text-white hover:bg-red-900">{copy.allow}</button>
        </div>
      )}
    </aside>
  );
}

export function CookieSettings() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    const refresh = () => setAllowed(readChoice());
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener(savedEvent, refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener(savedEvent, refresh);
    };
  }, []);
  if (!/^G-[A-Z0-9]+$/.test(process.env.NEXT_PUBLIC_GA_ID?.trim() || '')) {
    return <p className="text-sm text-stone-700">Google Analytics chưa được bật trên trang này.</p>;
  }
  return (
    <div className="rounded-xl bg-stone-100 p-4 text-sm text-stone-800">
      <p aria-live="polite">Cookie phân tích trên trình duyệt này <strong>{allowed ? 'đã bật' : 'đang tắt'}</strong>.</p>
      <button type="button" className="mt-2 font-bold text-red-800 dark:text-red-300 underline" onClick={() => window.dispatchEvent(new Event(changeEvent))}>
        Thay đổi lựa chọn cookie
      </button>
    </div>
  );
}
