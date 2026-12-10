'use client';

import { useEffect, useState } from 'react';
import {
  getActiveSeasonalTheme,
  getSeasonalThemeConfig,
  parseSeasonalThemeOverride,
  type SeasonalThemeId,
} from '@/lib/seasonal/seasonalThemes';

/**
 * Resolves the currently active seasonal theme on the client:
 * - Respects URL preview override (`?seasonal=christmas|national-day|none`)
 * - Automatically expires to `'none'` (or the next active theme) at the exact end timestamp.
 */
export function useSeasonalTheme(initialTheme?: SeasonalThemeId): SeasonalThemeId {
  const [theme, setTheme] = useState<SeasonalThemeId>(() => initialTheme ?? getActiveSeasonalTheme());

  useEffect(() => {
    const resolve = () => {
      const override = parseSeasonalThemeOverride(window.location.search);
      if (override !== null) {
        setTheme(override);
        return;
      }
      setTheme(getActiveSeasonalTheme());
    };

    resolve();
    window.addEventListener('popstate', resolve);
    return () => window.removeEventListener('popstate', resolve);
  }, []);

  useEffect(() => {
    const override = typeof window !== 'undefined'
      ? parseSeasonalThemeOverride(window.location.search)
      : null;
    if (override !== null) return;

    const config = getSeasonalThemeConfig(theme);
    if (!config) return;

    const remaining = config.end.getTime() - Date.now();
    if (remaining <= 0) {
      setTheme(getActiveSeasonalTheme());
      return;
    }

    // Clamp setTimeout to max 32-bit signed int (~24.8 days) to avoid overflow
    const MAX_TIMEOUT = 2_147_483_647;
    const delay = Math.min(remaining, MAX_TIMEOUT);
    const timer = window.setTimeout(() => {
      setTheme(getActiveSeasonalTheme());
    }, delay);

    return () => window.clearTimeout(timer);
  }, [theme]);

  return theme;
}
