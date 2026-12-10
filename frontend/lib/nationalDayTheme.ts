import {
  getSeasonalThemeConfig,
  isSeasonalThemeActive,
} from '@/lib/seasonal/seasonalThemes';

const nationalDayConfig = getSeasonalThemeConfig('national-day')!;

/**
 * Backward-compatible re-exports backed by the centralized seasonal theme registry
 * (`@/lib/seasonal/seasonalThemes`).
 */
export const NATIONAL_DAY_THEME_START = nationalDayConfig.start;
export const NATIONAL_DAY_THEME_END = nationalDayConfig.end;

export function isNationalDayThemeActive(now = new Date()) {
  return isSeasonalThemeActive('national-day', now);
}
