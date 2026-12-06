'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { APP_VERSION } from '@/lib/appVersion';

function isActiveExamPath(pathname: string): boolean {
  return pathname.startsWith('/exam/') && !pathname.includes('/result');
}

/**
 * Registers SW, detects new version waiting, exposes activateUpdate().
 * Promotes waiting SW silently on non-exam pages (via SKIP_WAITING_IF_SAFE)
 * without triggering a disruptive reload, while still allowing UpdateToast
 * to reload on explicit user action.
 */
export function useServiceWorker() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updateVersion, setUpdateVersion] = useState(APP_VERSION);
  const userRequestedReloadRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV !== 'production') return;

    let cancelled = false;
    let registration: ServiceWorkerRegistration | null = null;
    const hadControllerOnBoot = Boolean(navigator.serviceWorker.controller);

    const readWorkerVersion = (sw: ServiceWorker) => {
      try {
        const channel = new MessageChannel();
        channel.port1.onmessage = (event) => {
          const version = event.data?.version;
          if (!cancelled && typeof version === 'string' && version.trim()) {
            setUpdateVersion(version);
          }
        };
        sw.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
      } catch {
        // Ignore terminated/cross-context worker errors
      }
    };

    const handleWaitingWorker = (sw: ServiceWorker) => {
      if (cancelled) return;
      // Do not treat first-ever install as an update.
      if (!hadControllerOnBoot && !navigator.serviceWorker.controller) return;

      setWaitingWorker(sw);
      setUpdateAvailable(true);
      readWorkerVersion(sw);

      // Silently activate SW bugfixes when no exam tab is active, without reloading.
      if (!isActiveExamPath(window.location.pathname)) {
        try {
          sw.postMessage({ type: 'SKIP_WAITING_IF_SAFE' });
        } catch {
          // Ignore if worker already transitioned
        }
      }
    };

    const onStateChange = (sw: ServiceWorker) => {
      if (sw.state === 'installed' && navigator.serviceWorker.controller) {
        handleWaitingWorker(sw);
      }
    };

    let lastUpdateCheckAt = 0;
    const checkForUpdate = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (isActiveExamPath(window.location.pathname)) return;
      const now = Date.now();
      if (now - lastUpdateCheckAt < 60_000) return;
      lastUpdateCheckAt = now;
      registration?.update().catch(() => {});
    };

    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (cancelled) return;
        registration = reg;
        lastUpdateCheckAt = Date.now();
        reg.update().catch(() => {});

        // Already a waiting worker (e.g. page refreshed after deploy)
        if (reg.waiting) {
          handleWaitingWorker(reg.waiting);
        }

        // Listen for new installing worker
        reg.addEventListener('updatefound', () => {
          const newSW = reg.installing;
          if (newSW) {
            newSW.addEventListener('statechange', () => onStateChange(newSW));
          }
        });
      })
      .catch((err) => {
        console.warn('SW registration failed:', err);
      });

    // Only reload on controllerchange when the user explicitly clicked "Tải lại".
    // Silent activation and first-install clients.claim() must not interrupt the page.
    let refreshing = false;
    const handleControllerChange = () => {
      if (!hadControllerOnBoot || !userRequestedReloadRef.current) return;
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    document.addEventListener('visibilitychange', checkForUpdate);
    window.addEventListener('online', checkForUpdate);

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', checkForUpdate);
      window.removeEventListener('online', checkForUpdate);
    };
  }, []);

  /** Reload immediately if new SW already activated silently, or ask waiting SW to skipWaiting. */
  const activateUpdate = useCallback(() => {
    userRequestedReloadRef.current = true;
    if (waitingWorker && waitingWorker.state === 'installed') {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      return;
    }
    window.location.reload();
  }, [waitingWorker]);

  return { updateAvailable, updateVersion, activateUpdate };
}
