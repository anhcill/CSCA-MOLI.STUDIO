'use client';

import { useState, useEffect, useRef } from 'react';

interface UseTypewriterOptions {
  speed?: number;       // ms per step, default 15
  step?: number;        // characters revealed per step, default 1
  startDelay?: number;  // ms before starting, default 100
}

export function useTypewriter(text: string, options: UseTypewriterOptions = {}) {
  const { speed = 15, step = 1, startDelay = 100 } = options;
  const [displayed, setDisplayed] = useState('');
  const [done, setDone] = useState(false);
  const indexRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!text) { setDisplayed(''); setDone(false); indexRef.current = 0; return; }

    setDisplayed('');
    setDone(false);
    indexRef.current = 0;

    const initialDelay = setTimeout(() => {
      const tick = () => {
        if (indexRef.current >= text.length) {
          setDone(true);
          return;
        }
        indexRef.current = Math.min(text.length, indexRef.current + Math.max(1, step));
        setDisplayed(text.slice(0, indexRef.current));
        if (indexRef.current >= text.length) {
          setDone(true);
          return;
        }
        timerRef.current = setTimeout(tick, speed);
      };
      tick();
    }, startDelay);

    return () => {
      clearTimeout(initialDelay);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [text, speed, step, startDelay]);

  return { displayed, done };
}
