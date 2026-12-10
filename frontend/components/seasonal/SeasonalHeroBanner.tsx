'use client';

import Banner from '@/components/layout/Banner';
import NationalDayBanner from '@/components/layout/NationalDayBanner';
import type { SeasonalThemeId } from '@/lib/seasonal/seasonalThemes';
import { useSeasonalTheme } from './useSeasonalTheme';

/**
 * Unified homepage hero banner switchboard for all seasonal themes:
 * - 'national-day': swaps in the full National Day hero artwork + MolyInfoBar
 * - 'christmas': renders the live campus Banner enhanced with Christmas overlays
 * - 'none': renders the default campus Banner
 */
export default function SeasonalHeroBanner({ initialTheme }: { initialTheme: SeasonalThemeId }) {
  const theme = useSeasonalTheme(initialTheme);

  if (theme === 'national-day') {
    return <NationalDayBanner initiallyEnabled />;
  }

  return <Banner seasonalTheme={theme} />;
}
