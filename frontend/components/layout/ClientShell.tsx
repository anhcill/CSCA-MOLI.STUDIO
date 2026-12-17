'use client';

import { usePathname } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import Footer from '@/components/layout/Footer';
import FloatingContactButtons from '@/components/common/FloatingContactButtons';
import MoliPet from '@/components/common/MoliPet';
import DailyGiftBox from '@/components/daily-gift/DailyGiftBox';
import SeasonalFloatingEffects from '@/components/seasonal/SeasonalFloatingEffects';
import PWAInstallBanner from '@/components/pwa/PWAInstallBanner';
import NotificationPermissionPrompt from '@/components/pwa/NotificationPermissionPrompt';
import UpdateToast from '@/components/pwa/UpdateToast';
import OnlineClassAnnouncement from '@/components/layout/OnlineClassAnnouncement';
import ExamCountdownNotice from '@/components/exam/ExamCountdownNotice';
import { useServiceWorker } from '@/hooks/useServiceWorker';
import { useAuthStore } from '@/lib/store/authStore';
import { preloadSubjectExams } from '@/lib/api/exams';
import axios from '@/lib/utils/axios';
import { disconnectSocket, initSocket } from '@/lib/socket';
import { getSeasonalThemeConfig } from '@/lib/seasonal/seasonalThemes';
import { useSeasonalTheme } from '@/components/seasonal/useSeasonalTheme';
import FirstTimeWelcomeModal from '@/components/welcome/FirstTimeWelcomeModal';
import MaintenancePopup, { useMaintenanceWindow } from './MaintenancePopup';
import {
  DEFAULT_WELCOME_SETTINGS,
  type WelcomeSettings,
  getCachedWelcomeSettings,
  saveCachedWelcomeSettings,
  getWelcomeSeenKey,
} from '@/lib/welcome/welcomeConfig';

const ACTIVITY_RECORD_TTL = 5 * 60 * 1000;
let lastActivityRecordedAt = 0;
let activityRecordRequest: Promise<unknown> | null = null;
const CURRENT_ROUTE_KEY = 'moli:currentRoute';
const PREVIOUS_ROUTE_KEY = 'moli:previousRoute';

export default function ClientShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [queryString, setQueryString] = useState('');
  const currentRoute = `${pathname || '/'}${queryString ? `?${queryString}` : ''}`;
  const [mounted, setMounted] = useState(false);
  const seasonalTheme = useSeasonalTheme();
  const activeSeasonalConfig = getSeasonalThemeConfig(seasonalTheme);
  const { isAuthenticated, token, user } = useAuthStore();
  const maintenance = useMaintenanceWindow();
  useEffect(() => {
    if (maintenance) return;
    const start = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin ||
          link.pathname === location.pathname || link.target === '_blank') return;
      preloadSubjectExams(link.pathname, user?.id);
    };
    document.addEventListener('pointerdown', start, true);
    document.addEventListener('focusin', start, true);
    return () => {
      document.removeEventListener('pointerdown', start, true);
      document.removeEventListener('focusin', start, true);
    };
  }, [user?.id, maintenance]);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [welcomeSettingsReady, setWelcomeSettingsReady] = useState(false);
  const [welcomeConfig, setWelcomeConfig] = useState<WelcomeSettings | null>(null);
  const welcomeShownKeyRef = useRef<string | null>(null);

  // Keep query-dependent shell behavior without useSearchParams(), which would
  // force the entire root Suspense boundary into client-side rendering.
  useEffect(() => {
    const syncQueryString = () => {
      setQueryString(window.location.search.replace(/^\?/, ''));
    };

    syncQueryString();
    window.addEventListener('popstate', syncQueryString);
    return () => window.removeEventListener('popstate', syncQueryString);
  }, [pathname]);

  useEffect(() => {
    setMounted(true);
  }, []);


  useEffect(() => {
    if (!mounted || typeof window === 'undefined') return;

    const previousCurrentRoute = sessionStorage.getItem(CURRENT_ROUTE_KEY);
    if (previousCurrentRoute && previousCurrentRoute !== currentRoute) {
      sessionStorage.setItem(PREVIOUS_ROUTE_KEY, previousCurrentRoute);
    }
    sessionStorage.setItem(CURRENT_ROUTE_KEY, currentRoute);
  }, [mounted, currentRoute]);

  useEffect(() => {
    if (!mounted || !isAuthenticated) return;

    const now = Date.now();
    if (now - lastActivityRecordedAt < ACTIVITY_RECORD_TTL || activityRecordRequest) return;

    activityRecordRequest = axios.post('/users/record-activity')
      .then(() => { lastActivityRecordedAt = Date.now(); })
      .catch(() => {})
      .finally(() => { activityRecordRequest = null; });
  }, [mounted, isAuthenticated, pathname]);

  useEffect(() => {
    if (!mounted) return;

    if (!isAuthenticated || !token) {
      disconnectSocket();
      return;
    }

    const socket = initSocket();
    if (!socket) return;

    const presencePayload = () => ({
      path: pathname || '/',
      title: document.title,
      visible: document.visibilityState === 'visible',
    });
    const reportPresence = () => socket.emit('presence:update', presencePayload());
    const reportHeartbeat = () => socket.emit('presence:heartbeat', presencePayload());
    const reportPageHidden = () => socket.emit('presence:update', {
      ...presencePayload(),
      visible: false,
    });

    socket.on('connect', reportPresence);
    reportPresence();

    document.addEventListener('visibilitychange', reportPresence);
    window.addEventListener('pagehide', reportPageHidden);
    const heartbeat = window.setInterval(reportHeartbeat, 25_000);

    return () => {
      socket.off('connect', reportPresence);
      document.removeEventListener('visibilitychange', reportPresence);
      window.removeEventListener('pagehide', reportPageHidden);
      window.clearInterval(heartbeat);
    };
  }, [mounted, isAuthenticated, token, pathname]);

  // Suppress footer on admin/auth/exam/chat/subject/topic-practice pages
  const isAdmin = pathname?.startsWith('/admin');
  const isAuth = pathname?.startsWith('/login') ||
    pathname?.startsWith('/register') ||
    pathname?.startsWith('/forgot') ||
    pathname?.startsWith('/reset');
  const isExam = pathname?.startsWith('/exam/');
  const isChat = pathname?.startsWith('/hoi-dap') ||
    pathname?.startsWith('/gop-y') ||
    pathname?.startsWith('/tin-nhan') ||
    pathname?.startsWith('/ho-tro/messages');
  const isGame = pathname?.startsWith('/games');
  const isCoursePage = pathname?.startsWith('/khoa-hoc') || pathname?.startsWith('/hoc');
  const isVideoCommerce = ['/goi-video', '/thanh-toan-khoa-hoc', '/tai-khoan/goi-video'].includes(pathname || '');
  const isTopicPractice = pathname?.startsWith('/luyen-chu-de');
  const isSubjectPage = pathname?.match(/^\/(toan|vat-ly|hoa|tu-vung|cau-truc-de|ly-thuyet|cong-thuc|giai-de-chi-tiet|tailieu|tiengtrung-xahoi|tiengtrung-tunhien|lo-trinh|mon)/);
  const isSubjectScopedPage = Boolean(new URLSearchParams(queryString).get('subject')) && pathname?.match(/^\/(lich-su|tu-vung|cau-truc-de|ly-thuyet|cong-thuc|giai-de-chi-tiet|lo-trinh)$/);
  const isStudyStation = pathname?.startsWith('/tram-dong-luc');
  const noFooter = isAdmin || isAuth || isExam || isChat || isGame || isCoursePage || isVideoCommerce || isTopicPractice || isSubjectPage || isSubjectScopedPage || isStudyStation;
  const showFloatingContacts = !isAdmin && !isAuth && !isExam && !isChat && !isGame && !isSubjectPage && !isSubjectScopedPage && !isStudyStation;
  const showMoliPet = isAuthenticated && !isAdmin && !isAuth && !isExam && !isChat && !isGame && !isStudyStation;
  // Seasonal campaigns that define replacesDailyGift take over the daily-letter corner slot.
  const showDailyGift = showMoliPet && isAuthenticated && !activeSeasonalConfig?.replacesDailyGift;
  const allowSeasonalGreeting = !isAdmin && !isAuth && !isExam && !isChat && !isGame;
  // Keep public pages distraction-free. Guests still receive service-worker
  // updates silently, but PWA and update prompts are reserved for signed-in learners.
  const showPwaBanner = isAuthenticated && !isAdmin && !isAuth && !isExam && !isGame && !isChat;
  const showOnlineClassAnnouncement = !isAdmin && !isAuth && !isExam && !isGame && !isChat;
  const showNotificationPrompt = isAuthenticated && !isAdmin && !isAuth && !isExam && !isGame && !isChat;
  const showExamCountdownNotice = isAuthenticated && !isAdmin && !isAuth && !isExam && !isGame && !isChat;
  const showUpdateToast = isAuthenticated && !isChat;
  const moliPetPosition = 'left';

  // Register service worker + detect updates
  const { updateAvailable, updateVersion, activateUpdate } = useServiceWorker();

  // Sync public site settings (welcome, etc.) from backend (always fresh, no stale cache)
  useEffect(() => {
    if (!mounted) return;
    let cancelled = false;
    setWelcomeSettingsReady(false);

    fetch('/api/settings/public', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (json?.data?.welcome_settings) {
          const merged: WelcomeSettings = {
            ...DEFAULT_WELCOME_SETTINGS,
            ...json.data.welcome_settings,
          };
          saveCachedWelcomeSettings(merged);
          setWelcomeConfig(merged);
        } else {
          setWelcomeConfig(getCachedWelcomeSettings());
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWelcomeConfig(getCachedWelcomeSettings());
        }
      })
      .finally(() => {
        if (!cancelled) setWelcomeSettingsReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [mounted, isAuthenticated]);

  // Keep same-tab admin edits synced immediately without waiting for reload
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleSettingsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<Partial<WelcomeSettings>>).detail;
      if (!detail) return;
      const merged: WelcomeSettings = {
        ...DEFAULT_WELCOME_SETTINGS,
        ...getCachedWelcomeSettings(),
        ...detail,
      };
      setWelcomeConfig(merged);
      setWelcomeSettingsReady(true);
    };
    const handleSeenReset = () => {
      welcomeShownKeyRef.current = null;
    };
    window.addEventListener('moli:welcome-settings-updated', handleSettingsUpdated);
    window.addEventListener('moli:welcome-seen-reset', handleSeenReset);
    return () => {
      window.removeEventListener('moli:welcome-settings-updated', handleSettingsUpdated);
      window.removeEventListener('moli:welcome-seen-reset', handleSeenReset);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      welcomeShownKeyRef.current = null;
      setShowWelcomeModal(false);
    }
  }, [isAuthenticated]);

  // First-time login welcome modal check (never flash on /login, /admin, or /exam; show once with fresh config)
  useEffect(() => {
    if (isAdmin || isAuth || isExam || maintenance) {
      setShowWelcomeModal(false);
      return;
    }
    if (!mounted || !welcomeSettingsReady || !isAuthenticated || !user?.id) return;

    try {
      const config = welcomeConfig || getCachedWelcomeSettings();
      if (!config.enabled) return;

      const version = config.version || 2;
      const key = getWelcomeSeenKey(user.id, version);
      if (welcomeShownKeyRef.current === key) return;

      const seen = localStorage.getItem(key);
      if (!seen) {
        welcomeShownKeyRef.current = key;
        localStorage.setItem(key, 'true');
        setShowWelcomeModal(true);
      }
    } catch {}
  }, [mounted, welcomeSettingsReady, welcomeConfig, isAuthenticated, user, isAdmin, isAuth, isExam, maintenance]);

  const handleWelcomeDismiss = () => {
    setShowWelcomeModal(false);
    if (user?.id) {
      try {
        const config = welcomeConfig || getCachedWelcomeSettings();
        const version = config.version || 2;
        const key = getWelcomeSeenKey(user.id, version);
        welcomeShownKeyRef.current = key;
        localStorage.setItem(key, 'true');
      } catch {}
    }
  };

  // Only the exam page can verify ownership of an unfinished attempt.
  const examEntry = isAuthenticated && /^\/exam\/\d+\/?$/.test(pathname || '');
  if (maintenance && !examEntry && !/^\/login\/?$/.test(pathname || '')) {
    return <MaintenancePopup />;
  }

  return (
    <>
      {showWelcomeModal && mounted && !isAdmin && !isAuth && !isExam && (
        <FirstTimeWelcomeModal
          isOpen={showWelcomeModal}
          onClose={handleWelcomeDismiss}
          customConfig={welcomeConfig}
          userName={user?.full_name}
        />
      )}
      {showFloatingContacts && mounted && !isVideoCommerce && <FloatingContactButtons />}
      {showMoliPet && mounted && !isVideoCommerce && <MoliPet defaultPosition={moliPetPosition} />}
      {showDailyGift && mounted && !isVideoCommerce && <DailyGiftBox />}
      {mounted && !isVideoCommerce && <SeasonalFloatingEffects theme={seasonalTheme} allowGreeting={allowSeasonalGreeting} />}
      {showOnlineClassAnnouncement && mounted && !isVideoCommerce && !showWelcomeModal && <OnlineClassAnnouncement />}
      {showExamCountdownNotice && mounted && !isVideoCommerce && !showWelcomeModal && <ExamCountdownNotice />}
      {mounted && showNotificationPrompt && !isVideoCommerce && <NotificationPermissionPrompt />}
      {mounted && showUpdateToast && (
        <UpdateToast
          visible={updateAvailable}
          version={updateVersion}
          onUpdate={activateUpdate}
        />
      )}

      <div className="moli-dark-doodle-backdrop" aria-hidden="true" />

      <div className="relative z-[1] min-h-[100dvh] flex flex-col">
        {mounted && showPwaBanner && !isVideoCommerce && <PWAInstallBanner />}
        <div className="moli-app-main flex-1">
          {children}
        </div>

        {mounted && !noFooter && (
          <div id="footer-shell">
            <Footer />
          </div>
        )}
      </div>
    </>
  );
}
