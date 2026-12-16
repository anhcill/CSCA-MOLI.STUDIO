'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { FiArrowRight, FiX } from 'react-icons/fi';
import { HiSparkles } from 'react-icons/hi2';
import LottiePlayer from '@/components/common/LottiePlayer';
import pigeonAnimation from '@/public/animations/pigeon.json';
import {
  DEFAULT_WELCOME_SETTINGS,
  WelcomeSettings,
  getCachedWelcomeSettings,
} from '@/lib/welcome/welcomeConfig';

interface FirstTimeWelcomeModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  isPreview?: boolean;
  customConfig?: Partial<WelcomeSettings> | null;
  userName?: string | null;
}

export default function FirstTimeWelcomeModal({
  isOpen = true,
  onClose,
  isPreview = false,
  customConfig = null,
  userName = null,
}: FirstTimeWelcomeModalProps) {
  const router = useRouter();
  const [isVisible, setIsVisible] = useState(isOpen);

  const config = useMemo(() => {
    return {
      ...DEFAULT_WELCOME_SETTINGS,
      ...getCachedWelcomeSettings(),
      ...(customConfig || {}),
    };
  }, [customConfig]);

  const durationSec = Math.max(2, Number(config.autoTransitionDuration) || 5);

  const handleDismiss = useCallback(() => {
    setIsVisible(false);
    if (onClose) {
      onClose();
    } else if (!isPreview) {
      router.push('/');
    }
  }, [onClose, isPreview, router]);

  // Parent updates must not restart the countdown.
  const dismissRef = useRef(handleDismiss);
  useEffect(() => { dismissRef.current = handleDismiss; }, [handleDismiss]);

  useEffect(() => {
    if (!isVisible || !config.autoTransitionEnabled) return;
    const timer = window.setTimeout(() => dismissRef.current(), durationSec * 1000);
    return () => window.clearTimeout(timer);
  }, [isVisible, config.autoTransitionEnabled, durationSec]);

  useEffect(() => { setIsVisible(isOpen); }, [isOpen]);

  if (!isVisible) return null;

  const displayName = userName?.trim() || '';
  const rawTitle = (config.title || DEFAULT_WELCOME_SETTINGS.title).trim();

  const renderDynamicTitle = () => {
    if (!displayName) {
      return rawTitle;
    }

    const nameHighlight = (
      <span className="bg-gradient-to-r from-rose-400 via-amber-200 to-rose-400 bg-clip-text text-transparent">
        {displayName}
      </span>
    );

    // 1. Explicit placeholder {name} or {{name}}
    if (/\{\{?name\}?\}/i.test(rawTitle)) {
      const parts = rawTitle.split(/\{\{?name\}?\}/i);
      return (
        <>
          {parts.map((part, idx) => (
            <span key={idx}>
              {part}
              {idx < parts.length - 1 ? nameHighlight : null}
            </span>
          ))}
        </>
      );
    }

    // 2. Pattern: "Chào mừng bạn ..." -> replace "bạn" with user's name and preserve admin's custom suffix
    const chaoMungBanMatch = rawTitle.match(/^(chào\s+mừng)\s+bạn(?:\s+(.*))?$/i);
    if (chaoMungBanMatch) {
      const prefix = chaoMungBanMatch[1];
      const rest = (chaoMungBanMatch[2] || '').trim();
      return (
        <>
          {prefix} {nameHighlight}
          {rest ? (
            <>
              <br />
              {rest}
            </>
          ) : null}
        </>
      );
    }

    // 3. Pattern: "Chào mừng đến với ..." -> insert user's name right after "Chào mừng"
    const chaoMungPrefixMatch = rawTitle.match(/^(chào\s+mừng)\s+(đến\s+với\b.*)$/i);
    if (chaoMungPrefixMatch) {
      const prefix = chaoMungPrefixMatch[1];
      const rest = (chaoMungPrefixMatch[2] || '').trim();
      return (
        <>
          {prefix} {nameHighlight}
          <br />
          {rest}
        </>
      );
    }

    // 4. Completely custom heading -> show exact admin title without overwriting
    return rawTitle;
  };

  return (
    <AnimatePresence>
      <motion.div
        key="welcome-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden bg-[#090e1e] px-4 text-white"
        style={{
          backgroundImage: [
            'radial-gradient(420px circle at 40px 40px, rgba(225,29,72,.17), transparent 96%)',
            'radial-gradient(420px circle at calc(100% - 40px) calc(100% - 40px), rgba(139,92,246,.17), transparent 96%)',
            'radial-gradient(280px circle at center, rgba(244,63,94,.11), transparent)',
          ].join(', '),
        }}
      >
        {/* Close button for Preview Mode */}
        {isPreview && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Đóng xem trước"
            className="absolute top-6 right-6 flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/10 text-white/80 transition-all hover:scale-105 hover:bg-white/20 hover:text-white active:scale-95 z-50"
          >
            <FiX size={20} />
          </button>
        )}

        <div className="relative z-10 mx-auto flex w-full max-w-xl flex-col items-center text-center">
          {/* Animated Pigeon Character */}
          <motion.div
            initial={{ scale: 0.4, opacity: 0, y: 30 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex items-center justify-center select-none"
          >
            {/* Pulsing light ring behind pigeon */}
            <motion.div
              animate={{
                scale: [1, 1.25, 1],
                opacity: [0.35, 0.65, 0.35],
              }}
              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
              aria-hidden="true"
              className="absolute -inset-12 pointer-events-none"
              style={{ background: 'radial-gradient(closest-side, rgba(251,113,133,.48), rgba(251,146,60,.14) 60%, transparent)' }}
            />

            <div
              className="relative h-56 w-56 sm:h-64 sm:w-64"
              style={{ background: 'radial-gradient(ellipse 50% 43% at 50% 57%, rgba(244,63,94,.28), transparent)' }}
            >
              <LottiePlayer
                animationData={pigeonAnimation}
                loop={true}
                autoplay={true}
                className="h-full w-full"
              />
            </div>
          </motion.div>

          {/* Badge */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.3, ease: 'easeOut' }}
            className="mt-4 inline-flex items-center gap-2 rounded-full border border-rose-400/30 bg-rose-500/10 px-4 py-1.5 text-xs font-black uppercase tracking-widest text-rose-300 shadow-[0_0_15px_rgba(244,63,94,0.2)]"
          >
            <HiSparkles className="text-rose-400 animate-pulse" />
            <span>{config.badge}</span>
          </motion.div>

          {/* Heading */}
          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.45, ease: 'easeOut' }}
            className="mt-5 text-2xl font-black tracking-tight sm:text-3xl md:text-4xl leading-tight"
          >
            {renderDynamicTitle()}
          </motion.h1>

          {/* Description */}
          <motion.p
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.6, ease: 'easeOut' }}
            className="mt-3.5 max-w-md text-sm text-slate-300 sm:text-base leading-relaxed"
          >
            {config.description}
          </motion.p>

          {/* Action Button */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.75, ease: 'easeOut' }}
            className="mt-8 flex flex-col items-center gap-3 w-full sm:w-auto"
          >
            <button
              type="button"
              onClick={handleDismiss}
              className="group relative inline-flex items-center justify-center gap-2.5 overflow-hidden rounded-2xl bg-gradient-to-r from-red-600 via-rose-600 to-red-500 px-8 py-3.5 text-sm sm:text-base font-extrabold text-white shadow-[0_8px_25px_rgba(225,29,72,0.4)] transition-all duration-200 hover:scale-105 hover:shadow-[0_12px_32px_rgba(225,29,72,0.6)] active:scale-95"
            >
              <span>{config.buttonText}</span>
              <FiArrowRight className="transition-transform group-hover:translate-x-1" />
            </button>

            {/* Auto transition indicator */}
            {config.autoTransitionEnabled && (
              <div className="flex flex-col items-center gap-1.5 pt-1">
                <span className="text-[11px] font-medium text-slate-400">
                  Tự động chuyển về trang chủ...
                </span>
                <div className="h-1 w-36 overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    key={durationSec}
                    className="h-full origin-left bg-gradient-to-r from-rose-500 to-amber-300"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: durationSec, ease: 'linear' }}
                  />
                </div>
              </div>
            )}
          </motion.div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
