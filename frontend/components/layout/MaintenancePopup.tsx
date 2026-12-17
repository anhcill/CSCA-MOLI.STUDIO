'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '@/lib/store/authStore';
import { canAccessAdminPanel } from '@/lib/utils/permissions';

const opensAt = Date.parse('2026-12-18T08:00:00+07:00');
const startsAt = Date.parse('2026-12-18T05:00:00+07:00');

function isLocalDevelopmentHost() {
  if (process.env.NODE_ENV !== 'production') return true;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function useMaintenanceWindow() {
  const { user, isAuthenticated } = useAuthStore();
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (isLocalDevelopmentHost()) {
      setActive(false);
      return;
    }

    let timer: number | undefined;
    function sync() {
      window.clearTimeout(timer);
      const now = Date.now();
      setActive(now >= startsAt && now < opensAt);
      if (now >= startsAt && now < opensAt) {
        timer = window.setTimeout(sync, opensAt - now);
      }
    }
    sync();
    window.addEventListener('pageshow', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  if (isLocalDevelopmentHost()) return false;
  return active && !(isAuthenticated && canAccessAdminPanel(user));
}

type Props = {
  onResume?: () => void;
  submitted?: boolean;
};

export default function MaintenancePopup({ onResume, submitted }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const signedIn = useAuthStore((state) => state.isAuthenticated);
  const [lastExam, setLastExam] = useState<string | null>(null);
  useEffect(() => {
    if (!signedIn || onResume || submitted || window.location.pathname.startsWith('/exam/')) return;
    // Return only to the exam preflight, which verifies the user's existing attempt.
    try {
      for (const key of ['moli:currentRoute', 'moli:previousRoute']) {
        const match = sessionStorage.getItem(key)?.match(/^\/exam\/(\d+)\/?(?:\?|$)/);
        if (match) {
          setLastExam('/exam/' + match[1]);
          break;
        }
      }
    } catch { /* Storage may be disabled. The maintenance screen still works. */ }
  }, [signedIn, onResume, submitted]);
  useEffect(() => {
    const box = dialog.current;
    if (!box) return;
    box.showModal();
    return () => box.close();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="maintenance-heading" aria-describedby="maintenance-copy"
      onCancel={(event) => event.preventDefault()}
      className="m-auto w-[min(92vw,440px)] overflow-y-auto rounded-[32px] border border-white bg-[#fffaf3] p-0 text-center text-[#442c42] shadow-2xl backdrop:bg-[#27152f]/70 backdrop:backdrop-blur-sm">
      <div className="px-6 py-8 sm:px-9">
        <div aria-hidden="true" className="relative mx-auto mb-5 flex h-28 w-28 items-center justify-center rounded-full bg-[#ffe6ce]">
          <img src="/models/moli-pet/previews/cat.png" alt="" width="88" height="88" className="object-contain" />
          <span className="absolute -right-2 top-1 -rotate-12 text-3xl text-[#eb735c]">♥</span>
          <span className="absolute -left-2 bottom-3 text-2xl text-[#de8841]">✦</span>
        </div>
        <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.14em] text-[#a94734]">Moly CSCA · 18/12</p>
        <h1 id="maintenance-heading" className="text-2xl font-black leading-tight">
          {onResume ? 'Bạn ơi, Moly sắp bảo trì!' : submitted ? 'Cảm ơn bạn đã nộp bài!' : 'Mèo Moly đang bảo trì 🐾'}
        </h1>
        <p id="maintenance-copy" className="mt-4 text-[16px] leading-7 text-[#63465b]">
          {onResume
            ? 'Moly vô cùng xin lỗi vì làm phiền bạn lúc đang thi. Bạn kiểm tra lại đáp án và nộp bài sớm giúp Moly nha. Nhớ đợi màn hình xác nhận nộp thành công nhé!'
            : 'Moly xin lỗi vì đã để bạn chờ. Tụi mình đang chăm chút lại hệ thống một chút. Cảm ơn bạn đã thông cảm cho Moly nha!'}
        </p>
        <div className="mt-6 rounded-2xl bg-[#ffebdb] px-3 py-3 text-sm font-semibold text-[#8b3a2c]">
          Hẹn gặp lại lúc <strong className="text-lg">08:00</strong> sáng · Giờ Việt Nam
        </div>
        {onResume ? (
          <button type="button" onClick={onResume}
            className="mt-5 w-full rounded-2xl bg-[#a93535] px-4 py-3 font-bold text-white hover:bg-[#8b2929]">
            Quay lại bài thi
          </button>
        ) : signedIn && lastExam && !submitted ? (
          <a href={lastExam} className="mt-5 inline-block text-sm font-bold text-[#78405c] underline underline-offset-4">
            Kiểm tra bài đang làm dở
          </a>
        ) : !signedIn && (
          <a href="/login" className="mt-5 inline-block text-sm font-semibold text-[#78405c] underline underline-offset-4">
            Đăng nhập quản trị
          </a>
        )}
      </div>
    </dialog>
  );
}
