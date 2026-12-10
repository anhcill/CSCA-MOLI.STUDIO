'use client';

import NationalDayGreeting from '@/components/national-day/NationalDayGreeting';
import ChristmasAmbientEffects from '@/components/seasonal/christmas/ChristmasAmbientEffects';
import type { SeasonalThemeId } from '@/lib/seasonal/seasonalThemes';

interface SeasonalFloatingEffectsProps {
  theme: SeasonalThemeId;
  allowGreeting: boolean;
}

/**
 * Unified floating/ambient campaign effects grouped by seasonal theme.
 * Add future holiday modals or ambient effects (e.g. Tết, Trung Thu) here.
 */
export default function SeasonalFloatingEffects({
  theme,
  allowGreeting,
}: SeasonalFloatingEffectsProps) {
  if (!allowGreeting) return null;

  if (theme === 'national-day') {
    return <NationalDayGreeting />;
  }

  if (theme === 'christmas') {
    return <ChristmasAmbientEffects />;
  }

  return null;
}
